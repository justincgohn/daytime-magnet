import json
from pathlib import Path

import pytest

from dm import config, measure

CASES = json.loads((Path(__file__).resolve().parents[2] / "shared" / "measure-cases.json").read_text())


def _county(name: str) -> dict:
    for case in CASES["counties"]:
        if case["name"] == name:
            return case
    raise KeyError(name)


def _check(got: dict, expected: dict) -> None:
    assert set(got) == set(expected)
    for key, want in expected.items():
        if want is None:
            assert got[key] is None, key
        elif isinstance(want, int) and not isinstance(want, bool):
            assert got[key] == want and isinstance(got[key], int), key
        else:
            assert got[key] == pytest.approx(want, rel=1e-9, abs=1e-9), key


def _run(name: str) -> None:
    case = _county(name)
    i = case["inputs"]
    _check(measure.derive(i["j"], i["r"], i["i"], i["pop"]), case["expected"])


def _merge(files: dict) -> dict:
    """Sum every file's pairs into one dict, as lodes.all_pairs does."""
    out: dict[tuple[str, str], int] = {}
    for rows in files.values():
        for w, h, n in rows:
            out[(w, h)] = out.get((w, h), 0) + n
    return out


def _totals(case: dict) -> dict:
    got = measure.totals(_merge(case["files"]), skip_states=case["missing_states"])
    return {fips: list(v) for fips, v in got.items()}


def test_cases_use_the_config_cuts():
    assert CASES["change_cuts"] == list(config.CHANGE_CUTS)
    assert CASES["outside_cuts"] == list(config.OUTSIDE_CUTS)
    assert measure.CLASS_LABELS == CASES["class_labels"]


def test_draw_county():
    _run("draw")


def test_bedroom_county():
    _run("bedroom")


def test_about_even_county():
    _run("about_even")


def test_cross_state_counted_once():
    case = CASES["cross_state"]
    got = _totals(case)
    assert got == case["expected"]
    jobs = sum(v[0] for v in got.values())
    residents = sum(v[1] for v in got.values())
    assert jobs == residents == sum(n for rows in case["files"].values() for _, _, n in rows)


def test_missing_state_year_is_null():
    _run("missing_state_year")
    case = CASES["missing_state"]
    assert _totals(case) == case["expected"]
    assert measure.missing_states(2016) == set()
    assert measure.missing_states(2017) == {"02"}
    assert measure.missing_states(case["year"]) == {"02", "26"}
    # Without the missing list the Michigan county gets a partial total.
    assert measure.totals(_merge(case["files"]))["26115"] == (0, 400, 0)


def test_zero_residents():
    _run("zero_residents")
    _run("zero_population")
    _run("population_missing")


def test_boundaries_go_toward_zero():
    for name in ("boundary_minus_15", "boundary_minus_5", "boundary_5", "boundary_15"):
        _run(name)
    for value, want in CASES["classify"]:
        assert measure.class_of(value, config.CHANGE_CUTS) == want, value
    for value, want in CASES["outside_classify"]:
        assert measure.outside_class_of(value, config.OUTSIDE_CUTS) == want, value


def test_top_flows_exclude_self_and_tie_by_fips():
    case = CASES["top_flows"]
    pairs = {(w, h): n for w, h, n in case["pairs"]}
    for want in case["expected"]:
        got = measure.top_flows(pairs, case["fips"], want["direction"], n=want["n"])
        assert [list(f) for f in got] == want["flows"], want
    assert measure.top_flows(pairs, case["fips"], "in") == measure.top_flows(pairs, case["fips"], "in", n=15)
    with pytest.raises(ValueError):
        measure.top_flows(pairs, case["fips"], "sideways")


def test_ms_share_flag():
    case = CASES["ms_share"]
    by_year = {int(y): {(w, h): n for w, h, n in rows} for y, rows in case["pairs_by_year"].items()}
    for want in case["expected"]:
        got = measure.ms_share(by_year, want["fips"])
        assert got == pytest.approx(want["ms_share"], rel=1e-9, abs=1e-9), want
        assert (got >= config.MS_FLAG) is want["flag"], want
    assert measure.ms_share({}, "39095") == 0.0


def test_ms_share_leaves_out_a_closed_gap():
    # Massachusetts is missing in 2010 only. It has no year before its gap,
    # and it has data after it, so it never adds to ms_share.
    pairs = {2011: {("25017", "33011"): 30, ("33011", "33011"): 100, ("33015", "33011"): 70}}
    assert measure.ms_share(pairs, "33011") == 0.0


def test_gap_share():
    # The share of out-commuters who worked in the state in the first year
    # after its gap (Massachusetts: 2011).
    pairs = {
        2010: {("33015", "33011"): 50},
        2011: {("25017", "33011"): 30, ("33011", "33011"): 100, ("33015", "33011"): 70},
    }
    assert measure.gap_share(pairs, "33011", "ma") == pytest.approx(0.3)
    assert measure.gap_share(pairs, "25017", "ma") == 0.0  # inside the state
    assert measure.gap_share({}, "33011", "ma") == 0.0
    assert measure.closed_gaps() == {"ma": 2011}
