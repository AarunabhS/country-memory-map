// Five prompts from the existing country records. No engine, profile or room writes.
// Home reads the same {day, answers, streak, lastComplete} snapshot from storage
// or from the cmm-daily-progress event when the browser disallows storage.
const KEY = 'cmm.daily.v1';
const TYPES = ['flag', 'capital', 'outline', 'city', 'flag'];
// Compact, recognizable silhouettes without distant possessions or date-line splits.
const SHAPES = new Set('ARG BRA PER COL MEX CUB IND THA JPN KOR VNM SAU PAK CHN AUS MDG EGY DZA MAR KEN SOM ITA IRL ISL DEU POL SWE FIN GRC GBR'.split(' '));

export function localDay(date = new Date()) {
  return [date.getFullYear(), date.getMonth()+1, date.getDate()].map(n => String(n).padStart(2, '0')).join('-');
}

function yesterday(day) {
  // Calendar arithmetic keeps a 23- or 25-hour local day from breaking a streak.
  return new Date(Date.parse(day) - 86400000).toISOString().slice(0, 10);
}

export function progressFor(saved, day) {
  const answers = saved?.day === day && Array.isArray(saved.answers) &&
    saved.answers.length <= TYPES.length && saved.answers.every(a => typeof a === 'boolean') ? saved.answers.slice() : [];
  const complete = answers.length === TYPES.length;
  const valid = Number.isSafeInteger(saved?.streak) && saved.streak > 0 && saved.streak < Number.MAX_SAFE_INTEGER;
  const carry = valid && saved.lastComplete === (complete ? day : yesterday(day));
  return { day, answers, streak: carry ? saved.streak : Number(complete),
    lastComplete: complete ? day : carry ? saved.lastComplete : '' };
}

export function record(progress, correct) {
  if (progress.answers.length >= TYPES.length) return progress;
  const answers = [...progress.answers, correct];
  const complete = answers.length === TYPES.length;
  return { ...progress, answers, ...(complete && { streak: progress.streak + 1, lastComplete: progress.day }) };
}

export function makeDeck(records, day, seededRandom) {
  // Start with a familiar flag, visit five different continents, then finish
  // with a flag drawn from the wider pool. Use one unambiguous capital per card.
  const { next } = seededRandom(Math.imul(Date.parse(day) / 86400000, 0x9e3779b1));
  const pick = list => list[Math.floor(next() * list.length)];
  const pool = records.filter(c => c.flag_code && c.capital?.length === 1 && c.capital[0].role === 'capital');
  const targets = [];
  for (const type of TYPES) {
    const available = pool.filter(c => !targets.some(t => t.continent === c.continent));
    const preferred = available.filter(c => type === 'outline' ? SHAPES.has(c.iso_code)
      : !targets.length ? c.countryLocationDifficulty === 1
      : type === 'capital' || type === 'city' ? c.capitalDifficulty <= 2 && !c.capital[0].name.includes(c.canonical_name)
      : true);
    if (!preferred.length && (type === 'outline' || !available.length)) throw new Error('Daily question data unavailable');
    targets.push(pick(preferred.length ? preferred : available));
  }
  return targets.map((target, index) => {
    const type = TYPES[index];
    // Exclude other correct answers and nearly identical flags. Keep one
    // regional distractor so knowing the continent alone is rarely enough.
    const alternatives = pool.filter(c => !targets.includes(c) &&
      (type !== 'flag' || !target.flagConfusableWith?.includes(c.flag_code)));
    const choices = [];
    for (let i = 0; i < 3; i++) {
      const rest = alternatives.filter(c => !choices.includes(c) && !choices.some(o => o.capital[0].name === c.capital[0].name)
        && c.capital[0].name !== target.capital[0].name);
      const region = i === 0 ? rest.filter(c => c.continent === target.continent) : [];
      if (!rest.length) throw new Error('Daily choices unavailable');
      choices.push(pick(region.length ? region : rest));
    }
    choices.splice(Math.floor(next()*4), 0, target);
    return { type, target, choices };
  });
}

let dialog, memory, sessionOnly = false;

export function isSessionOnly() { return sessionOnly; }

