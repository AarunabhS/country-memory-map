import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {handle,D1Store} from '../worker.mjs';
test('master changes require configured credentials, validated defaults and fresh revision',async()=>{
  const db = new DatabaseSync(':memory:');
  const sql = file=>readFileSync(new URL('../drizzle/'+file+'.sql',import.meta.url),'utf8');
  db.exec(sql('0000_wild_smasher'));
  db.exec(sql('0001_game_defaults'));
  const store = new D1Store({prepare:query=>({bind:(...args)=>({
    first:()=>db.prepare(query).get(...args), run:()=>({meta:db.prepare(query).run(...args)})
  })})});
  const env = {SETTINGS_USER:'owner',SETTINGS_PASSWORD:crypto.randomUUID()};
  const auth = 'Basic '+btoa('owner:'+env.SETTINGS_PASSWORD);
  const request = (body,authorization='',path='/owner/settings',config=env) =>
    handle(new Request('https://service.test'+path,{method:body?'POST':'GET',
      headers:{Origin:'https://arunabhosom.com',Authorization:authorization,'Content-Type':'application/json'},
      body:body && JSON.stringify(body)}),store,1234,config);
  const changes = {version:0,defaults:{'atlas-chain':{seconds:47,pace:'timed'}}};
  assert.equal((await request(changes,auth,undefined,{})).status,503);
  assert.equal((await request(changes)).status,401);
  assert.equal((await request(undefined,'Basic abc')).status,401);
  assert.equal((await request(changes,auth,'/settings')).status,405);
  for (const defaults of [{survival:{seconds:1}},{'border-rush':{anchor:'ZZZ'}},{admin:true},{'globe-drop':{count:12}}])
    assert.equal((await request({version:0,defaults},auth)).status,400);
  assert.equal((await request(changes,auth)).status,200);
  assert.equal((await request(changes,auth)).status,409);
  const response = await request(undefined,'','/settings');
  assert.deepEqual(await response.json(),{version:1,defaults:changes.defaults});
  for (let i=0;i<12;i++) await request();
  assert.equal((await request()).status,429);
  db.close();
});
