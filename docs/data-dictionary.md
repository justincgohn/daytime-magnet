# Data dictionary

This file describes the files in `site/data`. They are written by `uv run python -m dm build`. `counties.topo.json` is copied unchanged from Building Gap's `site/data`.

All figures are public Census data. The build reads them into the cache at `~/Library/Caches/daytime-magnet/`. Raw files are never committed.

## How to rebuild

Run:

`uv run python -m dm build`

No key is needed. The first run downloads about 10 GB of LODES files. Later runs reuse the cache.

The build stops without writing if a check fails. The checks are:

- Every state year's main file exists on the server exactly when `config.MISSING` says it should (a HEAD request for each of 51 states and each year).
- No block id appears twice in the national block lookup, so no block can count twice.
- For every state year, the origin-destination main plus aux `S000` total equals the WAC `C000` total exactly.
- Every county in a LODES pair has a map shape.
- Every county on the map has a name, a population in every year, and LODES data in 2016.
- Every alias points to a county on the map.

The summary prints the class counts for 2010, 2020 and the latest year in both views, and marks any class under 3% or over 60% of counties.

### The pairs cache never refreshes

County pairs are cached per state, part and year as `pairs/{st}_{part}_{year}.csv` in the cache folder. The build uses a cached file as is. It does not notice a newer LODES file or a change to the block lookup. The block lookup `blocks.parquet` is cached the same way. To rebuild them from the raw files, delete both first:

`trash ~/Library/Caches/daytime-magnet/pairs ~/Library/Caches/daytime-magnet/blocks.parquet`

To download the raw files again too, delete `~/Library/Caches/daytime-magnet/raw/lodes` as well.

## The measure

For a county C and year Y:

- Jobs (`j`): workers whose primary job (JT01) is in C. The sum of origin-destination pairs with work county C.
- Working residents (`r`): workers who live in C. The sum of pairs with home county C.
- Live and work (`i`): the pair (C, C).
- Commute in = j - i. Commute out = r - i.
- Workday change = commute in - commute out, which is also j - r.
- Per 100 residents = workday change / population on July 1 of Y x 100.
- Share working outside = (r - i) / r x 100.

Blocks map to counties only through each state's LODES crosswalk (`cty`). Main files hold pairs inside one state. Aux files hold pairs whose home is in another state. So each pair counts once.

In a year when a state has no LODES file, its counties get null totals. Every pair with a home or work county in that state is dropped for that year, from every county's totals and flows. The other half of those commutes was in the missing files, so keeping one half would give a partial total.

These figures are derived in the browser by `site/js/measure.js`. The build stores only `j`, `r`, `i` and `pop`.

## meta.json

| Field | Meaning |
|---|---|
| `generated` | Date of the build, YYYY-MM-DD. |
| `years` | Years in `counties.json` and the flow files, 2010 to the last LODES year. |
| `classes.change` | Four cuts in workday change per 100 residents. Five classes: Strong bedroom, Bedroom, About even, Draw, Strong draw. A value on a cut goes to the class nearer zero. |
| `classes.outside` | Four breaks in share working outside, in percent. A value on a break goes to the lower class. |
| `missing` | State FIPS code to the years with no LODES file. |
| `data_through` | Last year read from each source: LODES (`lodes`) and population (`popest`). `popest` is capped at the last LODES year, because the site uses population only through that year, though the estimates run one year further. |
| `sources` | Publisher, series and address of each source. |

## counties.json

`{years, counties: {<fips>: {name, state, j, r, i, pop, ms_share?}}}`. Each list has one value per year in `years`. Null means not available.

| Field | Meaning |
|---|---|
| key | 5-digit FIPS code. Building Gap's 3,144-county set, with Connecticut's nine planning regions. |
| `name`, `state` | Census name and postal code, from the Vintage 2025 population file. |
| `j`, `r`, `i` | Jobs, working residents, live and work. See the measure. |
| `pop` | Population on July 1. 2010 to 2019 from the intercensal series, 2020 on from Vintage 2025. |
| `ms_share` | Present only at 0.02 or more. Share of the county's out-commuters who worked in Michigan in 2021, plus the share who worked in Alaska in 2016. The page notes that commutes into the missing state are not counted in the years that state is missing. |

## aliases.json

Short names a reader may type that are not in the county's Census name, such as `manhattan` for New York County. Lower case. Every value is a key of `counties.json`. City names that are also the name of a county elsewhere (Austin, Charlotte, Miami) are left out.

## flows/<fips>.json

`{in: {"<year>": [[fips, workers], ...]}, out: {...}}`. `in` is where the county's workers live. `out` is where its residents work. The top 15 partner counties each way, by workers descending, then FIPS ascending. The county itself is left out. Pairs touching a missing state that year are left out. A year with no data for the county is absent.

## counties.topo.json

Building Gap's file, copied unchanged. Census cartographic boundary counties, 2023, 1:20,000,000, with object `counties` (id = FIPS) and `states`.

## Checks on the first run (2026-12-13)

LODES files run 2010 to 2024. The server agreed with `config.MISSING` in all 765 state years: Alaska has no files from 2017, Michigan none from 2022. All 754 state years with files passed the WAC check exactly.

### RAC against working residents, 2024

For Texas, New York and Maryland, the state's RAC `C000` total equals the sum of origin-destination pairs with a home county in the state, exactly: 12,831,485, 8,377,843 and 2,607,911. RAC counts only jobs in states that have files, the same as the pairs, so residents of any state who work in Alaska or Michigan are in neither.

### Three counties against the WAC and RAC county sums, 2024

The WAC and RAC sums add `C000` over the county's blocks, mapped through the crosswalk.

| County | Jobs (j) | WAC sum | Working residents (r) | RAC sum | Live and work (i) | Per 100 residents |
|---|---|---|---|---|---|---|
| Travis County, TX (48453) | 911,453 | 911,544 | 617,721 | 617,721 | 415,508 | +21.4 |
| New York County, NY (36061) | 2,337,237 | 2,338,090 | 732,012 | 732,012 | 494,373 | +96.4 |
| Charles County, MD (24017) | 32,812 | 32,826 | 72,495 | 72,495 | 14,008 | -22.7 |

Working residents match RAC exactly. Jobs fall short of WAC by 91, 853 and 14. Those are exactly the county's workers who live in Alaska or Michigan (in the county's own state aux file). The build drops every pair touching a state with no file that year, so those jobs leave the totals. Before the drop, the pair sums equal WAC exactly.

Charles County, a Washington suburb in southern Maryland, is the bedroom check: 80.7% of its working residents work outside it, and it empties by about 23 people per 100 residents on a workday.

### National figures, 2024

Over the 3,031 counties with data, 65,290,722 of 136,866,960 working residents (47.7%) work outside their home county. This is the LODES figure. It is higher than the share usually cited from Census survey data. The lede uses it as is, as a whole percent ("48% of all workers", Ruling 12); the methodology page should say where it comes from.
