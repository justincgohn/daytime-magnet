"""Paths, identity, sources and thresholds."""

from pathlib import Path

CACHE_DIR = Path.home() / "Library" / "Caches" / "daytime-magnet"

# <repo root>/site/data, found from this file, not the working directory.
SITE_DATA = Path(__file__).resolve().parents[2] / "site" / "data"

USER_AGENT = "CRE-data-research-script research@example.org"

FIRST_YEAR = 2010

LODES_BASE = "https://lehd.ces.census.gov/data/lodes/LODES8"

# 50 states plus DC, lower-case postal codes, as LODES file names use them.
STATES = (
    "al ak az ar ca co ct de dc fl ga hi id il in ia ks ky la me md ma mi mn "
    "ms mo mt ne nv nh nj nm ny nc nd oh ok or pa ri sc sd tn tx ut vt va wa "
    "wv wi wy"
).split()

# State years with no LODES 8 files. Open ended: the year after the last file.
# Massachusetts 2010 (ruling 15): the server has files, but they are stubs.
# The main file holds 4 rows and 178 bytes, so the year counts as missing.
MISSING = {
    "ak": range(2017, 2100),
    "mi": range(2022, 2100),
    "ma": range(2010, 2011),
}

# A main file smaller than this is a stub and counts as missing. The smallest
# real main file (DC) is about 690 KB.
STUB_BYTES = 10_000

# Class cuts. Workday change per 100 residents, and share working outside (percent).
CHANGE_CUTS = (-15, -5, 5, 15)
OUTSIDE_CUTS = (30, 45, 60, 75)

# Small-number note: population under SMALL_POP.
SMALL_POP = 10_000

# Tables show flows of at least MIN_FLOW workers. Flow files keep TOP_FLOWS partners each way.
MIN_FLOW = 10
TOP_FLOWS = 15

# A county gets a missing-state note when this share of its out-commuters
# worked in a state that is missing: Michigan in 2021 and Alaska in 2016
# summed (ms_share), or Massachusetts in 2011, the year after its gap (gap_share).
MS_FLAG = 0.02
