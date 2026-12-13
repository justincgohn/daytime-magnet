# Data sources

## Census LEHD LODES 8

Base URL: `https://lehd.ces.census.gov/data/lodes/LODES8`. Checked against the real server on 2026-12-13 with Rhode Island 2024 and the Connecticut crosswalk. All paths below returned 200. No path differed from the plan.

| File | Path | Columns we use |
|---|---|---|
| Crosswalk | `{st}/{st}_xwalk.csv.gz` | `tabblk2020`, `cty` |
| OD main | `{st}/od/{st}_od_main_JT01_{year}.csv.gz` | `w_geocode`, `h_geocode`, `S000` |
| OD aux | `{st}/od/{st}_od_aux_JT01_{year}.csv.gz` | `w_geocode`, `h_geocode`, `S000` |
| WAC | `{st}/wac/{st}_wac_S000_JT01_{year}.csv.gz` | `C000` |

`{st}` is the lower-case postal code, including `dc`. Crosswalks exist for all 51, including `ak` and `mi`.

### Quirks found

- Geocodes are 15-digit block IDs. Read them as text. A leading zero is part of the ID (Connecticut starts `09`).
- The crosswalk has 41 columns. `cty` is the 5-digit county code. Rhode Island: 25,649 blocks, one row each.
- Main holds jobs where work and home are both in the state. Aux holds jobs in the state whose home block is in another state. Rhode Island 2024 aux has no Rhode Island home blocks, so aux homes are outside the state's own crosswalk. That is why the reader maps both blocks through a national lookup built from all 51 crosswalks, cached as `blocks.parquet`.
- Rhode Island 2024: main plus aux `S000` is 445,421, and WAC `C000` is 445,421. They match exactly.
- Every OD block must match the lookup. An unmatched block stops the build with an error.

### Connecticut

The 2020 block IDs start with the old county codes (09001 to 09015). The crosswalk `cty` gives planning regions (09110 to 09190). The two do not line up: block prefix 09001 maps to 09120, 09140 and 09190, and 09015 maps to 09150 and 09180. So the first five digits of a block ID are wrong for Connecticut. Decision 0003 states this correctly.

## Cache

Raw files go to `~/Library/Caches/daytime-magnet/raw/lodes/`. The block lookup is `blocks.parquet` in the cache root. County pairs per state, part and year are `pairs/{st}_{part}_{year}.csv`.

The pairs cache and the block lookup never refresh on their own. A cached file is used as is, even if LODES posts a corrected file. To rebuild them, run `trash ~/Library/Caches/daytime-magnet/pairs ~/Library/Caches/daytime-magnet/blocks.parquet` before the build. See `docs/data-dictionary.md`.
