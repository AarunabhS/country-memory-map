import { shuffled, verifiedBorders } from './geography.js';
import { flagMedia } from './media.js';

// Difficulty, then a visual description of the bundled asset. The text must
// distinguish it among the options without naming the country.
const flags = {
  JPN:[1,'A red disc centred on a white field.'],
  CAN:[1,'A red maple leaf on white, between two red panels.'],
  GBR:[1,'Red and white diagonal and upright crosses on blue.'],
  USA:[1,'Thirteen red and white stripes with white stars on a blue rectangle.'],
  IND:[1,'Saffron, white and green bands with a navy wheel in the centre.'],
  BRA:[1,'A yellow diamond with a blue starry disc on a green field.'],
  DEU:[1,'Three equal horizontal bands of black, red and gold.'],
  CHN:[1,'Five yellow stars, one larger than the others, in a corner of a red field.'],
  FRA:[1,'Three plain vertical bands of blue, white and red, in that order.'],
  ITA:[1,'Three plain vertical bands of green, white and red, in that order.'],
  AUS:[2,'A blue field with a Union Jack, a large white star below it and five stars to the right.'],
  ARG:[2,'A gold sun between two pale blue stripes on a white central band.'],
  ESP:[2,'A broad yellow stripe with a coat of arms between two narrower red stripes.'],
  KEN:[2,'Black, red and green bands divided by white lines with crossed spears and a shield.'],
  MAR:[2,'An interlaced green five-pointed star on a red field.'],
  POL:[2,'Two equal horizontal stripes, white above red.'],
  GRC:[2,'Nine blue and white stripes with a white cross on a blue square.'],
  EGY:[2,'Red, white and black stripes with a gold eagle in the middle.'],
  NOR:[2,'A dark blue Nordic cross outlined in white against a red field.'],
  NZL:[2,'A Union Jack in the corner of a blue field and four red stars outlined in white.'],
  CHL:[3,'A white star on a blue square beside a white strip, with a red lower half.'],
  PRT:[3,'A narrow green panel and a wider red one with a shield over a golden sphere at the join.'],
  THA:[3,'Five horizontal bands of red, white, dark blue, white and red. Blue is the widest.'],
  TZA:[3,'A black diagonal stripe edged in gold between green and blue triangles.'],
  SVN:[3,'White, blue and red stripes with a small shield showing white mountains and three stars.'],
  KHM:[3,'A broad red band with a white three-towered temple between two blue stripes.'],
  JOR:[3,'A red triangle with a white seven-pointed star against black, white and green stripes.'],
  ETH:[3,'Green, yellow and red bands with a gold star on a blue disc.'],
  MMR:[3,'One large white star over yellow, green and red horizontal stripes.'],
  MLI:[3,'Three plain vertical bands of green, yellow and red, in that order.'],
};

const levels = [
  { band:1, proximity:1 }, { band:1, proximity:2 },
  { band:2, proximity:2 }, { band:2, proximity:3 },
  { band:3, proximity:3 }, { band:3, proximity:4 },
];

export function survivalPools(countries, cases, landmarks, locations, random = Math.random) {
  const byId = new Map(countries.map(c=>[c.country_id,c]));
  const capitals = cases.flatMap(({target})=>{
    const country = byId.get(target);
    if (country?.capital?.length !== 1) return [];
    const band = country.capitalDifficulty === 1 ? 1 :
      ['SVN','MLI','TZA','KHM','MMR','ETH','JOR','MAR'].includes(country.iso_code) ? 3 : 2;
    return [{topic:'Capital',target,band,prompt:'Which country has the capital ' + country.capital[0].name + '?'}];
  });
  const symbols = countries.filter(c=>flags[c.iso_code] && c.flag_asset).map(c=>{
    const [band,clue] = flags[c.iso_code];
    return {topic:'Flag',target:c.country_id,band,prompt:'Which country flies this flag?',clue,
      prepare:nodes=>flagMedia(nodes,c,clue)};
  });
  const borders = [...verifiedBorders(countries)].map(([anchor,ids])=>{
    const country = byId.get(anchor);
    const band = ['DEU','MEX','PRT','GBR','IRL','ARG','SWE','NOR','NPL','ZAF'].includes(country.iso_code) ? 1 :
      ['SMR','AND','LIE','GMB','GAB','MCO','GHA','LBR','LSO','LUX','KHM','NIC','PNG'].includes(country.iso_code) ? 3 : 2;
    // Other genuine neighbours and the prompt itself must never be distractors.
    return {topic:'Border',band,target:shuffled(ids,random)[0],anchor,exclude:[anchor,...ids.filter(Boolean)],
      prompt:'Which country shares a land border with ' + country.canonical_name + '?'};
  });
  return [symbols,capitals,borders,landmarks,locations].filter(pool=>pool.length);
}

// One topic per slot in each shuffled group of five. Never recycle a question.
// A bad asset retires its topic for this run, without consuming a turn or life.
export function survivalDeck(pools,choose,random=Math.random) {
  const available = new Map(pools.map(pool=>[pool[0].topic,shuffled(pool,random)]));
  let order = [];
  return function draw(number,correct,unavailable) {
    if (unavailable) available.delete(unavailable);
    if (number > 30 || !available.size) return null;
    const level = Math.min(levels.length,1 + Math.floor(correct/5));
    const {band,proximity} = levels[level-1];
    while (available.size) {
      if (!order.length) order = shuffled(available.keys(),random);
      const topic = order.pop();
      const pool = available.get(topic);
      if (!pool) continue;
      const index = pool.findIndex(q=>q.band === band);
      const [item] = pool.splice(index < 0 ? 0 : index,1);
      if (!pool.length) available.delete(topic);
      const question = choose(item,proximity);
      if (question) return {...question,heading:'Level ' + level + ' · ' + topic,level};
    }
    return null;
  };
}
