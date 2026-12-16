/* Shared setup, HUD, feedback and results for every game configuration. */
(function () {
  'use strict';
  function boot() {
    if (!window.GameMap?.countries.length || window.gameController) return;
    const { Engine, LocalProfile, TYPES, MODES } = GeographyGame;
    const { ProfileService, ProfileManager, StatsSyncQueue, GameTracker, MapFeedbackAdapter, GameplayFeedbackController, ProfileUI } = window.CountryMemoryPlayers || {};
    const flags = window.COUNTRY_MEMORY_FLAGS || {}, profilesEnabled = flags.PLAYER_PROFILES_ENABLED !== false, statsEnabled = flags.PLAYER_STATS_ENABLED !== false, remoteProfileSyncEnabled = flags.REMOTE_PROFILE_SYNC_ENABLED === true, feedbackEnabled = flags.ANSWER_FEEDBACK_ENABLED !== false;
    const countries = buildGameCountries(GameMap), byId = new Map(countries.map(c => [c.country_id, c]));
    GeographyGame.countries = countries;
    window.CountryMemoryCountries = countries;
    let storage; try { storage = window.localStorage; } catch { storage = null; }
    const profile = new LocalProfile(storage);
    const playerService = profilesEnabled && remoteProfileSyncEnabled && ProfileService ? new ProfileService({ baseUrl: window.FRIENDS_API }) : null;
    const players = profilesEnabled && ProfileManager ? new ProfileManager(storage, playerService, { remoteSyncEnabled: remoteProfileSyncEnabled }) : null;
    const syncQueue = profilesEnabled && statsEnabled && remoteProfileSyncEnabled && players && playerService && StatsSyncQueue ? new StatsSyncQueue(storage, playerService, players) : null;
    const tracker = profilesEnabled && statsEnabled && players && GameTracker ? new GameTracker(players, syncQueue) : null;
    const app = document.querySelector('.app'), input = document.querySelector('#guessInput'), form = document.querySelector('#guessForm');
    const control = form.closest('.control');
    const voice = document.querySelector('#voiceButton'), message = document.querySelector('#message');
    const families = { conquest: 'World Conquest', find: 'Find the Country', capital: 'Capital Clash', flag: 'Flag Games', quiz: 'Geo Quiz' };
    const variants = { relaxed:'Relaxed', sprint:'Sprint', blitz:'Blitz', sudden:'Sudden Death', continent:'Continent', standard:'Standard', classic:'Classic', recall:'Flag Recall', match:'Flag Match', trivia:'Trivia Challenge' };
    let remote = null, remoteKey = null, lastRemoteEvent = null, remoteSubmission = null, soloReplay = null, queuedText = null, queuedCountry = null, hostNavigationHandler = null;
    let family = profile.data.lastMode.family, lastConfig = null, result = null, platform = true, feedbackTimer, startToken = 0, suppressResults = false;
    let hostedGame = false;
    // Only the routed solo session owns input, the deadline and results while mounted.
    let challenge = null, soloRoute, setupEdited = false;
    let defaultsFor = () => ({});
    function applyDefaults() {
      const {slug,variant,family:next} = soloRoute;
      const values = defaultsFor(slug);
      $('gameDifficulty').value = values.difficulty || (players?.active ? 'medium' : profile.data.difficulty);
      $('gameRegion').value = values.region || 'Africa';
      $('gameQuestionCount').value = values.questionCount || 20;
      const time = $('gameQuestionTime');
      time.querySelector('[data-custom]')?.remove();
      const seconds = values.questionTime || 20;
      if (![10,15,20,30].includes(seconds)) {
        const custom = new Option(seconds+' seconds · solo',seconds);
        custom.dataset.custom = '';
        time.add(custom);
      }
      time.value = seconds;
      chooseFamily(next,values.variant || variant);
      if (hostedGame) renderShell('setup');
    }
    function refreshDefaults(slug,remoteUpdate=false) {
      if (!soloRoute || (slug && slug !== soloRoute.slug) || !app.classList.contains('choosing') ||
          (remoteUpdate && setupEdited) || !$('soloCountdown').hidden || $('startGame').hasAttribute('aria-busy')) return;
      if (challenge) challenge.refresh(players?.active,defaultsFor(soloRoute.slug),remoteUpdate);
      else applyDefaults();
    }
    app.insertAdjacentHTML('afterbegin', `
      <header class="platform-header"><div><span class="brand-kicker">COUNTRY MEMORY MAP</span><h1 id="gameTitle">Choose your game</h1></div><button id="endGame" type="button" hidden>End round</button><button id="freeMap" type="button">Free map</button></header>
      <section class="game-hud" aria-label="Game statistics" hidden>
        <div class="hud-stat"><span id="progressLabel">Found</span><strong id="gameProgress">0 / 195</strong></div>
        <div class="hud-stat"><span>Score</span><strong id="gameScore">0</strong></div>
        <div class="hud-stat"><span>Streak</span><strong id="gameStreak">0</strong></div>
        <div class="hud-stat timer-stat"><span id="timerLabel">Elapsed</span><strong id="gameTime">0:00</strong></div>
        <div id="gameLives" aria-label="Lives remaining" hidden></div>
      </section>
      <section id="flagGameView" class="flag-game-view" aria-label="Flag quiz" hidden>
        <div class="flag-round-heading"><span id="flagQuestionLabel">FLAG RECALL</span><span id="flagQuestionNumber"></span><span id="flagQuestionTime" aria-label="Time remaining"></span></div>
        <div id="flagStage" class="flag-stage"></div>
        <h2 id="flagPrompt" class="flag-prompt" aria-live="polite"></h2>
        <div id="flagOutlineStage" class="flag-outline-stage" role="img" aria-label="Country outline" hidden></div>
        <div id="flagChoices" class="flag-choices" role="group" aria-label="Flag choices" hidden></div>
        <div class="flag-tools"><button id="flagHintButton" type="button">Use a hint <span aria-hidden="true">−25</span></button><p id="flagHintText" class="flag-hint"></p></div>
      </section>
      <section class="setup-panel" aria-label="Choose a game">
        <div class="setup-scroll"><p class="eyebrow" id="setupKicker">SOLO GAMES</p><h2 id="setupTitle" tabindex="-1">Choose a game</h2>
        <div class="game-choices" role="group" aria-label="Game">
          <button type="button" data-family="conquest"><i class="choice-icon" aria-hidden="true"><svg viewBox="0 0 80 80" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><circle cx="40" cy="40" r="27"/><ellipse cx="40" cy="40" rx="12" ry="27"/><path d="M14 32h52M14 48h52M40 13v54"/></svg></i><b>World Conquest</b><span>Name countries. Build your streak.</span></button>
          <button type="button" data-family="find"><i class="choice-icon" aria-hidden="true"><svg viewBox="0 0 80 80" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><circle cx="40" cy="40" r="22"/><circle cx="40" cy="40" r="8"/><path d="M40 5v17m0 36v17M5 40h17m36 0h17"/></svg></i><b>Find the Country</b><span>See the name. Find it on the map.</span></button>
          <button type="button" data-family="capital"><i class="choice-icon" aria-hidden="true"><svg viewBox="0 0 80 80" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M12 65h56M18 65V37h15v28m14 0V25h15v40M33 65V14h14v51M36 14l4-8 4 8M22 44h7m-7 8h7m22-18h7m-7 9h7M38 25h4m-4 10h4m-4 10h4"/></svg></i><b>Capital Clash</b><span>Connect countries and their capitals.</span></button>
          <button type="button" data-family="flag" data-flag-variant="recall"><i class="choice-icon" aria-hidden="true"><svg viewBox="0 0 80 80" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M20 70V12m1 3c14-12 25 12 42 0v31c-17 12-28-12-42 0"/></svg></i><b>Flag Recall</b><span>See a flag. Type the country.</span></button>
          <button type="button" data-family="flag" data-flag-variant="match"><i class="choice-icon" aria-hidden="true"><svg viewBox="0 0 80 80" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><rect x="9" y="10" width="27" height="27" rx="5"/><rect x="44" y="10" width="27" height="27" rx="5"/><rect x="9" y="45" width="27" height="27" rx="5"/><path d="m47 57 9 9 17-20M15 23h15M22 16v14"/></svg></i><b>Flag Match</b><span>See a name. Pick the flag.</span></button>
          <button type="button" data-family="quiz"><i class="choice-icon" aria-hidden="true"><svg viewBox="0 0 80 80" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="m40 6 9 23 25 11-25 10-9 24-10-24L6 40l24-11Z"/><circle cx="40" cy="40" r="8"/></svg></i><b>Geo Quiz</b><span>Trivia & fascinating categories.</span></button>
        </div>
        <div class="setup-fields"><label>Format<select id="gameVariant"></select></label><label id="difficultyField">Difficulty<select id="gameDifficulty"><option value="easy">Easy</option><option value="medium">Medium</option><option value="hard">Hard</option><option value="expert">Expert</option></select></label><label id="questionCountField">Round length<select id="gameQuestionCount"><option value="10">10 questions</option><option value="20" selected>20 questions</option><option value="30">30 questions</option></select></label><label id="questionTimeField">Time per question<select id="gameQuestionTime"><option value="30">30 seconds</option><option value="20" selected>20 seconds</option><option value="15">15 seconds</option><option value="10">10 seconds</option></select></label><label id="regionField" hidden>Continent<select id="gameRegion"></select></label></div>
        <p id="gameRules" class="game-rules"></p><p id="setupError" role="status" tabindex="-1"></p>
        <details id="scoringRules" class="rules-details"><summary>Scoring & rules</summary><div id="scoringRuleText"><p>New answer: 100 points × speed bonus × streak bonus, rounded. Under 2s: ×1.30; under 4s: ×1.20; up to 7s: ×1.10. Streaks of 5 / 10 / 20 / 40 earn ×1.05 / ×1.10 / ×1.20 / ×1.30.</p><p>World Conquest: duplicates change nothing. Invalid submissions reset your streak, and accuracy measures accepted entries. Other games: choose 10, 15, 20, or 30 seconds per question; wrong attempts cost 25 then 50 points. A third mistake or timeout reveals the answer, and accuracy measures questions answered correctly.</p><p>Flag games use the same transparent scoring. Each hint removes 25 points; wrong attempts cost 25, then 50. Flag Match options are unique, with Easy using contrasting choices, Medium favouring the same region, and Hard favouring visually confusable flags.</p></div></details>
        <details id="recentPanel" class="rules-details"><summary>Recent rounds on this device</summary><div id="recentResults"></div></details>
        <p class="storage-note" id="storageNote"></p></div><div class="setup-start"><button type="button" id="startGame" class="primary-button" aria-describedby="gameRules setupError">Start playing <span aria-hidden="true">↗</span></button></div>
      </section>
      <dialog id="resultsDialog" aria-labelledby="resultsTitle"><div class="results-content"><p class="eyebrow" id="resultsMode"></p><h2 id="resultsTitle" tabindex="-1" autofocus>Round complete</h2><p id="resultSummary" class="result-summary"></p><p id="personalBest" class="personal-best" hidden>NEW DEVICE BEST</p><div id="resultStats" class="result-stats"></div><p id="resultRegions"></p><details id="resultDetails" class="rules-details"><summary>Timing and scoring</summary><div id="detailStats" class="result-stats"></div><p id="resultNote" class="result-note"></p></details><details id="missedDetails"><summary id="missedSummary">Countries to practise</summary><div id="missedList" role="list"></div><button type="button" id="moreReview" hidden>Show more</button></details><div id="finalMistakes"></div><div class="result-actions"><button type="button" id="playAgain" class="primary-button">Play Again</button><button type="button" id="practiceMissed">Practice Missed</button><button type="button" id="resultHome">Home</button><button type="button" id="chooseGame">Choose game</button><button type="button" id="challengeFriends">Challenge Friends</button></div></div></dialog>
    `);
    const shell = document.querySelector('.map-shell');
    shell.insertAdjacentHTML('beforeend','<div id="milestone" class="milestone" role="status" hidden></div>');
    // The map is hidden in flag modes. Keep the countdown in the common shell.
    app.insertAdjacentHTML('beforeend','<div id="soloCountdown" class="solo-countdown" role="status" hidden></div>');
    form.insertAdjacentHTML('beforebegin','<div id="questionPanel" class="question-panel" hidden><div class="question-heading"><span id="questionLabel"></span><span id="questionTime"></span></div><h2 id="questionPrompt" aria-live="polite"></h2><p id="questionHint"></p><div class="question-track"><div id="questionBar"></div></div></div>');
    const $ = id => document.getElementById(id);
    // The Engine remains authoritative. This maps its already-rendered state to
    // a shallow, serializable presentation snapshot for the shared shell.
    function renderShell(phase = 'setup', question = engine?.state?.currentQuestion) {
      if (!window.GameShell) return;
      const config = phase === 'setup' ? activeConfig() : phase === 'countdown' ? lastConfig :
        family === 'quiz' && !remote ? { family, variant: 'trivia' } : engine.config || {};
      const type = config.family === 'quiz' || ['setup', 'countdown', 'free-map'].includes(phase) ? '' : question?.type || '';
      const stage = config.family === 'flag' ? 'flag' : config.family === 'quiz' ? 'quiz' : type.endsWith?.('_CLICK') ? 'map-answer' : 'map';
      window.GameShell.render({ root: app, display: {
        phase, family: config.family || family, variant: config.variant || $('gameVariant').value,
        stage, timed: phase !== 'free-map' && config.family !== 'quiz' && (remote ? typeof engine.state?.remainingTime === 'number' : !!MODES[config.family]?.[config.variant]?.duration),
        lives: phase !== 'free-map' && !!MODES[config.family]?.[config.variant]?.lives,
        answerDescription: type === TYPES.CAPITAL_TYPING ? 'Enter a capital and submit.' :
          type === TYPES.FLAG_RECALL ? 'Enter the country that flies this flag.' :
          type.endsWith?.('_CLICK') ? 'Use the interactive map to choose a country.' :
          config.family === 'conquest' || config.family === 'quiz' ? 'Enter a country name and submit.' : 'Choose a game format and start.'
      }, callbacks: {
        home: () => window.CountryMemoryApp?.requestHostNavigation?.({ type: 'home' }),
        endRound: () => { if (window.QuizGame?.isActive()) { window.QuizGame.finish('manual'); return; } remote ? remote.finish() : engine.finish('manual'); },
        submitAnswer: raw => window.gameController?.handleText(raw)
      } });
    }
    window.GameShell?.mount(app);
    const flagView = $('flagGameView'), flagStage = $('flagStage'), flagPrompt = $('flagPrompt'), flagOutlineStage = $('flagOutlineStage'), flagChoices = $('flagChoices');
    const engine = new Engine(countries, { onEvent });
    const map = createGameMap(GameMap, (id, regionName) => {
      if (!platform || engine.state.gameStatus !== 'playing') return;
      if (!id && regionName) { if(remote)remote.submit('country','');else {soloReplay?.actions.push({kind:'country',value:'',at:Date.now()-engine.state.startedAt});engine.submitCountry(null, regionName);} return; }
      if (remote) {
        if (remoteSubmission) return;
        const name=byId.get(id)?.canonical_name||'selection';
        map.pending(id);map.enableClick(false);textFeedback(`Checking ${name}…`,'pending');
        const attempt={kind:'country',value:id,label:name};remoteSubmission=attempt;
        Promise.resolve().then(()=>remote.submit('country', id)).then(ok=>{
          if(remoteSubmission!==attempt)return;
          map.clearPending();
          if(!ok){textFeedback('Could not submit. Tap the country again.','bad');if(engine.state.feedbackUntil===null)map.enableClick(true);}
        }).catch(()=>{
          if(remoteSubmission!==attempt)return;
          map.clearPending();textFeedback('Could not submit. Tap the country again.','bad');if(engine.state.feedbackUntil===null)map.enableClick(true);
        }).finally(()=>{if(remoteSubmission===attempt)remoteSubmission=null;});
        return;
      }
      tickSolo();
      if (engine.state.feedbackUntil !== null) { queuedCountry = id; textFeedback('Next location queued…','pending'); return; }
      if (engine.state.gameStatus === 'playing') soloReplay?.actions.push({ kind:'country',value:id,at:Date.now()-engine.state.startedAt });
      engine.submitCountry(id);
    });
    const feedbackController = feedbackEnabled && GameplayFeedbackController && MapFeedbackAdapter ? new GameplayFeedbackController({
      adapter: new MapFeedbackAdapter(map),
      manager: players,
      reducedMotion: () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || false,
      animateHud(target) { const element = target === 'streak' ? $('gameStreak') : $('gameProgress'); animate(element, target === 'streak' ? 'streak-pulse' : 'counter-pulse'); }
    }) : null;
    const profileUI = profilesEnabled && ProfileUI && players ? new ProfileUI(app, players, {
      remoteProfileSyncEnabled,
      async beforeSwitch() {
        if (!tracker?.hasActiveSession()) return;
        suppressResults = true;
        if (window.QuizGame?.isActive()) window.QuizGame.finish('player_switch');
        else tracker.finish('player_switch', engine.state);
        if (engine.state.gameStatus === 'playing') engine.finish('player_switch');
        menu();
        suppressResults = false;
      }
    }) : null;
    function friendsRouteRequested() {
      if (window.CountryMemoryFriendsActive) return true;
      try {
        const route = new URL(window.top.location.href);
        return route.searchParams.get('game') === 'multiplayer' || route.searchParams.has('room');
      } catch { return false; }
    }
    profileUI?.mount();
    let activeId = players?.active?.id;
    players?.onChange(active=>{
      if (activeId !== active?.id) {
        activeId = active?.id;
        setupEdited = false;
        refreshDefaults();
      } else if (challenge) challenge.rename(active);
    });
    players?.initialize().then(() => { /* Profiles are optional; never block entry to a game. */ });
    function tickSolo() {
      const at=Date.now(),s=engine.state;
      if(s.gameStatus==='playing'&&((s.deadline!==null&&at>=s.deadline)||(s.feedbackUntil!==null&&at>=s.feedbackUntil)||(s.currentQuestion&&!s.currentQuestion.resolved&&at>=s.currentQuestion.deadline)))soloReplay?.actions.push({kind:'tick',at:at-s.startedAt});
      engine.tick(at);
    }
    const formatTime = seconds => { const value = Math.max(0, Math.floor(seconds || 0)); return `${Math.floor(value/60)}:${String(value%60).padStart(2,'0')}`; };
    function textFeedback(text, type = '') { control.classList.remove('wrong-answer'); message.textContent = text; message.className = `message ${type}`; }
    function animate(element, className) { element.classList.remove(className); if (matchMedia('(prefers-reduced-motion: reduce)').matches) return; void element.offsetWidth; element.classList.add(className); element.addEventListener('animationend',()=>element.classList.remove(className),{once:true}); }
    function focusTyping({ allowDesktopAutofocus = true } = {}) {
      if (engine.config?.family === 'flag' && (window.innerWidth < 600 || !matchMedia('(hover: hover) and (pointer: fine)').matches)) return;
      const keepMobileKeyboard = document.activeElement === input;
      if (!input.disabled && !form.hidden && (keepMobileKeyboard || (allowDesktopAutofocus && matchMedia('(hover: hover) and (pointer: fine)').matches))) input.focus({preventScroll:true});
    }
    function editDistance(a,b) {
      const row=Array.from({length:b.length+1},(_,i)=>i);
      for(let i=1;i<=a.length;i++){
        let previous=row[0];row[0]=i;
        for(let j=1;j<=b.length;j++){const saved=row[j];row[j]=Math.min(row[j]+1,row[j-1]+1,previous+(a[i-1]===b[j-1]?0:1));previous=saved;}
      }
      return row[b.length];
    }
    function voiceAnswer(alternatives) {
      const q=engine.state.currentQuestion;
      let candidates=[];
      if(engine.config?.family==='conquest'){
        // Keep completed countries in the matcher. The engine owns duplicate
        // semantics; filtering here mislabeled repeated final speech results as
        // “no confident match” even when the country had just been accepted.
        candidates=engine.pool.flatMap(c=>c.accepted_names.map(name=>({key:GeographyGame.normalize(name),answer:c.canonical_name,label:c.canonical_name})));
      }else if(q?.type===TYPES.CAPITAL_TYPING){
        const c=byId.get(q.countryId);
        candidates=c.capital.flatMap(capital=>[capital.name,...capital.aliases].map(name=>({key:GeographyGame.normalize(name),answer:capital.name,label:capital.name})));
      }else if(q?.type===TYPES.FLAG_RECALL){
        candidates=engine.pool.flatMap(c=>engine.validator.namesFor(c.country_id).map(name=>({key:GeographyGame.normalize(name),answer:c.canonical_name,label:c.canonical_name})));
      }
      const heard=alternatives.map(value=>({raw:value,key:GeographyGame.normalize(value)})).filter(x=>x.key);
      for(const item of heard){const exact=candidates.find(c=>c.key===item.key);if(exact)return {...exact,heard:item.raw,exact:true};}
      const ranked=[];
      for(const item of heard)for(const candidate of candidates){const distance=editDistance(item.key,candidate.key),longest=Math.max(item.key.length,candidate.key.length),allowed=longest>=9?2:longest>=4?1:0;if(distance<=allowed)ranked.push({...candidate,heard:item.raw,distance,ratio:distance/longest});}
      ranked.sort((a,b)=>a.ratio-b.ratio||a.distance-b.distance||a.label.localeCompare(b.label));
      if(!ranked.length)return null;
      const best=ranked[0],runner=ranked.find(x=>x.answer!==best.answer);
      return runner&&runner.ratio<=best.ratio+0.04?null:best;
    }
    function showMilestone(text) { clearTimeout(feedbackTimer); $('milestone').textContent = text; $('milestone').hidden = false; animate($('milestone'),'milestone-pop'); feedbackTimer = setTimeout(()=>$('milestone').hidden=true,900); }
    function syncChoiceSelection() {
      const selectedVariant = $('gameVariant').value;
      document.querySelectorAll('[data-family]').forEach(button => {
        const selected = button.dataset.family === family && (!button.dataset.flagVariant || button.dataset.flagVariant === selectedVariant);
        button.classList.toggle('selected', selected);
        button.setAttribute('aria-pressed', String(selected));
      });
    }
    function activeConfig() {
      const variant = $('gameVariant').value;
      const config = { family, variant, difficulty: $('gameDifficulty').value, region: $('gameRegion').value, questionTime: Number($('gameQuestionTime').value) };
      // Both solo play and replay challenges already support 10, 20 and 30 questions.
      if (family !== 'quiz' && MODES[family][variant].questions) config.questionCount = Number($('gameQuestionCount').value);
      return config;
    }
    function eligibleCount(config) {
      if (config.family !== 'find' && config.family !== 'capital') return null;
      const capital = config.family === 'capital';
      return countries.filter(c => (config.variant !== 'continent' || c.continent === config.region)
        && (!capital || c.capital.length)
        && GeographyGame.matchesDifficulty(capital ? c.capitalDifficulty : c.countryLocationDifficulty, config.difficulty)).length;
    }
    function chooseFamily(next, variant) {
      family = next;
      $('gameVariant').replaceChildren(...Object.keys(MODES[family]).map(value=>new Option(variants[value],value)));
      if (variant && MODES[family][variant]) $('gameVariant').value = variant;
      syncChoiceSelection();
      updateSetup();
    }
    function updateSetup() {
      const c = activeConfig(); $('difficultyField').hidden = family === 'conquest'; $('questionTimeField').hidden = family === 'conquest' || family === 'quiz'; $('regionField').hidden = c.variant !== 'continent';
      $('questionCountField').hidden = !c.questionCount;
      const region = c.variant === 'continent' ? c.region : 'World';
      const poolSize = eligibleCount(c);
      const scope = c.variant === 'continent' ? ` in ${region}` : '';
      const rules = family === 'conquest' ? {
        relaxed: 'No time limit. Name all 195 countries, or end whenever you like. Your completion time is the challenge.',
        sprint: 'Three minutes. Name as many countries as you can before the clock runs out.',
        blitz: 'Sixty seconds. Keep typing, keep your streak alive.',
        sudden: 'Three lives. A wrong submission costs a life; duplicates are safe. No round timer.',
        continent: `Conquer ${region}. Only countries in this continent count; the rest of the world stays dimmed.`
      }[c.variant] : family === 'find' ? (c.variant==='blitz'?'Sixty seconds. Find as many countries as possible.':`Find ${c.questionCount} countries${scope}. Tap each one on the map.`) : family === 'capital' ?
        (c.variant==='blitz'?'Sixty seconds. Alternate naming capitals and finding their countries.':`Alternate between naming ${c.questionCount / 2} capitals and locating ${c.questionCount / 2} countries${scope} on the map.`) : family === 'quiz' ?
        `${['hard', 'expert'].includes(c.difficulty) ? 8 : 10} questions. Identify countries matching geographical categories, directions, flag symbols, and trivia. Use hints if stuck!` :
        (c.variant === 'match' ? 'Choose the flag that belongs to each country. Look closely at colours, symbols and stripes.' : 'Type or say the country that flies each flag. Use a hint to reveal the first letter.');
      const repeat = poolSize && poolSize < c.questionCount ? ` This pool has ${poolSize} ${poolSize === 1 ? 'country' : 'countries'}, so some questions repeat.` : '';
      $('gameRules').textContent = rules + repeat;
      const paragraphs = family === 'quiz' ? [
        'Each accepted country earns 100 points. From the start of the category: under 3 seconds ×1.30; under 7 seconds ×1.15; otherwise ×1.00. Streaks of 5 / 10 earn ×1.10 / ×1.25, rounded.',
        'A recognized country outside the category resets the streak without deducting points. Unrecognized text and duplicates do not change score or streak. A hint costs 25 points, with the score stopping at zero. Revealing resets the streak.',
        'Accuracy counts fully completed categories, not individual countries. There is no question deadline. Review facts before choosing Next Question. Practice Missed and friend challenges are available in the other scored games.'
      ] : [
        'New answer: 100 points × speed bonus × streak bonus, rounded. Under 2s: ×1.30; under 4s: ×1.20; up to 7s: ×1.10. Streaks of 5 / 10 / 20 / 40 earn ×1.05 / ×1.10 / ×1.20 / ×1.30.',
        family === 'conquest' ? 'Duplicates change nothing. Invalid submissions reset your streak. Sudden Death also costs one life per invalid submission. Accuracy measures accepted entries.' : 'Wrong attempts cost 25 then 50 points. A third mistake or timeout reveals the answer. Accuracy measures questions answered correctly; answer time includes retries.',
        ...(family === 'flag' ? ['Each hint removes 25 points. Flag Match uses four unique options: Easy contrasts choices, Medium favours the same region, and Hard favours confusable flags.'] : [])
      ];
      $('scoringRuleText').replaceChildren(...paragraphs.map(text => { const p = document.createElement('p'); p.textContent = text; return p; }));
      $('startGame').disabled = poolSize === 0;
      $('setupError').textContent = poolSize !== 0 ? '' :
        family === 'capital' && !countries.some(c => c.capital.length)
          ? 'Capitals are unavailable. Choose another game or reload to retry.'
          : 'No countries match. Choose Medium to include all difficulty levels, or change the continent.';
      syncChoiceSelection();
      if (hostedGame) {
        const label = family === 'flag' ? variants[c.variant] : families[family];
        $('gameTitle').textContent = label;
        $('setupTitle').textContent = label;
        document.title = `${label} · Country Memory Map`;
      }

    }
    function updateRecent() {
      const recent = profile.data.recent.filter(r => r?.config && Number.isFinite(r.correct) && Number.isFinite(r.score)).slice(0, 5);
      $('recentResults').replaceChildren(...recent.map(r => {
        const row = document.createElement('p');
        const label = r.config.family === 'flag' ? variants[r.config.variant] : families[r.config.family];
        const variant = r.config.family === 'flag' || r.config.family === 'quiz' ? '' : ` · ${variants[r.config.variant] || ''}`;
        const progress = Number.isFinite(r.total) ? `${r.correct}/${r.total}` : `${r.correct} correct`;
        row.textContent = `${label || 'Round'}${variant}${r.config.practiceIds ? ' · Practice' : ''} — ${progress} · ${r.score.toLocaleString()} pts`;
        return row;
      }));
      $('recentPanel').hidden = !recent.length;
      $('storageNote').textContent = profile.available ? 'Bests are shared on this device and compared for matching settings and hint use.' : 'Device storage is unavailable. You can still play. Results last for this visit.';
    }
    function disableFlagAnswers(keepRecallInput = false) {
      input.disabled = !keepRecallInput; voice.disabled = !keepRecallInput;
      flagChoices.querySelectorAll('button').forEach(button => { button.disabled = true; });
      $('flagHintButton').disabled = true;
    }
    function renderFlagQuestion(q, s) {
      const country = byId.get(q.countryId);
      if (!country || !window.FlagComponent) return;
      flagView.hidden = false;
      if (!remote) flagView.scrollTop = 0;
      flagView.classList.remove('flag-answer-good','flag-answer-bad');
      $('flagQuestionLabel').textContent = q.type === TYPES.FLAG_MATCH ? 'FLAG MATCH' : 'FLAG RECALL';
      $('flagQuestionNumber').textContent = `${s.questionNumber}${s.questionLimit ? ` / ${s.questionLimit}` : ''}`;
      $('flagHintButton').disabled = false;
      $('flagHintText').textContent = q.type === TYPES.FLAG_MATCH ? 'Remove one wrong option.' : 'Reveal the first letter.';
      flagStage.replaceChildren();
      flagOutlineStage.replaceChildren();
      flagOutlineStage.hidden = true;
      flagChoices.replaceChildren();
      if (q.type === TYPES.FLAG_RECALL) {
        flagStage.hidden = false;
        flagStage.appendChild(FlagComponent.create(country, { size:'hero', alt:'Flag to identify', fetchPriority:'high' }));
        flagPrompt.textContent = 'Which country flies this flag?';
        flagChoices.hidden = true;
        form.hidden = false; input.disabled = false; voice.disabled = false;
        markButton.textContent = 'Check answer';
        input.placeholder = 'Type a country name'; input.setAttribute('aria-label','Type a country name');
        voice.setAttribute('aria-label','Say country name'); voice.title = 'Say country name';
        textFeedback('Type or say the country name.');
        focusRoundControl(input);
        return;
      }
      flagStage.hidden = true;
      flagPrompt.textContent = q.prompt;
      const feature = country.map_geometry_id ? GameMap.feature(country.map_geometry_id) : null;
      if (feature && window.CountryOutlineComponent) {
        flagOutlineStage.appendChild(CountryOutlineComponent.create(feature, { ariaLabel:`Outline map of ${country.canonical_name}` }));
        flagOutlineStage.hidden = false;
      }
      flagChoices.hidden = false;
      flagChoices.setAttribute('aria-label',`Four flag options for ${q.prompt}`);
      q.options.forEach((id, index) => {
        const optionCountry = byId.get(id);
        const optionLabel = `Flag option ${index + 1}`;
        const button = document.createElement('button');
        button.type = 'button'; button.className = 'flag-option'; button.dataset.flagId = id;
        button.setAttribute('aria-label', optionLabel);
        button.appendChild(FlagComponent.create(optionCountry, { size:'card', alt:optionLabel }));
        button.setAttribute('aria-keyshortcuts', String(index + 1));
        const label = document.createElement('span'); label.className = 'flag-option-label'; label.textContent = `Option ${index + 1}`;
        button.appendChild(label);
        button.addEventListener('click', () => {
          if (button.disabled || engine.state.gameStatus !== 'playing') return;
          if(remote){remote.submit('flag',id);return;}
          tickSolo();
          soloReplay?.actions.push({ kind:'flag', value:id, at:Date.now()-engine.state.startedAt });
          engine.submitFlag(id);
        });
        flagChoices.appendChild(button);
      });
      form.hidden = true; input.disabled = true; voice.disabled = true; markButton.textContent = 'Mark';
      textFeedback(matchMedia('(pointer: fine)').matches ? 'Choose a flag or press 1–4 while a card is focused.' : 'Choose the flag that belongs to this country.');
      focusRoundControl(flagChoices.querySelector('button'));
    }
    function focusRoundControl(target) {
      // Preserve deliberate focus on navigation, an open profile or a hint.
      const current = document.activeElement;
      if (remote || (current !== document.body && current !== input && current !== GameMap.svg && !flagChoices.contains(current))) return;
      if (target === input) focusTyping();
      else if (matchMedia('(hover: hover) and (pointer: fine)').matches) target?.focus({ preventScroll: true });
    }
    // Scope shortcuts to the choice group. Use the same click handler for every
    // input method, including the multiplayer submission and deadline guards.
    flagChoices.addEventListener('keydown', event => {
      if (event.repeat || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || !/^[1-4]$/.test(event.key)) return;
      const target = flagChoices.children[Number(event.key) - 1];
      if (!target || target.disabled || target.hidden) return;
      event.preventDefault();
      target.click();
    });
    function flagButtonFor(id) {
      return [...flagChoices.querySelectorAll('button')].find(button => button.dataset.flagId === id) || null;
    }
    function onQuizEvent(event, state, config) {
      tracker?.onEvent(event, state, config);
      if (event.type === 'start') {
        $('questionPanel').hidden = true;
        $('gameLives').hidden = true;
        $('gameTitle').textContent = families.quiz;
        $('timerLabel').textContent = 'Elapsed';
        $('gameTime').classList.remove('urgent');
        renderShell('playing');
      } else if (event.type === 'end') {
        input.disabled = true; voice.disabled = true; $('endGame').hidden = true;
        // The expanded answer key is for this review only.
        const {review, ...summary} = event.result;
        result = { ...profile.record(summary), review };
        if (['complete', 'manual'].includes(event.result.reason)) showResults(result);
      }
    }
    async function start(config = activeConfig()) {
      if (!$('soloCountdown').hidden || $('startGame').getAttribute('aria-busy') === 'true') return;
      window.QuizGame?.deactivate();
      if (tracker?.hasActiveSession()) {
        suppressResults = true;
        tracker.finish('mode_change', engine.state);
        if (engine.state.gameStatus === 'playing') engine.finish('mode_change');
        suppressResults = false;
      }
      const token=++startToken;
      remote = null; remoteKey = null; lastConfig = {...config}; result = null;
      platform = true; app.classList.add('platform'); app.classList.remove('choosing','round-ended');
      app.removeAttribute('data-free-map-active');
      renderShell('countdown');
      const flagGame = config.family === 'flag';
      const quizGame = config.family === 'quiz';
      if (quizGame && !window.QuizGame) {
        $('startGame').disabled = true;
        $('startGame').setAttribute('aria-busy','true');
        $('setupError').textContent = 'Loading Geo Quiz…';
        try {
          await import('./quiz-data.js?v=20260923-source1');
          await import('./quiz-game.js?v=20261215');
        } catch {
          if (token === startToken) { menu(); $('setupError').textContent = 'Geo Quiz could not load. Check your connection, reload and try again.'; $('setupError').focus(); }
          return;
        } finally {
          if (token === startToken) {
            $('startGame').disabled = false;
            $('startGame').removeAttribute('aria-busy');
          }
        }
        if (token !== startToken) return;
      }
      app.classList.toggle('flag-platform', flagGame);
      app.classList.toggle('quiz-platform', quizGame);
      $('resultsDialog').close(); $('setupError').textContent='';
      document.querySelector('.setup-panel').hidden=true;document.querySelector('.game-hud').hidden=true;
      $('endGame').hidden=true;$('freeMap').hidden=true;input.disabled=true;voice.disabled=true;
      flagView.hidden = true; control.hidden = flagGame; form.hidden = flagGame; flagChoices.hidden = true;
      if (flagGame || quizGame) map.restore(); else map.start(config.variant==='continent'?config.region:'World',countries);
      const countdown = $('soloCountdown');
      countdown.hidden = false;
      for(const value of [3,2,1]){countdown.textContent=value;await new Promise(resolve=>setTimeout(resolve,900));if(token!==startToken)return;}
      countdown.textContent='GO';await new Promise(resolve=>setTimeout(resolve,300));
      if(token!==startToken)return;countdown.hidden=true;
      if (quizGame) {
        window.QuizGame?.start({ tier: config.difficulty || 'all', questionCount: 10, countries, onEvent: onQuizEvent });
        $('endGame').hidden = false;
        if (!players?.active) profile.select(config);
        return;
      }
      try { const seed = crypto.getRandomValues(new Uint32Array(1))[0] || 1; const random = GeographyGame.seededRandom(seed); engine.random = () => random.next(); soloReplay = {seed,actions:[]}; queuedText = null; queuedCountry = null; engine.start({...config,seed}); if (!players?.active) profile.select(config); }
      catch (error) {
        menu();
        $('setupError').textContent = error.message;
        $('setupError').focus();
      }
    }
    // The engine ticks every 50ms, while most displayed values change once a second or less.
    function setHudText(id, value) {
      const node = $(id);
      if (node.textContent !== String(value)) node.textContent = value;
    }
    function updateHUD(s) {
      if (!platform || s.gameStatus === 'idle') return;
      const conquest = engine.config.family === 'conquest';
      setHudText('progressLabel', conquest ? 'Countries' : 'Correct');
      setHudText('gameProgress', conquest ? `${s.completedCountries.size} / ${engine.pool.length}` : `${s.correctAnswers} / ${s.questionLimit || s.questionNumber}`);
      setHudText('gameScore', s.score.toLocaleString());
      setHudText('gameStreak', s.streak);
      setHudText('timerLabel', s.remainingTime === null ? 'Elapsed' : 'Remaining');
      setHudText('gameTime', formatTime(s.remainingTime === null ? s.elapsedTime : Math.ceil(s.remainingTime)));
      $('gameTime').classList.toggle('urgent',s.remainingTime !== null && s.remainingTime<=10);
      const lives = $('gameLives');
      if (lives.hidden !== (s.lives === null)) lives.hidden = s.lives === null;
      if (s.lives !== null) {
        const hearts = '♥'.repeat(s.lives) + '♡'.repeat(3 - s.lives);
        if (lives.textContent !== hearts) {
          lives.textContent = hearts;
          lives.setAttribute('aria-label', `${s.lives} ${s.lives === 1 ? 'life' : 'lives'} remaining`);
        }
      }
      if (s.currentQuestion) {
        const remaining = s.currentQuestion.resolved ? 0 : Math.max(0,(s.currentQuestion.deadline-engine.now())/1000);
        const seconds = Math.ceil(remaining);
        const flag = engine.config.family === 'flag';
        const timerId = flag ? 'flagQuestionTime' : 'questionTime';
        const counter = `${s.questionNumber}${s.questionLimit ? ` / ${s.questionLimit}` : ''}`;
        setHudText(timerId, flag ? `${seconds}s` : `${seconds}s · ${counter}`);
        $(timerId).classList.toggle('urgent', seconds > 0 && seconds <= 5);
        if (!flag) $('questionBar').style.transform = `scaleX(${Math.min(1, remaining / s.currentQuestion.timeLimit)})`;
      }
    }
    function onEvent(event,s) {
      tracker?.onEvent(event, s, engine.config || {});
      if (event.type === 'start') {
        document.querySelector('.setup-panel').hidden=true; document.querySelector('.game-hud').hidden=false;
        $('endGame').hidden=false; $('freeMap').hidden=true;
        $('gameTitle').textContent=`${families[engine.config.family]} · ${variants[engine.config.variant]}${engine.config.practiceIds?' · Practice':''}`;
        document.title = $('gameTitle').textContent;
        input.value=''; input.disabled=false; voice.disabled=false;
        GameMap.stopVoice();
        const flagGame = engine.config.family === 'flag';
        app.classList.toggle('flag-platform', flagGame);
        app.removeAttribute('data-free-map-active');
        control.hidden = flagGame;
        if (flagGame) {
          map.restore();
          form.hidden = true;
          flagView.hidden = true;
        } else {
          map.start(engine.config.variant==='continent'?engine.config.region:'World',countries);
          form.hidden = false;
        }
        $('milestone').hidden=true;
        renderShell('playing');
      } else if (event.type === 'question') {
        GameMap.stopVoice();
        const q = event.question, conquest = engine.config.family==='conquest';
        if (engine.config.family === 'flag') {
          app.classList.add('flag-platform');
          control.hidden = false;
          $('questionPanel').hidden = true;
          app.classList.remove('map-question');
          const nextText = queuedText; queuedText = null;
          renderFlagQuestion(q, s);
          if (q.type === TYPES.FLAG_RECALL && nextText !== null) setTimeout(() => {
            if (remote || engine.state.gameStatus !== 'playing' || engine.state.currentQuestion !== q || engine.state.feedbackUntil !== null) return;
            input.value = nextText; window.gameController.handleText(nextText);
          }, 0);
          updateHUD(s);
          renderShell('playing', q);
          return;
        }
        const typing = conquest || q.type===TYPES.CAPITAL_TYPING;
        control.hidden = false;
        $('questionPanel').hidden = conquest;
        form.hidden = !typing; input.disabled = !typing; voice.disabled = !typing;
        app.classList.toggle('map-question',!typing);
        if (!conquest) {
          const c = byId.get(q.countryId); map.prepare(q,c);
          $('questionLabel').textContent = q.type === TYPES.COUNTRY_CLICK ? 'FIND THE COUNTRY' : q.type === TYPES.CAPITAL_COUNTRY_CLICK ? 'FIND THE COUNTRY OF' : 'NAME THE CAPITAL OF';
          $('questionPrompt').textContent=q.prompt;
          const multiple = c.capital.length > 1;
          $('questionHint').textContent = typing ? (c.iso_code==='IDN' ? 'Name the current government seat or the designated future capital.' : multiple ? 'Name one listed capital or administrative centre.' : `Name its ${c.capital[0].role}.`) :
            (q.type===TYPES.CAPITAL_COUNTRY_CLICK ? `${q.role}. Tap its country on the map.` : 'Tap the map. Dots make small countries easier to select.');
          GameMap.svg.setAttribute('aria-label','Interactive answer map. Use arrow keys to move between locations and Enter to select.');
          textFeedback(typing?'Enter a capital, then press Enter.':'Pinch to zoom. Drag to explore.');
        } else textFeedback(engine.config.practiceIds ? 'Name a country from your remaining set.' : 'Name a new country. Aliases and country codes work too.');
        input.placeholder = conquest ? 'Type a country name' : 'Type a capital name'; input.setAttribute('aria-label',input.placeholder);
        voice.title = conquest ? 'Say country name' : 'Say capital name';
        voice.setAttribute('aria-label', voice.title);
        input.value='';
        const nextCountry = queuedCountry; queuedCountry = null;
        const nextText = queuedText; queuedText = null;
        if (nextCountry !== null || nextText !== null) setTimeout(() => {
          if (remote || engine.state.gameStatus !== 'playing' || engine.state.currentQuestion !== q || engine.state.feedbackUntil !== null) return;
          if (!typing && nextCountry !== null) engine.submitCountry(nextCountry);
          else if (typing && nextText !== null) { input.value = nextText; window.gameController.handleText(nextText); }
        }, 0);
        focusRoundControl(typing ? input : GameMap.svg);
        renderShell('playing', q);
      } else if (event.type === 'correct') {
        const c=byId.get(event.countryId);
        if (engine.config.family === 'flag') {
          flagView.classList.remove('flag-answer-bad'); flagView.classList.add('flag-answer-good');
          disableFlagAnswers(engine.config.variant === 'recall');
          if (engine.config.variant === 'match') flagButtonFor(event.countryId)?.classList.add('flag-option-correct');
          textFeedback(`Correct — ${c.canonical_name} · +${event.gained} · ${event.seconds.toFixed(1)}s${event.hintPenalty ? ` · hint −${event.hintPenalty}` : ''}`,'good');
          animate(flagView,'flag-correct');
        } else {
          if (feedbackController) feedbackController.correct(event.countryId, engine.config, s); else map.mark(event.countryId);
          const pair = engine.config.family === 'capital' ? ` · ${c.capital.map(city => city.name).join(' / ')}` : '';
          textFeedback(`Correct · ${c.canonical_name}${pair} · +${event.gained} · ${event.seconds.toFixed(1)}s`,'good');
          animate($('gameScore'),'score-pop');
          if (engine.config.family!=='conquest') {
            const typing = engine.state.currentQuestion?.type === TYPES.CAPITAL_TYPING;
            input.disabled = !typing; voice.disabled = !typing; map.enableClick(true);
          }
        }
        renderShell('feedback');
      } else if (event.type === 'wrong') {
        const retry = event.attempts === 2 ? 'Last try' : 'Try again';
        const penalty = event.penalty ? ` · −${event.penalty}` : '';
        if (engine.config.family === 'flag') {
          flagView.classList.remove('flag-answer-good'); flagView.classList.add('flag-answer-bad');
          const wrongButton = engine.state.currentQuestion?.type === TYPES.FLAG_MATCH ? flagButtonFor(event.countryId) : null;
          const picked = wrongButton && byId.get(event.countryId)?.canonical_name;
          if (wrongButton) {
            const focused = flagChoices.contains(document.activeElement);
            wrongButton.classList.add('flag-option-wrong');
            wrongButton.disabled = true;
            if (picked) wrongButton.querySelector('.flag-option-label').textContent = picked;
            if (focused && event.attempts !== 3) flagChoices.querySelector('button:not([disabled]):not([hidden])')?.focus({ preventScroll: true });
          }
          textFeedback(`${picked ? 'That’s ' + picked : 'Not quite'}. ${retry}${penalty}.`,'bad');
          animate(flagView,'flag-wrong');
        } else {
          if (event.countryId && feedbackEnabled) map.feedback(event.countryId,'bad');
          const clicked = byId.get(event.countryId)?.canonical_name || event.clickedName;
          const outside = engine.config.practiceIds ? 'Outside this practice set.' : 'Outside this continent.';
          textFeedback(engine.config.family === 'conquest'
            ? `${event.reason === 'region' ? outside : 'Not recognised.'} Streak reset.`
            : `${clicked ? clicked + '. ' : ''}${retry}${penalty}.`, 'bad');
          animate(form.closest('.control'),'wrong-answer');
        }
        renderShell('feedback');
      } else if (event.type === 'duplicate') {
        const name = byId.get(event.countryId)?.canonical_name;
        textFeedback(name ? `${name} already found. Try another country.` : 'Already found. Try another country.', 'duplicate');
      }
      else if (event.type === 'hint') {
        if (engine.config.family === 'flag') {
          const removeButton = event.removeId ? flagButtonFor(event.removeId) : null;
          if (removeButton) { removeButton.hidden = true; removeButton.setAttribute('aria-hidden','true'); }
          $('flagHintButton').disabled = true;
          $('flagHintText').textContent = `${event.hint} (−${event.penalty} points)`;
          textFeedback(`${event.hint} −${event.penalty} points.`, 'hint');
        }
      }
      else if (event.type === 'reveal') {
        const c=byId.get(event.countryId); const q=s.currentQuestion;
        if (engine.config.family === 'flag') {
          disableFlagAnswers(); flagView.classList.remove('flag-answer-good'); flagView.classList.add('flag-answer-bad');
          if (q.type === TYPES.FLAG_MATCH) flagButtonFor(event.countryId)?.classList.add('flag-option-correct');
          $('flagHintText').textContent = `Answer: ${c.canonical_name}.`;
          textFeedback(`${event.reason==='timeout'?'Time up.':'Answer revealed.'} The flag is ${c.canonical_name}.`,event.reason==='timeout'?'timeout':'bad');
        } else {
          if (feedbackEnabled) map.feedback(event.countryId,'reveal'); else map.mark(event.countryId);
          map.enableClick(false); input.disabled=true; voice.disabled=true;
          textFeedback(`${event.reason==='timeout'?'TIME UP':'Answer'} · ${q.type===TYPES.CAPITAL_TYPING?c.capital.map(c=>`${c.name} (${c.role})`).join(' / '):c.canonical_name}`,event.reason==='timeout'?'timeout':'bad');
        }
        renderShell('feedback', q);
      } else if (event.type === 'milestone') showMilestone(`${event.count} COUNTRIES FOUND`);
      else if (event.type === 'end') {
        GameMap.stopVoice();input.disabled=true;voice.disabled=true;
        if (engine.config.family !== 'flag') map.end();
        $('endGame').hidden=true;
        event.result.replay = {config:engine.config,seed:soloReplay?.seed,actions:soloReplay?.actions||[],elapsed:Math.max(s.elapsedTime*1000,soloReplay?.actions.at(-1)?.at||0)};
        if (!suppressResults) { result=profile.record(event.result);showResults(result); }
        renderShell('results');
      }
      updateHUD(s);
    }
    function showResults(r) {
      app.classList.add('round-ended');
      renderShell('results');
      const { family, variant, practiceIds } = r.config;
      const isConquest = family === 'conquest', isQuiz = family === 'quiz';
      const label = family === 'flag' ? variants[variant] : `${families[family]} · ${variants[variant]}`;
      $('resultsMode').textContent = `${label}${practiceIds ? ' · Practice' : ''}`;
      $('resultsTitle').textContent = isConquest && r.completed
        ? (practiceIds ? 'Practice complete' : r.total === 195 ? 'World conquered' : 'Region conquered')
        : ({ time: 'Time’s up', lives: 'Out of lives', manual: 'Round ended' }[r.reason] || 'Round complete');
      const entries = r.correct + r.wrong;
      const attemptText = isConquest ? `${r.correct} accepted from ${entries} ${entries === 1 ? 'entry' : 'entries'}` :
        isQuiz ? `${r.correct} of ${r.total} ${r.total === 1 ? 'category' : 'categories'} solved` : `${r.correct} of ${r.total} ${r.total === 1 ? 'question' : 'questions'} correct`;
      $('resultSummary').textContent = `${attemptText} · ${formatTime(r.elapsedTime)} played`;
      $('personalBest').textContent = 'New device best';
      $('personalBest').hidden = !r.personalBest;
      const seconds = value => Number.isFinite(value) ? `${value.toFixed(1)}s` : '—';
      const metric = ([label, value]) => {
        const el = document.createElement('div'), strong = document.createElement('strong'), span = document.createElement('span');
        strong.textContent = value;
        span.textContent = label;
        el.append(strong, span);
        return el;
      };
      $('resultStats').replaceChildren(...[
        [isConquest ? 'Countries found' : isQuiz ? 'Categories solved' : 'Correct answers', `${r.correct} / ${r.total}`],
        ['Final score', r.score.toLocaleString()], ['Accuracy', `${r.accuracy}%`], ['Best streak', r.bestStreak]
      ].map(metric));
      $('resultDetails').open = false;
      $('detailStats').replaceChildren(...[
        [r.completed ? 'Completion time' : 'Time played', formatTime(r.elapsedTime)],
        ['Average correct answer', seconds(r.averageResponseTime)], ['Fastest correct answer', seconds(r.fastestAnswer)],
        [isConquest ? 'Incorrect entries' : isQuiz ? 'Incomplete categories' : 'Missed or timed out', r.wrong]
      ].map(metric));

      // Avoid ranking one continent against itself or calling an unplayed region weak.
      const { strongestRegion: best, weakestRegion: next } = r;
      const regionLabel = region => `${region.name} (${region.correct}/${region.total})`;
      const regions = [];
      if (best) regions.push(`Strongest region · ${regionLabel(best)}`);
      if (next && next.name !== best?.name && r.correct) regions.push(`Try next · ${regionLabel(next)}`);
      $('resultRegions').textContent = regions.join('     /     ');
      $('resultRegions').hidden = isQuiz || !regions.length;
      const notes = [isQuiz
        ? 'Accuracy measures the share of visited categories you completed. Times start when each category appears.'
        : isConquest
          ? 'Accuracy measures accepted entries. Duplicates are ignored. Times count accepted countries only.'
          : 'Accuracy counts questions answered correctly, including retries. Answer times include all attempts. Missed questions and correct answers after a retry go into practice.'];
      if (r.incorrectAttempts && !isConquest) {
        notes.push(isQuiz ? `Incorrect entries: ${r.incorrectAttempts}.` : `Wrong attempts and unresolved questions: ${r.incorrectAttempts}.`);
      }
      if (r.hintsUsed) notes.push(`Hints used: ${r.hintsUsed}. Each costs 25 points${isQuiz ? ', down to a minimum score of zero' : ''}.`);
      $('resultNote').textContent = notes.join(' ');
      prepareReview(r);
      $('finalMistakes').textContent = r.mistakes.length ? `Recent mistakes: ${r.mistakes.slice(-3).join(' · ')}` : '';
      $('practiceMissed').hidden = !r.missedCountries.length || r.capabilities?.practice === false;
      $('practiceMissed').textContent = isConquest ? 'Practice remaining' : 'Practice Missed';
      $('practiceMissed').disabled = $('practiceMissed').hidden;
      // Replay submission requires an approved web origin. A portable file can
      // still offer normal Friends play through the hosted entry point on Home.
      $('challengeFriends').hidden = globalThis.location?.protocol === 'file:' || (typeof window !== 'undefined' && window.COUNTRY_MEMORY_SINGLE_APP && !window.Friends) || !!practiceIds || r.capabilities?.challenge === false || (!isConquest && r.config.questionTime != null && ![10,15,20,30].includes(r.config.questionTime));
      $('challengeFriends').disabled = $('challengeFriends').hidden || !r.replay?.seed;
      const dialog = $('resultsDialog');
      dialog.showModal();
      dialog.scrollTop = 0;
      $('resultsTitle').focus({ preventScroll: true });
      updateRecent();
    }

    function prepareReview(r) {
      const details = $('missedDetails'), list = $('missedList'), more = $('moreReview');
      const remaining = r.config.family === 'conquest';
      const ids = r.missedCountries;
      const title = remaining ? 'Countries left to find' : r.config.family === 'flag' ? 'Flags to practise' : 'Countries to practise';
      $('missedSummary').textContent = `Review · ${title} (${ids.length})`;
      details.hidden = !ids.length;
      details.open = false;
      list.replaceChildren();
      more.hidden = true;
      if (r.review?.length) {
        details.hidden = false;
        $('missedSummary').textContent = `Review · Missed categories (${r.review.length})`;
        details.ontoggle = () => {
          if (!details.open || list.children.length) return;
          for (const {prompt, answers} of r.review) {
            const row = document.createElement('div');
            row.className = 'quiz-review';
            row.setAttribute('role','listitem');
            const question = document.createElement('strong');
            question.textContent = prompt;
            const key = document.createElement('p');
            key.textContent = answers.join(' · ');
            row.append(question, key);
            list.append(row);
          }
        };
        return;
      }

      // Create only requested cards. Ending a short World Conquest round can leave
      // nearly 195 countries, and the full set still goes directly to practice.
      const attempts = new Map();
      for (const q of r.questionHistory || []) {
        if (!q.correct || q.wrongAttempts) attempts.set(q.countryId, q);
      }
      let shown = 0;
      function addCards() {
        const start = shown;
        for (const id of ids.slice(start, start + 6)) {
          const country = byId.get(id), attempt = attempts.get(id);
          const row = document.createElement('div');
          row.className = 'review-row';
          row.setAttribute('role', 'listitem');
          row.tabIndex = -1;
          if (country?.flag_code && window.FlagComponent) {
            row.append(window.FlagComponent.create(country, { size: 'compact', decorative: true }));
          }
          const copy = document.createElement('div'), name = document.createElement('strong'), facts = document.createElement('span');
          name.textContent = country?.canonical_name || id;
          const capitals = country?.capital || [];
          const cities = capitals.map(c => capitals.length > 1 ? `${c.name} (${c.role})` : c.name);
          facts.textContent = [country?.continent, ...cities].filter(Boolean).join(' · ');
          copy.append(name, facts);
          row.append(copy);
          if (attempt) {
            const status = document.createElement('small');
            status.textContent = attempt.correct ? 'Retried' : attempt.reason === 'timeout' ? 'Timed out' : attempt.reason === 'attempts' ? 'Revealed' : 'Unfinished';
            row.append(status);
          }
          list.append(row);
          shown++;
        }
        more.hidden = shown >= ids.length;
        more.textContent = `Show ${Math.min(6, ids.length - shown)} more · ${ids.length - shown} left`;
        if (start) list.children[start]?.focus();
      }
      details.ontoggle = () => { if (details.open && !shown) addCards(); };
      more.onclick = addCards;
    }
    function menu({ hosted = hostedGame } = {}) {
      window.QuizGame?.deactivate();
      startToken++; $('soloCountdown').hidden=true;
      $('startGame').removeAttribute('aria-busy');
      hostedGame = hosted;
      app.toggleAttribute('data-hosted-game', hostedGame);
      app.removeAttribute('data-free-map-active');
      queuedText = null; queuedCountry = null;
      $('resultsDialog').close(); platform=true;
      app.classList.add('platform','choosing');app.classList.remove('round-ended','map-question','flag-platform','quiz-platform'); map.restore();
      document.querySelector('.setup-panel').hidden=false;document.querySelector('.game-hud').hidden=true;
      $('endGame').hidden=true;$('freeMap').hidden=false;$('questionPanel').hidden=true;
      const hostedLabel = family === 'flag' ? variants[$('gameVariant').value] : families[family];
      $('gameTitle').textContent=hostedGame ? hostedLabel : 'Choose your game';
      $('setupKicker').textContent = hostedGame ? 'ROUND SETTINGS' : 'SOLO GAMES';
      $('setupTitle').textContent = hostedGame ? hostedLabel : 'Choose a game';
      document.querySelector('.setup-scroll').scrollTop = 0;
      $('startGame').disabled = eligibleCount(activeConfig()) === 0;
      $('freeMap').textContent=hostedGame ? 'Back to games' : 'Free map';
      document.title=hostedGame ? `${hostedLabel} · Country Memory Map` : 'Country Memory Map';
      flagView.hidden=true; flagChoices.replaceChildren(); $('flagHintText').textContent=''; $('flagHintButton').disabled=false;
      control.hidden=false; form.hidden=false; markButton.textContent='Mark'; input.disabled=true; updateRecent();
      renderShell('setup');
    }
    function explore() {
      window.QuizGame?.deactivate();
      startToken++; $('soloCountdown').hidden=true;
      hostedGame=false; app.removeAttribute('data-hosted-game');
      queuedText = null; queuedCountry = null;
      platform=false; app.classList.remove('platform','choosing','round-ended','map-question','flag-platform','quiz-platform'); app.setAttribute('data-free-map-active',''); map.restore();
      document.querySelector('.setup-panel').hidden=true; $('questionPanel').hidden=true;
      flagView.hidden=true; flagChoices.replaceChildren(); control.hidden=false;form.hidden=false;markButton.textContent='Mark';input.disabled=false;voice.disabled=false;
      textFeedback('Name countries or switch to capitals. Drag the map to explore.');
      renderShell('free-map');
    }
    function hostDeactivate({ reason = 'mode_change' } = {}) {
      soloRoute = null;
      setupEdited = false;
      challenge?.dispose();
      challenge = null;
      window.QuizGame?.deactivate();
      startToken++;
      clearTimeout(feedbackTimer);
      $('milestone').hidden = true;
      $('soloCountdown').hidden = true;
      input.value = '';
      if (remote) {
        window.CountryMemoryMultiplayer?.suspend?.();
        remote = null; remoteKey = null; engine.state.gameStatus = 'idle';
      }
      if (tracker?.hasActiveSession()) {
        suppressResults = true;
        tracker.finish(reason, engine.state);
      }
      if (engine.state.gameStatus === 'playing') {
        suppressResults = true;
        engine.finish(reason);
      }
      suppressResults = false;
      menu({ hosted: false });
    }
    function hostOpenGame({ family: nextFamily, variant, slug } = {}) {
      if (!MODES[nextFamily] || !MODES[nextFamily][variant]) throw new Error('That game setup is unavailable.');
      const current = engine.config || {};
      if (platform && engine.state.gameStatus === 'playing' && !remote && current.family === nextFamily && current.variant === variant) return window.CountryMemoryApp.getLifecycleState();
      hostDeactivate({ reason: 'mode_change' });
      soloRoute = {family:nextFamily,variant,slug};
      applyDefaults();
      menu({ hosted: true });
      return window.CountryMemoryApp.getLifecycleState();
    }
    function hostOpenFreeMap({ checker = 'countries' } = {}) {
      if (!['countries', 'capitals'].includes(checker)) throw new Error('That Free Map checker is unavailable.');
      hostDeactivate({ reason: 'mode_change' });
      explore();
      if (checker === 'capitals' && $('capitalModeButton').disabled) {
        $('countryModeButton').click();
        textFeedback('Capitals are unavailable. Try a country name or reload to retry.', 'bad');
      } else $(checker === 'capitals' ? 'capitalModeButton' : 'countryModeButton').click();
      return window.CountryMemoryApp.getLifecycleState();
    }
    function hostSubmitFreeMapGuess({ value, checker = 'countries' } = {}) {
      if (platform) throw new Error('The Free Map checker is not active.');
      return GameMap.submitFreeMapGuess({ value, checker });
    }
    window.gameController={
      previewVoice(heard) {
        if(!platform)return false;
        textFeedback(`Hearing: “${heard}”…`,'listening');return true;
      },
      handleVoice(alternatives) {
        if(!platform)return false;
        if (window.QuizGame?.isActive()) {
          for (const heard of alternatives) {
            if (GeographyGame.normalize(heard)) {
              window.gameController.handleText(heard);
              return true;
            }
          }
          return false;
        }
        const match=voiceAnswer(alternatives),heard=alternatives[0]||'';
        if(!match){input.value=heard;textFeedback(`Heard “${heard}”, but no confident match. Try speaking again or edit the text · no penalty.`,'bad');return true;}
        input.value=match.answer;
        textFeedback(match.exact?`Heard “${match.label}”.`:`Heard “${match.heard}” · matched ${match.label}.`,'listening');
        window.gameController.handleText(match.answer);return true;
      },
      handleText(raw) {
        if (!platform) return false;
        if (window.QuizGame?.isActive()) {
          const handled = window.QuizGame.handleText(raw);
          input.value = '';
          if (!input.disabled) focusTyping();
          return handled;
        }
        if(remote){
          if(engine.state.gameStatus!=='playing'||!GeographyGame.normalize(raw))return true;
          if(remoteSubmission){textFeedback(`Still checking ${remoteSubmission.label}…`,'pending');return 'pending';}
          const value=String(raw),pendingId=engine.config.family==='conquest'?engine.aliases.get(GeographyGame.normalize(value)):null;
          if(pendingId)map.pending(pendingId);
          input.disabled=true;voice.disabled=true;textFeedback(`Checking ${value}…`,'pending');
          const attempt={kind:'text',value,label:value};remoteSubmission=attempt;
          Promise.resolve().then(()=>remote.submit('text',value)).then(ok=>{
            if(remoteSubmission!==attempt)return;
            map.clearPending();
            if(ok){if(GeographyGame.normalize(input.value)===GeographyGame.normalize(value))input.value='';}
            else{input.value=value;textFeedback('Could not submit. Your answer is still here—try again.','bad');input.disabled=false;voice.disabled=false;focusTyping();}
          }).catch(()=>{
            if(remoteSubmission!==attempt)return;
            map.clearPending();input.value=value;textFeedback('Could not submit. Your answer is still here—try again.','bad');input.disabled=false;voice.disabled=false;focusTyping();
          }).finally(()=>{if(remoteSubmission===attempt)remoteSubmission=null;});
          return 'pending';
        }
        tickSolo();
        if (engine.state.feedbackUntil !== null) { queuedText = String(raw); textFeedback('Next answer queued…','pending'); return 'pending'; }
        if(engine.state.gameStatus==='playing'){if(GeographyGame.normalize(raw))soloReplay?.actions.push({kind:'text',value:raw,at:Date.now()-engine.state.startedAt});engine.submitText(raw);}
        input.value='';focusTyping();return true;
      },
      connectRemote(hooks) { remote=hooks;remoteSubmission=null;engine.now=()=>remote?remote.now():Date.now(); },
      renderRemote(data) {
        if(!remote||!data.game)return;
        startToken++; $('soloCountdown').hidden=true;
        const s={...data.game,completedCountries:new Set(data.game.completedCountries)};
        const previousStatus=engine.state.gameStatus, key=data.match.id+':'+s.startedAt,previous=engine.state.currentQuestion?.id,isNewMatch=remoteKey!==key;
        if(isNewMatch||previous!==s.currentQuestion?.id){remoteSubmission=null;map.clearPending();}
        engine.config=data.config;engine.pool=countries.filter(c=>data.config.variant!=='continent'||c.continent===data.config.region);engine.state=s;
        platform=true;app.classList.add('platform');app.classList.remove('choosing','round-ended');app.removeAttribute('data-free-map-active');
        renderShell(s.gameStatus === 'playing' ? 'playing' : 'results', s.currentQuestion);
        if(isNewMatch){remoteKey=key;lastRemoteEvent=null;onEvent({type:'start'},s);if(data.config.family==='conquest')s.completedCountries.forEach(id=>GameMap.mark(id));}
        if(s.gameStatus==='playing'){
          if(data.config.family==='conquest'){if(isNewMatch||form.hidden){onEvent({type:'question',question:{type:TYPES.COUNTRY_TYPING}},s);}}
          else if(isNewMatch||previous!==s.currentQuestion?.id)onEvent({type:'question',question:s.currentQuestion},s);
          if(data.event?.id&&lastRemoteEvent!==data.event.id&&(data.config.family==='conquest'||data.event.questionId===s.currentQuestion?.id)){lastRemoteEvent=data.event.id;onEvent(data.event,s);}
          const ready=s.feedbackUntil===null&&engine.now()>=s.startedAt;
          const typing=data.config.family==='conquest'||s.currentQuestion?.type===TYPES.CAPITAL_TYPING||s.currentQuestion?.type===TYPES.FLAG_RECALL;
          input.disabled=!ready||!typing;voice.disabled=!ready||!typing;map.enableClick(ready&&!typing&&data.config.family!=='flag');
          if(data.config.family==='flag'){
            const q=s.currentQuestion;
            flagChoices.querySelectorAll('button').forEach(button=>{button.disabled=!ready||button.classList.contains('flag-option-wrong');button.hidden=button.dataset.flagId===q.hintRemoveId;});
            $('flagHintButton').disabled=!ready||q.hintUsed;
            if(q.hintUsed)$('flagHintText').textContent=q.type===TYPES.FLAG_RECALL?`Hint: the answer starts with “${[...byId.get(q.countryId).canonical_name].find(char=>/\p{L}/u.test(char)).toUpperCase()}”. (−25 points)`:'Hint: one incorrect flag has been removed. (−25 points)';
          }
          if(ready&&typing&&previous!==s.currentQuestion?.id)focusTyping({ allowDesktopAutofocus: false });
        }else{
          if (previousStatus === 'playing' && tracker?.hasActiveSession()) tracker.finish(data.result?.reason || s.result?.reason || 'completed', s, data.result || s.result);
          input.disabled=true;voice.disabled=true;$('endGame').hidden=true;map.end();
        }
        $('gameTitle').textContent= families[data.config.family]+' · Friends';updateHUD(s);
      },
      blockRemote(value) {input.disabled=value;voice.disabled=value;if(value){map.enableClick(false);if(engine.config?.family==='flag')disableFlagAnswers();}},
      exitRemote() { if (tracker?.hasActiveSession()) tracker.finish('abandoned', engine.state); remote=null;remoteKey=null;remoteSubmission=null;engine.state.gameStatus='idle';menu(); },
      closeResults() {$('resultsDialog').close();}

    };
    window.CountryMemoryApp = {
      installPreferences(install) {
        defaultsFor = install({app,players,storage,countries,refresh:refreshDefaults});
        refreshDefaults(null,true);
      },
      openGame: hostOpenGame,
      openChallenge(create, route) {
        hostedGame = true;
        soloRoute = route;
        challenge = create({ app, route, countries, player: players?.active, defaults:defaultsFor(route.slug) });
        challenge.setup();
      },
      showGameCatalog: () => menu({ hosted: false }),
      openFreeMap: hostOpenFreeMap,
      submitFreeMapGuess: hostSubmitFreeMapGuess,
      deactivate: hostDeactivate,
      focusPrimary() {
        if (challenge) return challenge.focus();
        const friendsPanel = $('friendsPanel');
        if (friendsPanel && !friendsPanel.hidden) {
          const primary = friendsPanel.querySelector('#friendName, #setReady, #acceptInvite, #createFriendRoom, #joinCode');
          return (primary || friendsPanel.querySelector('button, select, input'))?.focus({ preventScroll: true });
        }
        if (!platform) return input.focus({ preventScroll: true });
        if ($('resultsDialog').open) return $('playAgain').focus({ preventScroll: true });
        return $('setupTitle').focus({ preventScroll: true });
      },
      getLifecycleState() {
        if (challenge) return challenge.lifecycle();
        if (remote) return { state: 'multiplayer' };
        if (!platform) return { state: 'free-map', checker: GameMap.getChecker() };
        if (window.QuizGame?.isActive()) return { state: 'playing', family: 'quiz', variant: 'trivia' };
        if ($('resultsDialog').open) return { state: 'results', family: result?.config.family, variant: result?.config.variant };
        if (engine.state.gameStatus === 'playing') return { state: 'playing', family: engine.config?.family, variant: engine.config?.variant };
        return { state: 'setup', family, variant: $('gameVariant').value };
      },
      syncViewport({ height, offsetTop = 0 } = {}) {
        if (Number.isFinite(height) && height > 0) document.documentElement.style.setProperty('--app-height', `${Math.round(height)}px`);
        document.documentElement.style.setProperty('--keyboard-top', `${Math.max(0, Math.round(offsetTop))}px`);
        syncKeyboard();
      },
      setHostNavigationHandler(handler) { hostNavigationHandler = typeof handler === 'function' ? handler : null; },
      requestHostNavigation(payload) {
        if (!hostNavigationHandler) return false;
        hostNavigationHandler(payload);
        return true;
      },
      getHostedInviteUrl(room) { return hostNavigationHandler?.({ type: 'invite-url', room }) || null; },
      openMultiplayer(options) {
        if (window.CountryMemoryMultiplayer?.open) return window.CountryMemoryMultiplayer.open(options);
        return new Promise((resolve, reject) => {
          const timeout = setTimeout(() => {
            document.removeEventListener('country-memory-multiplayer-ready', open);
            reject(new Error('Play with Friends did not become ready.'));
          }, 15000);
          const open = () => {
            clearTimeout(timeout);
            const multiplayer = window.CountryMemoryMultiplayer;
            if (!multiplayer?.open) return reject(new Error('Play with Friends is unavailable.'));
            Promise.resolve(multiplayer.open(options)).then(resolve, reject);
          };
          document.addEventListener('country-memory-multiplayer-ready', open, { once: true });
        });
      },
      suspendMultiplayer() { return window.CountryMemoryMultiplayer?.suspend?.(); },
    };
    document.querySelectorAll('[data-family]').forEach(b=>b.addEventListener('click',()=>{
      chooseFamily(b.dataset.family,b.dataset.flagVariant);
      menu({ hosted: true });
      $('setupTitle').focus({ preventScroll: true });
      window.CountryMemoryApp.requestHostNavigation({ type: 'solo-selection', family, variant: $('gameVariant').value });
    }));
    for (const name of ['Africa','Asia','Europe','North America','South America','Oceania']) $('gameRegion').add(new Option(`${name} · ${countries.filter(c=>c.continent===name).length} countries`,name));
    $('gameDifficulty').value=profile.data.difficulty;
    ['gameVariant','gameDifficulty','gameRegion','gameQuestionTime','gameQuestionCount'].forEach(id=>$(id).addEventListener('change',()=>{
      setupEdited = true;
      if (id === 'gameVariant' && family === 'flag' && soloRoute) {
        const variant = $('gameVariant').value;
        soloRoute = {family,variant,slug:'flag-'+variant};
        applyDefaults();
      }
      updateSetup();
      if (!players?.active) profile.select(activeConfig());
      if (id === 'gameVariant') renderShell('setup');
      if (id === 'gameVariant') window.CountryMemoryApp.requestHostNavigation({ type: 'solo-selection', family, variant: $('gameVariant').value });
    }));
    $('startGame').addEventListener('click',()=>start());
    input.addEventListener('focus', () => {
      if (window.innerWidth <= 768) {
        setTimeout(() => {
          input.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
        }, 280);
      }
    });
    $('endGame').addEventListener('click',()=>{
      if (challenge) return challenge.finish();
      if (window.QuizGame?.isActive()) { window.QuizGame.finish('manual'); return; }
      remote?remote.finish():engine.finish('manual');
    });
    $('flagHintButton').addEventListener('click',()=>{
      if (engine.config?.family !== 'flag') return;
      if(remote){remote.submit('hint','');return;}
      soloReplay?.actions.push({kind:'hint',at:Date.now()-engine.state.startedAt});
      engine.useHint();
    });
    $('playAgain').addEventListener('click',()=>challenge ? challenge.retry() : start(lastConfig));
    $('practiceMissed').addEventListener('click',()=>{
      if (!result?.missedCountries?.length || result.capabilities?.practice === false) return;
      start({...lastConfig,variant:lastConfig.family==='conquest'?'relaxed':lastConfig.family==='find'?'standard':lastConfig.family==='flag'?lastConfig.variant:'classic',practiceIds:result.missedCountries});
    });
    $('challengeFriends').addEventListener('click', () => {
      if (!window.Friends || !result?.replay) return;
      const previous = result;
      $('resultsDialog').close();
      window.Friends.challenge(previous.replay);
      $('friendName')?.focus({ preventScroll: true });
      $('cancelChallenge')?.addEventListener('click', () => {
        if (result !== previous || !app.classList.contains('round-ended')) return;
        $('resultsDialog').showModal();
        $('challengeFriends').focus();
      }, { once: true });
    });
    $('resultHome').addEventListener('click', () => window.CountryMemoryApp.requestHostNavigation({ type:'home' }));
    $('chooseGame').addEventListener('click',()=>{ if (!window.CountryMemoryApp.requestHostNavigation({ type: 'solo-menu' })) menu({hosted:false}); });
    $('freeMap').addEventListener('click',()=>{
      if (hostedGame && window.CountryMemoryApp.requestHostNavigation({ type:'solo-menu' })) return;
      if (!window.CountryMemoryApp.requestHostNavigation({ type:'explore' })) explore();
    });
    $('openGames').addEventListener('click',()=>{ if (!window.CountryMemoryApp.requestHostNavigation({ type: 'home' })) menu(); });
    $('resultsDialog').addEventListener('cancel', e => {
      e.preventDefault();
      if (challenge) return challenge.setup();
      menu();
      $('setupTitle').focus({ preventScroll: true });
    });
    function syncKeyboard() {
      const viewport = window.visualViewport;
      const configuredHeight = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--app-height'));
      const height = Number.isFinite(configuredHeight) && configuredHeight > 0 ? configuredHeight : (viewport?.height || window.innerHeight);
      const typing = document.activeElement === input && !input.disabled && !form.hidden;
      app.classList.toggle('keyboard-open', platform && typing && window.innerWidth < 600 && height < 540);
      if (!document.documentElement.style.getPropertyValue('--keyboard-top')) {
        document.documentElement.style.setProperty('--keyboard-top', `${viewport?.offsetTop || 0}px`);
      }
    }
    window.visualViewport?.addEventListener('resize', syncKeyboard);
    input.addEventListener('focus', syncKeyboard);
    input.addEventListener('blur', () => app.classList.remove('keyboard-open'));
    document.addEventListener('visibilitychange',()=>{if(!remote)tickSolo();});
    setInterval(()=>{
      if(!remote){if (engine.state.gameStatus === 'playing' && !window.QuizGame?.isActive()) tickSolo();return;}
      const s=engine.state;if(s.gameStatus==='playing'){s.elapsedTime=Math.max(0,(engine.now()-s.startedAt)/1000);if(s.deadline!==null){s.remainingTime=Math.max(0,(s.deadline-engine.now())/1000);if(!s.remainingTime){input.disabled=true;voice.disabled=true;}}updateHUD(s);}
    },50);
    chooseFamily(family,profile.data.lastMode.variant);menu();
  }
  if (window.GameMap?.countries.length) boot(); else window.addEventListener('mapready',boot,{once:true});
})();
