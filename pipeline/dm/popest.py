"""County population on July 1, 2010 to the latest year, two Census series stitched.

2010 to 2019: cc-est2020int-agesex-all.csv, the 2010 to 2020 intercensal file
  (tied to the 2010 and 2020 censuses). Long: one row per county and YEAR code.
  YEAR 1 is the April 1, 2010 base, 2 to 11 are July 1, 2010 to 2019, and 12
  is April 1, 2020. Only 2 to 11 are used. The Census publishes no
  county totals file for the 2010s intercensal series. This age-and-sex file
  carries the total in POPESTIMATE.
2020 on: co-est2025-alldata.csv, the latest vintage, based on the 2020 census.

Each year comes from exactly one series.

Connecticut planning regions are in the 2020 on file only. For 2010 to 2019
they are summed from towns (county subdivision rows, SUMLEV 061) in
SUB-EST2020_ALL.csv, vintage 2020. The Census publishes no intercensal
subcounty file for the 2010s, and vintage 2020 is not tied to the 2020 census:
its Connecticut total falls about 29,000 from 2014 to 2019 while the
intercensal series is flat. So the towns of each old county are scaled each
year to that county's intercensal total (see scale_towns), then summed into
regions. Town to region map: dm.ctregions (Census Gazetteer).
"""

from __future__ import annotations

import csv
import io
import re

from dm import ctregions, geography, http

URL_2010S = ("https://www2.census.gov/programs-surveys/popest/datasets/2010-2020/intercensal/county/"
             "asrh/cc-est2020int-agesex-all.csv")
URL_2020S = "https://www2.census.gov/programs-surveys/popest/datasets/2020-2025/counties/totals/co-est2025-alldata.csv"
URL_TOWNS_2010S = "https://www2.census.gov/programs-surveys/popest/datasets/2010-2020/cities/SUB-EST2020_ALL.csv"

Series = dict[str, dict[int, int]]
# Region -> year -> old county FIPS -> population, for the Connecticut town sums.
Towns = dict[str, dict[int, dict[str, int]]]


def _rows(text: str):
    return csv.DictReader(io.StringIO(text.lstrip("﻿")))


def _fips(row: dict) -> str | None:
    if int(row["SUMLEV"]) != 50:
        return None
    return row["STATE"].zfill(2) + row["COUNTY"].zfill(3)


def _add(out: Series, fips: str, year: int, pop: int) -> None:
    """Add to a 2023 place. Several source rows can land on one place. A row with no place is dropped."""
    new = geography.to_2023(fips, year)
    if new is not None:
        out.setdefault(new, {})
        out[new][year] = out[new].get(year, 0) + pop


def parse_2010s(text: str) -> Series:
    out: Series = {}
    for row in _rows(text):
        fips = _fips(row)
        code = int(row["YEAR"])
        if fips is None or not 2 <= code <= 11:
            continue
        _add(out, fips, 2008 + code, int(row["POPESTIMATE"]))
    return out


def parse_2020s(text: str) -> Series:
    out: Series = {}
    for row in _rows(text):
        fips = _fips(row)
        if fips is None:
            continue
        for col in row:
            m = re.fullmatch(r"POPESTIMATE(\d{4})", col)
            if m and int(m.group(1)) >= 2020:
                _add(out, fips, int(m.group(1)), int(row[col]))
    return out


def parse_names(text: str) -> dict[str, tuple[str, str]]:
    """2023 FIPS -> (county name, state postal code), from the latest vintage file."""
    out: dict[str, tuple[str, str]] = {}
    for row in _rows(text):
        fips = _fips(row)
        if fips is not None and geography.to_2023(fips, 9999) == fips:
            out[fips] = (row["CTYNAME"], geography.STATE_ABBR[fips[:2]])
    return out


def _parse_towns(text: str, mcd_region: dict[str, str], years: range, offset: int = 0) -> Towns:
    out: Towns = {}
    for row in _rows(text):
        if row["SUMLEV"] != "061" or row["STATE"] != "09":
            continue
        region = mcd_region.get(row["COUSUB"])
        if region is None:
            raise ValueError(f"Connecticut town {row['NAME']} ({row['COUSUB']}) is not in the gazetteer")
        county = "09" + row["COUNTY"].zfill(3)
        for year in years:
            by_county = out.setdefault(region, {}).setdefault(year, {})
            by_county[county] = by_county.get(county, 0) + int(row[f"POPESTIMATE{year}"])
    return out


