import { shuffled } from './geography.js';
import { photoMedia, locationMedia } from './media.js?v=20261216';

export function withChoices(question, countries, random = Math.random, level = 1) {
  const target = countries.find(c=>c.country_id === question.target);
  if (!target) return null;
  const exclude = new Set([question.target,...(question.exclude || [])]);
  const available = shuffled(countries.filter(c => !exclude.has(c.country_id)),random);
  if (available.length < 3) return null;
  // First tiers favour contrast. As the level rises, offer more regional
  // distractors, then near neighbours within the same subregion.
  const near = c => c.continent === target.continent;
  const distance = c => c.subregion === target.subregion ? 0 : near(c) ? 1 : 2;
  const regional = available.filter(near);
  if (level >= 4) regional.sort((a,b)=>distance(a)-distance(b));
  const n = Math.max(0,Math.min(3,level-1));
  const pool = [...regional.slice(0,n), ...available.filter(c=>!near(c)), ...available];
  const other = [...new Set(pool.map(c=>c.country_id))].slice(0,3);
  if (other.length < 3) return null;
  return { ...question, options:shuffled([question.target,...other],random) };
}

export async function landmarkQuestions(countries) {
  const { LANDMARKS } = await import('./landmarks.js');
  const byIso = new Map(countries.map(c => [c.iso_code,c]));
  return LANDMARKS.filter(p=>byIso.has(p.iso)).map(landmark => ({
    target:byIso.get(landmark.iso).country_id, topic:'Landmark', band:landmark.band,
    heading:'Landmark Hunter', prompt:'Where is this landmark?', clue:landmark.clue,
    fact:landmark.title + ', ' + landmark.location + '. ' + landmark.fact,
    landmark, prepare:nodes=>photoMedia(nodes,landmark),
  }));
}

export async function locationQuestions(countries,feature) {
  const { reviewedLocations } = await import('./locations.js');
  return reviewedLocations(countries,feature).map(site => ({
    ...site, heading:'Globe Drop',prompt:'Which country is marked?',
    prepare:nodes=>locationMedia(nodes,site),
  }));
}

export async function prepareSeries(mode,countries,random = Math.random,feature = id=>window.GameMap.feature(id),count = 5) {
  if (mode === 'survival') {
    const { survivalPools,survivalDeck } = await import('./survival.js');
    // Partial data or one failed dynamic import must not take down the deck.
    const [cases,landmarks,locations] = await Promise.allSettled([
      import('./detective.js').then(module=>module.detectiveCases(countries)),
      landmarkQuestions(countries),locationQuestions(countries,feature),
    ]);
    const pools = survivalPools(countries,cases.value || [],landmarks.value || [],locations.value || [],random);
    return { draw:survivalDeck(pools,(q,level)=>withChoices(q,countries,random,level),random) };
  }
  let pool;
  if (mode === 'country-detective') {
    const { detectiveCases } = await import('./detective.js');
    pool = detectiveCases(countries);
  } else if (mode === 'landmark-hunter') pool = await landmarkQuestions(countries);
  else if (mode === 'globe-drop') pool = await locationQuestions(countries,feature);
  else throw new Error('Unknown question set');
  // There is one location per country. A shuffled sample without replacement
  // gives each country the same chance and prevents repeats within a round.
  const seen = new Set(), questions = [];
  for (const item of shuffled(pool,random)) {
    if (seen.has(item.target)) continue;
    const q = item.clues ? item : withChoices(item,countries,random,2);
    if (!q) continue;
    seen.add(q.target);
    questions.push(q);
    if (questions.length === count) break;
  }
  if (questions.length < count) throw new Error('Incomplete question set');
  return { questions };
}
