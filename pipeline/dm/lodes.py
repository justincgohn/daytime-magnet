"""LODES 8 reader: block lookup, origin-destination county pairs, WAC totals.

Blocks map to counties only through each state's crosswalk (`cty`), never
through the first five digits of a geocode (Connecticut's differ). Aux files
hold jobs in one state whose home block is in another state, so both the work
and the home block go through a national lookup built from every state's
crosswalk.
"""

from __future__ import annotations

import csv
import os

import duckdb

from dm import config, http


def _url(rel: str) -> str:
    return f"{config.LODES_BASE}/{rel}"


def _get(rel: str):
    """Local path of a LODES file, downloaded once. Tests replace this."""
    return http.fetch_to_file(_url(rel), "lodes/" + rel.replace("/", "_"))


def _od_rel(st: str, year: int, part: str) -> str:
    return f"{st}/od/{st}_od_{part}_JT01_{year}.csv.gz"


def available(st: str, year: int) -> bool:
    """False when LODES 8 has no file for this state and year (config.MISSING)."""
    return year not in config.MISSING.get(st, ())


def probe(st: str, year: int) -> bool:
    """Ask the real server whether the main file exists and is not a stub.

    A main file under config.STUB_BYTES counts as missing (Massachusetts
    2010). A file whose size the server does not send counts as present.
    """
    size = http.head_size(_url(_od_rel(st, year, "main")))
    return size is not None and (size < 0 or size >= config.STUB_BYTES)


def block_lookup():
    """Path of the national block to county parquet; built once from all crosswalks."""
    out = config.CACHE_DIR / "blocks.parquet"
    if out.is_file():
        return out
    out.parent.mkdir(parents=True, exist_ok=True)
    tmp = out.with_name(out.name + ".tmp")
    con = duckdb.connect()
    parts = []
    for st in config.STATES:
        path = _get(f"{st}/{st}_xwalk.csv.gz")
        parts.append(
            f"select tabblk2020 as block, cty from read_csv('{path}', header=true, all_varchar=true)"
        )
    con.execute(f"copy ({' union all '.join(parts)}) to '{tmp}' (format parquet)")
    con.close()
    os.replace(tmp, out)
    return out


def _read_od(con, path, lookup: str) -> list[tuple[str, str, int]]:
    con.execute(
        f"""
        create or replace temp table od as
        select w_geocode as w, h_geocode as h, cast(S000 as bigint) as n
        from read_csv('{path}', header=true, all_varchar=true)
        """
    )
    bad = con.execute(
        f"""
        select distinct b from (
          select od.w as b from od left join '{lookup}' lw on lw.block = od.w where lw.block is null
          union
          select od.h as b from od left join '{lookup}' lh on lh.block = od.h where lh.block is null
        ) order by b limit 5
        """
    ).fetchall()
    if bad:
        raise ValueError(
            f"{path}: blocks with no match in the national block lookup, e.g. "
            + ", ".join(b for (b,) in bad)
        )
    rows = con.execute(
        f"""
        select lw.cty, lh.cty, sum(od.n)::bigint
        from od
        join '{lookup}' lw on lw.block = od.w
        join '{lookup}' lh on lh.block = od.h
        group by 1, 2 order by 1, 2
        """
    ).fetchall()
    return [(w, h, int(n)) for w, h, n in rows]


def pairs(st: str, year: int, part: str) -> list[tuple[str, str, int]]:
    """County pairs (work_fips, home_fips, workers) for one state file, cached as CSV."""
    if part not in ("main", "aux"):
        raise ValueError(f"part must be 'main' or 'aux', got {part!r}")
    cache = config.CACHE_DIR / "pairs" / f"{st}_{part}_{year}.csv"
    if cache.is_file():
        with open(cache, newline="") as f:
            r = csv.reader(f)
            next(r)
            return [(w, h, int(n)) for w, h, n in r]
    lookup = block_lookup()
    path = _get(_od_rel(st, year, part))
    con = duckdb.connect()
    try:
        rows = _read_od(con, path, str(lookup))
    finally:
        con.close()
    cache.parent.mkdir(parents=True, exist_ok=True)
    tmp = cache.with_name(cache.name + ".tmp")
    with open(tmp, "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["work_fips", "home_fips", "workers"])
        w.writerows(rows)
    os.replace(tmp, cache)
    return rows


def wac_total(st: str, year: int) -> int:
    """Sum of C000 (all jobs, JT01) in the state's WAC file."""
    path = _get(f"{st}/wac/{st}_wac_S000_JT01_{year}.csv.gz")
    con = duckdb.connect()
    try:
        (total,) = con.execute(
            f"select coalesce(sum(cast(C000 as bigint)), 0) from read_csv('{path}', header=true, all_varchar=true)"
        ).fetchone()
    finally:
        con.close()
    return int(total)


def all_pairs(year: int) -> dict[tuple[str, str], int]:
    """(work_fips, home_fips) -> workers across every available state, main plus aux."""
    out: dict[tuple[str, str], int] = {}
    for st in config.STATES:
        if not available(st, year):
            continue
        for part in ("main", "aux"):
            for w, h, n in pairs(st, year, part):
                out[(w, h)] = out.get((w, h), 0) + n
    return out
