// Allowlist shared by the editor, local profile reader and the Worker.
const difficulty = ['medium','easy','hard','expert'];
const region = ['Africa','Asia','Europe','North America','South America','Oceania'];
const quiz = { difficulty, questionCount:[20,10,30], questionTime:20 };
const series = { count:[5,3,10] };
const pace = ['practice','timed'];
export const games = {
  'world-conquest': {variant:['relaxed','sprint','blitz','sudden','continent'], region},
  'find-country': {variant:['standard','blitz','continent'], ...quiz, region},
  'capital-clash': {variant:['classic','blitz','continent'], ...quiz, region},
  'flag-recall': quiz, 'flag-match': quiz, 'geo-quiz': {difficulty},
  'atlas-chain': {anchor:'IND', pace, seconds:20},
  'border-rush': {anchor:'DEU', pace, seconds:60},
  survival: {pace, seconds:20},
  'country-detective': series, 'landmark-hunter': series, 'globe-drop': series
};
export function validate(data) {
  const object = value => value && typeof value === 'object' && !Array.isArray(value);
  return !!object(data) && Object.entries(data).every(([slug,fields]) =>
    Object.hasOwn(games,slug) && object(fields) && Object.entries(fields).every(([key,value]) => {
      if (!Object.hasOwn(games[slug],key)) return false;
      const rule = games[slug][key];
      if (Array.isArray(rule)) return rule.includes(value);
      if (key === 'anchor') return typeof value === 'string' && /^[A-Z]{3}$/.test(value);
      return Number.isInteger(value) && value >= 5 && value <= 120;
    }));
}
export function baseline(slug) {
  return Object.fromEntries(Object.entries(games[slug]).map(([key,value])=>[key,Array.isArray(value)?value[0]:value]));
}
export function preferences(storage) {
  const memory = new Map();
  let master = {};
  const key = id => 'cmm.preferences.v1.' + encodeURIComponent(id);
  function read(id) {
    if (!id) return {};
    if (memory.has(id)) return memory.get(id);
    try {
      const data = JSON.parse(storage.getItem(key(id)) || '{}');
      if (validate(data)) return data;
    } catch { /* unavailable or damaged */ }
    return {};
  }
  return {
    publish(data) { if (validate(data)) master = data; },
    get(id,slug) {
      const personal = read(id)[slug];
      // An explicit reset follows site defaults, even if a previous round
      // recorded a different pace or starting country.
      const base = personal && Object.hasOwn(games,slug) ? baseline(slug) : {};
      return {...base,...master[slug],...personal};
    },
    save(id,slug,fields) {
      if (!id || !validate({[slug]:fields})) throw Error('Invalid player or game settings.');
      const data = {...read(id),[slug]:fields};
      try {
        const original = JSON.parse(storage.getItem(key(id)) || '{}');
        if (!validate(original)) throw Error();
        storage.setItem(key(id),JSON.stringify(data));
        memory.delete(id);
        return true;
      } catch { memory.set(id,data); return false; }
    }
  };
}
