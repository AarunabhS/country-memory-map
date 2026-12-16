import { GAME_ROUTES, parseGameRoute, buildGameUrl } from './game-routes.js?v=20261215';
import { shouldConfirmSessionExit } from './game-lifecycle.js?v=20261215';

const app = document.querySelector('.app');
const home = document.getElementById('welcome');
const exit = document.getElementById('exitRoom');
const controller = window.CountryMemoryApp;
if (controller?.installPreferences) {
  import('./settings-editor.js').then(({installPreferences})=>controller.installPreferences(installPreferences))
    .catch(()=>console.warn('Game settings unavailable. Standard play is still available.'));
}
let route = null;
let launcher = null;
let globe, daily, globeStarted = false;
const canvas = document.getElementById('welcomeGlobe');
const pause = document.getElementById('globePause');
const orbit = canvas.closest('.welcome-orbit');
let globeVisible = true;
let paused = false;
let selected;
const countries = window.CountryMemoryCountries;
const notice = document.getElementById('homeNotice');
const profileDialog = document.getElementById('profileDialog');
let navigation = 0;
let selectionVersion = 0;
const factsPanel = document.createElement('aside');
factsPanel.id = 'countryFacts';
factsPanel.hidden = true;
// #message already announces the answer. Facts are available as a labelled region.
factsPanel.setAttribute('aria-label', 'Selected country facts');
document.querySelector('.map-shell').append(factsPanel);
function clearFacts() { selectionVersion++; factsPanel.hidden = true; factsPanel.replaceChildren(); }
document.addEventListener('country-memory-selection', async ({ detail }) => {
  clearFacts();
  if (!detail || route?.kind !== 'free-map') return;
  const version = selectionVersion;
  try {
    const { buildCountryFacts } = await import('./country-facts.js');
    if (version !== selectionVersion || route?.kind !== 'free-map') return;
    const facts = buildCountryFacts(detail);
    const heading = document.createElement('h2');
    heading.textContent = facts.name;
    const country = countries.find(item => item.country_id === detail.id);
    if (country?.flag_code) heading.prepend(flagImage(country));
    const close = document.createElement('button');
    close.type = 'button'; close.textContent = 'Close';
    close.setAttribute('aria-label', 'Close country facts');
    close.onclick = () => { clearFacts(); controller.focusPrimary(); };
    const capital = document.createElement('p'); capital.textContent = `Capital: ${facts.capitalLabel}`;
    const region = document.createElement('p'); region.textContent = facts.regionLabel;
    const population = document.createElement('p');
    population.textContent = `Population: ${facts.populationLabel}${facts.populationYear ? ` (${facts.populationYear}, ${facts.populationSource})` : ''}`;
    factsPanel.replaceChildren(close, heading, capital, region, population);
    factsPanel.hidden = false;
  } catch (error) {
    // Facts are optional; failed loading must never interfere with a valid answer.
    console.warn('Country facts unavailable:', error.message);
  }
});

function url(next, absolute = false) {
  return buildGameUrl(next, { pathname: location.pathname, origin: absolute ? location.origin : '' });
}
// Local HTML documents may change their fragment, but cannot push a different file URL.
const portable = location.protocol === 'file:';
function readRoute() {
  return parseGameRoute(portable ? location.hash.slice(1) : location.search).route;
}
function write(next, replace = false) {
  if (!portable) return history[replace ? 'replaceState' : 'pushState'](null, '', url(next));
  const hash = url(next).slice(location.pathname.length);
  if (location.hash.slice(1) !== hash) {
    // Setting location.hash dispatches popstate during the write in some
    // browsers. A fragment-only history entry avoids a second exit prompt.
    history[replace ? 'replaceState' : 'pushState'](null, '', '#' + hash);
  }
}
function challengeEnabled(game) {
  return window.COUNTRY_MEMORY_FLAGS?.[game.flag] === true;
}

