"""Rebuild the tiny LODES fixtures under fixtures/lodes. Run: uv run python pipeline/tests/fixtures/make_lodes_fixtures.py"""
import gzip
from pathlib import Path

root = Path(__file__).parent / "lodes"
root.mkdir(exist_ok=True)


def write(rel, header, rows):
    path = root / rel
    path.parent.mkdir(parents=True, exist_ok=True)
    text = ",".join(header) + "\n" + "".join(",".join(map(str, r)) + "\n" for r in rows)
    with gzip.open(path, "wt", newline="") as f:
        f.write(text)


XW = ["tabblk2020", "st", "cty"]
# Made-up blocks. Connecticut block 09001... has cty 09190 (prefix differs).
write("ri/ri_xwalk.csv.gz", XW, [("440010001000001", "44", "44001"), ("440070001000001", "44", "44007")])
write("ct/ct_xwalk.csv.gz", XW, [("090010001000001", "09", "09190"), ("090030001000001", "09", "09110")])
write("ak/ak_xwalk.csv.gz", XW, [("020200001000001", "02", "02020")])

OD = ["w_geocode", "h_geocode", "S000", "SA01"]
write("ri/od/ri_od_main_JT01_2020.csv.gz", OD, [
    ("440010001000001", "440070001000001", 5, 0),
    ("440010001000001", "440010001000001", 3, 0),
])
write("ri/od/ri_od_aux_JT01_2020.csv.gz", OD, [
    ("440010001000001", "090010001000001", 2, 0),
    ("440070001000001", "090030001000001", 4, 0),
])
write("ri/wac/ri_wac_S000_JT01_2020.csv.gz", ["w_geocode", "C000", "CA01"], [
    ("440010001000001", 10, 0), ("440070001000001", 4, 0),
])
write("ct/od/ct_od_main_JT01_2020.csv.gz", OD, [
    ("090010001000001", "090010001000001", 7, 0),
    ("090010001000001", "090030001000001", 1, 0),
])
write("ct/od/ct_od_aux_JT01_2020.csv.gz", OD, [
    ("090030001000001", "440010001000001", 6, 0),
])
write("ct/wac/ct_wac_S000_JT01_2020.csv.gz", ["w_geocode", "C000", "CA01"], [
    ("090010001000001", 8, 0), ("090030001000001", 6, 0),
])
# A state file with a home block no crosswalk knows.
write("ri/od/ri_od_main_JT01_2019.csv.gz", OD, [("440010001000001", "999990001000001", 1, 0)])
