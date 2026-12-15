const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const crypto = require('node:crypto');
const countries = require('../scripts/load-game-data.cjs');
const byId = new Map(countries.map(c=>[c.country_id,c]));
const byIso = new Map(countries.map(c=>[c.iso_code,c]));
const geo = {};
vm.runInNewContext(fs.readFileSync('countries-data.js','utf8'),{window:geo});
const features = new Map(geo.COUNTRIES_GEOJSON.features.map(f=>[f.properties.ADM0_A3+'-'+f.properties.NE_ID,f]));
const feature = key=>features.get(key);
function rng(seed) {
  return () => ((seed = Math.imul(seed,1664525) + 1013904223 >>> 0) / 4294967296);
}
const normalize = text=>text.toLowerCase().normalize('NFD').replace(/[^a-z]/g,'');
let sites,photos,cases,topics,survival,Round;
test.before(async()=>{
  [sites,photos,cases,topics,survival,{ChallengeRound:Round}] = await Promise.all(
    ['locations','landmarks','detective','topics','survival','round'].map(key=>import('../src/challenges/'+key+'.js')));
});

test('thirty Detective cases each have five ordered clues, no leaked name and a unique final capital',()=>{
  const pool = cases.detectiveCases(countries);
  assert.equal(pool.length,30);
  assert.equal(new Set(pool.map(c=>c.target)).size,30);
  assert.equal(new Set(pool.map(c=>c.clues.at(-1))).size,30);
  for (const item of pool) {
    const c = byId.get(item.target);
    assert.equal(item.version,1);
    assert.equal(item.reviewed,'2026-12-15');
    assert.equal(item.sources.length,3);
    assert.ok(fs.existsSync(item.sources[1]));
    assert.equal(new Set(item.clues).size,5);
    for (const clue of item.clues) {
      assert.ok(clue.length>12);
      assert.ok(!normalize(clue).includes(normalize(c.canonical_name)), c.canonical_name+' '+clue);
    }
    assert.equal(item.clues[4],'My capital is '+c.capital[0].name+'.');
    assert.equal(countries.filter(v=>v.capital.some(k=>k.name===c.capital[0].name)).length,1);
  }
  const degraded = structuredClone(countries);
  degraded.find(c=>c.iso_code==='FRA').capital=[];
  assert.equal(cases.detectiveCases(degraded).length,29);
});

