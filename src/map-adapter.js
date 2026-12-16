import { geometryTo3dPieces, getRenderableCountryFeatures } from "./country-geometry.js";

const GOOGLE_SCRIPT_ID = "country-memory-map-google-maps";
const GOOGLE_CALLBACK_NAME = "__countryMemoryMapGoogleReady";
const GOOGLE_RENDERER_TIMEOUT_MS = 25000;
const LOCAL_RENDER_LIMIT = 1200;
const LOCAL_CONSTRAINED_RENDER_LIMIT = 820;
const LOCAL_FRAME_INTERVAL_MS = 50;
const LOCAL_CONSTRAINED_FRAME_INTERVAL_MS = 66;
let googleMapsPromise;

export function getLocalRenderProfile({ coarsePointer = false, saveData = false, deviceMemory, hardwareConcurrency } = {}) {
  const constrained = coarsePointer || saveData || (Number.isFinite(deviceMemory) && deviceMemory <= 4)
    || (Number.isFinite(hardwareConcurrency) && hardwareConcurrency <= 4);
  return Object.freeze({
    renderLimit: constrained ? LOCAL_CONSTRAINED_RENDER_LIMIT : LOCAL_RENDER_LIMIT,
    frameInterval: constrained ? LOCAL_CONSTRAINED_FRAME_INTERVAL_MS : LOCAL_FRAME_INTERVAL_MS,
  });
}

function withTimeout(promise, message, timeoutMs = GOOGLE_RENDERER_TIMEOUT_MS) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = window.setTimeout(() => reject(new Error(message)), timeoutMs);
  });
  return Promise.race([promise, timeout]).finally(() => window.clearTimeout(timer));
}

