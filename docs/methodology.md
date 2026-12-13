# Methodology

This file is the long form of the site's methodology page, `site/methodology.html`. The page marks its figures, and `site/tests/methodology.test.mjs` checks them against `site/data`. The figures below are for the data built on December 13, 2026, with LODES through 2024.

## The measure

The site asks one question of each county: on a workday, does it fill up or empty out from commuting, and by how much?

The data is LODES 8, job type JT01 (primary jobs): one job per worker, the one that paid the most. The main files (home and work in the same state) and the auxiliary files (home in another state) are both read, so commutes across state lines count. Each block is given its county through the `cty` column of the state's LODES crosswalk.

For a county and a year, with j = jobs in the county, r = working residents, i = workers who live and work in the county, and pop = population on July 1:

| Figure | Formula |
|---|---|
| Commute in | j − i |
| Commute out | r − i |
| Workday change | commute in − commute out, which equals j − r |
| Workday change per 100 residents | change ÷ pop × 100 |
| Jobs per working resident | j ÷ r, blank when r is 0 |
| Share who work outside the county | (r − i) ÷ r × 100 |

Population is the denominator, not working residents. Children, retirees and people without jobs are part of the daytime population too. The old site divided by working residents.

Worked example, Travis County, TX, 2024: j 911,453, r 617,721, i 415,508. Commute in 495,945, commute out 202,213, change +293,732. Population 1,374,921, so 21.4 per 100 residents, Strong draw. Jobs per working resident 1.48. Share outside 32.7%.

## Classes

Workday change per 100 residents, cuts at -15, -5, 5 and 15, fixed for every year:

| Class | Range | Share of counties, 2024 |
|---|---|---|
| Strong bedroom | below -15 | 23.7% |
| Bedroom | -15 to under -5 | 39.1% |
| About even | -5 to 5 | 26.4% |
| Draw | over 5 to 15 | 7.5% |
| Strong draw | over 15 | 3.3% |

A value exactly on a cut goes to the class nearer zero.

Share who work outside the county, breaks at 30, 45, 60 and 75, classes numbered 1 to 5. In 2024 the shares of counties are 4.1%, 14.3%, 26.4%, 36.1% and 19.2%. A value exactly on a break goes to the lower class. Decision record 0001 has the 2010, 2020 and 2024 tables.

## The nation

The lede sums every county with data that year. In 2024: 65,290,722 of 136,866,960 workers worked outside their home county, 47.7%. The lede gives it as a whole percent, 48%, and names the excluded states.

## Why the share is higher than survey figures

The 2024 American Community Survey 1-year estimates, table B08007, give 42,384,341 of 165,360,450 workers age 16 and over working outside their county of residence: 36,932,770 in their state of residence but another county, and 5,451,571 in another state. That is 25.6%. The figure was read from the Census table-based summary file (`acsdt1y2024-b08007.dat`, US row) on December 13, 2026. LODES gives 47.7% for the same year. The reasons:

- LODES counts jobs where the employer reports them in unemployment insurance records. Some jobs for several sites are reported under one address, often a head office.
- LODES keeps one job per worker, the one that paid the most. That job can be in another county even when the person spends more hours near home.
- A remote worker counts at the employer's address in LODES. The survey counts a person who worked from home as working in their home county.
- The survey asks where people worked last week. LODES counts jobs held at the start of the second quarter.
- The survey includes the self-employed, who mostly work near home. LODES leaves them out.

## Where workers come from and go

The build keeps the top 15 partner counties each way for each county and year, with the county itself left out and ties broken by county code. The map draws lines to those 15. The detail tables show the top 10 each way with 10 or more workers, then "All other counties", which is the total minus the rows shown.

## Missing state years

Alaska has no LODES files from 2017 and Michigan none from 2022. Massachusetts is missing in 2010 only (ruling 15): the server has 2010 files, but they are stubs, and the main file holds 4 rows. The probe counts a main file under 10,000 bytes (`config.STUB_BYTES`) as missing. All of this was checked on the Census server on December 13, 2026. In those years the state's counties are "Not available", left out of rankings, percentiles and the national sum, and the lede names them from `meta.missing` ("Excludes Massachusetts." in 2010). There are 3,144 counties in all. 3,130 have figures in 2010, 3,114 in 2020 and 3,031 in 2024.

A commute between a missing state and another state is lost both ways. Each county carries `ms_share`: the share of its out-commuters who worked in Michigan in 2021 or Alaska in 2016, added together. At 0.02 or more the county is flagged. 16 counties are flagged, in Indiana, Ohio and Wisconsin. For a flagged county the detail note shows only in Michigan's missing years, the history chart marks 2022, the history title compares the first year with 2021, and the county stays in the rankings. Lucas County, OH has the most commuters affected: about 9,300, or 15% of its out-commuters (the share times its 2021 commute out). Florence County, WI has the largest share, 60%.

