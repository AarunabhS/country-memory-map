const test = require('node:test');
const assert = require('node:assert/strict');
const countries = require('../scripts/load-game-data.cjs');
const { AnswerValidator } = require('../game-core.js');
const lookup = new AnswerValidator(countries);
const id = name => lookup.resolveId(name);
let Round, borders, atlas, geo;
test.before(async () => {
  ({ ChallengeRound: Round } = await import('../src/challenges/round.js'));
  geo = await import('../src/challenges/geography.js');
  borders = geo.verifiedBorders(countries);
  atlas = geo.atlasTable(countries);
});

function start(options, now = 0) {
  const game = new Round(options);
  assert.equal(game.deadline,null);
  assert.ok(game.ready(game.token,now));
  assert.equal(game.ready(game.token,now+1),false);
  return game;
}
const border = (name='Germany',timed=true) => ({mode:'border-rush',timed,anchor:id(name),neighbours:borders.get(id(name))});
const chain = (timed=true) => ({mode:'atlas-chain',timed,anchor:id('India'),atlas});
const submit = (g,name,now=1) => g.submit(g.token,id(name),now);

test('only complete, unambiguous and reciprocal reviewed prompts are offered', () => {
  assert.equal(borders.size,46);
  assert.equal(borders.size,Object.keys(geo.REVIEWED_BORDERS).length);
  for (const [key,ids] of borders) {
    assert.ok(ids.length && !ids.includes(key));
    assert.equal(new Set(ids).size,ids.length);
    for (const other of ids) assert.ok(countries.find(c => c.country_id === other).borders.includes(key));
  }
  for (const label of ['Japan','Brazil','Italy','Vatican City','Denmark','Canada','France','Spain']) assert.ok(!borders.has(id(label)));
  for (const bad of ['missing','asymmetric','extra','duplicate','self']) {
    const data = structuredClone(countries), c = data.find(c => c.iso_code === 'PRT');
    if (bad === 'missing') c.borders = [];
    else if (bad === 'asymmetric') data.find(c => c.iso_code === 'ESP').borders = [];
    else c.borders.push(bad === 'self' ? c.country_id : bad === 'duplicate' ? id('Spain') : id('France'));
    assert.ok(!geo.verifiedBorders(data).has(c.country_id),bad);
  }
  assert.throws(()=>new Round(border('Japan')), /eligible/);
});

test('Border Rush allows aliases, ignores a repeat and scores nine real German neighbours', () => {
  const g = start(border());
  assert.equal(g.deadline,60000);
  assert.equal(submit(g,'Atlantis').kind,'wrong');
  assert.equal(submit(g,'Italy').kind,'wrong');
  assert.equal(submit(g,'Czech Republic').kind,'accepted');
  assert.equal(submit(g,'Czechia').kind,'duplicate');
  for (const country of ['Austria','Belgium','Denmark','France','Luxembourg','Netherlands','Poland','Switzerland']) submit(g,country,59999);
  assert.equal(g.phase,'results');
  assert.equal(g.reason,'complete');
  assert.equal(g.score,9);
  assert.equal(g.attempts,11);
  assert.equal(g.used.size,9);
  assert.equal(g.tick(g.token,60000),null);
  assert.equal(g.finish('manual',60000),null);
});

test('Portugal accepts Spain once, the deadline wins a tie and practice never times out', () => {
  const g = start(border('Portugal'));
  const old = g.token;
  assert.equal(submit(g,'Spain',59999).kind,'results');
  assert.equal(g.submit(old,id('Spain'),59999),null);
  assert.equal(g.score,1);
  const h = start(border('Portugal'));
  assert.equal(h.submit(old,id('Spain'),1),null);
  submit(h,'Spain',60000);
  assert.deepEqual([h.score,h.reason],[0,'timeout']);
  const p = start(border('Portugal',false));
  assert.equal(p.deadline,null);
  submit(p,'Spain',999999);
  assert.equal(p.score,1);
});

test('Atlas Chain uses all 195 canonical English labels, including punctuation, accents and alternate names', () => {
  assert.equal(atlas.size,195);
  for (const c of countries) {
    assert.equal(id(c.canonical_name),c.country_id);
    assert.match(atlas.get(c.country_id).first+atlas.get(c.country_id).last,/^[A-Z]{2}$/);
  }
  assert.deepEqual(geo.letters('“São Tomé and Príncipe!”'),{first:'S',last:'E'});
  assert.deepEqual(atlas.get(id('USA')),{first:'U',last:'A'});
  assert.deepEqual(atlas.get(id('Czech Republic')),{first:'C',last:'A'});
  assert.deepEqual(atlas.get(id('Guinea-Bissau')),{first:'G',last:'U'});
  assert.deepEqual(atlas.get(id('The Bahamas')),{first:'T',last:'S'});
  const g = start({...chain(false),anchor:id('Iceland')});
  assert.equal(g.letter,'D');
  submit(g,'Dominicus');
  assert.equal(g.score,0);
  submit(g,'Dominica');submit(g,'Albania');submit(g,'America');
  assert.equal(g.score,2,'America resolves to United States of America and must begin with U');
  const h = start({...chain(false),anchor:id('Laos')});
  submit(h,'Sao Tome and Principe');
  assert.equal(h.letter,'E');
});