def parse_towns_2010s(text: str, mcd_region: dict[str, str]) -> Towns:
    """Town rows of the vintage 2020 subcounty file, 2010 to 2020."""
    return _parse_towns(text, mcd_region, range(2010, 2021))


def parse_ct_counties_2010s(text: str) -> Series:
    """The eight old Connecticut counties from the 2010s intercensal file, 2010 to 2019."""
    out: Series = {}
    for row in _rows(text):
        code = int(row["YEAR"])
        if int(row["SUMLEV"]) == 50 and int(row["STATE"]) == 9 and 2 <= code <= 11:
            out.setdefault("09" + row["COUNTY"].zfill(3), {})[2008 + code] = int(row["POPESTIMATE"])
    return out


def scale_towns(towns: Towns, counties: Series) -> Towns:
    """Scale the towns of each old county to that county's intercensal total.

    The vintage 2020 town file is not tied to the intercensal series and runs
    up to 1.14 percent under it by 2019. For each year and old county the
    town populations are scaled by one factor so they add up to the county's
    intercensal total, then rounded to whole people (largest remainder, so the
    total is exact). Towns of one old county in one region are held as one sum,
    which scales the same way. A year with no county total (2020) is unchanged.
    """
    out: Towns = {r: {y: dict(by) for y, by in by_year.items()} for r, by_year in towns.items()}
    cells: dict[tuple[int, str], list[str]] = {}
    for region, by_year in towns.items():
        for year, by_county in by_year.items():
            for county in by_county:
                cells.setdefault((year, county), []).append(region)
    for (year, county), regions in cells.items():
        target = counties.get(county, {}).get(year)
        if target is None:
            continue
        raw = {r: towns[r][year][county] for r in regions}
        total = sum(raw.values())
        exact = {r: v * target / total for r, v in raw.items()}
        scaled = {r: int(v) for r, v in exact.items()}
        short = target - sum(scaled.values())
        for r in sorted(regions, key=lambda r: (scaled[r] - exact[r], r))[:short]:
            scaled[r] += 1
        for r in regions:
            out[r][year][county] = scaled[r]
    return out


def region_totals(towns: Towns) -> Series:
    """Region -> year -> population, summed over old counties."""
    return {region: {year: sum(by_county.values()) for year, by_county in by_year.items()}
            for region, by_year in towns.items()}


def stitch(s10: Series, s20: Series, ct: Series | None = None) -> Series:
    """One series per place. `ct` adds the Connecticut regions before 2020."""
    out: Series = {}
    for series, lo, hi in ((s10, 2010, 2019), (s20, 2020, 9999)):
        for fips, by_year in series.items():
            for year, pop in by_year.items():
                if lo <= year <= hi:
                    out.setdefault(fips, {})[year] = pop
    for fips, by_year in (ct or {}).items():
        for year, pop in by_year.items():
            if year < 2020:
                out.setdefault(fips, {})[year] = pop
    return out


def _get(url: str, key: str) -> str:
    return http.fetch(url, cache_key=key).decode("latin-1")


def read_all() -> Series:
    """FIPS -> year -> population, July 1, 2010 to the latest year."""
    return stitch(
        parse_2010s(_get(URL_2010S, "pop/cc-est2020int-agesex-all.csv")),
        parse_2020s(_get(URL_2020S, "pop/co-est2025-alldata.csv")),
        ct=region_totals(read_towns()),
    )


def read_names() -> dict[str, tuple[str, str]]:
    """FIPS -> (county name, state postal code)."""
    return parse_names(_get(URL_2020S, "pop/co-est2025-alldata.csv"))


def read_towns() -> Towns:
    """Connecticut town population by region, year and old county, 2010 to 2020."""
    gaz = ctregions.read_gazetteer()
    towns = parse_towns_2010s(_get(URL_TOWNS_2010S, "pop/SUB-EST2020_ALL.csv"), gaz)
    counties = parse_ct_counties_2010s(_get(URL_2010S, "pop/cc-est2020int-agesex-all.csv"))
    return scale_towns(towns, counties)
