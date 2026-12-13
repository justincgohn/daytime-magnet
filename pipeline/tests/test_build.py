"""The build on a tiny synthetic run: contract shapes, missing years, no NaN, sizes."""

import dataclasses
import json
import math
from pathlib import Path

import duckdb
import pytest

from dm import build, config, geography, measure

YEARS = range(2015, 2023)  # 2015 to 2022: Alaska missing from 2017, Michigan in 2022
ANCHORAGE, WAYNE, LUCAS = "02020", "26163", "39095"
MANHATTAN, BROOKLYN = "36061", "36047"
TRAVIS, WILLIAMSON, LOVING = "48453", "48491", "48301"
# Forty more Texas counties, so Travis has many partners (flow file size).
TX_MORE = tuple(f"48{n:03d}" for n in range(1, 81, 2))[:40]
COUNTIES = (ANCHORAGE, WAYNE, LUCAS, MANHATTAN, BROOKLYN, TRAVIS, WILLIAMSON, LOVING, *TX_MORE)
ALIASES = {"manhattan": MANHATTAN, "brooklyn": BROOKLYN}

REPO = Path(__file__).resolve().parents[2]


def _pairs(year: int) -> dict[tuple[str, str], int]:
    k = year - 2014
    p = {
        (MANHATTAN, MANHATTAN): 900 + k,
        (MANHATTAN, BROOKLYN): 500 + k,
        (BROOKLYN, BROOKLYN): 300,
        (BROOKLYN, MANHATTAN): 50,
        (TRAVIS, TRAVIS): 400,
        (TRAVIS, WILLIAMSON): 200 + k,
        (WILLIAMSON, WILLIAMSON): 150,
        (WILLIAMSON, TRAVIS): 40,
        (LOVING, LOVING): 0 + k,
        (TRAVIS, LOVING): 3,
        (ANCHORAGE, ANCHORAGE): 700,
        (TRAVIS, ANCHORAGE): 6,  # an Alaska resident working in Texas: in the TX aux file
        (WAYNE, WAYNE): 800,
        (WAYNE, LUCAS): 40,  # Lucas residents working in Michigan
        (LUCAS, LUCAS): 600,
        (LUCAS, WAYNE): 20,
        (TRAVIS, LUCAS): 10,
    }
    for n, f in enumerate(TX_MORE):
        p[(TRAVIS, f)] = 11 + n + k
        p[(f, TRAVIS)] = 12 + n
        p[(f, f)] = 30
    # A state with no file that year: its own files are gone. Only other
    # states' aux pairs with homes there remain.
    for fips in measure.missing_states(year):
        p = {(w, h): n for (w, h), n in p.items() if w[:2] != fips}
    return p


def _inputs(**over) -> build.Inputs:
    pop = {f: {y: 10_000 + 1_000 * n + 10 * (y - 2015) for y in range(2015, 2024)} for n, f in enumerate(COUNTIES)}
    names = {f: (f"County {f}", geography.STATE_ABBR[f[:2]]) for f in COUNTIES}
    base = dict(
        pairs={y: _pairs(y) for y in YEARS},
        pop=pop,
        names=names,
        shapes=set(COUNTIES),
        lodes_last=2022,
        popest_last=2023,
        generated="2026-12-13",
        aliases=ALIASES,
    )
    base.update(over)
    return build.Inputs(**base)


@pytest.fixture(scope="module")
def out():
    return build.assemble(_inputs())


def test_data_through_popest_capped_at_last_lodes_year():
    # Population runs a year past LODES. The exhibit must not say "through 2023"
    # when the years end at 2022.
    assert build.assemble(_inputs())["meta"]["data_through"]["popest"] == 2022
    assert build.assemble(_inputs(popest_last=2021))["meta"]["data_through"]["popest"] == 2021