function read() {
  if (!sessionOnly) {
    let raw;
    try { raw = window.localStorage.getItem(KEY); }
    catch { sessionOnly = true; }
    if (!sessionOnly) {
      try {
        const saved = raw == null ? null : JSON.parse(raw);
        if (raw != null && (!saved || !Array.isArray(saved.answers) || saved.answers.length > TYPES.length ||
            !saved.answers.every(value => typeof value === 'boolean') || typeof saved.day !== 'string')) {
          sessionOnly = true;
        } else memory = saved;
      } catch { sessionOnly = true; }
    }
  }
  return progressFor(memory, localDay());
}

function save(progress) {
  memory = progress;
  if (!sessionOnly) {
    try { window.localStorage.setItem(KEY, JSON.stringify(progress)); }
    catch { sessionOnly = true; }
  }
  document.dispatchEvent(new CustomEvent('cmm-daily-progress', { detail: progress }));
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(label, className, action) {
  const node = element('button', className, label);
  node.type = 'button';
  node.onclick = action;
  return node;
}

function showClue(stage, { type, target }) {
  const city = target.capital[0].name;
  const textClue = () => stage.replaceChildren(element('strong', 'daily-text', city),
    element('span', '', 'Name the country with this capital'));
  if (type === 'city' || type === 'capital') {
    stage.append(element('strong', 'daily-text', type === 'city' ? target.canonical_name : city));
    return;
  }
  try {
    if (type === 'flag') {
      const frame = window.FlagComponent.create(target, { size: 'card', loading: 'eager', alt: 'Flag to identify' });
      window.FlagComponent.image(frame).onerror = textClue;
      stage.append(frame);
    } else {
      const shape = window.CountryOutlineComponent.create(window.GameMap.feature(target.country_id), { ariaLabel: 'Country outline to identify' });
      if (!shape.querySelector('path')) return textClue();
      stage.append(shape);
    }
    stage.append(button('Text clue', 'daily-clue', () => {
      textClue();
      // The focused button has just been replaced. Keep 1–4 inside the dialog.
      stage.closest('dialog')?.querySelector('h2')?.focus({ preventScroll:true });
    }));
  } catch { textClue(); }
}

export function closeDaily() {
  const current = dialog;
  if (current?.open) {
    current.close();
    current.remove();
  }
}

export function openDaily() {
  if (dialog?.open) return;
  let progress = read();
  const deck = makeDeck(window.CountryMemoryCountries, progress.day, window.GeographyGame.seededRandom);
  let round = deck, answers = progress.answers;
  const modal = dialog = element('dialog', '');
  modal.id = 'dailyFive';
  modal.setAttribute('aria-label', 'Daily Five');
  modal.onclose = () => {
    modal.remove();
    if (dialog === modal) dialog = null;
  };
  const header = element('header', 'daily-header');
  const count = element('span', 'daily-count');
  const close = button('×', 'daily-close', closeDaily);
  close.setAttribute('aria-label', 'Close Daily Five');
  header.append(element('strong', '', 'Daily Five'), count, close);
  const track = element('div', 'daily-track');
  track.setAttribute('aria-hidden', 'true');
  const content = element('section', 'daily-content');
  const note = element('p', 'daily-note');
  modal.append(header, track, content, note);

  function update() {
    const done = answers.length === round.length;
    const title = round === deck ? 'Question' : 'Review';
    count.textContent = done ? (round === deck ? 'Complete' : 'Reviewed') : title + ' ' + (answers.length+1) + ' of ' + round.length;
    track.replaceChildren(...round.map((_, i) => element('span', i >= answers.length ? '' : answers[i] ? 'is-right' : 'is-wrong')));
    note.textContent = sessionOnly ? 'Storage unavailable. Progress lasts until you reload.'
      : round !== deck ? 'Review leaves your daily score unchanged.'
      : done ? 'Daily progress stays on this device.' : 'Choose an answer or press 1–4.';
  }

  function heading(text) {
    const h = element('h2', '', text);
    h.tabIndex = -1;
    h.id = 'dailyPrompt';
    h.setAttribute('aria-describedby', 'dailyQuestionStatus');
    return h;
  }
  count.id = 'dailyQuestionStatus';

  function results() {
    const score = answers.filter(Boolean).length;
    const missed = round.filter((_, i) => !answers[i]);
    const title = heading(score + ' / ' + round.length + (round === deck ? ' correct' : ' in review'));
    const subtitle = element('p', 'daily-streak', progress.streak + (progress.streak === 1 ? ' day' : ' days') +
      ' in a row · New questions at midnight');
    const list = element('ul', 'daily-recap');
    round.forEach(({ target }, i) => {
      const item = element('li', answers[i] ? 'is-right' : 'is-wrong');
      const status = element('span', '', answers[i] ? '✓' : '×');
      status.setAttribute('role', 'img');
      status.setAttribute('aria-label', answers[i] ? 'Correct' : 'Missed');
      item.append(status, element('b', '', target.canonical_name), element('span', '', target.capital[0].name));
      list.append(item);
    });
    const actions = element('div', 'daily-actions');
    if (missed.length) actions.append(button('Retry missed (' + missed.length + ')', 'daily-primary', () => {
      round = missed;
      answers = [];
      render();
    }));
    actions.append(button('Done', missed.length ? '' : 'daily-primary', closeDaily));
    content.replaceChildren(title, subtitle, list, actions);
  }

  function render() {
    update();
    if (answers.length === round.length) results();
    else question();
    modal.scrollTop = 0;
    if (modal.open) content.querySelector('h2').focus({ preventScroll: true });
  }

  function question() {
    const index = answers.length;
    const current = round[index];
    const { type, target, choices } = current;
    const title = heading(type === 'city' ? 'Which city is the capital?' : type === 'capital' ? 'Which country has this capital?' : 'Which country is this?');
    const stage = element('div', 'daily-stage');
    stage.id = 'dailyClue';
    stage.setAttribute('aria-live', 'polite');
    title.setAttribute('aria-describedby', 'dailyQuestionStatus dailyClue');
    showClue(stage, current);
    const options = element('div', 'daily-options');
    options.setAttribute('role', 'group');
    options.setAttribute('aria-labelledby', title.id);
    const footer = element('div', 'daily-feedback');
    footer.hidden = true;
    const feedback = element('p', '');
    feedback.id = 'dailyFeedback';
    feedback.setAttribute('role', 'status');
    footer.append(feedback);
    choices.forEach((choice, i) => {
      const label = type === 'city' ? choice.capital[0].name : choice.canonical_name;
      const option = button(label, '', () => {
        if (option.disabled || answers.length !== index) return;
        const latest = read();
        if (latest.day !== progress.day || latest.answers.join() !== progress.answers.join()) {
          // Another tab advanced this round, or the calendar changed.
          closeDaily();
          openDaily();
          return;
        }
        const correct = choice === target;
        if (round === deck) {
          progress = record(progress, correct);
          answers = progress.answers;
          save(progress);
        } else answers.push(correct);
        const right = options.children[choices.indexOf(target)];
        for (const control of options.children) control.disabled = true;
        stage.querySelector('button')?.remove();
        right.className = 'is-right';
        right.firstChild.textContent = '✓';
        if (!correct) {
          option.className = 'is-wrong';
          option.firstChild.textContent = '×';
        }
        update();
        count.textContent = answers.length + ' of ' + round.length;
        if (!sessionOnly && round === deck) note.textContent = 'Daily progress stays on this device.';
        feedback.append(element('strong', correct ? 'is-right' : 'is-wrong', correct ? 'Correct! ' : 'Missed. '),
          target.capital[0].name + ' is the capital of ' + target.canonical_name + ' in ' + target.continent + '.');
        const next = button(answers.length === round.length ? 'See results' : 'Next →', 'daily-primary', render);
        next.setAttribute('aria-describedby', feedback.id);
        footer.append(next);
        footer.hidden = false;
        next.focus({ preventScroll: true });
        next.scrollIntoView({ block: 'nearest' });
      });
      const key = element('span', '', i+1);
      key.setAttribute('aria-hidden', 'true');
      option.prepend(key);
      options.append(option);
    });
    content.replaceChildren(title, stage, options, footer);
  }

  modal.onkeydown = event => {
    if (event.metaKey || event.ctrlKey || event.altKey || event.repeat) return;
    if (/^[1-4]$/.test(event.key)) modal.querySelectorAll('.daily-options button')[Number(event.key)-1]?.click();
  };
  render();
  document.body.append(modal);
  modal.showModal();
  content.querySelector('h2').focus({ preventScroll: true });
}
