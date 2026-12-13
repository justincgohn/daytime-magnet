"""Write site/data: meta, counties, aliases and one flow file per county.

The contracts are in the plan's "Published data contracts" and in
docs/data-dictionary.md.

assemble() turns the readers' output into the payloads. It computes nothing
the browser derives: it stores jobs (j), working residents (r), live and work
in the county (i) and population (pop) per year, plus the top flows.

In each year, totals come from measure.totals with the year's missing states
skipped (ruling 7). A county in a missing state gets null for that year, and
every pair touching a missing state is dropped, from the totals and from the
flows alike, so no county ever gets a partial total and the flow tables add up.

run() probes the server, checks every state year against WAC, reads
population, assembles, checks the counties against the map shapes, writes the
files and returns the summary lines.
"""

from __future__ import annotations

import datetime as dt
import json
import os
from dataclasses import dataclass
from pathlib import Path

import duckdb

from dm import config, geography, lodes, measure, popest

SOURCES = {
    "lodes": {
        "publisher": "U.S. Census Bureau",
        "series": "LEHD Origin-Destination Employment Statistics (LODES) 8, primary jobs (JT01)",
        "url": "https://lehd.ces.census.gov/data/lodes/LODES8/",
    },
    "popest": {
        "publisher": "U.S. Census Bureau",
        "series": "Population Estimates Program, county intercensal 2010 to 2020 and Vintage 2025",
        "url": "https://www2.census.gov/programs-surveys/popest/datasets/",
    },
    "shapes": {
        "publisher": "U.S. Census Bureau",
        "series": "Cartographic boundary file, counties, 2023, 1:20,000,000",
        "url": "https://www2.census.gov/geo/tiger/GENZ2023/shp/cb_2023_us_county_20m.zip",
    },
}

# Short names a reader may type that are not in the county's Census name.
# Lower case. Only names that point to one county; a city name shared by a
# county elsewhere (Austin, Charlotte, Columbus, Cleveland, Miami, Portland, Kansas
# City) is left out, because search already finds the county by its own name.
ALIASES = {
    "manhattan": "36061",
    "brooklyn": "36047",
    "queens": "36081",
    "bronx": "36005",
    "the bronx": "36005",
    "staten island": "36085",
    "dc": "11001",
    "d.c.": "11001",
    "washington dc": "11001",
    "washington d.c.": "11001",
    "albuquerque": "35001",
    "atlanta": "13121",
    "boston": "25025",
    "chicago": "17031",
    "cincinnati": "39061",
    "detroit": "26163",
    "fort worth": "48439",
    "houston": "48201",
    "indianapolis": "18097",
    "jacksonville": "12031",
    "las vegas": "32003",
    "louisville": "21111",
    "memphis": "47157",
    "minneapolis": "27053",
    "nashville": "47037",
    "new orleans": "22071",
    "oklahoma city": "40109",
    "orlando": "12095",
    "phoenix": "04013",
    "pittsburgh": "42003",
    "raleigh": "37183",
    "salt lake city": "49035",
    "san antonio": "48029",
    "san jose": "06085",
    "seattle": "53033",
    "tampa": "12057",
    "tucson": "04019",
}

# Counties checked against the WAC and RAC county sums in the summary.
SPOT_CHECKS = ("48453", "36061", "24017")

Pairs = dict[tuple[str, str], int]


class BuildError(RuntimeError):
    """A check failed. The files are not written."""


@dataclass
class Inputs:
    """Everything assemble() needs, in the readers' shapes."""

    pairs: dict[int, Pairs]  # year -> lodes.all_pairs(year)
    pop: dict[str, dict[int, int]]  # popest.read_all()
    names: dict[str, tuple[str, str]]  # popest.read_names()
    shapes: set[str]  # county ids in counties.topo.json
    lodes_last: int
    popest_last: int
    generated: str  # YYYY-MM-DD
    aliases: dict[str, str]


def _state_abbr(fips: str) -> str:
    return geography.STATE_ABBR[fips[:2]]


def _index(pairs: Pairs) -> tuple[dict[str, Pairs], dict[str, Pairs]]:
    """Pairs split by work county and by home county, for fast per-county lookups."""
    by_work: dict[str, Pairs] = {}
    by_home: dict[str, Pairs] = {}
    for (w, h), n in pairs.items():
        by_work.setdefault(w, {})[(w, h)] = n
        by_home.setdefault(h, {})[(w, h)] = n
    return by_work, by_home


def _kept(pairs: Pairs, skip: set[str]) -> Pairs:
    """Pairs with neither county in a skipped state."""
    if not skip:
        return pairs
    return {(w, h): n for (w, h), n in pairs.items() if w[:2] not in skip and h[:2] not in skip}


