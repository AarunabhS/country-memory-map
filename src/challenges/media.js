// Mount one question's media only. A failed or slow asset reveals the same
// descriptive clue without changing the question, score or number of lives.
function describe(container, clue) {
  const details = document.createElement('details');
  const summary = document.createElement('summary');
  summary.textContent = 'Text clue';
  const content = document.createElement('p');
  content.textContent = clue;
  details.append(summary,content);
  container.replaceChildren(details);
}

function external(href, label) {
  const link = document.createElement('a');
  link.href = href;
  link.textContent = label;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  return link;
}

function mount({visual,clues}, clue, load) {
  const signal = new AbortController();
  let timer, disposed = false, release;
  let cleanup;
  const ready = new Promise(resolve => {
    release = resolve;
    const done = success => {
      if (disposed || signal.signal.aborted) return;
      clearTimeout(timer);
      if (!success) {
        signal.abort();
        cleanup?.();
        cleanup = null;
        visual.replaceChildren();
        clues.textContent = 'Visual unavailable. ' + clue;
      } else describe(clues,clue);
      resolve(success);
    };
    timer = setTimeout(() => done(false),4500);
    try { cleanup = load(done,signal.signal); }
    catch { done(false); }
  });
  return {
    ready,
    destroy() {
      if (disposed) return;
      disposed = true;
      signal.abort();
      clearTimeout(timer);
      cleanup?.();
      release(false);
    },
  };
}

function loadImage(frame, img, nodes, clue) {
  return mount(nodes,clue,(done,signal) => {
    const loaded = () => done(img.naturalWidth > 0);
    if (!img.complete) {
      img.addEventListener('load',loaded,{once:true,signal});
      img.addEventListener('error',()=>done(false),{once:true,signal});
    }
    nodes.visual.replaceChildren(frame);
    if (img.complete) loaded();
    return () => { img.removeAttribute('src'); };
  });
}

export function photoMedia(nodes, photo) {
  const img = new Image();
  img.alt = 'Landmark to identify. A text clue is available.';
  img.className = 'landmark-photo';
  img.decoding = 'async';
  img.src = window.CMM_LANDMARKS?.[photo.file] || 'public/landmarks/' + photo.file;
  const media = loadImage(img,img,nodes,photo.clue);
  const note = photo.credit + ' · ' + photo.licence;
  nodes.credit.textContent = note;
  // A cancelled image may finish after the next question has reused the slot.
  const owner = nodes.credit.firstChild;
  media.ready.then(ok => { if (!ok && nodes.credit.firstChild === owner) nodes.credit.textContent = ''; });
  media.reveal = () => {
    if (img.isConnected) {
      nodes.credit.replaceChildren(photo.credit + ' · ', external(photo.terms,photo.licence),external(photo.source,'Photo source'));
    }
  };
  return media;
}

export function flagMedia(nodes, country, clue) {
  const frame = window.FlagComponent.create(country,{size:'hero',alt:'Flag to identify. A text clue is available.'});
  return loadImage(frame,window.FlagComponent.image(frame),nodes,clue);
}

export function locationMedia(nodes, site) {
  return mount(nodes,site.clue,(done,signal)=>{
    const wrapper = document.createElement('div'), canvas = document.createElement('canvas');
    wrapper.className = 'location-orb';
    // The graphic and target ring are purely visual. The player can inspect
    // the equivalent geographic clue without an identifying map label.
    canvas.setAttribute('aria-hidden','true');
    wrapper.append(canvas);
    nodes.visual.replaceChildren(wrapper);
    let map, frame;
    async function render() {
      const { LocalGlobeAdapter } = await import('../map-adapter.js?v=20261216');
      if (signal.aborted) return;
      map = new LocalGlobeAdapter();
      map.setRotationPaused(true);
      await map.initialize({container:canvas});
      if (signal.aborted) return;
      map.setInteractionEnabled(false);
      const status = await map.setCountryGeometry(window.COUNTRIES_GEOJSON);
      if (signal.aborted) return;
      if (!status.ready || !map.focusCountry(site.target,site.point) || !map.setCountryState(site.target,'selected')) return done(false);
      wrapper.classList.add('located');
      if (wrapper.closest('[data-challenge="globe-drop"]')) enableZoom(wrapper,canvas,map,signal);
      // No game input until the camera and marker are painted.
      frame = requestAnimationFrame(()=> {
        if (signal.aborted) return;
        frame = requestAnimationFrame(()=>done(canvas.clientWidth > 0 && canvas.clientHeight > 0));
      });
      canvas.addEventListener('contextlost',()=>{
        if (!signal.aborted) done(false);
      },{once:true,signal});
    }
    render().catch(()=>done(false));
    return () => {
      if (frame) cancelAnimationFrame(frame);
      map?.destroy();
    };
  });
}

// Keep the question's target fixed. Only the projection scale can change.
function enableZoom(wrapper,canvas,map,signal) {
  const controls = document.createElement('div');
  controls.className = 'drop-zoom';
  controls.innerHTML = '<button type="button" aria-label="Zoom out">−</button>'+
    '<button type="button" aria-label="Reset globe zoom">100%</button>'+
    '<button type="button" aria-label="Zoom in">+</button>';
  wrapper.after(controls);
  const [minus,reset,plus] = controls.children;
  let scale = 1, frame, drag;
  function zoom(value) {
    scale = Math.max(.8,Math.min(5,value));
    if (frame) return;
    frame = requestAnimationFrame(()=>{
      frame = null;
      map.setZoom(1.04*scale,5.2);
      reset.textContent = Math.round(scale*100)+'%';
      reset.setAttribute('aria-label','Reset globe zoom, now '+reset.textContent);
      minus.disabled = scale === .8;
      plus.disabled = scale === 5;
    });
  }
  minus.onclick = () => zoom(scale/1.25);
  reset.onclick = () => zoom(1);
  plus.onclick = () => zoom(scale*1.25);
  canvas.addEventListener('wheel',event=>{
    if (event.ctrlKey || event.metaKey || !event.deltaY) return;
    event.preventDefault();
    const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 200 : 1);
    zoom(scale*Math.exp(-Math.max(-200,Math.min(200,delta))*.002));
  },{passive:false,signal});
  canvas.addEventListener('pointerdown',event=>{
    if (!event.isPrimary || event.button !== 0) return;
    canvas.setPointerCapture(event.pointerId);
    drag = {id:event.pointerId,y:event.clientY,scale};
  },{signal});
  canvas.addEventListener('pointermove',event=>{
    if (drag?.id === event.pointerId) zoom(drag.scale*Math.exp((drag.y-event.clientY)/100));
  },{signal});
  canvas.addEventListener('lostpointercapture',()=>{ drag = null; },{signal});
  signal.addEventListener('abort',()=>{ cancelAnimationFrame(frame); controls.remove(); },{once:true});
}
