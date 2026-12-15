const { test } = require('node:test');
const assert = require('node:assert/strict');
const { ProfileManager } = require('../player-system.js');
const { LocalProfile } = require('../game-core.js');

const playersKey = 'country-memory-players-v1';
const gameKey = 'country-memory-profile-v1';
function memory(seed) {
  const data = new Map(Object.entries(seed));
  return { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) };
}

test('damaged records cannot hide a usable player or overwrite a recoverable original', async () => {
  const saved = JSON.stringify({ profiles: [null, {id:'one', nickname:'Travel', stats:{lifetimeCorrect:51},
    modeStats:{'':null,'flag:match':{correct:5}}, mastery:{countries:'bad'} }], activeProfileId:'one' });
  const storage = memory({[playersKey]:saved});
  const manager = new ProfileManager(storage);
  await manager.initialize();
  assert.equal(manager.active.stats.lifetimeCorrect,51);
  assert.equal(manager.active.modeStats['flag:match'].correct,5);
  assert.equal(manager.available,false);
  manager.applySessionStart('one','flag:match');
  manager.applyAnswer('one','flag:match',{result:'correct',entityCode:'IN'});
  assert.deepEqual(manager.active.mastery.countries,['IN']);
  assert.equal(storage.getItem(playersKey),saved);
});

test('unreadable saves are left intact when setup or local play writes session progress',async () => {
  for (const raw of ['{unfinished','42','[]','null']) {
    const storage = memory({[playersKey]:raw, [gameKey]:raw});
    const manager = new ProfileManager(storage);
    await manager.initialize();
    manager.create({realName:'Test Player',nickname:'North'});
    const profile = new LocalProfile(storage);
    profile.select({family:'flag',variant:'match',difficulty:'medium'});
    assert.equal(manager.available,false);
    assert.equal(profile.available,false);
    assert.equal(storage.getItem(playersKey),raw);
    assert.equal(storage.getItem(gameKey),raw);
  }
});

test('blocked and full storage expose session-only play and keep working in memory',async () => {
  for (const storage of [null,{getItem(){return null},setItem(){throw new Error('full')}}]) {
    const manager = new ProfileManager(storage);
    await manager.initialize();
    manager.create({realName:'Test Player',nickname:'East'});
    assert.equal(manager.active.nickname,'East');
    assert.equal(manager.available,false);
  }
});

test('stored settings only select actual own game and variant keys', () => {
  for (const lastMode of [{family:'toString',variant:'name'},{family:'flag',variant:'constructor'}]) {
    const settings = new LocalProfile(memory({[gameKey]:JSON.stringify({lastMode})}));
    assert.deepEqual(settings.data.lastMode,{family:'conquest',variant:'relaxed'});
  }
});

test('an idle tab loading a profile cannot replace another tab’s saved progress',async () => {
  const storage = memory({});
  const first = new ProfileManager(storage);
  first.create({realName:'Test Player',nickname:'South'});
  const idle = new ProfileManager(storage);
  first.applySessionStart(first.active.id,'flag:match');
  await idle.initialize();
  assert.equal(new ProfileManager(storage).active.stats.gamesStarted,1);
});
