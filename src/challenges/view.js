import { ChallengeRound } from './round.js?v=20261216';
import { verifiedBorders, atlasTable } from './geography.js';
import { openRecords } from './records.js?v=20261216';

const rules = {
  'border-rush': ['Name all the land neighbours of one country. Each distinct answer fills a slot and earns one point. Repeats cost nothing.', '60 seconds'],
  'atlas-chain': ['Start each country with the last letter of the previous country. Use each just once. Aliases count, but the name shown on the map decides the letter. Earn one point per link.', '20 seconds per link'],
  'country-detective': ['Identify five countries. Start at 1,000 points each. Every miss or extra clue cuts 200 points. Miss the fifth clue and the answer is revealed for zero.'],
  'landmark-hunter': ['Five landmarks, four choices each. Pick the country for one point. Use a descriptive clue any time, at no cost.'],
  'globe-drop': ['Identify the country at the centre of the globe. Five locations, one point each. Scroll or swipe up and down on the globe to zoom. The text clue is free.'],
  survival: ['Try to survive 30 questions with three lives. Flags, capitals, borders, landmarks and locations get harder every five correct answers. Earn one point per answer. A mistake or timeout costs one life.', '20 seconds per question'],
};

function node(tag, text, className) {
  const el = document.createElement(tag);
  if (text != null) el.textContent = text;
  if (className) el.className = className;
  return el;
}
const time = seconds => Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2,'0');
const localOnly = 'Storage unavailable. Scores will last only until this page closes or reloads.';