async function unavailable(game, message) {
  await show(null, { replace:true });
  if (route) return;
  const link = document.createElement('a');
  link.href = '#gameLibrary';
  link.textContent = 'Back to Play';
  link.onclick = event => { event.preventDefault(); focusLibrary(); };
  notice.replaceChildren(game.label + ' ' + message + ' ', link);
  notice.hidden = false;
  link.focus();
}

async function show(next, { replace = false, historyChange = true, library = false } = {}) {
  if (!route && next && document.activeElement?.closest('#welcome,.home-links')) launcher = document.activeElement;
  // A missing room script must not strand solo players. Keep invite URLs intact
  // so a reload on a working connection can still open the intended room.
  const needsRoom = next?.kind === 'multiplayer';
  const offlineRoom = needsRoom && (portable || !window.CountryMemoryMultiplayer);
  if (offlineRoom) {
    const invite = next.room;
    const online = portable && window.FRIENDS_SHARE_URL ? new URL(window.FRIENDS_SHARE_URL) : null;
    if (online && invite) online.searchParams.set('room', invite);
    if (online && historyChange && !replace) {
      window.open(online.href, '_blank', 'noopener');
      return;
    }
    notice.textContent = online ? 'Private rooms need an internet connection. ' : 'Friends could not load. Solo games are still available. ';
    const retry = document.createElement('a');
    retry.href = online ? online.href : url(next);
    retry.textContent = online ? 'Open Friends online' : 'Retry Friends';
    notice.append(retry);
    notice.hidden = false;
  } else notice.hidden = true;
  // Check before mutating history, the timer, voice input or room membership.
  const retainedState = controller.getLifecycleState();
  if (route?.kind === 'solo' && retainedState.state === 'playing') {
    if (route.slug === next?.slug) return;
    if (shouldConfirmSessionExit({activeRoute: route, nextRoute: next, retainedState}) &&
        !window.confirm('Leave this round? You won’t be able to resume it. Choose Cancel to keep playing.')) {
      if (!historyChange) write(route);
      return;
    }
  }
  daily?.closeDaily();
  if (profileDialog?.open) profileDialog.close();
  clearFacts();
  const token = ++navigation;
  app.removeAttribute('data-loading-challenge');
  window.GameMap.stopVoice();
  if (historyChange) write(next, replace);
  window.CountryMemoryMultiplayer?.suspend({ keepRoom: true });
  controller.deactivate();
  if (offlineRoom) next = null;
  route = next;
  const page = next?.kind === 'multiplayer' ? 'friends' : next ? 'game' : 'home';
  app.dataset.page = page;
  home.hidden = page !== 'home';
  syncGlobe();
  if (page === 'home') {
    if (!globeStarted) void startGlobe();
    refreshDaily();
    home.scrollTop = 0;
  }
  exit.hidden = page !== 'friends' || !window.CountryMemoryMultiplayer.hasSession;
  if (page === 'friends') {
    await controller.openMultiplayer({ room: next.room });
  } else if (next?.family === 'challenge') {
    if (!challengeEnabled(next)) return unavailable(next, 'is switched off in this build.');
    // Use a navigation token so an old import cannot take over another round.
    app.setAttribute('data-loading-challenge', '');
    document.getElementById('gameTitle').textContent = 'Opening ' + next.label + '…';
    try {
      const { createChallenge } = await import('./challenges/view.js?v=20261216');
      if (token !== navigation) return;
      controller.openChallenge(createChallenge, next);
    } catch (error) {
      if (token !== navigation) return;
      console.warn('Solo game unavailable', error.message);
      return unavailable(next, 'couldn’t load. Try another game or reload to retry.');
    } finally {
      if (token === navigation) app.removeAttribute('data-loading-challenge');
    }
  } else if (next?.kind === 'solo') {
    controller.openGame(next);
  } else if (next?.kind === 'free-map') {
    controller.openFreeMap({ checker: next.checker });
  }
  if (token !== navigation) return;
  if (page === 'home') {
    if (offlineRoom) notice.querySelector('a')?.focus();
    else if (library) focusLibrary();
    else if (!historyChange && launcher?.isConnected && !launcher.hidden) launcher.focus();
    else if (token > 1) document.getElementById('welcomeTitle').focus({ preventScroll: true });
  }
  else controller.focusPrimary();
}
controller?.setHostNavigationHandler(payload => {
  if (payload.type === 'solo-selection') {
    const selected = Object.values(GAME_ROUTES).find(item => item.kind === 'solo' && item.family === payload.family && (item.family !== 'flag' || item.variant === payload.variant));
    if (selected && route?.slug !== selected.slug) { route = selected; write(selected); }
    return;
  }
  if (payload.type === 'solo-menu') {
    void show(null, {library:true});
    return;
  }
  if (payload.type === 'explore') { void show(GAME_ROUTES.explore); return; }
  if (payload.type === 'invite-url') return url({ ...GAME_ROUTES.multiplayer, room: payload.room }, true);
  if (payload.type === 'multiplayer-room') {
    exit.hidden = false;
    route = { ...GAME_ROUTES.multiplayer, room: payload.room };
    write(route, true);
    return;
  }
  void show(payload.type === 'multiplayer' ? GAME_ROUTES.multiplayer : null);
});
// Reuse the Home illustration and copy in Play Solo. Remove unavailable links
// before wiring filters or keyboard navigation so filtering cannot resurrect them.
const choices = document.querySelector('.game-choices');
for (const game of Object.values(GAME_ROUTES)) {
  if (game.family !== 'challenge') continue;
  const card = home.querySelector('[data-game-link="' + game.slug + '"]');
  if (!card || !choices || !challengeEnabled(game)) { card?.remove(); continue; }
  card.hidden = false;
  const button = document.createElement('button');
  button.type = 'button';
  button.dataset.challengeLink = game.slug;
  const icon = document.createElement('i');
  icon.className = 'choice-icon';
  icon.setAttribute('aria-hidden','true');
  icon.append(card.querySelector('svg').cloneNode(true));
  const name = document.createElement('b'), note = document.createElement('span');
  name.textContent = game.label;
  note.textContent = card.querySelector('p').textContent;
  button.append(icon, name, note);
  button.onclick = () => show(game);
  choices.append(button);
}
// Home cards use the existing navigation lifecycle, including room suspension.
home.querySelectorAll('[data-game-link],[data-quick-game]').forEach(link => {
  link.addEventListener('click', event => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    void show(GAME_ROUTES[link.dataset.gameLink || link.dataset.quickGame]);
  });
});
document.getElementById('welcomeFriends').onclick = document.getElementById('navFriends').onclick = () => show(GAME_ROUTES.multiplayer);
for (const [button, slug] of [['countryModeButton','countries'],['capitalModeButton','capitals']]) {
  document.getElementById(button).addEventListener('click', event => {
    // A user switch updates the shareable URL without clearing the other checker's progress.
    if (!event.isTrusted || route?.kind !== 'free-map' || route.slug === slug) return;
    route = GAME_ROUTES[slug];
    write(route, true);
  });
}
document.getElementById('welcomeSolo').onclick = () => {
  void show(GAME_ROUTES['world-conquest']);
  // All solo games share the same setup screen and controller.
  controller.showGameCatalog();
};
document.getElementById('welcomeExplore').onclick = () => show(GAME_ROUTES.explore);
document.getElementById('appHome').onclick = () => show(null);
document.querySelector('.app-brand').onclick = event => { event.preventDefault(); void show(null); };
exit.onclick = async () => {
  exit.disabled = true;
  try { await window.CountryMemoryMultiplayer.leave(); }
  finally { exit.disabled = false; }
};
// The Home globe is a learning aid. Only an explicit card press marks a country in Explore.
function flagImage(country) {
  const img = new Image(44, 30);
  img.alt = '';
  img.onerror = () => { img.hidden = true; };
  img.src = window.FlagComponent.assetPath(country, {});
  return img;
}
const spot = document.getElementById('spotOpen');
function spotlight(country, focus = false) {
  if (!country) return;
  selected = country;
  spot.querySelector('img').replaceWith(flagImage(country));
  spot.querySelector('strong').textContent = country.canonical_name;
  spot.querySelector('small').textContent = country.capital.map(c => c.name).join(' · ') || country.continent;
  spot.setAttribute('aria-label', 'Explore ' + country.canonical_name + ' on the map');
  spot.parentElement.hidden = false;
  if (focus) {
    globe?.focusCountry(country.country_id);
    setPaused(true);
  }
}
spot.onclick = async () => {
  const value = selected.canonical_name;
  await show(GAME_ROUTES.explore);
  if (route?.kind === 'free-map') {
    window.GameMap.selectRegion('World');
    controller.submitFreeMapGuess({ checker: 'countries', value });
  }
};
document.getElementById('spotNext').onclick = () => {
  const options = countries.filter(country => country !== selected);
  spotlight(options[Math.floor(Math.random() * options.length)], true);
};
function syncGlobe() {
  globe?.setInteractionEnabled(!route && globeVisible && !document.hidden && !document.querySelector('dialog[open]'));
}
function setPaused(value) {
  paused = value;
  globe?.setRotationPaused(value);
  pause.setAttribute('aria-label', value ? 'Resume globe rotation' : 'Pause globe rotation');
  pause.title = pause.getAttribute('aria-label');
  pause.querySelector('path').setAttribute('d', value ? 'M7 5 18 12 7 19Z' : 'M8 6v12m8-12v12');
}
pause.onclick = () => setPaused(!paused);
document.getElementById('globePlus').onclick = () => globe?.zoomIn();
document.getElementById('globeMinus').onclick = () => globe?.zoomOut();
async function startGlobe() {
  globeStarted = true;
  spotlight(countries.find(c => c.iso_code === 'KEN') || countries[0]);
  try {
    const { LocalGlobeAdapter } = await import('./map-adapter.js?v=20261215');
    if (route) { globeStarted = false; return; }
    globe = new LocalGlobeAdapter({ onCountryClick: ({id}) => {
      spotlight(countries.find(c => c.country_id === id), true);
    }});
    await globe.initialize({container:canvas});
    const geometry = await globe.setCountryGeometry(window.COUNTRIES_GEOJSON);
    if (!geometry.ready) throw new Error('No country outlines available');
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const updateMotion = () => { pause.hidden = motion.matches; };
    motion.addEventListener?.('change', updateMotion);
    updateMotion();
    if (paused) spotlight(selected, true);
    if ('IntersectionObserver' in window) {
      const observer = new IntersectionObserver(([entry]) => {
        globeVisible = entry.isIntersecting;
        syncGlobe();
      });
      observer.observe(canvas);
    }
    syncGlobe();
  } catch (error) {
    globe?.destroy();
    globe = null;
    canvas.hidden = pause.hidden = true;
    orbit.classList.add('unavailable');
    console.warn('Home globe unavailable:', error.message);
  }
}

