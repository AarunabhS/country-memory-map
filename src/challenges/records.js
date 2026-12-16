// One bounded record per local profile, mode and rule version. Never touch
// a legacy profile, daily streak, device best or the multiplayer sync queue.
const transient = new Map();
const natural = value => Number.isSafeInteger(value) && value >= 0;
const text = value => typeof value === 'string' && value.length <= 320;
const valid = record => {
  const last = record?.last;
  return record?.version === 1 && record.best && typeof record.best === 'object' &&
    !Array.isArray(record.best) && Object.keys(record.best).length <= 24000 &&
    Object.entries(record.best).every(([k,n]) => /^(timed(?:[5-9]|[1-9]\d|1[01]\d|120)?|practice|standard(?:3|10)?)\.(?:[A-Z]{3}|all)$/.test(k) && natural(n)) &&
    last && ['score','correct','attempts','skips','total','elapsed'].every(key => natural(last[key])) &&
    ['complete','manual','chain','lives','timeout','exhausted'].includes(last.reason) &&
    (last.settings?.seconds === undefined || (natural(last.settings.seconds) && last.settings.seconds >= 5 && last.settings.seconds <= 120)) &&
    (last.settings?.count === undefined || [3,5,10].includes(last.settings.count)) &&
    typeof last.settings?.timed === 'boolean' && /^(?:[A-Z]{3}|all)$/.test(last.settings.anchor) &&
    Array.isArray(last.review) && last.review.length <= 195 &&
    last.review.every(r => r && text(r.title) && text(r.detail) && typeof r.missed === 'boolean');
};

export function bestKey({timed,anchor,seconds,count}, mode) {
  const clock = ['border-rush','atlas-chain','survival'].includes(mode);
  const custom = seconds && seconds !== (mode === 'border-rush' ? 60 : 20);
  const category = clock ? (timed ? 'timed' + (custom ? seconds : '') : 'practice')
    : 'standard' + (count && count !== 5 ? count : '');
  return category + '.' + anchor;
}

export function openRecords({ storage, playerId, mode, version = 1 }) {
  const key = 'cmm.solo.v' + version + '.' + mode + '.' + (playerId ? 'id.' + encodeURIComponent(playerId) : 'guest');
  let writable = !!storage;
  function load() {
    if (transient.has(key)) {
      writable = false;
      return transient.get(key);
    }
    if (writable) {
      try {
        const json = storage.getItem(key);
        if (json !== null) {
          const saved = JSON.parse(json);
          if (valid(saved)) return saved;
          writable = false;
        }
      } catch { writable = false; }
    }
    return { version:1, best:{}, last:null };
  }

  let data = load();
  const recorded = new Set();
  return {
    get last() { return data.last; },
    get sessionOnly() { return !writable; },
    best(settings) { return data.best[bestKey(settings,mode)] ?? null; },
    save(roundId, result) {
      if (recorded.has(roundId)) return false;
      // Re-read another tab's completed best before calculating an improvement.
      const latest = load();
      const category = bestKey(result.settings, mode);
      const eligible = result.reason !== 'manual' || mode === 'atlas-chain';
      const improved = eligible && result.score > (latest.best[category] ?? 0);
      const best = { ...latest.best };
      if (improved) best[category] = result.score;
      const next = { version:1, best, last:result };
      if (!valid(next)) throw new Error('Invalid round summary');
      recorded.add(roundId);
      data = next;
      if (writable) {
        try { storage.setItem(key,JSON.stringify(data)); }
        catch { writable = false; }
      }
      if (!writable) transient.set(key,data);
      return improved;
    },
  };
}