test('thirty local photographs match checksums, have attribution and non-answer text alternatives in at least twenty countries',()=>{
  const pool = photos.LANDMARKS, dir = 'public/landmarks/';
  const checks = new Map(fs.readFileSync(dir+'SHA256SUMS','utf8').trim().split('\n').map(line=>line.split('  ').reverse()));
  const credits = fs.readFileSync(dir+'CREDITS.md','utf8');
  assert.equal(pool.length,30);
  assert.equal(new Set(pool.map(k=>k.file)).size,30);
  assert.equal(new Set(pool.map(k=>k.iso)).size,29);
  for (const photo of pool) {
    const c = byIso.get(photo.iso);
    assert.ok(c);
    assert.match(photo.file,/^\d{2}\.jpg$/);
    assert.match(photo.source,/^https:\/\/commons\.wikimedia\.org\/wiki\/File:/);
    assert.match(photo.terms,/^https:\/\/(creativecommons.org|commons.wikimedia.org)\//);
    assert.match(photo.licence,/^(CC BY(-SA)? [234]\.[05]|CC0|Public domain)$/);
    assert.match(photo.reference,/^https:\/\//);
    assert.ok(photo.clue.length>30 && photo.fact.length>20 && photo.credit && photo.location);
    assert.ok(!normalize(photo.clue).includes(normalize(c.canonical_name)));
    for (const s of [photo.source,photo.terms,photo.title,photo.credit]) assert.ok(credits.includes(s),s);
    const data = fs.readFileSync(dir+photo.file);
    assert.ok(data.length<180000);
    assert.equal(data.readUInt16BE(0),0xffd8);
    assert.equal(crypto.createHash('sha256').update(data).digest('hex'),checks.get(photo.file));
  }
});

test('the geometry check excludes edges, holes, water and inverse dateline polygons',()=>{
  const box=(w,s,e,n)=>[[w,s],[w,n],[e,n],[e,s],[w,s]];
  const data = {type:'MultiPolygon',coordinates:[[box(-4,-4,4,4),box(-1,-1,1,1)],[box(179,15,-179,18)]]};
  for(const v of [[2,2],[-179.5,16],[179.5,16],[180,16],[-180,16]])assert.ok(sites.inside(data,v),v);
  for(const v of [[0,0],[1,1],[4,1],[-4,-4],[0,16],[179,17],[181,15],null,[],[Infinity,3]]) assert.equal(sites.inside(data,v),false);
  assert.equal(sites.inside({type:'GeometryCollection',geometries:[data]},[2,2]),true);
  const enclave=[28.25,-29.48];
  assert.ok(sites.inside(feature(byIso.get('LSO').country_id).geometry,enclave));
  assert.ok(!sites.inside(feature(byIso.get('ZAF').country_id).geometry,enclave));
});

test('all 46 location records fall inside their country, including multipart islands, tiny states and enclaves',()=>{
  const pool=sites.reviewedLocations(countries,feature);
  assert.equal(pool.length,46);
  assert.equal(pool.length,sites.SITES.length);
  assert.equal(new Set(pool.map(q=>q.target)).size,pool.length);
  for (const item of pool) {
    assert.ok(sites.inside(feature(item.target).geometry,item.point));
    assert.ok(!normalize(item.clue).includes(normalize(byId.get(item.target).canonical_name)));
    const overlaps=countries.filter(c=>sites.inside(feature(c.country_id)?.geometry,item.point));
    assert.deepEqual(overlaps.map(c=>c.country_id),[item.target]);
  }
  for(const iso of ['FJI','SMR','MCO','AND','NZL','JPN','IDN','LSO'])assert.ok(pool.some(q=>q.target===byIso.get(iso).country_id));
  assert.equal(sites.reviewedLocations(countries,()=>null).length,0);
});

function legalChoices(q) {
  assert.equal(q.options.length,4);
  assert.equal(new Set(q.options).size,4);
  assert.ok(q.options.includes(q.target));
  assert.ok(q.options.every(k=>byId.has(k)));
  if(q.topic==='Border'){
    const prompt=byId.get(q.anchor);
    assert.ok(!q.options.includes(q.anchor));
    assert.deepEqual(q.options.filter(id=>prompt.borders.includes(id)),[q.target]);
  }
}

test('seeded five-question rounds never repeat a country or a choice and can select every location',async()=>{
  for(const mode of ['country-detective','landmark-hunter','globe-drop']){
    const seen=new Set();
    for(let i=0;i<110;i++){
      const {questions}=await topics.prepareSeries(mode,countries,rng(i),feature);
      const second=await topics.prepareSeries(mode,countries,rng(i),feature);
      assert.equal(questions.length,5);
      assert.equal(new Set(questions.map(q=>q.target)).size,5);
      assert.deepEqual(questions.map(q=>[q.target,q.options]),second.questions.map(q=>[q.target,q.options]));
      for(const q of questions){if(mode!=='country-detective')legalChoices(q);seen.add(q.target)}
    }
    assert.equal(seen.size,{'country-detective':30,'landmark-hunter':29,'globe-drop':46}[mode]);
  }
  await assert.rejects(topics.prepareSeries('country-detective',countries.slice(0,1)),/Incomplete/);
  await assert.rejects(topics.prepareSeries('globe-drop',countries,rng(1),()=>null),/Incomplete/);
});

test('Survival serves five distinct topics per group, six ordered levels and no repeated prompt',async()=>{
  const pools=survival.survivalPools(countries,cases.detectiveCases(countries),await topics.landmarkQuestions(countries),await topics.locationQuestions(countries,feature),rng(31));
  assert.deepEqual(pools.map(p=>p.length),[30,30,46,30,46]);
  for(const pool of pools)for(const q of pool) {
    assert.ok([1,2,3].includes(q.band));
    if(q.topic==='Flag')assert.ok(fs.existsSync(byId.get(q.target).flag_asset)&&q.clue.length>24);
  }
  for(let seed=0;seed<50;seed++){
    const series=await topics.prepareSeries('survival',countries,rng(seed),feature);
    const g=new Round({mode:'survival',...series,timed:true});
    const ids=new Set();
    for(let level=1;level<=6;level++){
      const group=new Set();
      for(let i=0;i<5;i++){
        const q=g.question;
        legalChoices(q);group.add(q.topic);
        assert.equal(q.level,level);
        assert.equal(q.band,Math.ceil(level/2));
        const key=q.topic+':'+(q.anchor||q.landmark?.file||q.target);
        assert.ok(!ids.has(key));ids.add(key);
        g.ready(g.token,1000);
        assert.equal(g.deadline,21000);
        assert.equal(g.submit(g.token,'not-a-choice',1001),null);
        const token=g.token;
        g.submit(token,q.target,20999);
        assert.equal(g.tick(token,21000),null);
        assert.equal(g.lives,3);g.next(g.token,21002);
      }
      assert.equal(group.size,5);
    }
    assert.deepEqual([g.phase,g.reason,g.score,g.history.length],['results','exhausted',30,30]);
  }
});

test('Survival removes an unavailable topic with no life, score or time penalty and handles a fully depleted deck',async()=>{
  const game=new Round({mode:'survival',timed:true,...await topics.prepareSeries('survival',countries,rng(0),feature)});
  const topicsUsed=new Set();
  for(let i=0;i<5;i++){
    const token=game.token;
    topicsUsed.add(game.question.topic);
    const change=game.unavailable(token,40000*i);
    assert.equal(change.kind,i===4?'results':'replacement');
    assert.equal(game.ready(token,50000),false);
    assert.deepEqual([game.score,game.lives,game.attempts,game.number,game.deadline],[0,3,0,1,null]);
  }
  assert.equal(topicsUsed.size,5);
  assert.equal(game.reason,'exhausted');
});
