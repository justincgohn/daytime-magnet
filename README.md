# Daytime Magnet

Does a county fill up or empty out on a workday, and by how much? A public static site built from Census LODES commuting data, for U.S. counties, 2010 to 2024.

Live: https://justincgohn.github.io/daytime-magnet/

## What it shows

- A map of every county, colored by workday change per 100 residents: commute in minus commute out, divided by population.
- A second view: the share of working residents who work outside their county.
- A year slider, 2010 to the latest LODES year, with a Play button.
- A county detail: a sentence, the figures, a history chart, the top counties workers come from and go to, and a rank.
- A "Cite this view" line with a link that reopens the same view.

How every figure is built is on the methodology page (`site/methodology.html`) and in `docs/methodology.md`.

## Layout

| Path | What it holds |
|---|---|
| `site/` | The static site. Plain ES modules, D3 and topojson vendored, no build step. Published to GitHub Pages. |
| `site/data/` | The published data: `meta.json`, `counties.json`, `counties.topo.json`, and `flows/` with one file per county. |
| `pipeline/` | The Python build that fetches Census files and writes `site/data`. |
| `docs/` | Methodology, data dictionary, data sources and decision records. |

## Data

All data is public, from the U.S. Census Bureau: LODES 8 primary jobs (JT01), the Population Estimates Program, and the 2023 county cartographic boundary file. Sources and dates are in `docs/data-sources.md`. Nothing on the site loads from another host.

## Build the data

    uv run python -m dm build

The build caches Census downloads outside the repository and stops if a check fails.

## Run the tests

    uv run pytest
    node --test site/tests/*.test.mjs

## Preview the site

    cd site && python3 -m http.server 8000

Then open http://localhost:8000/.

## Credit

By Justin C Gohn CRE MAI, https://justingohn.com. Code under the license in `LICENSE`.