def assemble(i: Inputs) -> dict:
    years = list(range(min(i.pairs), i.lodes_last + 1))
    if sorted(i.pairs) != years:
        raise BuildError(f"county pairs cover {sorted(i.pairs)}, expected {years[0]} to {years[-1]}")
    counties = sorted(i.shapes)

    # Every county in a pair must be on the map.
    seen = {f for p in i.pairs.values() for pair in p for f in pair}
    off_map = sorted(seen - i.shapes)
    if off_map:
        raise BuildError(f"LODES counties with no map shape: {off_map[:10]}")
    # Every county on the map needs a name, population in every year, and LODES data in 2016.
    for f in counties:
        if f not in i.names:
            raise BuildError(f"no name for county {f}")
        lacking = [y for y in years if i.pop.get(f, {}).get(y) is None]
        if lacking:
            raise BuildError(f"no population for county {f} in {lacking}")
    if 2016 in i.pairs:
        no_lodes = [f for f in counties if f not in seen_in(i.pairs[2016])]
        if no_lodes:
            raise BuildError(f"no LODES data in 2016 for counties {no_lodes[:10]}")
    bad_alias = sorted(k for k, v in i.aliases.items() if v not in i.shapes or k != k.lower())
    if bad_alias:
        raise BuildError(f"aliases that do not resolve to a county: {bad_alias}")

    cols = {f: {"j": [], "r": [], "i": [], "pop": []} for f in counties}
    flows: dict[str, dict] = {f: {"in": {}, "out": {}} for f in counties}
    home_index: dict[int, dict[str, Pairs]] = {}
    for y in years:
        skip = measure.missing_states(y)
        t = measure.totals(i.pairs[y], skip_states=skip)
        by_work, by_home = _index(_kept(i.pairs[y], skip))
        home_index[y] = by_home
        for f in counties:
            if f[:2] in skip:
                j = r = n = None
            else:
                j, r, n = t.get(f, (0, 0, 0))
            c = cols[f]
            c["j"].append(j)
            c["r"].append(r)
            c["i"].append(n)
            c["pop"].append(i.pop[f][y])
            if f[:2] in skip:
                continue
            for direction, index in (("in", by_work), ("out", by_home)):
                top = measure.top_flows(index.get(f, {}), f, direction)
                flows[f][direction][str(y)] = [[p, int(k)] for p, k in top]

    out_counties: dict[str, dict] = {}
    for f in counties:
        name, state = i.names[f]
        entry = {"name": name, "state": state, **cols[f]}
        # ms_share needs only the county's own out-commutes in each state's last year.
        own = {y: home_index[y].get(f, {}) for y in home_index}
        share = measure.ms_share(own, f)
        if share >= config.MS_FLAG:
            entry["ms_share"] = round(share, 4)
        # A closed gap (Massachusetts 2010) flags its neighbors in the gap years only.
        gaps = {}
        for st, after in measure.closed_gaps().items():
            if after not in own or not any(y in config.MISSING[st] for y in years):
                continue
            g = measure.gap_share(own, f, st)
            if g >= config.MS_FLAG:
                gaps[measure._STATE_FIPS[st]] = round(g, 4)
        if gaps:
            entry["gap_share"] = gaps
        out_counties[f] = entry

    missing = {}
    for st, gone in config.MISSING.items():
        ys = [y for y in years if y in gone]
        if ys:
            missing[measure._STATE_FIPS[st]] = ys

    meta = {
        "generated": i.generated,
        "years": years,
        "classes": {"change": list(config.CHANGE_CUTS), "outside": list(config.OUTSIDE_CUTS)},
        "missing": dict(sorted(missing.items())),
        "data_through": {"lodes": i.lodes_last, "popest": min(i.popest_last, i.lodes_last)},
        "sources": SOURCES,
    }
    return {
        "meta": meta,
        "counties": {"years": years, "counties": out_counties},
        "aliases": dict(sorted(i.aliases.items())),
        "flows": flows,
    }


def seen_in(pairs: Pairs) -> set[str]:
    return {f for pair in pairs for f in pair}


def dumps(obj) -> str:
    return json.dumps(obj, ensure_ascii=False, allow_nan=False, separators=(",", ":"))


def _write_atomic(path: Path, body: str) -> int:
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(body + "\n", encoding="utf-8")
    os.replace(tmp, path)
    return path.stat().st_size


