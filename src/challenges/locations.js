// Pilot 1, reviewed 15 December 2026. Decimal longitude then latitude.
// These are interior points, not bounding box or text-label centres. Region
// clues are available with the same four choices and carry no score penalty.
export const SITES = [
  ['IND',79.36,22.69,1,'South of the Himalayas, between the Arabian Sea and the Bay of Bengal.'],
  ['AUS',134.05,-24.13,1,'A continent-sized country south of the islands of Indonesia.'],
  ['BRA',-49.56,-12.10,1,'On the Atlantic side of South America, stretching deep into the Amazon basin.'],
  ['USA',-97.48,39.54,1,'Between Canada and Mexico, with shores on two oceans.'],
  ['ARG',-64.17,-33.5,1,'East of the Andes and south of Bolivia, on the Atlantic side of South America.'],
  ['MEX',-102.29,23.92,1,'A North American country between the United States and Guatemala.'],
  ['JPN',138.44,36.14,1,'An island chain east of the Korean Peninsula, including Honshu and Hokkaido.'],
  ['EGY',29.45,26.19,1,'In northeastern Africa, where the Nile flows into the Mediterranean.'],
  ['DEU',9.68,50.96,1,'Between France and Poland, immediately south of Denmark.'],
  ['FRA',2.55,46.70,1,'In western Europe, between the English Channel and the Pyrenees.'],
  ['CAN',-101.91,60.32,1,'North of the contiguous United States, with a coastline on the Arctic Ocean.'],
  ['CHN',106.34,32.5,1,'An East Asian country south of Mongolia and north of Vietnam.'],
  ['ITA',11.08,44.73,1,'The boot-shaped peninsula extending south from the Alps.'],
  ['ZAF',23.67,-29.71,2,'At the southern end of Africa, surrounding the country of Lesotho.'],
  ['NZL',170,-44,2,'A South Pacific nation with two main islands southeast of Australia.'],
  ['MDG',46.7,-18.63,2,'A large island nation off the coast of Mozambique.'],
  ['NOR',9.68,61.36,2,'On the western side of Scandinavia, with a long coast of fjords.'],
  ['ESP',-3.47,40.09,1,'The larger of the two main countries on the Iberian Peninsula.'],
  ['PRT',-8.27,39.61,2,'Along the Atlantic edge of the Iberian Peninsula, west of Spain.'],
  ['GBR',-2.12,54.4,1,'Across the English Channel from France, including Scotland and Wales.'],
  ['IDN',101.89,-0.95,2,'An equatorial island nation spanning Sumatra, Java and part of New Guinea.'],
  ['PER',-72.9,-12.98,2,'On the Pacific coast of South America, between Ecuador and Chile.'],
  ['KEN',37.91,0.55,2,'An East African country between Somalia and Uganda that crosses the equator.'],
  ['POL',19.49,51.99,2,'On the Baltic coast, between Germany and Belarus.'],
  ['THA',101.07,15.46,2,'In Southeast Asia, between Myanmar and Cambodia and north of Malaysia.'],
  ['MAR',-7.19,31.65,2,'In northwestern Africa, across the Strait of Gibraltar from Spain.'],
  ['KOR',128.13,36.39,2,'On the southern half of the peninsula west of Japan, with Seoul as its capital.'],
  ['CHL',-72.32,-38.15,2,'A narrow Pacific strip west of the Andes, extending south from Peru.'],
  ['ISL',-18.67,64.78,2,'A volcanic island country in the North Atlantic between Greenland and Norway.'],
  ['SWE',19.02,65.86,2,'A Scandinavian country lying between Norway and Finland.'],
  ['FIN',27.28,63.25,2,'On the Baltic Sea, between Sweden and Russia.'],
  ['VNM',105.39,21.72,2,'A long coastal country east of Laos, with a border with China.'],
  ['NPL',83.64,28.3,3,'A Himalayan country between China and India, west of Bhutan.'],
  ['MNG',104.15,46,3,'A landlocked country between Russia and China that includes part of the Gobi.'],
  ['PNG',143.91,-5.7,3,'The eastern part of the island north of Australia that also contains Indonesian territory.'],
  ['BGD',89.69,24.22,3,'At the head of the Bay of Bengal, bordering both India and Myanmar.'],
  ['LSO',28.25,-29.48,3,'A mountainous country completely surrounded by South Africa.'],
  ['FJI',177.98,-17.83,3,'An island nation in Melanesia near the 180th meridian, including Viti Levu.'],
  ['SMR',12.441,43.934,3,'A small republic surrounded by Italy near the Adriatic coast.'],
  ['LUX',6.08,49.73,3,'A small landlocked country between Belgium, Germany and France.'],
  ['LKA',80.71,7.58,3,'An island country off the southeastern tip of India, across the Palk Strait.'],
  ['AND',1.539,42.548,3,'High in the Pyrenees between France and Spain.'],
  ['MCO',7.421,43.733,3,'A tiny Mediterranean principality with France as its only land neighbour.'],
  ['BEL',4.8,50.79,3,'A North Sea country bordering France, Germany, Luxembourg and the Netherlands.'],
  ['CHE',7.46,46.72,2,'In the Alps, with borders with France, Italy, Austria and Germany.'],
  ['IRL',-7.8,53.08,2,'An island republic west of Great Britain with Dublin as its capital.'],
];

// Unwrap successive longitudes before ray casting. Recentring each vertex
// independently can make a small date-line polygon enclose Greenwich.
function containsRing(ring,[lon,lat]) {
  if (!ring?.length) return false;
  let x = ring[0][0], y = ring[0][1], inside = false;
  const testX = lon + 360 * Math.round((x - lon)/360);
  for (let i=1;i<=ring.length;i++) {
    const [raw,nextY] = ring[i % ring.length];
    const nextX = raw + 360 * Math.round((x - raw)/360);
    const d = (testX - x)*(nextY - y) - (lat - y)*(nextX - x);
    if (Math.abs(d)<1e-10 && (x-testX)*(nextX-testX)<=0 && (y-lat)*(nextY-lat)<=0) return null;
    if ((y > lat) !== (nextY > lat) && testX < (nextX-x)*(lat-y)/(nextY-y)+x) inside = !inside;
    x = nextX;
    y = nextY;
  }
  return inside;
}

export function inside(geometry,point) {
  if (!Array.isArray(point) || point.length !== 2 || !point.every(Number.isFinite) ||
      Math.abs(point[0]) > 180 || Math.abs(point[1]) > 90) return false;
  if (geometry?.type === 'GeometryCollection') return geometry.geometries.some(g => inside(g,point));
  const polygons = geometry?.type === 'MultiPolygon' ? geometry.coordinates :
    geometry?.type === 'Polygon' ? [geometry.coordinates] : [];
  return polygons.some(([outer,...holes]) => containsRing(outer,point) === true &&
    holes.every(ring => containsRing(ring,point) === false));
}

export function reviewedLocations(countries, feature) {
  const byIso = new Map(countries.map(c => [c.iso_code,c]));
  const pool = [];
  for (const [iso,x,y,band,clue] of SITES) {
    const country = byIso.get(iso);
    if (!country || !inside(feature(country.country_id)?.geometry,[x,y])) continue;
    const region = country.continent === 'Oceania' ? 'Oceania' : country.subregion;
    pool.push({target:country.country_id, topic:'Location', band, point:[x,y], clue, fact:region + '.'});
  }
  return pool;
}