function loadGoogleMaps(apiKey) {
  if (globalThis.google?.maps?.importLibrary) return Promise.resolve(globalThis.google.maps);
  if (googleMapsPromise) return googleMapsPromise;

  googleMapsPromise = new Promise((resolve, reject) => {
    const existing = document.getElementById(GOOGLE_SCRIPT_ID);
    if (existing) {
      if (globalThis.google?.maps?.importLibrary) {
        resolve(globalThis.google.maps);
        return;
      }
      existing.addEventListener("load", () => {
        if (globalThis.google?.maps?.importLibrary) resolve(globalThis.google.maps);
        else reject(new Error("Google Maps loaded without importLibrary."));
      }, { once: true });
      existing.addEventListener("error", () => reject(new Error("Google Maps failed to load.")), { once: true });
      return;
    }

    const script = document.createElement("script");
    const cleanup = () => {
      try { delete globalThis[GOOGLE_CALLBACK_NAME]; } catch {}
    };
    globalThis[GOOGLE_CALLBACK_NAME] = () => {
      cleanup();
      if (globalThis.google?.maps?.importLibrary) resolve(globalThis.google.maps);
      else reject(new Error("Google Maps loaded without importLibrary."));
    };
    script.id = GOOGLE_SCRIPT_ID;
    script.async = true;
    script.defer = true;
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(apiKey)}&v=weekly&loading=async&libraries=maps3d&callback=${GOOGLE_CALLBACK_NAME}`;
    script.addEventListener("error", () => {
      cleanup();
      reject(new Error("Google Maps request was blocked or failed."));
    }, { once: true });
    document.head.appendChild(script);
  });

  return googleMapsPromise;
}

export class MapAdapter {
  constructor({ onStatus } = {}) {
    this.onStatus = onStatus || (() => {});
    this.map = null;
    this.container = null;
  }

  async initialize() {
    throw new Error("MapAdapter.initialize must be implemented by a renderer.");
  }

  destroy() {
    this.map?.remove?.();
    this.map = null;
    this.container = null;
  }

  focusWorld() {}
  focusCountry() {}
  zoomIn() {}
  zoomOut() {}
  resetCamera() {}
  setInteractionEnabled() {}
  setCountryState() {}
  clearCountryState() {}
  clearAllCountryStates() {}
  setCountryGeometry() {}
  setBordersVisible() {}
  onCountryClick() {}
  getCameraState() { return null; }
}

export class LegacyMapAdapter extends MapAdapter {
  constructor(options = {}) {
    super(options);
    this.kind = "legacy";
    this.reason = options.reason || "legacy bridge";
  }

  async initialize({ container } = {}) {
    this.container = container || null;
    this.onStatus({ type: "ready", renderer: "legacy", reason: this.reason });
    return { renderer: "legacy", ready: true };
  }

  resetCamera() {
    this.onStatus({ type: "reset" });
  }
}

// Precompute the unit sphere once. Each frame only needs a camera rotation,
// with no per-pixel texture lookup or country-ID bitmap.
function sphereRing(points) {
  const vertices = new Float32Array(points.length * 3);
  points.forEach(({ lat, lng }, index) => {
    const phi = lat * Math.PI / 180;
    const theta = lng * Math.PI / 180;
    vertices[index * 3] = Math.cos(phi) * Math.sin(theta);
    vertices[index * 3 + 1] = Math.sin(phi);
    vertices[index * 3 + 2] = Math.cos(phi) * Math.cos(theta);
  });
  return vertices;
}

function traceRing(ctx, vertices, { sine, cosine, tilt, north }, closed = true) {
  let first = -1;
  let px, py, pz, exit;
  // Start closed rings on the near hemisphere so each exit has a matching
  // re-entry. Join them along the limb, never straight across the ocean.
  const stride = vertices.length - 3;
  let end = stride;
  for (let step = 0; step <= end; step += 3) {
    const i = step > stride ? step - stride : step;
    const forward = vertices[i] * sine + vertices[i + 2] * cosine;
    const depth = forward * north + vertices[i + 1] * tilt;
    if (first < 0 && depth < 0 && closed) continue;
    const x = vertices[i] * cosine - vertices[i + 2] * sine;
    const y = forward * tilt - vertices[i + 1] * north;
    if (first < 0) {
      first = i;
      if (closed) end += first;
      if (depth >= 0) ctx.moveTo(x, y);
    } else {
      if ((depth >= 0) !== (pz >= 0)) {
        const t = pz / (pz - depth);
        const angle = Math.atan2(py + t * (y - py), px + t * (x - px));
        if (depth < 0) {
          ctx.lineTo(Math.cos(angle), Math.sin(angle));
          exit = angle;
        } else if (closed) {
          ctx.arc(0, 0, 1, exit, angle, Math.sin(angle - exit) < 0);
        } else {
          ctx.moveTo(Math.cos(angle), Math.sin(angle));
        }
      }
      if (depth >= 0) ctx.lineTo(x, y);
    }
    px = x;
    py = y;
    pz = depth;
  }
  if (closed && first >= 0) ctx.closePath();
  return first >= 0;
}

function traceCountry(context, record, camera) {
  context.beginPath();
  let visible = false;
  for (const ring of record.rings) {
    if (traceRing(context, ring, camera)) visible = true;
  }
  return visible;
}

const grid = [];
for (let lat = -60; lat <= 60; lat += 30) {
  grid.push(sphereRing(Array.from({ length: 181 }, (_, i) => ({ lat, lng: i * 2 - 180 }))));
}
for (let lng = -180; lng < 180; lng += 30) {
  grid.push(sphereRing(Array.from({ length: 91 }, (_, i) => ({ lat: i * 2 - 90, lng }))));
}

function localStateStyle(state = "normal") {
  if (state === "selected") return { fill: "#75b7cc", stroke: "#dffaff", lineWidth: 2.4 };
  if (state === "correct") return { fill: "#43b985", stroke: "#dcffed", lineWidth: 2.6 };
  if (state === "incorrect") return { fill: "#cf6270", stroke: "#ffe4e7", lineWidth: 2.6 };
  return { fill: "#77c9ae", stroke: "#224b4b", lineWidth: 1.4 };
}

export class LocalGlobeAdapter extends MapAdapter {
  constructor({ onStatus, onCountryClick } = {}) {
    super({ onStatus });
    this.kind = "local-globe";
    this.onCountryClick = onCountryClick || (() => {});
    this.context = null;
    this.countries = new Map();
    this.rotation = 0.54;
    this.zoom = 1;
    this.latitude = 0.14;
    this.interactionEnabled = true;
    this.bordersVisible = true;
    this.animationFrame = null;
    this.interactionFrame = null;
    this.lastFrameAt = 0;
    this.drag = null;
    this.resizeObserver = null;
    this.abortController = null;
    this.reducedMotion = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)") || null;
    this.motionChangeHandler = null;
    this.renderProfile = getLocalRenderProfile({
      coarsePointer: Boolean(globalThis.matchMedia?.("(pointer: coarse)")?.matches),
      saveData: Boolean(globalThis.navigator?.connection?.saveData),
      deviceMemory: Number(globalThis.navigator?.deviceMemory),
      hardwareConcurrency: Number(globalThis.navigator?.hardwareConcurrency),
    });
  }

  async initialize({ container, onCountryClick } = {}) {
    if (!container?.getContext) throw new Error("The local globe canvas is unavailable.");
    if (onCountryClick) this.onCountryClick = onCountryClick;
    this.container = container;
    this.context = container.getContext("2d", { alpha: true });
    if (!this.context) throw new Error("The local globe canvas could not create a drawing context.");

    this.abortController = new AbortController();
    this.bindInteractions(this.abortController.signal);
    if (typeof ResizeObserver === "function") {
      this.resizeObserver = new ResizeObserver(() => this.resize());
      this.resizeObserver.observe(container);
    }
    this.resize();
    this.startAnimation();
    this.onStatus({ type: "ready", renderer: this.kind });
    return { renderer: this.kind, ready: true };
  }

  async setCountryGeometry(data) {
    const countries = getRenderableCountryFeatures(data);
    if (!countries.length) return { count: 0, ready: false };
    this.countries.clear();
    countries.forEach((country, index) => {
      const pieces = geometryTo3dPieces(country.geometry, { maxPoints: 4000, maxPieces: 30 });
      if (!pieces.length) return;
      const rings = pieces.flatMap(piece => [piece.outer, ...piece.holes]).filter(ring => ring.length).map(sphereRing);
      this.countries.set(country.id, { ...country, rings, colorCode: index + 1, state: "normal" });
    });
    this.render();
    this.onStatus({ type: "geometry-ready", renderer: this.kind, count: this.countries.size });
    return { count: this.countries.size, ready: this.countries.size > 0 };
  }

  countryStyle(record) {
    const style = localStateStyle(record.state);
    const land = ["#84d6af", "#71c7ad", "#a3e1ae", "#55bfa6", "#b2df94", "#83d1ba"];
    if (record.state === "normal") style.fill = land[record.colorCode % land.length];
    return style;
  }

  resize() {
    if (!this.container || !this.context) return;
    const bounds = this.container.getBoundingClientRect();
    const available = Math.min(bounds.width || 420, bounds.height || bounds.width || 420);
    const scale = Math.min(2.5, Math.max(1.5, globalThis.devicePixelRatio || 1));
    const size = Math.max(220, Math.min(this.renderProfile.renderLimit, Math.round(available * scale)));
    if (this.radius && this.container.width === size && this.container.height === size) return;
    this.container.width = size;
    this.container.height = size;
    this.buildLookup(size);
    this.render();
  }

  buildLookup(size) {
    this.radius = size * 0.48 * this.zoom;
  }

  render() {
    const ctx = this.context;
    if (!ctx || !this.radius) return;
    const size = this.container.width;
    const camera = {
      sine: Math.sin(this.rotation), cosine: Math.cos(this.rotation),
      tilt: Math.sin(this.latitude), north: Math.cos(this.latitude),
    };
    this.camera = camera;
    ctx.clearRect(0, 0, size, size);
    ctx.save();
    ctx.translate(size / 2, size / 2);
    ctx.scale(this.radius, this.radius);
    ctx.beginPath();
    ctx.arc(0, 0, 1, 0, Math.PI * 2);
    ctx.clip();
    const ocean = ctx.createLinearGradient(-0.6, -0.9, 0.7, 0.85);
    ocean.addColorStop(0, "#287d94");
    ocean.addColorStop(0.5, "#124963");
    ocean.addColorStop(1, "#051c36");
    ctx.fillStyle = ocean;
    ctx.fillRect(-1, -1, 2, 2);
    ctx.beginPath();
    for (const line of grid) traceRing(ctx, line, camera, false);
    ctx.strokeStyle = "rgba(177,239,255,0.18)";
    ctx.lineWidth = 0.0025;
    ctx.stroke();
    ctx.lineJoin = "round";
    for (const country of this.countries.values()) {
      if (!traceCountry(ctx, country, camera)) continue;
      const style = this.countryStyle(country);
      ctx.fillStyle = style.fill;
      ctx.fill("evenodd");
      if (this.bordersVisible) {
        ctx.lineWidth = style.lineWidth * 0.0028;
        ctx.strokeStyle = style.stroke;
        ctx.stroke();
      }
    }
    const light = ctx.createRadialGradient(-0.36, -0.44, 0, -0.15, -0.2, 1.2);
    light.addColorStop(0, "rgba(220,255,232,0.22)");
    light.addColorStop(0.55, "rgba(3,24,42,0)");
    light.addColorStop(1, "rgba(0,14,33,0.78)");
    ctx.fillStyle = light;
    ctx.fillRect(-1, -1, 2, 2);
    const rim = ctx.createRadialGradient(0, 0, 0.88, 0, 0, 1);
    rim.addColorStop(0, "rgba(100,225,255,0)");
    rim.addColorStop(0.9, "rgba(100,225,255,0.18)");
    rim.addColorStop(1, "rgba(192,248,255,0.87)");
    ctx.fillStyle = rim;
    ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();
  }

  setRotationPaused(paused) {
    this.rotationPaused = Boolean(paused);
    if (!this.rotationPaused) return this.startAnimation();
    if (this.animationFrame !== null) cancelAnimationFrame(this.animationFrame);
    this.animationFrame = null;
  }

  startAnimation() {
    if (this.rotationPaused) return;
    if (this.animationFrame !== null || !this.interactionEnabled || this.reducedMotion?.matches) return;
    const animate = (timestamp) => {
      if (!this.interactionEnabled || this.reducedMotion?.matches) {
        this.animationFrame = null;
        return;
      }
      if (!document.hidden && timestamp - this.lastFrameAt >= this.renderProfile.frameInterval) {
        const elapsed = this.lastFrameAt ? Math.min(100, timestamp - this.lastFrameAt) : this.renderProfile.frameInterval;
        if (!this.drag) this.rotation += elapsed * 0.000045;
        this.render();
        this.lastFrameAt = timestamp;
      }
      this.animationFrame = requestAnimationFrame(animate);
    };
    this.animationFrame = requestAnimationFrame(animate);
  }

  requestInteractionRender() {
    if (this.interactionFrame !== null) return;
    this.interactionFrame = requestAnimationFrame(() => {
      this.interactionFrame = null;
      this.render();
    });
  }

  bindInteractions(signal) {
    const canvas = this.container;
    canvas.addEventListener("pointerdown", (event) => {
      if (!this.interactionEnabled) return;
      this.drag = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, rotation: this.rotation, moved: false };
      canvas.classList.add("is-dragging");
      canvas.setPointerCapture?.(event.pointerId);
    }, { signal });
    canvas.addEventListener("pointermove", (event) => {
      if (!this.drag || this.drag.pointerId !== event.pointerId) return;
      const difference = event.clientX - this.drag.x;
      this.drag.moved = this.drag.moved || Math.hypot(difference, event.clientY - this.drag.y) > 5;
      this.rotation = this.drag.rotation - difference * 0.006;
      this.requestInteractionRender();
    }, { signal });
    const endDrag = (event) => {
      if (!this.drag || this.drag.pointerId !== event.pointerId) return;
      const click = event.type === "pointerup" && !this.drag.moved && this.interactionEnabled;
      this.drag = null;
      canvas.classList.remove("is-dragging");
      if (click) this.selectAt(event.clientX, event.clientY);
    };
    canvas.addEventListener("pointerup", endDrag, { signal });
    canvas.addEventListener("pointercancel", endDrag, { signal });
    canvas.addEventListener("wheel", (event) => {
      if (!this.interactionEnabled || document.activeElement !== canvas || event.ctrlKey) return;
      event.preventDefault();
      this.setZoom(this.zoom + (event.deltaY < 0 ? 0.05 : -0.05));
    }, { passive: false, signal });
    canvas.addEventListener("keydown", (event) => {
      if (!this.interactionEnabled) return;
      if (event.key === "Enter") {
        event.preventDefault();
        const box = canvas.getBoundingClientRect();
        this.selectAt(box.left + box.width / 2, box.top + box.height / 2);
      } else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        event.preventDefault();
        this.rotation += event.key === "ArrowLeft" ? -0.16 : 0.16;
        this.render();
      } else if (event.key === "+" || event.key === "=") {
        event.preventDefault();
        this.zoomIn();
      } else if (event.key === "-" || event.key === "_") {
        event.preventDefault();
        this.zoomOut();
      } else if (event.key === "Home") {
        event.preventDefault();
        this.resetCamera();
      }
    }, { signal });
    this.motionChangeHandler = () => {
      if (this.reducedMotion.matches && this.animationFrame !== null) {
        cancelAnimationFrame(this.animationFrame);
        this.animationFrame = null;
        this.render();
      } else {
        this.startAnimation();
      }
    };
    if (this.reducedMotion?.addEventListener) {
      this.reducedMotion.addEventListener("change", this.motionChangeHandler);
    } else {
      this.reducedMotion?.addListener?.(this.motionChangeHandler);
    }
  }

  selectAt(clientX, clientY) {
    if (!this.camera || !this.container || !this.context) return false;
    const bounds = this.container.getBoundingClientRect();
    const x = ((clientX - bounds.left) / bounds.width - 0.5) * this.container.width / this.radius;
    const y = ((clientY - bounds.top) / bounds.height - 0.5) * this.container.height / this.radius;
    if (!(x * x + y * y <= 1)) return false;
    // Use the same geometry and camera as the frame that was actually shown.
    const country = [...this.countries.values()].reverse().find(record =>
      traceCountry(this.context, record, this.camera) && this.context.isPointInPath(x, y, "evenodd"));
    if (!country) return false;
    this.onCountryClick({ id: country.id, name: country.name, feature: country.feature, position: null });
    return true;
  }

  setZoom(value, maximum = 1.04) {
    const next = Math.max(0.82, Math.min(maximum, value));
    if (next === this.zoom) return;
    this.zoom = next;
    this.buildLookup(this.container.width);
    this.render();
  }

  zoomIn() {
    this.setZoom(this.zoom + 0.06);
  }

  zoomOut() {
    this.setZoom(this.zoom - 0.06);
  }

  resetCamera() {
    this.rotation = 0.54;
    this.latitude = 0.14;
    this.zoom = 1;
    this.buildLookup(this.container.width);
    this.render();
    this.onStatus({ type: "reset", renderer: this.kind });
  }

  focusCountry(id, point) {
    const record = this.countries.get(id);
    if (!record || !this.container) return false;
    const properties = record.feature?.properties || {};
    // Home retains its original cartographic label and tilt limit. A location
    // question supplies a reviewed GeoJSON [longitude, latitude] pair instead.
    if (point !== undefined && (!Array.isArray(point) || point.length !== 2)) return false;
    const [longitude,latitude] = point ?? [Number(properties.LABEL_X),Number(properties.LABEL_Y)];
    if (!Number.isFinite(longitude) || !Number.isFinite(latitude) ||
        Math.abs(longitude) > 180 || Math.abs(latitude) > 90) return false;
    this.rotation = longitude * Math.PI / 180;
    this.latitude = point ? latitude * Math.PI / 180 : Math.max(-1.2, Math.min(1.2, latitude * Math.PI / 180));
    this.zoom = 1.04;
    this.buildLookup(this.container.width);
    this.render();
    this.onStatus({ type: "focus-country", renderer: this.kind, id });
    return true;
  }

  setInteractionEnabled(enabled) {
    this.interactionEnabled = Boolean(enabled);
    if (this.container) {
      this.container.toggleAttribute("aria-disabled", !this.interactionEnabled);
      this.container.tabIndex = this.interactionEnabled ? 0 : -1;
    }
    if (this.interactionEnabled) this.startAnimation();
    else if (this.animationFrame !== null) {
      cancelAnimationFrame(this.animationFrame);
      this.animationFrame = null;
    }
  }

  setCountryState(id, state = "normal") {
    const record = this.countries.get(id);
    if (!record) return false;
    record.state = state;
    this.render();
    return true;
  }

  clearCountryState(id) {
    const record = this.countries.get(id);
    if (!record) return false;
    record.state = "normal";
    this.render();
    return true;
  }

  clearAllCountryStates() {
    this.countries.forEach((record) => { record.state = "normal"; });
    this.render();
  }

  setBordersVisible(visible) {
    this.bordersVisible = Boolean(visible);
    this.render();
  }

  getCameraState() {
    return { rotation: this.rotation, latitude: this.latitude, zoom: this.zoom };
  }

  destroy() {
    if (this.animationFrame !== null) cancelAnimationFrame(this.animationFrame);
    if (this.interactionFrame !== null) cancelAnimationFrame(this.interactionFrame);
    this.abortController?.abort();
    this.resizeObserver?.disconnect();
    if (this.motionChangeHandler && this.reducedMotion?.removeEventListener) {
      this.reducedMotion.removeEventListener("change", this.motionChangeHandler);
    } else if (this.motionChangeHandler) {
      this.reducedMotion?.removeListener?.(this.motionChangeHandler);
    }
    this.context?.clearRect?.(0, 0, this.container?.width || 0, this.container?.height || 0);
    this.animationFrame = null;
    this.interactionFrame = null;
    this.abortController = null;
    this.resizeObserver = null;
    this.motionChangeHandler = null;
    this.camera = null;
    this.countries.clear();
    super.destroy();
  }
}

const POLYGON_STYLES = Object.freeze({
  normal: Object.freeze({ strokeColor: "rgba(229, 246, 255, .78)", strokeWidth: 1.35, fillColor: "rgba(49, 150, 255, .025)" }),
  selected: Object.freeze({ strokeColor: "rgba(228, 255, 248, .98)", strokeWidth: 3.5, fillColor: "rgba(55, 214, 154, .26)" }),
  correct: Object.freeze({ strokeColor: "rgba(184, 255, 213, 1)", strokeWidth: 4, fillColor: "rgba(34, 199, 121, .48)" }),
  incorrect: Object.freeze({ strokeColor: "rgba(255, 210, 210, 1)", strokeWidth: 3.5, fillColor: "rgba(232, 93, 106, .48)" }),
});

export class Google3DAdapter extends MapAdapter {
  constructor({ apiKey, onStatus, onCountryClick } = {}) {
    super({ onStatus });
    this.kind = "google3d";
    this.apiKey = apiKey;
    this.onCountryClick = onCountryClick || (() => {});
    this.Polygon3DInteractiveElement = null;
    this.countryOverlays = new Map();
    this.geometryReady = false;
    this.viewportRangeFactor = 1;
    this.resizeFrame = null;
    this.resizeObserver = null;
    this.defaultCamera = {
      center: { lat: 18, lng: 38, altitude: 0 },
      range: 10500000,
      heading: 0,
      tilt: 18,
      roll: 0,
      mode: "SATELLITE",
    };
  }

  async initialize({ container, onCountryClick } = {}) {
    if (!this.apiKey) throw new Error("A restricted Google Maps key is required for the 3D renderer.");
    if (!container) throw new Error("The 3D globe mount is unavailable.");
    if (onCountryClick) this.onCountryClick = onCountryClick;

    this.container = container;
    this.onStatus({ type: "loading", renderer: "google3d" });
    const maps = await withTimeout(
      loadGoogleMaps(this.apiKey),
      "Google Maps did not finish loading before the preview fallback timeout.",
    );
    const { Map3DElement, Polygon3DInteractiveElement } = await withTimeout(
      maps.importLibrary("maps3d"),
      "The Google 3D Maps library did not become available before the preview fallback timeout.",
    );
    if (!Map3DElement || !Polygon3DInteractiveElement) throw new Error("The maps3d library is unavailable for this key.");
    this.Polygon3DInteractiveElement = Polygon3DInteractiveElement;

    const map = new Map3DElement({
      ...this.defaultCamera,
      defaultUIHidden: true,
      gestureHandling: "GREEDY",
    });
    map.setAttribute("aria-label", "Interactive 3D Earth");
    map.setAttribute("role", "application");
    container.replaceChildren(map);
    this.map = map;
    this.syncViewportRange();
    if (typeof ResizeObserver === "function") {
      this.resizeObserver = new ResizeObserver(() => {
        if (this.resizeFrame) cancelAnimationFrame(this.resizeFrame);
        this.resizeFrame = requestAnimationFrame(() => {
          this.resizeFrame = null;
          this.syncViewportRange();
        });
      });
      this.resizeObserver.observe(container);
    }
    this.onStatus({ type: "ready", renderer: "google3d" });
    return { renderer: "google3d", ready: true };
  }

  syncViewportRange() {
    if (!this.map || !this.container) return;
    const { width, height } = this.container.getBoundingClientRect();
    if (!width || !height) return;
    const nextFactor = Math.max(1, Math.min(2.1, (height / width) * 0.9));
    const currentRange = Number(this.map.range || this.defaultCamera.range);
    const userRange = currentRange / this.viewportRangeFactor;
    this.viewportRangeFactor = nextFactor;
    this.map.range = Math.max(700000, Math.min(20000000, userRange * nextFactor));
  }

  async setCountryGeometry(data) {
    if (!this.map || !this.Polygon3DInteractiveElement || this.geometryReady) {
      return { count: this.countryOverlays.size, ready: this.geometryReady };
    }

    const countries = getRenderableCountryFeatures(data);
    this.onStatus({ type: "geometry-loading", renderer: "google3d", count: countries.length });
    for (let index = 0; index < countries.length; index += 1) {
      this.addCountry(countries[index]);
      if (index % 10 === 9) await new Promise((resolve) => requestAnimationFrame(resolve));
    }
    this.geometryReady = true;
    this.onStatus({ type: "geometry-ready", renderer: "google3d", count: countries.length });
    return { count: countries.length, ready: true };
  }

  addCountry(country) {
    if (!this.map || !this.Polygon3DInteractiveElement || !country?.geometry || this.countryOverlays.has(country.id)) return;
    const polygons = [];
    for (const piece of geometryTo3dPieces(country.geometry)) {
      const polygon = new this.Polygon3DInteractiveElement({
        altitudeMode: "CLAMP_TO_GROUND",
        drawsOccludedSegments: false,
        extruded: false,
        geodesic: false,
        zIndex: 100,
        ...POLYGON_STYLES.normal,
      });
      polygon.path = piece.outer;
      if (piece.holes.length) polygon.innerPaths = piece.holes;
      polygon.setAttribute("aria-label", country.name);
      polygon.addEventListener("gmp-click", (event) => {
        this.onCountryClick({
          id: country.id,
          name: country.name,
          feature: country.feature,
          position: event?.position || null,
        });
      });
      this.map.append(polygon);
      polygons.push(polygon);
    }
    if (polygons.length) this.countryOverlays.set(country.id, { country, polygons, state: "normal" });
  }

  setCountryState(id, state = "normal") {
    const record = this.countryOverlays.get(id);
    if (!record) return false;
    const style = POLYGON_STYLES[state] || POLYGON_STYLES.normal;
    record.state = state;
    record.polygons.forEach((polygon) => Object.assign(polygon, style));
    return true;
  }

  clearCountryState(id) {
    return this.setCountryState(id, "normal");
  }

  clearAllCountryStates() {
    this.countryOverlays.forEach((_, id) => this.clearCountryState(id));
  }

  setBordersVisible(visible) {
    this.countryOverlays.forEach(({ polygons }) => polygons.forEach((polygon) => {
      polygon.style.display = visible ? "" : "none";
    }));
  }

  focusWorld() {
    if (!this.map) return;
    this.map.center = { ...this.defaultCamera.center };
    this.map.range = this.defaultCamera.range * this.viewportRangeFactor;
    this.map.heading = this.defaultCamera.heading;
    this.map.tilt = this.defaultCamera.tilt;
  }

  focusCountry(id) {
    const record = this.countryOverlays.get(id);
    const properties = record?.country?.feature?.properties || {};
    const longitude = Number(properties.LABEL_X);
    const latitude = Number(properties.LABEL_Y);
    if (!this.map || !Number.isFinite(longitude) || !Number.isFinite(latitude)) return false;
    const isSmall = Number(properties.TINY) > 0 || Number(properties.LABELRANK) >= 5;
    this.map.center = { lat: latitude, lng: longitude, altitude: 0 };
    this.map.range = (isSmall ? 1400000 : 4400000) * this.viewportRangeFactor;
    this.map.heading = 0;
    this.map.tilt = 24;
    this.onStatus({ type: "focus-country", renderer: this.kind, id });
    return true;
  }

  zoomIn() {
    if (this.map) this.map.range = Math.max(700000, Number(this.map.range || this.defaultCamera.range) * 0.8);
  }

  zoomOut() {
    if (this.map) this.map.range = Math.min(20000000, Number(this.map.range || this.defaultCamera.range) * 1.25);
  }

  resetCamera() {
    this.focusWorld();
    this.onStatus({ type: "reset" });
  }

  setInteractionEnabled(enabled) {
    if (!this.map) return;
    const interactive = Boolean(enabled);
    if (this.map.style) this.map.style.pointerEvents = interactive ? "auto" : "none";
    this.map.setAttribute?.("aria-disabled", String(!interactive));
  }

  getCameraState() {
    if (!this.map) return null;
    return {
      center: this.map.center,
      range: this.map.range,
      heading: this.map.heading,
      tilt: this.map.tilt,
    };
  }

  destroy() {
    if (this.resizeFrame !== null) cancelAnimationFrame(this.resizeFrame);
    this.resizeObserver?.disconnect();
    this.countryOverlays.clear();
    this.geometryReady = false;
    this.resizeFrame = null;
    this.resizeObserver = null;
    super.destroy();
  }
}

export function createMapAdapter({ renderer, googleMapsApiKey, onStatus, onCountryClick } = {}) {
  if (renderer === "google3d") {
    return new Google3DAdapter({ apiKey: googleMapsApiKey, onStatus, onCountryClick });
  }
  if (renderer === "local-globe") {
    return new LocalGlobeAdapter({ onStatus, onCountryClick });
  }
  const reason = renderer === "cesium-google"
    ? "Cesium Google is not enabled in this build; local globe available"
    : "legacy bridge active";
  return new LegacyMapAdapter({ onStatus, reason });
}