A gap with data after it is handled the same way for its own years. Each county carries `gap_share`, keyed by state code: the share of its out-commuters who worked in Massachusetts in 2011, the first year after the gap. At 0.02 or more the county gets a note in 2010 only. 34 counties carry it, in Connecticut, Maine, New Hampshire, New York, Rhode Island and Vermont. Among them, Providence County, RI has both the largest share, 52%, and the most commuters affected, about 45,000 (the share times its 2011 commute out). A Massachusetts county's chart shows 2010 as a gap. No chart break is drawn; the Michigan break (ruling 13) stays Michigan's alone.

## Geography

The 2023 county set: 3,144 counties and equivalents, with Connecticut's nine planning regions. LODES 8 places every year on 2020 blocks, so lines do not move. The county comes from the crosswalk `cty` column, never the first five digits of the block code, because Connecticut's 2020 block codes still carry the old county codes. Map shapes are the 2023 cartographic boundary file at 1:20,000,000.

## Limits

- Remote work. LODES places a job at the employer's site. From 2020 on, counties with large offices show more inflow than real workdays bring. The history chart marks 2020: "Remote workers count at their employer's address".
- Coverage. Wage and salary jobs in unemployment insurance records, plus federal civilian jobs. No self-employed, military or informal work.
- Workers only. No shoppers, students, visitors or tourists.
- Every workday. Every worker is assumed to commute every workday. No adjustment for part-time or shift work.
- Noise. The Census Bureau adds noise to LODES. Tables show flows of 10 or more. Counties under 10,000 residents carry a note.
- Timing. Population is July 1. Jobs are the start of the second quarter.
- Missing state years, above.
- Job location. Some jobs are reported at a head office.

## Sentence rules

All sentences come from `site/js/rules.js`, from the same figures shown beside them. No AI model writes them.

- Direction comes from the class: draws "gained", bedrooms "lost", About even "stayed about even" with per 100 only. Per 100 has no sign in a sentence.
- People: "about" and two significant figures at 100 and up. Millions at 1 million and up. The exact count under 100.
- Per 100: one decimal under 10, a whole number at 10 and over.
- National share: a whole percent.
- Rank: "more than X%" of counties with data, rounded down, ties not counted as lower. "The highest", "the lowest", and "near the bottom" under 1%. The count is always named.
- Notes: the small-number note under 10,000 residents, the missing-state note, and the "not available" sentence naming the last year with figures.

## Sources

| Source | Link | Data through |
|---|---|---|
| LODES 8, JT01 | https://lehd.ces.census.gov/data/lodes/LODES8/ | 2024 |
| Population Estimates Program, county intercensal 2010 to 2020 and Vintage 2025 | https://www2.census.gov/programs-surveys/popest/datasets/ | 2024 |
| Cartographic boundary file, counties, 2023 | https://www2.census.gov/geo/tiger/GENZ2023/shp/cb_2023_us_county_20m.zip | 2023 |
| ACS 1-year 2024, B08007 (methodology page only) | https://data.census.gov/table/ACSDT1Y2024.B08007 | 2024 |

All from the U.S. Census Bureau, public and free to reuse.

## How to cite

The "Cite this view" box writes one line for the view on screen: the county, the year, the view if not the default, the author and a link that opens the same view. The methodology page shows three examples. Link parameters: `county` (5-digit code, left out for the nation), `year`, `view=outside`, `flow=out`. The link always carries the year.

## Design

### Type

Body text and headings use Source Serif 4. Labels, tables, chart axes and source lines use IBM Plex Sans. Both are self-hosted WOFF2 files under `site/vendor/fonts/`, licensed under the SIL Open Font License 1.1. No font host is used.

The type, page furniture and base colors are the house kit copied from Building Gap. They sit in the top part of `site/css/base.css`. Everything specific to this build sits in the "Daytime Magnet" section at the end of that file.

### Base colors

Contrast uses the WCAG 2.1 relative luminance formula. The target is 4.5:1 for text and 3:1 for chart marks. Paper is #F6F1E7 in light mode and #16150F in dark mode.

| Token | Light | Contrast | Dark | Contrast | Use |
|---|---|---|---|---|---|
| ink | #1B1A17 | 15.46:1 | #ECE6D8 | 14.70:1 | Text, rules |
| muted | #5E5A52 | 6.10:1 | #A8A193 | 7.13:1 | Deks, source lines, axes |
| draw (accent) | #9C2F1F | 6.57:1 | #E07A62 | 6.21:1 | A county that fills up on a workday |
| bed (compare) | #2F5D7C | 6.26:1 | #86AECB | 7.78:1 | A county that empties out |
| na (faint) | #8A8478 | 3.30:1 | #7A7468 | 3.94:1 | Hatch for "not available". Never text |

