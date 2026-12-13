from pathlib import Path

from dm import ctregions, http

FIX = Path(__file__).parent / "fixtures"


def _gaz():
    return ctregions.parse_gazetteer((FIX / "ct_gazetteer_sample.txt").read_text())


def test_gazetteer_maps_town_codes_to_planning_regions():
    gaz = _gaz()
    assert gaz["01080"] == "09110"  # Andover, Capitol
    assert gaz["02060"] == "09110"  # Avon, Capitol
    assert gaz["57320"] == "09130"  # Old Saybrook
    assert gaz["34250"] == "09180"  # Groton
    assert gaz["43370"] == "09160"  # Litchfield
    assert "00000" not in gaz  # "County subdivisions not defined" water rows


def test_read_gazetteer_fetches_one_file(monkeypatch):
    seen = []

    def fake_fetch(url, cache_key=None, **kw):
        seen.append(cache_key)
        return (FIX / "ct_gazetteer_sample.txt").read_bytes()

    monkeypatch.setattr(http, "fetch", fake_fetch)
    assert ctregions.read_gazetteer()["01080"] == "09110"
    assert seen == ["ct/gaz_cousubs_09.txt"]