def test_contract_shapes(out):
    assert set(out) == {"meta", "counties", "aliases", "flows"}
    meta, counties, flows = out["meta"], out["counties"], out["flows"]
    years = list(YEARS)

    assert meta["generated"] == "2026-12-13"
    assert meta["years"] == years
    assert meta["classes"] == {"change": list(config.CHANGE_CUTS), "outside": list(config.OUTSIDE_CUTS)}
    assert meta["missing"] == {"02": list(range(2017, 2023)), "26": [2022]}
    assert meta["data_through"] == {"lodes": 2022, "popest": 2022}
    assert meta["sources"]
    for src in meta["sources"].values():
        assert set(src) == {"publisher", "series", "url"}

    assert counties["years"] == years
    assert set(counties["counties"]) == set(COUNTIES)
    for fips, c in counties["counties"].items():
        assert {"name", "state", "j", "r", "i", "pop"} <= set(c) <= {"name", "state", "j", "r", "i", "pop", "ms_share", "gap_share"}
        for key in ("j", "r", "i", "pop"):
            assert len(c[key]) == len(years), (fips, key)

    assert set(flows) == set(COUNTIES)
    for fips, f in flows.items():
        assert set(f) == {"in", "out"}
        for direction in ("in", "out"):
            for year, rows in f[direction].items():
                assert isinstance(year, str) and int(year) in YEARS
                assert len(rows) <= config.TOP_FLOWS
                for partner, workers in rows:
                    assert partner in counties["counties"] and partner != fips
                    assert isinstance(workers, int) and workers > 0
                assert [w for _, w in rows] == sorted((w for _, w in rows), reverse=True)


def test_values_match_measure_totals(out):
    c = out["counties"]["counties"]
    k = list(YEARS).index(2020)
    t = measure.totals(_pairs(2020), skip_states=measure.missing_states(2020))
    for fips in (MANHATTAN, BROOKLYN, TRAVIS, LUCAS):
        assert (c[fips]["j"][k], c[fips]["r"][k], c[fips]["i"][k]) == t[fips]
    assert c[MANHATTAN]["pop"][k] == 10_000 + 3_000 + 50


def test_missing_state_years_are_null(out):
    c = out["counties"]["counties"]
    years = list(YEARS)
    for y in years:
        k = years.index(y)
        ak = c[ANCHORAGE]["j"][k], c[ANCHORAGE]["r"][k], c[ANCHORAGE]["i"][k]
        mi = c[WAYNE]["j"][k], c[WAYNE]["r"][k], c[WAYNE]["i"][k]
        assert (ak == (None, None, None)) == (y >= 2017)
        assert (mi == (None, None, None)) == (y >= 2022)
        assert c[ANCHORAGE]["pop"][k] is not None
    assert sorted(out["flows"][ANCHORAGE]["in"]) == ["2015", "2016"]
    assert "2022" not in out["flows"][WAYNE]["out"]


def test_flows_drop_pairs_touching_a_missing_state(out):
    lucas_out = out["flows"][LUCAS]["out"]
    assert [WAYNE, 40] in lucas_out["2021"]
    assert all(p[:2] != "26" for p, _ in lucas_out["2022"])
    travis_in = out["flows"][TRAVIS]["in"]
    assert all(p != ANCHORAGE for p, _ in travis_in.get("2017", []))
    # Travis 2022 jobs leave out the Alaska resident.
    k = list(YEARS).index(2022)
    t = out["counties"]["counties"][TRAVIS]
    assert t["j"][k] == sum(n for (w, h), n in _pairs(2022).items() if w == TRAVIS and h != ANCHORAGE)


def test_flow_order_and_cut(out):
    rows = out["flows"][TRAVIS]["out"]["2020"]
    assert len(rows) == config.TOP_FLOWS
    assert rows[0] == [TX_MORE[-1], 12 + 39]
    # Williamson (48491) ties TX_MORE[28] (48057) at 40: the lower FIPS comes first.
    assert rows.index([TX_MORE[28], 40]) + 1 == rows.index([WILLIAMSON, 40])
    rows = out["flows"][TRAVIS]["in"]["2020"]
    assert len(rows) == config.TOP_FLOWS
    assert rows[0] == [WILLIAMSON, 206]
    assert rows[1] == [TX_MORE[-1], 11 + 39 + 6]


def test_ms_share_flag(out):
    c = out["counties"]["counties"]
    # Lucas 2021 out-commuters: 40 to Wayne, 10 to Travis. 2016: none to Alaska.
    assert c[LUCAS]["ms_share"] == pytest.approx(0.8)
    assert "ms_share" not in c[MANHATTAN]
    assert "ms_share" not in c[WAYNE]  # inside Michigan counts 0 for Michigan


