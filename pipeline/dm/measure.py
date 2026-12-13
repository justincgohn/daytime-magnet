"""The measure: how much a county's population changes on a workday.

For a county C and year Y (decision 0001):
  j     jobs in C (workers whose primary job is in C)
  r     working residents of C (workers who live in C)
  i     workers who live and work in C
  cin   commute in, j - i
  cout  commute out, r - i
  change         cin - cout
  per100         change / population(July 1 of Y) x 100
  jobs_per_res   j / r
  outside_share  (r - i) / r x 100, in percent (the second map view)

None means not available. The browser's site/js/measure.js uses the same
formulas, and both are tested against shared/measure-cases.json.
"""

from __future__ import annotations

from typing import Iterable

from dm import config, geography

CLASS_LABELS = ["Strong bedroom", "Bedroom", "About even", "Draw", "Strong draw"]

Pairs = dict[tuple[str, str], int]

_STATE_FIPS = {abbr.lower(): fips for fips, abbr in geography.STATE_ABBR.items()}


def missing_states(year: int) -> set[str]:
    """State FIPS codes with no LODES file for `year` (config.MISSING)."""
    return {_STATE_FIPS[st] for st, years in config.MISSING.items() if year in years}


def totals(pairs: Pairs, skip_states: Iterable[str] = ()) -> dict[str, tuple[int | None, int | None, int | None]]:
    """FIPS -> (jobs, working residents, live and work) from lodes.all_pairs.

    Each pair counts once: main files hold in-state pairs and aux files hold
    pairs whose home is in another state.

    `skip_states` lists state FIPS codes with no file that year (see
    missing_states). Every pair whose home or work county is in one of them
    is dropped: the other direction of those commutes was in the missing
    files, so keeping one side would be lopsided. Counties in a skipped state
    get (None, None, None).
    """
    skip = set(skip_states)
    seen: set[str] = set()
    j: dict[str, int] = {}
    r: dict[str, int] = {}
    i: dict[str, int] = {}
    for (w, h), n in pairs.items():
        seen.add(w)
        seen.add(h)
        if w[:2] in skip or h[:2] in skip:
            continue
        j[w] = j.get(w, 0) + n
        r[h] = r.get(h, 0) + n
        if w == h:
            i[w] = i.get(w, 0) + n
    out: dict[str, tuple[int | None, int | None, int | None]] = {}
    for fips in sorted(seen):
        if fips[:2] in skip:
            out[fips] = (None, None, None)
        else:
            out[fips] = (j.get(fips, 0), r.get(fips, 0), i.get(fips, 0))
    return out


def class_of(per100: float | None, cuts: Iterable[float]) -> int | None:
    """Class index 0 to 4 (CLASS_LABELS) for a workday change per 100 residents.

    About even is the closed band [c2, c3]. Bedroom is [c1, c2) and Draw is
    (c3, c4]. Strong bedroom is below c1 and Strong draw above c4. A value on
    a cut goes to the class nearer zero.
    """
    if per100 is None:
        return None
    c1, c2, c3, c4 = cuts
    if per100 < c1:
        return 0
    if per100 < c2:
        return 1
    if per100 <= c3:
        return 2
    if per100 <= c4:
        return 3
    return 4


def outside_class_of(share: float | None, breaks: Iterable[float]) -> int | None:
    """Class index 0 to 4 for the share working outside.

    The count of breaks the share is above. A value on a break goes to the
    lower class, nearer zero: 20 is class 0 and 20.000001 is class 1.
    """
    if share is None:
        return None
    return sum(1 for b in breaks if share > b)


def derive(j: int | None, r: int | None, i: int | None, pop: int | None) -> dict:
    """Every figure the site derives from one county year's (j, r, i, pop)."""
    known = j is not None and r is not None and i is not None
    cin = j - i if known else None
    cout = r - i if known else None
    change = cin - cout if known else None
    per100 = change / pop * 100 if known and pop else None
    jobs_per_res = j / r if known and r else None
    outside_share = (r - i) / r * 100 if known and r else None
    return {
        "cin": cin,
        "cout": cout,
        "change": change,
        "per100": per100,
        "jobs_per_res": jobs_per_res,
        "outside_share": outside_share,
        "cls": class_of(per100, config.CHANGE_CUTS),
        "outside_cls": outside_class_of(outside_share, config.OUTSIDE_CUTS),
    }


def top_flows(pairs: Pairs, fips: str, direction: str, n: int = config.TOP_FLOWS) -> list[tuple[str, int]]:
    """The county's top partner counties, self left out.

    "in": where its workers live, (home FIPS, workers).
    "out": where its residents work, (work FIPS, workers).
    Sorted by workers descending, then FIPS ascending.
    """
    if direction == "in":
        flows = [(h, k) for (w, h), k in pairs.items() if w == fips and h != fips and k > 0]
    elif direction == "out":
        flows = [(w, k) for (w, h), k in pairs.items() if h == fips and w != fips and k > 0]
    else:
        raise ValueError(f"direction must be 'in' or 'out', got {direction!r}")
    flows.sort(key=lambda f: (-f[1], f[0]))
    return flows[:n]


# A state whose files stop for good has a range that runs to here (config.MISSING).
_OPEN_END = 2100


def _share_in(pairs: Pairs, fips: str, state: str) -> float:
    """Share of the county's out-commuters in `pairs` who worked in `state`."""
    if fips[:2] == state:
        return 0.0
    out = 0
    there = 0
    for (w, h), k in pairs.items():
        if h == fips and w != fips:
            out += k
            if w[:2] == state:
                there += k
    return there / out if out else 0.0


def ms_share(pairs_by_year: dict[int, Pairs], fips: str) -> float:
    """Share of the county's out-commuters who worked in a state that later goes missing.

    For each state in config.MISSING whose files stop for good, the share of
    out-commuters who worked there in its last year with data (Michigan 2021,
    Alaska 2016), summed. A county inside that state counts 0 for it. No
    out-commuters counts 0. A closed gap (Massachusetts 2010) is gap_share's.
    """
    total = 0.0
    for st, years in config.MISSING.items():
        if years.stop < _OPEN_END:
            continue
        total += _share_in(pairs_by_year.get(years.start - 1, {}), fips, _STATE_FIPS[st])
    return total


def closed_gaps() -> dict[str, int]:
    """States missing for some years with data after, and the first year after the gap."""
    return {st: years.stop for st, years in config.MISSING.items() if years.stop < _OPEN_END}


def gap_share(pairs_by_year: dict[int, Pairs], fips: str, st: str) -> float:
    """Share of the county's out-commuters who worked in state `st` in the year after its gap.

    Massachusetts is missing in 2010, so this is the share in 2011. A county
    inside the state counts 0. No out-commuters counts 0.
    """
    after = config.MISSING[st].stop
    return _share_in(pairs_by_year.get(after, {}), fips, _STATE_FIPS[st])