const player = document.getElementById('homePlayer');
const chip = document.getElementById('profileChip');
if (chip && profileDialog) {
  const mapPlayer = document.getElementById('mapPlayer');
  mapPlayer.hidden = false;
  mapPlayer.onclick = () => chip.click();
  player.hidden = false;
  player.onclick = () => { chip.click(); syncGlobe(); };
  profileDialog.addEventListener('close', syncGlobe);
}
function focusLibrary() {
  document.getElementById('gameLibrary').scrollIntoView({block:'start'});
  document.getElementById('libraryTitle').focus({preventScroll:true});
}
document.getElementById('navPlay').onclick = event => {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  focusLibrary();
};
const filters = home.querySelectorAll('[data-filter]');
for (const filter of filters) filter.onclick = () => {
  for (const item of filters) item.setAttribute('aria-pressed', String(item === filter));
  home.querySelector('.practice-links').hidden = !['all','map'].includes(filter.dataset.filter);
  for (const card of home.querySelectorAll('.mission-card[data-game-link]')) {
    card.hidden = filter.dataset.filter !== 'all' && filter.dataset.filter !== card.dataset.category;
  }
};

// Read only the Home summary. Generation, review and storage writes stay in daily.js.
const startDaily = document.getElementById('dailyStart');
let lastProgress;
function refreshDaily(data) {
  if (!data && !daily?.isSessionOnly()) {
    try { data = JSON.parse(localStorage.getItem('cmm.daily.v1')); } catch { /* session only */ }
  }
  lastProgress = data || lastProgress;
  const today = new Date();
  const key = [today.getFullYear(), today.getMonth()+1, today.getDate()].map(n => String(n).padStart(2, '0')).join('-');
  const saved = lastProgress?.answers;
  const answers = lastProgress?.day === key && Array.isArray(saved) && saved.length <= 5 &&
    saved.every(answer => typeof answer === 'boolean') ? saved : [];
  const n = answers.length;
  const streak = Number.isSafeInteger(lastProgress?.streak) ? lastProgress.streak : 1;
  document.getElementById('dailyTitle').textContent = n === 5 ? 'Review Daily Five' : n ? 'Resume Daily Five' : 'Daily Five';
  document.getElementById('dailyCaption').textContent = n === 5
    ? `${answers.filter(Boolean).length}/5 correct · ${streak} day streak`
    : n ? `${n} of 5 answered · Continue today` : '5 questions · A new mix every day';
  document.querySelectorAll('#dailyDots i').forEach((dot, i) => {
    dot.className = i >= n ? '' : answers[i] ? 'hit' : 'miss';
  });
}
document.addEventListener('cmm-daily-progress', event => refreshDaily(event.detail));
window.addEventListener('storage', event => { if (event.key === 'cmm.daily.v1') { lastProgress = null; refreshDaily(); } });
startDaily.onclick = async () => {
  const token = navigation;
  notice.hidden = true;
  startDaily.setAttribute('aria-busy', 'true');
  try {
    daily = await import('./daily.js?v=20261215');
    if (token !== navigation || route || document.querySelector('dialog[open]')) return;
    daily.openDaily();
    syncGlobe();
    document.getElementById('dailyFive')?.addEventListener('close', syncGlobe, {once:true});
  } catch {
    notice.textContent = 'Daily Five couldn’t start. Try a solo game or reload the page.';
    notice.hidden = false;
  } finally { startDaily.removeAttribute('aria-busy'); }
};
document.addEventListener('visibilitychange', () => {
  syncGlobe();
  if (!document.hidden && !route) refreshDaily();
});
window.addEventListener('pagehide', () => window.GameMap.stopVoice());
window.addEventListener('popstate', () => {
  const next = readRoute();
  if (portable && next?.slug === route?.slug) return;
  void show(next, {historyChange:false});
});
if (portable) {
  document.getElementById('welcomeFriends').title = document.getElementById('navFriends').title = 'Opens the online game for private rooms';
  for (const link of home.querySelectorAll('[data-game-link],[data-quick-game]')) link.href = '#' + link.getAttribute('href');
}
// The static recovery panel handles a failed core script or missing country data.
if (controller && countries?.length && window.GameMap) {
  app.dataset.ready = 'true';
  show(readRoute(), { replace:true }).catch(error => {
    console.error('Startup failed', error);
    app.hidden = true;
    document.getElementById('startupError').hidden = false;
  });
}

// Keep secondary controls out of the way until requested on compact screens.
const toolsButton = document.getElementById('mapTools');
const toolsOpen = () => toolsButton.getAttribute('aria-expanded') === 'true';
toolsButton.onclick = () => toolsButton.setAttribute('aria-expanded', String(!toolsOpen()));
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && toolsOpen() && !document.querySelector('dialog[open]')) {
    toolsButton.setAttribute('aria-expanded','false');
    toolsButton.focus();
  }
});
document.addEventListener('click', event => {
  if (!toolsOpen() || event.target.closest('#mapTools,.zoom-controls,.legend-panel')) return;
  toolsButton.setAttribute('aria-expanded','false');
  if (event.target.closest('#continentButtons,#resetButton,#revealButton')) toolsButton.focus();
});
