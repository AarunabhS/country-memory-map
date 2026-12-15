// December 2026 pilot. Compare the existing, name-resolved map graph with the
// separately reviewed list. Never repair or infer a border in a live game.
// See docs/solo-content.md for conventions, exclusions and sources.
export const REVIEWED_BORDERS = Object.freeze({
  DEU: 'AUT BEL CHE CZE DNK FRA LUX NLD POL', PRT: 'ESP',
  AUT: 'CHE CZE DEU HUN ITA LIE SVK SVN', BEL: 'DEU FRA LUX NLD',
  CHE: 'AUT DEU FRA ITA LIE', CZE: 'AUT DEU POL SVK',
  POL: 'BLR CZE DEU LTU RUS SVK UKR', LUX: 'BEL DEU FRA',
  GRC: 'ALB BGR MKD TUR', HUN: 'AUT HRV ROU SRB SVK SVN UKR',
  SVN: 'AUT HRV HUN ITA', EST: 'LVA RUS', FIN: 'NOR RUS SWE',
  SWE: 'FIN NOR', NOR: 'FIN RUS SWE', IRL: 'GBR', GBR: 'IRL',
  AND: 'ESP FRA', LIE: 'AUT CHE', MCO: 'FRA', SMR: 'ITA',
  CHL: 'ARG BOL PER', URY: 'ARG BRA', PER: 'BOL BRA CHL COL ECU',
  ECU: 'COL PER', ARG: 'BOL BRA CHL PRY URY',
  MEX: 'BLZ GTM USA', PAN: 'COL CRI', CRI: 'NIC PAN', NIC: 'CRI HND',
  NPL: 'CHN IND', MNG: 'CHN RUS', KHM: 'LAO THA VNM',
  THA: 'KHM LAO MMR MYS', VNM: 'CHN KHM LAO', BGD: 'IND MMR',
  PNG: 'IDN', LSO: 'ZAF', GMB: 'SEN', LBR: 'CIV GIN SLE',
  GHA: 'BFA CIV TGO', ZAF: 'BWA LSO MOZ NAM SWZ ZWE', TUN: 'DZA LBY',
  KEN: 'ETH SOM SSD TZA UGA', NGA: 'BEN CMR NER TCD', GAB: 'CMR COG GNQ',
});

export function verifiedBorders(countries) {
  const byIso = new Map(countries.map(c => [c.iso_code,c]));
  const eligible = new Map();
  for (const [iso,expected] of Object.entries(REVIEWED_BORDERS)) {
    const target = byIso.get(iso);
    if (!target?.borders?.length) continue;
    const others = expected.split(' ').map(code => byIso.get(code));
    const actual = new Set(target.borders);
    if (others.length !== actual.size || target.borders.length !== actual.size) continue;
    if (!others.every(c => c && c !== target && actual.has(c.country_id) && c.borders?.includes(target.country_id))) continue;
    eligible.set(target.country_id, others.map(c => c.country_id));
  }
  return eligible;
}

// The exact English labels shown on the map are authoritative. In particular,
// USA ends in A, The Bahamas starts with T, and eSwatini starts with E.
// An alias can select a record, never change its first or last letter.
export function letters(name) {
  const english = String(name).normalize('NFD').toUpperCase().replace(/[^A-Z]/g, '');
  return { first: english[0], last: english.at(-1) };
}

export function atlasTable(countries) {
  const table = new Map();
  for (const c of countries) {
    const entry = letters(c.canonical_name);
    if (entry.first) table.set(c.country_id, entry);
  }
  return table;
}

export function shuffled(items, random = Math.random) {
  const deck = [...items];
  for (let i = deck.length - 1; i > 0; i--) {
    const index = Math.floor(random() * (i + 1));
    [deck[i], deck[index]] = [deck[index], deck[i]];
  }
  return deck;
}
