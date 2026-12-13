# Changelog

Dated entries for each release and each data refresh.

## Unreleased: Redesign

Work on branch `redesign`. The live site is still the old build until this branch is merged.

### Data, built 2026-12-13

- LODES 8 primary jobs (JT01), main and auxiliary files, 2010 to 2024, aggregated to the 2023 county set (3,144 counties, Connecticut planning regions) through the LODES crosswalk `cty` column.
- Population from the Census Population Estimates Program: county intercensal 2010 to 2020 and Vintage 2025, through 2024.
- Alaska has no LODES files from 2017 and Michigan none from 2022. Their counties show "Not available" in those years. 16 neighboring counties with 2% or more of their out-commuters in those states are flagged.
- Massachusetts 2010 is a missing state year: its LODES files for that year are stubs. Its 14 counties show "Not available" in 2010, and the 2010 lede reads "Excludes Massachusetts." 34 neighboring counties with 2% or more of their out-commuters in Massachusetts in 2011 get a note in 2010 only.
- Top 15 partner counties each way for each county and year, in one file per county.

### Site

- New measure: workday change per 100 residents, with five fixed classes from Strong bedroom to Strong draw. The old site divided by working residents.
- Second map view: the share of working residents who work outside their county.
- Year slider from 2010 to 2024 with Play, a national lede, county search, ranked lists and a table of all counties.
- County detail: a sentence, key figures, a history chart with the 2020 remote-work note and the Michigan break, flow tables, a rank strip and notes.
- The address holds the county, year, view and flow, so Back works and a cite link reopens the same view.
- Methodology page with every formula, class, limit and source, and an explanation of why the LODES share is higher than the American Community Survey's.
- House look copied from Building Gap. Fonts, D3 and topojson are self-hosted. Nothing loads from another host.

## 2026-02-22: First release

- One county at a time: weekday population swing from LODES 2023 (2021 for Alaska and Michigan), top 5 origin and destination counties, and a three-way label.
