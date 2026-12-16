import { games, baseline, preferences } from './settings.mjs';
import { GAME_ROUTES } from './game-routes.js?v=20261215';
import { verifiedBorders } from './challenges/geography.js';

const labels = {variant:'Format',region:'Continent',difficulty:'Difficulty',questionTime:'Seconds per question',questionCount:'Round length',count:'Round length',pace:'Pace'};
const display = {sudden:'Sudden Death',practice:'Practice · no timer',timed:'Timed'};
export function editor(form,{countries,read,save,initial,owner=false}) {
  const select = form.elements.game, fields = form.querySelector('.preferences-fields');
  const message = form.querySelector('[role=status]');
  const borders = verifiedBorders(countries);
  const list = [...countries].sort((a,b)=>a.canonical_name.localeCompare(b.canonical_name,'en'));
  select.replaceChildren(...Object.keys(games).map(slug=>new Option(GAME_ROUTES[slug].label,slug)));
  if (Object.hasOwn(games,initial)) select.value = initial;
  function sync() {
    const {variant,region,seconds,pace,questionCount} = form.elements;
    if (region) region.parentElement.hidden = variant.value !== 'continent';
    if (questionCount) questionCount.parentElement.hidden = variant?.value === 'blitz';
    if (seconds) seconds.disabled = seconds.parentElement.hidden = pace.value !== 'timed';
    const note = form.querySelector('.timer-note');
    if (note) note.hidden = !form.elements.questionTime || [10,15,20,30].includes(Number(form.elements.questionTime.value));
  }
  function render() {
    const slug = select.value, values = {...baseline(slug),...read(slug)};
    fields.replaceChildren();
    for (const [key,rule] of Object.entries(games[slug])) {
      const label = document.createElement('label');
      const border = slug === 'border-rush';
      label.textContent = labels[key] || (key === 'anchor' ? border ? 'Target country' : 'First country'
        : border ? 'Seconds per round' : slug === 'atlas-chain' ? 'Seconds per link' : 'Seconds per question');
      const input = document.createElement(typeof rule === 'number' ? 'input' : 'select');
      input.name = key;
      if (key === 'anchor') {
        for (const c of list) if (!border || borders.has(c.country_id)) input.add(new Option(c.canonical_name,c.iso_code));
      } else if (Array.isArray(rule)) {
        for (const item of rule) input.add(new Option(typeof item === 'number' ? item+' questions' :
          display[item] || item[0].toUpperCase()+item.slice(1),item));
      } else {
        Object.assign(input,{type:'number',min:5,max:120,required:true,inputMode:'numeric'});
        label.append(' (5–120)');
      }
      input.value = values[key];
      if (!input.value) input.selectedIndex = 0;
      label.append(input);
      fields.append(label);
    }
    sync();
  }
  form.oninput = () => { message.textContent = ''; sync(); };
  form.onchange = event => event.target === select ? render() : sync();
  async function commit(reset) {
    const slug = select.value, values = {};
    if (!reset) for (const [key,defaultValue] of Object.entries(baseline(slug))) {
      const input = form.elements[key];
      if (!input.disabled) values[key] = typeof defaultValue === 'number' ? Number(input.value) : input.value;
    }
    const controls = [...form.elements].filter(el=>!el.disabled);
    controls.forEach(el=>el.disabled=true);
    try {
      const persisted = await save(slug,values);
      message.textContent = !persisted ? 'Storage unavailable. Changes last for this visit.' :
        GAME_ROUTES[slug].label + (reset ? ' defaults restored.' : owner ? ' defaults published.' : ' settings saved on this device.');
    } catch (error) { message.textContent = error.message; return; }
    finally { controls.forEach(el=>el.disabled=false); }
    render();
  }
  form.onsubmit = event => { event.preventDefault(); void commit(false); };
  form.querySelector('[data-reset]').onclick = () => void commit(true);
  message.textContent = '';
  render();
}

export function installPreferences({app,players,storage,countries,refresh}) {
  const prefs = preferences(storage);
  const trigger = document.getElementById('playerDefaults');
  if (players && trigger) {
    const dialog = document.createElement('dialog');
    dialog.className = 'profile-dialog preferences';
    dialog.setAttribute('aria-labelledby','preferencesTitle');
    dialog.innerHTML = `<div class="profile-dialog-content">
      <div class="profile-dialog-header"><h2 id="preferencesTitle">Game settings</h2>
      <button type="button" aria-label="Close game settings" class="profile-icon-button">×</button></div>
      <p class="profile-muted"></p>
      <form><label>Game<select name="game"></select></label><div class="preferences-fields"></div>
      <p class="timer-note" hidden>For Challenge Friends, choose 10, 15, 20 or 30 seconds. Other timers are solo only.</p>
      <p class="profile-muted">You can still change the setup before each round. Daily Five and rooms keep their own rules.</p>
      <div class="profile-actions"><button class="primary-button">Save settings</button>
      <button type="button" data-reset>Use site defaults</button></div><p role="status"></p></form></div>`;
    app.append(dialog);
    trigger.hidden = false;
    dialog.querySelector('button').onclick = () => dialog.close();
    document.getElementById('profileDialog').addEventListener('close',()=>dialog.close());
    trigger.onclick = () => {
      const player = players.active;
      if (!player) return;
      dialog.querySelector('p').textContent = 'Defaults for '+player.nickname+' in this browser. Save each game separately.';
      editor(dialog.querySelector('form'),{countries,initial:app.dataset.challenge || new URLSearchParams(location.protocol === 'file:' ? location.hash.slice(1) : location.search).get('game'),
        read:slug=>prefs.get(player.id,slug),
        save(slug,values) {
          if (players.active?.id !== player.id) throw Error('Reopen settings for the current player.');
          const persisted = prefs.save(player.id,slug,values);
          refresh(slug);
          return persisted;
        }});
      dialog.showModal();
      dialog.querySelector('.profile-dialog-content').scrollTop = 0;
    };
  }
  if (location.protocol !== 'file:' && window.FRIENDS_API) {
    fetch(window.FRIENDS_API+'/settings',{credentials:'omit',signal:AbortSignal.timeout?.(4000)})
      .then(response=>response.ok ? response.json() : null)
      .then(data=>{ if (data?.defaults) { prefs.publish(data.defaults); refresh(null,true); } })
      .catch(()=>{}); // A slow or absent service never blocks local play.
  }
  return slug=>prefs.get(players?.active?.id,slug);
}
