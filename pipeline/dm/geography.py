"""Map every source FIPS code onto the 2023 county set.

The 2023 set is 3,144 places: the counties and county equivalents in the 50 states
and D.C., with Connecticut's nine planning regions in place of its eight counties.
Every case found in the Census files is listed in CASES and in decision 0005.

to_2023() tells a reader where a source code goes.
"""

from __future__ import annotations

# State FIPS codes of the 50 states and D.C. Anything else (Puerto Rico, the
# Virgin Islands, the stray 52 code) is out.
STATES = frozenset(
    f"{n:02d}" for n in (*range(1, 3), *range(4, 7), *range(8, 14), *range(15, 43), *range(44, 52), *range(53, 57))
)

STATE_ABBR = {
    "01": "AL", "02": "AK", "04": "AZ", "05": "AR", "06": "CA", "08": "CO", "09": "CT", "10": "DE",
    "11": "DC", "12": "FL", "13": "GA", "15": "HI", "16": "ID", "17": "IL", "18": "IN", "19": "IA",
    "20": "KS", "21": "KY", "22": "LA", "23": "ME", "24": "MD", "25": "MA", "26": "MI", "27": "MN",
    "28": "MS", "29": "MO", "30": "MT", "31": "NE", "32": "NV", "33": "NH", "34": "NJ", "35": "NM",
    "36": "NY", "37": "NC", "38": "ND", "39": "OH", "40": "OK", "41": "OR", "42": "PA", "44": "RI",
    "45": "SC", "46": "SD", "47": "TN", "48": "TX", "49": "UT", "50": "VT", "51": "VA", "53": "WA",
    "54": "WV", "55": "WI", "56": "WY",
}

CT_COUNTIES = ("09001", "09003", "09005", "09007", "09009", "09011", "09013", "09015")
CT_REGIONS = ("09110", "09120", "09130", "09140", "09150", "09160", "09170", "09180", "09190")


def _case(old, new, kind, note):
    return {"old": old, "new": new, "kind": kind, "note": note}


CASES: list[dict] = [
    _case("51515", "51019", "merge",
          "Bedford city VA became part of Bedford County on 2013-07-01. Added to the county for all years."),
    _case("51560", "51005", "merge",
          "Clifton Forge city VA became part of Alleghany County in 2001. Added to the county for all years."),
    _case("46113", "46102", "rename",
          "Shannon County SD was renamed Oglala Lakota County in 2015. Same area."),
    _case("02270", "02158", "rename",
          "Wade Hampton Census Area AK was renamed Kusilvak Census Area in 2015. Same area."),
    # Alaska areas the Census population files report on old boundaries. They
    # cannot be allocated to the new areas, so they have no 2023 place.
    _case("02201", "02198", "split",
          "Prince of Wales-Outer Ketchikan AK is reported to 2012."),
    _case("02232", "02105", "split",
          "Skagway-Hoonah-Angoon AK is reported to 2012."),
    _case("02232", "02230", "split",
          "Skagway-Hoonah-Angoon AK is reported to 2012."),
    _case("02280", "02195", "split",
          "Wrangell-Petersburg AK is reported to 2012."),
    _case("02280", "02275", "split",
          "Wrangell-Petersburg AK is reported to 2012."),
    _case("02261", "02063", "split",
          "Valdez-Cordova AK split in 2019."),
    _case("02261", "02066", "split",
          "Valdez-Cordova AK split in 2019."),
    *(
        _case(old, None, "replace",
              "Connecticut replaced its counties with planning regions. No county maps onto a region, so the "
              "old county has no 2023 place. The regions are rebuilt from towns for 2010 to 2019.")
        for old in CT_COUNTIES
    ),
    *(
        _case(None, new, "replace",
              "Connecticut planning region. Population is summed from towns for 2010 to 2019; "
              "the county file carries the regions from 2020.")
        for new in CT_REGIONS
    ),
]

_RENAME_OR_MERGE = {c["old"]: c["new"] for c in CASES if c["kind"] in ("merge", "rename")}
_NO_SUCCESSOR = {c["old"] for c in CASES if c["old"] and c["kind"] in ("split", "replace")}


def to_2023(fips: str, year: int) -> str | None:
    """The 2023 place for a source FIPS code, or None if it has no place.

    `year` is the data year. It is part of the signature because a case can
    depend on it; none of the current cases do. A merge or rename returns the
    new code. A code that was split or replaced, a state total, an unallocated
    balance row, and anything outside the 50 states and D.C. return None.
    """
    if len(fips) != 5 or not fips.isdigit():
        return None
    if fips[:2] not in STATES or fips[2:] == "000":
        return None
    if fips in _RENAME_OR_MERGE:
        return _RENAME_OR_MERGE[fips]
    if fips in _NO_SUCCESSOR:
        return None
    return fips