def write(out: dict, outdir: Path) -> dict[str, int]:
    """Write meta, counties, aliases and flows/<fips>.json. Returns sizes in bytes.

    Flow files for counties no longer in the output are removed.
    """
    outdir.mkdir(parents=True, exist_ok=True)
    sizes = {}
    for name, key in (("meta.json", "meta"), ("counties.json", "counties"), ("aliases.json", "aliases")):
        sizes[name] = _write_atomic(outdir / name, dumps(out[key]))
    fdir = outdir / "flows"
    fdir.mkdir(exist_ok=True)
    keep = set()
    for fips, body in out["flows"].items():
        name = f"{fips}.json"
        keep.add(name)
        sizes[f"flows/{name}"] = _write_atomic(fdir / name, dumps(body))
    for old in fdir.glob("*.json"):
        if old.name not in keep:
            old.unlink()
    return sizes


# Checks on the real data.


def check_probe(probe, years) -> None:
    """Stop if the server's main files disagree with config.MISSING in any state year."""
    wrong = []
    for st in config.STATES:
        for y in years:
            expected = lodes.available(st, y)
            if probe(st, y) != expected:
                wrong.append(f"{st} {y} ({'expected' if expected else 'not expected'}, server says "
                             f"{'missing' if expected else 'present'})")
    if wrong:
        raise BuildError("the LODES server disagrees with config.MISSING: " + ", ".join(wrong[:10]))


def check_wac(od: dict[tuple[str, int], int], wac: dict[tuple[str, int], int]) -> None:
    """Stop unless each state year's OD main plus aux total equals its WAC C000 total."""
    wrong = [f"{st} {y}: OD {od[(st, y)]:,}, WAC {wac.get((st, y))}" for st, y in sorted(od)
             if od[(st, y)] != wac.get((st, y))]
    if wrong:
        raise BuildError("OD totals differ from WAC totals: " + "; ".join(wrong[:10]))


def check_unique_blocks(path) -> None:
    """Stop if a block id appears twice in the national block lookup (it would double count)."""
    con = duckdb.connect()
    try:
        rows = con.execute(
            f"select block, count(*) from '{path}' group by block having count(*) > 1 order by block limit 5"
        ).fetchall()
    finally:
        con.close()
    if rows:
        raise BuildError("duplicate block ids in the block lookup: " + ", ".join(b for b, _ in rows))


def class_shares(out: dict, year: int) -> dict[str, list[int]]:
    """Count of counties in each change class and each outside class, for one year."""
    c = out["counties"]
    k = c["years"].index(year)
    change, outside = [0] * 5, [0] * 5
    for v in c["counties"].values():
        d = measure.derive(v["j"][k], v["r"][k], v["i"][k], v["pop"][k])
        if d["cls"] is not None:
            change[d["cls"]] += 1
        if d["outside_cls"] is not None:
            outside[d["outside_cls"]] += 1
    return {"change": change, "outside": outside}


def national(out: dict, year: int) -> tuple[int, int, int]:
    """(workers, workers outside their county, counties with data) for one year."""
    c = out["counties"]
    k = c["years"].index(year)
    total = outside = n = 0
    for v in c["counties"].values():
        if v["r"][k] is None:
            continue
        total += v["r"][k]
        outside += v["r"][k] - v["i"][k]
        n += 1
    return total, outside, n


def _missing_text(meta: dict) -> str:
    parts = []
    for st, ys in meta["missing"].items():
        abbr = geography.STATE_ABBR[st]
        parts.append(f"{abbr} {ys[0]}" if len(ys) == 1 else f"{abbr} {ys[0]} to {ys[-1]}")
    return ", ".join(parts) or "none"


def summary(out: dict, sizes: dict[str, int]) -> list[str]:
    meta, c = out["meta"], out["counties"]
    years = meta["years"]
    last = years[-1]
    total, outside, n = national(out, last)
    lines = [
        f"Counties: {len(c['counties']):,}",
        f"Years: {years[0]} to {last}",
        f"Missing state years: {_missing_text(meta)}",
        f"Nation {last}: {outside:,} workers outside their county of {total:,} "
        f"({outside / total * 100:.1f}%, 1 in {round(total / outside)}), {n:,} counties with data",
    ]
    flagged = sorted(f for f, v in c["counties"].items() if "ms_share" in v)
    lines.append(f"Counties with a missing-state note: {len(flagged)}")
    gapped = sorted(f for f, v in c["counties"].items() if "gap_share" in v)
    lines.append(f"Counties with a note in a closed gap year: {len(gapped)}")
    for y in (years[0], 2020, last):
        if y not in years:
            continue
        s = class_shares(out, y)
        for view in ("change", "outside"):
            counts = s[view]
            tot = sum(counts)
            pct = ", ".join(f"{x:,} ({x / tot * 100:.1f}%)" for x in counts)
            warn = "" if all(0.03 <= x / tot <= 0.60 for x in counts) else "  OUTSIDE 3% TO 60%"
            lines.append(f"Classes {y} {view}: {pct}{warn}")
    flow_sizes = {k: v for k, v in sizes.items() if k.startswith("flows/")}
    if flow_sizes:
        big = max(flow_sizes, key=flow_sizes.get)
        lines.append(f"Largest flow file: {big} {flow_sizes[big] / 1024:.1f} KB")
        lines.append(f"Flow files: {len(flow_sizes):,}, together {sum(flow_sizes.values()) / 1024 / 1024:.1f} MB")
    lines.append("Files: " + ", ".join(f"{k} {v / 1024:,.0f} KB" for k, v in sizes.items() if "/" not in k))
    lines.append(f"Total size: {sum(sizes.values()) / 1024 / 1024:.1f} MB")
    return lines