// The app host owns history, exit confirmation, end, replay, Home and dialog
// dismissal. All challenge-specific nodes and subscriptions have one lifetime.
export function createChallenge({ app, route, countries, player, defaults = {} }) {
  const mode = route.slug, [description,limit] = rules[mode];
  const border = mode === 'border-rush', chain = mode === 'atlas-chain';
  const detective = mode === 'country-detective', survival = mode === 'survival';
  const choices = !border && !chain && !detective;
  const borders = border ? verifiedBorders(countries) : null;
  const atlas = chain ? atlasTable(countries) : null;
  const validator = new window.GeographyGame.AnswerValidator(countries);
  const byId = new Map(countries.map(c => [c.country_id,c]));
  const byIso = new Map(countries.map(c => [c.iso_code,c]));
  const name = id => byId.get(id)?.canonical_name || 'Unknown';
  let storage;
  try { storage = window.localStorage; } catch { /* private browsing */ }
  let records = openRecords({ storage, playerId:player?.id, mode });
  const $ = id => document.getElementById(id);
  const panel = app.querySelector('.setup-panel');
  const dialog = $('resultsDialog');
  const events = new AbortController();
  const scroll = node('div', null, 'setup-scroll challenge-setup');
  // Short screens can require scrolling even when there is no configuration
  // field. Make the rules reachable without a pointer in those modes.
  scroll.setAttribute('role','region');
  scroll.setAttribute('aria-labelledby','challengeTitle');
  if (!limit) scroll.tabIndex = 0;
  const startRow = node('div', null, 'setup-start challenge-start');
  const stage = node('section');
  stage.id = 'challengeView';
  stage.setAttribute('aria-labelledby','challengePrompt');
  scroll.innerHTML = '<p class="eyebrow">Solo challenge</p><h2 id="challengeTitle" tabindex="-1"></h2>' +
    '<p id="challengeRules"></p><div class="setup-fields">' +
    '<label id="anchorLabel"><span></span><select id="challengeAnchor"></select></label>' +
    '<label id="paceLabel">Pace<select id="challengePace"><option value="practice">Practice · no timer</option><option value="timed"></option></select></label></div>' +
    '<p id="challengeBest"></p><button id="lastChallenge" type="button" hidden></button>' +
    '<p class="storage-note" id="challengeStorage"></p><p id="challengeError" role="status"></p>';
  startRow.innerHTML = '<button id="challengeStart" class="primary-button" type="button" aria-describedby="challengeRules">Start playing <span aria-hidden="true">↗</span></button>';
  stage.innerHTML = '<div class="challenge-hud" aria-label="Round progress">' +
    '<span id="challengeProgress"></span><span id="challengeScore"></span><span id="challengeLives"></span><span id="challengeTime" role="timer"></span></div>' +
    '<div class="challenge-sheet"><div class="challenge-board" tabindex="0" role="region" aria-label="Question and clues">' +
    '<p id="challengeTopic" class="eyebrow"></p><h2 id="challengePrompt" tabindex="-1"></h2>' +
    '<div id="challengeVisual"></div><div id="challengeClues"></div><div id="challengeCredit"></div></div>' +
    '<div class="challenge-response"><div id="challengeSlots" role="list" tabindex="0"></div>' +
    '<div id="challengeChoices" role="group" aria-labelledby="challengePrompt"></div>' +
    '<form id="challengeForm"><input id="challengeInput" aria-label="Country name" aria-describedby="challengePrompt" placeholder="Type a country" autocomplete="off" enterkeyhint="go" autocapitalize="words" autocorrect="off" spellcheck="false"><button type="submit" class="primary-button">Check</button></form>' +
    '<button id="challengeReveal" type="button"></button><p id="challengeFeedback" role="status" aria-atomic="true"></p>' +
    '<button type="button" class="primary-button" id="challengeNext" hidden>Next question</button></div></div>';
  scroll.hidden = startRow.hidden = stage.hidden = true;
  panel.append(scroll,startRow);
  app.append(stage);
  app.dataset.challenge = mode;
  app.setAttribute('data-hosted-game','');
  const art = app.querySelector('[data-game-link="' + mode + '"] .mission-art')?.cloneNode(true);
  if (art) {
    art.id = 'challengeSetupArt';
    scroll.prepend(art);
  }
  const anchor = $('challengeAnchor'), pace = $('challengePace'), startButton = $('challengeStart');
  const input = $('challengeInput'), form = $('challengeForm'), topic = $('challengeTopic');
  const prompt = $('challengePrompt'), feedback = $('challengeFeedback'), next = $('challengeNext');
  const visual = $('challengeVisual'), clues = $('challengeClues'), credit = $('challengeCredit');
  const slots = $('challengeSlots'), options = $('challengeChoices'), reveal = $('challengeReveal');
  const error = $('challengeError'), board = stage.querySelector('.challenge-board');
  const response = stage.querySelector('.challenge-response');
  const shell = phase => window.GameShell?.render({ root:app, display:{
    phase, family:'challenge', variant:mode, stage:mode, lives:survival, timed:!!round?.timed,
  }});
  let round, settings, clock, media, loading = false, disposed = false, saved = null;
  let startVersion = 0;
  $('challengeTitle').textContent = route.label;
  $('challengeRules').textContent = description;
  $('freeMap').textContent = 'Back to games';
  document.title = route.label + ' · Country Memory Map';
  $('paceLabel').hidden = !limit;
  $('anchorLabel').hidden = !border && !chain;
  if (border || chain) {
    $('anchorLabel').querySelector('span').textContent = border ? 'Target country' : 'First country';
    const eligible = [...(borders || atlas).keys()].map(id => byId.get(id));
    eligible.sort((a,b) => a.canonical_name.localeCompare(b.canonical_name,'en'));
    for (const c of eligible) anchor.add(new Option(c.canonical_name,c.iso_code));
  }
  let edited = false;
  const normalSeconds = border ? 60 : 20;
  function apply(values) {
    defaults = values;
    const last = records.last?.settings;
    if (limit) {
      pace.value = values.pace || (last?.timed ? 'timed' : 'practice');
      pace.options[1].textContent = 'Timed · ' + limit.replace(/^\d+/,values.seconds || normalSeconds);
    } else {
      $('challengeRules').textContent = description.replace(/five/i,values.count || 5);
    }
    if (border || chain) {
      anchor.value = values.anchor || last?.anchor || (border ? 'DEU' : 'IND');
      if (!anchor.value) anchor.selectedIndex = 0;
    }
  }
  apply(defaults);
  function config() {
    const timed = !!limit && pace.value === 'timed';
    return {timed,anchor:anchor.value || 'all',...(timed ? {seconds:defaults.seconds || normalSeconds} : {}),
      ...(!limit ? {count:defaults.count || 5} : {})};
  }
  function label(s) {
    const c = byIso.get(s.anchor);
    return [c?.canonical_name, limit ? (s.timed ? (s.seconds || normalSeconds)+'s' : 'Practice') : (s.count || 5)+' questions'].filter(Boolean).join(' · ');
  }
  function updateBest() {
    const best = records.best(config());
    $('challengeBest').textContent = (player?.nickname || 'Guest') + ' · ' + (best === null ? 'No best yet for these settings' : 'Best score ' + best.toLocaleString());
    $('challengeStorage').textContent = records.sessionOnly ? localOnly : 'Saved on this device. Only matching settings count toward your best.';
  }
  function clearClock() { clearInterval(clock); clock = null; }
  function releaseQuestion() {
    clearClock();
    media?.destroy();
    media = null;
  }
  function reset() {
    startVersion++;
    loading = false;
    if ($('profileChip')) $('profileChip').disabled = false;
    releaseQuestion();
    round?.dispose();
    round = null;
    saved = null;
    stage.setAttribute('aria-busy','true');
    stage.hidden = true;
    dialog.close();
    say('');
    anchor.disabled = pace.disabled = $('lastChallenge').disabled = false;
    startButton.firstChild.textContent = 'Start playing ';
    options.replaceChildren();
    visual.replaceChildren();
    credit.replaceChildren();
    clues.replaceChildren();
    input.value = '';
    error.textContent = '';
    startButton.removeAttribute('aria-busy');
  }
  function focus() {
    if (!disposed && !panel.hidden) $('challengeTitle').focus({preventScroll:true});
  }
  function showLast() {
    const last = records.last;
    $('lastChallenge').hidden = !last;
    if (last) $('lastChallenge').textContent = 'Last result · ' + last.score.toLocaleString() + (last.score === 1 ? ' point · ' : ' points · ') + label(last.settings);
  }
  function setup() {
    reset();
    $('gameTitle').textContent = route.label;
    app.classList.add('choosing');
    app.classList.remove('round-ended');
    panel.hidden = scroll.hidden = startRow.hidden = $('freeMap').hidden = false;
    stage.hidden = $('endGame').hidden = true;
    startButton.disabled = (border || chain) && !anchor.length;
    if (startButton.disabled) error.textContent = 'No verified countries are available. Choose another game or reload.';
    showLast();
    updateBest();
    scroll.scrollTop = 0;
    shell('setup');
    focus();
  }
  function say(text, kind = '') {
    feedback.className = kind;
    feedback.textContent = text;
  }
  function updateHud() {
    $('challengeProgress').textContent = border ? round.correct + ' / ' + round.neighbours.length + ' found'
      : chain ? 'Link ' + round.number : survival ? 'Question ' + round.number : round.number + ' / ' + round.limit;
    $('challengeScore').textContent = 'Score ' + round.score.toLocaleString();
    $('challengeLives').hidden = !survival;
    if (survival) $('challengeLives').textContent = 'Lives ' + round.lives;
    const remaining = $('challengeTime');
    remaining.hidden = !limit;
    if (limit) {
      const seconds = round.deadline === null ? null : Math.max(0,Math.ceil((round.deadline - Date.now()) / 1000));
      const text = round.timed ? (seconds === null ? 'Paused' : time(seconds)) : 'Practice';
      if (remaining.textContent !== text) remaining.textContent = text;
      remaining.classList.toggle('urgent', seconds !== null && seconds <= 5);
    }
  }
  function tick() {
    if (round?.phase !== 'answer') return;
    const change = round.tick(round.token,Date.now());
    if (change) handle(change);
    else if (round.timed) updateHud();
  }

  function showLinks() {
    const fixed = byIso.get(settings.anchor).country_id;
    const count = border ? round.neighbours.length : round.used.size;
    topic.textContent = border ? 'Land neighbours' : 'Next letter';
    const country = name(round.anchor);
    prompt.textContent = border ? 'Which countries border ' + country + '?' : country + ' → ' + round.letter;
    slots.setAttribute('aria-label',border ? 'Land neighbours' : 'Used countries, latest first');
    const ids = [...round.used];
    if (chain) {
      ids.reverse();
      visual.replaceChildren(node('strong',round.letter,'atlas-letter'));
      clues.textContent = 'Name an unused country starting with ' + round.letter + '.';
      input.placeholder = 'Starts with ' + round.letter;
    } else if (!visual.childElementCount) {
      const shape = window.CountryOutlineComponent?.create(window.GameMap.feature(fixed),{ariaLabel:country + ' outline'});
      if (shape) visual.replaceChildren(shape);
      clues.textContent = count + (count === 1 ? ' neighbour' : ' neighbours') + ' · One point each';
    }
    const items = Array.from({length:count}, (_,i) => {
      const el = node('span', ids[i] ? name(ids[i]) : String(i+1),ids[i] ? 'filled' : '');
      if (!ids[i]) el.setAttribute('aria-label','Empty slot ' + (i+1));
      el.setAttribute('role','listitem');
      return el;
    });
    slots.replaceChildren(...items);
    if (border) slots.scrollTop = slots.scrollHeight > slots.clientHeight && ids.length ? items[ids.length-1].offsetTop - items[0].offsetTop : 0;
    else slots.scrollTop = 0;
    if (slots.scrollWidth > slots.clientWidth) slots.scrollLeft = border && ids.length ? items[ids.length-1].offsetLeft : 0;
  }

  function showClues() {
    const {clue,value,question} = round;
    topic.textContent = 'Clue ' + (clue+1) + ' of 5 · ' + value.toLocaleString() + ' points';
    prompt.textContent = question.clues[clue];
    const list = node('ol',null,'case-notes');
    list.setAttribute('aria-label','Clues');
    for (const [i,category] of ['Continent','Flag','Geography','Landmark','Capital'].entries()) {
      if (i === clue) continue;
      const line = node('li',null,i < clue ? 'known' : 'locked');
      line.append(node('span',i+1),node('b', i < clue ? question.clues[i] : category));
      if (i > clue) line.append(node('small',(1000 - 200 * i) + ' pts'));
      list.append(line);
    }
    clues.replaceChildren(list);
    reveal.textContent = clue < 4 ? 'Next clue  −200' : 'Reveal answer';
    board.scrollTop = 0;
  }

  function renderOptions(question) {
    const token = round.token;
    options.replaceChildren(...question.options.map((id,i)=>{
      const button = node('button');
      button.type = 'button';
      button.setAttribute('aria-keyshortcuts',String(i+1));
      const num = node('span',i+1);
      num.setAttribute('aria-hidden','true');
      button.append(num,node('b',name(id)));
      button.onclick = () => handle(round.submit(token,id,Date.now()));
      return button;
    }));
  }
  function unlock(token) {
    if (disposed || !round?.ready(token,Date.now())) return;
    if (round.phase === 'results') return finish();
    stage.setAttribute('aria-busy','false');
    updateHud();
    shell('playing');
    if (choices) renderOptions(round.question);
    else { input.disabled = false; form.hidden = false; }
    response.scrollTop = 0;
    const focusTarget = choices ? prompt : input;
    focusTarget.focus({preventScroll:true});
    if (round.timed && !clock) {
      const owner = round;
      clock = setInterval(() => { if (round === owner && !document.hidden) tick(); },150);
    }
  }

  async function present(replacement = false) {
    releaseQuestion();
    const token = round.token;
    const question = round.question;
    stage.setAttribute('aria-busy','true');
    board.scrollTop = response.scrollTop = 0;
    input.value = '';
    input.disabled = true;
    form.hidden = choices;
    reveal.hidden = !detective;
    options.hidden = !choices;
    slots.hidden = !!question;
    next.hidden = true;
    for (const el of [options,visual,credit,clues]) el.replaceChildren();
    say('');
    updateHud();
    if (!question) showLinks();
    else if (detective) showClues();
    else {
      topic.textContent = question.heading;
      prompt.textContent = question.prompt;
      if (question.prepare) {
        let usable = false;
        try {
          media = question.prepare({visual,clues,credit});
          usable = await media.ready;
        } catch {
          if (disposed || round?.token !== token) return;
          media?.destroy();
          media = null;
          visual.replaceChildren();
          clues.textContent = 'Visual unavailable. ' + question.clue;
        }
        if (disposed || round?.token !== token || round.phase !== 'preparing') return;
        if (survival && !usable) {
          const change = round.unavailable(token,Date.now());
          if (change?.kind === 'results') return finish();
          if (change) return present(true);
        }
      }
    }
    unlock(token);
    if (replacement) say('Visual unavailable. Question replaced. No life lost.','hint');
  }

  async function start(replay) {
    if (disposed || loading || (round && round.phase !== 'results' && !dialog.open)) return;
    // Replay can await a lazy deck. Retire the old score and controls before
    // closing the results dialog, even if the replacement takes several seconds.
    if (replay) setup();
    else reset();
    settings = replay || config();
    pace.value = settings.timed ? 'timed' : 'practice';
    if (settings.anchor !== 'all') anchor.value = settings.anchor;
    const startId = ++startVersion;
    loading = true;
    if ($('profileChip')) $('profileChip').disabled = true;
    anchor.disabled = pace.disabled = startButton.disabled = $('lastChallenge').disabled = true;
    startButton.firstChild.textContent = 'Preparing round… ';
    startButton.setAttribute('aria-busy','true');
    try {
      const anchorId = byIso.get(settings.anchor)?.country_id;
      let series;
      if (!border && !chain) {
        const { prepareSeries } = await import('./topics.js?v=20261216');
        if (disposed || startVersion !== startId) return;
        series = await prepareSeries(mode,countries,undefined,undefined,settings.count);
        if (disposed || startVersion !== startId) return;
      }
      round = new ChallengeRound({mode,timed:settings.timed,seconds:settings.seconds,count:settings.count,anchor:anchorId,atlas,neighbours:borders?.get(anchorId),...series});
      loading = false;
      if ($('profileChip')) $('profileChip').disabled = false;
      $('gameTitle').textContent = route.label;
      app.classList.remove('choosing','round-ended');
      panel.hidden = scroll.hidden = startRow.hidden = $('freeMap').hidden = true;
      $('endGame').hidden = stage.hidden = false;
      await present();
    } catch (e) {
      if (disposed || startVersion !== startId) return;
      console.warn('Challenge unavailable',e.message);
      setup();
      error.textContent = 'This round couldn’t load. Try again or go back to games. Your scores are unchanged.';
    }
  }


  function handle(event) {
    if (!event || disposed) return;
    if (event.kind === 'results') return finish();
    updateHud();
    const entered = event.id && name(event.id);
    if (round.phase === 'answer') {
      if (event.kind === 'accepted') {
        showLinks();
        say('Correct · ' + entered + ' · +1' + (chain ? ' · Next letter ' + round.letter : ''),'good');
      } else if (event.kind === 'duplicate') {
        say(entered + (chain ? ' was already used.' : ' already found.') + ' Try another country.','duplicate');
      } else if (detective) {
        showClues();
        say((event.kind === 'wrong' ? 'Incorrect. ' : 'Next clue. ') + 'Now worth ' + round.value + ' points.','hint');
      } else {
        say(!entered ? 'Country not recognised. Try again.' : chain ?
          entered + ' starts with ' + atlas.get(event.id).first + '. Try ' + round.letter + '.' :
          entered + ' is not a land neighbour. Try again.','bad');
      }
      input.focus({preventScroll:true});
      return;
    }
    if (round.phase !== 'feedback') return;
    clearClock();
    shell('feedback');
    const q = round.question;
    const success = event.kind === 'correct';
    const prefix = success ? 'Correct · +' + event.credit.toLocaleString() : event.kind === 'timeout' ? 'Time’s up' :
      event.kind === 'skipped' ? 'Answer revealed' : 'Incorrect';
    form.hidden = reveal.hidden = true;
    input.disabled = true;
    for (const [index,button] of [...options.children].entries()) {
      button.disabled = true;
      if (q.options[index] === q.target) button.classList.add('right');
    }
    if (choices) options.hidden = true;
    say(prefix + ' · ' + name(q.target) + (q.fact ? '. ' + q.fact : '') +
        (survival && !success ? ' Lives left ' + round.lives + '.' : ''), success ? 'good' : 'bad');
    media?.reveal?.();
    next.hidden = false;
    next.textContent = round.reason ? 'See results' : 'Next question';
    if (round.reason) save();
    response.scrollTop = 0;
    // A long fact can push this below a short visual viewport.
    next.focus();
  }

  function review() {
    if (border) return round.neighbours.map(id => ({
      title:name(id),detail:round.used.has(id) ? 'Found' : 'Missed neighbour',missed:!round.used.has(id),
    })).sort((a,b)=>Number(b.missed)-Number(a.missed));
    if (chain) return [...round.used].map((id,i) => ({
      title:name(id),detail:(i ? 'Link ' + i : 'First country') + ' · Next letter ' + atlas.get(id).last,missed:false,
    }));
    return round.history.map(item => ({
      title:name(item.target),
      detail:item.topic + ' · ' + (item.kind === 'correct' ? '+' + item.credit : item.kind === 'timeout' ? 'Time’s up' : 'Missed') +
        (item.prompt ? ' · ' + item.prompt : ''),
      missed:!item.credit,
    }));
  }
  function save() {
    if (saved) return saved;
    const data = {
      settings, reason:round.reason, score:round.score, correct:round.correct, attempts:round.attempts,
      total:round.total, skips:round.skips, elapsed:Math.max(0,Math.floor((round.ended - (round.started ?? round.ended)) / 1000)),
      review:review(),
    };
    saved = { data, improved:records.save(round.id,data) };
    return saved;
  }
  function results(data, improved = false) {
    settings = data.settings;
    app.classList.add('round-ended');
    shell('results');
    const best = records.best(settings);
    $('resultsMode').textContent = route.label + ' · ' + label(settings);
    $('resultsTitle').textContent = ({
      complete:border ? 'All neighbours found' : 'Round complete', manual:'Round ended', chain:'Chain complete',
      lives:'Out of lives', timeout:'Time’s up', exhausted:data.total === 30 ? 'You survived!' : 'No more questions',
    })[data.reason];
    $('resultSummary').textContent = (border ? data.correct + ' of ' + data.total + ' neighbours found' :
      chain ? data.correct + (data.correct === 1 ? ' valid link' : ' valid links') :
      data.correct + ' of ' + data.total + ' correct') + ' · ' + time(data.elapsed) + ' played';
    $('personalBest').hidden = !improved;
    $('personalBest').textContent = 'New personal best';
    const values = [['Score',data.score.toLocaleString()],['Correct',data.correct],['Attempts',data.attempts],['Best',best?.toLocaleString() ?? '—']];
    $('resultStats').replaceChildren(...values.map(([label,value]) => {
      const el = node('div');
      el.append(node('strong',value),node('span',label));
      return el;
    }));
    $('resultRegions').hidden = false;
    $('resultRegions').textContent = [data.skips ? 'Clues passed ' + data.skips : '',
      data.reason === 'manual' && !chain ? 'Early finishes do not count toward your best.' : '',
      records.sessionOnly ? localOnly : ''].filter(Boolean).join(' ');
    $('resultDetails').hidden = $('challengeFriends').hidden = $('practiceMissed').hidden = $('moreReview').hidden = true;
    $('finalMistakes').textContent = '';
    const missed = data.review.filter(r => r.missed).length;
    $('missedDetails').hidden = !data.review.length;
    $('missedDetails').open = false;
    $('missedSummary').textContent = chain ? 'Review chain' : 'Review answers · ' + missed + ' missed';
    $('missedList').replaceChildren(...data.review.map(r => {
      const row = node('div',null,'review-row'), col = node('div');
      row.setAttribute('role','listitem');
      col.append(node('strong',r.title),node('span',r.detail));
      row.append(col);
      return row;
    }));
    if (!dialog.open) dialog.showModal();
    dialog.scrollTop = 0;
    $('resultsTitle').focus({preventScroll:true});
  }
  function finish() {
    if (!round || disposed || dialog.open) return;
    if (round.phase !== 'results') round.finish('manual',Date.now());
    releaseQuestion();
    const {data,improved} = save();
    results(data,improved);
  }

  form.onsubmit = event => {
    event.preventDefault();
    const text = input.value.trim();
    if (!text || round?.phase !== 'answer') return;
    input.value = '';
    handle(round.submit(round.token,validator.resolveId(text),Date.now()));
  };
  reveal.onclick = () => {
    if (!round || reveal.hidden) return;
    input.value = '';
    handle(round.submit(round.token,null,Date.now(),{skip:true}));
  };
  next.onclick = () => {
    if (!round || next.hidden || round.phase !== 'feedback') return;
    next.hidden = true;
    const change = round.next(round.token,Date.now());
    if (change?.kind === 'results') finish();
    else if (change) void present();
  };
  startButton.onclick = () => start();
  $('lastChallenge').onclick = () => results(records.last);
  anchor.onchange = pace.onchange = () => { edited = true; updateBest(); };
  document.addEventListener('keydown',event => {
    if (event.isComposing || event.ctrlKey || event.altKey || event.metaKey || dialog.open || !round) return;
    if (event.repeat && ['Enter',' ','1','2','3','4'].includes(event.key) && event.target !== input) {
      event.preventDefault();
      return;
    }
    if (choices && round.phase === 'answer' && /^[1-4]$/.test(event.key)) {
      event.preventDefault();
      options.children[Number(event.key)-1]?.click();
    }
  },{signal:events.signal});
  document.addEventListener('visibilitychange',tick,{signal:events.signal});
  window.addEventListener('pageshow',tick,{signal:events.signal});
  return {
    focus, setup, finish,
    rename(active) { if (!round && !loading) { player = active; updateBest(); } },
    refresh(active,values,remote) {
      if (round || loading || disposed || (remote && edited)) return;
      player = active;
      records = openRecords({storage,playerId:player?.id,mode});
      edited = false;
      apply(values);
      updateBest();
      showLast();
    },
    retry() { if (dialog.open && settings) void start(settings); },
    lifecycle() {
      return {state:dialog.open || round?.reason ? 'results' : round ? 'playing' : 'setup',family:'challenge',variant:mode};
    },
    dispose() {
      disposed = true;
      events.abort();
      reset();
      $('resultDetails').hidden = false;
      delete app.dataset.challenge;
      scroll.remove();
      startRow.remove();
      stage.remove();
    },
  };
}
