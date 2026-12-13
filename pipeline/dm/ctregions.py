"""Connecticut planning regions rebuilt from towns, for the years before 2020.

Connecticut replaced its eight counties with nine planning regions. The
population county file carries the regions from 2020. Before that, the regions
are made of whole towns, so they are summed from towns.

Town to region: the 2022 Census Gazetteer county subdivision file for
Connecticut. Its GEOID is state (2) + region (3) + town code (5), so the
planning region sits where a county code would.
"""

from __future__ import annotations

from dm import http

GAZETTEER_URL = ("https://www2.census.gov/geo/docs/maps-data/data/gazetteer/2022_Gazetteer/"
                 "2022_gaz_cousubs_09.txt")


def parse_gazetteer(text: str) -> dict[str, str]:
    """Gazetteer text to town code -> 2023 region FIPS (for example 01080 -> 09110)."""
    out: dict[str, str] = {}
    for line in text.splitlines()[1:]:
        cols = line.split("\t")
        if len(cols) < 4 or len(cols[1].strip()) != 10:
            continue
        geoid = cols[1].strip()
        if geoid[:2] != "09" or geoid[5:] == "00000":  # undefined water areas
            continue
        out[geoid[5:]] = geoid[:5]
    return out


def read_gazetteer() -> dict[str, str]:
    return parse_gazetteer(http.fetch(GAZETTEER_URL, cache_key="ct/gaz_cousubs_09.txt").decode("latin-1"))
