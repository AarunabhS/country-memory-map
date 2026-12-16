const test = require('node:test');
const assert = require('node:assert/strict');
const {Engine} = require('../game-core.js');
const countries = require('../scripts/load-game-data.cjs');

test('site defaults, personal overrides, reset and isolated fallback storage',async()=>{
  const {preferences,validate,games,baseline} = await import('../src/settings.mjs');
  for (const slug of Object.keys(games)) assert.ok(validate({[slug]:baseline(slug)}));
  const data = new Map();
  const storage = {getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v)};
  const mode = 'atlas-chain';
  const p = preferences(storage);
  p.publish({[mode]:{pace:'timed',seconds:32}});
  assert.throws(()=>p.save(null,mode,{seconds:47}));
  assert.throws(()=>p.save('a',mode,{seconds:121}));
  assert.equal(p.save('a',mode,{seconds:47}),true);
  assert.equal(preferences(storage).get('a',mode).seconds,47);
  for (const id of ['b',null]) assert.equal(p.get(id,mode).seconds,32);
  p.save('a',mode,{});
  assert.equal(p.get('a',mode).seconds,32);
  storage.setItem('cmm.preferences.v1.a','broken');
  assert.equal(p.save('a',mode,{seconds:36}),false);
  assert.equal(p.get('a',mode).seconds,36);
  assert.equal(data.get('cmm.preferences.v1.a'),'broken');
});

test('custom timers and series lengths isolate bests and keep the original categories',async()=>{
  const {bestKey} = await import('../src/challenges/records.js');
  const {ChallengeRound} = await import('../src/challenges/round.js');
  const mode = 'atlas-chain', options = {timed:true,anchor:'IND'};
  assert.equal(bestKey({...options,seconds:20},mode),'timed.IND');
  assert.notEqual(bestKey({...options,seconds:47},mode),bestKey(options,mode));
  assert.equal(bestKey({anchor:'all',count:5},'globe-drop'),'standard.all');
  assert.notEqual(bestKey({anchor:'all',count:3},'globe-drop'),'standard.all');
  const round = new ChallengeRound({mode,...options,seconds:47,atlas:new Map([['IND',{last:'A'}],['ARG',{first:'A'}]])});
  round.ready(round.token,0);
  assert.equal(round.deadline,47000);
  round.submit(round.token,'FRA',2000);
  assert.equal(round.deadline,47000);
  const engine = new Engine(countries,{now:()=>0});
  engine.start({family:'flag',variant:'match',questionTime:42});
  assert.equal(engine.state.currentQuestion.deadline,42000);
  for (const count of [3,5,10]) {
    const g = new ChallengeRound({mode:'globe-drop',count,questions:Array(count).fill({target:'IND',topic:'Location'})});
    for (let i=1;i<=count;i++) {
      g.ready(g.token,i);
      g.submit(g.token,'IND',i);
      g.next(g.token,i);
    }
    assert.equal(g.reason,'complete');
    assert.equal(g.score,count);
  }
});