test('Atlas invalid and duplicate answers never reset time, valid moves do, and replay is fresh', () => {
  const g = start(chain());
  assert.equal(g.letter,'A');
  assert.equal(submit(g,'Germany',5000).kind,'wrong');
  assert.equal(submit(g,'India',7000).kind,'duplicate');
  assert.equal(g.deadline,20000);
  const old = g.token;
  submit(g,'Australia',9000);
  assert.equal(g.deadline,29000);
  assert.equal(g.submit(old,id('Argentina'),9999),null);
  submit(g,'Argentina',21000);
  assert.equal(g.deadline,41000);
  assert.equal(submit(g,'Australia',37000).kind,'duplicate');
  assert.equal(g.deadline,41000);
  assert.equal(g.tick(old,41001),null);
  submit(g,'Algeria',41000);
  assert.deepEqual([g.reason,g.score,g.used.size],['timeout',2,3]);
  assert.deepEqual([...start(chain()).used],[id('India')]);
});

test('a last letter with no unused successor wins, including an exhausted seed', () => {
  const subset = geo.atlasTable(countries.filter(c=>['IND','AUS','ARG'].includes(c.iso_code)));
  const g = start({...chain(false),atlas:subset});
  submit(g,'Australia');submit(g,'Argentina');
  assert.deepEqual([g.score,g.phase,g.reason],[2,'results','chain']);
  const h = start({...chain(false),atlas:new Map([[id('India'),{first:'I',last:'X'}]])});
  assert.equal(h.reason,'chain');
});

const questions = (count,kind='detective') => Array.from({length:count},(_,n)=>({target:countries[n].country_id,topic:kind}));
test('Detective scores the first and last clue, advances once per mistake or reveal, locks each answer', () => {
  const q = questions(5), g = start({mode:'country-detective',questions:q});
  const guess = g.token;
  assert.equal(g.submit(guess,q[0].target,1).credit,1000);
  assert.equal(g.submit(guess,q[0].target,2),null);
  const next = g.token;
  g.next(next,2);
  assert.equal(g.next(next,2),null);
  g.ready(g.token,3);
  const wrong = g.token;
  assert.equal(g.submit(wrong,null,4).kind,'wrong');
  assert.equal(g.submit(wrong,null,5),null);
  assert.equal(g.value,800);
  for (let i=0;i<3;i++) g.submit(g.token,null,6+i,{skip:true});
  assert.equal(g.submit(g.token,q[1].target,10).credit,200);
  assert.equal(g.attempts,3);
  assert.equal(g.skips,3);
  for (let i=2;i<5;i++) {
    g.next(g.token,11);g.ready(g.token,12);
    for(let j=0;j<5;j++) g.submit(g.token,null,13+j,{skip:i===3});
    assert.equal(g.history[i].credit,0);
    assert.equal(g.history[i].target,q[i].target);
    assert.equal(g.phase,'feedback');
  }
  g.next(g.token,20);
  assert.deepEqual([g.phase,g.reason,g.score,g.correct,g.history.length],['results','complete',1200,2,5]);
});

test('finite rounds stop if the content pool is exhausted, before another deadline starts', () => {
  const q = questions(1,'landmark'), g = start({mode:'landmark-hunter',questions:q});
  g.submit(g.token,q[0].target,1);
  g.next(g.token,2);
  assert.equal(g.reason,'exhausted');
  assert.equal(g.score,1);
  assert.equal(g.deadline,null);
  assert.throws(()=>new Round({mode:'globe-drop',questions:[]}), /eligible/);
});

test('Survival starts only when ready, loses a single life per expiry and dismisses old callbacks', () => {
  const q = questions(6,'location'), g = new Round({mode:'survival',timed:true,questions:q});
  assert.equal(g.tick(g.token,90000),null);
  g.ready(g.token,90000);
  const old = g.token;
  assert.equal(g.submit(old,q[0].target,110000).kind,'timeout');
  assert.equal(g.tick(old,120000),null);
  assert.equal(g.lives,2);
  g.next(g.token,120000);g.ready(g.token,120001);g.submit(g.token,null,120002);
  assert.equal(g.lives,1);
  g.next(g.token,120003);g.ready(g.token,120004);
  g.tick(g.token,990000);
  assert.equal(g.lives,0);assert.equal(g.reason,'lives');
  assert.equal(g.next(g.token,999999).kind,'results');
  assert.equal(g.submit(g.token,q[2].target,999999),null);
  assert.equal(g.history.length,3);
  const second = start({mode:'survival',timed:false,questions:q});
  assert.equal(second.submit(old,q[0].target,12000),null);
  second.dispose();
  assert.equal(second.submit(second.token,q[0].target,12100),null);
  assert.equal(second.lives,3);
});
