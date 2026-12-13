# 0002. Years and missing states

Date: 2026-12-13

## Context

LODES 8 covers 2002 to 2024, but not every state has every year. Several states are missing before 2010. Alaska has no files from 2017. Michigan has none from 2022 (checked 2026-12-13).

A commute into a missing state sits in that state's aux file. Counties in other states lose those commutes in the missing years.

## Decision

- The years run from 2010 to the latest LODES year, 2024 at build time.
- `config.MISSING` lists the missing state years. The pipeline probes each state-year main file with a HEAD request and stops if the probe disagrees with the list.
- A county in a missing state-year gets `null` for that year in every series. Counties elsewhere keep their numbers.
- National sums and the national lede use only counties with data that year. The lede adds "Excludes Alaska." or "Excludes Alaska and Michigan." when a state is missing.
- Each county gets `ms_share`: the share of its out-commuters who worked in Michigan in 2021 or in Alaska in 2016, summed. A county at 2% or more is flagged. It gets a note in Michigan's missing years only, and its history chart marks 2022. It stays ranked.
- A link to a county and year with no data shows "Not available for YEAR" and a link to the last year with data.
- Massachusetts 2010 is a missing state year (ruling 15, 2026-12-13). The server has MA 2010 files, but they are stubs: the main file holds 4 rows in 178 bytes. The probe counts a main file under 10,000 bytes as missing, so the check agrees with `config.MISSING`. The smallest real main file (DC) is about 690 KB.
- A gap with data after it, such as Massachusetts 2010, gets its own share, `gap_share`: the share of a county's out-commuters who worked in that state in the first year after the gap (2011). At 2% or more the county gets a note in the gap years only. It sets off no chart break. The Michigan break stays Michigan's alone (ruling 13).

## Consequences

- No number is invented for a missing state.
- The Alaska and Michigan maps show a hatch in the missing years.
- Counties near Michigan, such as Lucas County OH, lose commuting both ways with Michigan from 2022 on: residents who work in Michigan and Michigan residents who work there. For Lucas County, commute in drops the most. The note and the history chart say so.
- A new LODES year may add the missing states. The probe fails the build until `config.MISSING` is updated by hand.
