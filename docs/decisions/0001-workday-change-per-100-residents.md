# 0001. Workday change per 100 residents

Date: 2026-12-13

## Context

The old site divided net commuting by working residents and called the result a "weekday population swing". Working residents are not the population. The ratio did not say how much a county's population changes on a workday.

With that denominator, 2,334 of 3,143 counties read as Bedroom Communities. A measure that calls three counties in four a bedroom community does not separate anything.

## Decision

The headline measure is the change in a county's population on a workday, per 100 residents.

- Commute in: jobs in the county minus workers who live and work in it.
- Commute out: working residents minus workers who live and work in it.
- Workday change: commute in minus commute out. Positive means the county fills up. Negative means it empties.
- Per 100 residents: workday change divided by the county's population on July 1 of the year, times 100.

The denominator is population, not working residents. The question is how much the county's population changes. Children, retirees and people out of work live in the county and do not commute. They belong in the base.

Five classes, fixed for every year: Strong bedroom (under -15), Bedroom (-15 to under -5), About even (-5 to 5), Draw (over 5 to 15), Strong draw (over 15). A value on a boundary goes to the class nearer zero.

Jobs per working resident and the share of working residents who work outside the county stay as secondary figures.

## Cuts checked against the data (Task 5, 2026-12-13)

The rule: keep the cuts unless a class holds under 3% or over 60% of counties in 2010, 2020 or 2024. Counties with data: 3,144 in 2010, 3,114 in 2020, 3,031 in 2024.

Workday change per 100 residents, cuts -15, -5, 5 and 15. Counties per class, Strong bedroom to Strong draw:

| Year | Strong bedroom | Bedroom | About even | Draw | Strong draw |
|---|---|---|---|---|---|
| 2010 | 611 (19.4%) | 1,241 (39.5%) | 949 (30.2%) | 259 (8.2%) | 84 (2.7%) |
| 2020 | 631 (20.3%) | 1,239 (39.8%) | 907 (29.1%) | 239 (7.7%) | 98 (3.1%) |
| 2024 | 717 (23.7%) | 1,186 (39.1%) | 800 (26.4%) | 227 (7.5%) | 101 (3.3%) |

Strong draw is 2.7% in 2010, just under the 3% floor. The cuts are kept (Ruling 8): they are fixed in the plan's global constraints, and moving the top cut would change what Strong draw means in every year to fix one.

Share of working residents who work outside the county. The first breaks, 20, 35, 50 and 65, put 2.0%, 1.1% and 0.7% of counties in the lowest class in 2010, 2020 and 2024. LODES shows more cross-county commuting than that guess assumed. The breaks are now 30, 45, 60 and 75, still 15 points apart:

| Year | 30 or under | 30 to 45 | 45 to 60 | 60 to 75 | over 75 |
|---|---|---|---|---|---|
| 2010 | 226 (7.2%) | 599 (19.1%) | 943 (30.0%) | 986 (31.4%) | 390 (12.4%) |
| 2020 | 163 (5.2%) | 483 (15.5%) | 848 (27.2%) | 1,091 (35.0%) | 529 (17.0%) |
| 2024 | 123 (4.1%) | 434 (14.3%) | 800 (26.4%) | 1,093 (36.1%) | 581 (19.2%) |

A value on a break goes to the lower class.

## Consequences

- The number answers the question the tool asks.
- Rankings compare places of any size.
- The class cuts are set from the 2010, 2020 and 2024 distributions before any page work, then fixed.
- Remote work, self-employment and part-time shifts are not adjusted. The methodology page says so.
- Old and new classes do not match. The page does not compare to the old site.
