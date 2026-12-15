const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const GeographyGame = require('../game-core.js');
const countries = require('../scripts/load-game-data.cjs');
const source = fs.readFileSync('game-ui.js', 'utf8');

// Exercise the real view functions with a small DOM stub, like quiz-lifecycle.test.cjs.
function view() {
  const controls = new Map();
  const createElement = tag => ({
    tag, children: [], attributes: {},
    append(...children) { this.children.push(...children); },
    replaceChildren(...children) { this.children = children; },
    setAttribute(key, value) { this.attributes[key] = value; },
    focus() { this.focused = true; },
    showModal() { this.open = true; }
  });
  const $ = id => {
    if (!controls.has(id)) controls.set(id, createElement(id));
    return controls.get(id);
  };
  const context = {
    $, countries, GeographyGame, MODES: GeographyGame.MODES, byId: new Map(countries.map(c => [c.country_id, c])),
    profile: { data: { recent: [] }, select() {} }, hostedGame: false, syncChoiceSelection() {}, renderShell() {},
    families: { conquest: 'World Conquest', flag: 'Flag Games', capital: 'Capital Clash' },
    variants: { relaxed: 'Relaxed', match: 'Flag Match', classic: 'Classic' },
    document: { createElement }, app: { classList: { add() {} } }, formatTime: String,
    window: { FlagComponent: { create(c) { return c.flag_asset; } } }
  };
  vm.createContext(context);
  for (const [from, to] of [['activeConfig','chooseFamily'], ['updateSetup','disableFlagAnswers'], ['showResults','menu']]) {
    const part = source.slice(source.indexOf('    function ' + from + '('), source.indexOf('    function ' + to + '('));
    vm.runInContext(part, context);
  }
  $('gameDifficulty').value = 'medium';
  $('gameQuestionTime').value = '20';
  $('gameQuestionCount').value = '20';
  $('gameRegion').value = 'Africa';
  return context;
}

test('round length follows supported solo engine formats and never changes blitz or Quiz', () => {
  const h = view();
  for (const [family, variant] of [['capital','classic'], ['flag','match'], ['flag','recall'], ['find','standard'], ['find','continent']]) {
    h.family = family;
    h.$('gameVariant').value = variant;
    for (const length of [10,20,30]) {
      h.$('gameQuestionCount').value = String(length);
      h.updateSetup();
      const engine = new GeographyGame.Engine(countries);
      engine.start(h.activeConfig());
      assert.equal(engine.state.questionLimit, length);
      assert.equal(h.$('questionCountField').hidden, false);
    }
  }
  for (const [family, variant] of [['conquest','sprint'], ['capital','blitz'], ['find','blitz'], ['quiz','trivia']]) {
    h.family = family;
    h.$('gameVariant').value = variant;
    h.updateSetup();
    assert.equal(h.$('questionCountField').hidden, true);
    assert.equal(h.activeConfig().questionCount, undefined);
  }
});

test('continental setup prevents empty pools and discloses unavoidable repeats', () => {
  const h = view();
  h.family = 'find';
  h.$('gameVariant').value = 'continent';
  h.$('gameRegion').value = 'South America';
  // A partial data load can leave a continent without expert questions.
  h.countries = countries.filter(c => c.countryLocationDifficulty !== 4);
  h.$('gameDifficulty').value = 'expert';
  h.updateSetup();
  const engine = new GeographyGame.Engine(h.countries);
  assert.throws(() => engine.start(h.activeConfig()), /No countries match/);
  assert.equal(h.$('startGame').disabled, true);
  assert.match(h.$('setupError').textContent, /Medium/);
  h.$('gameDifficulty').value = 'medium';
  h.updateSetup();
  engine.start(h.activeConfig());
  assert.equal(h.$('startGame').disabled, false);
  assert.equal(h.eligibleCount(h.activeConfig()), engine.pool.length);
  assert.match(h.$('gameRules').textContent, /repeat/);
});

