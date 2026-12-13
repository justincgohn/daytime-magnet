// Loads the site's data files from data/ with relative paths.
// meta, counties and aliases load at start. A county's flows load when it is
// opened, once. The map shapes load with the map.

const BASE = "data/";

async function getJson(name) {
  const res = await fetch(`${BASE}${name}`);
  if (!res.ok) throw new Error(`Could not load ${name} (${res.status})`);
  return res.json();
}

// A promise cached under a key; a failed fetch is not cached.
function cached(store, key, make) {
  if (!store.has(key)) {
    store.set(
      key,
      make().catch((err) => {
        store.delete(key);
        throw err;
      }),
    );
  }
  return store.get(key);
}

const cache = new Map();
const flowCache = new Map();

// {meta, counties, aliases}: meta.json, counties.json (columnar) and
// aliases.json, fetched together. Later calls share the first result.
export function loadCore() {
  return cached(cache, "core", async () => {
    const [meta, counties, aliases] = await Promise.all([
      getJson("meta.json"),
      getJson("counties.json"),
      getJson("aliases.json"),
    ]);
    return { meta, counties, aliases };
  });
}

// One county's flows, {in: {"<year>": [[fips, workers], ...]}, out: {...}}.
// Fetched on first call per county and then cached.
export function loadFlows(fips) {
  if (!/^\d{5}$/.test(String(fips))) return Promise.reject(new Error(`Not a county code: ${fips}`));
  return cached(flowCache, String(fips), () => getJson(`flows/${fips}.json`));
}

// County shapes as TopoJSON (objects counties and states, lon/lat).
export function shapes() {
  return cached(cache, "shapes", () => getJson("counties.topo.json"));
}
