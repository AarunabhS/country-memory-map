const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const countries = require('../scripts/load-game-data.cjs');
const { seededRandom } = require('../game-core.js');
const daily = import('data:text/javascript;base64,' + fs.readFileSync('src/daily.js').toString('base64'));

test('Daily Five follows local dates and covers five regions with distinct choices', async () => {
  const { localDay, makeDeck } = await daily;
  const first = localDay(new Date(2026, 11, 13, 0, 1));
  assert.equal(first, '2026-12-13');
  const deck = makeDeck(countries, first, seededRandom);
  const ids = questions => questions.map(({target}) => target.country_id);
  assert.deepEqual(deck, makeDeck(countries, first, seededRandom));
  assert.notDeepEqual(ids(deck), ids(makeDeck(countries, '2026-12-14', seededRandom)));
  // Include leap day and a calendar-year rollover.
  for (let i = 0; i < 370; i++) {
    const day = localDay(new Date(2028, 0, 1+i));
    const questions = makeDeck(countries, day, seededRandom);
    assert.deepEqual(questions.map(q => q.type), ['flag', 'capital', 'outline', 'city', 'flag']);
    assert.equal(new Set(questions.map(q => q.target.continent)).size, 5);
    for (const { type, target, choices } of questions) {
      assert.equal(choices.length, 4);
      assert.equal(new Set(choices.map(c => c.canonical_name)).size, 4);
      assert.equal(new Set(choices.map(c => c.capital[0].name)).size, 4);
      assert.equal(choices.filter(c => ids(questions).includes(c.country_id)).length, 1);
      assert.ok(choices.includes(target));
      if (type === 'flag') {
        assert.ok(fs.existsSync(target.flag_asset));
        assert.ok(choices.every(c => !target.flagConfusableWith.includes(c.flag_code)));
      }
    }
  }
});

test('Daily progress resumes, scores once per date, and expires after a missed day', async () => {
  const { progressFor, record } = await daily;
  const day = '2026-12-31';
  const complete = progress => [true, false, true, true, false].reduce(record, progress);
  const start = progressFor(null, day);
  const one = record(start, true);
  assert.deepEqual(progressFor(JSON.parse(JSON.stringify(one)), day), one);
  assert.equal(one.streak, 0);
  const finished = complete(start);
  assert.equal(finished.streak, 1);
  assert.equal(finished.lastComplete, day);
  assert.equal(finished.answers.filter(Boolean).length, 3);
  assert.deepEqual(record(finished, true), finished);
  const tomorrow = progressFor(finished, '2027-01-01');
  assert.deepEqual(tomorrow.answers, []);
  assert.equal(tomorrow.streak, 1);
  assert.equal(complete(tomorrow).streak, 2);
  assert.equal(complete(progressFor(tomorrow, '2027-01-02')).streak, 1);
});

test('Daily progress discards invalid cached answers and impossible streaks', async () => {
  const { progressFor } = await daily;
  const day = '2026-12-13';
  for (const answers of [[1], [], [true, 'false'], { length: 2 }, null, Array(6).fill(true)]) {
    const data = progressFor({ answers, day, streak: -1, lastComplete: day }, day);
    assert.deepEqual(data, progressFor(null, day));
  }
  const partial = progressFor({ answers: [true, false], day, streak: 5, lastComplete: day }, day);
  assert.equal(partial.streak, 0);
});

// Exercise the actual click handlers without a browser dependency. Missing
// image renderers also exercise the accessible text alternative.
test('blocked storage keeps a session round, locks answers, and never scores review a second time', async () => {
  const vm = require('node:vm');
  const events = [];
  class Node {
    constructor(tag) { this.tag = tag; this.children = []; }
    append(...nodes) { this.children.push(...nodes); }
    prepend(node) { this.children.unshift(node); }
    replaceChildren(...nodes) { this.children = nodes; }
    setAttribute(key, value) { this[key] = value; }
    get firstChild() { return this.children[0]; }
    querySelector(key) {
      if (key === this.tag || key === '.' + this.className) return this;
      for (const node of this.children) {
        const found = node.querySelector?.(key);
        if (found) return found;
      }
    }
    focus() {}
    remove() {}
    scrollIntoView() {}
    showModal() { this.open = true; }
    close() { this.open = false; this.onclose(); }
  }
  const body = new Node('body');
  const context = vm.createContext({
    document: { createElement: tag => new Node(tag), body, dispatchEvent: event => events.push(event.detail) },
    CustomEvent: class { constructor(_, init) { this.detail = init.detail; } },
    window: {
      get localStorage() { throw new Error('Storage blocked'); },
      GeographyGame: { seededRandom }, CountryMemoryCountries: countries
    }
  });
  vm.runInContext(fs.readFileSync('src/daily.js', 'utf8').replaceAll('export function ', 'function '), context);
  const modal = () => body.children.at(-1);
  const find = name => modal().querySelector('.daily-' + name);
  const { localDay, makeDeck } = await daily;
  const deck = makeDeck(countries, localDay(), seededRandom);
  function answer(q, correct) {
    const options = find('options').children;
    const choice = options[q.choices.findIndex(c => (q.target === c) === correct)];
    choice.onclick();
    choice.onclick();
    assert.ok(options.every(o => o.disabled));
    find('primary').onclick();
  }
  context.openDaily();
  assert.match(find('note').textContent, /reload/);
  answer(deck[0], false);
  context.closeDaily();
  context.openDaily();
  assert.match(find('count').textContent, /2 of 5/);
  for (const q of deck.slice(1)) answer(q, true);
  assert.match(modal().querySelector('h2').textContent, /4 \/ 5/);
  find('primary').onclick();
  answer(deck[0], true);
  assert.match(modal().querySelector('h2').textContent, /1 \/ 1/);
  assert.equal(events.length, 5);
  assert.equal(events.at(-1).streak, 1);
  assert.deepEqual([...events.at(-1).answers], [false, true, true, true, true]);
});