def county_wac_rac(fips: str, year: int) -> tuple[int, int]:
    """Jobs (WAC C000) and working residents (RAC C000) summed over the county's blocks."""
    st = _state_abbr(fips).lower()
    wac = lodes._get(f"{st}/wac/{st}_wac_S000_JT01_{year}.csv.gz")
    rac = lodes._get(f"{st}/rac/{st}_rac_S000_JT01_{year}.csv.gz")
    lookup = lodes.block_lookup()
    con = duckdb.connect()
    try:
        out = []
        for path, col in ((wac, "w_geocode"), (rac, "h_geocode")):
            (n,) = con.execute(
                f"""select coalesce(sum(cast(f.C000 as bigint)), 0)
                    from read_csv('{path}', header=true, all_varchar=true) f
                    join '{lookup}' b on b.block = f.{col} where b.cty = ?""",
                [fips],
            ).fetchone()
            out.append(int(n))
    finally:
        con.close()
    return out[0], out[1]


def spot_checks(out: dict, year: int, counties=SPOT_CHECKS) -> list[str]:
    c = out["counties"]
    k = c["years"].index(year)
    lines = []
    for f in counties:
        v = c["counties"][f]
        wac, rac = county_wac_rac(f, year)
        d = measure.derive(v["j"][k], v["r"][k], v["i"][k], v["pop"][k])
        lines.append(
            f"  {f} {v['name']}, {v['state']} {year}: jobs {v['j'][k]:,} (WAC {wac:,}), "
            f"working residents {v['r'][k]:,} (RAC {rac:,}), live and work {v['i'][k]:,}, "
            f"per 100 {d['per100']:+.1f}, outside {d['outside_share']:.1f}%"
        )
    return lines


def _last_lodes_year(probe=lodes.probe) -> int:
    """The last year with a main file for a state that is never missing."""
    st = next(s for s in config.STATES if s not in config.MISSING)
    if not probe(st, config.FIRST_YEAR):
        raise BuildError(f"no LODES file for {st} {config.FIRST_YEAR}")
    y = config.FIRST_YEAR
    while y < dt.date.today().year and probe(st, y + 1):
        y += 1
    return y


def read_shapes(path: Path) -> set[str]:
    topo = json.loads(path.read_text())
    return {str(g["id"]) for g in topo["objects"]["counties"]["geometries"]}


def run(outdir: Path = config.SITE_DATA, log=print) -> dict:
    topo = outdir / "counties.topo.json"
    if not topo.is_file():
        raise BuildError(f"{topo} is missing. Copy it from Building Gap's site/data.")
    shapes = read_shapes(topo)

    log("Probing the LODES server")
    last = _last_lodes_year()
    years = range(config.FIRST_YEAR, last + 1)
    log(f"LODES files {years[0]} to {last}")
    check_probe(lodes.probe, years)

    log("Building the block lookup")
    check_unique_blocks(lodes.block_lookup())

    pairs: dict[int, Pairs] = {}
    od: dict[tuple[str, int], int] = {}
    wac: dict[tuple[str, int], int] = {}
    for y in years:
        log(f"Reading {y}")
        for st in config.STATES:
            if not lodes.available(st, y):
                continue
            od[(st, y)] = sum(n for part in ("main", "aux") for *_, n in lodes.pairs(st, y, part))
            wac[(st, y)] = lodes.wac_total(st, y)
        pairs[y] = lodes.all_pairs(y)
    check_wac(od, wac)
    log(f"WAC check: {len(od)} state years match exactly")

    log("Reading population")
    pop = popest.read_all()
    inputs = Inputs(
        pairs=pairs, pop=pop, names=popest.read_names(), shapes=shapes,
        lodes_last=last, popest_last=max(y for by_year in pop.values() for y in by_year),
        generated=dt.date.today().isoformat(), aliases=ALIASES,
    )
    out = assemble(inputs)
    sizes = write(out, outdir)
    sizes["counties.topo.json"] = topo.stat().st_size
    for line in summary(out, sizes):
        log(line)
    log(f"Spot checks against WAC and RAC county sums, {last}:")
    for line in spot_checks(out, last):
        log(line)
    return out
