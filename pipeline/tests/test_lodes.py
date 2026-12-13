import shutil
from pathlib import Path

import pytest

from dm import config, lodes

FIX = Path(__file__).parent / "fixtures" / "lodes"


@pytest.fixture(autouse=True)
def offline(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "CACHE_DIR", tmp_path / "cache")
    monkeypatch.setattr(config, "STATES", ["ri", "ct", "ak"])
    calls = []

    def fake_get(rel):
        calls.append(rel)
        return FIX / rel

    monkeypatch.setattr(lodes, "_get", fake_get)
    return calls


def test_pairs_use_crosswalk_not_prefix():
    got = lodes.pairs("ct", 2020, "main")
    # Block prefix 09001 maps to planning region 09190.
    assert ("09190", "09190", 7) in got
    assert ("09190", "09110", 1) in got
    assert not any(w == "09001" or h == "09001" for w, h, _ in got)


def test_aux_holds_out_of_state_homes():
    got = sorted(lodes.pairs("ri", 2020, "aux"))
    assert got == [("44001", "09190", 2), ("44007", "09110", 4)]
    main = sorted(lodes.pairs("ri", 2020, "main"))
    assert main == [("44001", "44001", 3), ("44001", "44007", 5)]


def test_all_pairs_skips_missing_state():
    got = lodes.all_pairs(2020)  # ak is missing from 2017, no ak OD fixtures exist
    assert got[("44001", "44007")] == 5
    assert got[("09190", "09190")] == 7
    assert got[("09110", "44001")] == 6
    assert not any(w.startswith("02") for w, _ in got)
    assert sum(got.values()) == 28


def test_wac_total_matches_od_total():
    for st in ("ri", "ct"):
        od = sum(n for *_, n in lodes.pairs(st, 2020, "main") + lodes.pairs(st, 2020, "aux"))
        assert lodes.wac_total(st, 2020) == od


def test_available_reads_missing():
    assert lodes.available("ak", 2016) is True
    assert lodes.available("ak", 2017) is False
    assert lodes.available("mi", 2021) is True
    assert lodes.available("mi", 2022) is False
    assert lodes.available("ri", 2024) is True


def test_unmatched_block_raises():
    with pytest.raises(ValueError, match="999990001000001"):
        lodes.pairs("ri", 2019, "main")


def test_leading_zeros_survive():
    assert all(len(w) == 5 and len(h) == 5 for w, h, _ in lodes.pairs("ct", 2020, "main"))


def test_lookup_and_pairs_are_cached(offline):
    lodes.pairs("ri", 2020, "main")
    n = len(offline)
    assert (config.CACHE_DIR / "blocks.parquet").is_file()
    assert (config.CACHE_DIR / "pairs" / "ri_main_2020.csv").is_file()
    lodes.pairs("ri", 2020, "main")
    assert len(offline) == n  # second call touches no source file


def test_bad_part_rejected():
    with pytest.raises(ValueError):
        lodes.pairs("ri", 2020, "both")


def test_probe_uses_main_file_url(monkeypatch):
    seen = []
    monkeypatch.setattr(lodes.http, "head_size", lambda url: seen.append(url) or 700_000)
    assert lodes.probe("ri", 2024) is True
    assert seen == [f"{config.LODES_BASE}/ri/od/ri_od_main_JT01_2024.csv.gz"]


def test_probe_counts_a_stub_file_as_missing(monkeypatch):
    # Massachusetts 2010: the server has a 178-byte main file with 4 rows.
    for size, want in ((178, False), (None, False), (9_999, False), (10_000, True), (690_132, True)):
        monkeypatch.setattr(lodes.http, "head_size", lambda url, size=size: size)
        assert lodes.probe("ma", 2010) is want, size
