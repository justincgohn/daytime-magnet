# 0004. Flows loaded per county

Date: 2026-12-13

## Context

Each county has commuting partners for 15 years, in and out. All of it would be far too large to load at once. The page needs the flows only for the county a reader picks.

## Decision

- `counties.json` holds the totals for every county, in columns by year. It loads with the page.
- `flows/<fips>.json` holds each county's top 15 partner counties each way, for each year. The page fetches it when a county is selected. Target size is under 15 KB each.
- In is where the county's workers live. Out is where its residents work. The county itself is excluded. Ties break by FIPS.
- Tables show flows of 10 workers or more. "All other counties" is the total minus the rows shown, so rows sum to the total.
- Flow lines and tables follow the year on the slider.
- Everything else, such as commute in and out, workday change, class and rank, is computed in the browser from `counties.json`.

## Consequences

- The first load stays small.
- Picking a county costs one small request to the same site.
- A year with no data has no entry in the flow file.
- The Python and JavaScript formulas must agree. Both are tested against `shared/measure-cases.json`.
