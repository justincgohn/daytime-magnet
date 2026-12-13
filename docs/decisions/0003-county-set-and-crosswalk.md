# 0003. County set and crosswalk

Date: 2026-12-13

## Context

LODES 8 is built on 2020 census blocks for every year, so county boundaries do not change across years. The block ID starts with the county code, but Connecticut's 2020 blocks carry the old county codes. The LODES 8.5 crosswalk gives Connecticut planning regions (for example 09190).

Building Gap uses a 3,144-county set with Connecticut planning regions. The map and the population readers must match the data.

## Decision

- A block maps to a county only through the `cty` column of its state's `{st}_xwalk.csv.gz` file, joined on `tabblk2020`. The first five digits of the block ID are never used.
- The geography is Building Gap's 3,144-county set, with Connecticut planning regions. Connecticut is available for every year.
- County shapes are Building Gap's `counties.topo.json`, copied unchanged.
- Population comes from Building Gap's `popest.py`, copied with what it imports, including its Connecticut planning region handling. A test covers the Connecticut 2019 to 2020 seam.
- A county with no population estimate for a year gets `null` for that year's population and per 100 figures.

## Consequences

- Data, population and map share one county set.
- If the crosswalk gives a county code outside the set, the build stops and lists it.
- The pipeline copies Building Gap code by hand. A fix there must be copied here.