def test_every_county_has_shape_and_population(out):
    assert set(out["counties"]["counties"]) == set(COUNTIES)
    for c in out["counties"]["counties"].values():
        assert all(isinstance(v, int) for v in c["pop"])

    pop = _inputs().pop
    del pop[LOVING][2018]
    with pytest.raises(build.BuildError, match="48301"):
        build.assemble(_inputs(pop=pop))

    with pytest.raises(build.BuildError, match="48453"):
        build.assemble(_inputs(shapes=set(COUNTIES) - {TRAVIS}))

    pairs = {y: _pairs(y) for y in YEARS}
    pairs[2016] = {k: v for k, v in pairs[2016].items() if LOVING not in k}
    with pytest.raises(build.BuildError, match="48301"):
        build.assemble(_inputs(pairs=pairs))

    names = dict(_inputs().names)
    del names[BROOKLYN]
    with pytest.raises(build.BuildError, match="36047"):
        build.assemble(_inputs(names=names))


def _walk(x):
    if isinstance(x, dict):
        for v in x.values():
            yield from _walk(v)
    elif isinstance(x, list):
        for v in x:
            yield from _walk(v)
    else:
        yield x


def test_no_nan_in_output(out, tmp_path):
    for v in _walk(out):
        assert not (isinstance(v, float) and (math.isnan(v) or math.isinf(v)))
    build.write(out, tmp_path)
    for path in tmp_path.rglob("*.json"):
        text = path.read_text()
        assert "NaN" not in text and "Infinity" not in text
        json.loads(text)


def test_aliases_resolve(out):
    assert out["aliases"] == ALIASES
    for name, fips in out["aliases"].items():
        assert name == name.lower()
        assert fips in out["counties"]["counties"]
    with pytest.raises(build.BuildError, match="nowhere"):
        build.assemble(_inputs(aliases={"nowhere": "99999"}))


def test_shipped_aliases_resolve_to_shapes():
    topo = json.loads((REPO / "site" / "data" / "counties.topo.json").read_text())
    shapes = {g["id"] for g in topo["objects"]["counties"]["geometries"]}
    assert len(shapes) == 3144
    assert build.ALIASES
    for name, fips in build.ALIASES.items():
        assert name == name.lower() and name.strip() == name
        assert fips in shapes, name
    assert build.ALIASES["manhattan"] == "36061"
    assert build.ALIASES["dc"] == "11001"


def test_flow_files_under_15kb(out, tmp_path):
    sizes = build.write(out, tmp_path)
    flow_files = list((tmp_path / "flows").glob("*.json"))
    assert len(flow_files) == len(COUNTIES)
    for path in flow_files:
        assert path.stat().st_size < 15 * 1024, path.name
    # Worst case: 15 years, 15 partners each way, 5-digit counts.
    big = {"in": {str(y): [["48453", 999_999]] * 15 for y in range(2010, 2025)}}
    big["out"] = big["in"]
    assert len(build.dumps(big).encode()) < 15 * 1024
    assert set(sizes) >= {"meta.json", "counties.json", "aliases.json"}


def test_write_replaces_old_flow_files(out, tmp_path):
    (tmp_path / "flows").mkdir()
    (tmp_path / "flows" / "99999.json").write_text("{}")
    build.write(out, tmp_path)
    assert not (tmp_path / "flows" / "99999.json").exists()


def test_check_probe():
    def agree(st, year):
        return lodes_available(st, year)

    build.check_probe(agree, range(2015, 2023))

    def disagree(st, year):
        return not (st == "mi" and year == 2021) and lodes_available(st, year)

    with pytest.raises(build.BuildError, match="mi 2021"):
        build.check_probe(disagree, range(2015, 2023))


def lodes_available(st, year):
    return year not in config.MISSING.get(st, ())


def test_check_wac():
    build.check_wac({("ri", 2020): 10, ("ct", 2020): 7}, {("ri", 2020): 10, ("ct", 2020): 7})
    with pytest.raises(build.BuildError, match="ct 2020"):
        build.check_wac({("ri", 2020): 10, ("ct", 2020): 7}, {("ri", 2020): 10, ("ct", 2020): 8})


def test_check_unique_blocks(tmp_path):
    good, bad = tmp_path / "good.parquet", tmp_path / "bad.parquet"
    con = duckdb.connect()
    con.execute(f"copy (select * from (values ('1','44001'),('2','44003')) t(block, cty)) to '{good}' (format parquet)")
    con.execute(f"copy (select * from (values ('1','44001'),('1','44003')) t(block, cty)) to '{bad}' (format parquet)")
    con.close()
    build.check_unique_blocks(good)
    with pytest.raises(build.BuildError, match="duplicate"):
        build.check_unique_blocks(bad)