test('review is lazy, batched, keyboard reachable and does not truncate the practice set', () => {
  const h = view();
  const engine = new GeographyGame.Engine(countries);
  engine.start({family:'conquest',variant:'relaxed'});
  engine.submitText('India');
  engine.finish('manual');
  const result = engine.result;
  h.showResults(result);
  const list = h.$('missedList'), details = h.$('missedDetails'), more = h.$('moreReview');
  assert.equal(h.$('resultsTitle').textContent, 'Round ended');
  assert.equal(h.$('resultsTitle').focused, true);
  assert.equal(h.$('practiceMissed').textContent, 'Practice remaining');
  assert.equal(list.children.length, 0);
  details.open = true;
  details.ontoggle();
  assert.equal(list.children.length, 6);
  const country = h.byId.get(result.missedCountries[0]);
  assert.equal(list.children[0].children[0], country.flag_asset);
  const [title, facts] = list.children[0].children[1].children;
  assert.equal(title.textContent, country.canonical_name);
  assert.ok(facts.textContent.includes(country.capital[0].name));
  more.onclick();
  assert.equal(list.children.length, 12);
  assert.equal(list.children[6].focused, true);
  details.ontoggle();
  assert.equal(list.children.length, 12);
  assert.equal(result.missedCountries.length, 194);
  engine.start({ ...result.config, practiceIds: result.missedCountries });
  assert.equal(engine.pool.length, 194);
});

test('a recovered flag answer stays distinct from a timeout in review', () => {
  const h = view();
  let time = 0;
  const engine = new GeographyGame.Engine(countries, {now: () => time});
  engine.start({family:'flag',variant:'match',questionTime:10});
  const target = engine.state.currentQuestion;
  engine.submitFlag(target.options.find(id => id !== target.countryId));
  engine.submitFlag(target.countryId);
  time = 701;
  engine.tick();
  time += 10001;
  engine.tick();
  engine.finish();
  h.showResults(engine.result);
  const details = h.$('missedDetails');
  details.open = true;
  details.ontoggle();
  assert.deepEqual(h.$('missedList').children.map(row => row.children[2].textContent), ['Retried','Timed out']);
  assert.equal(h.$('moreReview').hidden, true);
  assert.equal(h.$('practiceMissed').disabled, false);
});

test('a damaged recent entry does not interrupt setup, valid scores or disabled-storage guidance', () => {
  const h = view();
  h.profile.data.recent = [null, {}, 'old', { config: {family:'flag',variant:'match'}, correct:4, total:10, score:380 }];
  h.updateRecent();
  assert.equal(h.$('recentResults').children.length, 1);
  assert.match(h.$('recentResults').children[0].textContent, /Flag Match.*4\/10.*380/);
  assert.match(h.$('storageNote').textContent, /unavailable/);
});

test('the local HTML preview blocks challenge replays while web results allow them', () => {
  const h = view();
  const engine = new GeographyGame.Engine(countries);
  engine.start({family:'conquest', variant:'relaxed'});
  engine.submitText('France');
  engine.finish();
  const result = {...engine.result, replay: {seed:1}};
  h.location = {protocol: 'file:'};
  h.showResults(result);
  assert.equal(h.$('challengeFriends').hidden, true);
  assert.equal(h.$('challengeFriends').disabled, true);
  h.location.protocol = 'https:';
  h.showResults(result);
  assert.equal(h.$('challengeFriends').hidden, false);
  assert.equal(h.$('challengeFriends').disabled, false);
});

test('Flag Match keys go through normal clicks and never select removed or disabled cards', () => {
  const clicked = [];
  let onKey;
  const flagChoices = {
    children: Array.from({length:4}, (_, i) => ({click() {clicked.push(i);}})),
    addEventListener(name, callback) {assert.equal(name,'keydown');onKey = callback;}
  };
  const registration = source.slice(source.indexOf("    flagChoices.addEventListener('keydown'"), source.indexOf('    function flagButtonFor('));
  vm.runInNewContext(registration, {flagChoices});
  const press = (key, options = {}) => onKey({key, preventDefault() {}, ...options});
  flagChoices.children[0].disabled = true;
  flagChoices.children[1].hidden = true;
  press('1'); press('2'); press('3'); press('4', {repeat:true}); press('4', {metaKey:true}); press('4');
  assert.deepEqual(clicked, [2,3]);
});
