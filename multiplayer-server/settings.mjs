import countries from './shared/countries.json' with { type:'json' };
import { verifiedBorders } from '../src/challenges/geography.js';
import {validate} from '../src/settings.mjs';

const encoder = new TextEncoder();
async function matches(actual,expected) {
  const digest = text => crypto.subtle.digest('SHA-256',encoder.encode(text));
  const a = new Uint8Array(await digest(actual));
  const b = new Uint8Array(await digest(expected));
  let diff = 0;
  for (let i=0;i<a.length;i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

export async function settingsRequest({request,store,env,now,send,key}) {
  const admin = new URL(request.url).pathname === '/owner/settings';
  if (!admin && request.method !== 'GET') return send({error:'READ_ONLY'},405);
  if (admin) {
    if (!env.SETTINGS_USER || !(env.SETTINGS_PASSWORD?.length >= 32)) return send({error:'DISABLED'},503);
    if (await store.rate('owner:'+key,now)>12) return send({error:'TRY_LATER'},429);
    const expected = 'Basic '+btoa(env.SETTINGS_USER+':'+env.SETTINGS_PASSWORD);
    if (!await matches(request.headers.get('Authorization') || '',expected)) return send({error:'DENIED'},401);
  }
  if (request.method === 'POST') {
    if (request.headers.get('Content-Type') !== 'application/json') return send({error:'JSON_REQUIRED'},415);
    let input;
    try {
      const body = await request.text();
      if (body.length > 4096) return send({error:'TOO_LARGE'},413);
      input = JSON.parse(body);
    } catch { return send({error:'INVALID_JSON'},400); }
    if (!Number.isSafeInteger(input?.version) || !validate(input.defaults)) return send({error:'INVALID_SETTINGS'},400);
    for (const [slug,{anchor}] of Object.entries(input.defaults)) {
      if (!anchor) continue;
      const country = countries.find(c=>c.iso_code === anchor);
      if (!country || (slug === 'border-rush' && !verifiedBorders(countries).has(country.country_id))) return send({error:'INVALID_COUNTRY'},400);
    }
    await store.db.prepare("INSERT OR IGNORE INTO game_defaults (id,version,body) VALUES (?,0,'{}')").bind(1).run();
    const result = await store.db.prepare('UPDATE game_defaults SET body=?, version=version+1 WHERE id=1 AND version=?')
      .bind(JSON.stringify(input.defaults),input.version).run();
    if (result.meta.changes !== 1) return send({error:'STALE'},409);
  }
  const row = await store.db.prepare('SELECT body, version FROM game_defaults WHERE id=?').bind(1).first();
  return send({defaults:JSON.parse(row?.body || '{}'),version:row?.version || 0,
    countries:admin && request.method === 'GET' ? countries.map(({canonical_name,iso_code,country_id,borders})=>({canonical_name,iso_code,country_id,borders})) : undefined});
}