All text colors pass AA. Draw and bed also pass 4.5:1, so they can label text.

### Change view classes

Five classes on a diverging scale. Brick is a draw, slate is a bedroom, with a pale neutral for about even. The tokens run `--bed-2` (Strong bedroom), `--bed-1` (Bedroom), `--even` (About even), `--draw-1` (Draw), `--draw-2` (Strong draw).

| Class | Label | Light | Contrast on paper | Dark | Contrast on paper |
|---|---|---|---|---|---|
| 0 | Strong bedroom | #2F5D7C | 6.26:1 | #86AECB | 7.78:1 |
| 1 | Bedroom | #8DB0C8 | 2.03:1 | #3F6681 | 2.99:1 |
| 2 | About even | #E3DACA | 1.23:1 | #3E3B33 | 1.64:1 |
| 3 | Draw | #D98E78 | 2.31:1 | #9A4A3A | 2.97:1 |
| 4 | Strong draw | #9C2F1F | 6.57:1 | #E07A62 | 6.21:1 |

The two end classes pass 3:1 against paper in both modes. The middle classes are fills with a thin county border, so a pale county is not lost against the page. The lightest class differs from paper by a CIEDE2000 difference of 5.6 in light mode and 12.2 in dark mode.

### Outside view classes

One slate hue, five steps, light to dark in light mode and dark to light in dark mode, so the highest share is always the step that stands out most.

| Class | Light | Contrast on paper | Dark | Contrast on paper |
|---|---|---|---|---|
| 0 | #E2E8E8 | 1.10:1 | #283036 | 1.36:1 |
| 1 | #AEC4D2 | 1.60:1 | #344F60 | 2.12:1 |
| 2 | #7DA1B9 | 2.43:1 | #4A7590 | 3.69:1 |
| 3 | #4D7895 | 4.21:1 | #6E9CBB | 6.21:1 |
| 4 | #24475F | 8.71:1 | #A9CBE2 | 10.74:1 |

The palest step differs from paper by a CIEDE2000 difference of 6.6 in light mode and 11.4 in dark mode.

"Not available" is a diagonal hatch drawn in the na color. It is not a sixth fill, so it cannot be mistaken for a class.

### Telling classes apart

The measure is the CIEDE2000 color difference between neighboring classes, in normal vision and under protan, deutan and tritan color vision, simulated with the Machado (2009) matrices at full severity. The criterion is 10 or more for every neighboring pair. Figures are the four neighboring pairs in order, class 0 and 1 first.

The dataviz skill's own validator script was not on this Mac. The figures come from a short script written for this check (WCAG contrast, CIEDE2000, Machado matrices). It reproduces Building Gap's published figures for the palettes the two builds share.

Change view, neighboring pairs (class 0 and 1, 1 and 2, 2 and 3, 3 and 4):

| Mode | Normal | Protan | Deutan | Tritan |
|---|---|---|---|---|
| Light | 31.4 / 24.2 / 24.9 / 30.5 | 30.2 / 22.2 / 18.9 / 31.8 | 32.2 / 25.3 / 16.7 / 27.7 | 30.8 / 29.7 / 24.1 / 30.5 |
| Dark | 26.2 / 23.7 / 26.4 / 20.8 | 25.5 / 23.7 / 13.0 / 19.8 | 26.6 / 23.8 / 20.1 / 20.5 | 26.1 / 27.9 / 25.8 / 20.8 |

Change view, the two ends (class 0 and class 4):

| Mode | Normal | Protan | Deutan | Tritan |
|---|---|---|---|---|
| Light | 41.6 | 34.0 | 40.0 | 51.3 |
| Dark | 39.8 | 32.4 | 36.7 | 49.3 |

Outside view, neighboring pairs:

| Mode | Normal | Protan | Deutan | Tritan |
|---|---|---|---|---|
| Light | 11.7 / 11.2 / 14.9 / 17.2 | 10.9 / 10.6 / 14.3 / 17.8 | 12.0 / 11.6 / 15.4 / 16.8 | 12.7 / 11.7 / 14.9 / 17.2 |
| Dark | 11.5 / 13.7 / 14.3 / 13.9 | 11.5 / 14.4 / 14.0 / 13.3 | 11.0 / 13.2 / 14.5 / 14.4 | 13.3 / 14.0 / 14.2 / 14.0 |

Every neighboring pair is 10 or more in every vision type. The smallest is 10.6, in the outside view in light mode under protan color vision. The two end classes of the change view differ by 32 or more.