def test_class_shares(out):
    shares = build.class_shares(out, 2020)
    assert set(shares) == {"change", "outside"}
    for counts in shares.values():
        assert len(counts) == 5
    total = sum(shares["change"])
    assert total == len(COUNTIES) - 1  # Anchorage has no data in 2020


def test_summary(out, tmp_path):
    sizes = build.write(out, tmp_path)
    lines = build.summary(out, sizes)
    text = "\n".join(lines)
    assert f"Counties: {len(COUNTIES)}" in text
    assert "Years: 2015 to 2022" in text
    assert "Missing state years: AK 2017 to 2022, MI 2022" in text
    assert "Largest flow file" in text
    assert "Total size" in text
    assert "workers outside their county" in text


def test_dataclass_has_expected_fields():
    names = {f.name for f in dataclasses.fields(build.Inputs)}
    assert names == {"pairs", "pop", "names", "shapes", "lodes_last", "popest_last", "generated", "aliases"}


def test_last_lodes_year():
    def probe(st, year):
        assert st not in config.MISSING
        return year <= 2024

    assert build._last_lodes_year(probe) == 2024


# Ruling 15: Massachusetts 2010 is a missing state year.
MIDDLESEX, HILLSBOROUGH, ROCKINGHAM = "25017", "33011", "33015"
MA_YEARS = range(2010, 2013)


def _ma_pairs(year: int) -> dict[tuple[str, str], int]:
    p = {
        (MIDDLESEX, MIDDLESEX): 1000,
        (MIDDLESEX, HILLSBOROUGH): 30,  # New Hampshire residents working in Massachusetts
        (HILLSBOROUGH, MIDDLESEX): 5,
        (HILLSBOROUGH, HILLSBOROUGH): 100,
        (ROCKINGHAM, HILLSBOROUGH): 70,
        (ROCKINGHAM, ROCKINGHAM): 200,
        (HILLSBOROUGH, ROCKINGHAM): 11,
    }
    for fips in measure.missing_states(year):
        p = {(w, h): n for (w, h), n in p.items() if w[:2] != fips}
    return p


@pytest.fixture(scope="module")
def ma_out():
    fips = (MIDDLESEX, HILLSBOROUGH, ROCKINGHAM)
    return build.assemble(_inputs(
        pairs={y: _ma_pairs(y) for y in MA_YEARS},
        pop={f: {y: 50_000 for y in MA_YEARS} for f in fips},
        names={f: (f"County {f}", geography.STATE_ABBR[f[:2]]) for f in fips},
        shapes=set(fips), lodes_last=2012, popest_last=2012, aliases={},
    ))


def test_massachusetts_2010_is_missing(ma_out):
    assert ma_out["meta"]["missing"] == {"25": [2010]}
    c = ma_out["counties"]["counties"]
    m = c[MIDDLESEX]
    assert (m["j"][0], m["r"][0], m["i"][0]) == (None, None, None)
    assert m["j"][1] == 1030 and m["pop"][0] == 50_000
    # Hillsborough 2010 leaves out every pair touching Massachusetts.
    h = c[HILLSBOROUGH]
    assert (h["j"][0], h["r"][0], h["i"][0]) == (111, 170, 100)
    assert (h["j"][1], h["r"][1], h["i"][1]) == (116, 200, 100)
    assert "2010" not in ma_out["flows"][MIDDLESEX]["in"]
    assert all(p[:2] != "25" for p, _ in ma_out["flows"][HILLSBOROUGH]["out"]["2010"])
    assert [MIDDLESEX, 30] in ma_out["flows"][HILLSBOROUGH]["out"]["2011"]


def test_massachusetts_gap_flag(ma_out):
    c = ma_out["counties"]["counties"]
    # Hillsborough 2011 out-commuters: 30 to Middlesex, 70 to Rockingham.
    assert c[HILLSBOROUGH]["gap_share"] == {"25": 0.3}
    assert "ms_share" not in c[HILLSBOROUGH]
    assert "gap_share" not in c[MIDDLESEX]  # inside Massachusetts
    assert "gap_share" not in c[ROCKINGHAM]  # its 11 out-commuters all work in New Hampshire
