const test = require('node:test');
const assert = require('node:assert/strict');
let openRecords;
test.before(async()=>{({openRecords}=await import('../src/challenges/records.js'))});
function memory() {
  const data = new Map([['country-memory-profile-v1','unchanged'],['cmm.daily.v1','unchanged']]);
  return { data, writes:0, getItem(k){return data.get(k)??null}, setItem(k,v){this.writes++;data.set(k,v)} };
}
const practice = {timed:false,anchor:'DEU'};
const score = (n=4,settings=practice) => ({score:n,settings,review:[],correct:n,attempts:n,skips:0,total:9,elapsed:10240,reason:'complete'});

test('local bests isolate profile, guest, game, version, clock and starting country, and record once', () => {
  const storage = memory(), params = {storage,playerId:'Mo',mode:'border-rush'};
  const first = openRecords(params);
  assert.equal(first.save(1,score()),true);
  assert.equal(first.save(1,score(9)),false);
  assert.equal(storage.writes,1);
  const reloaded = openRecords(params);
  assert.deepEqual(reloaded.last,score());
  assert.equal(reloaded.best(practice),4);
  for (const other of [{playerId:null},{playerId:'Nila'},{mode:'atlas-chain'},{version:2}])
    assert.equal(openRecords({...params,...other}).last,null);
  assert.equal(first.best({...practice,timed:true}),null);
  assert.equal(first.best({...practice,anchor:'PRT'}),null);
  assert.equal(reloaded.save(2,{...score(6),reason:'manual'}),false);
  assert.equal(reloaded.best(practice),4);
  assert.equal(first.save(3,score(8)),true);
  assert.equal(reloaded.save(4,score(5)),false);
  assert.equal(reloaded.best(practice),8);
  assert.equal(storage.data.size,3);
  assert.equal(storage.getItem('country-memory-profile-v1'),'unchanged');
  assert.equal(storage.getItem('cmm.daily.v1'),'unchanged');
});

test('a damaged, denied or full solo store preserves original bytes, supports session scores and flags the limitation', () => {
  for (const kind of ['malformed','invalid','denied','full','missing']) {
    const storage = memory();
    if (kind==='denied') storage.getItem=()=>{throw Error('denied')};
    if (kind==='full') storage.setItem=()=>{throw Error('full')};
    if (kind==='malformed'||kind==='invalid') storage.data.set('cmm.solo.v1.atlas-chain.id.'+kind,kind==='malformed'?'{':'{"version":1,"best":{},"last":{"review":null}}');
    const bytes = [...storage.data];
    const params={storage:kind==='missing'?null:storage,playerId:kind,mode:'atlas-chain'};
    const records=openRecords(params);
    records.save(2,{...score(5),reason:'manual'});
    assert.ok(records.sessionOnly);
    assert.equal(openRecords(params).best(practice),5);
    assert.deepEqual([...storage.data],bytes);
  }
});
