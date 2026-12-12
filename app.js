// Animation: a free, browser-based 2D frame-by-frame animation tool.
(function () {
  'use strict';

  const APP_ID = 'FreeFrame'; // the app's first name: project files and stored settings keep using it, so older ones still open
  const FILE_VERSION = 20; // 20 = scenes, 19 = 3D tilt and movie clips, 18 = effects and blend modes on symbol copies, 17 = reference layers (imported video and pictures), 16 = frame labels, play range, layer colours and outline view, 15 = gradient fills, 14 = line styles and tapered ends, 13 = split curve handles, joint limits on drawing bones, 12 = bones inside a drawing (skins), 11 = shape hints, joint limits, 10 = bones (joints, pivots), 9 = vector layers, shape tweens, 8 = tween keys in the middle, custom ease curves, 2 = tweens, 3 = sounds, 4 = held frames (cel `true`), 5 = layer types, camera, sound trims, 6 = symbols, 7 = folders, parenting
  const EASES = {
    linear: t => t,
    in: t => t * t,
    out: t => 1 - (1 - t) * (1 - t),
    inout: t => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2),
    sine: t => -(Math.cos(Math.PI * t) - 1) / 2,
    in3: t => t * t * t,
    out3: t => 1 - Math.pow(1 - t, 3),
    inout3: t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
    backin: t => 2.70158 * t * t * t - 1.70158 * t * t,
    back: t => 1 + 2.70158 * Math.pow(t - 1, 3) + 1.70158 * Math.pow(t - 1, 2),
    elastic: t => (t === 0 || t === 1 ? t : Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * (2 * Math.PI / 3)) + 1),
    bounce: t => {
      const n = 7.5625, d = 2.75;
      if (t < 1 / d) return n * t * t;
      if (t < 2 / d) return n * (t -= 1.5 / d) * t + 0.75;
      if (t < 2.5 / d) return n * (t -= 2.25 / d) * t + 0.9375;
      return n * (t -= 2.625 / d) * t + 0.984375;
    },
  };
  const EASE_OPTIONS = `
    <option value="linear">Linear</option>
    <option value="in">Ease in (speed up)</option>
    <option value="out">Ease out (slow down)</option>
    <option value="inout">Ease in &amp; out</option>
    <option value="sine">Gentle in &amp; out</option>
    <option value="in3">Strong ease in</option>
    <option value="out3">Strong ease out</option>
    <option value="inout3">Strong ease in &amp; out</option>
    <option value="backin">Pull back, then go</option>
    <option value="back">Overshoot, then settle</option>
    <option value="elastic">Elastic (wobble at the end)</option>
    <option value="bounce">Bounce at the end</option>`;
  let MAX_HISTORY = 40; // undo steps (Preferences)
  const FILL_TOLERANCE = 48;
  const SWATCHES = ['#000000', '#1f2937', '#6b7280', '#ffffff', '#ef4444', '#f97316',
                    '#facc15', '#22c55e', '#06b6d4', '#3b82f6', '#8b5cf6', '#ec4899'];

  const $ = id => document.getElementById(id);
  ['twEase', 'tpEase', 'camEase', 'stEase', 'skEase'].forEach(id => { $(id).innerHTML = EASE_OPTIONS; });
  $('tpEase').insertAdjacentHTML('beforeend', '<option value="custom">Custom curve (draw it)</option>');
  $('twEase').value = 'inout';
  $('camEase').value = 'inout';
  const stage = $('stage'), sctx = stage.getContext('2d');
  const overlay = $('overlay'), octx = overlay.getContext('2d');

  // ---------- State ----------
  const state = {
    w: 960, h: 540, bg: '#ffffff', fps: 12,
    layers: [],        // bottom -> top; each { id, name, visible, locked, cels: [canvas|null] }
    frameCount: 1,
    frame: 0,
    layer: 0,
    tool: 'brush',
    color: '#1f2937',
    size: 6,
    alpha: 1,
    shapeFill: false,
    cornerR: 0,        // rounded rectangle corners, px
    polySides: 5,      // Polygon tool: number of sides (or star points)
    polyStar: false,
    starDepth: 0.5,    // how far a star's inner points go in (0..1)
    pressure: true,  // pen pressure changes the brush size
    fillType: 'solid', // vector fills: solid, linear or radial gradient
    color2: '#3b82f6', // a gradient's second colour
    gradAngle: 0,      // a linear gradient's direction, degrees
    lineStyle: 'solid', // new vector lines: solid, dashed, dotted or chalk
    brushMode: 'normal', // paint layers: normal, behind (only where empty) or inside (only over paint)
    eraseMode: 'all',    // vector layers: what the eraser takes away: whole shapes, lines or fills
    fillGap: 0,          // the Fill tool closes gaps up to twice this many pixels
    cap: 'round', join: 'round', // line ends and corners
    profile: '',      // new vector lines: how the width changes along them
    pencilMode: 'smooth', lockFill: false, wandTol: 24,
    tipRound: 1, tipAngle: 0, texture: 'none', // paint layers: the brush tip and paper texture
    decoMode: 'symmetry', decoCopies: 6, decoMirror: true, decoGap: 40, decoShape: 'square', decoLeaf: '#22c55e', decoLen: 600,
    taper: [0, 0],   // new vector lines: share of the length that narrows at the start / end
    smoothing: 0.4,  // 0 = none .. 0.9 = very smooth (brush and eraser)
    font: 'sans-serif', fontSize: 36, bold: false, // text tool
    zoom: 1,
    onion: true,
    loop: true,
    playing: false,
    // Sounds: { id, name, mime, bytes (original file), buffer (AudioBuffer), start (frame), volume (0..2), muted }
    sounds: [],
    soundOn: true, // hear sound while playing/scrubbing (exports always include sound)
    camera: [],    // camera keys, sorted by frame: { f, x, y, zoom, rot, ease }
    symbols: [],   // the Library (see Symbols)
  };
  let undoStack = [], redoStack = [];
  // Scenes: timelines played one after another. The scene on screen lives in `state` (data: null);
  // the others keep theirs in data: { layers, frameCount, frame, layer, camera, sounds, labels, range, undo, redo }.
  let scenes = [{ name: 'Scene 1', data: null }], sceneIdx = 0;
  let dataSeq = 0; // goes up with every change to the project (the timeline uses it to know when to rebuild)
  let dirty = false;
  // The desktop app (desktop/preload.js) gives the page real Save / Open; null in a browser.
  const desk = window.ffDesktop || null;
  let deskState = {};
  let projectFile = null; // desktop: { name, path } of the open .ffa file
  let layerSeq = 1;
  let stroke = null;           // stroke in progress
  let strokeCanvas, strokeCtx; // the stroke is drawn here at full opacity, then merged
  let scratch, scratchCtx;     // reused for compositing

  // ---------- Less memory for big projects ----------
  // Every keyframe drawing is a full-size canvas (about 2 MB at 960×540). When drawings use more than
  // CEL_BUDGET, the ones not used for a while are packed: cropped to what is drawn and run-length coded,
  // and their canvas shrunk to 1×1. Anything that reads or draws a packed canvas unpacks it first (the
  // canvas methods below check), so the rest of the app never sees the difference.
  const ON_DEVICE = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()) || !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
  // phones and tablets have much less memory than a computer: pack sooner there (less still on small-memory devices)
  const CEL_BUDGET = !ON_DEVICE ? 400e6 : (navigator.deviceMemory && navigator.deviceMemory <= 3 ? 80e6 : 150e6);
  const CANVAS_W = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, 'width');
  const CANVAS_H = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, 'height');
  function rleEncode(px) { // Uint32 pixels → [count, value, count, value, ...]
    let runs = 0;
    for (let i = 0; i < px.length; runs++) { const v = px[i]; i++; while (i < px.length && px[i] === v) i++; }
    const out = new Uint32Array(runs * 2);
    for (let i = 0, k = 0; i < px.length; k += 2) { const v = px[i], a = i; i++; while (i < px.length && px[i] === v) i++; out[k] = i - a; out[k + 1] = v; }
    return out;
  }
  function rleDecode(rle, px) { for (let k = 0, p = 0; k < rle.length; k += 2) { px.fill(rle[k + 1], p, p + rle[k]); p += rle[k]; } }
  function packCel(c) {
    if (c._packed || !(c instanceof HTMLCanvasElement)) return 0;
    const W = c.width, H = c.height;
    if (W * H < 65536) return 0;
    const box = contentBox(c);
    let rle = null, raw = null;
    if (box) {
      const d = c.getContext('2d').getImageData(box.x, box.y, box.w, box.h).data;
      rle = rleEncode(new Uint32Array(d.buffer));
      if (rle.byteLength > d.byteLength * 0.7) { rle = null; raw = d; } // too varied to shorten: keep the cropped pixels
    }
    c._packed = { W, H, box, rle, raw };
    CANVAS_W.set.call(c, 1); CANVAS_H.set.call(c, 1);
    // the canvas still says its real size; setting a size unpacks it first
    Object.defineProperty(c, 'width', { configurable: true, get: () => W, set: v => { unpackCel(c); CANVAS_W.set.call(c, v); } });
    Object.defineProperty(c, 'height', { configurable: true, get: () => H, set: v => { unpackCel(c); CANVAS_H.set.call(c, v); } });
    return W * H * 4 - (rle ? rle.byteLength : raw ? raw.byteLength : 0);
  }
  function unpackCel(c) {
    const P = c._packed;
    if (!P) return;
    c._packed = null;
    delete c.width; delete c.height;
    CANVAS_W.set.call(c, P.W); CANVAS_H.set.call(c, P.H);
    if (P.box) {
      const img = new ImageData(P.box.w, P.box.h);
      if (P.rle) rleDecode(P.rle, new Uint32Array(img.data.buffer)); else img.data.set(P.raw);
      CTX_PUT.call(c.getContext('2d'), img, P.box.x, P.box.y);
    }
    c._used = performance.now();
  }
  const CTX_PUT = CanvasRenderingContext2D.prototype.putImageData;
  const viewCache = new Map(), VIEW_CACHE_MAX = 12; // packed drawing → a decoded copy for showing (most recent last)
  function packedView(c) {
    const P = c._packed;
    let v = viewCache.get(c);
    if (v && v._for === P) { viewCache.delete(c); viewCache.set(c, v); return v; }
    if (v) viewCache.delete(c);
    else if (viewCache.size >= VIEW_CACHE_MAX) { const [k, old] = viewCache.entries().next().value; viewCache.delete(k); v = old; } // reuse the oldest
    if (!v) v = document.createElement('canvas');
    if (CANVAS_W.get.call(v) !== P.W || CANVAS_H.get.call(v) !== P.H) { CANVAS_W.set.call(v, P.W); CANVAS_H.set.call(v, P.H); }
    const g = v.getContext('2d');
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, P.W, P.H);
    if (P.box) {
      const img = new ImageData(P.box.w, P.box.h);
      if (P.rle) rleDecode(P.rle, new Uint32Array(img.data.buffer)); else img.data.set(P.raw);
      CTX_PUT.call(g, img, P.box.x, P.box.y);
    }
    v._for = P;
    viewCache.set(c, v);
    return v;
  }
  (() => { // every canvas method that reads or draws: unpack the canvases involved first
    const C2 = CanvasRenderingContext2D.prototype;
    // Showing a packed drawing (playback, thumbnails, onion skin) only decodes it into a small set of
    // reused canvases; the drawing stays packed. It is unpacked for real only when it is changed or read.
    const wrapSrc = name => { const f = C2[name]; C2[name] = function (src, ...rest) { if (src && src._cel) src._used = performance.now(); if (src && src._packed) src = packedView(src); if (this.canvas && this.canvas._packed) unpackCel(this.canvas); return f.call(this, src, ...rest); }; };
    ['drawImage', 'createPattern'].forEach(wrapSrc);
    ['getImageData', 'putImageData', 'fillRect', 'clearRect', 'strokeRect', 'fill', 'stroke', 'fillText', 'strokeText', 'isPointInPath'].forEach(name => {
      const f = C2[name]; C2[name] = function (...a) { if (this.canvas && this.canvas._packed) unpackCel(this.canvas); return f.apply(this, a); };
    });
    const CP = HTMLCanvasElement.prototype;
    ['toDataURL', 'toBlob', 'getContext'].forEach(name => { const f = CP[name]; CP[name] = function (...a) { if (this._packed) unpackCel(this); return f.apply(this, a); }; });
    const cib = window.createImageBitmap;
    if (cib) window.createImageBitmap = function (src, ...a) { if (src && src._packed) unpackCel(src); return cib.call(window, src, ...a); };
  })();
  const copiedCanvases = new Set(), trackedCanvases = new WeakSet(); // weak references to drawings undo steps may keep after they leave the project
  function trackCanvas(c) { if (c && c instanceof HTMLCanvasElement && !trackedCanvases.has(c)) { trackedCanvases.add(c); copiedCanvases.add(new WeakRef(c)); } }
  // All the keyframe drawings of the project: every scene, every symbol, and the copies undo steps keep.
  function allCels() {
    const set = new Set();
    copiedCanvases.forEach(r => { const c = r.deref(); if (!c) copiedCanvases.delete(r); else { c._cel = true; set.add(c); } });
    const add = layers => (layers || []).forEach(l => (l.cels || []).forEach(c => { if (c && c instanceof HTMLCanvasElement) { c._cel = true; set.add(c); } }));
    add(state.layers);
    scenes.forEach((sc, i) => { if (i !== sceneIdx && sc.data) add(sc.data.layers); });
    (state.symbols || []).forEach(sym => add(sym.layers));
    return set;
  }
  function memoryUse() {
    let live = 0, packed = 0, nPacked = 0, n = 0;
    allCels().forEach(c => { n++; if (c._packed) { nPacked++; const P = c._packed; packed += P.rle ? P.rle.byteLength : P.raw ? P.raw.byteLength : 0; } else live += c.width * c.height * 4; });
    return { drawings: n, packed: nPacked, liveBytes: live, packedBytes: packed };
  }
  // Pack the drawings used longest ago until the rest fit in the budget. Never the ones on screen.
  let packTimer = 0;
  async function packIdle(budget = CEL_BUDGET) {
    if (state.playing) return 0;
    const cels = [...allCels()], hot = new Set();
    state.layers.forEach(l => { for (let f = state.frame - 3; f <= state.frame + 3; f++) if (l.cels && l.cels[f]) hot.add(l.cels[f]); });
    let live = 0; cels.forEach(c => { if (!c._packed) live += c.width * c.height * 4; });
    if (live <= budget) return 0;
    const now = performance.now(), cold = cels.filter(c => !c._packed && !hot.has(c) && now - (c._used || 0) > 5000).sort((a, b) => (a._used || 0) - (b._used || 0));
    let n = 0;
    for (const c of cold) {
      if (live <= budget * 0.75) break;
      const W = c.width * c.height * 4;
      if (packCel(c)) { live -= W; n++; }
      if (n % 16 === 15) { await new Promise(r => setTimeout(r, 0)); if (state.playing) break; } // a little at a time
    }
    return n;
  }
  function schedulePack() { clearTimeout(packTimer); packTimer = setTimeout(() => packIdle(), 3000); }

  function makeCanvas(w = state.w, h = state.h) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    return c;
  }

  function makeLayer(name) {
    return {
      id: layerSeq++,
      name: name || `Layer ${layerSeq - 1}`,
      visible: true,
      locked: false,
      type: 'normal', // 'normal' | 'guide' | 'mask'
      cels: new Array(state.frameCount).fill(null),
      // Motion tweens: { start, end, ease, from: T, to: T } with T = { x, y, s, rot, alpha }.
      // The drawing on frame `start` is the source; frames start..end are generated from it.
      tweens: [],
    };
  }

  const curLayer = () => state.layers[state.layer];

  // The canvas of a frame. create: an empty frame gets one, and so does its whole blank run: what you
  // draw on a blank keyframe shows on every frame up to the next keyframe. (range and canvas: an
  // undo step putting back exactly what was there.)
  function getCel(layer, f, create, range, canvas) {
    let c = layer.cels[f];
    if (!c && create) {
      const [a, b] = range || emptyRun(layer, f);
      c = canvas || makeCanvas();
      while (layer.cels.length <= b) layer.cels.push(null);
      for (let g = a; g <= b; g++) if (!layer.cels[g]) layer.cels[g] = c;
    }
    return c;
  }

  function isEmpty(canvas) {
    const d = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    for (let i = 3; i < d.length; i += 4) if (d[i]) return false;
    return true;
  }

  function celData(layer, f) {
    const c = layer.cels[f];
    return c ? c.getContext('2d').getImageData(0, 0, state.w, state.h) : null;
  }

  function applyCel(layer, f, img, range, canvas) {
    if (!img) { // nothing left: its frames are a blank keyframe again
      if (layer.cels[f]) { const [a, b] = range || heldRun(layer, f); blankOut(layer, a, b); }
      return;
    }
    const c = getCel(layer, f, true, range, canvas);
    c.getContext('2d').putImageData(img, 0, 0);
    c._bbox = undefined; // drawing changed: recompute its bounds when needed
    c._blob = null;      // ...and re-encode it at the next autosave
  }

  // ---------- Tweens ----------
  const identityT = () => ({ x: 0, y: 0, s: 1, rot: 0, alpha: 1 });
  const isIdentity = T => !T.x && !T.y && T.s === 1 && !T.rot && T.alpha === 1;

  function tweenAt(layer, f) {
    return layer.tweens.find(t => f >= t.start && f <= t.end) || null;
  }

  // Custom ease curve: a cubic Bézier from (0,0) to (1,1) with handles (x1,y1) and (x2,y2),
  // like CSS cubic-bezier(). y may go below 0 or above 1 for a pull-back or overshoot.
  const DEFAULT_CURVE = [0.42, 0, 0.58, 1];
  function bezierEase([x1, y1, x2, y2]) {
    const bx = t => 3 * (1 - t) * (1 - t) * t * x1 + 3 * (1 - t) * t * t * x2 + t * t * t;
    const by = t => 3 * (1 - t) * (1 - t) * t * y1 + 3 * (1 - t) * t * t * y2 + t * t * t;
    return x => {
      if (x <= 0) return 0;
      if (x >= 1) return 1;
      let lo = 0, hi = 1, t = x;
      for (let i = 0; i < 30; i++) { // bisection: bx is increasing because x1, x2 are kept in 0..1
        t = (lo + hi) / 2;
        if (bx(t) < x) lo = t; else hi = t;
      }
      return by(t);
    };
  }
  const validCurve = c => (Array.isArray(c) && c.length === 4 && c.every(Number.isFinite) && c[0] >= 0 && c[0] <= 1 && c[2] >= 0 && c[2] <= 1 ? c.slice() : undefined);
  const validEase = n => n === 'custom' || !!EASES[n];
  const easeFn = (name, curve) => (name === 'custom' ? bezierEase(curve || DEFAULT_CURVE) : EASES[name] || EASES.linear);

  // Tween keys: the start (tw.from), any keys in the middle (tw.mid: { f, x, y, s, rot, alpha,
  // ease, curve }) and the end (tw.to). Each stretch between two keys uses the first key's
  // easing (the start key's is tw.ease / tw.curve).
  // A key is named by `which`: 'from', 'to', or the middle key object itself.
  const keyOf = (tw, which) => (which === 'from' ? tw.from : which === 'to' ? tw.to : which);
  const keyFrame = (tw, which) => (which === 'from' ? tw.start : which === 'to' ? tw.end : which.f);
  function tweenKeys(tw) {
    const mid = (tw.mid || []).concat(tw._preview ? [tw._preview] : []).sort((a, b) => a.f - b.f);
    return [{ f: tw.start, T: tw.from, ease: tw.ease, curve: tw.curve, which: 'from' }]
      .concat(mid.map(m => ({ f: m.f, T: m, ease: m.ease, curve: m.curve, which: m })))
      .concat([{ f: tw.end, T: tw.to, which: 'to' }]);
  }
  // The key whose easing is used on frame f (the last key at or before it, never the end).
  function segmentKey(tw, f) {
    const keys = tweenKeys(tw).filter(k => k.which !== tw._preview);
    let s = keys[0];
    for (const k of keys) if (k.f <= f && k.which !== 'to') s = k;
    return s.which;
  }
  function tweenTransformAt(tw, f) {
    const keys = tweenKeys(tw);
    let a = keys[0], b = keys[keys.length - 1];
    for (let i = 0; i < keys.length - 1; i++) {
      if (f >= keys[i].f && f <= keys[i + 1].f) { a = keys[i]; b = keys[i + 1]; break; }
    }
    const span = b.f - a.f;
    const t = span > 0 ? easeFn(a.ease, a.curve)((f - a.f) / span) : 0;
    const A = a.T, B = b.T, mix = k => A[k] + (B[k] - A[k]) * t;
    return { x: mix('x'), y: mix('y'), s: mix('s'), rot: mix('rot'), alpha: mix('alpha') };
  }

  // Bounding box of a drawing's visible pixels (cached until the drawing changes).
  function contentBox(c) {
    if (c._bbox !== undefined) return c._bbox;
    const W = c.width, H = c.height;
    const d = c.getContext('2d').getImageData(0, 0, W, H).data;
    let x0 = W, y0 = H, x1 = -1, y1 = -1;
    for (let y = 0; y < H; y++) {
      const row = y * W * 4;
      for (let x = 0; x < W; x++) {
        if (d[row + x * 4 + 3]) {
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          y1 = y;
        }
      }
    }
    c._bbox = x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
    return c._bbox;
  }

  // Transform maths around the drawing's centre: world = centre + (x, y) + rotate(scale(local)).
  function xformGeom(box, T) {
    const ox = box.x + box.w / 2 + T.x, oy = box.y + box.h / 2 + T.y;
    const r = T.rot * Math.PI / 180, cos = Math.cos(r), sin = Math.sin(r), s = T.s || 0.0001;
    return {
      ox, oy, hw: box.w / 2, hh: box.h / 2,
      toWorld: (lx, ly) => ({ x: ox + (lx * cos - ly * sin) * s, y: oy + (lx * sin + ly * cos) * s }),
      toLocal: p => {
        const dx = p.x - ox, dy = p.y - oy;
        return { x: (dx * cos + dy * sin) / s, y: (-dx * sin + dy * cos) / s };
      },
    };
  }

  function drawTween(ctx, layer, tw, f) {
    const src = layer.cels[tw.start];
    const box = src && contentBox(src);
    if (!box) return;
    const T = tweenTransformAt(tw, f);
    const cx = box.x + box.w / 2, cy = box.y + box.h / 2;
    ctx.save();
    ctx.globalAlpha *= Math.max(0, Math.min(1, T.alpha));
    ctx.translate(cx + T.x, cy + T.y);
    ctx.rotate(T.rot * Math.PI / 180);
    ctx.scale(T.s, T.s);
    ctx.translate(-cx, -cy);
    ctx.drawImage(src, 0, 0);
    ctx.restore();
  }

  // ---------- Vector drawings ----------
  // On a vector layer every drawing keeps its lines as data (canvas.vec = [shape, ...]), so they
  // can be reshaped later and morphed by shape tweens. Its pixels are always redrawn from that.
  // shape = { pts: [[x, y, w], ...] (w = width factor, from pen pressure), color, size, alpha,
  //           closed, smooth (curve through the points), line (draw the outline), fill (colour or null) }
  const isVector = l => !!(l && l.vector);
  const cloneVec = v => v.map(s => ({ ...s, pts: s.pts.map(p => p.slice()), ...(s.holes ? { holes: s.holes.map(H => H.map(p => p.slice())) } : {}) }));
  // The shapes of a drawing on a vector layer; null if it holds painted pixels instead.
  const vecOf = c => (!c ? [] : c.vec ? c.vec : contentBox(c) ? null : []);

  // A point may carry a curve handle: [x, y, width, hx, hy]. (hx, hy) points the way the line
  // leaves the point; the line arrives from the opposite side (-hx, -hy). A point without one
  // is a corner.
  // A split point also has its own arriving handle: [x, y, width, hx, hy, ix, iy], where (ix, iy)
  // points to where the line comes from, so each side bends on its own.
  const hasHandles = pts => pts.some(q => q.length > 4 && (q[3] || q[4] || q[5] || q[6]));
  const isSplit = q => q.length > 6;
  const hOut = q => (q.length > 4 ? [q[0] + q[3], q[1] + q[4]] : [q[0], q[1]]);
  const hIn = q => (isSplit(q) ? [q[0] + q[5], q[1] + q[6]] : q.length > 4 ? [q[0] - q[3], q[1] - q[4]] : [q[0], q[1]]);
  function tracePts(ctx, pts, closed, smooth, keep) {
    if (!keep) ctx.beginPath();
    if (hasHandles(pts) && pts.length > 1) {
      const n = pts.length;
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 0; i < (closed ? n : n - 1); i++) {
        const a = pts[i], b = pts[(i + 1) % n], c1 = hOut(a), c2 = hIn(b);
        ctx.bezierCurveTo(c1[0], c1[1], c2[0], c2[1], b[0], b[1]);
      }
      if (closed) ctx.closePath();
      return;
    }
    if (!smooth || pts.length < 3) {
      pts.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
    } else if (closed) {
      const n = pts.length, mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      const m0 = mid(pts[n - 1], pts[0]);
      ctx.moveTo(m0[0], m0[1]);
      for (let i = 0; i < n; i++) {
        const m = mid(pts[i], pts[(i + 1) % n]);
        ctx.quadraticCurveTo(pts[i][0], pts[i][1], m[0], m[1]);
      }
    } else {
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length - 1; i++) {
        const mx = (pts[i][0] + pts[i + 1][0]) / 2, my = (pts[i][1] + pts[i + 1][1]) / 2;
        ctx.quadraticCurveTo(pts[i][0], pts[i][1], mx, my);
      }
      const l = pts[pts.length - 1];
      ctx.lineTo(l[0], l[1]);
    }
    if (closed) ctx.closePath();
  }

  // Line styles: tapered ends (shape.taper = [start, end], each a share of the line's length,
  // 0 to 0.5) and shape.style 'dashed', 'dotted' or 'chalk' (a rough, grainy stroke).
  const LINE_STYLES = ['solid', 'dashed', 'dotted', 'chalk'];
  let styleBuf = null, chalkPattern = null;
  function grainPattern(ctx) {
    if (!chalkPattern) {
      const c = document.createElement('canvas');
      c.width = c.height = 128;
      const g = c.getContext('2d'), img = g.createImageData(128, 128);
      let seed = 1234567;
      const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296);
      for (let i = 0; i < img.data.length; i += 4) {
        const r = rnd();
        img.data[i + 3] = r < 0.3 ? 0 : Math.round(120 + r * 135);
      }
      g.putImageData(img, 0, 0);
      chalkPattern = c;
    }
    return ctx.createPattern(chalkPattern, 'repeat');
  }
  // Width profiles: how wide a line is along its length (t from 0 at the start to 1 at the end).
  const PROFILES = {
    swell: t => 0.2 + 0.8 * Math.sin(Math.PI * t),
    pinch: t => 1 - 0.75 * Math.sin(Math.PI * t),
    start: t => 1 - 0.8 * t,
    end: t => 0.2 + 0.8 * t,
    wave: t => 0.6 + 0.4 * Math.sin(4 * Math.PI * t),
  };
  function strokeStyled(ctx, s) {
    const style = LINE_STYLES.includes(s.style) ? s.style : 'solid';
    const prof = PROFILES[s.profile];
    const [ta, tb] = s.taper || [0, 0];
    // the line as short pieces, with each point's distance along it
    let P = flattenPts(s);
    if (s.closed && P.length > 2) P = P.concat([P[0]]);
    const dense = [];
    for (let i = 0; i < P.length; i++) {
      if (i) {
        const a = P[i - 1], b = P[i], k = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 4));
        for (let t = 1; t < k; t++) dense.push([lerp(a[0], b[0], t / k), lerp(a[1], b[1], t / k), lerp(a[2], b[2], t / k)]);
      }
      dense.push(P[i]);
    }
    const n = dense.length, cum = [0];
    for (let i = 1; i < n; i++) cum.push(cum[i - 1] + Math.hypot(dense[i][0] - dense[i - 1][0], dense[i][1] - dense[i - 1][1]));
    const total = cum[n - 1] || 1;
    const taperAt = d => {
      let f = 1;
      if (ta > 0) f = Math.min(f, d / (ta * total));
      if (tb > 0) f = Math.min(f, (total - d) / (tb * total));
      f = Math.max(0.04, Math.min(1, f));
      return prof ? f * prof(d / total) : f;
    };
    // draw on a buffer when the pieces overlap (see-through lines, chalk), so joins don't darken
    const buffered = style === 'chalk' || ctx.globalAlpha < 1;
    let g = ctx;
    if (buffered) {
      const W = ctx.canvas.width, H = ctx.canvas.height;
      if (!styleBuf) styleBuf = document.createElement('canvas');
      if (styleBuf.width !== W || styleBuf.height !== H) { styleBuf.width = W; styleBuf.height = H; }
      g = styleBuf.getContext('2d');
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, W, H);
      g.setTransform(ctx.getTransform());
    }
    g.save();
    g.globalAlpha = 1;
    g.strokeStyle = g.fillStyle = s.color;
    g.lineCap = style === 'dotted' ? 'round' : s.cap || 'round'; g.lineJoin = s.join || 'round';
    const dash = style === 'dashed' ? [s.size * 2.4, s.size * 2] : style === 'dotted' ? [0.01, s.size * 2] : null;
    if (n === 1) {
      g.beginPath(); g.arc(dense[0][0], dense[0][1], Math.max(0.5, s.size * dense[0][2] / 2), 0, Math.PI * 2); g.fill();
    } else if (!s.taper && !prof && dense.every(q => Math.abs(q[2] - dense[0][2]) < 0.02)) { // even width: one path
      if (dash) g.setLineDash(dash);
      g.lineWidth = Math.max(0.5, s.size * dense[0][2]);
      tracePts(g, s.pts, s.closed, s.smooth);
      g.stroke();
    } else {
      if (dash) g.setLineDash(dash);
      for (let i = 1; i < n; i++) {
        const a = dense[i - 1], b = dense[i], d = (cum[i - 1] + cum[i]) / 2;
        g.lineWidth = Math.max(0.3, s.size * (a[2] + b[2]) / 2 * taperAt(d));
        if (dash) g.lineDashOffset = -cum[i - 1];
        g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke();
      }
    }
    if (style === 'chalk') { // keep only the grain
      g.setLineDash([]);
      g.globalCompositeOperation = 'destination-in';
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.fillStyle = grainPattern(g);
      g.fillRect(0, 0, g.canvas.width, g.canvas.height);
    }
    g.restore();
    if (buffered) {
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(styleBuf, 0, 0);
      ctx.restore();
    }
  }
  // Gradient fills: shape.grad = { type: 'linear' | 'radial', to: second colour, angle (linear) }.
  // The gradient runs from shape.fill to grad.to across the shape's own box, so it moves, bends
  // and morphs with the shape.
  const GRAD_TYPES = ['linear', 'radial'];
  // Where a gradient sits: its centre, direction and half-length (or radius). By default it fits
  // the shape (or the stage, with lock fill); the Gradient transform tool sets g.cx, g.cy, g.len.
  function gradGeom(s, x0, y0, x1, y1) {
    const g = s.grad, a = (g.angle || 0) * Math.PI / 180, dx = Math.cos(a), dy = Math.sin(a);
    const auto = g.type === 'radial' ? Math.max(1, Math.hypot(x1 - x0, y1 - y0) / 2) : Math.max(1, (Math.abs(dx) * (x1 - x0) + Math.abs(dy) * (y1 - y0)) / 2);
    return { cx: g.cx != null ? g.cx : (x0 + x1) / 2, cy: g.cy != null ? g.cy : (y0 + y1) / 2, dx, dy, half: g.len > 0 ? g.len : auto };
  }
  function gradBox(s) {
    if (s.grad && s.grad.lock) return [0, 0, state.w, state.h];
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const q of flattenPts(s)) { x0 = Math.min(x0, q[0]); y0 = Math.min(y0, q[1]); x1 = Math.max(x1, q[0]); y1 = Math.max(y1, q[1]); }
    return [x0, y0, x1, y1];
  }
  // Pictures for bitmap fills, decoded once (shapes redraw when one has loaded)
  const bitmapCache = new Map();
  function bitmapFor(url) {
    if (!url) return null;
    let e = bitmapCache.get(url);
    if (!e) {
      e = { img: new Image(), ok: false };
      e.img.onload = () => { e.ok = true; state.layers.concat(...state.symbols.map(sy => sy.layers)).forEach(l => new Set(l.cels).forEach(c => { if (c && c.vec && c.vec.some(sh => sh.grad && sh.grad.img === url)) rasterVec(c); })); if (typeof render === 'function') render(); };
      e.img.src = url;
      bitmapCache.set(url, e);
    }
    return e.ok ? e.img : null;
  }
  // the fill settings for a new fill: a gradient (two colours, or the stops you made) or a picture
  function fillGrad() {
    if (state.fillType === 'solid') return null;
    if (state.fillType === 'bitmap') return state.bitmapFill ? { type: 'bitmap', img: state.bitmapFill, to: state.color, angle: 0 } : null;
    const g = { type: state.fillType, to: state.color2, angle: state.gradAngle, ...(state.lockFill ? { lock: true } : {}) };
    if (state.gradStops && state.gradStops.length >= 2) { g.stops = state.gradStops.map(q => q.slice()); g.to = g.stops[g.stops.length - 1][1]; }
    return g;
  }
  function gradientFor(ctx, s) {
    const P = flattenPts(s);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    if (s.grad && s.grad.lock) { x0 = 0; y0 = 0; x1 = state.w; y1 = state.h; } // lock fill: across the whole stage
    else for (const q of P) { x0 = Math.min(x0, q[0]); y0 = Math.min(y0, q[1]); x1 = Math.max(x1, q[0]); y1 = Math.max(y1, q[1]); }
    const G = gradGeom(s, x0, y0, x1, y1), g = s.grad;
    if (g.type === 'bitmap') { // a picture, repeated like tiles from the shape's top left
      const img = bitmapFor(g.img);
      if (!img) return s.fill;
      const pat = ctx.createPattern(img, 'repeat');
      pat.setTransform(new DOMMatrix([1, 0, 0, 1, x0, y0]));
      return pat;
    }
    let gr;
    if (g.type === 'radial') gr = ctx.createRadialGradient(G.cx, G.cy, 0, G.cx, G.cy, G.half);
    else gr = ctx.createLinearGradient(G.cx - G.dx * G.half, G.cy - G.dy * G.half, G.cx + G.dx * G.half, G.cy + G.dy * G.half);
    if (Array.isArray(g.stops) && g.stops.length >= 2) { g.stops.forEach(([p, col]) => gr.addColorStop(Math.max(0, Math.min(1, p)), col)); return gr; }
    gr.addColorStop(0, s.fill);
    gr.addColorStop(1, g.to || s.fill);
    return gr;
  }
  // a line cut into short steps (about 3 px), each with its own width, so widths change smoothly
  function widthSteps(P, closed) {
    const out = [], n = P.length, segs = closed ? n : n - 1;
    for (let i = 0; i < segs; i++) {
      const a = P[i], b = P[(i + 1) % n], k = Math.max(1, Math.min(200, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 3)));
      for (let t = 0; t < k; t++) out.push([a[0] + (b[0] - a[0]) * t / k, a[1] + (b[1] - a[1]) * t / k, a[2] + (b[2] - a[2]) * t / k]);
    }
    out.push(closed ? P[0] : P[n - 1]);
    return out;
  }
  function drawShapes(ctx, shapes) {
    for (const s of shapes) {
      const pts = s.pts;
      if (!pts.length) continue;
      ctx.save();
      ctx.globalAlpha *= Math.max(0, Math.min(1, s.alpha == null ? 1 : s.alpha));
      ctx.lineCap = s.cap || 'round';
      ctx.lineJoin = s.join || 'round';
      if (s.closed && s.fill && pts.length > 2) {
        ctx.save();
        ctx.globalAlpha *= s.fillAlpha == null ? 1 : s.fillAlpha;
        ctx.fillStyle = s.grad ? gradientFor(ctx, s) : s.fill;
        tracePts(ctx, pts, true, s.smooth);
        if (s.holes) { s.holes.forEach(H => { if (H.length > 2) tracePts(ctx, H, true, false, true); }); ctx.fill('evenodd'); }
        else ctx.fill();
        ctx.restore();
      }
      if (s.line !== false && s.size > 0 && (s.taper || s.profile || (s.style && s.style !== 'solid'))) strokeStyled(ctx, s);
      else if (s.line !== false && s.size > 0) {
        ctx.strokeStyle = ctx.fillStyle = s.color;
        const even = pts.every(p => Math.abs(p[2] - pts[0][2]) < 0.02);
        if (pts.length === 1) {
          ctx.beginPath();
          ctx.arc(pts[0][0], pts[0][1], Math.max(0.5, s.size * pts[0][2] / 2), 0, Math.PI * 2);
          ctx.fill();
        } else if (even) {
          ctx.lineWidth = Math.max(0.5, s.size * pts[0][2]);
          tracePts(ctx, pts, s.closed, s.smooth);
          ctx.stroke();
        } else { // pen pressure (or the Width tool): the width changes smoothly along the line
          const P = widthSteps(hasHandles(pts) || s.smooth ? flattenPts(s) : pts, s.closed && !hasHandles(pts)), n = P.length, segs = n - 1;
          for (let i = 0; i < segs; i++) {
            const a = P[i], b = P[(i + 1) % n];
            ctx.lineWidth = Math.max(0.5, s.size * (a[2] + b[2]) / 2);
            ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
          }
        }
      }
      if (s.holes && s.line !== false && s.size > 0) { // the outlines round the holes
        ctx.strokeStyle = s.color; ctx.lineWidth = Math.max(0.5, s.size);
        s.holes.forEach(H => { if (H.length > 1) { tracePts(ctx, H, true, false); ctx.stroke(); } });
      }
      ctx.restore();
    }
  }

  // Redraw a vector drawing's pixels from its shapes.
  // Text that stays editable: cel.texts = [{ x, y, text, font, size, bold, italic, color, alpha,
  // align, kind: 'static' | 'dynamic' | 'input', name }] on vector layers, drawn after the lines.
  const tFont = t => `${t.italic ? 'italic ' : ''}${t.bold ? 'bold ' : ''}${t.size}px ${t.font}`;
  function textBox(t, ctx = scratchCtx) {
    ctx.save(); ctx.font = tFont(t);
    const lines = String(t.text).split('\n'), w = Math.max(4, ...lines.map(l => ctx.measureText(l).width));
    ctx.restore();
    return { x0: t.x, y0: t.y, x1: t.x + w, y1: t.y + lines.length * t.size * 1.2, w, lines };
  }
  function drawTexts(ctx, texts) {
    (texts || []).forEach(t => {
      if (t._editing) return;
      const B = textBox(t, ctx), pad = t.size * 0.1;
      ctx.save();
      ctx.font = tFont(t); ctx.fillStyle = t.color; ctx.globalAlpha *= t.alpha == null ? 1 : t.alpha; ctx.textBaseline = 'top';
      ctx.textAlign = t.align === 'center' ? 'center' : t.align === 'right' ? 'right' : 'left';
      const ax = t.align === 'center' ? t.x + B.w / 2 : t.align === 'right' ? t.x + B.w : t.x;
      B.lines.forEach((line, i) => ctx.fillText(line, ax, t.y + pad + i * t.size * 1.2));
      ctx.restore();
    });
  }
  function rasterVec(c) {
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, c.width, c.height);
    drawShapes(ctx, c.vec || []);
    drawTexts(ctx, c.texts);
    c._bbox = undefined;
    c._blob = null;
  }

  // Put shapes on a frame of a vector layer (null or [] empties it), like applyCel for pixels.
  function applyVec(layer, f, vec, range, canvas) {
    const c0 = layer.cels[f];
    if (!vec || !vec.length) {
      if (c0 && c0.texts && c0.texts.length) { c0.vec = []; rasterVec(c0); return; }
      if (c0) { const [a, b] = range || heldRun(layer, f); blankOut(layer, a, b); }
      return;
    }
    const c = getCel(layer, f, true, range, canvas);
    c.vec = cloneVec(vec);
    rasterVec(c);
  }
  function vecAction(label, layer, f, before, after) {
    const focus = () => {
      state.frame = f;
      const i = state.layers.indexOf(layer);
      if (i >= 0) state.layer = i;
    };
    const b = before && cloneVec(before), a = after && cloneVec(after), spot = celSpot(layer, f);
    return {
      label,
      do() { applyVec(layer, f, a, spot.range, spot.canvas); spot.seen(); focus(); },
      undo() { applyVec(layer, f, b, spot.range, spot.canvas); spot.back(); focus(); },
    };
  }

  // Lines made by the brush, line, rectangle and ellipse tools on a vector layer.
  // The Pencil's modes: Ink keeps the line as drawn, Smooth evens it out, Straighten turns it into
  // straight pieces, or into a line, rectangle or ellipse when it is close to one.
  function pencilGeom(pts) {
    const P = pts.map(q => [q.x, q.y, 1]);
    if (P.length < 2) return { pts: P.length ? [P[0], [P[0][0] + 0.1, P[0][1], 1]] : P, smooth: false };
    const mode = state.pencilMode;
    if (mode === 'ink') return { pts: simplify(P, 0.5), smooth: false };
    if (mode === 'smooth') return { pts: simplify(P, 2.5), smooth: P.length > 2 };
    let L = 0; for (let i = 1; i < P.length; i++) L += Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]);
    const a = P[0], z = P[P.length - 1], chord = Math.hypot(z[0] - a[0], z[1] - a[1]);
    const xs = P.map(q => q[0]), ys = P.map(q => q[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const closedLoop = L > 40 && chord < Math.max(14, L * 0.15);
    if (!closedLoop) {
      const dev = Math.max(...P.map(q => Math.abs((z[0] - a[0]) * (a[1] - q[1]) - (a[0] - q[0]) * (z[1] - a[1])) / Math.max(1, chord)));
      if (dev < Math.max(4, chord * 0.06)) return { pts: [a, z], smooth: false };
      return { pts: simplify(P, Math.max(4, L * 0.025)), smooth: false };
    }
    const w = x1 - x0, h = y1 - y0, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    const errE = P.reduce((s2, q) => s2 + Math.abs(Math.hypot((q[0] - cx) / Math.max(1, w / 2), (q[1] - cy) / Math.max(1, h / 2)) - 1), 0) / P.length;
    const errR = P.reduce((s2, q) => s2 + Math.min(Math.abs(q[0] - x0), Math.abs(q[0] - x1), Math.abs(q[1] - y0), Math.abs(q[1] - y1)), 0) / P.length / Math.max(1, Math.min(w, h) / 2);
    if (errR < 0.12 && errR <= errE) return { closed: true, smooth: false, pts: [[x0, y0, 1], [x1, y0, 1], [x1, y1, 1], [x0, y1, 1]] };
    if (errE < 0.14) {
      const k = 1 / Math.cos(Math.PI / 8);
      return { closed: true, smooth: true, pts: Array.from({ length: 8 }, (_, i) => { const t = i / 8 * Math.PI * 2; return [cx + Math.cos(t) * w / 2 * k, cy + Math.sin(t) * h / 2 * k, 1]; }) };
    }
    const poly = simplify(P.concat([P[0]]), Math.max(5, L * 0.03));
    return { closed: true, smooth: false, pts: poly.slice(0, -1) };
  }
  function makeShape(tool, a, b, shift, pts) {
    const base = { color: state.color, size: state.size, alpha: state.alpha, closed: false, smooth: false, line: true, fill: null };
    if (state.lineStyle && state.lineStyle !== 'solid') base.style = state.lineStyle;
    if (state.taper && (state.taper[0] || state.taper[1])) base.taper = state.taper.slice();
    if (state.cap !== 'round' && tool !== 'brush' && tool !== 'pencil') base.cap = state.cap;
    if (state.join !== 'round') base.join = state.join;
    if (state.profile) base.profile = state.profile;
    if (tool === 'brush') {
      return { ...base, smooth: pts.length > 2, pts: simplify(pts.map(p => [p.x, p.y, p.p]), 0.6) };
    }
    if (tool === 'pencil') return { ...base, ...pencilGeom(pts) };
    if (tool === 'poly') {
      const filled = state.shapeFill;
      const shp = { ...base, closed: true, line: !filled, fill: filled ? state.color : null };
      if (filled && fillGrad()) shp.grad = fillGrad();
      return { ...shp, pts: polyPts(a, b, shift) };
    }
    let dx = b.x - a.x, dy = b.y - a.y;
    if (shift) {
      if (tool === 'line') {
        const ang = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4), len = Math.hypot(dx, dy);
        dx = Math.cos(ang) * len; dy = Math.sin(ang) * len;
      } else {
        const m = Math.max(Math.abs(dx), Math.abs(dy));
        dx = Math.sign(dx || 1) * m; dy = Math.sign(dy || 1) * m;
      }
    }
    if (tool === 'line') return { ...base, pts: [[a.x, a.y, 1], [a.x + dx, a.y + dy, 1]] };
    const filled = state.shapeFill;
    const shape = { ...base, closed: true, line: !filled, fill: filled ? state.color : null };
    if (filled && fillGrad()) shape.grad = fillGrad();
    if (tool === 'rect') {
      const x0 = Math.min(a.x, a.x + dx), y0 = Math.min(a.y, a.y + dy), x1 = Math.max(a.x, a.x + dx), y1 = Math.max(a.y, a.y + dy);
      if (state.cornerR > 0.5) return { ...shape, pts: roundRectPts(x0, y0, x1, y1, state.cornerR) };
      return { ...shape, pts: [[x0, y0, 1], [x1, y0, 1], [x1, y1, 1], [x0, y1, 1]] };
    }
    const cx = a.x + dx / 2, cy = a.y + dy / 2, rx = Math.abs(dx / 2), ry = Math.abs(dy / 2);
    // 8 points with a smooth curve through them: few enough to reshape by hand
    const k = 1 / Math.cos(Math.PI / 8); // so the curve through the midpoints touches the true ellipse
    return { ...shape, smooth: true, pts: Array.from({ length: 8 }, (_, i) => {
      const t = i / 8 * Math.PI * 2;
      return [cx + Math.cos(t) * rx * k, cy + Math.sin(t) * ry * k, 1];
    }) };
  }

  // A rectangle with round corners: 8 points, each corner a curve made with handles.
  function roundRectPts(x0, y0, x1, y1, r) {
    r = Math.min(r, (x1 - x0) / 2, (y1 - y0) / 2);
    if (r <= 0.5) return [[x0, y0, 1], [x1, y0, 1], [x1, y1, 1], [x0, y1, 1]];
    const k = r * 0.5523; // handle length for a quarter circle
    const P = (x, y, ox, oy, ix, iy) => [x, y, 1, ox, oy, ix, iy];
    return [
      P(x0 + r, y0, 0, 0, -k, 0), P(x1 - r, y0, k, 0, 0, 0),
      P(x1, y0 + r, 0, 0, 0, -k), P(x1, y1 - r, 0, k, 0, 0),
      P(x1 - r, y1, 0, 0, k, 0), P(x0 + r, y1, -k, 0, 0, 0),
      P(x0, y1 - r, 0, 0, 0, k), P(x0, y0 + r, 0, -k, 0, 0),
    ];
  }
  // A regular polygon or star centred on a, with a corner at b (Shift: turned in 15° steps).
  function polyPts(a, b, shift) {
    const n = Math.max(3, Math.min(24, state.polySides | 0)), r = Math.hypot(b.x - a.x, b.y - a.y);
    let ang = Math.atan2(b.y - a.y, b.x - a.x);
    if (shift) ang = Math.round(ang / (Math.PI / 12)) * (Math.PI / 12);
    const star = state.polyStar, m = star ? n * 2 : n, inner = r * (1 - Math.max(0.05, Math.min(0.95, state.starDepth)));
    return Array.from({ length: m }, (_, i) => {
      const t = ang + i / m * Math.PI * 2, rr = star && i % 2 ? inner : r;
      return [a.x + Math.cos(t) * rr, a.y + Math.sin(t) * rr, 1];
    });
  }

  // Fewer points along a hand-drawn line (Ramer–Douglas–Peucker), keeping its shape.
  function simplify(pts, tol) {
    if (pts.length < 3) return pts;
    const keep = new Uint8Array(pts.length);
    keep[0] = keep[pts.length - 1] = 1;
    const stack = [[0, pts.length - 1]];
    while (stack.length) {
      const [i, j] = stack.pop();
      const [ax, ay] = pts[i], [bx, by] = pts[j];
      const L = Math.hypot(bx - ax, by - ay) || 1;
      let best = -1, bi = -1;
      for (let k = i + 1; k < j; k++) {
        const d = Math.abs((bx - ax) * (ay - pts[k][1]) - (ax - pts[k][0]) * (by - ay)) / L
          + Math.abs(pts[k][2] - (pts[i][2] + pts[j][2]) / 2) * 4; // keep pressure changes too
        if (d > best) { best = d; bi = k; }
      }
      if (best > tol) { keep[bi] = 1; stack.push([i, bi], [bi, j]); }
    }
    return pts.filter((p, i) => keep[i]);
  }

  // Distance from p to a shape's outline (Infinity if far), or 0 inside a filled shape.
  function shapeDist(s, p, ctx) {
    if (s.closed && s.fill && s.pts.length > 2) {
      tracePts(ctx, s.pts, true, s.smooth);
      if (ctx.isPointInPath(p.x, p.y)) return 0;
    }
    let d = Infinity;
    const curved = hasHandles(s.pts), P = curved ? flattenPts(s) : s.pts;
    const n = P.length, segs = s.closed && !curved ? n : n - 1;
    if (n === 1) return Math.hypot(p.x - P[0][0], p.y - P[0][1]);
    for (let i = 0; i < segs; i++) {
      const a = P[i], b = P[(i + 1) % n];
      const vx = b[0] - a[0], vy = b[1] - a[1], L2 = vx * vx + vy * vy || 1;
      const t = Math.max(0, Math.min(1, ((p.x - a[0]) * vx + (p.y - a[1]) * vy) / L2));
      d = Math.min(d, Math.hypot(p.x - a[0] - vx * t, p.y - a[1] - vy * t));
    }
    return d;
  }

  // ---------- Shape tweens ----------
  // A shape tween { shape: true, start, end } on a vector layer morphs the drawing on frame
  // `start` into the drawing on the keyframe right after it (frame end + 1). Shapes are paired
  // in drawing order; a shape without a partner shrinks away or grows in.
  const lerp = (a, b, t) => a + (b - a) * t;
  function lerpColor(a, b, t) {
    const A = hexToRgb(a || '#000000'), B = hexToRgb(b || a || '#000000');
    return '#' + A.map((v, i) => Math.round(lerp(v, B[i], t)).toString(16).padStart(2, '0')).join('');
  }
  // The outline as short straight pieces (a smooth shape follows the same curve tracePts draws).
  function flattenPts(s) {
    const P = s.pts;
    if (hasHandles(P) && P.length > 1) { // curve handles: cubic pieces (a closed outline ends back at its start)
      const out = [], n = P.length, steps = 12;
      for (let i = 0; i < (s.closed ? n : n - 1); i++) {
        const a = P[i], b = P[(i + 1) % n], c1 = hOut(a), c2 = hIn(b);
        for (let k = 0; k < steps; k++) {
          const t = k / steps, u = 1 - t, A = u * u * u, B = 3 * u * u * t, C = 3 * u * t * t, D = t * t * t;
          out.push([A * a[0] + B * c1[0] + C * c2[0] + D * b[0], A * a[1] + B * c1[1] + C * c2[1] + D * b[1], lerp(a[2], b[2], t)]);
        }
      }
      if (!s.closed) out.push(P[n - 1].slice(0, 3));
      return out;
    }
    if (!s.smooth || P.length < 3) return P;
    const out = [], steps = 8, mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
    const quad = (a, c, b) => { // a → b, bending towards c
      for (let i = 0; i < steps; i++) {
        const t = i / steps, u = 1 - t;
        out.push([u * u * a[0] + 2 * u * t * c[0] + t * t * b[0], u * u * a[1] + 2 * u * t * c[1] + t * t * b[1], u * u * a[2] + 2 * u * t * c[2] + t * t * b[2]]);
      }
    };
    const n = P.length;
    if (s.closed) {
      for (let i = 0; i < n; i++) quad(mid(P[(i + n - 1) % n], P[i]), P[i], mid(P[i], P[(i + 1) % n]));
    } else {
      out.push(P[0].slice());
      let from = P[0];
      for (let i = 1; i < n - 1; i++) { const m = mid(P[i], P[i + 1]); quad(from, P[i], m); from = m; }
      out.push(P[n - 1].slice());
    }
    return out;
  }
  // n points spread evenly along a shape's outline
  function resample(s, n) {
    const P = flattenPts(s), closed = s.closed && P.length > 2;
    if (P.length === 1) return Array.from({ length: n }, () => P[0].slice());
    // straight-sided shapes: every corner is kept as a point, the rest spread along the sides
    const edges = closed ? P.length : P.length - 1, m = closed ? n : n - 1;
    if (!s.smooth && !hasHandles(s.pts) && edges <= m) {
      const len = [];
      for (let i = 0; i < edges; i++) { const a = P[i], b = P[(i + 1) % P.length]; len.push(Math.hypot(b[0] - a[0], b[1] - a[1])); }
      const tot = len.reduce((x, y) => x + y, 0) || 1;
      const cnt = len.map(l => Math.max(1, Math.round(l / tot * m)));
      let diff = m - cnt.reduce((x, y) => x + y, 0);
      while (diff !== 0) { // fix rounding on the longest (or most-split) side
        let k = 0;
        for (let i = 1; i < edges; i++) if (diff > 0 ? len[i] / cnt[i] > len[k] / cnt[k] : cnt[i] > cnt[k]) k = i;
        if (diff < 0 && cnt[k] <= 1) break;
        cnt[k] += diff > 0 ? 1 : -1; diff += diff > 0 ? -1 : 1;
      }
      if (diff === 0) {
        const out = [];
        for (let i = 0; i < edges; i++) {
          const a = P[i], b = P[(i + 1) % P.length];
          for (let k = 0; k < cnt[i]; k++) { const t = k / cnt[i]; out.push([lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]); }
        }
        if (!closed) out.push(P[P.length - 1].slice(0, 3));
        return out;
      }
    }
    const seq = closed ? P.concat([P[0]]) : P;
    const cum = [0];
    for (let i = 1; i < seq.length; i++) cum.push(cum[i - 1] + Math.hypot(seq[i][0] - seq[i - 1][0], seq[i][1] - seq[i - 1][1]));
    const total = cum[cum.length - 1] || 1, out = [];
    let j = 1;
    for (let k = 0; k < n; k++) {
      const d = closed ? total * k / n : total * k / Math.max(1, n - 1);
      while (j < seq.length - 1 && cum[j] < d) j++;
      const a = seq[j - 1], b = seq[j], span = cum[j] - cum[j - 1] || 1, t = Math.max(0, Math.min(1, (d - cum[j - 1]) / span));
      out.push([lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]);
    }
    return out;
  }
  const centroid = s => {
    const n = s.pts.length || 1;
    return [s.pts.reduce((a, p) => a + p[0], 0) / n, s.pts.reduce((a, p) => a + p[1], 0) / n];
  };
  // Pair two shapes point by point, turning B so its points line up with A's.
  function alignPair(a, b, hints = []) {
    const n = Math.min(240, Math.max(a.smooth || b.smooth ? 64 : 4, a.pts.length * 4, b.pts.length * 4));
    const A = resample(a, n);
    let B = resample(b, n);
    if (hints.length && a.pts.length > 1 && b.pts.length > 1) return { a, b, A, B: hintedB(A, B, a.closed && b.closed, hints) };
    const cost = Q => { let c = 0; for (let i = 0; i < n; i += 2) c += Math.hypot(A[i][0] - Q[i][0], A[i][1] - Q[i][1]); return c; };
    if (a.closed && b.closed) {
      let best = Infinity, bestQ = B;
      for (const Q0 of [B, B.slice().reverse()]) {
        for (let sh = 0; sh < n; sh += Math.max(1, n >> 6)) {
          const Q = Q0.slice(sh).concat(Q0.slice(0, sh)), c = cost(Q);
          if (c < best) { best = c; bestQ = Q; }
        }
      }
      B = bestQ;
    } else {
      const R = B.slice().reverse();
      if (cost(R) < cost(B)) B = R;
    }
    return { a, b, A, B };
  }
  // Shape hints: a point on the first drawing (h.a) and the point on the second drawing it
  // becomes (h.b). B's points are re-spaced so each hint lands exactly on its partner and the
  // outline between two hints maps to the outline between their partners.
  const nearestIdx = (P, q) => { let bi = 0, bd = Infinity; P.forEach((p, i) => { const d = Math.hypot(p[0] - q[0], p[1] - q[1]); if (d < bd) { bd = d; bi = i; } }); return bi; };
  function hintedB(A, B, closed, hints) {
    const n = A.length;
    const at = (Q, pos) => { // a point part-way along Q
      if (closed) pos = ((pos % n) + n) % n; else pos = Math.max(0, Math.min(n - 1, pos));
      const i = Math.floor(pos), j = closed ? (i + 1) % n : Math.min(n - 1, i + 1), t = pos - i;
      return [lerp(Q[i][0], Q[j][0], t), lerp(Q[i][1], Q[j][1], t), lerp(Q[i][2], Q[j][2], t)];
    };
    const mk = Q => hints.map(h => ({ ia: nearestIdx(A, h.a), ib: nearestIdx(Q, h.b) })).sort((x, y) => x.ia - y.ia)
      .filter((h, i, arr) => !i || h.ia !== arr[i - 1].ia);
    const R = B.slice().reverse();
    if (closed) {
      const gap = (x, y) => (((y - x) % n) + n) % n || n;
      // pick the direction in which the hints go round B in the same order as round A
      const loops = H => H.length < 2 ? 1 : H.reduce((sum, h, k) => sum + gap(h.ib, H[(k + 1) % H.length].ib), 0) / n;
      let Q = B, H = mk(B);
      const HR = mk(R);
      if (H.length < 2) {
        const c = (Qx, Hx) => { const sh = Hx[0].ib - Hx[0].ia; let s = 0; for (let i = 0; i < n; i += 2) { const q = at(Qx, i + sh); s += Math.hypot(A[i][0] - q[0], A[i][1] - q[1]); } return s; };
        if (c(R, HR) < c(B, H)) { Q = R; H = HR; }
      } else if (loops(H) !== 1 && loops(HR) === 1) { Q = R; H = HR; }
      return A.map((_, i) => {
        let k = H.length - 1;
        for (let m = 0; m < H.length; m++) if (H[m].ia <= i) k = m;
        const h0 = H[k], h1 = H[(k + 1) % H.length];
        const t = ((((i - h0.ia) % n) + n) % n) / gap(h0.ia, h1.ia);
        return at(Q, h0.ib + t * gap(h0.ib, h1.ib));
      });
    }
    // open lines: ends stay ends; hints in between
    let Q = B, H = mk(B);
    if (H.length >= 2 ? H[H.length - 1].ib < H[0].ib : Math.hypot(A[0][0] - B[n - 1][0], A[0][1] - B[n - 1][1]) < Math.hypot(A[0][0] - B[0][0], A[0][1] - B[0][1])) { Q = R; H = mk(R); }
    const anchors = [{ ia: 0, ib: 0 }].concat(H.filter(h => h.ia > 0 && h.ia < n - 1), [{ ia: n - 1, ib: n - 1 }]);
    return A.map((_, i) => {
      let k = 0;
      while (k < anchors.length - 2 && anchors[k + 1].ia <= i) k++;
      const h0 = anchors[k], h1 = anchors[k + 1], t = (i - h0.ia) / Math.max(1, h1.ia - h0.ia);
      return at(Q, lerp(h0.ib, h1.ib, t));
    });
  }
  // Which pair of shapes each hint belongs to: the shape nearest its point on each drawing.
  function hintsForPairs(va, vb, hints) {
    const out = new Map();
    for (const h of hints || []) {
      let ia = -1, da = 30, ib = -1, db = 30;
      va.forEach((sh, i) => { const d = shapeDist({ ...sh, fill: null }, { x: h.a[0], y: h.a[1] }, scratchCtx); if (d < da) { da = d; ia = i; } });
      vb.forEach((sh, i) => { const d = shapeDist({ ...sh, fill: null }, { x: h.b[0], y: h.b[1] }, scratchCtx); if (d < db) { db = d; ib = i; } });
      if (ia >= 0 && ia === ib) { if (!out.has(ia)) out.set(ia, []); out.get(ia).push(h); }
    }
    return out;
  }
  function morphPairs(va, vb, hints) {
    const pairs = [], byPair = hintsForPairs(va, vb, hints);
    for (let i = 0; i < Math.max(va.length, vb.length); i++) {
      let a = va[i], b = vb[i];
      // no partner: grow from (or shrink to) a point at its middle
      if (!a) { const c = centroid(b); a = { ...b, pts: [[c[0], c[1], 0]], alpha: 0, fillAlpha: 0 }; }
      if (!b) { const c = centroid(a); b = { ...a, pts: [[c[0], c[1], 0]], alpha: 0, fillAlpha: 0 }; }
      pairs.push(alignPair(a, b, va[i] && vb[i] ? byPair.get(i) || [] : []));
    }
    return pairs;
  }
  function morphAt(pairs, t) {
    return pairs.map(({ a, b, A, B }) => {
      const near = t < 0.5 ? a : b;
      const fa = a.fill ? (a.fillAlpha == null ? 1 : a.fillAlpha) : 0, fb = b.fill ? (b.fillAlpha == null ? 1 : b.fillAlpha) : 0;
      const closed = a.closed || b.closed;
      return {
        pts: A.map((p, i) => [lerp(p[0], B[i][0], t), lerp(p[1], B[i][1], t), lerp(p[2], B[i][2], t)]),
        color: lerpColor(a.color, b.color, t), size: lerp(a.size, b.size, t),
        alpha: lerp(a.alpha == null ? 1 : a.alpha, b.alpha == null ? 1 : b.alpha, t),
        closed, smooth: a.smooth || b.smooth,
        line: a.line !== false || b.line !== false,
        fill: closed && (a.fill || b.fill) ? lerpColor(a.fill || b.fill, b.fill || a.fill, t) : null,
        fillAlpha: lerp(fa, fb, t),
        ...(a.taper || b.taper ? { taper: [0, 1].map(k => lerp(a.taper ? a.taper[k] : 0, b.taper ? b.taper[k] : 0, t)) } : {}),
        ...(near.style && near.style !== 'solid' ? { style: near.style } : {}),
        ...(a.grad || b.grad ? { grad: {
          type: (near.grad || a.grad || b.grad).type,
          to: lerpColor(a.grad ? a.grad.to : a.fill || b.fill, b.grad ? b.grad.to : b.fill || a.fill, t),
          angle: lerp(a.grad ? a.grad.angle || 0 : (b.grad.angle || 0), b.grad ? b.grad.angle || 0 : (a.grad.angle || 0), t),
        } } : {}),
        ...(near.line === false && (a.line === false) === (b.line === false) ? { line: false } : {}),
      };
    });
  }
  // The shapes a shape tween shows on frame f (null when it can't morph).
  function shapeTweenVec(layer, tw, f) {
    const A = layer.cels[tw.start] && layer.cels[tw.start].vec, Bc = layer.cels[tw.end + 1], B = Bc && Bc.vec;
    if (!A || !B) return null;
    const hk = JSON.stringify(tw.hints || []);
    if (!tw._cache || tw._cache.A !== A || tw._cache.B !== B || tw._cache.hk !== hk) tw._cache = { A, B, hk, pairs: morphPairs(A, B, tw.hints) };
    const t = easeFn(tw.ease, tw.curve)((f - tw.start) / (tw.end + 1 - tw.start));
    return morphAt(tw._cache.pairs, t);
  }
  function drawShapeTween(ctx, layer, tw, f) {
    const v = f === tw.start ? null : shapeTweenVec(layer, tw, f);
    if (v) drawShapes(ctx, v);
    else if (layer.cels[tw.start]) ctx.drawImage(layer.cels[tw.start], 0, 0);
  }

  // The tween on the current layer/frame, and which end of it (if any) can be edited here.
  function editTarget() {
    const layer = curLayer();
    const tw = tweenAt(layer, state.frame);
    if (!tw || tw.shape) return null;
    const src = layer.cels[tw.start];
    const box = src && contentBox(src);
    if (!box) return null;
    const which = state.frame === tw.start ? 'from' : state.frame === tw.end ? 'to'
      : (tw.mid || []).find(m => m.f === state.frame) || null;
    return { layer, tw, box, which, T: which ? keyOf(tw, which) : tweenTransformAt(tw, state.frame) };
  }

  // ---------- Project ----------
  function newProject(w, h, bg, fps) {
    if (galReady && !galOpening) setGalleryCurrent(null, '');
    projectToken = Math.random();
    state.w = w; state.h = h; state.bg = bg; state.fps = fps;
    state.frameCount = 1; state.frame = 0; state.layer = 0;
    layerSeq = 1;
    state.layers = [makeLayer()];
    state.sounds = []; selSound = null;
    state.camera = [];
    state.labels = []; state.range = null;
    state.guides = { x: [], y: [] };
    state.symbols = []; symSeq = 1;
    editing = null; $('symBar').hidden = true;
    undoStack = []; redoStack = [];
    scenes = [{ name: 'Scene 1', data: null }]; sceneIdx = 0;
    dirty = false;
    setupCanvases();
    $('fps').value = fps;
    zoomFit();
    refresh();
    setStatus(`New project ${w}×${h}`);
  }

  function setupCanvases() {
    stage.width = overlay.width = state.w;
    stage.height = overlay.height = state.h;
    strokeCanvas = makeCanvas(); strokeCtx = strokeCanvas.getContext('2d');
    scratch = makeCanvas(); scratchCtx = scratch.getContext('2d');
    bufSets = [];
  }

  // ---------- History ----------
  function commit(action) {
    action.do();
    undoStack.push(action);
    while (undoStack.length > MAX_HISTORY) undoStack.shift();
    redoStack = [];
    markDirty();
    refresh();
  }
  // Several changes as one undo step: run fn (which may commit several times), then join what it committed
  function groupUndo(label, fn) {
    const n = undoStack.length;
    fn();
    const acts = undoStack.splice(n);
    if (!acts.length) return;
    undoStack.push({ label, do() { acts.forEach(a => a.do()); }, undo() { acts.slice().reverse().forEach(a => a.undo()); } });
    refresh();
  }
  const busy = () => stroke || xform || moving || sel || marquee || camDrag || instDrag || vdrag || pose || boneDrag || hintDrag || skinDrag;
  function undo() {
    if (sel && !selDrag && !marquee) { undoSelection(); return; } // the floating piece first
    if (busy()) return;
    const a = undoStack.pop();
    if (!a) return;
    a.undo(); redoStack.push(a); markDirty(); refresh();
    setStatus(`Undo: ${a.label}`);
  }
  function redo() {
    if (busy()) return;
    const a = redoStack.pop();
    if (!a) return;
    a.do(); undoStack.push(a); markDirty(); refresh();
    setStatus(`Redo: ${a.label}`);
  }
  // History panel: jump straight to any step, back or forward.
  function jumpHistory(pos) {
    if (busy()) return;
    stopPlay();
    let n = 0;
    while (undoStack.length > pos) { const a = undoStack.pop(); a.undo(); redoStack.push(a); n--; }
    while (undoStack.length < pos && redoStack.length) { const a = redoStack.pop(); a.do(); undoStack.push(a); n++; }
    if (!n) return;
    markDirty(); refresh();
    setStatus(n < 0 ? `Went back ${-n} step${n === -1 ? '' : 's'}` : `Went forward ${n} step${n === 1 ? '' : 's'}`);
  }
  let histSig = null;
  function renderHistory() {
    const list = $('histList');
    if (!list) return;
    const sig = [undoStack.length, redoStack.length, undoStack[undoStack.length - 1], redoStack[redoStack.length - 1]];
    if (histSig && sig.every((v, i) => v === histSig[i])) return;
    histSig = sig;
    const items = [{ label: undoStack.length >= MAX_HISTORY ? '… (older steps are forgotten)' : 'Start' }]
      .concat(undoStack, redoStack.slice().reverse());
    const cur = undoStack.length;
    list.innerHTML = '';
    items.forEach((a, i) => {
      const d = document.createElement('div');
      d.className = 'hist-item' + (i === cur ? ' current' : i > cur ? ' future' : '');
      d.textContent = a.label || 'Change';
      d.setAttribute('role', 'option');
      d.setAttribute('aria-selected', i === cur ? 'true' : 'false');
      d.setAttribute('aria-label', (a.label || 'Change') + (i === cur ? ' (current step)' : i > cur ? ' (undone)' : ''));
      d.title = i === cur ? 'You are here' : i < cur ? 'Go back to just after this step' : 'Redo up to this step';
      d.onclick = () => jumpHistory(i);
      list.appendChild(d);
    });
    const here = list.children[cur];
    if (here) here.scrollIntoView({ block: 'nearest' });
  }

  // The pixels an undo step keeps (an ImageData), packed a moment later; unpacked again only to undo or redo.
  const heldImgs = new Set(); // weak references, only to measure: steps dropped from the history are freed
  function heldImg(img) {
    if (!(img instanceof ImageData)) return () => img;
    const h = { img, rle: null, W: img.width, H: img.height };
    heldImgs.add(new WeakRef(h));
    setTimeout(() => {
      if (!h.img) return;
      const rle = rleEncode(new Uint32Array(h.img.data.buffer, h.img.data.byteOffset, h.img.data.length / 4));
      if (rle.byteLength < h.img.data.byteLength * 0.7) { h.rle = rle; h.img = null; }
    }, 1500);
    return () => {
      if (h.img) return h.img;
      const out = new ImageData(h.W, h.H);
      rleDecode(h.rle, new Uint32Array(out.data.buffer));
      return out;
    };
  }
  function undoMemory() { let live = 0, packed = 0, n = 0; heldImgs.forEach(r => { const h = r.deref(); if (!h) { heldImgs.delete(r); return; } n++; if (h.img) live += h.img.data.byteLength; else if (h.rle) packed += h.rle.byteLength; }); return { copies: n, liveBytes: live, packedBytes: packed }; }
  function celAction(label, layer, f, before0, after0) {
    const before = heldImg(before0), after = heldImg(after0), spot = celSpot(layer, f);
    const focus = () => {
      state.frame = f;
      const i = state.layers.indexOf(layer);
      if (i >= 0) state.layer = i;
    };
    return {
      label,
      do() { applyCel(layer, f, after(), spot.range, spot.canvas); spot.seen(); focus(); },
      undo() { applyCel(layer, f, before(), spot.range, spot.canvas); spot.back(); focus(); },
    };
  }
  // Where a drawing sits, for an undo step: its frames, its canvas (put back as the same one, since other
  // undo steps know it) and the layer's blank keyframes as they were.
  function celSpot(layer, f) {
    const { bk, tail } = layer;
    const s = {
      range: layer.cels[f] ? heldRun(layer, f) : emptyRun(layer, f), canvas: layer.cels[f] || null,
      seen() { if (!s.canvas && layer.cels[f]) { s.canvas = layer.cels[f]; } if (s.canvas) trackCanvas(s.canvas); },
      back() { if (bk) layer.bk = bk; else delete layer.bk; if (tail == null) delete layer.tail; else layer.tail = tail; },
    };
    return s;
  }

  // ---------- Rendering ----------
  // One layer's picture on frame f (with the stroke being drawn and a floating selection, live).
  function drawLayer(ctx, layer, f, opts) {
    if (layer.inst) { drawInstance(ctx, layer, f, opts); return; }
    const cel = layer.cels[f];
    const tw = tweenAt(layer, f);
    if (stroke && opts.live && layer === stroke.layer && f === stroke.frame) {
      scratchCtx.clearRect(0, 0, state.w, state.h);
      if (cel) scratchCtx.drawImage(cel, 0, 0);
      mergeStroke(scratchCtx);
      ctx.drawImage(scratch, 0, 0);
    } else if (sel && layer === sel.layer && f === sel.frame) {
      if (cel) ctx.drawImage(cel, 0, 0); // the drawing with the selected part lifted out
      drawFloat(ctx, sel);               // the lifted part, where it has been moved to
    } else if (layer.skin) {
      if (cel) drawShapes(ctx, skinVec(layer, f));
    } else if (tw && tw.shape) {
      drawShapeTween(ctx, layer, tw, f);
    } else if (tw) {
      drawTween(ctx, layer, tw, f);
    } else if (cel) {
      if (opts.sharp && cel.vec) drawShapes(ctx, cel.vec); // enlarged export: redraw the lines sharp
      else ctx.drawImage(cel, 0, 0);
    }
  }

  // Layer kinds: 'normal'; 'guide' (shown while you work, never exported); 'mask' (its drawing
  // is not shown itself: the layer directly below it shows only where the mask has paint).
  // A layer in a folder (layer.folder = the folder layer) is hidden or locked with its folder too.
  const shown = l => l.visible && (!l.folder || l.folder.visible);
  const isLocked = l => l.locked || !!(l.folder && l.folder.locked);
  // A layer is masked by the mask layer above it: the one just under a mask always is, and the
  // layers under that one too when they are marked as masked (layer.masked), like a group under the mask.
  const maskOver = (i, layers = state.layers) => {
    const l = layers[i];
    if (!l || l.type === 'mask' || l.type === 'folder') return null;
    let j = i + 1;
    if (!(layers[j] && layers[j].type === 'mask') && !l.masked) return null;
    while (j < layers.length && layers[j].type !== 'mask') { if (!layers[j].masked && !(layers[j + 1] && layers[j + 1].type === 'mask')) return null; j++; }
    return layers[j] || null;
  };
  const maskedBy = (i, layers = state.layers) => { const m = maskOver(i, layers); return m && shown(m) ? m : null; };
  // While you work, a mask shows only when its layer is locked (like in other animation apps); exports always use it.
  const maskOn = (mask, opts) => !opts.live || isLocked(mask);

  // Work canvases for masks and symbol effects, one set per nesting depth (a symbol inside
  // a symbol draws at depth 2, and must not reuse the canvases its parent is still using).
  let bufSets = [];
  // bufRes: how many pixels the work canvases have per stage pixel (more when exporting enlarged,
  // so masked layers and symbol copies with effects stay sharp). drawScale: the export's scale,
  // so effect sizes (blur, shadow) grow with it.
  let bufRes = 1, drawScale = 1;
  const bufPrep = x => { x.setTransform(bufRes, 0, 0, bufRes, 0, 0); x.clearRect(0, 0, state.w, state.h); };
  function bufs(depth) {
    if (bufSets.res !== bufRes) { bufSets = []; bufSets.res = bufRes; }
    if (!bufSets[depth]) {
      const mk = () => { const c = makeCanvas(Math.round(state.w * bufRes), Math.round(state.h * bufRes)); return [c, c.getContext('2d')]; };
      const [layerC, layerX] = mk(), [maskC, maskX] = mk(), [tmpC, tmpX] = mk();
      bufSets[depth] = { layerC, layerX, maskC, maskX, tmpC, tmpX };
    }
    return bufSets[depth];
  }

  function drawFrameLayers(ctx, f, opts = {}, layers = state.layers) {
    const b = bufs(opts.depth || 0);
    if (opts.layers !== layers) opts = { ...opts, layers }; // symbol copies look up their parents here
    const one = (layer, i) => {
      if (opts.only && layers === state.layers && layer !== opts.only) return; // exporting one layer
      if ((!shown(layer) && layer !== opts.only) || layer.type === 'folder') return;
      if (layer.type === 'mask') { // an unlocked mask is drawn like any layer, so you can see and change it
        if (opts.live && !isLocked(layer) && !(opts.only && layers === state.layers && layer !== opts.only)) drawLayer(ctx, layer, f, opts);
        return;
      }
      if (layer.type === 'guide' && !opts.live) return;
      if (layer.outline && opts.live && layers === state.layers) { drawOutlined(ctx, layer, f, opts); return; }
      if (layer.ref && opts.live) {
        ctx.save();
        ctx.globalAlpha = layer.refAlpha != null ? layer.refAlpha : 0.5;
        drawLayer(ctx, layer, f, opts);
        ctx.restore();
        return;
      }
      const mask = maskedBy(i, layers);
      if (!mask || !maskOn(mask, opts)) { drawLayer(ctx, layer, f, opts); return; }
      bufPrep(b.layerX);
      drawLayer(b.layerX, layer, f, opts);
      bufPrep(b.maskX);
      drawLayer(b.maskX, mask, f, opts);
      b.layerX.setTransform(1, 0, 0, 1, 0, 0);
      b.layerX.globalCompositeOperation = 'destination-in';
      b.layerX.drawImage(b.maskC, 0, 0);
      b.layerX.globalCompositeOperation = 'source-over';
      ctx.drawImage(b.layerC, 0, 0, state.w, state.h);
    };
    layers.forEach((layer, i) => {
      // a see-through layer is faded while you work (never in exports), so you can draw against it
      const see = opts.live && layers === state.layers && layer.see;
      if (!see) { one(layer, i); return; }
      ctx.save(); ctx.globalAlpha *= see / 100; one(layer, i); ctx.restore();
    });
  }

  // The frame an onion skin shows k frames away (looping round when Loop is on), or -1.
  function onionFrame(f) {
    const n = state.frameCount;
    if (f >= 0 && f < n) return f;
    if (!state.loop || n <= onionSet.before + onionSet.after + 1) return -1;
    return ((f % n) + n) % n;
  }
  // Outline view: a layer drawn as just the edges of its drawing, in the layer's colour.
  let outlineBufs = null;
  function drawOutlined(ctx, layer, f, opts) {
    if (!outlineBufs || outlineBufs.a.width !== state.w || outlineBufs.a.height !== state.h) {
      const a = makeCanvas(), b = makeCanvas();
      outlineBufs = { a, b, ax: a.getContext('2d'), bx: b.getContext('2d') };
    }
    const { a, b, ax, bx } = outlineBufs, col = layerColor(layer), d = Math.max(1, 1.2 / (state.zoom || 1));
    ax.clearRect(0, 0, state.w, state.h);
    drawLayer(ax, layer, f, opts);
    ax.globalCompositeOperation = 'source-in';
    ax.fillStyle = col;
    ax.fillRect(0, 0, state.w, state.h);
    ax.globalCompositeOperation = 'source-over';
    bx.clearRect(0, 0, state.w, state.h);
    [[-d, 0], [d, 0], [0, -d], [0, d]].forEach(([x, y]) => bx.drawImage(a, x, y));
    bx.globalCompositeOperation = 'destination-out';
    bx.drawImage(a, 0, 0);
    bx.globalCompositeOperation = 'source-over';
    ctx.save();
    ctx.globalAlpha = 0.1;
    ctx.drawImage(a, 0, 0);
    ctx.globalAlpha = 1;
    ctx.drawImage(b, 0, 0);
    ctx.restore();
  }

  let onionOutline = null;
  function drawOnion(ctx, f, tint, alpha) {
    if (f < 0 || f >= state.frameCount || f === state.frame) return;
    scratchCtx.clearRect(0, 0, state.w, state.h);
    if (onionSet.current) { const l = curLayer(); if (l && shown(l) && l.type !== 'folder') drawLayer(scratchCtx, l, f, {}); }
    else drawFrameLayers(scratchCtx, f);
    scratchCtx.globalCompositeOperation = 'source-atop';
    scratchCtx.fillStyle = tint;
    scratchCtx.fillRect(0, 0, state.w, state.h);
    scratchCtx.globalCompositeOperation = 'source-over';
    let src = scratch;
    if (onionSet.outline) { // only the edges of the drawing
      if (!onionOutline || onionOutline.width !== state.w || onionOutline.height !== state.h) onionOutline = makeCanvas();
      const ox = onionOutline.getContext('2d'), d = 1.5;
      ox.clearRect(0, 0, state.w, state.h);
      [[-d, 0], [d, 0], [0, -d], [0, d]].forEach(([x, y]) => ox.drawImage(scratch, x, y));
      ox.globalCompositeOperation = 'destination-out'; ox.drawImage(scratch, 0, 0); ox.globalCompositeOperation = 'source-over';
      src = onionOutline; alpha = Math.min(1, alpha * 2.5);
    }
    ctx.globalAlpha = alpha;
    ctx.drawImage(src, 0, 0);
    ctx.globalAlpha = 1;
  }

  // ---------- Symbols ----------
  // A symbol is a reusable animation with its own layers and frames, kept in the Library:
  //   { id, name, layers: [layer…], frameCount }
  // It is placed with an instance layer: a layer whose `inst` says which symbol it shows,
  // on which frames, and how (placed, scaled, faded and tinted, animated with instance keys):
  //   inst = { sym, start, end, first (symbol frame shown on `start`), mode: 'loop'|'once'|'single',
  //            tint ('#rrggbb'), tintAmt (0..1), keys: [{ f, x, y, s, rot, alpha, ease }] }
  // x, y is where the centre of the symbol's canvas goes.
  let symSeq = 1;
  let editing = null; // editing a symbol: { sym, stash (the main timeline, put away) }
  let instDrag = null;
  const symFrames = sym => (editing && editing.sym === sym ? state.frameCount : sym.frameCount);
  const identInst = () => ({ x: state.w / 2, y: state.h / 2, s: 1, rot: 0, alpha: 1 });

  function instAt(inst, f) {
    if (instDrag && instDrag.inst === inst && f === state.frame) return instDrag.cur;
    if (pose && f === state.frame && pose.cur.has(inst)) return pose.cur.get(inst);
    const k = keyedAt(inst, f);
    return inst.path ? onPath(inst, f, k) : k;
  }
  // Each property can have its own curve to the next key: key.pe = { x | y | s | rot | alpha:
  // an ease name, or [x1, y1, x2, y2] for a custom curve (like CSS cubic-bezier) }.
  function bezEase(c) {
    const x1 = Math.max(0, Math.min(1, c[0])), y1 = c[1], x2 = Math.max(0, Math.min(1, c[2])), y2 = c[3];
    const B = (u, p1, p2) => 3 * (1 - u) * (1 - u) * u * p1 + 3 * (1 - u) * u * u * p2 + u * u * u;
    return t => {
      if (t <= 0) return 0;
      if (t >= 1) return 1;
      let lo = 0, hi = 1, u = t;
      for (let i = 0; i < 28; i++) { u = (lo + hi) / 2; if (B(u, x1, x2) < t) lo = u; else hi = u; }
      return B(u, y1, y2);
    };
  }
  const easeOf = (k, n) => {
    const e = k.pe && k.pe[n];
    if (Array.isArray(e)) return bezEase(e);
    return EASES[e] || EASES[k.ease] || EASES.inout;
  };
  function keyedAt(inst, f) {
    const keys = inst.keys;
    if (!keys.length) return identInst();
    if (f <= keys[0].f) return keys[0];
    let a = keys[0], b = null;
    for (const k of keys) { if (k.f <= f) a = k; else { b = k; break; } }
    if (!b || a.hold) return a; // no classic tween from this key: it holds until the next
    const u = (f - a.f) / (b.f - a.f), T = n => easeOf(a, n)(u);
    const mix = n => (a[n] || 0) + ((b[n] || 0) - (a[n] || 0)) * T(n);
    return { x: mix('x'), y: mix('y'), s: a.s * Math.pow(b.s / a.s, T('s')), rot: mix('rot'), alpha: mix('alpha'), rx: mix('rx'), ry: mix('ry') };
  }
  const instKeyAt = (inst, f) => inst.keys.find(k => k.f === f) || null;

  // Motion along a path: inst.path = a vector layer; its first line is the path. The copy's centre
  // rides along it from the first key to the last (each key's ease shapes its stretch);
  // inst.orient turns it to face the way it moves, inst.pathRev runs the path backwards.
  function flattenLine(sh) {
    const pts = sh.pts, out = [];
    if (pts.length < 2) return out;
    if (hasHandles(pts)) {
      const n = pts.length, segs = sh.closed ? n : n - 1;
      out.push([pts[0][0], pts[0][1]]);
      for (let i = 0; i < segs; i++) {
        const a = pts[i], b = pts[(i + 1) % n], c1 = hOut(a), c2 = hIn(b);
        for (let k = 1; k <= 16; k++) {
          const t = k / 16, u = 1 - t;
          out.push([u * u * u * a[0] + 3 * u * u * t * c1[0] + 3 * u * t * t * c2[0] + t * t * t * b[0],
            u * u * u * a[1] + 3 * u * u * t * c1[1] + 3 * u * t * t * c2[1] + t * t * t * b[1]]);
        }
      }
      return out;
    }
    const quad = (p0, c, p1) => { for (let k = 1; k <= 8; k++) { const t = k / 8, u = 1 - t; out.push([u * u * p0[0] + 2 * u * t * c[0] + t * t * p1[0], u * u * p0[1] + 2 * u * t * c[1] + t * t * p1[1]]); } };
    const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    if (!sh.smooth || pts.length < 3) {
      pts.forEach(q => out.push([q[0], q[1]]));
      if (sh.closed) out.push([pts[0][0], pts[0][1]]);
    } else if (sh.closed) {
      const n = pts.length;
      let m = mid(pts[n - 1], pts[0]);
      out.push(m);
      for (let i = 0; i < n; i++) { const m2 = mid(pts[i], pts[(i + 1) % n]); quad(m, pts[i], m2); m = m2; }
    } else {
      out.push([pts[0][0], pts[0][1]]);
      let m = pts[0];
      for (let i = 1; i < pts.length - 1; i++) { const m2 = mid(pts[i], pts[i + 1]); quad(m, pts[i], m2); m = m2; }
      out.push([pts[pts.length - 1][0], pts[pts.length - 1][1]]);
    }
    return out;
  }
  const pathCache = new WeakMap();
  function pathOf(layer, f) {
    if (!layer || !layer.vector || !layer.cels) return null;
    let v = vecOf(layer.cels[Math.min(f, layer.cels.length - 1)]);
    if (!v || !v.length) { const c = layer.cels.find(c => vecOf(c) && vecOf(c).length); v = c && vecOf(c); }
    if (!v || !v.length) return null;
    const sh = v[0], sig = JSON.stringify(sh.pts) + sh.closed + sh.smooth;
    const hit = pathCache.get(sh);
    if (hit && hit.sig === sig) return hit.path;
    const pts = flattenLine(sh), len = [0];
    for (let i = 1; i < pts.length; i++) len.push(len[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const path = pts.length > 1 && len[len.length - 1] > 0 ? { pts, len, total: len[len.length - 1] } : null;
    pathCache.set(sh, { sig, path });
    return path;
  }
  // The point and direction (degrees) at fraction u (0..1) of the way along.
  function pathPoint(path, u) {
    const d = Math.max(0, Math.min(1, u)) * path.total, L = path.len;
    let i = 1;
    while (i < L.length - 1 && L[i] < d) i++;
    const a = path.pts[i - 1], b = path.pts[i], t = L[i] > L[i - 1] ? (d - L[i - 1]) / (L[i] - L[i - 1]) : 0;
    return { x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t, ang: Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI };
  }
  function onPath(inst, f, k) {
    const path = inst.path && pathOf(inst.path, f);
    if (path && !state.layers.includes(inst.path) && !state.symbols.some(sy => sy.layers.includes(inst.path)) && !scenes.some(sc => sc.data && sc.data.layers.includes(inst.path))) return k; // its path layer was deleted
    if (!path) return k;
    const keys = inst.keys;
    let u;
    if (keys.length < 2 || keys[keys.length - 1].f === keys[0].f) u = inst.end > inst.start ? (f - inst.start) / (inst.end - inst.start) : 0;
    else {
      const f0 = keys[0].f, fN = keys[keys.length - 1].f, U = g => (g - f0) / (fN - f0);
      if (f <= f0) u = 0; else if (f >= fN) u = 1;
      else {
        let a = keys[0], b = keys[1];
        for (let i = 0; i < keys.length - 1; i++) if (keys[i].f <= f) { a = keys[i]; b = keys[i + 1]; }
        const t = (EASES[a.ease] || EASES.inout)((f - a.f) / (b.f - a.f));
        u = U(a.f) + (U(b.f) - U(a.f)) * t;
      }
    }
    if (inst.pathRev) u = 1 - u;
    const q = pathPoint(path, u);
    return { ...k, x: q.x, y: q.y, rot: k.rot + (inst.orient ? q.ang + (inst.pathRev ? 180 : 0) : 0) };
  }

  // Which frame of the symbol an instance shows on frame f of its timeline.
  // Symbol types: a graphic follows the timeline (Play options below); a movie clip ('clip') plays
  // on its own from where its copy starts. While you work it rests on its first frame, like a still;
  // it plays when you play the animation and in exports.
  // Buttons show their up frame; the web page export draws the other states through btnState (inst → state).
  let btnState = null;
  const BTN_ACTIONS = ['play', 'stop', 'goPlay', 'goStop', 'link'];
  function symFrameFor(inst, f, still) {
    const n = symFrames(inst.sym);
    if (inst.sym.type === 'clip') return still ? 0 : (((f - inst.start) % n) + n) % n;
    if (inst.sym.type === 'button') { // 0 up, 1 over, 2 down, 3 hit (no hit frame: the up frame)
      const st = btnState && btnState.get(inst);
      return !st ? 0 : st === 3 ? (n > 3 ? 3 : 0) : Math.min(st, n - 1);
    }
    let pk = null; // a key that picks the symbol frame from here on (lip sync)
    for (const k of inst.keys) { if (k.f > f) break; if (k.sf != null) pk = k; }
    if (pk) {
      if (inst.mode === 'single') return Math.min(pk.sf, n - 1);
      const loc = pk.sf + f - pk.f;
      return inst.mode === 'once' ? Math.max(0, Math.min(loc, n - 1)) : ((loc % n) + n) % n;
    }
    const local = f - inst.start + inst.first;
    if (inst.mode === 'single') return Math.min(inst.first, n - 1);
    if (inst.mode === 'once') return Math.max(0, Math.min(local, n - 1));
    return ((local % n) + n) % n;
  }

  // Effects on a symbol copy: filters (blur, colour adjust, drop shadow, glow) and a blend mode.
  //   inst.fx = { blur, bright, contrast, sat, hue, shadow, shX, shY, shBlur, shColor, shAlpha,
  //               glow, glBlur, glColor, glAlpha }, inst.blend = a canvas blend mode name.
  const FX_DEFAULT = { blur: 0, bright: 100, contrast: 100, sat: 100, hue: 0, shadow: false, shX: 6, shY: 6, shBlur: 6, shColor: '#000000', shAlpha: 0.5, glow: false, glBlur: 10, glColor: '#fbbf24', glAlpha: 0.9, bevel: false, bvDist: 4, bvBlur: 3, bvAngle: 45, bvHi: '#ffffff', bvSh: '#000000', bvAlpha: 0.8 };
  const BLENDS = ['normal', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'lighter', 'color-dodge', 'color-burn', 'hard-light', 'soft-light', 'difference', 'exclusion', 'hue', 'saturation', 'color', 'luminosity'];
  const rgba = (hex, a) => { const [r, g, b] = hexToRgb(hex); return `rgba(${r},${g},${b},${Math.max(0, Math.min(1, a))})`; };
  // Effects on a frame. With inst.fxKeys, each key can keep its own (key.fx; a key without
  // them uses inst.fx) and they change smoothly between keys, with the key's ease.
  const FX_ON = [['shadow', 'shAlpha'], ['glow', 'glAlpha'], ['bevel', 'bvAlpha']];
  function mixHex(a, b, t) {
    const A = hexToRgb(a), B = hexToRgb(b);
    return '#' + A.map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, '0')).join('');
  }
  function fxAt(inst, f) {
    if (!inst.fxKeys || !inst.keys.length) return inst.fx;
    const keys = inst.keys, full = k => ({ ...FX_DEFAULT, ...(k.fx || inst.fx || {}) });
    if (f <= keys[0].f) return full(keys[0]);
    let a = keys[0], b = null;
    for (const k of keys) { if (k.f <= f) a = k; else { b = k; break; } }
    if (!b) return full(a);
    const A = full(a), B = full(b), t = (EASES[a.ease] || EASES.inout)((f - a.f) / (b.f - a.f)), out = {};
    FX_ON.forEach(([on, al]) => { // an effect that is off at one end fades in or out
      if (!A[on] && B[on]) Object.keys(FX_DEFAULT).forEach(k => { if (k !== on && FX_DEFAULT[k] !== undefined && k.slice(0, 2) === al.slice(0, 2)) A[k] = k === al ? 0 : B[k]; });
      if (A[on] && !B[on]) Object.keys(FX_DEFAULT).forEach(k => { if (k !== on && k.slice(0, 2) === al.slice(0, 2)) B[k] = k === al ? 0 : A[k]; });
    });
    Object.keys(FX_DEFAULT).forEach(k => {
      const d = FX_DEFAULT[k];
      out[k] = typeof d === 'boolean' ? (A[k] || B[k]) : typeof d === 'string' ? mixHex(A[k], B[k], t) : A[k] + (B[k] - A[k]) * t;
    });
    return out;
  }
  // Bevel: a light edge on the side facing the light and a shaded edge on the other, inside the drawing.
  let bevelBuf = null;
  function applyBevel(x, c, F) {
    if (!bevelBuf || bevelBuf.e.width !== c.width || bevelBuf.e.height !== c.height) {
      const e = makeCanvas(c.width, c.height), m = makeCanvas(c.width, c.height);
      bevelBuf = { e, ex: e.getContext('2d'), m, mx: m.getContext('2d') };
    }
    const { e, ex, m, mx } = bevelBuf, a = F.bvAngle * Math.PI / 180, d = Math.max(0, F.bvDist);
    const lx = -Math.cos(a), ly = -Math.sin(a); // towards the light (45°: up and left)
    [[F.bvHi, 1], [F.bvSh, -1]].forEach(([col, sg]) => {
      ex.globalCompositeOperation = 'source-over'; ex.clearRect(0, 0, e.width, e.height);
      ex.drawImage(c, 0, 0);
      ex.globalCompositeOperation = 'destination-out';
      ex.drawImage(c, -lx * d * sg, -ly * d * sg); // what's left: the edge facing that way
      ex.globalCompositeOperation = 'source-over';
      mx.globalCompositeOperation = 'source-over'; mx.clearRect(0, 0, m.width, m.height);
      mx.filter = F.bvBlur > 0 ? `blur(${F.bvBlur}px)` : 'none';
      mx.drawImage(e, 0, 0);
      mx.filter = 'none';
      mx.globalCompositeOperation = 'source-in';
      mx.fillStyle = rgba(col, F.bvAlpha);
      mx.fillRect(0, 0, m.width, m.height);
      mx.globalCompositeOperation = 'source-over';
      x.save(); x.setTransform(1, 0, 0, 1, 0, 0); x.globalCompositeOperation = 'source-atop'; x.drawImage(m, 0, 0); x.restore();
    });
  }
  function fxFilter(fx) {
    if (!fx) return 'none';
    const F = { ...FX_DEFAULT, ...fx }, parts = [], z = drawScale;
    if (F.bright !== 100) parts.push(`brightness(${F.bright / 100})`);
    if (F.contrast !== 100) parts.push(`contrast(${F.contrast / 100})`);
    if (F.sat !== 100) parts.push(`saturate(${F.sat / 100})`);
    if (F.hue) parts.push(`hue-rotate(${F.hue}deg)`);
    if (F.blur > 0) parts.push(`blur(${F.blur * z}px)`);
    if (F.glow) { const c = rgba(F.glColor, F.glAlpha); parts.push(`drop-shadow(0 0 ${F.glBlur * z / 2}px ${c})`, `drop-shadow(0 0 ${F.glBlur * z}px ${c})`); }
    if (F.shadow) parts.push(`drop-shadow(${F.shX * z}px ${F.shY * z}px ${F.shBlur * z}px ${rgba(F.shColor, F.shAlpha)})`);
    return parts.length ? parts.join(' ') : 'none';
  }

  // 3D tilt: the copy turns like a card around its turning point: rx (tilt X: top towards you or
  // away) and ry (tilt Y: a side towards you). inst.persp = viewing distance in px (0: flat, no perspective).
  const PERSP_DEFAULT = 1000;
  function tilt3d(inst, k) {
    const rx = (k.rx || 0) * Math.PI / 180, ry = (k.ry || 0) * Math.PI / 180;
    if (Math.abs(rx) < 1e-4 && Math.abs(ry) < 1e-4) return null;
    const pv = inst.pivot || [0, 0], cx = state.w / 2 + pv[0], cy = state.h / 2 + pv[1];
    const D = inst.persp != null ? inst.persp : PERSP_DEFAULT;
    if (!D) {
      const a = Math.cos(ry), c = Math.sin(rx) * Math.sin(ry), d = Math.cos(rx);
      return { flat: [a, 0, c, d, cx - a * cx - c * cy, cy - d * cy] };
    }
    return { cx, cy, rx, ry, D };
  }
  function proj3d(t, X, Y) {
    const u = X - t.cx, v = Y - t.cy, srx = Math.sin(t.rx), crx = Math.cos(t.rx), sry = Math.sin(t.ry), cry = Math.cos(t.ry);
    const x = u * cry + v * srx * sry, y = v * crx, z = -u * sry + v * srx * cry;
    const k = t.D / Math.max(t.D * 0.1, t.D + z);
    return [t.cx + x * k, t.cy + y * k];
  }
  const persBufs = [];
  function persBuf(depth) {
    if (!persBufs[depth]) { const c = makeCanvas(); persBufs[depth] = { c, x: c.getContext('2d') }; }
    const P = persBufs[depth];
    if (P.c.width !== state.w || P.c.height !== state.h) { P.c.width = state.w; P.c.height = state.h; }
    return P;
  }
  // Draw img onto ctx bent by proj3d, as a grid of small triangles.
  function meshDraw(ctx, img, t) {
    const N = 14, W = state.w, H = state.h, gx = i => (i / N) * W, gy = j => (j / N) * H;
    const pts = [];
    for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) pts.push(proj3d(t, gx(i), gy(j)));
    const P = (i, j) => pts[j * (N + 1) + i];
    const tri = (s0, s1, s2, d0, d1, d2, sx, sy, sw, sh) => {
      // grow the triangle a little so neighbours overlap and no seams show
      const mx = (d0[0] + d1[0] + d2[0]) / 3, my = (d0[1] + d1[1] + d2[1]) / 3;
      const grow = q => { const dx = q[0] - mx, dy = q[1] - my, L = Math.hypot(dx, dy) || 1; return [q[0] + dx / L * 0.7, q[1] + dy / L * 0.7]; };
      const [e0, e1, e2] = [grow(d0), grow(d1), grow(d2)];
      const [x0, y0] = s0, [x1, y1] = s1, [x2, y2] = s2, [u0, v0] = d0, [u1, v1] = d1, [u2, v2] = d2;
      const den = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
      if (!den) return;
      const a = ((u1 - u0) * (y2 - y0) - (u2 - u0) * (y1 - y0)) / den, c = ((u2 - u0) * (x1 - x0) - (u1 - u0) * (x2 - x0)) / den;
      const b = ((v1 - v0) * (y2 - y0) - (v2 - v0) * (y1 - y0)) / den, d = ((v2 - v0) * (x1 - x0) - (v1 - v0) * (x2 - x0)) / den;
      ctx.save();
      ctx.beginPath(); ctx.moveTo(e0[0], e0[1]); ctx.lineTo(e1[0], e1[1]); ctx.lineTo(e2[0], e2[1]); ctx.closePath(); ctx.clip();
      ctx.transform(a, b, c, d, u0 - a * x0 - c * y0, v0 - b * x0 - d * y0);
      ctx.drawImage(img, sx, sy, sw, sh, sx, sy, sw, sh);
      ctx.restore();
    };
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const sx = gx(i), sy = gy(j), sw = gx(i + 1) - sx, sh = gy(j + 1) - sy;
      const s00 = [sx, sy], s10 = [sx + sw, sy], s01 = [sx, sy + sh], s11 = [sx + sw, sy + sh];
      const ox = Math.max(0, sx - 1), oy = Math.max(0, sy - 1), ow = Math.min(W - ox, sw + 2), oh = Math.min(H - oy, sh + 2);
      tri(s00, s10, s11, P(i, j), P(i + 1, j), P(i + 1, j + 1), ox, oy, ow, oh);
      tri(s00, s11, s01, P(i, j), P(i + 1, j + 1), P(i, j + 1), ox, oy, ow, oh);
    }
  }

  function drawInstance(ctx, layer, f, opts) {
    const inst = layer.inst;
    if (!inst.sym || f < inst.start || f > inst.end || symFrames(inst.sym) < 1) return;
    const depth = (opts.depth || 0) + 1;
    if (depth > 6) return; // a symbol placed inside itself: stop
    const still = opts.still != null ? opts.still : !!opts.live && !state.playing;
    const k = instAt(inst, f), sf = symFrameFor(inst, f, still);
    const fx = fxAt(inst, f), filter = fxFilter(fx), blend = BLENDS.includes(inst.blend) && inst.blend !== 'normal' ? inst.blend : null;
    const bevel = !!(fx && fx.bevel && (fx.bvAlpha == null || fx.bvAlpha > 0));
    const tinted = inst.tintAmt > 0 || filter !== 'none' || !!blend || bevel; // drawn on its own first, then put down
    const b = tinted ? bufs(depth) : null;
    const target = tinted ? b.tmpX : ctx;
    if (tinted) bufPrep(target);
    target.save();
    if (!tinted) target.globalAlpha *= Math.max(0, Math.min(1, k.alpha));
    const m = worldMatrix(layer, f, opts.layers || state.layers);
    target.transform(m.a, m.b, m.c, m.d, m.e, m.f);
    const t3 = tilt3d(inst, k);
    if (t3 && t3.flat) { target.transform(...t3.flat); drawFrameLayers(target, sf, { depth, still, sharp: opts.sharp }, inst.sym.layers); }
    else if (t3) { // with perspective: draw it flat, then bend it onto the tilted card
      const P = persBuf(depth);
      P.x.clearRect(0, 0, state.w, state.h);
      drawFrameLayers(P.x, sf, { depth, still, sharp: opts.sharp }, inst.sym.layers);
      meshDraw(target, P.c, t3);
    } else drawFrameLayers(target, sf, { depth, still, sharp: opts.sharp }, inst.sym.layers);
    target.restore();
    if (tinted) {
      if (inst.tintAmt > 0) {
        b.tmpX.save();
        b.tmpX.globalCompositeOperation = 'source-atop';
        b.tmpX.globalAlpha = Math.min(1, inst.tintAmt);
        b.tmpX.fillStyle = inst.tint;
        b.tmpX.setTransform(1, 0, 0, 1, 0, 0);
        b.tmpX.fillRect(0, 0, b.tmpC.width, b.tmpC.height);
        b.tmpX.restore();
      }
      if (bevel) { const F = { ...FX_DEFAULT, ...fx }; applyBevel(b.tmpX, b.tmpC, { ...F, bvDist: F.bvDist * bufRes, bvBlur: F.bvBlur * bufRes }); }
      ctx.save();
      ctx.globalAlpha *= Math.max(0, Math.min(1, k.alpha));
      if (filter !== 'none') ctx.filter = filter;
      if (blend) ctx.globalCompositeOperation = blend;
      ctx.drawImage(b.tmpC, 0, 0, state.w, state.h);
      ctx.restore();
    }
  }

  // Parenting: a symbol copy can follow another symbol copy on the same timeline (its parent),
  // like a hand following an arm. inst.parent = the parent layer, inst.base = the parent's
  // placement (a matrix [a,b,c,d,e,f]) when they were linked, so linking doesn't make it jump.
  // On screen: parent now × (parent then)⁻¹ × its own placement.
  function instMatrix(inst, f) {
    const k = instAt(inst, f);
    const pv = inst.pivot || [0, 0]; // the turning point, from the symbol's centre (moved by the Bone tool)
    return new DOMMatrix().translate(k.x, k.y).rotate(k.rot).scale(k.s).translate(-state.w / 2 - pv[0], -state.h / 2 - pv[1]);
  }
  // The parent it follows, if that layer is still on this timeline.
  const parentOf = (layer, layers) => {
    const p = layer.inst && layer.inst.parent;
    return p && p.inst && layers.includes(p) ? p : null;
  };
  function worldMatrix(layer, f, layers, depth = 0) {
    const own = instMatrix(layer.inst, f);
    const p = depth < 10 ? parentOf(layer, layers) : null;
    if (!p) return own;
    return worldMatrix(p, f, layers, depth + 1).multiply(new DOMMatrix(layer.inst.base).inverse()).multiply(own);
  }
  // What a parent link adds on top of a copy's own placement (identity when it has none).
  function parentPart(layer, f, layers) {
    const p = parentOf(layer, layers);
    return p ? worldMatrix(p, f, layers).multiply(new DOMMatrix(layer.inst.base).inverse()) : new DOMMatrix();
  }
  // Would `child` following `parent` make a loop (parent already follows child)?
  function followsChain(parent, child) {
    for (let p = parent, n = 0; p && n < 20; p = p.inst && p.inst.parent, n++) if (p === child) return true;
    return false;
  }
  function setParent(layer, parent) {
    const inst = layer.inst, before = { parent: inst.parent || null, base: inst.base, bone: inst.bone };
    let after = { parent: null, base: undefined };
    if (parent) {
      if (followsChain(parent, layer)) { alert(`"${parent.name}" already follows "${layer.name}", so it can't be its parent.`); updateInstPanel(); return; }
      const m = worldMatrix(parent, state.frame, state.layers);
      after = { parent, base: [m.a, m.b, m.c, m.d, m.e, m.f] };
    }
    commit({
      label: parent ? 'Follow layer' : 'Stop following',
      do() { inst.parent = after.parent; inst.base = after.base; inst.bone = false; },
      undo() { inst.parent = before.parent; inst.base = before.base; inst.bone = before.bone; },
    });
    setStatus(parent ? `"${layer.name}" now follows "${parent.name}": move, turn or scale "${parent.name}" and it comes along.` : `"${layer.name}" moves on its own again`);
  }

  // ---------- Bones ----------
  // The Bone tool (K) links symbol copies into a chain: drag from a point on one copy to a point on
  // another. The second copy then follows the first (parenting) and turns around the point where
  // the bone ends (its joint). Dragging any copy of a chain with the Bone tool poses the whole chain
  // (inverse kinematics): its joints turn so the grabbed point follows the pointer, and every copy
  // that turned gets a key on this frame. Dragging the first copy of a chain moves the whole chain.
  let pose = null;     // { cur: Map(inst → placement being posed), layer, chain, grab, p0, root, start }
  let boneDrag = null; // { from: layer, p0, p }: a bone being drawn
  const pivotOf = inst => inst.pivot || [0, 0];
  // Where a copy's joint (turning point) is on the canvas.
  function jointWorld(layer, f = state.frame, layers = state.layers) {
    const pv = pivotOf(layer.inst);
    return worldMatrix(layer, f, layers).transformPoint(new DOMPoint(state.w / 2 + pv[0], state.h / 2 + pv[1]));
  }
  const boneParent = (l, layers = state.layers) => (l.inst && l.inst.bone ? parentOf(l, layers) : null);
  const inRig = l => !!l.inst && (!!boneParent(l) || state.layers.some(o => o.inst && o.inst.bone && parentOf(o, state.layers) === l));
  const instShownAt = (l, f) => !!l.inst && shown(l) && f >= l.inst.start && f <= l.inst.end;

  // The topmost symbol copy with paint under p on this frame.
  function instAtPoint(p) {
    const x = Math.floor(p.x), y = Math.floor(p.y);
    if (x < 0 || y < 0 || x >= state.w || y >= state.h) return null;
    for (let i = state.layers.length - 1; i >= 0; i--) {
      const l = state.layers[i];
      if (!instShownAt(l, state.frame)) continue;
      scratchCtx.clearRect(0, 0, state.w, state.h);
      drawLayer(scratchCtx, l, state.frame, { layers: state.layers });
      if (scratchCtx.getImageData(x, y, 1, 1).data[3] > 16) return l;
    }
    return null;
  }

  // Move a copy's joint to a new point of its symbol without moving the copy on screen:
  // each key's position shifts by the turned and scaled difference.
  function keysForPivot(inst, pv) {
    const old = pivotOf(inst), dx = pv[0] - old[0], dy = pv[1] - old[1];
    return inst.keys.map(k => {
      const r = k.rot * Math.PI / 180, c = Math.cos(r) * k.s, sn = Math.sin(r) * k.s;
      return { ...k, x: k.x + dx * c - dy * sn, y: k.y + dx * sn + dy * c };
    });
  }
  const localPoint = (layer, p) => {
    const q = worldMatrix(layer, state.frame, state.layers).inverse().transformPoint(new DOMPoint(p.x, p.y));
    return [Math.round((q.x - state.w / 2) * 10) / 10, Math.round((q.y - state.h / 2) * 10) / 10];
  };

  function makeBone(a, b, p0, p1) {
    if (followsChain(a, b)) { setStatus(`"${a.name}" already follows "${b.name}", so the bone can't go this way round.`); refresh(); return; }
    if (isLocked(a) || isLocked(b)) { setStatus('Unlock both layers to join them with a bone'); refresh(); return; }
    const A = a.inst, B = b.inst;
    const old = { aPivot: A.pivot, aKeys: A.keys, bPivot: B.pivot, bKeys: B.keys, parent: B.parent, base: B.base, bone: B.bone };
    // the first copy of a chain turns around where the first bone starts
    const aPivot = boneParent(a) ? A.pivot : localPoint(a, p0), bPivot = localPoint(b, p1);
    const aKeys = aPivot === A.pivot ? A.keys : keysForPivot(A, aPivot), bKeys = keysForPivot(B, bPivot);
    let base = null;
    commit({
      label: 'Add bone',
      do() {
        A.pivot = aPivot; A.keys = aKeys; B.pivot = bPivot; B.keys = bKeys;
        B.parent = null; // measure the parent alone
        if (!base) { const m = worldMatrix(a, state.frame, state.layers); base = [m.a, m.b, m.c, m.d, m.e, m.f]; }
        B.parent = a; B.base = base; B.bone = true;
      },
      undo() {
        A.pivot = old.aPivot; A.keys = old.aKeys; B.pivot = old.bPivot; B.keys = old.bKeys;
        B.parent = old.parent; B.base = old.base; B.bone = old.bone;
      },
    });
    setStatus(`Bone added: "${b.name}" now hangs from "${a.name}". Drag a copy with the Bone tool to pose the chain.`);
  }

  function startBone(e, p) {
    const cl = curLayer();
    if (isVector(cl) && shown(cl) && (cl.skin || onVecDrawing(cl, p))) { startSkin(e, p, cl); return; }
    const l = instAtPoint(p);
    if (!l) { setStatus('Bones join symbol copies. Turn drawings into symbols first (F8), then drag from one copy to another.'); return; }
    if (isLocked(l)) { setStatus(`"${l.name}" is locked`); return; }
    state.layer = state.layers.indexOf(l);
    if (inRig(l) && !e.altKey) startPose(l, p);
    else boneDrag = { from: l, p0: p, p };
    try { stage.setPointerCapture(e.pointerId); } catch (err) { /* keep dragging without capture */ }
    refresh();
  }

  // The copies that turn when `l` is dragged: itself and the bones it hangs from.
  function boneChain(l) {
    const chain = [];
    for (let c = l, n = 0; c && n < 30; c = boneParent(c), n++) chain.push(c);
    return chain;
  }
  function startPose(l, p) {
    const chain = boneChain(l), cur = new Map();
    state.layers.forEach(o => { if (o.inst) cur.set(o.inst, { ...instAt(o.inst, state.frame) }); });
    const g = worldMatrix(l, state.frame, state.layers).inverse().transformPoint(new DOMPoint(p.x, p.y));
    pose = {
      cur, layer: l, chain, grab: [g.x, g.y], p0: p, root: chain.length === 1, moved: false,
      start: new Map([...cur].map(([i, k]) => [i, { ...k }])),
    };
  }
  function dragPose(e) {
    const p = toCanvas(e);
    pose.moved = true;
    if (pose.root) { // the chain's first copy: move the whole chain
      const l = pose.layer, k0 = pose.start.get(l.inst), k = pose.cur.get(l.inst);
      let dx = p.x - pose.p0.x, dy = p.y - pose.p0.y;
      if (parentOf(l, state.layers)) {
        const inv = parentPart(l, state.frame, state.layers).inverse();
        const a = inv.transformPoint(new DOMPoint(pose.p0.x, pose.p0.y)), b = inv.transformPoint(new DOMPoint(p.x, p.y));
        dx = b.x - a.x; dy = b.y - a.y;
      }
      if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
      k.x = Math.round(k0.x + dx); k.y = Math.round(k0.y + dy);
      scheduleRender();
      return;
    }
    // Cyclic coordinate descent: turn each joint, from the grabbed copy up the chain, so the
    // grabbed point gets nearer the pointer; a few rounds settle it.
    const eff = () => worldMatrix(pose.layer, state.frame, state.layers).transformPoint(new DOMPoint(pose.grab[0], pose.grab[1]));
    const joints = e.shiftKey ? [pose.layer] : pose.chain; // Shift: only the grabbed copy turns
    for (let it = 0; it < 12; it++) {
      for (const j of joints) {
        if (j.inst.lockRot) continue;
        const P = jointWorld(j), E = eff();
        if (Math.hypot(E.x - P.x, E.y - P.y) < 0.5 || Math.hypot(p.x - P.x, p.y - P.y) < 0.5) continue;
        let d = (Math.atan2(p.y - P.y, p.x - P.x) - Math.atan2(E.y - P.y, E.x - P.x)) * 180 / Math.PI;
        d = ((d % 360) + 540) % 360 - 180;
        const k = pose.cur.get(j.inst);
        k.rot += d;
        const lim = j.inst.limit; // joint limits: how far this part may turn
        if (lim) k.rot = Math.max(lim[0], Math.min(lim[1], k.rot));
      }
      const E = eff();
      if (Math.hypot(E.x - p.x, E.y - p.y) < 0.5) break;
    }
    scheduleRender();
    updateInstPanel();
  }
  function endPose() {
    const { cur, start, moved } = pose;
    pose = null;
    const f = state.frame, changes = [];
    if (moved) state.layers.forEach(l => {
      const inst = l.inst;
      if (!inst) return;
      const c = cur.get(inst), c0 = start.get(inst);
      if (!c || (c.x === c0.x && c.y === c0.y && Math.abs(c.rot - c0.rot) < 0.05)) return;
      const old = instKeyAt(inst, f);
      const key = { f, x: c.x, y: c.y, s: c.s, rot: Math.round(c.rot * 10) / 10, alpha: c.alpha, ease: (old && old.ease) || 'inout' };
      changes.push([inst, inst.keys, inst.keys.filter(k => k.f !== f).concat(key).sort((a, b) => a.f - b.f)]);
    });
    if (!changes.length) { refresh(); return; }
    commit({
      label: 'Pose bones',
      do() { changes.forEach(([inst, , after]) => { inst.keys = after; }); state.frame = f; },
      undo() { changes.forEach(([inst, before]) => { inst.keys = before; }); state.frame = f; },
    });
  }
  function endBone() {
    const { from, p0, p } = boneDrag;
    boneDrag = null;
    const to = instAtPoint(p);
    if (!to || to === from) { setStatus('Let go over another symbol copy to join them with a bone'); refresh(); return; }
    makeBone(from, to, p0, p);
  }

  function drawBonesOverlay() {
    const z = state.zoom, f = state.frame;
    const rig = state.layers.filter(l => instShownAt(l, f) && inRig(l));
    for (const l of rig) {
      const par = boneParent(l);
      if (!par || !instShownAt(par, f)) continue;
      const a = jointWorld(par), b = jointWorld(l);
      const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy);
      if (len < 1) continue;
      const nx = -dy / len, ny = dx / len, w = Math.min(10 / z, len * 0.12);
      const mx = a.x + dx * 0.2, my = a.y + dy * 0.2;
      octx.beginPath();
      octx.moveTo(a.x, a.y); octx.lineTo(mx + nx * w, my + ny * w); octx.lineTo(b.x, b.y); octx.lineTo(mx - nx * w, my - ny * w); octx.closePath();
      octx.fillStyle = l === curLayer() || par === curLayer() ? 'rgba(250,204,21,.6)' : 'rgba(250,204,21,.32)';
      octx.strokeStyle = 'rgba(120,90,0,.9)';
      octx.lineWidth = 1 / z;
      octx.fill(); octx.stroke();
    }
    for (const l of rig) {
      const j = jointWorld(l);
      octx.beginPath();
      octx.arc(j.x, j.y, 4.5 / z, 0, Math.PI * 2);
      octx.fillStyle = l.inst.lockRot ? '#ef4444' : '#fff';
      octx.strokeStyle = 'rgba(120,90,0,.9)';
      octx.lineWidth = 1.5 / z;
      octx.fill(); octx.stroke();
    }
    if (boneDrag) {
      octx.setLineDash([5 / z, 4 / z]);
      octx.strokeStyle = '#ca8a04';
      octx.lineWidth = 2 / z;
      octx.beginPath(); octx.moveTo(boneDrag.p0.x, boneDrag.p0.y); octx.lineTo(boneDrag.p.x, boneDrag.p.y); octx.stroke();
      octx.setLineDash([]);
    }
  }

  // ---------- Bones inside a drawing (skins) ----------
  // layer.skin = { rest: [shapes] (the vector drawing as it was when its first bone was drawn),
  //   joints: [{ x, y, parent }] (rest positions; the first joint is the root, parent -1),
  //   poses: [{ f, x, y, rot: [degrees per joint], ease }] }
  // Every joint but the root ends a bone that starts at its parent joint. Each point of the
  // drawing follows a mix of the bones nearest to it, so the drawing bends at the joints.
  let skinDrag = null; // { mode: 'new' | 'add' | 'pose', layer, ... }
  const affMul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
  const affPt = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
  const affRotAbout = (deg, cx, cy) => { const r = deg * Math.PI / 180, c = Math.cos(r), sn = Math.sin(r); return [c, sn, -sn, c, cx - c * cx + sn * cy, cy - sn * cx - c * cy]; };
  const affInv = m => { const det = m[0] * m[3] - m[1] * m[2] || 1e-9; return [m[3] / det, -m[1] / det, -m[2] / det, m[0] / det, (m[2] * m[5] - m[3] * m[4]) / det, (m[1] * m[4] - m[0] * m[5]) / det]; };
  const restPose = sk => ({ x: 0, y: 0, rot: sk.joints.map(() => 0) });
  function skinPoseAt(sk, f) {
    if (skinDrag && skinDrag.mode === 'pose' && skinDrag.layer.skin === sk && f === skinDrag.f) return skinDrag.cur;
    const P = sk.poses, n = sk.joints.length;
    const full = k => ({ x: k.x, y: k.y, rot: sk.joints.map((_, i) => k.rot[i] || 0) });
    if (!P.length) return restPose(sk);
    if (f <= P[0].f) return full(P[0]);
    if (f >= P[P.length - 1].f) return full(P[P.length - 1]);
    let i = 0;
    while (P[i + 1].f <= f) i++;
    const a = P[i], b = P[i + 1], t = easeFn(a.ease || 'inout')((f - a.f) / (b.f - a.f));
    return { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), rot: Array.from({ length: n }, (_, j) => lerp(a.rot[j] || 0, b.rot[j] || 0, t)) };
  }
  // Each joint's transform: the bone ending at that joint (the root's moves the whole drawing).
  function skinMats(sk, P) {
    const J = sk.joints, M = [];
    J.forEach((j, i) => {
      M[i] = i === 0 ? affMul([1, 0, 0, 1, P.x, P.y], affRotAbout(P.rot[0], j.x, j.y))
        : affMul(M[j.parent], affRotAbout(P.rot[i], J[j.parent].x, J[j.parent].y));
    });
    return M;
  }
  const skinJointPos = (sk, M) => sk.joints.map((j, i) => affPt(M[i], j.x, j.y));
  // Which bones each point follows, and how much (the nearest bones count most).
  function skinWeights(sk) {
    const key = JSON.stringify(sk.joints);
    if (sk._w && sk._w.rest === sk.rest && sk._w.key === key) return sk._w.w;
    const J = sk.joints, bones = J.map((j, i) => i).filter(i => i > 0);
    const segDist = (x, y, a, b) => {
      const vx = b.x - a.x, vy = b.y - a.y, L2 = vx * vx + vy * vy || 1;
      const t = Math.max(0, Math.min(1, ((x - a.x) * vx + (y - a.y) * vy) / L2));
      return Math.hypot(x - a.x - vx * t, y - a.y - vy * t);
    };
    const w = sk.rest.map(sh => sh.pts.map(q => {
      if (!bones.length) return [[0, 1]];
      const ds = bones.map(b => [b, segDist(q[0], q[1], J[J[b].parent], J[b])]).sort((u, v) => u[1] - v[1]).slice(0, 3);
      const ws = ds.map(([b, d]) => [b, 1 / Math.pow(d + 6, 4)]), tot = ws.reduce((t, u) => t + u[1], 0);
      return ws.map(([b, v]) => [b, v / tot]);
    }));
    sk._w = { rest: sk.rest, key, w };
    return w;
  }
  function skinVec(layer, f) {
    const sk = layer.skin, W = skinWeights(sk), M = skinMats(sk, skinPoseAt(sk, f));
    return sk.rest.map((sh, si) => ({
      ...sh,
      pts: sh.pts.map((q, qi) => {
        const m = [0, 0, 0, 0, 0, 0];
        for (const [b, v] of W[si][qi]) for (let k = 0; k < 6; k++) m[k] += M[b][k] * v;
        const [x, y] = affPt(m, q[0], q[1]), out = [x, y, q[2]];
        if (q.length > 4) out.push(m[0] * q[3] + m[2] * q[4], m[1] * q[3] + m[3] * q[4]);
        if (q.length > 6) out.push(m[0] * q[5] + m[2] * q[6], m[1] * q[5] + m[3] * q[6]);
        return out;
      }),
    }));
  }
  // The drawing with points every few pixels along its lines (same look), so it can bend
  // anywhere, not only at the points it was drawn with.
  function densify(sh) {
    const P = flattenPts(sh), n = P.length, out = [], step = 6;
    if (n < 2) return { ...sh, smooth: false, pts: P.map(q => q.slice(0, 3)) };
    const segs = sh.closed ? n : n - 1;
    for (let i = 0; i < segs && out.length < 4000; i++) {
      const a = P[i], b = P[(i + 1) % n], k = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step));
      for (let t = 0; t < k; t++) out.push([lerp(a[0], b[0], t / k), lerp(a[1], b[1], t / k), lerp(a[2], b[2], t / k)]);
    }
    if (!sh.closed) out.push(P[n - 1].slice(0, 3));
    return { ...sh, smooth: false, pts: out.map(q => q.map(x => Math.round(x * 100) / 100)) };
  }
  // Is the pointer on this vector layer's drawing?
  function onVecDrawing(l, p) {
    const v = vecOf(l.cels[state.frame]);
    return !!(v && v.some(sh => shapeDist(sh, p, scratchCtx) <= 8 / state.zoom + (sh.line !== false ? sh.size / 2 : 0)));
  }
  function startSkin(e, p, l) {
    if (isLocked(l)) { setStatus(`"${l.name}" is locked`); return; }
    const f = state.frame, sk = l.skin;
    if (!sk) {
      if (tweenAt(l, f)) { setStatus('This frame is part of a tween. Add bones to a drawing that is not tweened.'); return; }
      const v = vecOf(l.cels[f]);
      if (!v || !v.length) { setStatus('Draw on this vector layer first, then drag across the drawing to add its first bone.'); return; }
      skinDrag = { mode: 'new', layer: l, p0: p, p };
    } else {
      if (!l.cels[f]) { setStatus('This layer is empty on this frame'); return; }
      const pos = skinJointPos(sk, skinMats(sk, skinPoseAt(sk, f)));
      let j = -1, best = 9 / state.zoom;
      pos.forEach((q, i) => { const d = Math.hypot(q[0] - p.x, q[1] - p.y); if (d <= best) { best = d; j = i; } });
      if (j < 0) { setStatus('Drag a joint (round dot) to pose the drawing. Alt+drag from a joint adds a bone.'); return; }
      if (e.altKey) skinDrag = { mode: 'add', layer: l, from: j, p0: { x: pos[j][0], y: pos[j][1] }, p };
      else {
        const P = skinPoseAt(sk, f);
        sk._sel = j;
        skinDrag = { mode: 'pose', layer: l, j, f, p0: p, moved: false, start: { x: P.x, y: P.y, rot: P.rot.slice() }, cur: { x: P.x, y: P.y, rot: P.rot.slice() } };
      }
    }
    try { stage.setPointerCapture(e.pointerId); } catch (err) { /* keep dragging without capture */ }
    refresh();
  }
  function dragSkin(e) {
    const p = toCanvas(e), d = skinDrag;
    if (d.mode !== 'pose') { d.p = p; drawOverlay(); return; }
    const sk = d.layer.skin, J = sk.joints, cur = d.cur;
    d.moved = true;
    if (d.j === 0) { // the root: move the whole drawing
      let dx = p.x - d.p0.x, dy = p.y - d.p0.y;
      if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
      cur.x = d.start.x + dx; cur.y = d.start.y + dy;
    } else { // turn the bones from the grabbed joint up towards the root so it reaches the pointer
      const chain = [];
      for (let b = d.j; b > 0 && chain.length < 40; b = J[b].parent) chain.push(b);
      const bones = e.shiftKey ? [d.j] : chain;
      for (let it = 0; it < 12; it++) {
        for (const b of bones) {
          const pos = skinJointPos(sk, skinMats(sk, cur)), P = pos[J[b].parent], E = pos[d.j];
          if (Math.hypot(E[0] - P[0], E[1] - P[1]) < 0.5 || Math.hypot(p.x - P[0], p.y - P[1]) < 0.5) continue;
          let a = (Math.atan2(p.y - P[1], p.x - P[0]) - Math.atan2(E[1] - P[1], E[0] - P[0])) * 180 / Math.PI;
          a = ((a % 360) + 540) % 360 - 180;
          cur.rot[b] += a;
          const lim = J[b].limit; // joint limits: how far this bone may turn from its rest angle
          if (lim) cur.rot[b] = Math.max(lim[0], Math.min(lim[1], cur.rot[b]));
        }
        const E = skinJointPos(sk, skinMats(sk, cur))[d.j];
        if (Math.hypot(E[0] - p.x, E[1] - p.y) < 0.5) break;
      }
    }
    scheduleRender();
  }
  function endSkin() {
    const d = skinDrag;
    skinDrag = null;
    const l = d.layer;
    if (d.mode === 'new') {
      if (Math.hypot(d.p.x - d.p0.x, d.p.y - d.p0.y) < 5) { setStatus('Drag across the drawing to draw a bone'); refresh(); return; }
      const sk = { rest: vecOf(l.cels[state.frame]).map(densify), joints: [{ x: Math.round(d.p0.x), y: Math.round(d.p0.y), parent: -1 }, { x: Math.round(d.p.x), y: Math.round(d.p.y), parent: 0 }], poses: [] };
      commit({ label: 'Add bone', do() { l.skin = sk; }, undo() { l.skin = undefined; } });
      setStatus('Bone added. Alt+drag from its end to add the next bone; drag a joint to pose the drawing.');
      return;
    }
    const sk = l.skin;
    if (d.mode === 'add') {
      if (Math.hypot(d.p.x - d.p0.x, d.p.y - d.p0.y) < 5) { refresh(); return; }
      const M = skinMats(sk, skinPoseAt(sk, state.frame)), q = affPt(affInv(M[d.from]), d.p.x, d.p.y);
      const bj = sk.joints, bp = sk.poses;
      const aj = bj.concat([{ x: Math.round(q[0]), y: Math.round(q[1]), parent: d.from }]);
      const ap = bp.map(k => ({ ...k, rot: aj.map((_, i) => k.rot[i] || 0) }));
      commit({ label: 'Add bone', do() { sk.joints = aj; sk.poses = ap; }, undo() { sk.joints = bj; sk.poses = bp; } });
      return;
    }
    if (!d.moved) { refresh(); return; }
    const f = d.f, old = sk.poses.find(k => k.f === f), r1 = x => Math.round(x * 10) / 10;
    const key = { f, x: r1(d.cur.x), y: r1(d.cur.y), rot: d.cur.rot.map(r1), ease: (old && old.ease) || 'inout' };
    const before = sk.poses, after = before.filter(k => k.f !== f).concat([key]).sort((a, b) => a.f - b.f);
    commit({ label: 'Pose bones', do() { sk.poses = after; state.frame = f; }, undo() { sk.poses = before; state.frame = f; } });
  }
  function drawBoneShape(a, b, hot) {
    const z = state.zoom, dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy);
    if (len < 1) return;
    const nx = -dy / len, ny = dx / len, w = Math.min(10 / z, len * 0.12), mx = a[0] + dx * 0.2, my = a[1] + dy * 0.2;
    octx.beginPath();
    octx.moveTo(a[0], a[1]); octx.lineTo(mx + nx * w, my + ny * w); octx.lineTo(b[0], b[1]); octx.lineTo(mx - nx * w, my - ny * w); octx.closePath();
    octx.fillStyle = hot ? 'rgba(250,204,21,.6)' : 'rgba(250,204,21,.32)';
    octx.strokeStyle = 'rgba(120,90,0,.9)';
    octx.lineWidth = 1 / z;
    octx.fill(); octx.stroke();
  }
  function drawSkinOverlay() {
    const z = state.zoom, f = state.frame;
    for (const l of state.layers) {
      const sk = l.skin;
      if (!sk || !shown(l) || !l.cels[f]) continue;
      const pos = skinJointPos(sk, skinMats(sk, skinPoseAt(sk, f))), hot = l === curLayer();
      sk.joints.forEach((j, i) => { if (i) drawBoneShape(pos[j.parent], pos[i], hot); });
      pos.forEach((q, i) => {
        octx.beginPath();
        octx.arc(q[0], q[1], (i ? 4.5 : 6) / z, 0, Math.PI * 2);
        octx.fillStyle = hot && i && sk._sel === i ? '#4f8cff' : i ? (sk.joints[i].limit ? '#fca5a5' : '#fff') : '#facc15';
        octx.strokeStyle = 'rgba(120,90,0,.9)';
        octx.lineWidth = 1.5 / z;
        octx.fill(); octx.stroke();
      });
    }
    if (skinDrag && skinDrag.mode !== 'pose') {
      octx.setLineDash([5 / z, 4 / z]);
      octx.strokeStyle = '#ca8a04';
      octx.lineWidth = 2 / z;
      octx.beginPath(); octx.moveTo(skinDrag.p0.x, skinDrag.p0.y); octx.lineTo(skinDrag.p.x, skinDrag.p.y); octx.stroke();
      octx.setLineDash([]);
    }
  }
  function updateSkinPanel() {
    const l = curLayer(), sk = l && l.skin;
    $('skinPanel').hidden = !sk;
    if (!sk) return;
    const keys = sk.poses.map(k => k.f + 1);
    $('skInfo').textContent = `${sk.joints.length - 1} bone${sk.joints.length === 2 ? '' : 's'}. ` +
      (keys.length ? `Pose keys on frame${keys.length > 1 ? 's' : ''} ${keys.join(', ')}.` : 'No pose keys yet.') +
      ' With the Bone tool (K): drag a joint to pose, drag the yellow root to move, Alt+drag from a joint to add a bone. Shift turns only the grabbed bone.';
    const k = sk.poses.find(q => q.f === state.frame);
    $('skRemoveKey').disabled = !k;
    const j = sk._sel > 0 && sk._sel < sk.joints.length ? sk._sel : -1, lim = j > 0 && sk.joints[j].limit;
    $('skJointBox').hidden = j < 0;
    if (j > 0) {
      $('skJointName').textContent = `Bone ${j} (ends at the blue joint)`;
      $('skLimit').checked = !!lim;
      $('skLimits').hidden = !lim;
      if (lim) {
        if (document.activeElement !== $('skLimMin')) $('skLimMin').value = lim[0];
        if (document.activeElement !== $('skLimMax')) $('skLimMax').value = lim[1];
      }
    }
    if (document.activeElement !== $('skEase')) $('skEase').value = k ? k.ease || 'inout' : 'inout';
    $('skEase').disabled = !k;
  }
  function setSkinLimit(lim) {
    const sk = curLayer().skin, j = sk && sk._sel;
    if (!sk || !(j > 0) || j >= sk.joints.length) return;
    const before = sk.joints, after = before.map((q, i) => (i === j ? { ...q, limit: lim } : q));
    if (!lim) delete after[j].limit;
    commit({ label: 'Joint limits', do() { sk.joints = after; }, undo() { sk.joints = before; } });
  }
  $('skLimit').addEventListener('change', () => {
    const sk = curLayer().skin, j = sk && sk._sel;
    if (!sk || !(j > 0)) return;
    const r = Math.round(skinPoseAt(sk, state.frame).rot[j] || 0);
    setSkinLimit($('skLimit').checked ? [r - 45, r + 45] : undefined);
  });
  [$('skLimMin'), $('skLimMax')].forEach(el => el.addEventListener('change', () => {
    const sk = curLayer().skin, j = sk && sk._sel, lim = j > 0 && sk.joints[j] && sk.joints[j].limit;
    if (!lim) return;
    let a = +$('skLimMin').value, b = +$('skLimMax').value;
    if (!Number.isFinite(a)) a = lim[0];
    if (!Number.isFinite(b)) b = lim[1];
    setSkinLimit([Math.min(a, b), Math.max(a, b)]);
  }));
  $('skRemoveKey').onclick = () => {
    const sk = curLayer().skin, f = state.frame;
    if (!sk || !sk.poses.some(k => k.f === f)) return;
    const before = sk.poses, after = before.filter(k => k.f !== f);
    commit({ label: 'Remove pose key', do() { sk.poses = after; }, undo() { sk.poses = before; } });
  };
  $('skEase').addEventListener('change', () => {
    const sk = curLayer().skin, f = state.frame;
    if (!sk) return;
    const before = sk.poses, after = before.map(k => (k.f === f ? { ...k, ease: $('skEase').value } : k));
    commit({ label: 'Pose easing', do() { sk.poses = after; }, undo() { sk.poses = before; } });
  });
  $('skRemove').onclick = () => {
    const l = curLayer(), sk = l.skin;
    if (!sk) return;
    commit({ label: 'Remove bones', do() { l.skin = undefined; }, undo() { l.skin = sk; } });
    setStatus('Bones removed: the drawing is back as it was when you added its first bone');
  };

  // Does symbol a show symbol b anywhere inside it (so placing a inside b would loop forever)?
  function symContains(a, b, seen = new Set()) {
    if (a === b) return true;
    if (seen.has(a)) return false;
    seen.add(a);
    return a.layers.some(l => l.inst && l.inst.sym && symContains(l.inst.sym, b, seen));
  }
  // Every layer of the project (main timeline and all symbols), to find where a symbol is used.
  function allLayers() {
    const main = editing ? editing.stash.layers : state.layers;
    return main.concat(...scenes.filter(sc => sc.data).map(sc => sc.data.layers), ...state.symbols.map(s => s.layers));
  }
  const symUsed = sym => allLayers().some(l => l.inst && l.inst.sym === sym);

  function makeInstLayer(sym, start, end, key) {
    const l = makeLayer(sym.name);
    l.inst = { sym, start, end, first: 0, mode: 'loop', tint: '#ffffff', tintAmt: 0, keys: [{ f: start, ...key, ease: 'inout' }] };
    return l;
  }

  // F8: the drawing on this frame becomes a new symbol, and an instance of it takes its place.
  async function convertToSymbol() {
    stopPlay();
    commitText();
    if (sel) dropSelection();
    const layer = curLayer(), f = state.frame;
    if (layer.inst) { setStatus('This layer already shows a symbol'); return; }
    const why = frameBlockReason(layer, f) || (!shown(layer) ? `"${layer.name}" is hidden` : '');
    if (why) { setStatus(why); return; }
    const cel = layer.cels[f], box = cel && contentBox(cel);
    if (!box) { setStatus('Draw something on this frame first. That drawing becomes the symbol.'); return; }
    const name = await askText('Name for the new symbol', `Symbol ${symSeq}`);
    if (name === null) return;
    if (layer.cels[f] !== cel || curLayer() !== layer || state.frame !== f) return; // changed while the box was open
    let start = f;
    while (start > 0 && layer.cels[start - 1] === cel) start--;
    const end = spanEnd(layer, f);
    // the symbol's drawing is centred on its own canvas; the instance puts it back in place
    const dx = Math.round(state.w / 2 - (box.x + box.w / 2)), dy = Math.round(state.h / 2 - (box.y + box.h / 2));
    const sc = makeCanvas();
    sc.getContext('2d').drawImage(cel, dx, dy);
    if (cel.vec) { sc.vec = cel.vec.map(sh => ({ ...sh, pts: sh.pts.map(q => [q[0] + dx, q[1] + dy, ...q.slice(2)]) })); rasterVec(sc); }
    const symLayer = makeLayer('Layer 1');
    if (isVector(layer)) symLayer.vector = true;
    symLayer.cels = [sc];
    const sym = { id: symSeq++, name: name.trim() || `Symbol ${symSeq - 1}`, layers: [symLayer], frameCount: 1 };
    const instLayer = makeInstLayer(sym, start, end, { x: state.w / 2 - dx, y: state.h / 2 - dy, s: 1, rot: 0, alpha: 1 });
    instLayer.name = sym.name;
    instLayer.folder = layer.folder || null; // stays in the same folder as the drawing
    const idx = state.layers.indexOf(layer), before = layer.cels.slice();
    commit({
      label: 'Convert to symbol',
      do() {
        for (let g = start; g <= end; g++) layer.cels[g] = null;
        state.layers.splice(idx + 1, 0, instLayer);
        state.symbols.push(sym);
        state.layer = idx + 1;
      },
      undo() {
        layer.cels = before.slice();
        state.layers.splice(state.layers.indexOf(instLayer), 1);
        state.symbols.splice(state.symbols.indexOf(sym), 1);
        state.layer = idx;
      },
    });
    setTool('move');
    setStatus(`"${sym.name}" is now a symbol in the Library. Drag it to move it (Shift+drag scales, Alt+drag rotates). Double-click it to edit its drawing.`);
  }

  // ---------- Import: pictures, picture sequences and video ----------
  // A picture is placed as a floating selection you can move and scale (on this layer or a
  // new one), put in the Library as a symbol, or used as a reference layer. Several pictures
  // become a sequence, one per frame. A video becomes a sequence of its frames (usually as a
  // reference layer to trace over), optionally with its sound.
  const MAX_IMPORT_FRAMES = 600;
  const isVideoFile = f => /^video\//.test(f.type) || /\.(mp4|webm|mov|m4v|ogv|mkv)$/i.test(f.name);
  const isImageFile = f => /^image\//.test(f.type) || /\.(png|jpe?g|gif|webp|bmp|svg|avif)$/i.test(f.name);
  const baseName = f => f.name.replace(/\.[^.]+$/, '') || 'Picture';
  async function loadPicture(file) {
    const url = URL.createObjectURL(file);
    try {
      const img = await loadImage(url);
      if (!img.naturalWidth || !img.naturalHeight) { // an SVG without a size
        const c = makeCanvas(512, 512);
        c.getContext('2d').drawImage(img, 0, 0, 512, 512);
        return c;
      }
      const c = makeCanvas(img.naturalWidth, img.naturalHeight);
      c.getContext('2d').drawImage(img, 0, 0);
      return c;
    } finally { URL.revokeObjectURL(url); }
  }
  // A stage-size drawing with src in the middle, made smaller to fit if needed.
  function fitted(src, w = src.width, h = src.height) {
    const c = makeCanvas(), k = Math.min(1, state.w / w, state.h / h), dw = w * k, dh = h * k;
    c.getContext('2d').drawImage(src, Math.round((state.w - dw) / 2), Math.round((state.h - dh) / 2), dw, dh);
    return c;
  }
  // A dialog whose form answers with the value of the button pressed (null: closed some other way).
  const formWaits = {};
  function askForm(id) {
    return new Promise(res => {
      if (formWaits[id]) formWaits[id](null);
      formWaits[id] = v => { formWaits[id] = null; res(v); };
      $(id).showModal();
    });
  }
  ['traceDialog'].forEach(id => {
    $(id).querySelector('form').addEventListener('submit', e => {
      e.preventDefault();
      const v = e.submitter ? e.submitter.value : 'ok';
      $(id).close();
      if (formWaits[id]) formWaits[id](v === 'cancel' ? null : v);
    });
    $(id).addEventListener('close', () => { if (formWaits[id]) formWaits[id](null); });
  });

  // ---------- Tracing a picture into vector lines ----------
  // The picture is turned into a few colours; each colour's areas are outlined (holes joined to
  // their outline by a hairline cut) and become filled vector shapes, biggest colours at the back.
  const hex2 = v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  function outlineLoops(mask, W, H) {
    const out = new Map(), key = (x, y) => y * (W + 1) + x;
    const add = (x0, y0, x1, y1) => { const k = key(x0, y0); if (!out.has(k)) out.set(k, []); out.get(k).push([x1, y1]); };
    const at = (x, y) => x >= 0 && y >= 0 && x < W && y < H && mask[y * W + x];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (!mask[y * W + x]) continue;
      if (!at(x, y - 1)) add(x, y, x + 1, y);
      if (!at(x + 1, y)) add(x + 1, y, x + 1, y + 1);
      if (!at(x, y + 1)) add(x + 1, y + 1, x, y + 1);
      if (!at(x - 1, y)) add(x, y + 1, x, y);
    }
    const loops = [];
    for (const [k0, list0] of out) {
      while (list0.length) {
        const sx = k0 % (W + 1), sy = (k0 - sx) / (W + 1), loop = [[sx, sy]];
        let [cx, cy] = list0.pop(), px = sx, py = sy;
        while (!(cx === sx && cy === sy)) {
          loop.push([cx, cy]);
          const l = out.get(key(cx, cy));
          if (!l || !l.length) break;
          let pick = 0;
          if (l.length > 1) { const dx = cx - px, dy = cy - py; pick = l.findIndex(([nx, ny]) => (nx - cx) === -dy && (ny - cy) === dx); if (pick < 0) pick = 0; }
          const [nx, ny] = l.splice(pick, 1)[0];
          px = cx; py = cy; cx = nx; cy = ny;
        }
        if (loop.length > 3) loops.push(loop);
      }
    }
    return loops;
  }
  function polyArea(L) { let a = 0; for (let i = 0; i < L.length; i++) { const p = L[i], q = L[(i + 1) % L.length]; a += p[0] * q[1] - q[0] * p[1]; } return a / 2; }
  function pointInPoly(L, x, y) {
    let inside = false;
    for (let i = 0, j = L.length - 1; i < L.length; j = i++) {
      const [xi, yi] = L[i], [xj, yj] = L[j];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }
  function simplifyLoop(L, tol) {
    let far = 0, fd = -1;
    L.forEach((q, i) => { const d = (q[0] - L[0][0]) ** 2 + (q[1] - L[0][1]) ** 2; if (d > fd) { fd = d; far = i; } });
    const P3 = q => [q[0], q[1], 1];
    const a = simplify(L.slice(0, far + 1).map(P3), tol), b = simplify(L.slice(far).concat([L[0]]).map(P3), tol);
    return a.concat(b.slice(1, -1));
  }
  // closed outlines of a mask, each with its holes joined in: [{ pts, cut }]
  function maskPolys(mask, W, H, tol, minArea) {
    const loops = outlineLoops(mask, W, H);
    const outers = loops.filter(L => polyArea(L) >= Math.max(1, minArea)), holes = loops.filter(L => -polyArea(L) >= Math.max(1, minArea));
    const res = [];
    outers.forEach(O => {
      let poly = simplifyLoop(O, tol), cut = false;
      if (poly.length < 3) return;
      holes.filter(Hh => pointInPoly(O, Hh[0][0] + 0.5, Hh[0][1] + 0.5) && !outers.some(O2 => O2 !== O && polyArea(O2) < polyArea(O) && pointInPoly(O, O2[0][0] + 0.5, O2[0][1] + 0.5) && pointInPoly(O2, Hh[0][0] + 0.5, Hh[0][1] + 0.5)))
        .forEach(Hh => {
          const hp = simplifyLoop(Hh, tol);
          if (hp.length < 3) return;
          let best = [0, 0, Infinity];
          poly.forEach((p, a) => hp.forEach((q, b) => { const d = (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2; if (d < best[2]) best = [a, b, d]; }));
          const [a, b] = best, hole = hp.slice(b).concat(hp.slice(0, b));
          poly = poly.slice(0, a + 1).concat(hole, [hole[0]], poly.slice(a));
          cut = true;
        });
      res.push({ pts: poly, cut });
    });
    return res;
  }
  // Curve handles where an outline bends gently; sharp corners (and cuts) stay corners.
  function curvePoly(P) {
    const n = P.length;
    if (n < 4) return P.map(q => [q[0], q[1], 1]);
    return P.map((p, i) => {
      const a = P[(i - 1 + n) % n], b = P[(i + 1) % n];
      const v1x = p[0] - a[0], v1y = p[1] - a[1], v2x = b[0] - p[0], v2y = b[1] - p[1];
      const l1 = Math.hypot(v1x, v1y), l2 = Math.hypot(v2x, v2y);
      if (!l1 || !l2) return [p[0], p[1], 1, 0, 0, 0, 0];
      const turn = Math.acos(Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / (l1 * l2))));
      if (turn > 0.75) return [p[0], p[1], 1, 0, 0, 0, 0];
      let tx = b[0] - a[0], ty = b[1] - a[1];
      const tl = Math.hypot(tx, ty) || 1; tx /= tl; ty /= tl;
      return [p[0], p[1], 1, tx * l2 / 3, ty * l2 / 3, -tx * l1 / 3, -ty * l1 / 3];
    });
  }
  function traceCanvas(src, opts) {
    const W = src.width, H = src.height, d = src.getContext('2d').getImageData(0, 0, W, H).data, N = W * H;
    // pick the colours: k-means on a sample of the drawn pixels
    const idx = [];
    for (let i = 0; i < N; i++) if (d[i * 4 + 3] >= 128) idx.push(i);
    if (!idx.length) return [];
    const K = Math.max(2, Math.min(24, opts.colors | 0)), step = Math.max(1, Math.floor(idx.length / 20000));
    const sample = []; for (let i = 0; i < idx.length; i += step) sample.push(idx[i]);
    // start from the most different colours, so small but distinct areas keep their own colour
    const p0 = sample[0] * 4;
    let C = [[d[p0], d[p0 + 1], d[p0 + 2]]];
    const dist = sample.map(i => { const p = i * 4; return (d[p] - C[0][0]) ** 2 + (d[p + 1] - C[0][1]) ** 2 + (d[p + 2] - C[0][2]) ** 2; });
    while (C.length < K) {
      let far = -1, fd = 0;
      dist.forEach((e, j) => { if (e > fd) { fd = e; far = j; } });
      if (far < 0 || fd < 48) break; // no more different colours
      const p = sample[far] * 4, c = [d[p], d[p + 1], d[p + 2]];
      C.push(c);
      sample.forEach((i, j) => { const q = i * 4, e = (d[q] - c[0]) ** 2 + (d[q + 1] - c[1]) ** 2 + (d[q + 2] - c[2]) ** 2; if (e < dist[j]) dist[j] = e; });
    }
    const near = p => { let b = 0, bd = Infinity; for (let k = 0; k < C.length; k++) { const c = C[k], e = (d[p] - c[0]) ** 2 + (d[p + 1] - c[1]) ** 2 + (d[p + 2] - c[2]) ** 2; if (e < bd) { bd = e; b = k; } } return b; };
    for (let it = 0; it < 10; it++) {
      const sum = C.map(() => [0, 0, 0, 0]);
      sample.forEach(i => { const p = i * 4, k = near(p); sum[k][0] += d[p]; sum[k][1] += d[p + 1]; sum[k][2] += d[p + 2]; sum[k][3]++; });
      C = C.map((c, k) => (sum[k][3] ? [sum[k][0] / sum[k][3], sum[k][1] / sum[k][3], sum[k][2] / sum[k][3]] : c));
    }
    const lab = new Int16Array(N).fill(-1), count = new Array(C.length).fill(0);
    idx.forEach(i => { const k = near(i * 4); lab[i] = k; count[k]++; });
    const tol = opts.detail === 'exact' ? 0.5 : opts.detail === 'sharp' ? 0.9 : 1.3;
    const shapes = [], mask = new Uint8Array(N);
    C.map((c, k) => k).filter(k => count[k]).sort((a, b) => count[b] - count[a]).forEach((k, order) => {
      for (let i = 0; i < N; i++) mask[i] = lab[i] === k ? 1 : 0;
      if (order > 0) { // grow a pixel into the colours already traced, so no gaps show between them
        const grow = [];
        for (let i = 0; i < N; i++) if (!mask[i] && lab[i] >= 0) { const x = i % W; if ((x > 0 && lab[i - 1] === k) || (x < W - 1 && lab[i + 1] === k) || (i >= W && lab[i - W] === k) || (i < N - W && lab[i + W] === k)) grow.push(i); }
        grow.forEach(i => { mask[i] = 1; });
      }
      const col = '#' + C[k].map(hex2).join('');
      maskPolys(mask, W, H, tol, opts.speck || 0).forEach(({ pts }) => {
        shapes.push({ pts: opts.detail === 'smooth' ? curvePoly(pts) : pts.map(q => [q[0], q[1], 1]), color: col, size: 1, alpha: 1, closed: true, smooth: false, line: false, fill: col, fillAlpha: 1 });
      });
    });
    return shapes;
  }
  async function askTrace(info) {
    $('trInfo').textContent = info;
    if (await askForm('traceDialog') !== 'ok') return null;
    return { colors: Math.max(2, Math.min(24, +$('trColors').value || 6)), detail: $('trDetail').value, speck: Math.max(0, +$('trSpeck').value || 0) };
  }
  // Put traced or imported vector lines on a new vector layer at frame f
  function addVectorShapes(label, name, shapes, f, texts) {
    const c = makeCanvas();
    c.vec = shapes.slice();
    if (texts && texts.length) c.texts = texts;
    rasterVec(c);
    const l = makeLayer(name);
    l.vector = true;
    addLayerWithCels(label, l, [c], f, false);
    return l;
  }
  async function traceFrame() {
    const l = curLayer(), f = state.frame, cel = l && l.cels[f];
    if (!cel || isVector(l) || l.inst || !contentBox(cel)) { setStatus('Go to a frame with a painted drawing or picture to trace it'); return; }
    const o = await askTrace(`Traces "${l.name}" on frame ${f + 1} onto a new vector layer above it. The original stays as it is.`);
    if (!o) return;
    setStatus('Tracing…');
    await pause0();
    const shapes = traceCanvas(cel, o);
    if (!shapes.length) { setStatus('Nothing to trace'); return; }
    addVectorShapes('Trace into vector lines', `${l.name} traced`, shapes, f);
    setStatus(`Traced into ${shapes.length} vector shapes on a new layer. Hide or delete "${l.name}" if you only want the lines.`);
  }

  // ---------- SVG files as vector lines ----------
  function arcToCubics(x1, y1, rx, ry, phi, fa, fs, x2, y2) {
    if (!rx || !ry) return [[x1, y1, x2, y2, x2, y2]];
    rx = Math.abs(rx); ry = Math.abs(ry);
    const ph = phi * Math.PI / 180, cp = Math.cos(ph), sp = Math.sin(ph);
    const dx = (x1 - x2) / 2, dy = (y1 - y2) / 2, x1p = cp * dx + sp * dy, y1p = -sp * dx + cp * dy;
    let L = x1p * x1p / (rx * rx) + y1p * y1p / (ry * ry);
    if (L > 1) { rx *= Math.sqrt(L); ry *= Math.sqrt(L); }
    const num = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p, den = rx * rx * y1p * y1p + ry * ry * x1p * x1p;
    let co = Math.sqrt(Math.max(0, num / den)); if (fa === fs) co = -co;
    const cxp = co * rx * y1p / ry, cyp = -co * ry * x1p / rx;
    const cx = cp * cxp - sp * cyp + (x1 + x2) / 2, cy = sp * cxp + cp * cyp + (y1 + y2) / 2;
    const ang = (ux, uy, vx, vy) => { const a = Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy); return a; };
    const t1 = ang(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
    let dt = ang((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry);
    if (!fs && dt > 0) dt -= 2 * Math.PI; else if (fs && dt < 0) dt += 2 * Math.PI;
    const n = Math.max(1, Math.ceil(Math.abs(dt) / (Math.PI / 2))), seg = dt / n, k = 4 / 3 * Math.tan(seg / 4), out = [];
    const pt = t => [cx + rx * Math.cos(t) * cp - ry * Math.sin(t) * sp, cy + rx * Math.cos(t) * sp + ry * Math.sin(t) * cp];
    const dv = t => [-rx * Math.sin(t) * cp - ry * Math.cos(t) * sp, -rx * Math.sin(t) * sp + ry * Math.cos(t) * cp];
    for (let i = 0; i < n; i++) {
      const a = t1 + i * seg, b = a + seg, P0 = pt(a), P3 = pt(b), d0 = dv(a), d3 = dv(b);
      out.push([P0[0] + k * d0[0], P0[1] + k * d0[1], P3[0] - k * d3[0], P3[1] - k * d3[1], P3[0], P3[1]]);
    }
    return out;
  }
  // A path's d attribute → subpaths: { nodes: [{ x, y, i: [dx,dy]|null, o: [dx,dy]|null }], closed }
  function parsePathD(dstr) {
    const tok = String(dstr || '').match(/[MmLlHhVvCcSsQqTtAaZz]|[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/g) || [];
    const subs = [];
    let i = 0, cmd = null, x = 0, y = 0, sx = 0, sy = 0, cur = null, lastC = null, lastQ = null;
    const num = () => +tok[i++];
    const isNum = () => i < tok.length && !/^[A-Za-z]$/.test(tok[i]);
    const start = (nx, ny) => { cur = { nodes: [{ x: nx, y: ny, i: null, o: null }], closed: false }; subs.push(cur); x = sx = nx; y = sy = ny; };
    const line = (nx, ny) => { if (!cur) start(x, y); cur.nodes.push({ x: nx, y: ny, i: null, o: null }); x = nx; y = ny; };
    const cubic = (c1x, c1y, c2x, c2y, nx, ny) => {
      if (!cur) start(x, y);
      const last = cur.nodes[cur.nodes.length - 1];
      last.o = [c1x - last.x, c1y - last.y];
      cur.nodes.push({ x: nx, y: ny, i: [c2x - nx, c2y - ny], o: null });
      x = nx; y = ny;
    };
    while (i < tok.length) {
      if (/^[A-Za-z]$/.test(tok[i])) cmd = tok[i++];
      else if (!cmd) { i++; continue; }
      const rel = cmd === cmd.toLowerCase(), C = cmd.toUpperCase(), ox = rel ? x : 0, oy = rel ? y : 0;
      if (C === 'Z') {
        if (cur) {
          cur.closed = true;
          const a = cur.nodes[0], b = cur.nodes[cur.nodes.length - 1];
          if (cur.nodes.length > 1 && Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.y - b.y) < 1e-6) { a.i = b.i; cur.nodes.pop(); }
          x = sx; y = sy; cur = null;
        }
        lastC = lastQ = null;
        continue;
      }
      if (!isNum()) { i++; continue; }
      if (C === 'M') { start(num() + ox, num() + oy); cmd = rel ? 'l' : 'L'; lastC = lastQ = null; continue; }
      if (C === 'L') { line(num() + ox, num() + oy); lastC = lastQ = null; }
      else if (C === 'H') { line(num() + ox, y); lastC = lastQ = null; }
      else if (C === 'V') { line(x, num() + oy); lastC = lastQ = null; }
      else if (C === 'C') { const a = [num() + ox, num() + oy, num() + ox, num() + oy, num() + ox, num() + oy]; cubic(...a); lastC = [a[2], a[3]]; lastQ = null; }
      else if (C === 'S') { const c1 = lastC ? [2 * x - lastC[0], 2 * y - lastC[1]] : [x, y]; const a = [num() + ox, num() + oy, num() + ox, num() + oy]; cubic(c1[0], c1[1], ...a); lastC = [a[0], a[1]]; lastQ = null; }
      else if (C === 'Q' || C === 'T') {
        const q = C === 'Q' ? [num() + ox, num() + oy] : lastQ ? [2 * x - lastQ[0], 2 * y - lastQ[1]] : [x, y];
        const nx = num() + ox, ny = num() + oy, x0 = x, y0 = y;
        cubic(x0 + 2 / 3 * (q[0] - x0), y0 + 2 / 3 * (q[1] - y0), nx + 2 / 3 * (q[0] - nx), ny + 2 / 3 * (q[1] - ny), nx, ny);
        lastQ = q; lastC = null;
      } else if (C === 'A') {
        const rx = num(), ry = num(), phi = num(), fa = num() ? 1 : 0, fs = num() ? 1 : 0, nx = num() + ox, ny = num() + oy;
        arcToCubics(x, y, rx, ry, phi, fa, fs, nx, ny).forEach(c => cubic(...c));
        lastC = lastQ = null;
      } else i++;
    }
    return subs.filter(sp => sp.nodes.length > 1 || sp.closed);
  }
  function shapeD(el) {
    const n = a => parseFloat(el.getAttribute(a)) || 0, t = el.tagName.toLowerCase();
    if (t === 'path') return el.getAttribute('d');
    if (t === 'rect') {
      const x = n('x'), y = n('y'), w = n('width'), h = n('height');
      let rx = el.hasAttribute('rx') ? n('rx') : n('ry'), ry = el.hasAttribute('ry') ? n('ry') : rx;
      rx = Math.min(rx, w / 2); ry = Math.min(ry, h / 2);
      if (!rx || !ry) return `M${x},${y}H${x + w}V${y + h}H${x}Z`;
      return `M${x + rx},${y}H${x + w - rx}A${rx},${ry} 0 0 1 ${x + w},${y + ry}V${y + h - ry}A${rx},${ry} 0 0 1 ${x + w - rx},${y + h}H${x + rx}A${rx},${ry} 0 0 1 ${x},${y + h - ry}V${y + ry}A${rx},${ry} 0 0 1 ${x + rx},${y}Z`;
    }
    if (t === 'circle' || t === 'ellipse') {
      const cx = n('cx'), cy = n('cy'), rx = t === 'circle' ? n('r') : n('rx'), ry = t === 'circle' ? n('r') : n('ry');
      return `M${cx + rx},${cy}A${rx},${ry} 0 0 1 ${cx},${cy + ry}A${rx},${ry} 0 0 1 ${cx - rx},${cy}A${rx},${ry} 0 0 1 ${cx},${cy - ry}A${rx},${ry} 0 0 1 ${cx + rx},${cy}Z`;
    }
    if (t === 'line') return `M${n('x1')},${n('y1')}L${n('x2')},${n('y2')}`;
    if (t === 'polyline' || t === 'polygon') return 'M' + (el.getAttribute('points') || '').trim() + (t === 'polygon' ? 'Z' : '');
    return '';
  }
  function cssColor(v, root) {
    if (!v || v === 'none') return null;
    const m = /^url\(["']?#([^"')]+)["']?\)/.exec(v);
    if (m) { // a gradient or pattern: use its first colour
      const g = root.querySelector('#' + CSS.escape(m[1])), stop = g && g.querySelector('stop');
      return stop ? cssColor(getComputedStyle(stop).stopColor, root) : { hex: '#888888', a: 1 };
    }
    const r = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+%?))?/.exec(v);
    if (!r) return null;
    const a = r[4] == null ? 1 : r[4].endsWith('%') ? parseFloat(r[4]) / 100 : +r[4];
    return { hex: '#' + [r[1], r[2], r[3]].map(q => hex2(+q)).join(''), a };
  }
  // An SVG gradient fill as one of ours: its colours, and where it sits (on the stage)
  function svgGradient(svg, el, fillCss, M) {
    const id = /url\(["']?#([^"')]+)/.exec(fillCss);
    let g = id && svg.querySelector('#' + CSS.escape(id[1]));
    if (!g || !/^(linear|radial)Gradient$/i.test(g.tagName)) return null;
    const chain = [g];
    for (let i = 0; i < 8; i++) { const href = chain[i].getAttribute('href') || chain[i].getAttribute('xlink:href'); const nxt = href && href[0] === '#' && svg.querySelector('#' + CSS.escape(href.slice(1))); if (!nxt) break; chain.push(nxt); }
    const attr = n => { for (const x of chain) if (x.hasAttribute(n)) return x.getAttribute(n); return null; };
    const stopEl = chain.find(x => x.querySelector('stop'));
    if (!stopEl) return null;
    let stops = [...stopEl.querySelectorAll('stop')].map(st => {
      const o = st.getAttribute('offset') || '0', p = /%$/.test(o) ? parseFloat(o) / 100 : parseFloat(o);
      const c = cssColor(getComputedStyle(st).stopColor, svg);
      return [Math.max(0, Math.min(1, Number.isFinite(p) ? p : 0)), c ? c.hex : '#000000'];
    });
    if (stops.length === 1) stops.push([1, stops[0][1]]);
    for (let i = 1; i < stops.length; i++) if (stops[i][0] < stops[i - 1][0]) stops[i][0] = stops[i - 1][0];
    const obb = (attr('gradientUnits') || 'objectBoundingBox') !== 'userSpaceOnUse', bb = el.getBBox();
    const num = (n, d) => { const v = attr(n); if (v == null) return d; return /%$/.test(v) ? parseFloat(v) / 100 * (obb ? 1 : 100) : parseFloat(v); };
    let gm = null;
    try { const t = g.gradientTransform && g.gradientTransform.baseVal.consolidate(); if (t) gm = t.matrix; } catch (err) { /* none */ }
    const toUser = (x, y) => { if (gm) { const nx = gm.a * x + gm.c * y + gm.e, ny = gm.b * x + gm.d * y + gm.f; x = nx; y = ny; } return obb ? [bb.x + x * bb.width, bb.y + y * bb.height] : [x, y]; };
    const toStage = (x, y) => { const [ux, uy] = toUser(x, y), q = M.transformPoint(new DOMPoint(ux, uy)); return [q.x, q.y]; };
    const r2 = v => Math.round(v * 10) / 10;
    if (/^radial/i.test(g.tagName)) {
      const cx = num('cx', 0.5), cy = num('cy', 0.5), r = num('r', 0.5);
      const c = toStage(cx, cy), e = toStage(cx + r, cy);
      return { type: 'radial', stops, to: stops[stops.length - 1][1], angle: 0, cx: r2(c[0]), cy: r2(c[1]), len: Math.max(1, r2(Math.hypot(e[0] - c[0], e[1] - c[1]))) };
    }
    const a = toStage(num('x1', 0), num('y1', 0)), b = toStage(num('x2', 1), num('y2', 0));
    return { type: 'linear', stops, to: stops[stops.length - 1][1], angle: r2(Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI), cx: r2((a[0] + b[0]) / 2), cy: r2((a[1] + b[1]) / 2), len: Math.max(1, r2(Math.hypot(b[0] - a[0], b[1] - a[1]) / 2)) };
  }
  // Cut imported shapes to an SVG clip-path or mask. regions: [[polygon, ...], ...] in stage units; a
  // point is kept if it is inside every region. Fills are cut exactly
  // (curves fitted to the cut edges, holes kept); outlines and open lines are split where they cross.
  function clipToRegions(sh, regions) {
    const paths = regions.map(R => { const p = new Path2D(); R.forEach(Pg => { p.moveTo(Pg[0][0], Pg[0][1]); Pg.forEach(q => p.lineTo(q[0], q[1])); p.closePath(); }); return p; });
    const tester = makeCanvas(1, 1).getContext('2d');
    const inAll = (x, y) => paths.every(p => tester.isPointInPath(p, x, y, 'nonzero'));
    const out = [];
    const cutLine = (pts, closed) => { // keep the parts of a line inside the regions
      const F0 = flattenPts({ pts, closed, smooth: false }), F = []; // in short steps, so a clip edge crossing a long side is found
      for (let i = 0; i < F0.length; i++) {
        const a = F0[i], b = F0[(i + 1) % F0.length];
        F.push(a);
        if (!closed && i === F0.length - 1) break;
        const m = Math.floor(Math.hypot(b[0] - a[0], b[1] - a[1]) / 3);
        for (let j = 1; j < m; j++) F.push([a[0] + (b[0] - a[0]) * j / m, a[1] + (b[1] - a[1]) * j / m]);
      }
      const n = F.length, segs = closed ? n : n - 1;
      let run = null;
      const edge = (a, b) => { let lo = 0, hi = 1; const ia = inAll(a[0], a[1]); for (let it = 0; it < 18; it++) { const m = (lo + hi) / 2; if (inAll(a[0] + (b[0] - a[0]) * m, a[1] + (b[1] - a[1]) * m) === ia) lo = m; else hi = m; } const m = (lo + hi) / 2; return [a[0] + (b[0] - a[0]) * m, a[1] + (b[1] - a[1]) * m, 1]; };
      const push = () => { if (run && run.length > 1) out.push({ ...sh, pts: run, closed: false, smooth: false, fill: null, line: true, holes: undefined, grad: undefined }); run = null; };
      for (let i = 0; i < segs; i++) {
        const a = F[i], b = F[(i + 1) % n], ia = inAll(a[0], a[1]), ib = inAll(b[0], b[1]);
        if (ia && !run) run = [[a[0], a[1], 1]];
        if (ia && ib) run.push([b[0], b[1], 1]);
        else if (ia && !ib) { run.push(edge(a, b)); push(); }
        else if (!ia && ib) { run = [edge(a, b), [b[0], b[1], 1]]; }
      }
      push();
    };
    const lined = sh.line !== false && sh.size > 0;
    if (!(sh.closed && sh.fill && sh.pts.length > 2)) { if (lined) cutLine(sh.pts, sh.closed); return out; }
    // the fill: both as pixel masks, and-ed, then traced back into curves
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    flattenPts(sh).forEach(q => { x0 = Math.min(x0, q[0]); y0 = Math.min(y0, q[1]); x1 = Math.max(x1, q[0]); y1 = Math.max(y1, q[1]); });
    const k = Math.min(4, Math.max(0.5, 900 / Math.max(1, x1 - x0, y1 - y0)));
    const W = Math.ceil((x1 - x0) * k) + 4, H = Math.ceil((y1 - y0) * k) + 4;
    const c = makeCanvas(W, H), g = c.getContext('2d', { willReadFrequently: true });
    const grab = () => { const d = g.getImageData(0, 0, W, H).data, m = new Uint8Array(W * H); for (let i = 0; i < m.length; i++) m[i] = d[i * 4 + 3] >= 128 ? 1 : 0; return m; };
    const start = () => { g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, W, H); g.setTransform(k, 0, 0, k, 2 - x0 * k, 2 - y0 * k); g.fillStyle = '#000'; g.beginPath(); };
    start(); tracePts(g, sh.pts, true, sh.smooth, true); (sh.holes || []).forEach(Hh => tracePts(g, Hh, true, false, true)); g.fill('evenodd');
    const res = grab(), before = res.reduce((a, b) => a + b, 0);
    paths.forEach(p => { start(); g.fill(p, 'nonzero'); const m = grab(); for (let i = 0; i < res.length; i++) res[i] &= m[i]; });
    const after = res.reduce((a, b) => a + b, 0);
    if (after >= before) return [sh]; // nothing cut off
    if (after) {
      const loops = traceMask(res, W, H), outers = loops.filter(L => loopArea(L) > 0), holes = loops.filter(L => loopArea(L) < 0);
      const fitted = L => fitLoop(L, Math.max(0.6, 0.55 * k)).map(q => [Math.round(((q[0] - 2) / k + x0) * 100) / 100, Math.round(((q[1] - 2) / k + y0) * 100) / 100, 1,
        ...(q.length > 3 ? [Math.round(q[3] / k * 100) / 100, Math.round(q[4] / k * 100) / 100, Math.round(q[5] / k * 100) / 100, Math.round(q[6] / k * 100) / 100] : [])]);
      outers.forEach(O => {
        const pts = fitted(O);
        if (pts.length < 3) return;
        const hs = holes.filter(Hh => inLoop(O, Hh[0][0] + 0.5, Hh[0][1] + 0.5) && !outers.some(O2 => O2 !== O && loopArea(O2) < loopArea(O) && inLoop(O, O2[0][0] + 0.5, O2[0][1] + 0.5) && inLoop(O2, Hh[0][0] + 0.5, Hh[0][1] + 0.5))).map(fitted).filter(Hp => Hp.length > 2);
        const f = { ...sh, pts, closed: true, smooth: false, line: false };
        delete f.holes; if (hs.length) f.holes = hs;
        out.push(f);
      });
    }
    if (lined) { cutLine(sh.pts, true); (sh.holes || []).forEach(Hh => cutLine(Hh, true)); }
    return out;
  }
  function svgShapes(text) {
    const doc = new DOMParser().parseFromString(text, 'image/svg+xml'), root = doc.documentElement;
    if (!root || root.nodeName.toLowerCase() !== 'svg' || doc.querySelector('parsererror')) throw new Error('not an SVG file');
    // nothing in the file runs or loads anything: no scripts, no event handlers, no outside pictures
    root.querySelectorAll('script, foreignObject, image, iframe, video, audio, a').forEach(el => { if (el.tagName.toLowerCase() === 'a') el.replaceWith(...el.childNodes); else el.remove(); });
    [root, ...root.querySelectorAll('*')].forEach(el => [...el.attributes].forEach(a => {
      if (/^on/i.test(a.name) || (/href$/i.test(a.name) && !/^#/.test(a.value))) el.removeAttribute(a.name);
    }));
    root.querySelectorAll('style').forEach(st => { st.textContent = st.textContent.replace(/@import[^;]*;?/gi, '').replace(/url\(\s*["']?(?!#)[^)]*\)/gi, 'none'); });
    const svg = document.importNode(root, true);
    const vb = (svg.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
    if (!svg.getAttribute('width') && vb.length === 4) svg.setAttribute('width', vb[2]);
    if (!svg.getAttribute('height') && vb.length === 4) svg.setAttribute('height', vb[3]);
    if (/%$/.test(svg.getAttribute('width') || '') && vb.length === 4) svg.setAttribute('width', vb[2]);
    if (/%$/.test(svg.getAttribute('height') || '') && vb.length === 4) svg.setAttribute('height', vb[3]);
    const host = document.createElement('div');
    host.style.cssText = 'position:fixed;left:-100000px;top:0;pointer-events:none';
    host.appendChild(svg);
    document.body.appendChild(host);
    try {
      const R = svg.getBoundingClientRect(), sw = R.width || 300, sh = R.height || 150;
      const k = Math.min(1, state.w / sw, state.h / sh), ox = (state.w - sw * k) / 2, oy = (state.h - sh * k) / 2;
      const base = new DOMMatrix([1, 0, 0, 1, -R.left, -R.top]); // screen → the SVG's own pixels
      const shapes = [];
      let grp = 0;
      const skip = 'defs, clipPath, mask, symbol, marker, pattern, linearGradient, radialGradient';
      const M0 = new DOMMatrix([k, 0, 0, k, ox, oy]).multiply(base); // the SVG's screen pixels → stage
      // The clip-path and mask regions over an element (its own and its parents'), as stage polygons;
      // null if one of them is empty. A mask counts where its shapes are painted (not black or clear).
      const regionCache = new Map();
      const clipRegions = (el, M0) => {
        const regions = [];
        for (let p = el; p && p !== svg; p = p.parentElement) {
          for (const kind of ['clip-path', 'mask']) {
            const ref = (p.getAttribute(kind) || (p.style && p.style.getPropertyValue(kind)) || '').match(/url\(\s*["']?#([^"')\s]+)/);
            if (!ref) continue;
            const def = svg.querySelector(`[id="${CSS.escape(ref[1])}"]`);
            if (!def) continue;
            const key = kind + ref[1] + '|' + (p === el ? 'self' : '') + (m => [m.a, m.b, m.c, m.d, m.e, m.f].join(','))(p.getScreenCTM());
            let polys = regionCache.get(key);
            if (!polys) {
              polys = [];
              const user = M0.multiply(p.getScreenCTM()); // clip content is in the user space of the element that uses it
              let unit = new DOMMatrix();
              if ((def.getAttribute(kind === 'mask' ? 'maskContentUnits' : 'clipPathUnits') || '') === 'objectBoundingBox') { const bb = p.getBBox(); unit = new DOMMatrix([bb.width, 0, 0, bb.height, bb.x, bb.y]); }
              def.querySelectorAll('path, rect, circle, ellipse, polygon, polyline').forEach(c => {
                if (kind === 'mask') { const cs2 = getComputedStyle(c), col = cssColor(cs2.fill, svg); if (!col || col.a <= 0 || (parseInt(col.hex.slice(1), 16) === 0)) return; }
                let own = new DOMMatrix();
                for (let q = c; q && q !== def; q = q.parentElement) { const t = q.transform && q.transform.baseVal.consolidate(); if (t) own = new DOMMatrix([t.matrix.a, t.matrix.b, t.matrix.c, t.matrix.d, t.matrix.e, t.matrix.f]).multiply(own); }
                const Mc = user.multiply(unit).multiply(own);
                parsePathD(shapeD(c)).forEach(sp => {
                  if (sp.nodes.length < 3) return;
                  const pts = sp.nodes.map(n => { const q = Mc.transformPoint(new DOMPoint(n.x, n.y)); if (!(n.i || n.o)) return [q.x, q.y, 1]; const o = n.o ? [Mc.a * n.o[0] + Mc.c * n.o[1], Mc.b * n.o[0] + Mc.d * n.o[1]] : [0, 0], i = n.i ? [Mc.a * n.i[0] + Mc.c * n.i[1], Mc.b * n.i[0] + Mc.d * n.i[1]] : [0, 0]; return [q.x, q.y, 1, o[0], o[1], i[0], i[1]]; });
                  polys.push(flattenPts({ pts, closed: true, smooth: false }).map(q => [q[0], q[1]]));
                });
              });
              regionCache.set(key, polys);
            }
            if (!polys.length) return null;
            regions.push(polys);
          }
        }
        return regions;
      };
      svg.querySelectorAll('path, rect, circle, ellipse, line, polyline, polygon').forEach(el => {
        if (el.closest(skip) || shapes.length > 5000) return;
        for (let p = el; p && p !== svg; p = p.parentElement) { const cs0 = getComputedStyle(p); if (cs0.display === 'none' || cs0.visibility === 'hidden') return; }
        const subs = parsePathD(shapeD(el));
        if (!subs.length) return;
        const cs = getComputedStyle(el);
        let op = 1; for (let p = el; p && p !== svg; p = p.parentElement) op *= parseFloat(getComputedStyle(p).opacity) || (getComputedStyle(p).opacity === '0' ? 0 : 1);
        let fill = cssColor(cs.fill, svg);
        const stroke = cssColor(cs.stroke, svg);
        const fo = (parseFloat(cs.fillOpacity) >= 0 ? parseFloat(cs.fillOpacity) : 1) * op * (fill ? fill.a : 1);
        const so = (parseFloat(cs.strokeOpacity) >= 0 ? parseFloat(cs.strokeOpacity) : 1) * op * (stroke ? stroke.a : 1);
        const M = new DOMMatrix([k, 0, 0, k, ox, oy]).multiply(base).multiply(el.getScreenCTM());
        const sc = Math.sqrt(Math.abs(M.a * M.d - M.b * M.c));
        const sw2 = (parseFloat(cs.strokeWidth) || 0) * sc;
        const tp = (x, y) => { const q = M.transformPoint(new DOMPoint(x, y)); return [q.x, q.y]; };
        const tv = v => (v ? [M.a * v[0] + M.c * v[1], M.b * v[0] + M.d * v[1]] : [0, 0]);
        const curvy = subs.some(sp => sp.nodes.some(n => n.i || n.o));
        const toPts = sp => sp.nodes.map(n => { const [x, y] = tp(n.x, n.y); if (!curvy) return [x, y, 1]; const o = tv(n.o), i = tv(n.i); return [x, y, 1, o[0], o[1], i[0], i[1]]; });
        const flat = sp => flattenPts({ pts: toPts(sp), closed: true, smooth: false }).map(q => [q[0], q[1]]);
        const style = { ...(cs.strokeLinecap && cs.strokeLinecap !== 'round' ? { cap: cs.strokeLinecap } : {}), ...(cs.strokeLinejoin && cs.strokeLinejoin !== 'round' && ['miter', 'bevel'].includes(cs.strokeLinejoin) ? { join: cs.strokeLinejoin } : {}) };
        const made = [];
        const showStroke = stroke && sw2 > 0 && so > 0, showFill = fill && fo > 0;
        if (showFill) { // closed parts; a part inside another (an odd number deep) is a hole in it
          const closedSubs = subs.filter(sp => sp.nodes.length > 2);
          const polys = closedSubs.map(flat);
          const depth = polys.map((P, a) => polys.filter((Q, b) => b !== a && pointInPoly(Q, P[0][0], P[0][1])).length);
          closedSubs.forEach((sp, a) => {
            if (depth[a] % 2) return;
            const holes = closedSubs.filter((hs, b) => depth[b] === depth[a] + 1 && pointInPoly(polys[a], polys[b][0][0], polys[b][0][1])).map(toPts);
            if (holes.length) {
              const outerCount = closedSubs.filter((_, b) => depth[b] % 2 === 0).length, one = !!(showStroke && outerCount === 1 && subs.length === closedSubs.length);
              const gr = /^url\(/.test(cs.fill) ? svgGradient(svg, el, cs.fill, M) : null;
              made.push({ pts: toPts(sp), holes, color: one ? stroke.hex : fill.hex, size: one ? sw2 : 1, alpha: one ? Math.min(1, so) : 1, closed: true, smooth: false, line: one, fill: gr ? gr.stops[0][1] : fill.hex, fillAlpha: Math.min(1, fo), ...(gr ? { grad: gr } : {}), ...(one ? style : {}) });
              return;
            }
            let pts = toPts(sp), cut = false;
            closedSubs.forEach((hs, b) => {
              if (depth[b] !== depth[a] + 1 || !pointInPoly(polys[a], polys[b][0][0], polys[b][0][1])) return;
              let hp = toPts(hs);
              if (Math.sign(polyArea(polys[b])) === Math.sign(polyArea(polys[a]))) { // the hole must go round the other way
                hp = hp.slice().reverse().map(q => (q.length > 3 ? [q[0], q[1], 1, q[5], q[6], q[3], q[4]] : q));
              }
              let best = [0, 0, Infinity];
              pts.forEach((p, i1) => hp.forEach((q, i2) => { const d = (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2; if (d < best[2]) best = [i1, i2, d]; }));
              const [i1, i2] = best, hole = hp.slice(i2).concat(hp.slice(0, i2));
              const flatIn = q => (q.length > 3 ? [q[0], q[1], 1, 0, 0, q[5], q[6]] : q.slice());
              const flatOut = q => (q.length > 3 ? [q[0], q[1], 1, q[3], q[4], 0, 0] : q.slice());
              pts = pts.slice(0, i1).concat([flatIn(pts[i1])], [flatOut(hole[0])], hole.slice(1), [flatIn(hole[0])], [flatOut(pts[i1])], pts.slice(i1 + 1));
              cut = true;
            });
            const one = !!(!cut && showStroke && subs.length === 1);
            const gr = /^url\(/.test(cs.fill) ? svgGradient(svg, el, cs.fill, M) : null;
            made.push({ pts, color: one ? stroke.hex : fill.hex, size: one ? sw2 : 1, alpha: one ? Math.min(1, so) : 1, closed: true, smooth: false, line: one, fill: gr ? gr.stops[0][1] : fill.hex, fillAlpha: Math.min(1, fo), ...(gr ? { grad: gr } : {}), ...(one ? style : {}) });
          });
        }
        if (showStroke && !(showFill && made.length === 1 && made[0].line)) {
          subs.forEach(sp => made.push({ pts: toPts(sp), color: stroke.hex, size: sw2, alpha: Math.min(1, so), closed: sp.closed, smooth: false, line: true, fill: null, ...style }));
        }
        const regions = clipRegions(el, M0);
        if (regions === null) return; // clipped away entirely
        const kept = regions.length ? made.flatMap(sh => clipToRegions(sh, regions)) : made;
        if (kept.length > 1) { grp++; kept.forEach(m => { m.grp = grp; }); }
        shapes.push(...kept);
      });
      // text becomes editable text
      const texts = [];
      svg.querySelectorAll('text').forEach(el => {
        if (el.closest(skip) || texts.length > 500) return;
        const str = el.textContent.replace(/\s+/g, ' ').trim();
        if (!str) return;
        const cs = getComputedStyle(el), col = cssColor(cs.fill, svg);
        if (!col || cs.display === 'none') return;
        const M = new DOMMatrix([k, 0, 0, k, ox, oy]).multiply(base).multiply(el.getScreenCTM());
        const sc = Math.sqrt(Math.abs(M.a * M.d - M.b * M.c)), bb = el.getBBox(), q = M.transformPoint(new DOMPoint(bb.x, bb.y));
        const anchor = cs.textAnchor;
        texts.push({ x: Math.round(q.x), y: Math.round(q.y), text: str, font: cs.fontFamily || 'sans-serif', size: Math.max(4, Math.round((parseFloat(cs.fontSize) || 16) * sc * 10) / 10),
          bold: (parseInt(cs.fontWeight, 10) || 400) >= 600, italic: cs.fontStyle === 'italic', color: col.hex, alpha: col.a, align: anchor === 'middle' ? 'center' : anchor === 'end' ? 'right' : 'left', kind: 'static' });
      });
      shapes.texts = texts;
      return shapes;
    } finally { host.remove(); }
  }
  async function importSvgVector(file) {
    let shapes;
    try { shapes = svgShapes(await file.text()); } catch (err) { setStatus(`"${file.name}" could not be read as an SVG file`); return; }
    if (!shapes.length && !(shapes.texts || []).length) { setStatus(`"${file.name}" has no shapes that can become vector lines`); return; }
    addVectorShapes('Import SVG', baseName(file), shapes, state.frame, shapes.texts);
    setStatus(`"${file.name}": ${shapes.length} vector line${shapes.length > 1 ? 's' : ''} on a new vector layer. Shapes made of several parts are grouped.`);
  }

  // Ask how to bring something in. choices: [{ value, label, hint }]. Resolves to the value or null.
  let importDone = null;
  function askImport(title, info, choices, sound) {
    $('impTitle').textContent = title;
    $('impInfo').textContent = info;
    const box = $('impChoices');
    box.innerHTML = '';
    choices.forEach((c, i) => {
      const l = document.createElement('label');
      l.className = 'imp-choice';
      l.innerHTML = `<input type="radio" name="impWhat" value="${c.value}"${i ? '' : ' checked'}> <span><b></b><small></small></span>`;
      l.querySelector('b').textContent = c.label;
      l.querySelector('small').textContent = c.hint || '';
      box.appendChild(l);
    });
    $('impSoundBox').hidden = !sound;
    $('impSound').checked = true;
    $('impAt').textContent = `It goes in at frame ${state.frame + 1} (the current frame).`;
    return new Promise(res => {
      if (importDone) importDone(null);
      importDone = v => { importDone = null; res(v); };
      $('importDialog').showModal();
    });
  }
  $('importDialog').querySelector('form').addEventListener('submit', e => {
    e.preventDefault();
    const ok = e.submitter && e.submitter.value === 'ok', pick = $('importDialog').querySelector('input[name=impWhat]:checked');
    $('importDialog').close();
    if (importDone) importDone(ok && pick ? { what: pick.value, sound: $('impSound').checked } : null);
  });
  $('importDialog').addEventListener('close', () => { if (importDone) importDone(null); });

  // A new layer holding `cels` from frame `at` on, added above (or, for a reference, below) the
  // current layer. One undo step; the animation gets longer if needed.
  function addLayerWithCels(label, layer, cels, at, below) {
    const oldCount = state.frameCount, count = Math.max(oldCount, at + cels.length), prev = state.layer;
    const cur = curLayer();
    layer.cels = new Array(count).fill(null);
    cels.forEach((c, i) => { layer.cels[at + i] = c; });
    const idx = below ? state.layer : state.layer + 1;
    commit({
      label,
      do() {
        state.layers.forEach(l => { while (l.cels.length < count) l.cels.push(null); });
        state.frameCount = count;
        state.layers.splice(idx, 0, layer);
        layer.folder = cur && cur.type !== 'folder' ? cur.folder || null : cur || null;
        state.layer = below ? idx + 1 : idx;
        if (below) state.layer = state.layers.indexOf(cur);
        state.frame = at;
      },
      undo() {
        state.layers.splice(state.layers.indexOf(layer), 1);
        state.frameCount = oldCount;
        state.layers.forEach(l => { if (l.cels.length > oldCount) l.cels.length = oldCount; });
        state.layer = prev;
        state.frame = Math.min(state.frame, oldCount - 1);
      },
    });
  }
  function refLayer(name) {
    const l = makeLayer(name);
    l.type = 'guide';
    l.ref = true;
    l.refAlpha = 0.5;
    l.locked = true;
    return l;
  }
  function addSymbolFromPicture(name, pic) {
    const symLayer = makeLayer('Layer 1');
    symLayer.cels = [fitted(pic)];
    const sym = { id: symSeq++, name, layers: [symLayer], frameCount: 1 };
    commit({ label: 'Import to Library', do() { state.symbols.push(sym); }, undo() { state.symbols.splice(state.symbols.indexOf(sym), 1); } });
    return sym;
  }

  async function importFiles(list) {
    stopPlay();
    commitText();
    if (sel) dropSelection();
    if (editing) { setStatus('Import on the main timeline (click Done to leave the symbol first)'); return; }
    const files = [...list];
    const video = files.find(isVideoFile);
    if (video) { await importVideo(video); return; }
    const snd = files.find(f => /^audio\//.test(f.type) || /\.(mp3|wav|ogg|opus|m4a|aac|flac|aiff?|aifc|au|snd)$/i.test(f.name));
    if (snd) { await importSound(snd); return; }
    const pics = files.filter(isImageFile).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    if (!pics.length) { setStatus('Pick pictures (PNG, JPG, GIF, WebP, SVG) or a video (MP4, WebM, MOV)'); return; }
    const f = state.frame, layer = curLayer();
    if (pics.length === 1) {
      const canHere = layer && layer.type !== 'folder' && !isVector(layer) && !layer.inst && !layer.skin && !isLocked(layer) && !selBlockReason(layer, f);
      const isSvg = /\.svg$/i.test(pics[0].name) || pics[0].type === 'image/svg+xml';
      const choice = await askImport(`Import "${pics[0].name}"`, 'How should the picture come in?', [
        ...(isSvg ? [{ value: 'svg', label: 'As vector lines', hint: 'A new vector layer with the shapes, lines and colours of the SVG, ready to reshape with the Points tool.' }] : []),
        ...(canHere ? [{ value: 'here', label: 'Onto this layer', hint: `On "${layer.name}" at this frame. Move and scale it, then press Enter.` }] : []),
        { value: 'layer', label: 'On a new layer', hint: 'A new layer above this one. Move and scale it, then press Enter.' },
        { value: 'ref', label: 'As a reference layer', hint: 'Faded and locked, to trace over. Shown while you work, never exported.' },
        { value: 'library', label: 'Into the Library', hint: 'As a symbol you can place many times.' },
        ...(!isSvg ? [{ value: 'trace', label: 'Traced into vector lines', hint: 'A new vector layer: the picture turned into filled shapes of a few colours.' }] : []),
      ]);
      if (!choice) return;
      if (choice.what === 'svg') { await importSvgVector(pics[0]); return; }
      let pic;
      try { pic = await loadPicture(pics[0]); } catch (err) { setStatus(`"${pics[0].name}" could not be read as a picture`); return; }
      const name = baseName(pics[0]);
      if (choice.what === 'here') { pasteCanvas(pic, null); sel.label = 'Import picture'; return; }
      if (choice.what === 'trace') {
        const o = await askTrace(`"${name}" becomes filled vector shapes on a new layer, fitted to the stage.`);
        if (!o) return;
        setStatus('Tracing…');
        await pause0();
        const shapes = traceCanvas(fitted(pic), o);
        if (!shapes.length) { setStatus('Nothing to trace'); return; }
        addVectorShapes('Import traced picture', name, shapes, f);
        setStatus(`"${name}" traced into ${shapes.length} vector shapes`);
        return;
      }
      if (choice.what === 'layer') {
        const l = makeLayer(name);
        addLayerWithCels('Import picture', l, [], f, false);
        pasteCanvas(pic, null);
        if (sel) sel.label = 'Import picture';
        return;
      }
      if (choice.what === 'ref') {
        const cel = fitted(pic), l = refLayer(name), end = Math.max(f, state.frameCount - 1);
        addLayerWithCels('Import reference', l, Array(end - f + 1).fill(cel), f, true);
        setStatus(`"${name}" is a reference layer under "${layer.name}": faded and locked, never exported. Right-click it to change how strongly it shows.`);
        return;
      }
      const sym = addSymbolFromPicture(name, pic);
      setStatus(`"${sym.name}" is in the Library. Place it from there.`);
      return;
    }
    const choice = await askImport(`Import ${pics.length} pictures`, `In name order: ${pics[0].name} … ${pics[pics.length - 1].name}`, [
      { value: 'seq', label: 'As an animation on a new layer', hint: `One picture per frame, frames ${f + 1} to ${f + pics.length}.` },
      { value: 'ref', label: 'As a reference sequence', hint: 'One picture per frame, faded and locked to trace over; never exported.' },
      { value: 'library', label: 'Into the Library', hint: 'Each picture becomes a symbol.' },
    ]);
    if (!choice) return;
    if (pics.length > MAX_IMPORT_FRAMES && choice.what !== 'library') { setStatus(`That is more than ${MAX_IMPORT_FRAMES} pictures: import them in parts`); return; }
    const loaded = [];
    for (let i = 0; i < pics.length; i++) {
      setStatus(`Reading picture ${i + 1} of ${pics.length}…`);
      try { loaded.push(await loadPicture(pics[i])); } catch (err) { setStatus(`"${pics[i].name}" could not be read as a picture`); return; }
    }
    if (choice.what === 'library') { loaded.forEach((pic, i) => addSymbolFromPicture(baseName(pics[i]), pic)); setStatus(`${loaded.length} pictures added to the Library`); return; }
    const name = baseName(pics[0]).replace(/[\s_-]*\d+$/, '') || 'Sequence';
    const l = choice.what === 'ref' ? refLayer(name) : makeLayer(name);
    addLayerWithCels(choice.what === 'ref' ? 'Import reference' : 'Import sequence', l, loaded.map(pic => fitted(pic)), f, choice.what === 'ref');
    setStatus(`${loaded.length} pictures on "${l.name}", frames ${f + 1}–${f + loaded.length}`);
  }

  async function importVideo(file) {
    const url = URL.createObjectURL(file), v = document.createElement('video');
    v.muted = true; v.preload = 'auto'; v.playsInline = true; v.src = url;
    try {
      await new Promise((res, rej) => { v.onloadeddata = res; v.onerror = () => rej(new Error('unreadable')); setTimeout(() => rej(new Error('timeout')), 15000); });
    } catch (err) {
      URL.revokeObjectURL(url);
      setStatus(`"${file.name}" could not be read as a video here. Try MP4 (H.264) or WebM.`);
      return;
    }
    if (!Number.isFinite(v.duration)) { // some files (often recorded in a browser) don't say how long they are: seek to the end to find out
      await new Promise(res => { v.ondurationchange = () => { if (Number.isFinite(v.duration)) res(); }; v.onseeked = res; v.currentTime = 1e7; setTimeout(res, 5000); });
      v.ondurationchange = null;
    }
    const fps = state.fps, dur = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : MAX_IMPORT_FRAMES / state.fps, f = state.frame;
    const all = Math.max(1, Math.round(dur * fps)), n = Math.min(all, MAX_IMPORT_FRAMES);
    const choice = await askImport(`Import "${file.name}"`,
      `${dur.toFixed(1)} s at ${v.videoWidth}×${v.videoHeight}: ${n} frames at ${fps} fps` + (all > n ? ` (only the first ${n} frames; the rest is left out)` : '') + '.', [
        { value: 'ref', label: 'As a reference layer', hint: 'Faded and locked, to trace over (rotoscoping). Shown while you work, never exported.' },
        { value: 'seq', label: 'As frames on a new layer', hint: 'Each video frame becomes a drawing you can paint on, and it is exported.' },
      ], true);
    if (!choice) { URL.revokeObjectURL(url); return; }
    const cels = [];
    try {
      for (let i = 0; i < n; i++) {
        const t = Math.min(dur - 0.001, (i + 0.5) / fps);
        await new Promise((res, rej) => { v.onseeked = res; v.onerror = rej; v.currentTime = t; setTimeout(res, 3000); });
        cels.push(fitted(v, v.videoWidth, v.videoHeight));
        if (i % 10 === 0) setStatus(`Reading video frame ${i + 1} of ${n}…`);
      }
    } finally { URL.revokeObjectURL(url); }
    const name = baseName(file);
    const l = choice.what === 'ref' ? refLayer(name) : makeLayer(name);
    addLayerWithCels(choice.what === 'ref' ? 'Import reference video' : 'Import video', l, cels, f, choice.what === 'ref');
    setStatus(`"${name}": ${cels.length} frames from frame ${f + 1}` + (choice.what === 'ref' ? ', as a faded, locked reference under this layer.' : '.'));
    if (choice.sound) {
      const back = state.frame;
      state.frame = f;
      try { await importSound(file); } catch (err) { /* no sound track */ }
      state.frame = back;
    }
  }
  $('btnImport').onclick = () => $('importInput').click();
  $('btnView').onclick = e => { const r = e.currentTarget.getBoundingClientRect(); showViewMenu(r.left, r.bottom + 2); };
  $('importInput').addEventListener('change', e => {
    const files = [...e.target.files];
    e.target.value = '';
    if (files.length) importFiles(files);
  });
  // drop pictures or a video onto the stage
  $('stageArea').addEventListener('dragover', e => {
    if ([...(e.dataTransfer && e.dataTransfer.items) || []].some(i => i.kind === 'file')) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; $('stageArea').classList.add('drop-here'); }
  });
  $('stageArea').addEventListener('dragleave', () => $('stageArea').classList.remove('drop-here'));
  $('stageArea').addEventListener('drop', e => {
    $('stageArea').classList.remove('drop-here');
    const files = [...((e.dataTransfer && e.dataTransfer.files) || [])];
    if (!files.length) return;
    e.preventDefault();
    if (files.some(f => /\.(ffa)$/i.test(f.name))) { setStatus('To open a project, use Open'); return; }
    importFiles(files);
  });

  // Put a new instance of a symbol on a new layer, from this frame to the end.
  function placeSymbol(sym, at0) {
    stopPlay();
    if (editing && symContains(sym, editing.sym)) { alert(`"${sym.name}" can't go inside itself.`); return; }
    const l = makeInstLayer(sym, state.frame, state.frameCount - 1, { ...identInst(), ...(at0 || {}) });
    const cur = curLayer();
    // goes just above the current layer, in its folder (or at the top of the current folder)
    const at = isFolder(cur) ? state.layer : state.layer + 1;
    l.folder = isFolder(cur) ? cur : cur.folder || null;
    commit({
      label: 'Place symbol',
      do() { state.layers.splice(at, 0, l); state.layer = at; },
      undo() { state.layers.splice(at, 1); state.layer = at - 1; },
    });
    setTool('move');
    setStatus(`Placed "${sym.name}" on a new layer. Drag it to move it, Shift+drag to scale, Alt+drag to rotate.`);
  }

  function deleteSymbol(sym) {
    if (symUsed(sym)) { alert(`"${sym.name}" is still used. Delete the layers that show it first.`); return; }
    if (!confirm(`Delete the symbol "${sym.name}" from the Library?`)) return;
    const i = state.symbols.indexOf(sym);
    commit({ label: 'Delete symbol', do() { state.symbols.splice(i, 1); }, undo() { state.symbols.splice(i, 0, sym); } });
  }

  async function renameSymbol(sym) {
    const n = await askText('Symbol name', sym.name);
    if (!n || !n.trim()) return;
    const before = sym.name, after = n.trim();
    commit({ label: 'Rename symbol', do() { sym.name = after; }, undo() { sym.name = before; } });
  }

  // ---------- Scenes ----------
  const sceneOf = i => (i === sceneIdx ? mainState() : scenes[i].data);
  function stashScene() {
    return {
      layers: state.layers, frameCount: state.frameCount, frame: state.frame, layer: state.layer,
      camera: state.camera, sounds: state.sounds, labels: state.labels, range: state.range,
      selSound, undo: undoStack, redo: redoStack,
    };
  }
  function loadScene(d) {
    state.layers = d.layers; state.frameCount = d.frameCount;
    state.frame = Math.max(0, Math.min(d.frameCount - 1, d.frame || 0));
    state.layer = Math.max(0, Math.min(d.layers.length - 1, d.layer != null ? d.layer : d.layers.length - 1));
    state.camera = d.camera || []; state.sounds = d.sounds || []; state.labels = d.labels || []; state.range = d.range || null;
    selSound = d.selSound || null;
    undoStack = d.undo || []; redoStack = d.redo || [];
    tlSel = null; vsel = null;
    histSig = null;
  }
  function switchScene(i, quiet) {
    if (i === sceneIdx || i < 0 || i >= scenes.length) return;
    if (editing) exitSymbol();
    stopPlay();
    commitText();
    if (sel) dropSelection();
    scenes[sceneIdx].data = stashScene();
    sceneIdx = i;
    const d = scenes[i].data;
    scenes[i].data = null;
    loadScene(d);
    refresh();
    if (!quiet) setStatus(`Scene ${i + 1} of ${scenes.length}: ${scenes[i].name}`);
  }
  function emptyScene() {
    const l = makeLayer();
    l.cels = [null];
    return { layers: [l], frameCount: 1, frame: 0, layer: 0, camera: [], sounds: [], labels: [], range: null, undo: [], redo: [] };
  }
  function sceneName(base) {
    const used = new Set(scenes.map(x => x.name));
    if (base && !used.has(base)) return base;
    for (let n = scenes.length + 1; ; n++) { const t = base ? `${base} ${n}` : `Scene ${n}`; if (!used.has(t)) return t; }
  }
  function addScene(d, name) {
    if (editing) exitSymbol();
    scenes.splice(sceneIdx + 1, 0, { name, data: d });
    switchScene(sceneIdx + 1, true);
    markDirty();
    setStatus(`Added "${name}" (scene ${sceneIdx + 1} of ${scenes.length})`);
  }
  function duplicateScene() {
    if (editing) exitSymbol();
    const src = stashScene(), map = new Map();
    const layers = src.layers.map(l => { const n = cloneLayer(l, l.name); map.set(l, n); return n; });
    src.layers.forEach(l => {
      const n = map.get(l);
      n.folder = l.folder ? map.get(l.folder) || null : null;
      if (n.inst) {
        if (l.inst.parent) n.inst.parent = map.get(l.inst.parent) || undefined;
        if (l.inst.path) n.inst.path = map.get(l.inst.path) || undefined;
      }
    });
    addScene({
      layers, frameCount: src.frameCount, frame: src.frame, layer: src.layer,
      camera: src.camera.map(k => ({ ...k })), labels: (src.labels || []).map(x => ({ ...x })), range: src.range ? { ...src.range } : null,
      sounds: src.sounds.map(x => ({ ...x, id: soundSeq++ })), undo: [], redo: [],
    }, sceneName(`${scenes[sceneIdx].name} copy`));
  }
  function deleteScene() {
    if (scenes.length < 2) { setStatus('A project needs at least one scene'); return; }
    const name = scenes[sceneIdx].name;
    if (!confirm(`Delete the scene "${name}" with all its layers and drawings? This can't be undone.`)) return;
    if (editing) exitSymbol();
    stopPlay();
    const gone = sceneIdx, to = gone > 0 ? gone - 1 : 1;
    switchScene(to, true);
    scenes.splice(gone, 1);
    if (sceneIdx > gone) sceneIdx--;
    markDirty();
    refresh();
    setStatus(`Deleted the scene "${name}"`);
  }
  function moveScene(dir) {
    const j = sceneIdx + dir;
    if (j < 0 || j >= scenes.length) return;
    [scenes[sceneIdx], scenes[j]] = [scenes[j], scenes[sceneIdx]];
    sceneIdx = j;
    markDirty();
    refresh();
    setStatus(`"${scenes[j].name}" is now scene ${j + 1}`);
  }
  async function renameScene(i) {
    const n = await askText('Scene name', scenes[i].name);
    if (!n || !n.trim()) return;
    scenes[i].name = n.trim().slice(0, 80);
    markDirty();
    refresh();
  }
  let sceneSig = '';
  function renderScenes() {
    const list = $('sceneList');
    if (!list) return;
    const sig = scenes.map((x, i) => x.name + ':' + (i === sceneIdx ? state.frameCount + '*' : x.data ? x.data.frameCount : '?')).join('|');
    $('scDel').disabled = scenes.length < 2;
    $('scUp').disabled = sceneIdx === 0;
    $('scDown').disabled = sceneIdx === scenes.length - 1;
    if (sig === sceneSig) return;
    sceneSig = sig;
    list.innerHTML = '';
    scenes.forEach((x, i) => {
      const d = document.createElement('div');
      d.className = 'scene-item' + (i === sceneIdx ? ' current' : '');
      d.setAttribute('role', 'option');
      d.setAttribute('aria-selected', i === sceneIdx ? 'true' : 'false');
      const fc = i === sceneIdx ? state.frameCount : x.data ? x.data.frameCount : 0;
      const name = document.createElement('span'); name.textContent = `${i + 1}. ${x.name}`;
      const info = document.createElement('small'); info.textContent = `${fc} frame${fc === 1 ? '' : 's'}`;
      d.append(name, info);
      d.title = 'Click to open this scene; double-click to rename it';
      d.onclick = () => switchScene(i);
      d.ondblclick = () => renameScene(i);
      list.appendChild(d);
    });
  }
  $('scAdd').onclick = () => addScene(emptyScene(), sceneName());
  $('scDup').onclick = duplicateScene;
  $('scDel').onclick = deleteScene;
  $('scUp').onclick = () => moveScene(-1);
  $('scDown').onclick = () => moveScene(1);
  // Playback reached the end of this scene: go on to the next one (or back to the first).
  function playNextScene() {
    if (scenes.length < 2 || !$('scPlayAll').checked || state.range) return false;
    let next = sceneIdx + 1;
    if (next >= scenes.length) { if (!state.loop) return false; next = 0; }
    stopPlay();
    switchScene(next, true);
    state.frame = 0;
    play();
    return true;
  }

  // Editing a symbol swaps its layers and frames into the timeline; Done swaps the main ones back.
  function editSymbol(sym) {
    if (editing && editing.sym === sym) return;
    if (editing) exitSymbol();
    stopPlay();
    commitText();
    if (sel) dropSelection();
    editing = {
      sym,
      stash: {
        layers: state.layers, frameCount: state.frameCount, frame: state.frame, layer: state.layer,
        camera: state.camera, sounds: state.sounds, selSound, undo: undoStack, redo: redoStack,
        labels: state.labels, range: state.range,
      },
    };
    state.layers = sym.layers;
    state.frameCount = sym.frameCount;
    state.frame = 0;
    state.layer = sym.layers.length - 1;
    state.camera = [];
    state.labels = []; state.range = null;
    state.sounds = []; selSound = null;
    undoStack = []; redoStack = [];
    if (state.tool === 'camera') setTool('brush');
    $('symName').textContent = sym.name;
    $('symBar').hidden = false;
    refresh();
    setStatus(`Editing the symbol "${sym.name}". Every copy of it changes too. Click Done (or press Esc) to go back.`);
  }

  function exitSymbol() {
    if (!editing) return;
    stopPlay();
    commitText();
    if (sel) dropSelection();
    const { sym, stash } = editing;
    sym.layers = state.layers;
    sym.frameCount = state.frameCount;
    editing = null;
    state.layers = stash.layers;
    state.frameCount = stash.frameCount;
    state.frame = stash.frame;
    state.layer = stash.layer;
    state.camera = stash.camera;
    state.labels = stash.labels; state.range = stash.range;
    state.sounds = stash.sounds; selSound = stash.selSound;
    undoStack = stash.undo; redoStack = stash.redo;
    $('symBar').hidden = true;
    refresh();
    setStatus(`Back on the main timeline. "${sym.name}" is ${sym.frameCount} frame${sym.frameCount === 1 ? '' : 's'} long.`);
  }

  // Library panel
  function symThumb(sym, size = 64) {
    const W = size, H = Math.max(8, Math.round(size * state.h / state.w));
    const c = makeCanvas(W, H), ctx = c.getContext('2d');
    ctx.scale(W / state.w, H / state.h);
    drawFrameLayers(ctx, 0, { depth: 1 }, sym.layers);
    return c.toDataURL();
  }
  // The Library: a preview of the picked symbol, a search box, a list you can sort, buttons below.
  const LIB_IC = {
    graphic: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3"><path d="M3 12.5 8 3l5 9.5z"/><circle cx="11.5" cy="5" r="2.2"/></svg>',
    clip: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3"><rect x="2" y="4" width="12" height="9" rx="1"/><path d="M2 7h12M5 4l-1 3M9 4 8 7M13 4l-1 3"/></svg>',
    button: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3"><rect x="1.5" y="4.5" width="13" height="7" rx="3.5"/><path d="M7 7.2v3.6l3-1.8z" fill="currentColor"/></svg>',
  };
  const TYPE_NAME = { graphic: 'Graphic', clip: 'Movie clip', button: 'Button' };
  let libSel = null, libSort = { by: 'name', dir: 1 }, libPrev = null;
  const symKind = sym => (sym.type === 'clip' || sym.type === 'button' ? sym.type : 'graphic');
  function renderLibrary() {
    const list = $('libList');
    list.parentElement.oncontextmenu = e => { if (e.target.closest('.lib-item')) return; const c = getClip(); e.preventDefault(); showMenu(e.clientX, e.clientY, [['Convert the drawing to a symbol (F8)', '', () => $('btnToSymbol').click(), true], ['Paste symbol', '', pasteLayers, !!(c && c.kind === 'symbols')]]); };
    if (libSel && !state.symbols.includes(libSel)) libSel = null;
    if (!libSel && state.symbols.length) libSel = state.symbols[0];
    const q = $('libSearch').value.trim().toLowerCase();
    const shown = state.symbols.filter(sym => !q || sym.name.toLowerCase().includes(q))
      .sort((a, b) => libSort.dir * (libSort.by === 'type' ? symKind(a).localeCompare(symKind(b)) || a.name.localeCompare(b.name, undefined, { numeric: true }) : a.name.localeCompare(b.name, undefined, { numeric: true })));
    $('libCount').textContent = `${state.symbols.length} item${state.symbols.length === 1 ? '' : 's'}${q ? ` · ${shown.length} shown` : ''}`;
    $('libEmpty').hidden = state.symbols.length > 0;
    $('libSortName').textContent = 'Name' + (libSort.by === 'name' ? (libSort.dir > 0 ? ' ↑' : ' ↓') : '');
    $('libSortType').textContent = 'Type' + (libSort.by === 'type' ? (libSort.dir > 0 ? ' ↑' : ' ↓') : '');
    $('libSortName').classList.toggle('on', libSort.by === 'name'); $('libSortType').classList.toggle('on', libSort.by === 'type');
    ['libPlace', 'libEdit', 'libRename', 'libDelete'].forEach(id => { $(id).disabled = !libSel; });
    // the preview: only redrawn when the picked symbol or the project changed
    if ($('dockBody').dataset.show === 'lib') {
      const key = libSel ? `${libSel.id}:${dataSeq}:${state.w}x${state.h}` : '';
      if (key !== libPrev) { libPrev = key; $('libPrevImg').src = libSel ? symThumb(libSel, 280) : ''; }
      $('libPrevNote').hidden = !!libSel;
    }
    list.innerHTML = '';
    shown.forEach(sym => {
      const row = document.createElement('div');
      const kind = symKind(sym);
      row.className = 'lib-item' + (editing && editing.sym === sym ? ' editing' : '');
      row.setAttribute('role', 'option');
      row.setAttribute('aria-selected', String(sym === libSel));
      row.draggable = true;
      row.title = `${sym.name}: ${TYPE_NAME[kind].toLowerCase()}, ${symFrames(sym)} frame${symFrames(sym) === 1 ? '' : 's'}. Double-click to edit, drag onto the stage to place, right-click for more.`;
      row.innerHTML = `<span class="lib-ic">${LIB_IC[kind]}</span><span class="lib-name"></span><span class="lib-type">${TYPE_NAME[kind]}</span>`;
      row.querySelector('.lib-name').textContent = sym.name;
      row.onclick = () => { libSel = sym; renderLibrary(); };
      row.ondblclick = () => editSymbol(sym);
      row.ondragstart = e => { libSel = sym; e.dataTransfer.setData('text/x-freeframe-symbol', String(sym.id)); e.dataTransfer.effectAllowed = 'copy'; };
      row.oncontextmenu = e => {
        e.preventDefault(); e.stopPropagation();
        libSel = sym; renderLibrary();
        const c = getClip();
        showMenu(e.clientX, e.clientY, [
          ['Place on the stage', '', () => placeSymbol(sym), true],
          ['Edit', 'double-click', () => editSymbol(sym), true],
          ['Rename…', '', () => renameSymbol(sym), true],
          '-',
          ['Copy symbol', '', () => copySymbol(sym), true],
          ['Paste symbol', '', pasteLayers, !!(c && c.kind === 'symbols')],
          '-',
          ['Delete', '', () => deleteSymbol(sym), true],
        ]);
      };
      list.appendChild(row);
    });
  }
  $('libSearch').addEventListener('input', renderLibrary);
  $('libSearch').addEventListener('keydown', e => e.stopPropagation());
  $('libSortName').onclick = () => { libSort = { by: 'name', dir: libSort.by === 'name' ? -libSort.dir : 1 }; renderLibrary(); };
  $('libSortType').onclick = () => { libSort = { by: 'type', dir: libSort.by === 'type' ? -libSort.dir : 1 }; renderLibrary(); };
  $('libPlace').onclick = () => { if (libSel) placeSymbol(libSel); };
  $('libEdit').onclick = () => { if (libSel) editSymbol(libSel); };
  $('libRename').onclick = () => { if (libSel) renameSymbol(libSel); };
  $('libDelete').onclick = () => { if (libSel) deleteSymbol(libSel); };
  // drop a symbol from the Library onto the stage: a copy goes where it was dropped
  $('stageArea').addEventListener('dragover', e => { if (e.dataTransfer && [...e.dataTransfer.types].includes('text/x-freeframe-symbol')) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
  $('stageArea').addEventListener('drop', e => {
    const id = e.dataTransfer && e.dataTransfer.getData('text/x-freeframe-symbol');
    if (!id) return;
    e.preventDefault(); e.stopPropagation();
    const sym = state.symbols.find(x => String(x.id) === id);
    if (sym) { const p = toCanvas(e); placeSymbol(sym, { x: Math.round(p.x), y: Math.round(p.y) }); }
  }, true);

  // Instance keys (Move tool on an instance layer): drag to move, Shift+drag to scale, Alt+drag to rotate.
  // Classic tween on or off between a symbol key and the next one (off: the copy jumps at the next key)
  function setClassicTween(layer, key, hold) {
    const inst = layer.inst, before = inst.keys, after = before.map(k => { if (k !== key) return k; const c = { ...k }; if (hold) c.hold = true; else delete c.hold; return c; });
    commit({ label: hold ? 'Remove classic tween' : 'Create classic tween', do() { inst.keys = after; }, undo() { inst.keys = before; } });
    setStatus(hold ? `"${layer.name}" now holds still from frame ${key.f + 1} and jumps at the next key` : `"${layer.name}" now glides from frame ${key.f + 1} to the next key`);
  }
  function setInstKey(layer, f, vals, label = 'Move symbol') {
    const inst = layer.inst, before = inst.keys, old = instKeyAt(inst, f), cur = instAt(inst, f);
    const key = {
      f, x: vals.x, y: vals.y, s: Math.max(0.01, Math.min(50, vals.s)), rot: vals.rot,
      alpha: Math.max(0, Math.min(1, vals.alpha)), ease: (old && old.ease) || 'inout',
    };
    const rx = vals.rx != null ? vals.rx : cur.rx || 0, ry = vals.ry != null ? vals.ry : cur.ry || 0;
    if (rx) key.rx = rx;
    if (ry) key.ry = ry;
    if (old && old.pe) key.pe = old.pe;
    if (old && old.fx) key.fx = old.fx;
    if (old && old.sf != null) key.sf = old.sf;
    if (old && old.hold) key.hold = true;
    const after = before.filter(k => k.f !== f).concat(key).sort((a, b) => a.f - b.f);
    const i = state.layers.indexOf(layer);
    commit({
      label,
      do() { inst.keys = after; state.frame = f; if (i >= 0) state.layer = i; },
      undo() { inst.keys = before; state.frame = f; if (i >= 0) state.layer = i; },
    });
  }
  function setInstProp(layer, prop, value, label) {
    const inst = layer.inst, before = inst[prop];
    if (before === value) return;
    commit({ label, do() { inst[prop] = value; }, undo() { inst[prop] = before; } });
  }
  function startInstDrag(e, p, layer) {
    const inst = layer.inst;
    if (state.frame < inst.start || state.frame > inst.end) {
      setStatus(`"${layer.name}" shows its symbol on frames ${inst.start + 1}–${inst.end + 1} only`);
      return;
    }
    const c0 = { ...instAt(inst, state.frame) };
    instDrag = { inst, layer, c0, cur: { ...c0 }, p0: p, shift: e.shiftKey, alt: e.altKey };
    try { stage.setPointerCapture(e.pointerId); } catch (err) { /* keep dragging without capture */ }
  }
  function dragInst(e) {
    const d = instDrag, p = toCanvas(e), c = { ...d.c0 };
    let dx = p.x - d.p0.x, dy = p.y - d.p0.y;
    if (d.mode === 'rot3d') { // left-right turns round the up-down line, up-down tips the top
      c.ry = Math.round(((d.c0.ry || 0) + dx * 0.5) * 10) / 10;
      c.rx = Math.round(((d.c0.rx || 0) - dy * 0.5) * 10) / 10;
      if (e.shiftKey) { c.rx = Math.round(c.rx / 15) * 15; c.ry = Math.round(c.ry / 15) * 15; }
      d.cur = c; scheduleRender(); updateInstPanel(); return;
    }
    if (d.mode === 'move3d') {
      if (e.shiftKey) c.s = Math.max(0.05, Math.min(20, d.c0.s * Math.exp(-dy / 200))); // nearer (bigger) or further away (smaller)
      else { c.x = Math.round(d.c0.x + dx); c.y = Math.round(d.c0.y + dy); }
      d.cur = c; scheduleRender(); updateInstPanel(); return;
    }
    if (parentOf(d.layer, state.layers)) {
      // it follows a parent: turn the pointer's movement into the copy's own (unparented) space
      const inv = parentPart(d.layer, state.frame, state.layers).inverse();
      const a = inv.transformPoint(new DOMPoint(d.p0.x, d.p0.y)), b = inv.transformPoint(new DOMPoint(p.x, p.y));
      dx = b.x - a.x; dy = b.y - a.y;
    }
    if (d.shift) c.s = Math.max(0.01, Math.min(50, d.c0.s * Math.exp(-dy / 150)));
    else if (d.alt) c.rot = Math.round(d.c0.rot + dx / 2);
    else {
      if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
      c.x = Math.round(d.c0.x + dx); c.y = Math.round(d.c0.y + dy);
      if (!parentOf(d.layer, state.layers) && snapping()) {
        const t = snapPoint({ x: d.c0.x + dx, y: d.c0.y + dy }, null, d.layer);
        if (snapMark) { c.x = Math.round(t.x * 100) / 100; c.y = Math.round(t.y * 100) / 100; }
      } else snapMark = null;
    }
    d.cur = c;
    scheduleRender();
    updateInstPanel();
  }
  function endInstDrag() {
    const d = instDrag;
    instDrag = null;
    snapMark = null;
    const c = d.cur, c0 = d.c0;
    if (c.x === c0.x && c.y === c0.y && c.s === c0.s && c.rot === c0.rot && (c.rx || 0) === (c0.rx || 0) && (c.ry || 0) === (c0.ry || 0)) { refresh(); return; }
    setInstKey(d.layer, state.frame, { ...c, s: Math.round(c.s * 1000) / 1000 }, d.mode === 'rot3d' ? '3D rotation' : d.mode === 'move3d' ? '3D move' : undefined);
  }

  // Frames added (by > 0) or removed (by < 0) at `at` move instance ranges and keys.
  function snapInsts() {
    return state.layers.filter(l => l.inst || l.skin).map(l => (l.inst ? [l.inst, l.inst.start, l.inst.end, l.inst.keys] : ['skin', l.skin, l.skin.poses]));
  }
  const restoreInsts = snap => snap.forEach(([i, s, e, k]) => { if (i === 'skin') s.poses = e; else { i.start = s; i.end = e; i.keys = k; } });
  function shiftInsts(at, by) {
    state.layers.forEach(l => {
      if (l.skin) { // pose keys after the change move with their frames
        l.skin.poses = l.skin.poses.filter(k => !(by < 0 && k.f === at)).map(k => (k.f >= at && !(by < 0 && k.f === at) ? { ...k, f: k.f + (by > 0 ? 1 : -1) } : k));
      }
      const inst = l.inst;
      if (!inst) return;
      if (by > 0) {
        if (inst.start >= at) { inst.start++; inst.end++; } else if (inst.end >= at) inst.end++;
        inst.keys = inst.keys.map(k => (k.f >= at ? { ...k, f: k.f + 1 } : k));
      } else {
        if (inst.start > at) inst.start--;
        if (inst.end >= at) inst.end--;
        const keep = inst.keys.length > 1 ? inst.keys.filter(k => k.f !== at) : inst.keys;
        inst.keys = keep.map(k => (k.f > at ? { ...k, f: k.f - 1 } : k));
      }
    });
  }

  const ip = {
    panel: $('instPanel'), info: $('ipInfo'), x: $('ipX'), y: $('ipY'), s: $('ipScale'), rot: $('ipRot'),
    alpha: $('ipAlpha'), ease: $('ipEase'), tint: $('ipTint'), tintAmt: $('ipTintAmt'), mode: $('ipMode'), first: $('ipFirst'),
    parent: $('ipParent'),
  };
  // Follow a path, swap the symbol
  function setPath(layer, pathLayer) {
    const inst = layer.inst, before = { path: inst.path || null, type: pathLayer ? pathLayer.type : null };
    const makeGuide = pathLayer && pathLayer.type === 'normal'; // the path line isn't exported
    commit({
      label: pathLayer ? 'Follow path' : 'Stop following path',
      do() { inst.path = pathLayer || undefined; if (makeGuide) pathLayer.type = 'guide'; },
      undo() { inst.path = before.path || undefined; if (makeGuide) pathLayer.type = before.type; },
    });
    if (pathLayer) setStatus(`"${layer.name}" now moves along the first line on "${pathLayer.name}"${makeGuide ? ', which is now a guide layer (shown while you work, not exported)' : ''}.`);
  }
  $('ipPath').addEventListener('change', () => {
    const l = curLayer();
    if (!l.inst) return;
    const p = $('ipPath').value === '' ? null : state.layers[+$('ipPath').value];
    if ((p || null) !== (l.inst.path || null)) setPath(l, p);
  });
  $('ipOrient').addEventListener('change', () => { const l = curLayer(); if (l.inst) setInstProp(l, 'orient', $('ipOrient').checked || undefined, 'Turn along path'); });
  $('ipPathRev').addEventListener('change', () => { const l = curLayer(); if (l.inst) setInstProp(l, 'pathRev', $('ipPathRev').checked || undefined, 'Reverse path'); });
  $('ipSwap').addEventListener('change', () => {
    const l = curLayer(), sym = state.symbols.find(x => String(x.id) === $('ipSwap').value);
    if (!l.inst || !sym || sym === l.inst.sym) return;
    if (editing && symContains(sym, editing.sym)) { alert(`"${sym.name}" can't go inside itself.`); updateInstPanel(); return; }
    const inst = l.inst, before = inst.sym, first = inst.first;
    commit({ label: 'Swap symbol', do() { inst.sym = sym; inst.first = Math.min(first, Math.max(0, symFrames(sym) - 1)); }, undo() { inst.sym = before; inst.first = first; } });
  });

  ip.parent.addEventListener('change', () => {
    const l = curLayer();
    if (!l.inst) return;
    const p = ip.parent.value === '' ? null : state.layers[+ip.parent.value];
    if ((p || null) !== (parentOf(l, state.layers) || null)) setParent(l, p);
  });
  ip.ease.innerHTML = EASE_OPTIONS;
  function updateInstPanel() {
    const layer = curLayer(), inst = layer && layer.inst;
    ip.panel.hidden = !inst;
    if (!inst) return;
    const f = state.frame, k = instAt(inst, f), key = instKeyAt(inst, f);
    const inRange = f >= inst.start && f <= inst.end;
    ip.info.textContent = `"${inst.sym.name}" on frames ${inst.start + 1}–${inst.end + 1}. ` +
      (!inRange ? 'Not shown on this frame.' : key ? `Key on frame ${f + 1}.` : 'Between keys: a change here adds a key.');
    const set = (el, v) => { if (document.activeElement !== el) el.value = v; };
    set(ip.x, Math.round(k.x)); set(ip.y, Math.round(k.y)); set(ip.s, Math.round(k.s * 100));
    set(ip.rot, Math.round(k.rot)); set(ip.alpha, Math.round(k.alpha * 100));
    showFx(inst);
    set($('ipRx'), Math.round((k.rx || 0) * 10) / 10); set($('ipRy'), Math.round((k.ry || 0) * 10) / 10);
    $('ipPersp').value = String(inst.persp != null ? inst.persp : PERSP_DEFAULT);
    if (![...$('ipPersp').options].some(o => o.value === $('ipPersp').value)) $('ipPersp').value = String(PERSP_DEFAULT);
    const clip = inst.sym.type === 'clip' || inst.sym.type === 'button', isBtn = inst.sym.type === 'button';
    $('ipType').value = isBtn ? 'button' : clip ? 'clip' : 'graphic';
    $('ipMode').closest('label').hidden = clip;
    $('ipFirst').closest('label').hidden = clip;
    $('ipActBox').hidden = !isBtn;
    if (isBtn) {
      const A = inst.action || {};
      $('ipAction').value = A.do || '';
      if (document.activeElement !== $('ipActTo')) $('ipActTo').value = A.to || '';
      if (document.activeElement !== $('ipActUrl')) $('ipActUrl').value = A.url || '';
      $('ipActToRow').hidden = !['goPlay', 'goStop'].includes(A.do);
      $('ipActUrlRow').hidden = A.do !== 'link';
    }
    ip.ease.value = (key && key.ease) || 'inout';
    set(ip.tint, inst.tint); set(ip.tintAmt, Math.round(inst.tintAmt * 100));
    ip.mode.value = inst.mode;
    set(ip.first, inst.first + 1);
    ip.first.max = symFrames(inst.sym);
    // parent choices: the other symbol layers on this timeline that don't already follow this one
    const opts = state.layers.filter(l => l !== layer && l.inst && !followsChain(l, layer));
    const cur = parentOf(layer, state.layers);
    ip.parent.innerHTML = '<option value="">Nothing (moves on its own)</option>' +
      opts.map(l => `<option value="${state.layers.indexOf(l)}">${l.name.replace(/[<&]/g, ch => (ch === '<' ? '&lt;' : '&amp;'))}</option>`).join('');
    ip.parent.value = cur ? String(state.layers.indexOf(cur)) : '';
    { // path: vector layers on this timeline
      const esc = t => t.replace(/[<&]/g, ch => (ch === '<' ? '&lt;' : '&amp;'));
      const paths = state.layers.filter(l => l.vector && !l.inst);
      const pl = inst.path && state.layers.includes(inst.path) ? inst.path : null;
      $('ipPath').innerHTML = '<option value="">No path</option>' + paths.map(l => `<option value="${state.layers.indexOf(l)}">${esc(l.name)}${pathOf(l, f) ? '' : ' (no line yet)'}</option>`).join('');
      $('ipPath').value = pl ? String(state.layers.indexOf(pl)) : '';
      $('ipPathOpts').hidden = !pl;
      $('ipOrient').checked = !!inst.orient;
      $('ipPathRev').checked = !!inst.pathRev;
      $('ipSwap').innerHTML = state.symbols.map(sy => `<option value="${sy.id}">${esc(sy.name)}</option>`).join('');
      $('ipSwap').value = String(inst.sym.id);
    }
    $('ipRemoveKey').disabled = !key || inst.keys.length < 2;
    $('ipBoneBox').hidden = !inRig(layer);
    $('ipLock').checked = !!inst.lockRot;
    $('ipLimit').checked = !!inst.limit;
    $('ipLimits').hidden = !inst.limit;
    if (inst.limit) {
      if (document.activeElement !== $('ipLimMin')) $('ipLimMin').value = inst.limit[0];
      if (document.activeElement !== $('ipLimMax')) $('ipLimMax').value = inst.limit[1];
    }
    $('ipUnbone').hidden = !boneParent(layer);
    if (ge && $('graphDialog').open) { if (layer !== ge.layer) { ge.layer = layer; ge.sel = ge.seg = -1; } drawGraph(); }
  }
  [ip.x, ip.y, ip.s, ip.rot, ip.alpha, $('ipRx'), $('ipRy')].forEach(el => el.addEventListener('change', () => {
    const layer = curLayer();
    if (!layer.inst) return;
    const k = instAt(layer.inst, state.frame);
    const num = (v, d) => (v !== '' && Number.isFinite(+v) ? +v : d);
    setInstKey(layer, state.frame, {
      x: num(ip.x.value, k.x), y: num(ip.y.value, k.y), s: num(ip.s.value, k.s * 100) / 100,
      rot: num(ip.rot.value, k.rot), alpha: num(ip.alpha.value, k.alpha * 100) / 100,
      rx: num($('ipRx').value, k.rx || 0), ry: num($('ipRy').value, k.ry || 0),
    }, el === $('ipRx') || el === $('ipRy') ? 'Tilt' : 'Change symbol');
  }));
  // the edge or middle of a box that `how` lines up with the stage: how far to move
  function alignDelta(B, how, U = { x: 0, y: 0, w: state.w, h: state.h }) {
    return {
      dx: how === 'left' ? U.x - B.x : how === 'hcenter' ? U.x + U.w / 2 - (B.x + B.w / 2) : how === 'right' ? U.x + U.w - (B.x + B.w) : 0,
      dy: how === 'top' ? U.y - B.y : how === 'vcenter' ? U.y + U.h / 2 - (B.y + B.h / 2) : how === 'bottom' ? U.y + U.h - (B.y + B.h) : 0,
    };
  }
  function moveCopyBy(layer, f, dx, dy, label) {
    if (parentOf(layer, state.layers)) { // move in its own space
      const inv = parentPart(layer, f, state.layers).inverse();
      const a = inv.transformPoint(new DOMPoint(0, 0)), c = inv.transformPoint(new DOMPoint(dx, dy));
      dx = c.x - a.x; dy = c.y - a.y;
    }
    if (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01) return false;
    const k = instAt(layer.inst, f);
    setInstKey(layer, f, { x: Math.round((k.x + dx) * 100) / 100, y: Math.round((k.y + dy) * 100) / 100, s: k.s, rot: k.rot, alpha: k.alpha, rx: k.rx || 0, ry: k.ry || 0 }, label);
    return true;
  }
  document.querySelectorAll('[data-ialign]').forEach(b => b.addEventListener('click', () => {
    const layer = curLayer(), f = state.frame;
    if (!layer || !layer.inst) return;
    if (!$('ipAlignStage').checked) { // the copies selected in the timeline, with each other
      const list = (tlSel ? selInfo().layers : []).filter(l => l.inst && f >= l.inst.start && f <= l.inst.end).map(l => [l, instBox(l, f)]).filter(([, B]) => B);
      if (list.length < 2) { setStatus('Select frames across two or more symbol layers in the timeline (drag over them), then line them up'); return; }
      const x0 = Math.min(...list.map(([, B]) => B.x)), y0 = Math.min(...list.map(([, B]) => B.y)), x1 = Math.max(...list.map(([, B]) => B.x + B.w)), y1 = Math.max(...list.map(([, B]) => B.y + B.h));
      const U = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }, keepSel = tlSel;
      groupUndo('Line up symbol copies', () => list.forEach(([l, B]) => { const { dx, dy } = alignDelta(B, b.dataset.ialign, U); moveCopyBy(l, f, dx, dy, 'Line up'); tlSel = keepSel; }));
      tlSel = keepSel; state.frame = f; refresh();
      setStatus(`Lined up ${list.length} symbol copies`);
      return;
    }
    if (f < layer.inst.start || f > layer.inst.end) { setStatus('The symbol copy is not on this frame'); return; }
    const B = instBox(layer, f);
    if (!B) { setStatus('The symbol is empty on this frame'); return; }
    let { dx, dy } = alignDelta(B, b.dataset.ialign);
    if (parentOf(layer, state.layers)) { // move in its own space
      const inv = parentPart(layer, f, state.layers).inverse();
      const a = inv.transformPoint(new DOMPoint(0, 0)), c = inv.transformPoint(new DOMPoint(dx, dy));
      dx = c.x - a.x; dy = c.y - a.y;
    }
    if (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01) { setStatus('Already lined up'); return; }
    const k = instAt(layer.inst, f);
    setInstKey(layer, f, { x: Math.round((k.x + dx) * 100) / 100, y: Math.round((k.y + dy) * 100) / 100, s: k.s, rot: k.rot, alpha: k.alpha, rx: k.rx || 0, ry: k.ry || 0 }, 'Line up with the stage');
  }));
  // ---------- Lip sync ----------
  // How loud the sound is on each timeline frame (0..1 of its loudest part).
  function loudness(snd, f0, f1) {
    const b = snd.buffer, sr = b.sampleRate, fps = state.fps, out = [];
    const chans = []; for (let i = 0; i < Math.min(2, b.numberOfChannels); i++) chans.push(b.getChannelData(i));
    const endT = (snd.trimIn || 0) + soundLen(snd);
    for (let f = f0; f <= f1; f++) {
      const t = (f - snd.start) / fps + (snd.trimIn || 0);
      if (t < (snd.trimIn || 0) || t >= endT) { out.push(0); continue; }
      const a = Math.floor(t * sr), z = Math.min(chans[0].length, Math.floor((t + 1 / fps) * sr));
      let sum = 0, n = 0;
      for (const d of chans) for (let i = a; i < z; i += 2) { sum += d[i] * d[i]; n++; }
      out.push(n ? Math.sqrt(sum / n) : 0);
    }
    const sorted = out.filter(v => v > 0).sort((p, q) => p - q), top = sorted.length ? sorted[Math.floor(sorted.length * 0.95)] || sorted[sorted.length - 1] : 0;
    return top > 0 ? out.map(v => Math.min(1, v / top)) : out.map(() => 0);
  }
  // Which of six mouth shapes each frame sounds like: 0 rest (M B P), 1 A/I, 2 E, 3 O, 4 U/W, 5 F/V (S, SH, T…).
  // Hiss (much of the sound above 3.5 kHz) means F/V; for a vowel, its first two resonances (F1: how open
  // the mouth is, F2: how far forward the tongue is and how spread the lips) tell the shape.
  function fft(re, im) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
    for (let len = 2; len <= n; len <<= 1) {
      const a = -2 * Math.PI / len, wr = Math.cos(a), wi = Math.sin(a);
      for (let i = 0; i < n; i += len) {
        let cr = 1, ci = 0;
        for (let k = 0; k < len / 2; k++) {
          const p = i + k, q = p + len / 2, tr = re[q] * cr - im[q] * ci, ti = re[q] * ci + im[q] * cr;
          re[q] = re[p] - tr; im[q] = im[p] - ti; re[p] += tr; im[p] += ti;
          const nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr;
        }
      }
    }
  }
  function speechShapes(snd, f0, f1) {
    const b = snd.buffer, sr = b.sampleRate, fps = state.fps, N = 2048, hz = sr / N;
    const d0 = b.getChannelData(0), d1 = b.numberOfChannels > 1 ? b.getChannelData(1) : null;
    const levels = loudness(snd, f0, f1), out = [];
    const endT = (snd.trimIn || 0) + soundLen(snd);
    const re = new Float64Array(N), im = new Float64Array(N), mag = new Float64Array(N / 2);
    for (let f = f0; f <= f1; f++) {
      const lv = levels[f - f0];
      const t = (f - snd.start + 0.5) / fps + (snd.trimIn || 0);
      if (lv < 0.06 || t < (snd.trimIn || 0) || t >= endT) { out.push(0); continue; }
      const c = Math.floor(t * sr) - N / 2;
      for (let i = 0; i < N; i++) { const j = c + i, v = j >= 0 && j < d0.length ? (d1 ? (d0[j] + d1[j]) / 2 : d0[j]) : 0; re[i] = v * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / (N - 1))); im[i] = 0; }
      fft(re, im);
      let all = 0, hi = 0;
      for (let k = 1; k < N / 2; k++) { mag[k] = re[k] * re[k] + im[k] * im[k]; const fr = k * hz; if (fr > 80) all += mag[k]; if (fr > 3500) hi += mag[k]; }
      if (all > 0 && hi / all > 0.45) { out.push(5); continue; }
      if (lv < 0.15) { out.push(0); continue; }
      // the vowel's resonances by linear prediction (LPC) on the sound slowed to ~11 kHz: the first two
      // peaks of the predicted spectrum's outline
      const step = Math.max(1, Math.round(sr / 11025)), sr2 = sr / step, M = 512, x = new Float64Array(M);
      const c2 = Math.floor(t * sr) - (M * step) / 2;
      let prev = 0;
      for (let i = 0; i < M; i++) {
        let v = 0; for (let q = 0; q < step; q++) { const j = c2 + i * step + q; v += j >= 0 && j < d0.length ? (d1 ? (d0[j] + d1[j]) / 2 : d0[j]) : 0; }
        v /= step; x[i] = (v - 0.97 * prev) * (0.54 - 0.46 * Math.cos(2 * Math.PI * i / (M - 1))); prev = v;
      }
      const ORD = 10, R = new Float64Array(ORD + 1);
      for (let k = 0; k <= ORD; k++) { let s2 = 0; for (let i = k; i < M; i++) s2 += x[i] * x[i - k]; R[k] = s2; }
      R[0] *= 1.0001;
      let A = new Float64Array(ORD + 1), E = R[0]; A[0] = 1;
      for (let i = 1; i <= ORD && E > 0; i++) {
        let acc = R[i]; for (let j = 1; j < i; j++) acc += A[j] * R[i - j];
        const kk = -acc / E, B = A.slice();
        for (let j = 1; j < i; j++) B[j] = A[j] + kk * A[i - j];
        B[i] = kk; A = B; E *= 1 - kk * kk;
      }
      const envAt = fr => { const w = 2 * Math.PI * fr / sr2; let re2 = 0, im2 = 0; for (let j = 0; j <= ORD; j++) { re2 += A[j] * Math.cos(w * j); im2 -= A[j] * Math.sin(w * j); } return 1 / (re2 * re2 + im2 * im2); };
      const peaks = []; let e0 = envAt(190), e1 = envAt(200);
      for (let fr = 210; fr <= 3400; fr += 10) { const e2 = envAt(fr); if (e1 > e0 && e1 >= e2) peaks.push(fr - 10); e0 = e1; e1 = e2; }
      const F1 = peaks.find(p => p >= 220 && p <= 1100) || 500, F2 = peaks.find(p => p > F1 + 150 && p <= 3200) || 1500;
      out.push(F1 >= 680 ? 1 : F2 < 1300 ? (F1 > 450 ? 3 : 4) : F2 > 1600 ? 2 : F1 > 560 ? 1 : 2);
    }
    return out;
  }
  function lipShapes(levels, hold, given) {
    const pick = given || levels.map(v => (v < 0.15 ? 0 : v < 0.5 ? 1 : 2));
    for (let i = 0; i < pick.length;) { // runs shorter than `hold` take the shape before them
      let j = i; while (j < pick.length && pick[j] === pick[i]) j++;
      if (i > 0 && j - i < hold && j < pick.length) for (let k = i; k < j; k++) pick[k] = pick[i - 1];
      i = j;
    }
    return pick;
  }
  function applyLipSync(layer, snd, frames, hold, speech) {
    const inst = layer.inst;
    const f0 = Math.max(inst.start, snd.start), f1 = Math.min(inst.end, snd.start + soundFrames(snd));
    if (f1 < f0) { setStatus('The sound and the symbol copy are not on the same frames'); return false; }
    const pick = speech ? lipShapes(null, hold, speechShapes(snd, f0, f1)) : lipShapes(loudness(snd, f0, f1), hold);
    const before = { keys: inst.keys, mode: inst.mode };
    let keys = inst.keys.map(k => { if (k.sf == null) return k; const c = { ...k }; delete c.sf; return c; });
    let last = -1, changes = 0;
    pick.forEach((p, i) => {
      if (p === last) return;
      last = p;
      const f = f0 + i, sf = frames[p], old = keys.find(k => k.f === f);
      if (old) keys = keys.map(k => (k === old ? { ...k, sf } : k));
      else {
        const k = keyedAt({ ...inst, keys }, f);
        keys = keys.concat({ f, x: k.x, y: k.y, s: k.s, rot: k.rot, alpha: k.alpha, ease: 'linear', ...(k.rx ? { rx: k.rx } : {}), ...(k.ry ? { ry: k.ry } : {}), sf });
      }
      changes++;
    });
    keys.sort((a, b) => a.f - b.f);
    commit({ label: 'Lip sync', do() { inst.keys = keys; inst.mode = 'single'; }, undo() { inst.keys = before.keys; inst.mode = before.mode; } });
    setStatus(`Lip sync: ${changes} mouth changes on frames ${f0 + 1}–${f1 + 1}`);
    return true;
  }
  function clearLipSync(layer) {
    const inst = layer.inst, before = inst.keys;
    if (!before.some(k => k.sf != null)) { setStatus('This copy has no lip sync'); return; }
    const after = before.map(k => { if (k.sf == null) return k; const c = { ...k }; delete c.sf; return c; });
    commit({ label: 'Remove lip sync', do() { inst.keys = after; }, undo() { inst.keys = before; } });
  }
  const LIP_IDS = ['lipClosed', 'lipSmall', 'lipOpen', 'lipO', 'lipU', 'lipF'], lipFramesOf = new WeakMap();
  function lipModeUI() {
    const six = $('lipMode').value === 'speech';
    document.querySelectorAll('#lipDialog .lip6').forEach(el => { el.hidden = !six; });
    $('lipClosedName').textContent = six ? 'Closed (M, B, P, rest)' : 'Closed mouth';
    $('lipSmallName').textContent = six ? 'E (and EE, I as in "it")' : 'A little open';
    $('lipOpenName').textContent = six ? 'Wide open (A, I)' : 'Wide open';
  }
  $('lipMode').addEventListener('change', () => { lipModeUI(); try { localStorage.setItem('freeframe-lipmode', $('lipMode').value); } catch (e) {} });
  try { const m = localStorage.getItem('freeframe-lipmode'); if (m) $('lipMode').value = m; } catch (e) {}
  $('ipLip').onclick = () => {
    const l = curLayer();
    if (!l || !l.inst) return;
    if (!state.sounds.length) { setStatus('Add a sound first (the ♪ Sound button under the timeline), then lip sync to it'); return; }
    const n = symFrames(l.inst.sym);
    $('lipSound').innerHTML = '';
    state.sounds.forEach((snd, i) => { const o = document.createElement('option'); o.value = i; o.textContent = `${snd.name} (from frame ${snd.start + 1})`; $('lipSound').appendChild(o); });
    const remembered = lipFramesOf.get(l.inst.sym); // this symbol's mouth frames from last time, else 1–6
    LIP_IDS.forEach((id, i) => { $(id).max = n; $(id).value = Math.min(remembered ? remembered[i] : i + 1, n); });
    lipModeUI();
    $('lipInfo').textContent = `"${l.inst.sym.name}" has ${n} frame${n > 1 ? 's' : ''}.${n < 3 ? ' Lip sync works best with three or more mouth drawings.' : ''} Keys are added where the mouth changes.`;
    $('lipClear').disabled = !l.inst.keys.some(k => k.sf != null);
    $('lipDialog').showModal();
  };
  $('lipDialog').querySelector('form').addEventListener('submit', e => {
    e.preventDefault();
    const v = e.submitter && e.submitter.value;
    $('lipDialog').close();
    const l = curLayer();
    if (!l || !l.inst) return;
    if (v === 'clear') { clearLipSync(l); return; }
    if (v !== 'ok') return;
    const n = symFrames(l.inst.sym), fr = id => Math.max(0, Math.min(n - 1, (+$(id).value || 1) - 1));
    const snd = state.sounds[+$('lipSound').value];
    lipFramesOf.set(l.inst.sym, LIP_IDS.map(id => Math.max(1, +$(id).value || 1)));
    const hold = Math.max(1, Math.min(6, +$('lipHold').value || 2));
    if (!snd) return;
    if ($('lipMode').value === 'speech') applyLipSync(l, snd, [fr('lipClosed'), fr('lipOpen'), fr('lipSmall'), fr('lipO'), fr('lipU'), fr('lipF')], hold, true);
    else applyLipSync(l, snd, [fr('lipClosed'), fr('lipSmall'), fr('lipOpen')], hold);
  });
  $('ipPersp').addEventListener('change', () => { const l = curLayer(); if (l.inst) setInstProp(l, 'persp', +$('ipPersp').value === PERSP_DEFAULT ? undefined : +$('ipPersp').value, 'Change perspective'); });
  $('ipType').addEventListener('change', () => {
    const l = curLayer();
    if (!l.inst) return;
    const v = $('ipType').value, sym = l.inst.sym, before = sym.type, after = v === 'clip' || v === 'button' ? v : undefined;
    if (before === after) return;
    commit({ label: 'Symbol type', do() { sym.type = after; }, undo() { sym.type = before; } });
    if (after === 'clip') setStatus(`"${sym.name}" is a movie clip: it rests on its first frame while you work, and plays on its own when you play or export.`);
    if (after === 'button') setStatus(`"${sym.name}" is a button. Inside it, frames 1–4 are up, over, down and hit (the clickable area). Choose what a click does below; it works in an exported web page.`);
  });
  function setAction() {
    const l = curLayer();
    if (!l.inst) return;
    const d = $('ipAction').value, o = d ? { do: d } : undefined;
    if (o && ['goPlay', 'goStop'].includes(d) && $('ipActTo').value.trim()) o.to = $('ipActTo').value.trim().slice(0, 120);
    if (o && d === 'link') {
      let u = $('ipActUrl').value.trim();
      if (u && !/^(https?:\/\/|mailto:)/i.test(u)) u = 'https://' + u;
      if (u) o.url = u.slice(0, 500);
    }
    if (JSON.stringify(o) === JSON.stringify(l.inst.action)) { updateInstPanel(); return; }
    setInstProp(l, 'action', o, 'Button action');
  }
  ['ipAction', 'ipActTo', 'ipActUrl'].forEach(id => $(id).addEventListener('change', setAction));
  ['ipActTo', 'ipActUrl'].forEach(id => $(id).addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); setAction(); } }));
  $('ipType').addEventListener('change', () => {
  });
  ip.ease.addEventListener('change', () => {
    const layer = curLayer(), inst = layer.inst, key = inst && instKeyAt(inst, state.frame);
    if (!key) return;
    const before = inst.keys, after = before.map(k => (k === key ? { ...k, ease: ip.ease.value } : k));
    commit({ label: 'Change easing', do() { inst.keys = after; }, undo() { inst.keys = before; } });
  });
  // Effects
  const fxIds = { blur: 'fxBlur', bright: 'fxBright', contrast: 'fxContrast', sat: 'fxSat', hue: 'fxHue', shadow: 'fxShadow', shX: 'fxShX', shY: 'fxShY', shBlur: 'fxShBlur', shColor: 'fxShColor', shAlpha: 'fxShAlpha', glow: 'fxGlow', glBlur: 'fxGlBlur', glColor: 'fxGlColor', glAlpha: 'fxGlAlpha', bevel: 'fxBevel', bvDist: 'fxBvDist', bvBlur: 'fxBvBlur', bvAngle: 'fxBvAngle', bvHi: 'fxBvHi', bvSh: 'fxBvSh', bvAlpha: 'fxBvAlpha' };
  const fxPct = new Set(['shAlpha', 'glAlpha', 'bvAlpha']);
  function showFx(inst) {
    const F = { ...FX_DEFAULT, ...(fxAt(inst, state.frame) || {}) };
    Object.entries(fxIds).forEach(([k, id]) => {
      const el = $(id);
      if (document.activeElement === el) return;
      if (el.type === 'checkbox') el.checked = !!F[k];
      else if (el.type === 'color') el.value = F[k];
      else el.value = fxPct.has(k) ? Math.round(F[k] * 100) : Math.round(F[k] * 10) / 10;
    });
    $('fxShadowBox').hidden = !F.shadow;
    $('fxGlowBox').hidden = !F.glow;
    $('fxBevelBox').hidden = !F.bevel;
    $('fxKeyed').checked = !!inst.fxKeys;
    const kf = instKeyAt(inst, state.frame);
    $('fxNote').textContent = inst.fxKeys
      ? (kf ? `Effects on the key at frame ${state.frame + 1}. Between keys they change smoothly.` : 'Between keys: a change here adds a key with these effects.')
      : 'Effects apply to the whole copy on every frame it is shown, and are exported.';
    if (document.activeElement !== $('ipBlend')) $('ipBlend').value = BLENDS.includes(inst.blend) ? inst.blend : 'normal';
    const on = fxFilter(fxAt(inst, state.frame)) !== 'none' || F.bevel || inst.fxKeys || (inst.blend && inst.blend !== 'normal');
    $('fxReset').disabled = !on;
    $('fxTitle').textContent = on ? 'Effects ●' : 'Effects';
  }
  Object.entries(fxIds).forEach(([k, id]) => {
    $(id).addEventListener('change', () => {
      const l = curLayer();
      if (!l.inst) return;
      const el = $(id), F = { ...FX_DEFAULT, ...(fxAt(l.inst, state.frame) || {}) };
      if (el.type === 'checkbox') F[k] = el.checked;
      else if (el.type === 'color') F[k] = el.value;
      else {
        const v = +el.value;
        if (!Number.isFinite(v)) { showFx(l.inst); return; }
        const lim = { blur: [0, 100], bright: [0, 400], contrast: [0, 400], sat: [0, 400], hue: [-360, 360], shX: [-500, 500], shY: [-500, 500], shBlur: [0, 100], shAlpha: [0, 100], glBlur: [0, 100], glAlpha: [0, 100], bvDist: [0, 50], bvBlur: [0, 50], bvAngle: [-360, 360], bvAlpha: [0, 100] }[k];
        const c = Math.max(lim[0], Math.min(lim[1], v));
        F[k] = fxPct.has(k) ? c / 100 : c;
      }
      // keep only what differs from the defaults
      const fx = {};
      Object.keys(FX_DEFAULT).forEach(key => { if (F[key] !== FX_DEFAULT[key]) fx[key] = F[key]; });
      if (l.inst.fxKeys) { setFxKey(l, state.frame, fx); return; }
      setInstProp(l, 'fx', Object.keys(fx).length ? fx : undefined, 'Change effects');
    });
  });
  // keep effects on the key at frame f (adding a key there if there isn't one)
  function setFxKey(layer, f, fx) {
    const inst = layer.inst;
    if (f < inst.start || f > inst.end) { setStatus('The symbol copy is not on this frame'); showFx(inst); return; }
    const before = inst.keys, old = instKeyAt(inst, f), k = keyedAt(inst, f);
    const key = old ? { ...old, fx } : { f, x: k.x, y: k.y, s: k.s, rot: k.rot, alpha: k.alpha, ease: 'inout', ...(k.rx ? { rx: k.rx } : {}), ...(k.ry ? { ry: k.ry } : {}), fx };
    const after = before.filter(q => q.f !== f).concat(key).sort((a, b) => a.f - b.f);
    commit({ label: 'Effects on a key', do() { inst.keys = after; }, undo() { inst.keys = before; } });
  }
  $('fxKeyed').addEventListener('change', () => {
    const l = curLayer();
    if (!l.inst) return;
    const inst = l.inst, on = $('fxKeyed').checked;
    setInstProp(l, 'fxKeys', on || undefined, on ? 'Animate effects' : 'Same effects on every frame');
    if (on) setStatus('Now each key keeps its own effects. Go to a key (or any frame, to add one) and change them; they blend between keys.');
  });
  $('ipBlend').addEventListener('change', () => {
    const l = curLayer();
    if (l.inst) setInstProp(l, 'blend', $('ipBlend').value === 'normal' ? undefined : $('ipBlend').value, 'Change blend mode');
  });
  $('fxReset').onclick = () => {
    const l = curLayer();
    if (!l.inst) return;
    const inst = l.inst, before = [inst.fx, inst.blend, inst.fxKeys, inst.keys];
    const keys = inst.keys.map(k => { if (!k.fx) return k; const c = { ...k }; delete c.fx; return c; });
    commit({ label: 'Remove effects', do() { inst.fx = undefined; inst.blend = undefined; inst.fxKeys = undefined; inst.keys = keys; }, undo() { [inst.fx, inst.blend, inst.fxKeys, inst.keys] = before; } });
  };

  ip.tint.addEventListener('change', () => {
    const l = curLayer();
    if (!l.inst) return;
    setInstProp(l, 'tint', ip.tint.value, 'Change tint');
    if (!l.inst.tintAmt) setInstProp(l, 'tintAmt', 0.5, 'Change tint');
  });
  ip.tintAmt.addEventListener('change', () => {
    const l = curLayer();
    if (l.inst) setInstProp(l, 'tintAmt', Math.max(0, Math.min(100, +ip.tintAmt.value || 0)) / 100, 'Change tint');
  });
  ip.mode.addEventListener('change', () => { const l = curLayer(); if (l.inst) setInstProp(l, 'mode', ip.mode.value, 'Change symbol playback'); });
  ip.first.addEventListener('change', () => {
    const l = curLayer();
    if (!l.inst) return;
    const v = Math.max(1, Math.min(symFrames(l.inst.sym), Math.round(+ip.first.value) || 1));
    setInstProp(l, 'first', v - 1, 'Change first frame');
  });
  // ---------- Graph editor: each property of a symbol copy as a curve over time ----------
  const GE_PROPS = {
    x: ['X', v => v, v => v], y: ['Y', v => v, v => v],
    s: ['Scale %', v => v * 100, v => Math.max(0.01, v / 100)],
    rot: ['Rotation °', v => v, v => v],
    alpha: ['Opacity %', v => v * 100, v => Math.max(0, Math.min(1, v / 100))],
    rx: ['Tilt X °', v => v || 0, v => v], ry: ['Tilt Y °', v => v || 0, v => v],
  };
  const GE = { W: 720, H: 300, L: 52, R: 16, T: 14, B: 26 };
  let ge = null; // { layer, prop, sel (key index), seg (key index the stretch starts at), drag, range }
  function openGraph() {
    const l = curLayer();
    if (!l || !l.inst) return;
    ge = { layer: l, prop: ge ? ge.prop : 'x', sel: -1, seg: -1, drag: null, range: null };
    $('geEase').innerHTML = '<option value="">Same as the key (all properties)</option>' + EASE_OPTIONS + '<option value="custom">Custom curve (drag the handles)</option>';
    $('graphDialog').showModal();
    drawGraph();
  }
  function geSpan(inst) {
    const f0 = Math.min(inst.start, inst.keys[0] ? inst.keys[0].f : inst.start);
    const f1 = Math.max(inst.end, inst.keys.length ? inst.keys[inst.keys.length - 1].f : inst.end, f0 + 1);
    return [f0, f1];
  }
  function geRange(inst) {
    const [f0, f1] = geSpan(inst), show = GE_PROPS[ge.prop][1];
    let lo = Infinity, hi = -Infinity;
    for (let f = f0; f <= f1; f += 0.5) { const v = show(keyedAt(inst, f)[ge.prop]); lo = Math.min(lo, v); hi = Math.max(hi, v); }
    if (hi - lo < 1e-6) { lo -= 10; hi += 10; }
    const pad = (hi - lo) * 0.12;
    return [lo - pad, hi + pad];
  }
  function geMap(inst) {
    const [f0, f1] = geSpan(inst), [lo, hi] = ge.range || geRange(inst);
    const X = f => GE.L + (f - f0) / (f1 - f0) * (GE.W - GE.L - GE.R);
    const Y = v => GE.T + (1 - (v - lo) / (hi - lo)) * (GE.H - GE.T - GE.B);
    const F = x => f0 + (x - GE.L) / (GE.W - GE.L - GE.R) * (f1 - f0);
    const V = y => lo + (1 - (y - GE.T) / (GE.H - GE.T - GE.B)) * (hi - lo);
    return { X, Y, F, V, f0, f1, lo, hi };
  }
  function geHandles(inst, M, i) {
    const a = inst.keys[i], b = inst.keys[i + 1], e = b && a.pe && a.pe[ge.prop];
    if (!Array.isArray(e)) return null;
    const show = GE_PROPS[ge.prop][1], ax = M.X(a.f), ay = M.Y(show(a[ge.prop])), bx = M.X(b.f), by = M.Y(show(b[ge.prop]));
    return { a: [ax, ay], b: [bx, by], h1: [ax + e[0] * (bx - ax), ay + e[1] * (by - ay)], h2: [ax + e[2] * (bx - ax), ay + e[3] * (by - ay)] };
  }
  function drawGraph() {
    if (!ge || !$('graphDialog').open) return;
    const l = ge.layer, inst = l.inst;
    if (!inst || !state.layers.includes(l)) { $('graphDialog').close(); return; }
    const c = $('geCanvas'), g = c.getContext('2d'), M = geMap(inst), show = GE_PROPS[ge.prop][1];
    $('geName').textContent = `— ${l.name}`;
    document.querySelectorAll('#geTabs [data-prop]').forEach(b => b.classList.toggle('on', b.dataset.prop === ge.prop));
    g.clearRect(0, 0, GE.W, GE.H);
    g.fillStyle = '#16181d'; g.fillRect(0, 0, GE.W, GE.H);
    g.font = '10px sans-serif'; g.lineWidth = 1;
    for (let i = 0; i <= 4; i++) { // value lines
      const v = M.lo + (M.hi - M.lo) * i / 4, y = Math.round(M.Y(v)) + 0.5;
      g.strokeStyle = '#2a2d35'; g.beginPath(); g.moveTo(GE.L, y); g.lineTo(GE.W - GE.R, y); g.stroke();
      g.fillStyle = '#8b919c'; g.fillText(String(Math.round(v * 10) / 10), 4, y + 3);
    }
    const step = Math.max(1, Math.ceil((M.f1 - M.f0) / 12));
    for (let f = M.f0; f <= M.f1; f += step) { // frame numbers
      const x = Math.round(M.X(f)) + 0.5;
      g.strokeStyle = '#2a2d35'; g.beginPath(); g.moveTo(x, GE.T); g.lineTo(x, GE.H - GE.B); g.stroke();
      g.fillStyle = '#8b919c'; g.fillText(String(f + 1), x - 3, GE.H - 9);
    }
    const cx = Math.round(M.X(state.frame)) + 0.5; // playhead
    g.strokeStyle = '#ef4444'; g.beginPath(); g.moveTo(cx, GE.T); g.lineTo(cx, GE.H - GE.B); g.stroke();
    if (ge.seg >= 0 && inst.keys[ge.seg + 1]) {
      g.fillStyle = 'rgba(79,140,255,.10)';
      g.fillRect(M.X(inst.keys[ge.seg].f), GE.T, M.X(inst.keys[ge.seg + 1].f) - M.X(inst.keys[ge.seg].f), GE.H - GE.T - GE.B);
    }
    g.strokeStyle = '#4f8cff'; g.lineWidth = 2; g.beginPath(); // the curve
    for (let x = GE.L; x <= GE.W - GE.R; x += 2) { const y = M.Y(show(keyedAt(inst, M.F(x))[ge.prop])); if (x === GE.L) g.moveTo(x, y); else g.lineTo(x, y); }
    g.stroke();
    const H = ge.seg >= 0 ? geHandles(inst, M, ge.seg) : null;
    if (H) {
      g.strokeStyle = '#f59e0b'; g.lineWidth = 1;
      g.beginPath(); g.moveTo(...H.a); g.lineTo(...H.h1); g.moveTo(...H.b); g.lineTo(...H.h2); g.stroke();
      g.fillStyle = '#f59e0b';
      [H.h1, H.h2].forEach(h => { g.beginPath(); g.arc(h[0], h[1], 4, 0, Math.PI * 2); g.fill(); });
    }
    inst.keys.forEach((k, i) => {
      const x = M.X(k.f), y = M.Y(show(k[ge.prop]));
      g.fillStyle = i === ge.sel ? '#fbbf24' : '#e5e7eb';
      g.beginPath(); g.moveTo(x, y - 6); g.lineTo(x + 6, y); g.lineTo(x, y + 6); g.lineTo(x - 6, y); g.closePath(); g.fill();
    });
    // the controls under the graph
    const k = inst.keys[ge.sel], a = inst.keys[ge.seg], b = inst.keys[ge.seg + 1];
    $('geInfo').textContent = k ? `Key on frame ${k.f + 1}: ${GE_PROPS[ge.prop][0]} ${Math.round(show(k[ge.prop]) * 10) / 10}`
      : a && b ? `Frames ${a.f + 1}–${b.f + 1}: ${GE_PROPS[ge.prop][0]}` : 'Click a key or the stretch between two keys.';
    $('geEase').disabled = !(a && b);
    if (a && b) { const e = a.pe && a.pe[ge.prop]; $('geEase').value = Array.isArray(e) ? 'custom' : e || ''; }
    $('geDelKey').disabled = !k || inst.keys.length < 2;
  }
  function setKeys(inst, before, after, label) {
    if (JSON.stringify(before) === JSON.stringify(after)) { inst.keys = before; refresh(); return; }
    commit({ label, do() { inst.keys = after; }, undo() { inst.keys = before; } });
  }
  const gePos = e => { const r = $('geCanvas').getBoundingClientRect(); return [(e.clientX - r.left) * GE.W / r.width, (e.clientY - r.top) * GE.H / r.height]; };
  $('geCanvas').addEventListener('pointerdown', e => {
    if (!ge) return;
    const inst = ge.layer.inst, M = geMap(inst), [x, y] = gePos(e), show = GE_PROPS[ge.prop][1];
    const H = ge.seg >= 0 ? geHandles(inst, M, ge.seg) : null;
    let hit = null;
    if (H) ['h1', 'h2'].forEach(h => { if (Math.hypot(H[h][0] - x, H[h][1] - y) < 8) hit = { kind: h }; });
    if (!hit) inst.keys.forEach((k, i) => { if (!hit && Math.hypot(M.X(k.f) - x, M.Y(show(k[ge.prop])) - y) < 8) hit = { kind: 'key', i }; });
    if (!hit) {
      const f = M.F(x), i = inst.keys.findIndex((k, j) => inst.keys[j + 1] && k.f <= f && inst.keys[j + 1].f >= f);
      ge.sel = -1; ge.seg = i;
      drawGraph();
      return;
    }
    if (hit.kind === 'key') { ge.sel = hit.i; if (!inst.keys[hit.i + 1] || ge.seg !== hit.i) ge.seg = inst.keys[hit.i + 1] ? hit.i : hit.i - 1; }
    ge.range = [M.lo, M.hi];
    ge.drag = { ...hit, before: inst.keys, x0: x, y0: y };
    try { $('geCanvas').setPointerCapture(e.pointerId); } catch (err) { /* not a live pointer */ }
    drawGraph();
  });
  $('geCanvas').addEventListener('pointermove', e => {
    if (!ge || !ge.drag) return;
    const inst = ge.layer.inst, M = geMap(inst), [x, y] = gePos(e), d = ge.drag, P = GE_PROPS[ge.prop];
    const keys = d.before.map(k => ({ ...k }));
    if (d.kind === 'key') {
      const k = keys[d.i], prev = keys[d.i - 1], next = keys[d.i + 1];
      if (Math.abs(x - d.x0) > 3 || d.movedF) { // sideways: move it in time
        d.movedF = true;
        k.f = Math.round(Math.max(prev ? prev.f + 1 : inst.start, Math.min(next ? next.f - 1 : inst.end, M.F(x))));
      }
      if (Math.abs(y - d.y0) > 2 || d.movedV) { d.movedV = true; k[ge.prop] = P[2](M.V(y)); }
      if (ge.prop === 'rot' || ge.prop === 'x' || ge.prop === 'y') k[ge.prop] = Math.round(k[ge.prop] * 10) / 10;
    } else {
      const a = keys[ge.seg], H = geHandles({ keys: d.before }, M, ge.seg);
      const fx = (x - H.a[0]) / ((H.b[0] - H.a[0]) || 1), fy = (y - H.a[1]) / ((H.b[1] - H.a[1]) || 1e-9);
      const e2 = a.pe[ge.prop].slice(), j = d.kind === 'h1' ? 0 : 2;
      e2[j] = Math.round(Math.max(0, Math.min(1, fx)) * 100) / 100;
      e2[j + 1] = Math.abs(H.b[1] - H.a[1]) < 1 ? e2[j + 1] : Math.round(Math.max(-3, Math.min(4, fy)) * 100) / 100;
      a.pe = { ...a.pe, [ge.prop]: e2 };
    }
    inst.keys = keys;
    render();
    drawGraph();
  });
  const geUp = () => {
    if (!ge || !ge.drag) return;
    const inst = ge.layer.inst, d = ge.drag;
    ge.drag = null; ge.range = null;
    setKeys(inst, d.before, inst.keys, d.kind === 'key' ? 'Move key' : 'Shape curve');
    drawGraph();
  };
  $('geCanvas').addEventListener('pointerup', geUp);
  $('geCanvas').addEventListener('pointercancel', geUp);
  $('geCanvas').addEventListener('dblclick', e => { // add a key here
    if (!ge) return;
    const inst = ge.layer.inst, M = geMap(inst), f = Math.round(M.F(gePos(e)[0]));
    if (f < inst.start || f > inst.end || instKeyAt(inst, f)) return;
    const prev = inst.keys.filter(k => k.f < f).pop();
    const k = { ...keyedAt(inst, f), f, ease: prev ? prev.ease : 'inout' };
    delete k.pe;
    if (prev && prev.pe) k.pe = { ...prev.pe };
    const after = inst.keys.concat([k]).sort((p, q) => p.f - q.f);
    ge.sel = after.indexOf(k); ge.seg = after[ge.sel + 1] ? ge.sel : ge.sel - 1;
    setKeys(inst, inst.keys, after, 'Add key');
  });
  document.querySelectorAll('#geTabs [data-prop]').forEach(b => { b.onclick = () => { ge.prop = b.dataset.prop; drawGraph(); }; });
  $('geEase').addEventListener('change', () => {
    const inst = ge && ge.layer.inst;
    if (!inst || !inst.keys[ge.seg + 1]) return;
    const v = $('geEase').value, before = inst.keys, after = before.map(k => ({ ...k })), a = after[ge.seg];
    const pe = { ...(a.pe || {}) };
    if (!v) delete pe[ge.prop];
    else if (v === 'custom') { if (!Array.isArray(pe[ge.prop])) pe[ge.prop] = [0.42, 0, 0.58, 1]; }
    else pe[ge.prop] = v;
    if (Object.keys(pe).length) a.pe = pe; else delete a.pe;
    setKeys(inst, before, after, 'Change curve');
  });
  $('geDelKey').onclick = () => {
    const inst = ge && ge.layer.inst;
    if (!inst || inst.keys.length < 2 || !inst.keys[ge.sel]) return;
    const after = inst.keys.filter((k, i) => i !== ge.sel);
    ge.sel = -1; ge.seg = -1;
    setKeys(inst, inst.keys, after, 'Remove symbol key');
  };
  $('ipGraph').onclick = openGraph;

  // ---------- Motion presets: a set of keys you can put on any symbol copy ----------
  // Offsets from where the copy is now: df (frames), dx, dy, sm (scale ×), drot; alpha is as given.
  const BUILTIN_PRESETS = [
    { name: 'Fade in', keys: [{ df: 0, alpha: 0, ease: 'out' }, { df: 12, alpha: 1 }] },
    { name: 'Fade out', keys: [{ df: 0, alpha: 1, ease: 'in' }, { df: 12, alpha: 0 }] },
    { name: 'Zoom in', keys: [{ df: 0, sm: 0.1, alpha: 0, ease: 'back' }, { df: 12, alpha: 1 }] },
    { name: 'Zoom out', keys: [{ df: 0, ease: 'backin' }, { df: 12, sm: 0.1, alpha: 0 }] },
    { name: 'Slide in from left', keys: [{ df: 0, dx: -400, ease: 'out3' }, { df: 15 }] },
    { name: 'Slide in from right', keys: [{ df: 0, dx: 400, ease: 'out3' }, { df: 15 }] },
    { name: 'Slide out to right', keys: [{ df: 0, ease: 'in3' }, { df: 15, dx: 400 }] },
    { name: 'Drop and bounce', keys: [{ df: 0, dy: -300, ease: 'bounce' }, { df: 20 }] },
    { name: 'Pop', keys: [{ df: 0, sm: 0.3, ease: 'elastic' }, { df: 18 }] },
    { name: 'Flip over (3D)', keys: [{ df: 0, ease: 'inout' }, { df: 20, dry: 360 }] },
    { name: 'Swing in (3D)', keys: [{ df: 0, dry: -90, alpha: 0, ease: 'back' }, { df: 15, alpha: 1 }] },
    { name: 'Spin', keys: [{ df: 0, ease: 'linear' }, { df: 24, drot: 360 }] },
    { name: 'Pulse', keys: [{ df: 0, ease: 'sine' }, { df: 6, sm: 1.2, ease: 'sine' }, { df: 12 }] },
    { name: 'Shake', keys: [{ df: 0, ease: 'linear' }, { df: 2, dx: -12, ease: 'linear' }, { df: 4, dx: 12, ease: 'linear' }, { df: 6, dx: -8, ease: 'linear' }, { df: 8, dx: 6, ease: 'linear' }, { df: 10 }] },
  ];
  const userPresets = () => { try { const a = JSON.parse(localStorage.getItem('freeframe-presets')); return Array.isArray(a) ? a.filter(p => p && p.name && Array.isArray(p.keys) && p.keys.length > 1) : []; } catch (e) { return []; } };
  const presetList = () => BUILTIN_PRESETS.map((p, i) => ({ ...p, id: 'b' + i })).concat(userPresets().map((p, i) => ({ ...p, id: 'u' + i, mine: true })));
  function fillPresets() {
    const keep = $('ipPreset').value, esc = t => String(t).replace(/[<&]/g, ch => (ch === '<' ? '&lt;' : '&amp;'));
    const L = presetList();
    $('ipPreset').innerHTML = '<optgroup label="Built in">' + L.filter(p => !p.mine).map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join('') + '</optgroup>' +
      (L.some(p => p.mine) ? '<optgroup label="Yours">' + L.filter(p => p.mine).map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join('') + '</optgroup>' : '');
    if (L.some(p => p.id === keep)) $('ipPreset').value = keep;
    $('ipPresetDel').disabled = !($('ipPreset').value || '').startsWith('u');
  }
  $('ipPreset').addEventListener('change', fillPresets);
  function applyPreset(layer, preset, f) {
    const inst = layer.inst;
    if (f < inst.start) { setStatus(`"${layer.name}" starts on frame ${inst.start + 1}: go there or later to add a motion preset`); return; }
    const base = instAt(inst, f), len = Math.max(...preset.keys.map(p => p.df));
    const fresh = preset.keys.map(p => {
      const k = { f: f + p.df, x: base.x + (p.dx || 0), y: base.y + (p.dy || 0), s: Math.max(0.01, base.s * (p.sm == null ? 1 : p.sm)), rot: base.rot + (p.drot || 0), alpha: p.alpha == null ? base.alpha : p.alpha, ease: EASES[p.ease] ? p.ease : 'inout' };
      const rx = (base.rx || 0) + (p.drx || 0), ry = (base.ry || 0) + (p.dry || 0);
      if (rx) k.rx = rx;
      if (ry) k.ry = ry;
      if (p.pe) k.pe = JSON.parse(JSON.stringify(p.pe));
      return k;
    });
    frameEdit(`Motion preset: ${preset.name}`, () => {
      inst.keys = inst.keys.filter(k => k.f < f || k.f > f + len).concat(fresh).sort((a, b) => a.f - b.f);
      inst.end = Math.max(inst.end, f + len);
      return f + len + 1;
    });
    setStatus(`"${preset.name}" added on frames ${f + 1}–${f + len + 1}. Press Enter to play it.`);
  }
  $('ipPresetApply').onclick = () => {
    const l = curLayer(), p = presetList().find(x => x.id === $('ipPreset').value);
    if (l && l.inst && p) applyPreset(l, p, state.frame);
  };
  $('ipPresetSave').onclick = async () => {
    const l = curLayer(), inst = l && l.inst;
    if (!inst) return;
    if (inst.keys.length < 2) { setStatus('This copy needs two or more keys to save them as a preset'); return; }
    const name = await askText('Save motion preset', `${l.name} motion`, 'Saves this copy\'s keys. Put them on any copy with Apply: they start from where that copy is.');
    if (!name || !name.trim()) return;
    const k0 = inst.keys[0];
    const keys = inst.keys.map(k => {
      const p = { df: k.f - k0.f, ease: k.ease };
      if (k.x !== k0.x) p.dx = Math.round((k.x - k0.x) * 10) / 10;
      if (k.y !== k0.y) p.dy = Math.round((k.y - k0.y) * 10) / 10;
      if (k.s !== k0.s) p.sm = k.s / k0.s;
      if (k.rot !== k0.rot) p.drot = k.rot - k0.rot;
      if ((k.rx || 0) !== (k0.rx || 0)) p.drx = (k.rx || 0) - (k0.rx || 0);
      if ((k.ry || 0) !== (k0.ry || 0)) p.dry = (k.ry || 0) - (k0.ry || 0);
      p.alpha = k.alpha;
      if (k.pe) p.pe = JSON.parse(JSON.stringify(k.pe));
      return p;
    });
    const list = userPresets().filter(p => p.name !== name.trim()).concat([{ name: name.trim(), keys }]);
    try { localStorage.setItem('freeframe-presets', JSON.stringify(list)); } catch (e) { alert('Could not save the preset: ' + e.message); return; }
    fillPresets();
    $('ipPreset').value = 'u' + (list.length - 1);
    fillPresets();
    setStatus(`Saved the motion preset "${name.trim()}"`);
  };
  $('ipPresetDel').onclick = () => {
    const id = $('ipPreset').value;
    if (!id.startsWith('u')) return;
    const list = userPresets(), p = list[+id.slice(1)];
    if (!p || !confirm(`Delete your motion preset "${p.name}"?`)) return;
    list.splice(+id.slice(1), 1);
    localStorage.setItem('freeframe-presets', JSON.stringify(list));
    fillPresets();
  };
  fillPresets();

  $('ipRemoveKey').onclick = () => {
    const layer = curLayer(), inst = layer.inst, key = inst && instKeyAt(inst, state.frame);
    if (!key || inst.keys.length < 2) return;
    const before = inst.keys, after = before.filter(k => k !== key);
    commit({ label: 'Remove symbol key', do() { inst.keys = after; }, undo() { inst.keys = before; } });
  };
  $('ipLock').addEventListener('change', () => { const l = curLayer(); if (l.inst) setInstProp(l, 'lockRot', $('ipLock').checked, 'Lock joint'); });
  const setLimit = lim => { const l = curLayer(); if (l.inst) setInstProp(l, 'limit', lim, 'Joint limits'); };
  $('ipLimit').addEventListener('change', () => {
    const l = curLayer();
    if (!l.inst) return;
    const r = Math.round(instAt(l.inst, state.frame).rot);
    setLimit($('ipLimit').checked ? [r - 45, r + 45] : undefined);
  });
  [$('ipLimMin'), $('ipLimMax')].forEach(el => el.addEventListener('change', () => {
    const l = curLayer();
    if (!l.inst || !l.inst.limit) return;
    let a = +$('ipLimMin').value, b = +$('ipLimMax').value;
    if (!Number.isFinite(a)) a = l.inst.limit[0];
    if (!Number.isFinite(b)) b = l.inst.limit[1];
    setLimit([Math.min(a, b), Math.max(a, b)]);
  }));
  $('ipUnbone').onclick = () => { const l = curLayer(); if (l.inst && l.inst.bone) setParent(l, null); };
  $('ipEdit').onclick = () => { const l = curLayer(); if (l.inst) editSymbol(l.inst.sym); };
  $('btnToSymbol').onclick = convertToSymbol;
  $('symDone').onclick = exitSymbol;
  stage.addEventListener('dblclick', () => {
    const l = curLayer();
    if (l && l.inst && (state.tool === 'move' || state.tool === 'select')) editSymbol(l.inst.sym);
  });

  // ---------- Camera ----------
  // The camera frames what gets exported: it can pan (x, y in canvas pixels), zoom and rotate.
  // It is animated with camera keys { f, x, y, zoom, rot, ease }; between two keys it moves
  // with the first key's easing. No keys = the plain canvas.
  let camDrag = null; // live camera while dragging with the Camera tool: { cur, ... }
  const identCam = () => ({ x: 0, y: 0, zoom: 1, rot: 0 });
  function camAt(f, keys = state.camera) {
    if (camDrag && f === state.frame && keys === state.camera) return camDrag.cur;
    if (!keys.length) return null;
    let a = keys[0], b = null;
    for (const k of keys) { if (k.f <= f) a = k; else { b = k; break; } }
    if (f <= keys[0].f) return keys[0];
    if (!b) return a;
    const t = (EASES[a.ease] || EASES.inout)((f - a.f) / (b.f - a.f));
    const mix = n => a[n] + (b[n] - a[n]) * t;
    return { x: mix('x'), y: mix('y'), zoom: a.zoom * Math.pow(b.zoom / a.zoom, t), rot: mix('rot') };
  }
  const camKeyAt = f => state.camera.find(k => k.f === f) || null;
  const isIdentCam = c => !c || (!c.x && !c.y && c.zoom === 1 && !c.rot);
  function applyCamera(ctx, c) {
    ctx.translate(state.w / 2, state.h / 2);
    ctx.scale(c.zoom, c.zoom);
    ctx.rotate(-c.rot * Math.PI / 180);
    ctx.translate(-state.w / 2 - c.x, -state.h / 2 - c.y);
  }
  // The picture as the camera sees it (what is exported), without the background.
  // sd: another scene's timeline ({ layers, camera }); the one on screen when left out.
  function drawScene(ctx, f, opts = {}, sd = null) {
    const c = sd ? camAt(f, sd.camera) : camAt(f), layers = sd ? sd.layers : state.layers;
    if (isIdentCam(c)) { drawFrameLayers(ctx, f, opts, layers); return; }
    ctx.save();
    applyCamera(ctx, c);
    drawFrameLayers(ctx, f, opts, layers);
    ctx.restore();
  }
  const cameraView = () => state.playing || state.tool === 'camera';

  // Set (or replace) the camera key on frame f, as one undo step.
  function setCamKey(f, vals, label = 'Move camera') {
    const before = state.camera;
    const old = camKeyAt(f);
    const key = { f, x: vals.x, y: vals.y, zoom: Math.max(0.05, Math.min(20, vals.zoom)), rot: vals.rot, ease: (old && old.ease) || vals.ease || $('camEase').value || 'inout' };
    const after = before.filter(k => k.f !== f).concat(key).sort((a, b) => a.f - b.f);
    commit({
      label,
      do() { state.camera = after; state.frame = f; },
      undo() { state.camera = before; state.frame = f; },
    });
  }
  function removeCamKey(f) {
    if (!camKeyAt(f)) { setStatus('There is no camera key on this frame'); return; }
    const before = state.camera, after = before.filter(k => k.f !== f);
    commit({ label: 'Remove camera key', do() { state.camera = after; }, undo() { state.camera = before; } });
  }
  function resetCamera() {
    if (!state.camera.length) return;
    const before = state.camera;
    commit({ label: 'Reset camera', do() { state.camera = []; }, undo() { state.camera = before; } });
    setStatus('Camera reset: the whole canvas is shown again');
  }
  // Frames added or removed at `at` move the camera keys after it.
  function shiftCamKeys(at, by) {
    state.camera = state.camera
      .filter(k => !(by < 0 && k.f === at))
      .map(k => (k.f >= at && !(by < 0 && k.f === at) ? { ...k, f: k.f + by } : k));
  }

  // Camera tool: drag to pan, Shift+drag up/down to zoom, Alt+drag to rotate, wheel to zoom.
  function startCamDrag(e, p) {
    const c0 = { ...identCam(), ...(camAt(state.frame) || {}) };
    camDrag = { c0, cur: { ...c0 }, sx: e.clientX, sy: e.clientY, p0: p, shift: e.shiftKey, alt: e.altKey };
    try { stage.setPointerCapture(e.pointerId); } catch (err) { /* keep dragging without capture */ }
  }
  function dragCam(e) {
    const d = camDrag, a = toCanvas(e), b0 = toCanvas({ clientX: d.sx, clientY: d.sy });
    const dx = a.x - b0.x, dy = a.y - b0.y;
    const c = { ...d.c0 };
    if (d.shift) c.zoom = Math.max(0.05, Math.min(20, d.c0.zoom * Math.exp(-dy / 200)));
    else if (d.alt) c.rot = Math.round(d.c0.rot + dx / 4);
    else {
      // the picture follows the pointer, so the camera moves the other way
      const a = d.c0.rot * Math.PI / 180, cos = Math.cos(a), sin = Math.sin(a);
      c.x = d.c0.x - (dx * cos - dy * sin) / d.c0.zoom;
      c.y = d.c0.y - (dx * sin + dy * cos) / d.c0.zoom;
    }
    d.cur = c;
    scheduleRender();
    updateCamPanel();
  }
  function endCamDrag() {
    const d = camDrag;
    camDrag = null;
    const c = d.cur, c0 = d.c0;
    if (c.x === c0.x && c.y === c0.y && c.zoom === c0.zoom && c.rot === c0.rot) { refresh(); return; }
    setCamKey(state.frame, { x: Math.round(c.x * 10) / 10, y: Math.round(c.y * 10) / 10, zoom: Math.round(c.zoom * 1000) / 1000, rot: c.rot });
  }

  const cp = { panel: $('camPanel'), info: $('camInfo'), x: $('camX'), y: $('camY'), zoom: $('camZoom'), rot: $('camRot'), ease: $('camEase') };
  function updateCamPanel() {
    cp.panel.hidden = state.tool !== 'camera';
    if (cp.panel.hidden) return;
    const c = { ...identCam(), ...(camAt(state.frame) || {}) };
    const key = camKeyAt(state.frame);
    cp.info.textContent = !state.camera.length
      ? 'No camera moves yet. Drag the canvas to pan, Shift+drag to zoom, Alt+drag to rotate. Each change makes a camera key on this frame.'
      : key ? `Camera key on frame ${state.frame + 1}.` : `Frame ${state.frame + 1} is between camera keys. A change here adds a key.`;
    const set = (el, v) => { if (document.activeElement !== el) el.value = v; };
    set(cp.x, Math.round(c.x)); set(cp.y, Math.round(c.y));
    set(cp.zoom, Math.round(c.zoom * 100)); set(cp.rot, Math.round(c.rot));
    cp.ease.value = (key && key.ease) || 'inout';
    $('camRemove').disabled = !key;
    $('camReset').disabled = !state.camera.length;
  }
  [cp.x, cp.y, cp.zoom, cp.rot].forEach(el => el.addEventListener('change', () => {
    const num = (v, d) => (Number.isFinite(+v) && v !== '' ? +v : d);
    const c = { ...identCam(), ...(camAt(state.frame) || {}) };
    setCamKey(state.frame, {
      x: num(cp.x.value, c.x), y: num(cp.y.value, c.y),
      zoom: num(cp.zoom.value, c.zoom * 100) / 100, rot: num(cp.rot.value, c.rot),
    });
  }));
  cp.ease.addEventListener('change', () => {
    const key = camKeyAt(state.frame);
    if (!key) return;
    const before = state.camera, after = before.map(k => (k === key ? { ...k, ease: cp.ease.value } : k));
    commit({ label: 'Change camera easing', do() { state.camera = after; }, undo() { state.camera = before; } });
  });
  $('camRemove').onclick = () => removeCamKey(state.frame);
  $('camReset').onclick = resetCamera;

  function composite(ctx, f) {
    ctx.fillStyle = state.bg;
    ctx.fillRect(0, 0, state.w, state.h);
    drawScene(ctx, f);
  }

  let renderQueued = false;
  function scheduleRender() {
    if (renderQueued) return;
    renderQueued = true;
    requestAnimationFrame(() => { renderQueued = false; render(); });
  }

  function render() {
    sctx.fillStyle = state.bg;
    sctx.fillRect(0, 0, state.w, state.h);
    if (cameraView()) {
      // see through the camera (while playing and with the Camera tool)
      drawScene(sctx, state.frame, { live: !state.playing });
      drawOverlay();
      return;
    }
    if (state.editMulti && !state.playing) { // every frame in the band, shown fully
      for (let f = Math.max(0, state.frame - onionSet.before); f <= Math.min(state.frameCount - 1, state.frame + onionSet.after); f++) if (f !== state.frame) drawFrameLayers(sctx, f, { live: true });
    } else if (state.onion && !state.playing) {
      const O = onionSet;
      const fade = (k, n) => O.alpha * (O.fade ? 1 - 0.75 * (k - 1) / Math.max(1, n) : 1);
      for (let k = O.before; k >= 1; k--) drawOnion(sctx, onionFrame(state.frame - k), O.colBefore, fade(k, O.before));
      for (let k = O.after; k >= 1; k--) drawOnion(sctx, onionFrame(state.frame + k), O.colAfter, fade(k, O.after) * 0.8);
    }
    drawFrameLayers(sctx, state.frame, { live: true });
    drawOverlay();
  }

  // ---------- Rulers, guides, grid and snapping ----------
  // View settings are kept in this browser; guides belong to the project (state.guides).
  const VIEW_DEFAULT = { rulers: false, grid: false, guides: true, lockGuides: false, gridSize: 20, snapGrid: true, snapGuides: true, snapPoints: false, snapLines: false, snapSymbols: false };
  const viewSet = (() => { try { return { ...VIEW_DEFAULT, ...(JSON.parse(localStorage.getItem('freeframe-view')) || {}) }; } catch (e) { return { ...VIEW_DEFAULT }; } })();
  const saveView = () => { try { localStorage.setItem('freeframe-view', JSON.stringify(viewSet)); } catch (e) { /* private mode */ } };
  const guidesOf = () => state.guides || (state.guides = { x: [], y: [] });
  let snapMark = null; // where the last snap landed, shown as a small cross
  // Snap a point to the grid, the guides and (if on) the points of vector lines on this frame.
  // skip(layer, shapeIndex) leaves out lines that are being moved.
  // The boxes around the symbol copies shown on this frame (worked out once per change)
  let instBoxCache = null;
  function instBox(layer, f) {
    const c = makeCanvas();
    drawInstance(c.getContext('2d'), layer, f, { layers: state.layers, still: true });
    return contentBox(c);
  }
  function instBoxes() {
    const key = `${dataSeq}:${state.frame}:${sceneIdx}:${editing ? editing.sym.name : ''}:${state.w}x${state.h}`;
    if (instBoxCache && instBoxCache.key === key) return instBoxCache.list;
    const list = [];
    state.layers.forEach(l => { if (l.inst && shown(l)) { const B = instBox(l, state.frame); if (B) list.push([l, B]); } });
    instBoxCache = { key, list };
    return list;
  }
  function snapPoint(p, skip, skipLayer) {
    const tol = 8 / state.zoom, V = viewSet;
    let x = p.x, y = p.y, dx = tol, dy = tol, hit = false;
    if (V.snapPoints) {
      let best = tol;
      state.layers.forEach(l => {
        if (!shown(l) || !isVector(l)) return;
        const v = vecOf(l.cels[state.frame]);
        if (!v) return;
        v.forEach((sh, i) => {
          if (skip && skip(l, i)) return;
          sh.pts.forEach(q => { const d = Math.hypot(q[0] - p.x, q[1] - p.y); if (d < best) { best = d; x = q[0]; y = q[1]; hit = true; } });
        });
      });
      if (hit) { snapMark = { x, y }; return { ...p, x, y }; }
    }
    if (V.snapLines) { // the nearest place on any line, not just its points
      let best = tol;
      state.layers.forEach(l => {
        if (!shown(l) || !isVector(l)) return;
        const v = vecOf(l.cels[state.frame]);
        if (!v) return;
        v.forEach((sh, i) => {
          if (skip && skip(l, i)) return;
          const P = flattenPts(sh), n = P.length;
          for (let j = 0; j < (sh.closed ? n : n - 1); j++) {
            const a = P[j], b = P[(j + 1) % n], ex = b[0] - a[0], ey = b[1] - a[1], L = ex * ex + ey * ey;
            const t = L ? Math.max(0, Math.min(1, ((p.x - a[0]) * ex + (p.y - a[1]) * ey) / L)) : 0;
            const qx = a[0] + t * ex, qy = a[1] + t * ey, d = Math.hypot(qx - p.x, qy - p.y);
            if (d < best) { best = d; x = qx; y = qy; hit = true; }
          }
        });
      });
      if (hit) { snapMark = { x, y }; return { ...p, x, y }; }
    }
    const tryX = v => { const d = Math.abs(v - p.x); if (d < dx) { dx = d; x = v; hit = true; } };
    const tryY = v => { const d = Math.abs(v - p.y); if (d < dy) { dy = d; y = v; hit = true; } };
    if (V.guides && V.snapGuides) { guidesOf().x.forEach(tryX); guidesOf().y.forEach(tryY); }
    if (V.grid && V.snapGrid) { const g = Math.max(2, V.gridSize); tryX(Math.round(p.x / g) * g); tryY(Math.round(p.y / g) * g); }
    if (V.snapSymbols) instBoxes().forEach(([l, B]) => { // edges and middles of symbol copies on this frame
      if (skipLayer === l) return;
      [B.x, B.x + B.w / 2, B.x + B.w].forEach(tryX);
      [B.y, B.y + B.h / 2, B.y + B.h].forEach(tryY);
    });
    snapMark = hit ? { x, y } : null;
    return hit ? { ...p, x, y } : p;
  }
  const snapping = () => (viewSet.grid && viewSet.snapGrid) || (viewSet.guides && viewSet.snapGuides && (guidesOf().x.length || guidesOf().y.length)) || viewSet.snapPoints || viewSet.snapLines || viewSet.snapSymbols;
  function drawGridGuides() {
    const z = state.zoom, V = viewSet;
    if (V.grid) {
      const g = Math.max(2, V.gridSize);
      if (g * z >= 4) {
        octx.lineWidth = 1 / z;
        octx.strokeStyle = 'rgba(79,140,255,.18)';
        octx.beginPath();
        for (let x = g; x < state.w; x += g) { octx.moveTo(x, 0); octx.lineTo(x, state.h); }
        for (let y = g; y < state.h; y += g) { octx.moveTo(0, y); octx.lineTo(state.w, y); }
        octx.stroke();
      }
    }
    if (V.guides) {
      const G = guidesOf();
      octx.lineWidth = 1 / z;
      octx.strokeStyle = '#22d3ee';
      octx.beginPath();
      G.x.forEach(x => { octx.moveTo(x, 0); octx.lineTo(x, state.h); });
      G.y.forEach(y => { octx.moveTo(0, y); octx.lineTo(state.w, y); });
      octx.stroke();
      if (guideDrag && guideDrag.pos != null) {
        octx.strokeStyle = guideDrag.off ? 'rgba(239,68,68,.8)' : '#22d3ee';
        octx.setLineDash([5 / z, 4 / z]);
        octx.beginPath();
        if (guideDrag.axis === 'x') { octx.moveTo(guideDrag.pos, 0); octx.lineTo(guideDrag.pos, state.h); } else { octx.moveTo(0, guideDrag.pos); octx.lineTo(state.w, guideDrag.pos); }
        octx.stroke();
        octx.setLineDash([]);
      }
    }
    if (zoomDrag && zoomDrag.b !== zoomDrag.a) {
      const { a, b } = zoomDrag;
      octx.strokeStyle = '#4f8cff'; octx.lineWidth = 1 / z; octx.setLineDash([4 / z, 3 / z]);
      octx.strokeRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
      octx.setLineDash([]);
    }
    if (snapMark && (stroke || vdrag || pen || instDrag)) {
      const r = 5 / z;
      octx.strokeStyle = '#f59e0b';
      octx.lineWidth = 1.5 / z;
      octx.beginPath(); octx.moveTo(snapMark.x - r, snapMark.y); octx.lineTo(snapMark.x + r, snapMark.y); octx.moveTo(snapMark.x, snapMark.y - r); octx.lineTo(snapMark.x, snapMark.y + r); octx.stroke();
    }
  }
  // Guides: drag one out of a ruler; with Move, Points or Select, drag a guide to move it, or off
  // the stage to remove it.
  let guideDrag = null; // { axis: 'x' | 'y', index (-1: new), pos, off }
  function guideNear(p) {
    if (!viewSet.guides || viewSet.lockGuides) return null;
    const tol = 5 / state.zoom, G = guidesOf();
    let i = G.x.findIndex(x => Math.abs(x - p.x) <= tol);
    if (i >= 0) return { axis: 'x', index: i };
    i = G.y.findIndex(y => Math.abs(y - p.y) <= tol);
    return i >= 0 ? { axis: 'y', index: i } : null;
  }
  function startGuideDrag(axis, index, e) {
    guideDrag = { axis, index, pos: null, off: true };
    const r = stage.getBoundingClientRect();
    const move = ev => {
      const c = toCanvas(ev), v = axis === 'x' ? c.x : c.y;
      guideDrag.pos = Math.round(v * 2) / 2;
      guideDrag.off = ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top || ev.clientY > r.bottom;
      drawOverlay();
    };
    const up = () => {
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', up);
      const d = guideDrag;
      guideDrag = null;
      const G = guidesOf(), before = { x: G.x.slice(), y: G.y.slice() }, after = { x: G.x.slice(), y: G.y.slice() };
      if (d.index >= 0) after[d.axis].splice(d.index, 1);
      if (d.pos != null && !d.off) after[d.axis].push(d.pos);
      if (JSON.stringify(before) === JSON.stringify(after)) { drawOverlay(); return; }
      const label = d.index < 0 ? 'Add guide' : d.off ? 'Remove guide' : 'Move guide';
      commit({ label, do() { state.guides = { x: after.x.slice(), y: after.y.slice() }; }, undo() { state.guides = { x: before.x.slice(), y: before.y.slice() }; } });
      if (d.index < 0 && !viewSet.guides) { viewSet.guides = true; saveView(); }
    };
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up);
    if (e) move(e);
  }
  // Rulers: strips along the top and left of the stage area, in stage pixels.
  const rulerTop = document.createElement('canvas'), rulerLeft = document.createElement('canvas'), rulerCorner = document.createElement('div');
  rulerTop.className = 'ruler ruler-top'; rulerLeft.className = 'ruler ruler-left'; rulerCorner.className = 'ruler ruler-corner';
  rulerTop.title = 'Drag down onto the stage to add a horizontal guide';
  rulerLeft.title = 'Drag right onto the stage to add a vertical guide';
  rulerCorner.title = 'Rulers (Ctrl+Shift+R to hide)';
  document.body.append(rulerTop, rulerLeft, rulerCorner);
  rulerTop.addEventListener('pointerdown', e => { e.preventDefault(); startGuideDrag('y', -1, null); });
  rulerLeft.addEventListener('pointerdown', e => { e.preventDefault(); startGuideDrag('x', -1, null); });
  const RW = 18;
  function drawRulers() {
    const area = $('stageArea'), A = area.getBoundingClientRect();
    const on = viewSet.rulers && !viewRot && A.width > 40 && A.height > 40 && area.offsetParent !== null;
    [rulerTop, rulerLeft, rulerCorner].forEach(el => { el.hidden = !on; });
    if (!on) return;
    const S = stage.getBoundingClientRect(), k = S.width / state.w, dpr = window.devicePixelRatio || 1;
    Object.assign(rulerCorner.style, { left: A.left + 'px', top: A.top + 'px', width: RW + 'px', height: RW + 'px' });
    const setup = (c, w, h, x, y) => {
      Object.assign(c.style, { left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px' });
      if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
      const x2 = c.getContext('2d');
      x2.setTransform(dpr, 0, 0, dpr, 0, 0);
      const lt = document.body.classList.contains('light');
      x2.fillStyle = lt ? '#f4f5f8' : '#1d1f24'; x2.fillRect(0, 0, w, h);
      x2.strokeStyle = lt ? '#9aa0ab' : '#5b5f6a'; x2.fillStyle = lt ? '#4b5160' : '#9ca3af'; x2.font = '9px sans-serif'; x2.lineWidth = 1;
      return x2;
    };
    // a step of 1, 2, 5, 10, 20, 50… stage pixels so labelled ticks are about 50+ screen px apart
    const steps = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000];
    const major = steps.find(st => st * k >= 50) || 5000, minor = major / (major % 5 === 0 ? 5 : 2);
    const tw = A.width - RW, th = A.height - RW;
    const T = setup(rulerTop, tw, RW, A.left + RW, A.top), L = setup(rulerLeft, RW, th, A.left, A.top + RW);
    const ox = S.left - (A.left + RW), oy = S.top - (A.top + RW);
    T.beginPath();
    for (let v = Math.floor(-ox / k / minor) * minor; v * k + ox < tw; v += minor) {
      const x = Math.round(v * k + ox) + 0.5, big = Math.abs(v % major) < 1e-6;
      T.moveTo(x, RW); T.lineTo(x, big ? 4 : RW - 5);
      if (big) T.fillText(String(Math.round(v)), x + 2, 10);
    }
    T.stroke();
    L.beginPath();
    for (let v = Math.floor(-oy / k / minor) * minor; v * k + oy < th; v += minor) {
      const y = Math.round(v * k + oy) + 0.5, big = Math.abs(v % major) < 1e-6;
      L.moveTo(RW, y); L.lineTo(big ? 4 : RW - 5, y);
      if (big) { L.save(); L.translate(10, y + 2); L.rotate(-Math.PI / 2); L.fillText(String(Math.round(v)), 0, 0); L.restore(); }
    }
    L.stroke();
    // the pointer's place and the stage edges
    const mark = (c, pos, len, horiz, col) => { c.strokeStyle = col; c.beginPath(); if (horiz) { c.moveTo(pos + 0.5, 0); c.lineTo(pos + 0.5, len); } else { c.moveTo(0, pos + 0.5); c.lineTo(len, pos + 0.5); } c.stroke(); };
    if (viewSet.guides) {
      guidesOf().x.forEach(g => mark(T, Math.round(g * k + ox), RW, true, '#22d3ee'));
      guidesOf().y.forEach(g => mark(L, Math.round(g * k + oy), RW, false, '#22d3ee'));
    }
    if (lastPointer) { mark(T, Math.round(lastPointer.x * k + ox), RW, true, '#ef4444'); mark(L, Math.round(lastPointer.y * k + oy), RW, false, '#ef4444'); }
  }
  $('stageArea').addEventListener('scroll', () => drawRulers());
  window.addEventListener('resize', () => drawRulers());
  function toggleView(key, label) {
    viewSet[key] = !viewSet[key];
    saveView();
    drawOverlay();
    drawRulers();
    setStatus(`${label} ${viewSet[key] ? 'on' : 'off'}`);
  }
  async function setGridSize() {
    const n = await askText('Grid size (stage pixels)', String(viewSet.gridSize), 'The space between grid lines, from 2 to 500.');
    if (n == null || !Number.isFinite(+n)) return;
    viewSet.gridSize = Math.max(2, Math.min(500, Math.round(+n)));
    viewSet.grid = true;
    saveView();
    drawOverlay();
  }
  function showViewMenu(x, y) {
    const V = viewSet, on = b => (b ? '✓ ' : '');
    showMenu(x, y, [
      [on(V.rulers) + 'Rulers', 'Ctrl+Shift+R', () => toggleView('rulers', 'Rulers'), true],
      [on(V.grid) + 'Grid', "Ctrl+'", () => toggleView('grid', 'Grid'), true],
      ['Grid size…', '', setGridSize, true],
      [on(V.guides) + 'Guides', 'Ctrl+;', () => toggleView('guides', 'Guides'), true],
      [on(V.lockGuides) + 'Lock guides', '', () => toggleView('lockGuides', 'Guide lock'), true],
      ['Remove all guides', '', () => {
        const G = guidesOf(), before = { x: G.x.slice(), y: G.y.slice() };
        commit({ label: 'Remove guides', do() { state.guides = { x: [], y: [] }; }, undo() { state.guides = { x: before.x.slice(), y: before.y.slice() }; } });
      }, guidesOf().x.length + guidesOf().y.length > 0],
      '-',
      [on(V.snapGrid) + 'Snap to grid', "Ctrl+Shift+'", () => toggleView('snapGrid', 'Snap to grid'), true],
      [on(V.snapGuides) + 'Snap to guides', 'Ctrl+Shift+;', () => toggleView('snapGuides', 'Snap to guides'), true],
      [on(V.snapPoints) + 'Snap to line points', '', () => toggleView('snapPoints', 'Snap to line points'), true],
      [on(V.snapLines) + 'Snap to lines', '', () => toggleView('snapLines', 'Snap to lines'), true],
      [on(V.snapSymbols) + 'Snap to symbol copies', '', () => toggleView('snapSymbols', 'Snap to symbol copies'), true],
      '-',
      [on(V.simpleButtons) + 'Enable simple buttons', 'Ctrl+Alt+B', () => { toggleView('simpleButtons', 'Simple buttons'); liveBtn = null; btnState = null; render(); }, true],
      '-',
      ...workspaceItems(),
    ]);
  }

  // ---------- Hand: drag the view (H, or hold Space, or the middle mouse button) ----------
  let spaceHeld = false, spaceUsed = false, handDrag = null;
  function startHand(e) {
    const area = $('stageArea');
    handDrag = { x: e.clientX, y: e.clientY, sl: area.scrollLeft, st: area.scrollTop };
    spaceUsed = true;
    stage.style.cursor = 'grabbing';
    const move = ev => { area.scrollLeft = handDrag.sl - (ev.clientX - handDrag.x); area.scrollTop = handDrag.st - (ev.clientY - handDrag.y); };
    const up = () => {
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', up);
      handDrag = null;
      stage.style.cursor = state.tool === 'hand' || spaceHeld ? 'grab' : '';
      if (!spaceHeld && state.tool !== 'hand') setTool(state.tool);
    };
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up);
  }
  function startViewTurn(e) {
    const F = stageFrame(), a0 = Math.atan2(e.clientY - F.cy, e.clientX - F.cx), r0 = viewRot;
    const move = ev => {
      const a = Math.atan2(ev.clientY - F.cy, ev.clientX - F.cx);
      let d = r0 + (a - a0) * 180 / Math.PI;
      if (ev.altKey) d = Math.round(d); else d = Math.round(d / 15) * 15;
      viewRot = ((Math.round(d) % 360) + 540) % 360 - 180;
      applyZoom();
      drawOverlay();
    };
    const up = () => { document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', up); setViewRot(viewRot); };
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up);
  }
  let zoomDrag = null; // the Zoom tool's box: { a, b } in stage units
  function startZoomTool(e) {
    const a = toCanvas(e), x0 = e.clientX, y0 = e.clientY, alt = e.altKey;
    zoomDrag = { a, b: a };
    const move = ev => { if (Math.hypot(ev.clientX - x0, ev.clientY - y0) > 4) { zoomDrag.b = toCanvas(ev); drawOverlay(); } };
    const up = ev => {
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', up);
      const { b } = zoomDrag;
      zoomDrag = null;
      drawOverlay();
      if (Math.hypot(ev.clientX - x0, ev.clientY - y0) > 4) zoomToBox(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.max(a.x, b.x), Math.max(a.y, b.y));
      else zoomAt(state.zoom * (alt || ev.altKey ? 1 / 1.5 : 1.5), ev.clientX, ev.clientY);
    };
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up);
  }
  $('stageArea').addEventListener('pointerdown', e => {
    if (state.tool === 'hand' && e.button === 0 && e.shiftKey) { e.preventDefault(); e.stopPropagation(); startViewTurn(e); return; }
    if (e.button === 1 || ((spaceHeld || state.tool === 'hand') && e.button === 0)) { e.preventDefault(); e.stopPropagation(); startHand(e); return; }
    if (state.tool === 'zoom' && e.button === 0 && !spaceHeld) { e.preventDefault(); e.stopPropagation(); startZoomTool(e); }
  }, true);

  // ---------- Overlay: brush cursor and tween transform box ----------
  let lastPointer = null; // canvas coords of the mouse while it is over the stage
  const ROT_HANDLE = 28;  // screen px between the box top and the rotate handle

  function drawOverlay() {
    octx.clearRect(0, 0, state.w, state.h);
    drawRulers();
    if (state.playing) return;
    const z = state.zoom;
    drawGridGuides();
    drawHints();
    if (state.tool === 'select') { drawSelectionOverlay(); return; }
    if (state.tool === 'points') { drawPointsOverlay(); return; }
    if (state.tool === 'pen') { drawPenOverlay(); return; }
    if (state.tool === 'bone') { drawBonesOverlay(); drawSkinOverlay(); return; }
    if (state.tool === 'move') {
      const ed = editTarget();
      if (!ed) return;
      const { tw, box } = ed;
      // motion path through every key
      const keyPts = tweenKeys(tw).map(k => xformGeom(box, k.T));
      octx.setLineDash([6 / z, 5 / z]);
      octx.lineWidth = 1.5 / z;
      octx.strokeStyle = 'rgba(168,85,247,.9)';
      octx.beginPath();
      keyPts.forEach((g, i) => (i ? octx.lineTo(g.ox, g.oy) : octx.moveTo(g.ox, g.oy)));
      octx.stroke();
      octx.setLineDash([]);
      for (const g of keyPts) {
        octx.fillStyle = 'rgba(168,85,247,.9)';
        octx.beginPath(); octx.arc(g.ox, g.oy, 3.5 / z, 0, Math.PI * 2); octx.fill();
      }
      const g = xformGeom(box, ed.T);
      const pts = [[-g.hw, -g.hh], [g.hw, -g.hh], [g.hw, g.hh], [-g.hw, g.hh]].map(([x, y]) => g.toWorld(x, y));
      octx.lineWidth = 1.2 / z;
      octx.strokeStyle = ed.which ? '#4f8cff' : 'rgba(79,140,255,.6)';
      if (!ed.which) octx.setLineDash([4 / z, 3 / z]); // in-between: changing it adds a key
      octx.beginPath();
      pts.forEach((p, i) => (i ? octx.lineTo(p.x, p.y) : octx.moveTo(p.x, p.y)));
      octx.closePath();
      octx.stroke();
      octx.setLineDash([]);
      const hs = 7 / z;
      octx.fillStyle = '#fff';
      pts.forEach(p => { octx.fillRect(p.x - hs / 2, p.y - hs / 2, hs, hs); octx.strokeRect(p.x - hs / 2, p.y - hs / 2, hs, hs); });
      const top = g.toWorld(0, -g.hh), rot = g.toWorld(0, -g.hh - ROT_HANDLE / (z * ed.T.s));
      octx.beginPath(); octx.moveTo(top.x, top.y); octx.lineTo(rot.x, rot.y); octx.stroke();
      octx.beginPath(); octx.arc(rot.x, rot.y, 5 / z, 0, Math.PI * 2); octx.fill(); octx.stroke();
      return;
    }
    if ((state.tool === 'brush' || state.tool === 'eraser') && lastPointer) {
      const p = lastPointer;
      octx.lineWidth = 1 / z;
      octx.strokeStyle = 'rgba(0,0,0,.6)';
      octx.beginPath();
      const rr = Math.max(1, state.size / 2, 3 / z); // never smaller than 3 screen pixels, since it is the only cursor
      octx.arc(p.x, p.y, rr, 0, Math.PI * 2);
      octx.stroke();
      octx.strokeStyle = 'rgba(255,255,255,.8)';
      octx.beginPath();
      octx.arc(p.x, p.y, rr + 1 / z, 0, Math.PI * 2);
      octx.stroke();
    }
    if (state.tool === 'free') drawFreeOverlay();
    if (state.tool === 'warp') drawWarpOverlay();
    if (paintMask && paintMask.layer === curLayer() && paintMask.frame === state.frame) {
      octx.save(); octx.lineWidth = 1 / z; octx.setLineDash([4 / z, 4 / z]); octx.strokeStyle = '#f59e0b';
      octx.stroke(paintMask.outline); octx.restore();
    }
    if (state.tool === 'text') { // the text boxes on this frame, so you can see where to click
      const L = curLayer() && textLayerFor(curLayer()), c = L && L.cels[state.frame];
      if (c && c.texts) { octx.save(); octx.lineWidth = 1 / z; octx.setLineDash([3 / z, 3 / z]); octx.strokeStyle = '#4f8cff';
        c.texts.forEach(t => { if (t._editing) return; const B = textBox(t); octx.strokeRect(B.x0 - 2, B.y0 - 2, B.x1 - B.x0 + 4, B.y1 - B.y0 + 4); }); octx.restore(); }
    }
    if (state.tool === 'gradxf') drawGradXfOverlay();
  }

  function hitXform(ed, p) {
    const g = xformGeom(ed.box, ed.T);
    const l = g.toLocal(p);
    const scale = state.zoom * Math.max(ed.T.s, 0.01);
    const tol = 8 / scale;
    if (Math.hypot(l.x, l.y + g.hh + ROT_HANDLE / scale) < tol * 1.5) return 'rotate';
    if (Math.abs(Math.abs(l.x) - g.hw) < tol && Math.abs(Math.abs(l.y) - g.hh) < tol) return 'scale';
    return 'move';
  }

  // ---------- Timeline ----------
  const tlLayers = $('tlLayers'), tlHeader = $('tlHeader'), tlGrid = $('tlGrid'), tlScroll = $('tlScroll');
  // The timeline's width and scroll position are kept here: reading them from the page while
  // playing would make the browser lay out the whole grid again on every frame.
  let tlView = { w: tlScroll.clientWidth, x: 0 };
  new ResizeObserver(() => { tlView.w = tlScroll.clientWidth; }).observe(tlScroll);
  tlScroll.addEventListener('scroll', () => { tlView.x = tlScroll.scrollLeft; }, { passive: true });
  const setTlScroll = x => { x = Math.max(0, x); tlScroll.scrollLeft = x; tlView.x = x; };
  // Layer colours (outline view, the square in each layer row), timeline zoom and onion skin
  // settings. Zoom and onion settings are kept in this browser, not in the project.
  const LAYER_COLORS = ['#ef4444', '#f59e0b', '#22c55e', '#06b6d4', '#3b82f6', '#a855f7', '#ec4899', '#84cc16', '#f97316', '#14b8a6'];
  const layerColor = l => l.color || LAYER_COLORS[(l.id || 0) % LAYER_COLORS.length];
  const TL_WIDTHS = [8, 12, 18, 26, 36];
  const ONION_DEFAULT = { before: 1, after: 1, colBefore: '#3b82f6', colAfter: '#22c55e', alpha: 0.28, fade: true, current: false };
  const tlPrefs = (() => { try { return JSON.parse(localStorage.getItem('freeframe-tl')) || {}; } catch (e) { return {}; } })();
  let FW = TL_WIDTHS.includes(tlPrefs.fw) ? tlPrefs.fw : 18; // frame width in the timeline, px
  const onionSet = { ...ONION_DEFAULT, ...(tlPrefs.onion || {}) };
  if (onionSet.colBefore === '#ff3b5c') onionSet.colBefore = ONION_DEFAULT.colBefore; // the old default red: now blue
  const tlView2 = { short: !!(tlPrefs.view && tlPrefs.view.short), preview: !!(tlPrefs.view && tlPrefs.view.preview) };
  const saveTlPrefs = () => { try { localStorage.setItem('freeframe-tl', JSON.stringify({ fw: FW, onion: onionSet, view: tlView2 })); } catch (e) { /* private mode */ } };
  const escHtml = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const labelsOf = () => state.labels || (state.labels = []);
  const labelAt = f => labelsOf().find(x => x.f === f) || null;
  // the frames playback loops over: the play range if there is one, else every frame
  const playLo = () => (state.range ? Math.min(state.range.a, state.frameCount - 1) : 0);
  const playHi = () => (state.range ? Math.min(state.range.b, state.frameCount - 1) : state.frameCount - 1);
  let tlSel = null;  // selected frames: { a: { row, f }, b: { row, f } } (rows: layer rows from the top)
  let tlOrder = [];  // layer indices of the rows shown, top to bottom

  const LAYER_TYPES = {
    normal: { icon: '▭', title: 'Normal layer.' },
    guide: { icon: '📐', title: 'Guide layer: shown while you work, left out of every export.' },
    mask: { icon: '◐', title: 'Mask layer: the layer just below it shows only where this layer has paint.' },
  };
  function cycleLayerType(l) {
    const order = ['normal', 'guide', 'mask'];
    const before = l.type || 'normal', after = order[(order.indexOf(before) + 1) % order.length];
    const i = state.layers.indexOf(l), below = i > 0 ? state.layers[i - 1] : null;
    const locks = [l.locked, below && below.locked];
    commit({
      label: 'Change layer type',
      do() { l.type = after; if (after === 'mask') { l.locked = true; if (below) below.locked = true; } },
      undo() { l.type = before; l.locked = locks[0]; if (below) below.locked = locks[1]; },
    });
    setStatus(after === 'mask'
      ? (below ? `"${l.name}" is now a mask, and both layers are locked so you see it: "${below.name}" shows only where the mask has paint. Unlock the mask to change it.` : `"${l.name}" is now a mask. Move a layer below it to mask that layer.`)
      : after === 'guide' ? `"${l.name}" is now a guide layer: it won't be exported` : `"${l.name}" is a normal layer again`);
  }

  // When only the current frame has changed (playing, stepping through frames), the timeline
  // isn't rebuilt: the playhead and the marked column just move. Anything else rebuilds it.
  let tlSig = null, tlAt = -1, tlCount = 0, tlB0 = 0, tlB1 = 0;
  // Only the columns near the visible part are built (long projects have tens of thousands of
  // cells); empty spacers keep the full width, and scrolling builds the next part.
  const TL_MARGIN = 120;
  function tlScrollFor(f) { // where the timeline will be scrolled to so frame f shows
    const x = f * FW;
    if (x < tlView.x) return Math.max(0, x - 2 * FW);
    if (x + FW > tlView.x + tlView.w) return Math.max(0, x - tlView.w + 3 * FW);
    return tlView.x;
  }
  function tlInWindow(sx) {
    const a = Math.floor(sx / FW), b = Math.ceil((sx + (tlView.w || 600)) / FW);
    return a >= tlB0 && b <= tlB1;
  }
  let tlScrollQueued = false, tlFromScroll = false; // building after the user scrolled: stay where they scrolled to
  tlScroll.addEventListener('scroll', () => {
    if (tlScrollQueued || tlInWindow(tlScroll.scrollLeft) || !tlSig) return;
    tlScrollQueued = true;
    requestAnimationFrame(() => { tlScrollQueued = false; tlView.x = tlScroll.scrollLeft; if (!tlInWindow(tlView.x)) { tlSig = null; tlFromScroll = true; renderTimeline(); tlFromScroll = false; } });
  }, { passive: true });
  // a safety net for changes made without markDirty(): any click or edited field rebuilds the timeline once
  ['pointerup', 'change'].forEach(t => window.addEventListener(t, () => { dataSeq++; }, true));
  const timelineSig = () => [dataSeq, tlSel, tlView2.short, tlView2.preview, state.editMulti, state.layers, state.layer, state.layers.length, state.frameCount, FW, state.tool === 'camera',
    state.camera.length, state.onion, onionSet.before, onionSet.after, onionSet.colBefore, onionSet.colAfter, selSound, state.sounds.length,
    state.range && state.range.a, state.range && state.range.b, labelsOf().length, tlView.w, sceneIdx, editing && editing.sym];
  function moveTimelineFrame(old, f) {
    const hd = tlHeader.children, onB = state.onion ? onionSet.before : 0, onA = state.onion ? onionSet.after : 0;
    const at = k => (k >= tlB0 && k < tlB1 ? hd[k - tlB0 + 1] : null); // child 0 is the spacer
    const each = (k0, k1, fn) => { for (let k = Math.max(k0, tlB0); k <= Math.min(k1, tlB1 - 1); k++) fn(at(k)); };
    each(old - onB, old + onA, el => el.classList.remove('current', 'onion-b', 'onion-a'));
    each(f - onB, f - 1, el => el.classList.add('onion-b'));
    each(f + 1, f + onA, el => el.classList.add('onion-a'));
    if (at(f)) at(f).classList.add('current');
    const io = old - tlB0 + 1, ix = f - tlB0 + 1;
    for (const row of tlGrid.children) {
      const a = old >= tlB0 && old < tlB1 ? row.children[io] : null, b = f >= tlB0 && f < tlB1 ? row.children[ix] : null;
      if (a && a.classList.contains('cell')) a.classList.remove('current', 'current-col');
      if (!b || !b.classList.contains('cell') || b.classList.contains('ghost')) continue;
      b.classList.add(row.classList.contains('cam-row') ? (state.tool === 'camera' ? 'current' : 'current-col')
        : b.dataset.l !== undefined && +b.dataset.l === state.layer ? 'current' : 'current-col');
    }
  }
  function renderTimeline() {
    const sig = timelineSig();
    if (!tlSel && tlSig && tlAt >= 0 && state.frame + 4 <= tlCount && tlInWindow(tlScrollFor(state.frame)) && sig.every((v, i) => v === tlSig[i])) {
      if (state.frame !== tlAt) { moveTimelineFrame(tlAt, state.frame); tlAt = state.frame; }
      timelineTail(false);
      return;
    }
    // top to bottom, leaving out the layers inside closed folders
    const order = state.layers.map((l, i) => i).reverse().filter(i => !(state.layers[i].folder && !state.layers[i].folder.open));
    tlOrder = order;
    // the selection follows the playhead: it is dropped when the current frame or layer leaves it
    if (tlSel) {
      const S = selInfo();
      if (state.frame < S.f0 || state.frame > S.f1 || !S.rows.includes(state.layer)) tlSel = null;
    }
    const S = tlSel ? selInfo() : null;
    const inSel = (i, f) => !!S && f >= S.f0 && f <= S.f1 && S.rows.includes(i);
    // frames past the end are shown too (empty), so you can click one and extend a layer to it
    const shownCount = Math.max(state.frameCount + 12, Math.ceil((tlView.w || 600) / FW) + 2, state.frame + 4, S ? S.f1 + 4 : 0);
    const five = f => ((f + 1) % 5 === 0 ? ' five' : '');
    const sx = tlFromScroll ? tlView.x : tlScrollFor(state.frame), vis = Math.ceil((tlView.w || 600) / FW);
    const b0 = Math.max(0, Math.floor(sx / FW) - TL_MARGIN), b1 = Math.min(shownCount, Math.floor(sx / FW) + vis + TL_MARGIN);
    const pad = (a, b) => `<div class="tl-pad" style="width:${Math.max(0, b - a) * FW}px"></div>`;
    $('timelinePanel').style.setProperty('--fw', FW + 'px');
    $('timelinePanel').style.setProperty('--onion-b', onionSet.colBefore);
    $('timelinePanel').style.setProperty('--onion-a', onionSet.colAfter);
    $('timelinePanel').classList.toggle('tl-narrow', FW < 12);
    $('timelinePanel').classList.toggle('tl-preview', tlView2.preview);
    $('timelinePanel').style.setProperty('--row-h', tlView2.preview ? '44px' : tlView2.short ? '16px' : '24px');
    const labels = labelsOf().slice().sort((a, b) => a.f - b.f);

    tlLayers.innerHTML = '';
    if (labels.length) {
      const row = document.createElement('div');
      row.className = 'layer-row label-row';
      row.innerHTML = '<span class="name">🏷 Labels</span>';
      row.title = 'Frame labels and comments. Right-click a frame to add one; double-click a label to change it.';
      tlLayers.appendChild(row);
    }
    const showCam = state.camera.length > 0 || state.tool === 'camera';
    if (showCam) {
      const row = document.createElement('div');
      row.className = 'layer-row cam-row';
      row.innerHTML = '<span class="name">🎥 Camera</span>';
      row.title = 'Camera keys. Use the Camera tool (C) to move the camera.';
      row.onclick = () => setTool('camera');
      tlLayers.appendChild(row);
    }
    order.forEach(i => {
      const l = state.layers[i];
      const row = document.createElement('div');
      const kind = LAYER_TYPES[l.type] || LAYER_TYPES.normal;
      row.className = 'layer-row' + (i === state.layer ? ' active' : '') + ` kind-${l.type || 'normal'}` +
        (maskOver(i) ? ' masked' : '') + (l.inst ? ' kind-inst' : '') + (l.folder ? ' in-folder' : '');
      const isFolder = l.type === 'folder';
      row.innerHTML =
        (isFolder
          ? `<button class="ftoggle" title="${l.open ? 'Close' : 'Open'} the folder">${l.open ? '▾' : '▸'}</button>`
          : `<button class="ltype" title="${kind.title} Click to change the layer type.">${kind.icon}</button>`) +
        `<span class="name" title="Double-click to rename. Right-click for more."></span>` +
        (isFolder ? '<span class="lcol"></span>' : `<button class="lcol lcolor${l.outline ? ' on' : ''}" style="--lc:${layerColor(l)}" title="${l.outline ? 'Outline view is on: click to show the drawing again' : 'Layer colour: click to show this layer as outlines in it'}. Right-click the layer to change the colour." aria-label="Outlines in the layer colour"></button>`) +
        `<button class="lcol eye${l.visible ? '' : ' off'}${l.see && l.visible ? ' see' : ''}" title="${l.visible ? (l.see ? `See-through (${l.see}%)` : 'Shown') : 'Hidden'}: click to ${l.visible ? 'hide' : 'show'}${isFolder ? ' everything in this folder' : '. Press and hold to make it see-through while you draw'}" aria-label="${l.visible ? 'Hide' : 'Show'} ${escHtml(l.name)}">${!l.visible ? '✕' : l.see ? '◐' : '•'}</button>` +
        `<button class="lcol lock${l.locked ? ' on' : ''}" title="${l.locked ? 'Locked' : 'Unlocked'}: click to ${l.locked ? 'unlock' : 'lock'}${isFolder ? ' everything in this folder' : ''}" aria-label="${l.locked ? 'Unlock' : 'Lock'} ${escHtml(l.name)}">${l.locked ? '🔒' : '•'}</button>`;
      const parent = l.inst && parentOf(l, state.layers);
      row.querySelector('.name').textContent = (isFolder ? '📁 ' : l.inst ? '◆ ' : l.ref ? '🎞 ' : l.vector ? '✒ ' : '') + l.name + (parent ? `  ⤴ ${parent.name}` : '');
      const eye = row.querySelector('.eye');
      eye.onclick = e => { e.stopPropagation(); if (eye._held) { eye._held = false; return; } l.visible = !l.visible; markDirty(); refresh(); };
      if (!isFolder) holdButton(eye, () => toggleSee(l));
      row.querySelector('.lock').onclick = e => { e.stopPropagation(); l.locked = !l.locked; markDirty(); refresh(); };
      if (isFolder) {
        row.querySelector('.ftoggle').onclick = e => {
          e.stopPropagation();
          l.open = !l.open;
          if (!l.open && curLayer().folder === l) state.layer = i; // the current layer is being hidden
          markDirty();
          refresh();
        };
      } else {
        row.querySelector('.ltype').onclick = e => { e.stopPropagation(); cycleLayerType(l); };
        row.querySelector('.lcolor').onclick = e => { e.stopPropagation(); l.outline = !l.outline; markDirty(); refresh(); };
      }
      row.oncontextmenu = e => { e.preventDefault(); stopPlay(); state.layer = i; refresh(); showLayerMenu(e.clientX, e.clientY, l); };
      row.onclick = () => { state.layer = i; refresh(); };
      row.ondblclick = () => renameLayer(l);
      if (l.rowH > 1) row.style.setProperty('--row-h', `calc(${l.rowH} * ${tlView2.preview ? 44 : tlView2.short ? 16 : 24}px)`);
      tlLayers.appendChild(row);
    });
    state.sounds.forEach(s => {
      const row = document.createElement('div');
      row.className = 'layer-row sound-row' + (s === selSound ? ' active' : '');
      row.innerHTML = `<button class="mute${s.muted ? ' off' : ''}" title="Mute/unmute this sound">${s.muted ? '🔇' : '🔊'}</button>` +
        '<span class="name"></span>';
      row.querySelector('.name').textContent = '♪ ' + s.name;
      row.title = `${s.name}: ${s.buffer.duration.toFixed(1)} s, starts at frame ${s.start + 1}`;
      row.querySelector('.mute').onclick = e => { e.stopPropagation(); setSoundMuted(s, !s.muted); };
      row.onclick = () => { selSound = s; soundPicked = true; refresh(); };
      tlLayers.appendChild(row);
    });

    let h = '';
    const every = FW < 12 ? 10 : 5, R = state.range;
    const onB = state.onion ? onionSet.before : 0, onA = state.onion ? onionSet.after : 0;
    h += pad(0, b0);
    for (let f = b0; f < b1; f++) {
      const label = (f === 0 || (f + 1) % every === 0) ? f + 1 : '';
      let cls = (f === state.frame ? 'current' : '') + five(f) + (f >= state.frameCount ? ' ghost' : '');
      if (R && f >= R.a && f <= R.b) cls += ' in-range' + (f === R.a ? ' range-a' : '') + (f === R.b ? ' range-b' : '');
      if (f < state.frame && f >= state.frame - onB) cls += ' onion-b';
      if (f > state.frame && f <= state.frame + onA) cls += ' onion-a';
      const fps = state.fps || 12, sec = f > 0 && f % fps === 0 ? ` data-s="${f / fps}s"` : '';
      h += `<div data-f="${f}" class="${cls}"${sec}>${label}</div>`;
    }
    h += pad(b1, shownCount);
    tlHeader.innerHTML = h;

    let g = '';
    if (labels.length) {
      g += '<div class="tl-row label-row">' + pad(0, b0);
      for (let f = b0; f < b1; f++) g += `<div class="cell${five(f)}${f >= state.frameCount ? ' ghost' : ''}${f === state.frame ? ' current-col' : ''}" data-f="${f}" data-lab="1"></div>`;
      g += pad(b1, shownCount);
      labels.forEach((x, k) => {
        const next = k + 1 < labels.length ? labels[k + 1].f : shownCount, comment = x.name.startsWith('//');
        g += `<div class="tl-label${comment ? ' comment' : ''}" style="left:${x.f * FW}px;max-width:${(next - x.f) * FW}px" title="${escHtml(x.name)}${x.stop ? ' (the web page stops here)' : ''} (frame ${x.f + 1})">` +
          `${x.stop ? '⏹ ' : ''}${comment || !x.name ? '' : '⚑ '}${escHtml(comment ? x.name.slice(2).trim() : x.name)}</div>`;
      });
      g += '</div>';
    }
    if (showCam) {
      const keys = state.camera, first = keys.length ? keys[0].f : -1, last = keys.length ? keys[keys.length - 1].f : -1;
      g += '<div class="tl-row cam-row">' + pad(0, b0);
      for (let f = b0; f < b1; f++) {
        let cls = 'cell' + five(f) + (f >= state.frameCount ? ' ghost' : '');
        if (camKeyAt(f)) cls += ' filled cam-key';
        else if (f > first && f < last) cls += ' cam-span';
        if (f === state.frame) cls += state.tool === 'camera' ? ' current' : ' current-col';
        g += `<div class="${cls}" data-f="${f}" data-cam="1"></div>`;
      }
      g += pad(b1, shownCount) + '</div>';
    }
    order.forEach(i => {
      const l = state.layers[i];
      g += `<div role="row" aria-label="${escHtml(l.name)}"${l.rowH > 1 ? ` style="--row-h:calc(${l.rowH} * ${tlView2.preview ? 44 : tlView2.short ? 16 : 24}px)"` : ''} class="tl-row${l.type === 'guide' ? ' guide-row' : ''}${l.type === 'folder' ? ' folder-row' : ''}${i === state.layer ? ' active-row' : ''}">` + pad(0, b0);
      for (let f = b0; f < b1; f++) {
        let cls = 'cell' + five(f) + (inSel(i, f) ? ' sel' : '');
        if (f >= state.frameCount) { g += `<div class="${cls} ghost" data-f="${f}" data-l="${i}"></div>`; continue; }
        const tw = tweenAt(l, f);
        const c = l.cels[f];
        if (l.inst) {
          if (f >= l.inst.start && f <= l.inst.end) {
            cls += ' inst-span';
            const ks = l.inst.keys;
            let a = null, b = null;
            for (const k of ks) { if (k.f <= f) a = k; else { b = k; break; } }
            if (a && b && !a.hold && f < b.f) cls += ' inst-tw'; // a classic tween to the next key
          }
          if (instKeyAt(l.inst, f)) cls += ' inst-key';
          if (!instKeyAt(l.inst, f) && f >= l.inst.start && (f === l.inst.end || instKeyAt(l.inst, f + 1))) cls += ' inst-end'; // ▯ the last frame of each run
        } else if (c && !tw) {
          if (isHeld(l, f)) cls += ' hold';
          else cls += ' filled';
          if ((isHeld(l, f) || l.cels[f + 1] === c) && l.cels[f + 1] !== c) cls += ' hold-end';
          if (l.cels[f + 1] === c) cls += ' span';
        } else if (c) cls += ' filled';
        if (l.type === 'folder') cls += ' empty-span';
        else if (emptyAt(l, f)) { // empty frames, up to the end of the animation: one plain run, ○ … ▯
          if (f === 0 || !emptyAt(l, f - 1) || isBlankKey(l, f)) cls += ' blank-key';
          else cls += f === state.frameCount - 1 || !emptyAt(l, f + 1) || isBlankKey(l, f + 1) ? ' empty-span empty-end' : ' empty-span';
        }
        if (tw) {
          cls += tw.shape ? ' tw tw-shape' : ' tw';
          if (f === tw.start) cls += ' tw-start';
          if (f === tw.end) cls += ' tw-end';
          if (!tw.shape && (tw.mid || []).some(m => m.f === f)) cls += ' tw-key';
        }
        if (f === state.frame) cls += i === state.layer ? ' current' : ' current-col';
        const th = tlView2.preview && c && !tw && !l.inst && !isHeld(l, f) ? celThumb(c) : null;
        const cur = f === state.frame && i === state.layer ? ` id="tlCurCell" role="gridcell" aria-selected="true" aria-label="${escHtml(cellWords(i, f))}"` : ' role="gridcell"';
        g += th ? `<div${cur} class="${cls} thumb" data-f="${f}" data-l="${i}" style="background-image:url(${th})"></div>` : `<div${cur} class="${cls}" data-f="${f}" data-l="${i}"></div>`;
      }
      g += pad(b1, shownCount) + '</div>';
    });
    state.sounds.forEach((s, i) => {
      g += '<div class="tl-row snd-row">' + pad(0, b0);
      for (let f = b0; f < b1; f++) {
        g += `<div class="cell${five(f)}${f >= state.frameCount ? ' ghost' : ''}${f === state.frame ? ' current-col' : ''}" data-f="${f}" data-s="${i}"></div>`;
      }
      g += pad(b1, shownCount);
      g += `<div class="clip${s.muted ? ' muted' : ''}${s === selSound ? ' sel' : ''}" data-s="${i}" ` +
        `style="left:${s.start * FW}px;width:${soundFrames(s) * FW}px" title="Drag to move this sound"></div></div>`;
    });
    tlGrid.innerHTML = g;
    tlGrid.querySelectorAll('.clip').forEach(el => {
      el.style.backgroundImage = `url(${waveUrl(state.sounds[+el.dataset.s])})`;
    });
    tlSig = sig; tlAt = state.frame; tlCount = shownCount; tlB0 = b0; tlB1 = b1;
    timelineTail(true);
  }
  // A frame of a layer in words, for screen readers: "Sky, frame 5 of 24: keyframe".
  function cellWords(i, f) {
    const l = state.layers[i];
    if (!l) return '';
    const head = `${l.name}, frame ${f + 1} of ${state.frameCount}`;
    if (l.type === 'folder') return `${head}: folder`;
    let what;
    if (l.inst) {
      const inside = f >= l.inst.start && f <= l.inst.end;
      what = !inside ? (f === 0 || !emptyAt(l, f - 1) ? 'blank keyframe' : 'empty') : instKeyAt(l.inst, f) ? `key of the symbol copy "${l.inst.sym ? l.inst.sym.name : ''}"` : `symbol copy "${l.inst.sym ? l.inst.sym.name : ''}"`;
    } else {
      const tw = tweenAt(l, f), c = l.cels[f];
      if (tw) what = `${tw.shape ? 'shape' : 'motion'} tween, frames ${tw.start + 1} to ${tw.end + 1}${f === tw.start ? ', its first keyframe' : f === tw.end ? ', its last keyframe' : ''}`;
      else if (c && isHeld(l, f)) { let k = f; while (k > 0 && l.cels[k - 1] === c) k--; what = `drawing held from keyframe ${k + 1}`; }
      else if (c) what = 'keyframe';
      else if (f === 0 || isBlankKey(l, f)) what = 'blank keyframe';
      else what = 'empty';
    }
    const lab = labelsOf().find(x => x.f === f && x.name);
    const flags = [l.locked ? 'locked' : '', l.visible === false ? 'hidden' : '', inTlSel({ row: tlOrder.indexOf(i), f }) ? 'selected' : '', lab ? `label ${lab.name}` : ''].filter(Boolean);
    return `${head}: ${what}${flags.length ? '. ' + flags.join(', ') : ''}`;
  }
  // Keyboard on the timeline grid (Tab to it): Alt+arrows move between frames and layers, Alt+Shift+arrows
  // pick frames, Home/End go to the first/last frame, the Menu key (or Shift+F10) opens the frame menu.
  tlGrid.tabIndex = 0;
  let soundPicked = false; // the last thing pressed in the timeline was a sound, not a frame
  tlGrid.addEventListener('pointerdown', e => { soundPicked = !!e.target.closest('.clip'); }, true);
  stage.addEventListener('pointerdown', () => { soundPicked = false; }, true);
  tlGrid.setAttribute('role', 'grid');
  tlGrid.setAttribute('aria-label', 'Timeline. Alt with the arrow keys moves between frames and layers, with Shift too it picks frames; comma and full stop step through the frames; F5, F6 and F7 add frames and keyframes; the Menu key opens the frame menu.');
  tlGrid.setAttribute('aria-activedescendant', 'tlCurCell');
  tlGrid.addEventListener('keydown', e => {
    const arrow = /^Arrow/.test(e.key);
    if (e.ctrlKey || e.metaKey || arrow !== e.altKey) return; // plain arrows move the drawing; Alt+arrows walk round the timeline
    const row = Math.max(0, tlOrder.indexOf(state.layer));
    const at = { row, f: state.frame };
    const move = (dr, df) => {
      e.preventDefault(); e.stopPropagation(); stopPlay();
      const r = Math.max(0, Math.min(tlOrder.length - 1, row + dr)), f = Math.max(0, Math.min(state.frameCount - 1, state.frame + df));
      if (e.shiftKey) { const a = tlSel && inTlSel(at) ? tlSel.a : at; tlSel = { a, b: { row: r, f } }; }
      else tlSel = null;
      state.layer = tlOrder[r] != null ? tlOrder[r] : state.layer; state.frame = f;
      refresh(); scrubAudio(state.frame);
    };
    if (e.key === 'ArrowLeft') move(0, -1);
    else if (e.key === 'ArrowRight') move(0, 1);
    else if (e.key === 'ArrowUp') move(-1, 0);
    else if (e.key === 'ArrowDown') move(1, 0);
    else if (e.key === 'Home') move(0, -state.frame);
    else if (e.key === 'End') move(0, state.frameCount - 1 - state.frame);
    else if ((e.key === 'Delete' || e.key === 'Backspace') && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey) {
      // Delete: the drawing goes, its keyframe stays as a blank keyframe, and so do the frames
      e.preventDefault(); e.stopPropagation(); stopPlay();
      if (soundPicked && selSound) removeSound(selSound); else eraseKeysSel(); // (the frame you picked, whatever is picked on the stage)
    }
    else if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
      e.preventDefault(); e.stopPropagation();
      const c = $('tlCurCell'), r = (c || tlGrid).getBoundingClientRect();
      if (!tlSel || !inTlSel(at)) tlSel = { a: at, b: { ...at } };
      refresh();
      showFrameMenu(r.left + 8, r.bottom);
    }
  });
  let tlSaid = '';
  // The playhead, the frame / time line and scrolling to the current frame.
  function timelineTail(full) {
    const R = state.range, labels = labelsOf().slice().sort((a, b) => a.f - b.f);
    // the playhead: a line through every row at the current frame
    const ph = $('tlPlayhead');
    ph.style.left = (state.frame * FW + FW / 2) + 'px';
    if (full) ph.style.height = (tlHeader.offsetHeight + tlGrid.offsetHeight) + 'px'; // reading sizes makes the browser lay out the whole grid
    if (document.activeElement === tlGrid) { // tell screen readers where the keyboard is now
      const words = cellWords(state.layer, state.frame);
      if (words !== tlSaid) { tlSaid = words; $('tlLive').textContent = words; }
      const cc = $('tlCurCell'); if (cc) cc.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
    const fps = state.fps || 12, t = state.frame / fps;
    const here = labels.filter(x => x.f <= state.frame && x.name && !x.name.startsWith('//')).pop();
    $('tlInfo').textContent = `of ${state.frameCount}` + (here ? `  ·  ⚑ ${here.name}` : '') + (R ? `  ·  plays ${R.a + 1}–${R.b + 1}` : '');
    if (document.activeElement !== $('tlFrameNum')) { $('tlFrameNum').value = state.frame + 1; $('tlFrameNum').max = state.frameCount; }
    if (document.activeElement !== $('tlTime')) $('tlTime').value = `${t.toFixed(1)} s`;

    // keep the current frame in view
    const x = state.frame * FW;
    if (tlFromScroll) return;
    if (x < tlView.x) setTlScroll(x - 2 * FW);
    else if (x + FW > tlView.x + tlView.w) setTlScroll(x - tlView.w + 3 * FW);
  }

  // Frames: click to pick one, Shift+click or drag to pick a block (across layers too), drag a
  // picked block to move it (Alt: copy it), right-click for the frame menu.
  let tlDrag = null;
  const cellAt = (x, y) => { const el = document.elementFromPoint(x, y); return el && el.closest && el.closest('#tlGrid .cell[data-l]'); };
  const cellPos = c => ({ row: tlOrder.indexOf(+c.dataset.l), f: +c.dataset.f });
  function inTlSel(p) {
    if (!tlSel) return false;
    const S = selInfo();
    return p.f >= S.f0 && p.f <= S.f1 && S.rows.includes(tlOrder[p.row]);
  }
  tlGrid.addEventListener('pointerdown', e => {
    const c = e.target.closest('.cell[data-l]');
    if (!c || e.button !== 0) return;
    stopPlay();
    const p = cellPos(c);
    if (p.row < 0) return;
    const pl = state.layers[tlOrder[p.row]], multi = inTlSel(p) && (selInfo().f1 > selInfo().f0 || selInfo().rows.length > 1);
    if (!e.shiftKey && !e.altKey && !multi && keyDragRange(pl, p.f)) { // Alt+drag still copies the frame
      tlSel = { a: p, b: { ...p } };
      tlDrag = { mode: 'key', from: p, to: p.f, l: pl };
    } else if (inTlSel(p) && !e.shiftKey && (multi || isKey(pl, p.f))) {
      tlDrag = { mode: 'move', from: p, df: 0 };
    } else {
      if (e.shiftKey && tlSel) tlSel.b = p;
      else tlSel = { a: p, b: { ...p } };
      tlDrag = { mode: 'select' };
    }
    state.frame = p.f;
    state.layer = tlOrder[p.row];
    try { tlGrid.setPointerCapture(e.pointerId); } catch (err) { /* keep dragging without capture */ }
    refresh();
    scrubAudio(Math.min(state.frame, state.frameCount - 1));
  });
  tlGrid.addEventListener('pointermove', e => {
    if (!tlDrag) return;
    const c = cellAt(e.clientX, e.clientY);
    if (!c) return;
    const p = cellPos(c);
    if (p.row < 0) return;
    if (tlDrag.mode === 'key') {
      const r = keyDragRange(tlDrag.l, tlDrag.from.f), t = Math.max(r.min, Math.min(r.max, p.f));
      if (t !== tlDrag.to) {
        tlDrag.to = t;
        tlGrid.querySelectorAll('.cell.drop').forEach(el => el.classList.remove('drop'));
        const el = tlGrid.querySelector(`.cell[data-l="${tlOrder[tlDrag.from.row]}"][data-f="${t}"]`);
        if (el && t !== tlDrag.from.f) el.classList.add('drop');
        setStatus(t !== tlDrag.from.f ? `Let go to move the ${tlDrag.l.cels[tlDrag.from.f] ? 'keyframe' : 'blank keyframe'} to frame ${t + 1}` : '');
      }
      return;
    }
    if (tlDrag.mode === 'select') {
      if (tlSel && (tlSel.b.f !== p.f || tlSel.b.row !== p.row)) { tlSel.b = p; state.frame = p.f; state.layer = tlOrder[p.row]; refresh(); }
    } else {
      const df = Math.max(-selInfo().f0, p.f - tlDrag.from.f);
      if (df !== tlDrag.df) {
        tlDrag.df = df;
        const S = selInfo();
        tlGrid.querySelectorAll('.cell.drop').forEach(el => el.classList.remove('drop'));
        S.rows.forEach(i => { for (let f = S.f0 + df; f <= S.f1 + df; f++) { const el = tlGrid.querySelector(`.cell[data-l="${i}"][data-f="${f}"]`); if (el) el.classList.add('drop'); } });
        setStatus(df ? `Let go to ${e.altKey ? 'copy' : 'move'} the frames ${df > 0 ? df + ' to the right' : -df + ' to the left'}` : '');
      }
    }
  });
  const endTlDrag = e => {
    if (!tlDrag) return;
    const d = tlDrag;
    tlDrag = null;
    if (d.mode === 'move' && d.df) moveFramesSel(d.df, e.altKey);
    else if (d.mode === 'key' && d.to !== d.from.f) moveKeyframe(d.l, d.from.f, d.to, d.from.row);
    else refresh();
  };
  tlGrid.addEventListener('pointerup', endTlDrag);
  tlGrid.addEventListener('pointercancel', endTlDrag);
  tlGrid.addEventListener('contextmenu', e => {
    const c = e.target.closest('.cell[data-l]');
    if (!c) return;
    e.preventDefault();
    stopPlay();
    const p = cellPos(c);
    if (!inTlSel(p)) { tlSel = { a: p, b: { ...p } }; state.frame = p.f; state.layer = tlOrder[p.row]; refresh(); }
    showFrameMenu(e.clientX, e.clientY);
  });
  // Double-tap (or double-click) a frame: a short menu to add frames, keyframes and blank
  // keyframes there, or to remove the keyframe or frame that was tapped. Works with a finger,
  // a pen or a mouse, so it doesn't rely on the browser's dblclick (phones don't always send it).
  let tlTap = null;
  tlGrid.addEventListener('pointerup', e => {
    if (e.button) return;
    const c = e.target.closest('.cell[data-l]');
    if (!c) { tlTap = null; return; }
    const now = performance.now(), same = tlTap && tlTap.c === c.dataset.l + ':' + c.dataset.f && now - tlTap.t < 400 && Math.hypot(e.clientX - tlTap.x, e.clientY - tlTap.y) < 24;
    if (!same) { tlTap = { c: c.dataset.l + ':' + c.dataset.f, t: now, x: e.clientX, y: e.clientY }; return; }
    tlTap = null;
    const x = e.clientX, y = e.clientY, p = cellPos(c);
    setTimeout(() => { // after the timeline has finished handling this tap
      stopPlay();
      tlSel = { a: p, b: { ...p } }; state.frame = p.f; state.layer = tlOrder[p.row]; refresh();
      showFrameQuickMenu(x, y);
    }, 0);
  });
  function showFrameQuickMenu(x, y) {
    const l = curLayer(), f = state.frame, inside = f < state.frameCount && l.type !== 'folder';
    const key = inside && isKey(l, f), blank = inside && (isBlankKey(l, f) || (f === 0 && !l.cels[0] && !l.inst));
    const items = [
      ['Insert frame', 'F5', insertFramesSel, l.type !== 'folder'],
      ['Insert keyframe', 'F6', () => keyframesSel(false), l.type !== 'folder'],
      ['Insert blank keyframe', 'F7', () => keyframesSel(true), l.type !== 'folder'],
    ];
    if (inside) {
      items.push('-');
      if (key || blank) items.push([key ? 'Remove keyframe (keep the frames)' : 'Remove blank keyframe (keep the frames)', key ? 'Shift+F6' : 'Shift+F7', () => clearKeyframe(), isKey(l, f) || isBlankKey(l, f)]);
      items.push(['Delete drawing (keep the keyframe)', 'Delete', eraseKeysSel, !!l.cels[f]], ['Remove frame', 'Shift+F5', removeFramesSel, true]);
    }
    const tw = inside ? tweenAt(l, f) : null;
    items.push('-',
      ['Copy frames', 'Ctrl+Alt+C', () => copyFramesSel(false), inside], ['Cut frames', 'Ctrl+Alt+X', () => copyFramesSel(true), inside], ['Paste frames', 'Ctrl+Alt+V', pasteFramesSel, !!frameClip], '-',
      tw ? ['Remove tween', '', () => (tw.shape ? removeShapeTween(false) : removeTween(false)), true] : ['Create motion tween…', 'Shift+T', () => openTweenDialog(), inside && !l.skin && !l.inst],
      ...(!tw && inside && isVector(l) && !l.skin ? [['Create shape tween', '', () => createShapeTween(), true]] : []),
      [labelAt(f) ? 'Change frame label…' : 'Add frame label…', '', () => editLabel(f), !editing],
      ['Add a sound here…', '', () => $('btnAddSound').click(), true], '-',
      ['Layer settings…', '', () => showLayerProps(l), true], ['Timeline settings…', '', openTimelineSettings, true], ['More…', 'right-click', () => showFrameMenu(x, y), true]);
    showMenu(x, y, items);
  }
  // Two quick taps in the same place, with a finger, a pen or a mouse
  function onDoubleTap(el, ok, fn) {
    let last = null;
    el.addEventListener('pointerup', e => {
      if (e.button || !ok(e.target)) { last = null; return; }
      const now = performance.now(), twice = last && now - last.t < 400 && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 24;
      last = twice ? null : { t: now, x: e.clientX, y: e.clientY };
      if (twice) setTimeout(() => fn(e), 0);
    });
  }
  onDoubleTap(tlHeader, () => true, openTimelineSettings); // the ruler
  onDoubleTap(tlScroll, t => !t.closest('.cell, .clip, .tl-header, .tl-onion, .on-knob') , openTimelineSettings); // the empty part
  onDoubleTap(tlGrid, t => !!t.closest('.clip'), () => { if (selSound) openToolSettings(['soundPanel'], 'Sound settings'); });

  // ----- Timeline settings -----
  function openTimelineSettings() {
    stopPlay();
    const d = $('tlSetDialog');
    $('tsFps').value = state.fps; $('tsLen').value = state.frameCount; $('tsLoop').checked = $('loop').checked;
    $('tsWidth').innerHTML = TL_WIDTHS.map((w, i) => `<option value="${w}">${['Tiny', 'Small', 'Normal', 'Medium', 'Large'][i] || w}</option>`).join('');
    $('tsWidth').value = FW; $('tsShort').checked = tlView2.short; $('tsPreview').checked = tlView2.preview;
    $('tsOnion').checked = $('onion').checked; $('tsBefore').value = onionSet.before; $('tsAfter').value = onionSet.after; $('tsStrength').value = Math.round(onionSet.alpha * 100); $('tsStrengthVal').textContent = $('tsStrength').value + '%';
    $('tsRange').hidden = !state.range;
    tsTime();
    d.querySelectorAll('[data-full]').forEach(x => { x.hidden = simpleOn; }); // (the frame strip has no such settings)
    if (!d.open) d.showModal();
  }
  const tsTime = () => { $('tsTime').textContent = `${(state.frameCount / state.fps).toFixed(2)} seconds`; };
  // How long the animation is: longer adds empty time at the end, shorter cuts the frames there off every layer
  function setLength(n) {
    n = Math.max(1, Math.min(10000, Math.round(n)));
    if (!Number.isFinite(n) || n === state.frameCount) return;
    if (n > state.frameCount) frameEdit('Animation length', () => n);
    else { const f = Math.min(state.frame, n - 1); tlSel = { a: { row: 0, f: n }, b: { row: tlOrder.length - 1, f: state.frameCount - 1 } }; removeFramesSel(); tlSel = null; state.frame = f; }
    refresh();
    if (state.frameCount > n) setStatus('A locked layer keeps the animation longer: unlock it first');
  }
  const tsOn = (id, fn) => $(id).addEventListener('change', () => { fn($(id)); tsTime(); });
  tsOn('tsFps', el => { $('fps').value = el.value; $('fps').dispatchEvent(new Event('change')); el.value = state.fps; });
  tsOn('tsLen', el => { if (el.value !== '') setLength(+el.value); el.value = state.frameCount; });
  tsOn('tsLoop', el => { if ($('loop').checked !== el.checked) $('loop').click(); });
  tsOn('tsWidth', el => { FW = +el.value; saveTlPrefs(); renderTimeline(); });
  tsOn('tsShort', el => { tlView2.short = el.checked; if (el.checked) { tlView2.preview = false; $('tsPreview').checked = false; } saveTlPrefs(); renderTimeline(); });
  tsOn('tsPreview', el => { tlView2.preview = el.checked; if (el.checked) { tlView2.short = false; $('tsShort').checked = false; FW = TL_WIDTHS[TL_WIDTHS.length - 1]; $('tsWidth').value = FW; } saveTlPrefs(); renderTimeline(); });
  tsOn('tsOnion', el => { if ($('onion').checked !== el.checked) $('onion').click(); });
  [['tsBefore', 'onBefore'], ['tsAfter', 'onAfter'], ['tsStrength', 'onAlpha']].forEach(([id, to]) => $(id).addEventListener('input', () => {
    showOnionUI(); $(to).value = $(id).value; readOnionUI(); $('tsOnion').checked = true; $('tsStrengthVal').textContent = $('tsStrength').value + '%';
  }));
  $('tsRange').onclick = () => { setPlayRange(null); $('tsRange').hidden = true; };
  $('tsDoc').onclick = () => { $('tlSetDialog').close(); openDoc(); };

  // Dragging a keyframe or blank keyframe moves where it starts: the frames before it stretch or
  // shrink to meet it. It can't pass the keyframe before it or swallow the next one.
  function keyDragRange(l, k) {
    if (!l || l.type === 'folder' || l.inst || l.skin || isLocked(l) || k >= state.frameCount) return null;
    const lEnd = state.frameCount - 1, starts = f => f === 0 || isKey(l, f) || isBlankKey(l, f);
    if (!(isKey(l, k) || isBlankKey(l, k))) return null; // (frame 1 counts only when it has a drawing)
    let p = Math.max(0, k - 1); // start of the run before
    while (p > 0 && !starts(p)) p--;
    let e = k; // end of this run
    while (e + 1 <= lEnd && !starts(e + 1)) e++;
    let n = e + 1; // end of the next run
    while (n + 1 <= lEnd && !starts(n + 1)) n++;
    for (let f = Math.max(0, p); f <= Math.min(lEnd, n); f++) if (tweenAt(l, f)) return null; // tweens move with their own handles
    const min = k === 0 ? 0 : p + 1;
    const max = e > k ? e : e + 1 <= lEnd ? n - 1 : k;
    return { min: Math.min(min, k), max: Math.max(max, k) };
  }
  function moveKeyframe(l, k, t, row) {
    const C = l.cels[k] || null, P = k > 0 ? l.cels[k - 1] || null : null;
    const ok = frameEdit(C ? 'Move keyframe' : 'Move blank keyframe', () => {
      grow(l, t + 1);
      if (t < k) for (let f = t; f < k; f++) l.cels[f] = C;
      else { for (let f = k; f < t; f++) l.cels[f] = P; l.cels[t] = C; }
      for (let f = Math.min(k, t); f <= Math.max(k, t); f++) unmark(l, f);
      if (!C && !P) markBlank(l, t);
      return 1;
    });
    if (ok) { state.frame = t; tlSel = { a: { row, f: t }, b: { row, f: t } }; setStatus(`${C ? 'Keyframe' : 'Blank keyframe'} moved to frame ${t + 1}`); }
    refresh();
  }

  // The frame menu (right-click on frames).
  function showFrameMenu(x, y) {
    const S = selInfo(), l = curLayer(), f = state.frame, tw = f < state.frameCount ? tweenAt(l, f) : null;
    const many = S.f1 > S.f0;
    const items = [
      ['Create motion tween', 'Shift+T', () => openTweenDialog(), !tw && !l.skin && !l.inst && f < state.frameCount],
      ...(l.inst ? (() => {
        const ks = l.inst.keys; let a = null, b = null;
        for (const k of ks) { if (k.f <= f) a = k; else { b = k; break; } }
        const can = !!(a && b);
        return [[a && a.hold ? 'Create classic tween' : 'Remove classic tween', '', () => setClassicTween(l, a, !a.hold), can]];
      })() : []),
      ['Create shape tween', '', () => createShapeTween(), !tw && isVector(l) && !l.skin && f < state.frameCount],
      ['Remove tween', '', () => (tw && tw.shape ? removeShapeTween(false) : removeTween(false)), !!tw],
      ['Convert tween to frames', '', () => (tw && tw.shape ? removeShapeTween(true) : removeTween(true)), !!tw],
      '-',
      ['Insert frame', 'F5', insertFramesSel, true],
      [many ? 'Remove frames' : 'Remove frame', 'Shift+F5', removeFramesSel, f < state.frameCount],
      '-',
      ['Insert keyframe', 'F6', () => keyframesSel(false), true],
      ['Insert blank keyframe', 'F7', () => keyframesSel(true), true],
      ['Remove keyframe', 'Shift+F6', () => clearKeyframe('key'), f < state.frameCount && (many || isKey(l, f))],
      ['Remove blank keyframe', 'Shift+F7', () => clearKeyframe('blank'), f < state.frameCount && (many || isBlankKey(l, f))],
      ['Convert to keyframes', '', keyframesEachSel, f < state.frameCount],
      '-',
      ['Cut frames', 'Ctrl+Alt+X', () => copyFramesSel(true), f < state.frameCount],
      ['Copy frames', 'Ctrl+Alt+C', () => copyFramesSel(false), f < state.frameCount],
      ['Paste frames', 'Ctrl+Alt+V', pasteFramesSel, !!frameClip],
      ['Delete drawing (keep the keyframe)', 'Delete', eraseKeysSel, f < state.frameCount && (many || !!l.cels[f])],
      ['Clear frames', 'Alt+Backspace', () => clearFramesSel(), f < state.frameCount],
      ['Select all frames', 'Ctrl+Alt+A', selectAllFrames, true],
      '-',
      ['Reverse frames', '', reverseFramesSel, many],
      ['Trace into vector lines…', '', () => traceFrame(), !!(l && !isVector(l) && !l.inst && l.type !== 'folder' && l.cels[f] && contentBox(l.cels[f]))],
      '-',
      [labelAt(f) ? 'Change frame label…' : 'Add frame label…', '', () => editLabel(f), !editing],
      ['Remove frame label', '', () => removeLabel(f), !!labelAt(f)],
      [labelAt(f) && labelAt(f).stop ? 'Remove stop' : 'Stop here (web page)', '', () => toggleStop(f), !editing],
      [many ? 'Play only these frames' : 'Play range from here…', '', () => setPlayRange(S.f0, many ? S.f1 : null), true],
      ['Play every frame (clear play range)', '', () => setPlayRange(null), !!state.range],
    ];
    showMenu(x, y, items);
  }

  // A menu of [label, keys, action, enabled] items ('-' for a line) at x, y.
  function showMenu(x, y, items) {
    closeFrameMenu();
    const m = document.createElement('div');
    m.className = 'ctx-menu';
    m.id = 'frameMenu';
    items.forEach(it => {
      if (it === '-') { m.appendChild(Object.assign(document.createElement('hr'))); return; }
      const [label, keys, fn, on] = it, b = document.createElement('button');
      b.innerHTML = `<span></span><kbd>${keys}</kbd>`;
      b.firstChild.textContent = label;
      b.disabled = !on;
      b.onclick = () => { closeFrameMenu(); fn(); };
      m.appendChild(b);
    });
    document.body.appendChild(m);
    const r = m.getBoundingClientRect();
    m.style.left = Math.max(4, Math.min(x, innerWidth - r.width - 4)) + 'px';
    m.style.top = Math.max(4, Math.min(y, innerHeight - r.height - 4)) + 'px';
    setTimeout(() => document.addEventListener('pointerdown', menuAway, true), 0);
  }
  function showLayerMenu(x, y, l) {
    const others = state.layers.filter(o => o !== l && o.type !== 'folder');
    showMenu(x, y, [
      ['Properties…', '', () => showLayerProps(l), true],
      ['Rename…', 'double-click', () => renameLayer(l), true],
      [l.type === 'folder' ? 'Duplicate folder' : 'Duplicate layer', '', duplicateLayer, true],
      [l.type === 'folder' ? 'Delete folder' : 'Delete layer', '', () => $('btnDelLayer').click(), state.layers.length > 1],
      ['Copy layers', 'Ctrl+Alt+Shift+C', copyLayers, true],
      ['Paste layers', 'Ctrl+Alt+Shift+V', pasteLayers, !!getClip()],
      '-',
      ...(l.ref ? [['Reference opacity…', '', () => setRefAlpha(l), true]] : []),
      ...(() => {
        const i = state.layers.indexOf(l), up = state.layers[i + 1];
        if (l.type === 'mask' || l.type === 'folder' || !up) return [];
        if (up.type === 'mask') return [['Masked by the layer above (always, just under a mask)', '', () => {}, false]];
        if (!maskOver(i + 1)) return [];
        return [[(l.masked ? '✓ ' : '') + 'Masked by the mask above', '', () => { const b = !!l.masked; commit({ label: b ? 'Stop masking' : 'Mask this layer', do() { if (b) delete l.masked; else l.masked = true; }, undo() { if (b) l.masked = true; else delete l.masked; } }); }, true]];
      })(),
      ['Layer colour…', '', () => pickLayerColor(l), l.type !== 'folder'],
      [(l.outline ? '✓ ' : '') + 'Show as outlines', '', () => { l.outline = !l.outline; markDirty(); refresh(); }, l.type !== 'folder'],
      [(l.see ? '✓ ' : '') + 'See-through while drawing', 'hold the eye', () => toggleSee(l), l.type !== 'folder'],
      ['Show every layer as outlines', '', () => { state.layers.forEach(o => { if (o.type !== 'folder') o.outline = true; }); markDirty(); refresh(); }, true],
      ['Show every layer normally', '', () => { state.layers.forEach(o => { delete o.outline; }); markDirty(); refresh(); }, state.layers.some(o => o.outline)],
      '-',
      ['Hide the other layers', '', () => { others.forEach(o => { o.visible = false; }); l.visible = true; markDirty(); refresh(); }, others.length > 0],
      ['Show every layer', '', () => { state.layers.forEach(o => { o.visible = true; }); markDirty(); refresh(); }, state.layers.some(o => !o.visible)],
      ['Lock the other layers', '', () => { others.forEach(o => { o.locked = true; }); l.locked = false; markDirty(); refresh(); }, others.length > 0],
      ['Unlock every layer', '', () => { state.layers.forEach(o => { o.locked = false; }); markDirty(); refresh(); }, state.layers.some(o => o.locked)],
    ]);
  }
  // ---------- Find and replace: colours and names ----------
  function frLayers(where) {
    if (where === 'layer') return [curLayer()];
    const out = [], seen = new Set();
    const add = list => list.forEach(l => { if (seen.has(l)) return; seen.add(l); out.push(l); });
    add(state.layers);
    scenes.forEach((sc, i) => { if (i !== sceneIdx && sc.data) add(sc.data.layers); });
    if (editing) add(editing.stash.layers);
    state.symbols.forEach(sym => add(sym.layers));
    return out;
  }
  const frNear = (d, i, rgb) => d[i + 3] > 0 && Math.abs(d[i] - rgb[0]) + Math.abs(d[i + 1] - rgb[1]) + Math.abs(d[i + 2] - rgb[2]) <= 24;
  function frColorPlan(apply) {
    const find = $('frFind').value.toLowerCase(), repl = $('frRepl').value, rgb = hexToRgb(find), to = hexToRgb(repl), paint = $('frPaint').checked;
    const cels = new Set(), plan = [];
    let shapes = 0, pixels = 0, pics = 0;
    const swap = sh => {
      let hit = false;
      const o = { ...sh };
      if ((sh.color || '').toLowerCase() === find && sh.line !== false) { o.color = repl; hit = true; }
      if ((sh.fill || '').toLowerCase() === find) { o.fill = repl; hit = true; }
      if (sh.grad && (sh.grad.to || '').toLowerCase() === find) { o.grad = { ...sh.grad, to: repl }; hit = true; }
      return hit ? o : null;
    };
    frLayers($('frWhere').value).forEach(l => {
      if (l.skin) {
        const after = l.skin.rest.map(sh => swap(sh) || sh), n = after.filter((sh, i) => sh !== l.skin.rest[i]).length;
        if (n) { shapes += n; plan.push({ skin: l.skin, before: l.skin.rest, after }); }
      }
      l.cels.forEach(c => {
        if (!c || cels.has(c)) return;
        cels.add(c);
        if (c.vec) {
          const after = c.vec.map(sh => swap(sh) || sh), n = after.filter((sh, i) => sh !== c.vec[i]).length;
          if (n) { shapes += n; plan.push({ cel: c, before: c.vec, after }); }
        } else if (paint && contentBox(c)) {
          const img = c.getContext('2d').getImageData(0, 0, c.width, c.height), d = img.data;
          let n = 0;
          for (let i = 0; i < d.length; i += 4) if (frNear(d, i, rgb)) n++;
          if (!n) return;
          pixels += n; pics++;
          if (apply) {
            const out = new ImageData(new Uint8ClampedArray(d), c.width, c.height), o = out.data;
            for (let i = 0; i < o.length; i += 4) if (frNear(d, i, rgb)) { o[i] = to[0]; o[i + 1] = to[1]; o[i + 2] = to[2]; }
            plan.push({ cel: c, img: img, imgAfter: out });
          }
        }
      });
    });
    return { plan, shapes, pixels, pics };
  }
  function frNamePlan() {
    const text = $('frText').value, to = $('frTo').value, cs = $('frCase').checked;
    if (!text) return { plan: [], count: 0 };
    const re = new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), cs ? 'g' : 'gi'), plan = [];
    const look = (obj, key, kind) => { const v = obj[key]; if (typeof v === 'string' && v.search(re) >= 0) plan.push({ obj, key, before: v, after: v.replace(re, to).slice(0, 120) || v, kind }); };
    const where = $('frWhere').value;
    frLayers(where).forEach(l => {
      look(l, 'name', 'layer');
      new Set(l.cels.filter(c => c && c.texts)).forEach(c => c.texts.forEach(t => { const n0 = plan.length; look(t, 'text', 'text'); if (plan.length > n0) plan[plan.length - 1].cel = c; }));
    });
    if (where === 'all') {
      state.symbols.forEach(sym => look(sym, 'name', 'symbol'));
      const labelLists = [state.labels || []].concat(scenes.filter((sc, i) => i !== sceneIdx && sc.data).map(sc => sc.data.labels || []));
      if (editing) labelLists.push(editing.stash.labels || []);
      labelLists.forEach(list => list.forEach(x => look(x, 'name', 'label')));
    }
    return { plan, count: plan.length };
  }
  function frUpdate(result) {
    const color = $('frWhat').value === 'color';
    $('frColorBox').hidden = !color;
    $('frNameBox').hidden = color;
    if (result) $('frInfo').textContent = result;
  }
  function frFind() {
    if ($('frWhat').value === 'color') {
      const r = frColorPlan(false);
      frUpdate(r.shapes || r.pixels ? `Found ${r.shapes} vector line${r.shapes === 1 ? '' : 's'} with that colour${$('frPaint').checked ? ` and ${r.pixels} pixel${r.pixels === 1 ? '' : 's'} in ${r.pics} painted drawing${r.pics === 1 ? '' : 's'}` : ''}.` : 'That colour is not used there.');
    } else {
      const r = frNamePlan();
      frUpdate(r.count ? `Found it in ${r.count} name${r.count === 1 ? '' : 's'}: ${r.plan.slice(0, 6).map(p => `"${p.before}"`).join(', ')}${r.count > 6 ? '…' : ''}` : 'Not found.');
    }
  }
  function frReplace() {
    if ($('frWhat').value === 'color') {
      const r = frColorPlan(true), plan = r.plan;
      if (!plan.length) { frUpdate('That colour is not used there.'); return; }
      const put = after => plan.forEach(p => {
        if (p.skin) p.skin.rest = after ? p.after : p.before;
        else if (p.imgAfter) { p.cel.getContext('2d').putImageData(after ? p.imgAfter : p.img, 0, 0); p.cel._bbox = undefined; p.cel._blob = null; }
        else { p.cel.vec = after ? p.after : p.before; rasterVec(p.cel); }
      });
      commit({ label: 'Replace colour', do() { put(true); }, undo() { put(false); } });
      frUpdate(`Replaced the colour in ${r.shapes} vector line${r.shapes === 1 ? '' : 's'}${r.pics ? ` and ${r.pixels} pixels in ${r.pics} painted drawing${r.pics === 1 ? '' : 's'}` : ''}. Undo (Ctrl+Z) puts it back.`);
    } else {
      const r = frNamePlan(), plan = r.plan.filter(p => p.after !== p.before);
      if (!plan.length) { frUpdate('Not found.'); return; }
      commit({ label: 'Replace in names', do() { plan.forEach(p => { p.obj[p.key] = p.after; if (p.cel) rasterVec(p.cel); }); }, undo() { plan.forEach(p => { p.obj[p.key] = p.before; if (p.cel) rasterVec(p.cel); }); } });
      frUpdate(`Replaced in ${plan.length} name${plan.length === 1 ? '' : 's'}. Undo (Ctrl+Z) puts them back.`);
    }
  }
  function openFind() {
    stopPlay();
    if (sel) dropSelection();
    $('frFind').value = state.color && /^#[0-9a-f]{6}$/i.test(state.color) ? state.color : $('frFind').value;
    frUpdate('');
    $('frInfo').textContent = '';
    $('findDialog').showModal();
  }
  $('frWhat').addEventListener('change', () => frUpdate(''));
  $('findDialog').querySelector('form').addEventListener('submit', e => {
    const v = e.submitter ? e.submitter.value : 'ok';
    if (v === 'cancel') return;
    e.preventDefault();
    if (v === 'find') frFind(); else frReplace();
  });
  ['frText', 'frTo'].forEach(id => $(id).addEventListener('keydown', e => e.stopPropagation()));

  // ---------- Copy and paste layers and symbols (also into another project) ----------
  const CLIP_KEY = 'freeframe-clip';
  let layerClip = null;
  function usedSymbols(layers, out = new Set()) {
    layers.forEach(l => { if (l.inst && l.inst.sym && !out.has(l.inst.sym)) { out.add(l.inst.sym); usedSymbols(l.inst.sym.layers, out); } });
    return out;
  }
  function putClip(clip, what) {
    layerClip = clip;
    let kept = true;
    try { localStorage.setItem(CLIP_KEY, JSON.stringify(clip)); } catch (err) { kept = false; try { localStorage.removeItem(CLIP_KEY); } catch (e2) { /* nothing */ } }
    setStatus(`Copied ${what}. Paste in this or another project${kept ? '' : ' (in this window only: it is too big to keep for other windows)'}.`);
  }
  function getClip() {
    if (layerClip) return layerClip;
    try { return JSON.parse(localStorage.getItem(CLIP_KEY)); } catch (err) { return null; }
  }
  const serSym = (sym, png) => ({ id: sym.id, name: sym.name, type: sym.type || undefined, frameCount: symFrames(sym), layers: sym.layers.map(l => serLayer(l, png, sym.layers)) });
  function copyLayers() {
    let list = [curLayer()];
    if (tlSel && tlSel.a.row !== tlSel.b.row) {
      const r0 = Math.min(tlSel.a.row, tlSel.b.row), r1 = Math.max(tlSel.a.row, tlSel.b.row);
      list = tlOrder.slice(r0, r1 + 1).map(i => state.layers[i]).filter(Boolean);
    }
    list.slice().forEach(l => { if (l.type === 'folder') state.layers.forEach(o => { if (o.folder === l && !list.includes(o)) list.push(o); }); });
    list = state.layers.filter(l => list.includes(l)); // in timeline order
    const png = c => c.toDataURL('image/png'), syms = [...usedSymbols(list)];
    putClip({ app: APP_ID, version: FILE_VERSION, kind: 'layers', token: projectToken, width: state.w, height: state.h, fps: state.fps, background: state.bg,
      frameCount: Math.max(1, ...list.map(l => l.cels.length)), layers: list.map(l => serLayer(l, png, list)), symbols: syms.map(sym => serSym(sym, png)), symIds: syms.map(sym => sym.id) },
      list.length > 1 ? `${list.length} layers` : `the layer "${list[0].name}"`);
  }
  function copySymbol(sym) {
    const png = c => c.toDataURL('image/png'), syms = [sym, ...usedSymbols(sym.layers)].filter((x, i, a) => a.indexOf(x) === i);
    putClip({ app: APP_ID, version: FILE_VERSION, kind: 'symbols', token: projectToken, width: state.w, height: state.h, fps: state.fps, frameCount: 1,
      layers: [{ name: 'x', visible: true, locked: false, type: 'normal', tweens: [], cels: [null] }], symbols: syms.map(x => serSym(x, png)), symIds: syms.map(x => x.id) }, `the symbol "${sym.name}"`);
  }
  // Symbols from the clipboard: the same ones again when pasting into the project they came from, otherwise new ones.
  function clipSymbols(clip, parsed, reuse) {
    const map = new Map(), fresh = [];
    parsed.symbols.forEach((ps, i) => {
      const old = reuse && clip.token === projectToken ? state.symbols.find(x => x.id === clip.symIds[i]) : null;
      if (old) { map.set(ps, old); return; }
      let name = ps.name, n = 2;
      while (state.symbols.some(x => x.name === name) || fresh.some(x => x.name === name)) name = `${ps.name} ${n++}`;
      ps.name = name;
      fresh.push(ps);
      map.set(ps, ps);
    });
    const fix = layers => layers.forEach(l => { if (l.inst && map.has(l.inst.sym)) l.inst.sym = map.get(l.inst.sym); l.id = layerSeq++; });
    fresh.forEach(ps => fix(ps.layers));
    return { map, fresh, fix };
  }
  async function pasteLayers() {
    const clip = getClip();
    if (!clip || clip.app !== APP_ID || !['layers', 'symbols'].includes(clip.kind)) { setStatus('Nothing to paste: copy layers or a symbol first'); return; }
    let parsed;
    try { parsed = await loadProjectData(clip, { parseOnly: true }); } catch (err) { setStatus('The copied layers could not be read'); return; }
    if (clip.kind === 'symbols') {
      const { fresh } = clipSymbols(clip, parsed, false);
      fresh.forEach(x => { x.id = symSeq++; });
      commit({ label: 'Paste symbol', do() { state.symbols.push(...fresh); }, undo() { fresh.forEach(x => { const i = state.symbols.indexOf(x); if (i >= 0) state.symbols.splice(i, 1); }); } });
      setStatus(`Pasted "${fresh[0] ? fresh[0].name : ''}" into the Library${fresh.length > 1 ? ` (with ${fresh.length - 1} symbol${fresh.length > 2 ? 's' : ''} inside it)` : ''}`);
      return;
    }
    const layers = parsed.scenes[0].d.layers, { fresh, fix } = clipSymbols(clip, parsed, true);
    fresh.forEach(x => { x.id = symSeq++; });
    fix(layers);
    const oldCount = state.frameCount, count = Math.max(oldCount, clip.frameCount | 0), idx = Math.min(state.layers.length, state.layer + 1);
    layers.forEach(l => { while (l.cels.length < count) l.cels.push(null); });
    commit({
      label: layers.length > 1 ? 'Paste layers' : 'Paste layer',
      do() {
        state.layers.forEach(l => { while (l.cels.length < count) l.cels.push(null); });
        state.frameCount = count;
        state.layers.splice(idx, 0, ...layers);
        state.symbols.push(...fresh);
        state.layer = idx + layers.length - 1;
      },
      undo() {
        layers.forEach(l => { const i = state.layers.indexOf(l); if (i >= 0) state.layers.splice(i, 1); });
        fresh.forEach(x => { const i = state.symbols.indexOf(x); if (i >= 0) state.symbols.splice(i, 1); });
        state.frameCount = oldCount;
        state.layers.forEach(l => { if (l.cels.length > oldCount) l.cels.length = oldCount; });
        state.layer = Math.min(state.layer, state.layers.length - 1);
      },
    });
    const other = clip.width !== state.w || clip.height !== state.h;
    setStatus(`Pasted ${layers.length > 1 ? `${layers.length} layers` : `"${layers[0].name}"`}${fresh.length ? ` and ${fresh.length} symbol${fresh.length > 1 ? 's' : ''}` : ''}${other ? `. They come from a ${clip.width}×${clip.height} project, so drawings start at the top left.` : ''}`);
  }
  async function setRefAlpha(l) {
    const n = await askText('Reference opacity %', String(Math.round((l.refAlpha != null ? l.refAlpha : 0.5) * 100)), 'How strongly the reference shows while you draw (5 to 100). It is never exported.');
    if (n == null || !Number.isFinite(+n)) return;
    const before = l.refAlpha, after = Math.max(0.05, Math.min(1, +n / 100));
    commit({ label: 'Reference opacity', do() { l.refAlpha = after; }, undo() { l.refAlpha = before; } });
  }
  // Press and hold a button (mouse, finger or pen): fn runs after a moment and the click that ends it is ignored.
  function holdButton(btn, fn) {
    let timer = 0;
    const stop = () => clearTimeout(timer);
    btn.addEventListener('pointerdown', e => { if (e.button) return; stop(); btn._held = false; timer = setTimeout(() => { btn._held = true; fn(); }, 450); });
    ['pointerup', 'pointerleave', 'pointercancel'].forEach(n => btn.addEventListener(n, stop));
  }
  // See-through: the layer is faded while you work, so you can draw over or under it. Exports are not changed.
  function toggleSee(l, pct) {
    const before = l.see || 0, after = pct != null ? pct : before ? 0 : (l.seeLast || 50), wasShown = l.visible;
    if (before) l.seeLast = before;
    commit({ label: after ? 'See-through layer' : 'Solid layer', do() { if (after) { l.see = after; l.visible = true; } else delete l.see; }, undo() { if (before) l.see = before; else delete l.see; l.visible = wasShown; } });
    if (typeof toast === 'function') toast(after ? `${l.name}: see-through (${after}%)` : `${l.name}: solid again`);
  }
  // Layer properties: everything about one layer in one place.
  function showLayerProps(l) {
    let d = $('layerPropsDialog');
    if (!d) {
      d = document.createElement('dialog');
      d.id = 'layerPropsDialog';
      d.className = 'lp-dialog';
      d.innerHTML = `<form method="dialog">
        <h3>Layer properties</h3>
        <label>Name <input type="text" id="lpName" maxlength="120" autocomplete="off"></label>
        <label class="check"><input type="checkbox" id="lpLock"> Locked (can't be changed)</label>
        <fieldset id="lpVisSet"><legend>Visibility</legend>
          <label class="check"><input type="radio" name="lpVis" value="show"> Visible</label>
          <label class="check lp-see"><input type="radio" name="lpVis" value="see"> See-through while drawing <input type="number" id="lpSee" min="5" max="95" step="5" aria-label="How much shows, in percent">%</label>
          <label class="check"><input type="radio" name="lpVis" value="hide"> Hidden</label>
        </fieldset>
        <fieldset id="lpTypeSet"><legend>Type</legend>
          <label class="check"><input type="radio" name="lpType" value="normal"> Normal</label>
          <label class="check"><input type="radio" name="lpType" value="mask"> Mask (the layer below shows only where this one has paint)</label>
          <label class="check"><input type="radio" name="lpType" value="guide"> Guide (shown while you work, never exported)</label>
        </fieldset>
        <div id="lpLook">
          <label>Outline colour <input type="color" id="lpColor"></label>
          <label class="check"><input type="checkbox" id="lpOutline"> Show this layer as outlines</label>
          <label>Row height in the timeline
            <select id="lpRowH"><option value="1">100%</option><option value="2">200%</option><option value="3">300%</option></select>
          </label>
        </div>
        <p class="hint">See-through and outlines only change what you see while you work. Exports always show the layer normally.</p>
        <menu>
          <button value="cancel">Cancel</button>
          <button value="ok" class="primary">OK</button>
        </menu>
      </form>`;
      document.body.appendChild(d);
      $('lpSee').addEventListener('input', () => { d.querySelector('[name=lpVis][value=see]').checked = true; });
    }
    const folder = l.type === 'folder';
    $('lpName').value = l.name;
    $('lpLock').checked = !!l.locked;
    d.querySelector(`[name=lpVis][value=${!l.visible ? 'hide' : l.see ? 'see' : 'show'}]`).checked = true;
    $('lpSee').value = l.see || l.seeLast || 50;
    d.querySelector('.lp-see').hidden = folder;
    $('lpTypeSet').hidden = folder || !!l.inst || !!l.ref;
    if (!$('lpTypeSet').hidden) d.querySelector(`[name=lpType][value=${l.type || 'normal'}]`).checked = true;
    $('lpLook').hidden = folder;
    $('lpColor').value = layerColor(l);
    $('lpOutline').checked = !!l.outline;
    $('lpRowH').value = String(l.rowH || 1);
    d.onclose = () => {
      if (d.returnValue !== 'ok') return;
      const vis = d.querySelector('[name=lpVis]:checked').value;
      const norm = v => ({
        name: v.name, locked: !!v.locked, visible: v.visible !== false, see: v.see || 0, type: v.type || 'normal',
        color: v.color || null, outline: !!v.outline, rowH: v.rowH > 1 ? v.rowH : 1,
      });
      const before = norm(l);
      const after = norm({
        name: $('lpName').value.trim() || l.name,
        locked: $('lpLock').checked,
        visible: vis !== 'hide',
        see: vis === 'see' && !folder ? Math.max(5, Math.min(95, Math.round(+$('lpSee').value || 50))) : 0,
        type: $('lpTypeSet').hidden ? l.type : d.querySelector('[name=lpType]:checked').value,
        color: folder || ($('lpColor').value === layerColor(l) && !l.color) ? l.color : $('lpColor').value,
        outline: !folder && $('lpOutline').checked,
        rowH: +$('lpRowH').value || 1,
      });
      if (Object.keys(after).every(k => after[k] === before[k])) return;
      const set = v => {
        l.name = v.name; l.locked = v.locked; l.visible = v.visible; l.type = v.type;
        if (v.see) l.see = v.see; else delete l.see;
        if (v.color) l.color = v.color; else delete l.color;
        if (v.outline) l.outline = true; else delete l.outline;
        if (v.rowH > 1) l.rowH = v.rowH; else delete l.rowH;
      };
      const i = state.layers.indexOf(l), below = i > 0 ? state.layers[i - 1] : null, belowLock = below && below.locked;
      commit({
        label: 'Layer properties',
        do() { set(after); if (after.type === 'mask' && before.type !== 'mask') { l.locked = true; if (below) below.locked = true; } },
        undo() { set(before); if (below) below.locked = belowLock; },
      });
    };
    d.returnValue = '';
    d.showModal();
    $('lpName').focus();
  }
  async function renameLayer(l) {
    const n = await askText(l.type === 'folder' ? 'Folder name' : 'Layer name', l.name);
    if (n == null || !n.trim() || n.trim() === l.name) return;
    const before = l.name, after = n.trim();
    commit({ label: 'Rename layer', do() { l.name = after; }, undo() { l.name = before; } });
  }
  function pickLayerColor(l) {
    const inp = document.createElement('input');
    inp.type = 'color';
    inp.value = layerColor(l);
    inp.style.cssText = 'position:fixed;left:-100px;top:0;opacity:0';
    document.body.appendChild(inp);
    inp.addEventListener('change', () => {
      const before = l.color, after = inp.value;
      commit({ label: 'Layer colour', do() { l.color = after; }, undo() { if (before) l.color = before; else delete l.color; } });
      inp.remove();
    });
    setTimeout(() => { if (inp.isConnected && document.activeElement !== inp) inp.remove(); }, 60000);
    inp.click();
  }

  // Frame labels: a name on a frame (a "//" at the start makes it a comment). Shown in the
  // label row at the top of the timeline.
  async function editLabel(f) {
    if (editing) { setStatus('Frame labels are for the main timeline'); return; }
    const old = labelAt(f);
    const n = await askText(old ? `Label on frame ${f + 1}` : `New label on frame ${f + 1}`, old ? old.name : '', 'Start it with // to make it a comment instead of a label. Leave it empty to remove it.');
    if (n == null) return;
    const name = n.trim().slice(0, 120), before = labelsOf().slice();
    if (old ? name === old.name : !name) return;
    const after = before.filter(x => x.f !== f);
    if (name || (old && old.stop)) after.push({ f, name, ...(old && old.stop ? { stop: true } : {}) });
    after.sort((a, b) => a.f - b.f);
    commit({ label: name ? 'Frame label' : 'Remove frame label', do() { state.labels = after; }, undo() { state.labels = before; } });
  }
  // A stop: an exported web page stops when it gets to this frame (until a button plays it again).
  function toggleStop(f) {
    const old = labelAt(f), before = labelsOf().slice(), after = before.filter(x => x.f !== f);
    if (!old) after.push({ f, name: '', stop: true });
    else if (!old.stop) after.push({ ...old, stop: true });
    else if (old.name) after.push({ f, name: old.name });
    after.sort((a, b) => a.f - b.f);
    commit({ label: old && old.stop ? 'Remove stop' : 'Stop here', do() { state.labels = after; }, undo() { state.labels = before; } });
    if (!(old && old.stop)) setStatus(`An exported web page stops on frame ${f + 1}. A button can play it again.`);
  }
  function removeLabel(f) {
    const before = labelsOf().slice(), after = before.filter(x => x.f !== f);
    if (after.length === before.length) return;
    commit({ label: 'Remove frame label', do() { state.labels = after; }, undo() { state.labels = before; } });
  }
  // Play range: playback loops over frames a..b only. a null: clear it. b null: ask for the last frame.
  async function setPlayRange(a, b) {
    if (a === null) {
      const before = state.range;
      commit({ label: 'Clear play range', do() { state.range = null; }, undo() { state.range = before; } });
      setStatus('Playback uses every frame again');
      return;
    }
    if (b == null) {
      const n = await askText(`Play from frame ${a + 1} to frame…`, String(Math.max(a + 1, state.frameCount)), 'Playback will loop over just these frames. Tip: select several frames, then right-click → Play only these frames.');
      if (n == null) return;
      b = Math.round(+n) - 1;
      if (!Number.isFinite(b) || b < a) { setStatus('That frame is before the first one'); return; }
    }
    const before = state.range, after = { a, b: Math.max(a, b) };
    commit({ label: 'Set play range', do() { state.range = after; }, undo() { state.range = before; } });
    setStatus(`Playback now loops over frames ${after.a + 1}–${after.b + 1}`);
  }

  // A small text box (window.prompt does not work in the desktop app). Resolves to the text, or
  // null when cancelled.
  let askDone = null;
  function askText(title, value = '', hint = '') {
    const dlg = $('askDialog'), inp = $('askInput');
    if (askDone) askDone(null);
    $('askTitle').textContent = title;
    $('askHint').textContent = hint;
    $('askHint').hidden = !hint;
    inp.value = value;
    return new Promise(res => {
      askDone = v => { askDone = null; res(v); };
      dlg.showModal();
      inp.focus();
      inp.select();
    });
  }
  // answered by a button, Enter, or Esc / closing the box
  function endAsk(ok) {
    const v = $('askInput').value, done = askDone;
    if ($('askDialog').open) $('askDialog').close(ok ? 'ok' : 'cancel');
    if (done) done(ok ? v : null);
  }
  $('askDialog').querySelector('form').addEventListener('submit', e => { e.preventDefault(); endAsk(!!e.submitter && e.submitter.value === 'ok'); });
  $('askInput').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); endAsk(true); } });
  $('askDialog').addEventListener('close', () => { if (askDone) askDone(null); });

  // Duplicate the current layer (a folder: with everything in it), above it.
  function cloneLayer(l, name) {
    const n = makeLayer(name || l.name);
    n.type = l.type || 'normal';
    n.visible = l.visible;
    if (l.vector) n.vector = true;
    if (l.type === 'folder') n.open = l.open;
    if (l.tail != null) n.tail = l.tail;
    if (l.bk) n.bk = l.bk;
    if (l.color) n.color = l.color;
    if (l.outline) n.outline = true;
    if (l.see) n.see = l.see;
    if (l.rowH) n.rowH = l.rowH;
    if (l.ref) { n.ref = true; n.refAlpha = l.refAlpha; }
    const map = new Map();
    n.cels = l.cels.map(c => { if (!c) return null; if (!map.has(c)) map.set(c, copyCanvas(c)); return map.get(c); });
    n.tweens = l.tweens.map(t => cloneTween(t, 0));
    if (l.inst) {
      n.inst = { ...l.inst, path: l.inst.path, fx: l.inst.fx ? { ...l.inst.fx } : undefined, keys: l.inst.keys.map(k => ({ ...k })), pivot: l.inst.pivot && l.inst.pivot.slice(), limit: l.inst.limit && l.inst.limit.slice(), base: l.inst.base && l.inst.base.slice() };
    }
    if (l.skin) {
      n.skin = { rest: cloneVec(l.skin.rest), joints: l.skin.joints.map(j => ({ ...j, limit: j.limit ? j.limit.slice() : undefined })), poses: l.skin.poses.map(k => ({ ...k, rot: k.rot.slice() })) };
    }
    return n;
  }
  function duplicateLayer() {
    const l = curLayer();
    if (!l) return;
    const inside = x => { for (let p = x; p; p = p.folder) if (p === l) return true; return false; };
    const group = state.layers.filter(inside); // in list order: a folder comes after its layers
    const copies = group.map(x => cloneLayer(x, x === l ? `${l.name} copy` : x.name));
    layerEdit(l.type === 'folder' ? 'Duplicate folder' : 'Duplicate layer', () => {
      const at = state.layers.indexOf(l) + 1;
      state.layers.splice(at, 0, ...copies);
      copies.forEach((c, k) => {
        const src = group[k], fi = group.indexOf(src.folder);
        c.folder = src === l ? l.folder || null : fi >= 0 ? copies[fi] : null;
      });
      state.layer = at + copies.length - 1;
    });
    setStatus(`Made "${copies[copies.length - 1].name}"`);
  }

  function menuAway(e) { if (!e.target.closest('#frameMenu')) closeFrameMenu(); }
  function closeFrameMenu() {
    const m = $('frameMenu');
    if (m) m.remove();
    document.removeEventListener('pointerdown', menuAway, true);
  }

  tlGrid.addEventListener('click', e => {
    const c = e.target.closest('.cell');
    if (!c || c.dataset.l !== undefined) return;
    stopPlay();
    state.frame = +c.dataset.f;
    if (c.dataset.s !== undefined) selSound = state.sounds[+c.dataset.s] || null;
    else if (c.dataset.l !== undefined) state.layer = +c.dataset.l;
    refresh();
    scrubAudio(state.frame);
  });
  // the label a frame of the label row belongs to (the last one at or before it)
  const labelOver = f => labelsOf().filter(x => x.f <= f).sort((a, b) => b.f - a.f)[0] || null;
  tlGrid.addEventListener('dblclick', e => {
    const c = e.target.closest('.cell[data-lab]');
    if (!c) return;
    const x = labelOver(+c.dataset.f);
    editLabel(x ? x.f : +c.dataset.f);
  });
  tlGrid.addEventListener('contextmenu', e => {
    const c = e.target.closest('.cell[data-lab]');
    if (!c) return;
    e.preventDefault();
    stopPlay();
    const f = +c.dataset.f, x = labelOver(f);
    state.frame = f;
    refresh();
    showMenu(e.clientX, e.clientY, [
      [labelAt(f) ? 'Change label…' : 'Add label here…', '', () => editLabel(f), !editing],
      [labelAt(f) && labelAt(f).stop ? 'Remove stop' : 'Stop here (web page)', '', () => toggleStop(f), !editing],
      ...(x && x.f !== f ? [[`Change "${x.name}"…`, '', () => editLabel(x.f), true]] : []),
      ...(x ? [[`Remove "${x.name}"`, '', () => removeLabel(x.f), true]] : []),
    ]);
  });

  // Drag a sound clip sideways to change the frame it starts on.
  tlGrid.addEventListener('pointerdown', e => {
    const clip = e.target.closest('.clip');
    if (!clip) return;
    e.preventDefault();
    stopPlay();
    const s = state.sounds[+clip.dataset.s];
    if (!s) return;
    if (selSound !== s) { selSound = s; updateSoundPanel(); }
    tlGrid.querySelectorAll('.clip.sel').forEach(el => el.classList.remove('sel'));
    clip.classList.add('sel');
    const x0 = e.clientX, start0 = s.start;
    try { clip.setPointerCapture(e.pointerId); } catch (err) { /* keep dragging without capture */ }
    const move = ev => {
      const ns = Math.max(0, start0 + Math.round((ev.clientX - x0) / (FW * uiScale)));
      if (ns !== s.start) { s.start = ns; clip.style.left = ns * FW + 'px'; setStatus(`Sound starts at frame ${ns + 1}`); }
    };
    const up = () => {
      clip.removeEventListener('pointermove', move);
      clip.removeEventListener('pointerup', up);
      clip.removeEventListener('pointercancel', up);
      const after = s.start;
      s.start = start0;
      if (after !== start0) setSoundStart(s, after);
      else refresh();
    };
    clip.addEventListener('pointermove', move);
    clip.addEventListener('pointerup', up);
    clip.addEventListener('pointercancel', up);
  });

  // Drag along the frame numbers to scrub.
  let scrubbing = false;
  function scrubTo(e) {
    const el = document.elementFromPoint(e.clientX, tlHeader.getBoundingClientRect().top + 5);
    if (el && el.parentElement === tlHeader && el.dataset.f !== undefined) {
      const f = +el.dataset.f;
      if (f !== state.frame) { state.frame = f; refresh(); scrubAudio(f); }
    }
  }
  tlHeader.addEventListener('pointerdown', e => { stopPlay(); scrubbing = true; try { tlHeader.setPointerCapture(e.pointerId); } catch (err) { /* keep scrubbing without capture */ } scrubTo(e); });
  tlHeader.addEventListener('pointermove', e => { if (scrubbing) scrubTo(e); });
  tlHeader.addEventListener('pointerup', () => { scrubbing = false; });
  tlScroll.addEventListener('scroll', () => { tlLayers.scrollTop = tlScroll.scrollTop; placeOnion(); });

  // Onion-skin range on the frame numbers: drag the left handle for more or fewer frames before,
  // the right one for frames after (like dragging the ends of a bracket).
  function placeOnion() {
    const bar = $('tlOnion');
    bar.hidden = !(state.onion || state.editMulti) || state.playing;
    if (bar.hidden) return;
    const a = Math.max(0, state.frame - onionSet.before), b = state.frame + onionSet.after;
    bar.style.left = a * FW + 'px';
    bar.style.width = (b - a + 1) * FW + 'px';
    bar.style.top = tlScroll.scrollTop + 'px';
    $('onKnobB').style.display = onionSet.before > 0 || state.frame > 0 ? '' : '';
  }
  let onionDrag = null;
  ['onKnobB', 'onKnobA'].forEach(id => {
    const k = $(id);
    k.addEventListener('pointerdown', e => {
      e.preventDefault(); e.stopPropagation();
      onionDrag = { side: id === 'onKnobB' ? 'before' : 'after' };
      try { k.setPointerCapture(e.pointerId); } catch (err) { /* keep dragging without capture */ }
    });
    k.addEventListener('pointermove', e => {
      if (!onionDrag) return;
      const R = tlScroll.getBoundingClientRect(), fi = Math.floor((e.clientX - R.left + tlScroll.scrollLeft) / FW);
      const v = Math.max(0, Math.min(30, onionDrag.side === 'before' ? state.frame - fi : fi - state.frame));
      if (v !== onionSet[onionDrag.side]) {
        onionSet[onionDrag.side] = v;
        setStatus(`Onion skin: ${onionSet.before} frame${onionSet.before === 1 ? '' : 's'} before, ${onionSet.after} after`);
        refresh();
      }
    });
    const end = () => { if (!onionDrag) return; onionDrag = null; saveTlPrefs(); if (typeof showOnionUI === 'function') showOnionUI(); };
    k.addEventListener('pointerup', end);
    k.addEventListener('pointercancel', end);
    k.addEventListener('dblclick', e => { e.stopPropagation(); onionSet[id === 'onKnobB' ? 'before' : 'after'] = 1; saveTlPrefs(); refresh(); });
  });
  // the frame and time boxes: type a frame or a time to go there; the arrow keys and the wheel step
  $('tlInfo').title = 'How many frames there are, the frame label you are in, and the play range';
  $('editMulti').addEventListener('change', () => {
    state.editMulti = $('editMulti').checked;
    refresh();
    setStatus(state.editMulti ? `Edit multiple frames: frames ${Math.max(1, state.frame + 1 - onionSet.before)}–${state.frame + 1 + onionSet.after} are shown fully; the Move tool moves the drawings on all of them. Drag the ends of the band to change the range.` : 'Editing one frame again');
  });
  function goFrame(f) {
    if (!Number.isFinite(f)) { timelineTail(false); return; }
    stopPlay();
    state.frame = Math.max(0, Math.min(state.frameCount - 1, Math.round(f)));
    refresh();
  }
  $('tlFrameNum').addEventListener('change', () => goFrame(+$('tlFrameNum').value - 1));
  $('tlTime').addEventListener('change', () => { const t = parseFloat($('tlTime').value.replace(',', '.')); goFrame(Number.isFinite(t) ? t * state.fps : NaN); $('tlTime').blur(); });
  ['tlFrameNum', 'tlTime'].forEach(id => $(id).addEventListener('keydown', e => {
    e.stopPropagation();
    if (e.key === 'Enter') { e.preventDefault(); $(id).dispatchEvent(new Event('change')); $(id).blur(); }
    if (e.key === 'Escape') { $(id).blur(); timelineTail(false); }
  }));
  $('tlTime').addEventListener('focus', () => $('tlTime').select());
  // the headings over the layer column: change every layer at once
  $('lhEye').onclick = () => { const all = state.layers.every(l => l.visible); state.layers.forEach(l => { l.visible = !all; }); markDirty(); refresh(); setStatus(all ? 'Every layer hidden' : 'Every layer shown'); };
  $('lhLock').onclick = () => { const all = state.layers.every(l => l.locked); state.layers.forEach(l => { l.locked = !all; }); markDirty(); refresh(); setStatus(all ? 'Every layer unlocked' : 'Every layer locked'); };
  $('lhColor').onclick = () => { const all = state.layers.filter(l => l.type !== 'folder').every(l => l.outline); state.layers.forEach(l => { if (l.type !== 'folder') { if (all) delete l.outline; else l.outline = true; } }); markDirty(); refresh(); };

  // ---------- UI refresh ----------
  function refresh() {
    schedulePack();
    if (simpleOn) queueSimple(); // Simple mode: its frame strip and layers follow // big projects: pack drawings not used for a while, once things are quiet
    // A floating selection belongs to one layer and frame: leaving them puts it down.
    if (sel && !state.layers.includes(sel.layer)) { sel = null; selDrag = null; } // its project is gone
    if (sel && (sel.frame !== state.frame || sel.layer !== state.layers[state.layer])) {
      dropSelection();
      return;
    }
    if (pen && (pen.frame !== state.frame || pen.layer !== state.layers[state.layer])) {
      const f = state.frame, li = state.layer;
      finishPen(false);
      state.frame = f; state.layer = li;
    }
    state.frame = Math.max(0, Math.min(state.frame, state.frameCount - 1 + (tlSel ? 400 : 0)));
    state.layer = Math.max(0, Math.min(state.layer, state.layers.length - 1));
    if (paintMask && (paintMask.layer !== curLayer() || paintMask.frame !== state.frame)) paintMask = null;
    render();
    renderTimeline();
    placeOnion();
    updateDocPanel();
    updateXfPanel();
    if (!statusTimer) $('status').textContent = defaultStatus();
    updateCamPanel();
    updateInstPanel();
    if (!state.playing) renderLibrary();
    $('btnUndo').disabled = !undoStack.length;
    $('btnRedo').disabled = !redoStack.length;
    renderHistory();
    renderScenes();
    $('btnDelFrame').disabled = state.frameCount <= 1;
    $('btnDelLayer').disabled = !isFolder(curLayer()) && state.layers.filter(l => !isFolder(l)).length <= 1;
    $('btnLayerUp').disabled = state.layer >= state.layers.length - 1;
    $('btnLayerDown').disabled = state.layer <= 0;
    $('btnTween').disabled = !!tweenAt(curLayer(), state.frame);
    $('btnShapeTween').disabled = !isVector(curLayer()) || !!tweenAt(curLayer(), state.frame);
    updateTweenPanel();
    updateShapePanel();
    updateVecPanel();
    updateSkinPanel();
    updateSoundPanel();
    updateSelPanel();
    $('btnPlay').textContent = state.playing ? '⏸' : '▶';
    $('zoomVal').textContent = Math.round(state.zoom * 100) + '%';
    updateTitle();
  }

  function updateTitle() {
    const file = projectFile ? projectFile.name.replace(/\.ffa$/i, '') : '';
    document.title = `${dirty ? '• ' : ''}${file ? file + ' · ' : ''}Animation: frame ${state.frame + 1}/${state.frameCount}`;
    if (desk && (deskState.dirty !== dirty || deskState.title !== document.title)) {
      deskState = { dirty, title: document.title };
      desk.setState(deskState);
    }
  }

  let statusTimer = null;
  const defaultStatus = () => `${scenes.length > 1 ? `${scenes[sceneIdx].name} · ` : ''}Frame ${state.frame + 1} of ${state.frameCount} · ${curLayer() ? curLayer().name : ''} · ${state.w}×${state.h} · ${state.fps} fps`;
  function setStatus(msg) {
    $('status').textContent = msg;
    clearTimeout(statusTimer);
    statusTimer = setTimeout(() => { statusTimer = null; $('status').textContent = defaultStatus(); }, 2500);
  }

  // ---------- Zoom ----------
  let viewRot = 0; // the view's turn in degrees (the drawing doesn't change)
  function applyZoom() {
    const wrap = $('stageWrap');
    wrap.style.transform = viewRot ? `rotate(${viewRot}deg)` : '';
    if (viewRot) { // room for the turned corners, so it can all be scrolled to
      const a = viewRot * Math.PI / 180, c = Math.abs(Math.cos(a)), sn = Math.abs(Math.sin(a)), W = state.w * state.zoom, H = state.h * state.zoom;
      wrap.style.margin = `${24 + Math.max(0, (W * sn + H * c - H) / 2)}px ${24 + Math.max(0, (W * c + H * sn - W) / 2)}px`;
    } else wrap.style.margin = '';
    $('viewRotVal').textContent = viewRot + '°';
    const w = Math.round(state.w * state.zoom) + 'px', h = Math.round(state.h * state.zoom) + 'px';
    stage.style.width = overlay.style.width = w;
    stage.style.height = overlay.style.height = h;
    $('zoomVal').textContent = Math.round(state.zoom * 100) + '%';
  }
  function setZoom(z) {
    state.zoom = Math.max(0.1, Math.min(8, z));
    applyZoom();
    if (textEdit) styleTextBox();
  }
  // Zoom keeping the stage point under (cx, cy) on screen where it is
  function zoomAt(z, cx, cy) {
    const area = $('stageArea'), p = toCanvas({ clientX: cx, clientY: cy });
    setZoom(z);
    const q = clientOf(p.x, p.y);
    area.scrollLeft += q.x - cx;
    area.scrollTop += q.y - cy;
    refresh();
  }
  // Zoom so a box of the stage fills the window, centred
  function zoomToBox(x0, y0, x1, y1) {
    const area = $('stageArea'), w = Math.max(1, x1 - x0), h = Math.max(1, y1 - y0);
    setZoom(Math.min((area.clientWidth - 48) / w, (area.clientHeight - 48) / h));
    const A = area.getBoundingClientRect(), q = clientOf((x0 + x1) / 2, (y0 + y1) / 2);
    area.scrollLeft += q.x - (A.left + A.width / 2);
    area.scrollTop += q.y - (A.top + A.height / 2);
    refresh();
  }
  // Finger drawing (Preferences): 'auto' draws with a finger until a stylus is used, then a finger moves
  // the view (so a resting hand doesn't draw); 'on' always draws; 'off' never does.
  var stylusSeen = false;
  const fingerMovesView = () => (prefs.finger === 'off' || (prefs.finger !== 'on' && stylusSeen));
  // A short message over the canvas (what a finger tap undid or redid), gone after a moment
  let toastTimer = 0;
  function toast(text) {
    let t = $('ffToast');
    if (!t) { t = document.createElement('div'); t.id = 'ffToast'; t.className = 'ff-toast'; t.setAttribute('role', 'status'); t.setAttribute('aria-live', 'polite'); document.body.appendChild(t); }
    t.textContent = text;
    t.classList.remove('show'); void t.offsetWidth; t.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 1300);
  }
  // Touch: two fingers on the canvas pinch to zoom and drag to move the view. If the first finger had
  // already started drawing, that bit is taken back.
  (() => {
    const area = $('stageArea'), touches = new Map();
    let gesture = null, undoMark = 0, cancelling = false, tap = null, panning = null;
    area.addEventListener('pointerdown', e => { if (e.pointerType === 'pen') stylusSeen = true; }, true); // tap: a quick touch with 2 or 3 fingers (undo / redo)
    const pts = () => [...touches.values()];
    const dist = () => { const [a, b] = pts(); return Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)); };
    const mid = () => { const [a, b] = pts(); return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; };
    area.addEventListener('pointerdown', e => {
      if (e.pointerType !== 'touch') return;
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (touches.size === 1 && fingerMovesView() && !(e.target.closest && e.target.closest('#ssRail, .ss-pop'))) { // palm rejection: a finger moves the view, the stylus draws
        e.stopPropagation(); e.preventDefault();
        panning = { x: e.clientX, y: e.clientY, sl: area.scrollLeft, st: area.scrollTop };
        tap = { t: performance.now(), n: 1, start: new Map([[e.pointerId, { x: e.clientX, y: e.clientY }]]), moved: false };
        undoMark = undoStack.length;
        return;
      }
      if (touches.size === 1) { undoMark = undoStack.length; tap = { t: performance.now(), n: 1, start: new Map([[e.pointerId, { x: e.clientX, y: e.clientY }]]), moved: false }; return; }
      if (tap) { tap.n = Math.max(tap.n, touches.size); tap.start.set(e.pointerId, { x: e.clientX, y: e.clientY }); }
      e.stopPropagation(); e.preventDefault();
      if (gesture || touches.size !== 2) return;
      if (panning) { // no line was started; the view goes back to where it was before the first finger moved it, if this turns out to be a tap
        if (tap) tap.view = { z: state.zoom, sl: panning.sl, st: panning.st };
        panning = null; gesture = { d0: dist(), z0: state.zoom, m: mid() }; return;
      }
      const first = [...touches.keys()][0], keepRedo = redoStack.slice(); // the bit of line taken back must not clear what Redo can bring back
      cancelling = true; // ends the first finger's stroke; this finger is still down
      try { stage.dispatchEvent(new PointerEvent('pointercancel', { pointerId: first, pointerType: 'touch', bubbles: true })); } finally { cancelling = false; }
      let took = false;
      while (undoStack.length > undoMark) { undoStack.pop().undo(); took = true; }
      redoStack = keepRedo;
      if (took) refresh();
      gesture = { d0: dist(), z0: state.zoom, m: mid() };
      if (tap) tap.view = { z: state.zoom, sl: area.scrollLeft, st: area.scrollTop };
    }, true);
    area.addEventListener('pointermove', e => {
      if (e.pointerType !== 'touch' || !touches.has(e.pointerId)) return;
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (tap && !tap.moved) { const s0 = tap.start.get(e.pointerId); if (s0 && Math.hypot(e.clientX - s0.x, e.clientY - s0.y) > 24) tap.moved = true; } // fingers wobble a little in a tap
      if (panning && !gesture && touches.size === 1) { e.stopPropagation(); e.preventDefault(); area.scrollLeft = panning.sl - (e.clientX - panning.x); area.scrollTop = panning.st - (e.clientY - panning.y); return; }
      if (!gesture) return;
      e.stopPropagation(); e.preventDefault();
      if (touches.size < 2) return;
      const m = mid();
      area.scrollLeft -= m.x - gesture.m.x; area.scrollTop -= m.y - gesture.m.y;
      zoomAt(gesture.z0 * dist() / gesture.d0, m.x, m.y);
      gesture.m = m;
    }, true);
    const up = e => {
      if (e.pointerType !== 'touch' || cancelling) return;
      touches.delete(e.pointerId);
      if (gesture || panning) { e.stopPropagation(); if (!touches.size) { gesture = null; panning = null; } }
      if (!touches.size && tap) { // all fingers up: a quick tap with two fingers undoes, with three redoes
        const t = tap; tap = null;
        if (!t.moved && t.n >= 2 && performance.now() - t.t < 450) {
          if (t.view) { if (Math.abs(state.zoom - t.view.z) > 1e-6) setZoom(t.view.z); area.scrollLeft = t.view.sl; area.scrollTop = t.view.st; } // a tap doesn't zoom or move the view
          if (t.n === 2) { const a = undoStack[undoStack.length - 1]; undo(); toast(a ? `↶  Undo: ${a.label}` : 'Nothing to undo'); }
          else { const a = redoStack[redoStack.length - 1]; redo(); toast(a ? `↷  Redo: ${a.label}` : 'Nothing to redo'); }
        }
      }
    };
    area.addEventListener('pointerup', up, true);
    area.addEventListener('pointercancel', up, true);
  })();
  function setViewRot(deg) {
    viewRot = ((Math.round(deg) % 360) + 540) % 360 - 180;
    if (viewRot === -180) viewRot = 180;
    applyZoom();
    if (textEdit) styleTextBox();
    refresh();
    setStatus(viewRot ? `View turned ${viewRot}°. Only the view: the drawing and the export stay straight. Alt+0 sets it straight.` : 'View straight');
  }
  $('btnRotL').onclick = () => setViewRot(viewRot - 15);
  $('btnRotR').onclick = () => setViewRot(viewRot + 15);
  $('viewRotVal').onclick = () => setViewRot(0);
  function zoomFit() {
    const area = $('stageArea');
    const z = Math.min((area.clientWidth - 48) / state.w, (area.clientHeight - 48) / state.h);
    setZoom(Math.max(0.1, Math.min(1, z)));
  }

  // ---------- Panels: tools (left), properties dock (right), timeline (bottom) ----------
  // Each one resizes by dragging its inner edge (double-click the edge for the normal size) and
  // hides: Shift+F2 tools, F2 timeline, F4 properties, Shift+F4 all of them. Panels in the dock
  // fold at their titles. Sizes, folds and hidden panels are remembered in this browser.
  const DOCK_KEY = 'freeframe-dock';
  const dockPrefs = (() => { try { return JSON.parse(localStorage.getItem(DOCK_KEY)) || {}; } catch (err) { return {}; } })();
  const saveDock = () => { try { localStorage.setItem(DOCK_KEY, JSON.stringify(dockPrefs)); } catch (err) { /* private mode: not remembered */ } };
  const afterLayout = () => requestAnimationFrame(() => { if (typeof refresh === 'function') refresh(); });
  const PANELS = {
    tools: { el: 'toolsWrap', show: 'toolsShow', toggle: 'vtTools', handle: 'toolsResize', css: '--tools-w', axis: 'x', sign: 1, min: 52, def: 112,
      max: () => Math.max(52, Math.min(600, window.innerWidth - 360)), sizeKey: 'tw', hideKey: 'toolsHidden' },
    dock: { el: 'dock', show: 'dockShow', toggle: 'vtProps', handle: 'dockResize', css: '--dock-w', axis: 'x', sign: -1, min: 150, def: 264,
      max: () => Math.max(150, Math.min(700, window.innerWidth - 360)), sizeKey: 'w', hideKey: 'hidden' },
    timeline: { el: 'timelinePanel', show: 'tlShow', toggle: 'vtTimeline', handle: 'tlResize', css: '--tl-h', axis: 'y', sign: -1, min: 0, def: 130,
      max: () => Math.max(0, window.innerHeight - 220), sizeKey: 'th', hideKey: 'tlHidden', target: () => document.documentElement },
  };
  function setPanelSize(name, v, keep = true) {
    const P = PANELS[name];
    v = Math.round(Math.max(P.min, Math.min(P.max(), v)));
    (P.target ? P.target() : $(P.el)).style.setProperty(P.css, v + 'px');
    if (keep) { dockPrefs[P.sizeKey] = v; saveDock(); }
    return v;
  }
  function panelSize(name) {
    const P = PANELS[name];
    if (name === 'timeline') return document.querySelector('.tl-body').getBoundingClientRect().height / uiScale;
    return $(P.el).getBoundingClientRect().width / uiScale;
  }
  var toolSet = null; // the Properties panel shows one tool's settings: { opened: it was closed before }
  function togglePanel(name, show) {
    if (name === 'dock' && toolSet && !(show === undefined ? !dockOpen() : show)) clearToolPanels();
    if (simpleOn && name === 'dock') { // Simple mode: the full Properties panel slides over the canvas; ⟩ and F4 close it again
      const open = show === undefined ? !document.body.classList.contains('ss-more') : !!show;
      document.body.classList.toggle('ss-more', open);
      if (open) { $('dock').hidden = false; if ($('ssProps')) $('ssProps').hidden = true; }
      afterLayout();
      return;
    }
    const P = PANELS[name], el = $(P.el);
    const hide = show === undefined ? !el.hidden : !show;
    el.hidden = hide;
    $(P.show).hidden = !hide;
    $(P.toggle).classList.toggle('on', !hide);
    dockPrefs[P.hideKey] = hide; saveDock();
    afterLayout();
  }
  const toggleDock = show => togglePanel('dock', show);
  function toggleAllPanels() { // all hidden → show all; otherwise hide all
    const anyShown = Object.values(PANELS).some(P => !$(P.el).hidden);
    Object.keys(PANELS).forEach(n => togglePanel(n, !anyShown));
  }
  // On a narrow screen (a phone) the Properties panel slides over the stage: it starts hidden there.
  const narrow = window.matchMedia && window.matchMedia('(max-width: 900px)').matches;
  if (narrow && dockPrefs.hidden == null) dockPrefs.hidden = true;
  if (narrow && dockPrefs.tw == null) dockPrefs.tw = 64; // one column of tools
  Object.entries(PANELS).forEach(([name, P]) => {
    if (dockPrefs[P.sizeKey] != null && !(narrow && name === 'dock')) setPanelSize(name, dockPrefs[P.sizeKey], false);
    if (dockPrefs[P.hideKey]) { $(P.el).hidden = true; $(P.show).hidden = false; $(P.toggle).classList.remove('on'); }
    $(P.show).onclick = () => togglePanel(name, true);
    $(P.toggle).onclick = () => togglePanel(name);
    const h = $(P.handle);
    let drag = null;
    h.addEventListener('pointerdown', e => {
      drag = { at: P.axis === 'x' ? e.clientX : e.clientY, size: panelSize(name) };
      $(P.el).classList.add('resizing');
      try { h.setPointerCapture(e.pointerId); } catch (err) { /* keep dragging without capture */ }
      e.preventDefault();
    });
    h.addEventListener('pointermove', e => {
      if (!drag) return;
      const d = (P.axis === 'x' ? e.clientX : e.clientY) - drag.at;
      setPanelSize(name, drag.size + d * P.sign / uiScale, false);
    });
    const end = () => {
      if (!drag) return;
      drag = null;
      $(P.el).classList.remove('resizing');
      setPanelSize(name, panelSize(name));
      afterLayout();
    };
    h.addEventListener('pointerup', end);
    h.addEventListener('pointercancel', end);
    h.addEventListener('dblclick', () => { setPanelSize(name, P.def); afterLayout(); });
  });
  window.addEventListener('resize', () => Object.entries(PANELS).forEach(([name, P]) => { if (dockPrefs[P.sizeKey] != null) setPanelSize(name, dockPrefs[P.sizeKey], false); }));
  $('toolsHide').onclick = () => togglePanel('tools', false);
  $('dockHide').onclick = () => toggleDock(false);
  function setFolded(panel, folded) {
    panel.classList.toggle('folded', folded);
    dockPrefs.folded = dockPrefs.folded || {};
    if (folded) dockPrefs.folded[panel.id] = 1; else delete dockPrefs.folded[panel.id];
    saveDock();
  }
  $('dockBody').querySelectorAll(':scope > .tween-panel').forEach(panel => {
    const t = panel.querySelector(':scope > .tp-title');
    if (!t) return;
    t.title = 'Click to fold or unfold this panel';
    t.addEventListener('click', () => setFolded(panel, !panel.classList.contains('folded')));
    if (dockPrefs.folded && dockPrefs.folded[panel.id]) panel.classList.add('folded');
  });
  // Workspaces: panel layouts you can switch between (sizes, hidden panels, folded panels).
  const WS_KEY = 'freeframe-workspaces';
  const BUILT_WS = {
    'Standard': { tw: 112, w: 264, th: 130, folded: {} },
    'Drawing: big stage': { tw: 112, w: 264, th: 90, hidden: true, folded: {} },
    'Timing: tall timeline': { tw: 80, w: 230, th: 320, folded: {} },
    'Stage only': { toolsHidden: true, hidden: true, tlHidden: true, folded: {} },
  };
  const userWorkspaces = () => { try { return JSON.parse(localStorage.getItem(WS_KEY)) || {}; } catch (err) { return {}; } };
  function workspaceNow() {
    const o = { folded: { ...(dockPrefs.folded || {}) } };
    Object.entries(PANELS).forEach(([n, P]) => { o[P.sizeKey] = Math.round(panelSize(n)); if ($(P.el).hidden) o[P.hideKey] = true; });
    return o;
  }
  function applyWorkspace(name, ws) {
    Object.entries(PANELS).forEach(([n, P]) => {
      if (ws[P.sizeKey] != null) setPanelSize(n, ws[P.sizeKey]); else setPanelSize(n, P.def);
      togglePanel(n, !ws[P.hideKey]);
    });
    $('dockBody').querySelectorAll(':scope > .tween-panel').forEach(p => setFolded(p, !!(ws.folded && ws.folded[p.id])));
    dockPrefs.ws = name; saveDock();
    afterLayout();
    setStatus(`Workspace: ${name}`);
  }
  async function saveWorkspace() {
    const name = await askText('Workspace name', dockPrefs.ws && !BUILT_WS[dockPrefs.ws] ? dockPrefs.ws : 'My layout', 'Keeps the panel sizes, which panels are shown and which are folded. Switch to it from View ▾.');
    if (name == null || !name.trim()) return;
    const all = userWorkspaces();
    all[name.trim().slice(0, 60)] = workspaceNow();
    try { localStorage.setItem(WS_KEY, JSON.stringify(all)); } catch (err) { /* private mode */ }
    dockPrefs.ws = name.trim(); saveDock();
    setStatus(`Saved the workspace "${name.trim()}"`);
  }
  async function deleteWorkspace() {
    const all = userWorkspaces(), names = Object.keys(all);
    if (!names.length) return;
    const name = await askText('Delete which workspace?', dockPrefs.ws && all[dockPrefs.ws] ? dockPrefs.ws : names[0], `Your workspaces: ${names.join(', ')}`);
    if (name == null || !all[name.trim()]) return;
    delete all[name.trim()];
    try { localStorage.setItem(WS_KEY, JSON.stringify(all)); } catch (err) { /* private mode */ }
    setStatus(`Deleted the workspace "${name.trim()}"`);
  }
  const workspaceItems = () => {
    const mine = userWorkspaces(), on = n => (dockPrefs.ws === n ? '✓ ' : '');
    return [
      ...Object.entries(BUILT_WS).map(([n, ws]) => [on(n) + 'Workspace: ' + n, '', () => applyWorkspace(n, ws), true]),
      ...Object.entries(mine).map(([n, ws]) => [on(n) + 'Workspace: ' + n, '', () => applyWorkspace(n, ws), true]),
      ['Save this layout as a workspace…', '', saveWorkspace, true],
      ['Delete a workspace…', '', deleteWorkspace, Object.keys(mine).length > 0],
    ];
  };
  // Tabs: Properties (what you are working on), Library, Scenes, History
  function showDockTab(tab) {
    $('dockBody').dataset.show = tab;
    document.querySelectorAll('.dock-tabs [data-tab]').forEach(b => b.setAttribute('aria-selected', String(b.dataset.tab === tab)));
    dockPrefs.tab = tab; saveDock();
    $('dockCollapseAll').hidden = tab !== 'props';
    if (tab === 'lib') renderLibrary();
  }
  document.querySelectorAll('.dock-tabs [data-tab]').forEach(b => { b.onclick = () => showDockTab(b.dataset.tab); });
  showDockTab(['props', 'lib', 'scenes', 'hist'].includes(dockPrefs.tab) ? dockPrefs.tab : 'props');
  $('dockCollapseAll').onclick = () => {
    const panels = [...$('dockBody').querySelectorAll(':scope > .tween-panel')].filter(p => p.querySelector(':scope > .tp-title'));
    const fold = panels.some(p => !p.hidden && !p.classList.contains('folded'));
    panels.forEach(p => setFolded(p, fold));
    $('dockCollapseAll').textContent = fold ? 'Unfold all' : 'Fold all';
  };

  // ---------- Drawing ----------
  // The view can be turned (viewRot, in degrees) without changing the drawing: the stage is
  // rotated on screen, and pointer positions are turned back here.
  function stageFrame() {
    const r = stage.getBoundingClientRect();
    if (!viewRot) return { r, k: r.width / state.w, cos: 1, sin: 0, cx: r.left + r.width / 2, cy: r.top + r.height / 2 };
    const a = viewRot * Math.PI / 180, cos = Math.cos(a), sin = Math.sin(a);
    const k = r.width / (state.w * Math.abs(cos) + state.h * Math.abs(sin));
    return { r, k, cos, sin, cx: r.left + r.width / 2, cy: r.top + r.height / 2 };
  }
  function toCanvas(e) {
    const p = e.pointerType === 'pen' && state.pressure ? Math.max(0.1, e.pressure || 0.5) : 1;
    if (!viewRot) {
      const r = stage.getBoundingClientRect();
      return { x: (e.clientX - r.left) * (state.w / r.width), y: (e.clientY - r.top) * (state.h / r.height), p };
    }
    const F = stageFrame(), dx = e.clientX - F.cx, dy = e.clientY - F.cy;
    return { x: (dx * F.cos + dy * F.sin) / F.k + state.w / 2, y: (-dx * F.sin + dy * F.cos) / F.k + state.h / 2, p };
  }
  // Where a stage point is on screen
  function clientOf(x, y) {
    const F = stageFrame(), lx = (x - state.w / 2) * F.k, ly = (y - state.h / 2) * F.k;
    return { x: F.cx + lx * F.cos - ly * F.sin, y: F.cy + lx * F.sin + ly * F.cos, k: F.k };
  }

  let paintMask = null; // { layer, frame, mask, outline }: brushes and the eraser stay inside this area
  // Paper textures: how much paint each spot of the paper takes (made once, the same every time)
  let texBuf = null;
  const texCache = {};
  function paperTexture(kind) {
    if (texCache[kind]) return texCache[kind];
    const N = 128, c = makeCanvas(N, N), g = c.getContext('2d'), img = g.createImageData(N, N);
    let seed = kind === 'grain' ? 7 : kind === 'spray' ? 99 : 31;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      let a;
      if (kind === 'grain') { const r = rnd(); a = r < 0.25 ? 0.1 : 0.35 + r * 0.65; }
      else if (kind === 'spray') a = rnd() < 0.32 ? 1 : 0;
      else { const wx = (x % 8) < 6, wy = (y % 8) < 6; a = (wx && wy ? 0.95 : wx || wy ? 0.6 : 0.25) * (0.85 + rnd() * 0.15); }
      img.data[(y * N + x) * 4 + 3] = Math.round(a * 255);
    }
    g.putImageData(img, 0, 0);
    texCache[kind] = c;
    return c;
  }
  function mergeStroke(ctx) {
    if (paintMask && stroke && stroke.layer === paintMask.layer && stroke.frame === paintMask.frame) {
      strokeCtx.save();
      strokeCtx.globalCompositeOperation = 'destination-in';
      strokeCtx.drawImage(paintMask.mask, 0, 0);
      strokeCtx.restore();
    }
    let src = strokeCanvas;
    if (state.texture !== 'none' && stroke && ['brush', 'pencil', 'deco', 'eraser'].includes(stroke.tool) && !isVector(stroke.layer)) { // through the paper texture
      if (!texBuf || texBuf.width !== strokeCanvas.width || texBuf.height !== strokeCanvas.height) texBuf = makeCanvas(strokeCanvas.width, strokeCanvas.height);
      const tx = texBuf.getContext('2d');
      tx.globalCompositeOperation = 'source-over'; tx.clearRect(0, 0, texBuf.width, texBuf.height); tx.drawImage(strokeCanvas, 0, 0);
      tx.globalCompositeOperation = 'destination-in'; tx.fillStyle = tx.createPattern(paperTexture(state.texture), 'repeat'); tx.fillRect(0, 0, texBuf.width, texBuf.height);
      tx.globalCompositeOperation = 'source-over';
      src = texBuf;
    }
    ctx.globalAlpha = state.alpha;
    ctx.globalCompositeOperation = stroke.tool === 'eraser' ? 'destination-out'
      : state.brushMode === 'behind' ? 'destination-over' : state.brushMode === 'inside' ? 'source-atop' : 'source-over';
    ctx.drawImage(src, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  // The symmetry brush: each mark is drawn again, turned round the middle of the stage (and mirrored)
  function symMatrices() {
    const n = Math.max(1, Math.min(16, state.decoCopies | 0)), cx = state.w / 2, cy = state.h / 2, out = [];
    for (let k = 0; k < n; k++) {
      const a = k / n * Math.PI * 2, co = Math.cos(a), si = Math.sin(a);
      out.push([co, si, -si, co, cx - co * cx + si * cy, cy - si * cx - co * cy]);
      if (state.decoMirror) out.push([-co, -si, -si, co, cx + co * cx + si * cy, cy + si * cx - co * cy]);
    }
    return out;
  }
  function eachSym(fn) {
    if (!(stroke && stroke.tool === 'deco')) { fn(); return; }
    symMatrices().forEach(m => { strokeCtx.save(); strokeCtx.transform(...m); fn(); strokeCtx.restore(); });
  }
  function dot(p) {
    eachSym(() => {
      strokeCtx.fillStyle = state.color;
      if (tipOn()) { stamp(p.x, p.y, state.size * p.p); return; }
      strokeCtx.beginPath();
      strokeCtx.arc(p.x, p.y, Math.max(0.5, state.size * p.p / 2), 0, Math.PI * 2);
      strokeCtx.fill();
    });
  }

  function segment(a, b) {
    if (stroke && stroke.tool === 'deco') { eachSymSeg(a, b); return; }
    plainSegment(a, b);
  }
  function eachSymSeg(a, b) { symMatrices().forEach(m => { strokeCtx.save(); strokeCtx.transform(...m); plainSegment(a, b); strokeCtx.restore(); }); }
  // a flat or oval tip: stamped all along the line, turned by the tip angle
  const tipOn = () => state.tipRound < 0.99 && stroke && ['brush', 'deco'].includes(stroke.tool) && !isVector(stroke.layer);
  function stamp(x, y, w) {
    strokeCtx.beginPath();
    strokeCtx.ellipse(x, y, Math.max(0.5, w / 2), Math.max(0.5, w / 2 * state.tipRound), state.tipAngle * Math.PI / 180, 0, Math.PI * 2);
    strokeCtx.fill();
  }
  function plainSegment(a, b) {
    if (tipOn()) {
      strokeCtx.fillStyle = state.color;
      const L = Math.hypot(b.x - a.x, b.y - a.y), w0 = state.size * a.p, w1 = state.size * b.p;
      const step = Math.max(0.5, Math.min(w0, w1) * state.tipRound * 0.3), n = Math.max(1, Math.ceil(L / step));
      for (let i = 1; i <= n; i++) { const t = i / n; stamp(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, w0 + (w1 - w0) * t); }
      return;
    }
    strokeCtx.strokeStyle = state.color;
    strokeCtx.lineCap = 'round';
    strokeCtx.lineJoin = 'round';
    strokeCtx.lineWidth = Math.max(1, state.size * (a.p + b.p) / 2);
    strokeCtx.beginPath();
    strokeCtx.moveTo(a.x, a.y);
    strokeCtx.lineTo(b.x, b.y);
    strokeCtx.stroke();
  }

  function shape(a, b, shift) {
    strokeCtx.clearRect(0, 0, state.w, state.h);
    if (stroke.tool === 'poly' || (stroke.tool === 'rect' && state.cornerR > 0.5)) {
      const sh = makeShape(stroke.tool, a, b, shift);
      sh.alpha = 1; // the stroke canvas is merged at the brush opacity
      drawShapes(strokeCtx, [sh]);
      return;
    }
    let dx = b.x - a.x, dy = b.y - a.y;
    if (shift) {
      if (stroke.tool === 'line') {
        const ang = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
        const len = Math.hypot(dx, dy);
        dx = Math.cos(ang) * len; dy = Math.sin(ang) * len;
      } else {
        const m = Math.max(Math.abs(dx), Math.abs(dy));
        dx = Math.sign(dx || 1) * m; dy = Math.sign(dy || 1) * m;
      }
    }
    strokeCtx.strokeStyle = strokeCtx.fillStyle = state.color;
    strokeCtx.lineWidth = state.size;
    strokeCtx.lineCap = state.cap;
    strokeCtx.lineJoin = state.join;
    strokeCtx.beginPath();
    if (stroke.tool === 'line') {
      strokeCtx.moveTo(a.x, a.y);
      strokeCtx.lineTo(a.x + dx, a.y + dy);
      strokeCtx.stroke();
      return;
    }
    if (stroke.tool === 'rect') {
      strokeCtx.rect(Math.min(a.x, a.x + dx), Math.min(a.y, a.y + dy), Math.abs(dx), Math.abs(dy));
    } else {
      strokeCtx.ellipse(a.x + dx / 2, a.y + dy / 2, Math.abs(dx / 2), Math.abs(dy / 2), 0, 0, Math.PI * 2);
    }
    if (state.shapeFill) strokeCtx.fill(); else strokeCtx.stroke();
  }

  function hexToRgb(hex) {
    const n = parseInt(hex.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  // Fill with gap closing: pixels near a line (closer than r) count as walls, so a gap narrower
  // than 2r stops the fill; the filled area then grows back up to the lines.
  function gapFill(W, H, x, y, r, open) {
    const N = W * H, dist = new Uint8Array(N).fill(255), q = new Int32Array(N);
    let qh = 0, qt = 0;
    for (let p = 0; p < N; p++) if (!open(p)) { dist[p] = 0; q[qt++] = p; }
    while (qh < qt) { // distance to the nearest line, up to r (8 neighbours)
      const p = q[qh++], d = dist[p];
      if (d >= r) continue;
      const px = p % W, py = (p - px) / W;
      for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
        const nx = px + ox, ny = py + oy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const n = ny * W + nx;
        if (dist[n] > d + 1) { dist[n] = d + 1; q[qt++] = n; }
      }
    }
    const start = y * W + x;
    if (dist[start] <= r) return null; // clicked right next to a line: fill normally
    const seen = new Uint8Array(N), filled = [];
    qh = qt = 0; q[qt++] = start; seen[start] = 1;
    while (qh < qt) { // the area away from the lines
      const p = q[qh++];
      filled.push(p);
      const px = p % W;
      for (const n of [px > 0 ? p - 1 : -1, px < W - 1 ? p + 1 : -1, p >= W ? p - W : -1, p < N - W ? p + W : -1]) {
        if (n < 0 || seen[n] || dist[n] <= r) continue;
        seen[n] = 1; q[qt++] = n;
      }
    }
    // grow back into the strip next to the lines (r + 1 steps, open pixels only)
    let front = filled.slice();
    for (let k = 0; k <= r && front.length; k++) {
      const next = [];
      for (const p of front) {
        const px = p % W;
        for (const n of [px > 0 ? p - 1 : -1, px < W - 1 ? p + 1 : -1, p >= W ? p - W : -1, p < N - W ? p + W : -1]) {
          if (n < 0 || seen[n] || !open(n)) continue;
          seen[n] = 1; next.push(n); filled.push(n);
        }
      }
      front = next;
    }
    return { seen, filled };
  }

  function floodFill(layer, f, x, y) {
    x = Math.floor(x); y = Math.floor(y);
    if (x < 0 || y < 0 || x >= state.w || y >= state.h) return;
    const before = celData(layer, f);
    const cel = getCel(layer, f, true);
    const ctx = cel.getContext('2d');
    const img = ctx.getImageData(0, 0, state.w, state.h);
    const d = img.data, W = state.w, H = state.h;
    const s = (y * W + x) * 4;
    const t = [d[s], d[s + 1], d[s + 2], d[s + 3]];
    const [r, g, b] = hexToRgb(state.color);
    const a = Math.round(state.alpha * 255);
    if (t[0] === r && t[1] === g && t[2] === b && t[3] === a) return;

    const match = i =>
      Math.abs(d[i] - t[0]) <= FILL_TOLERANCE && Math.abs(d[i + 1] - t[1]) <= FILL_TOLERANCE &&
      Math.abs(d[i + 2] - t[2]) <= FILL_TOLERANCE && Math.abs(d[i + 3] - t[3]) <= FILL_TOLERANCE;
    let seen = new Uint8Array(W * H);
    let filled = [];
    const stack = [y * W + x];
    const gap = state.fillGap;
    if (gap > 0) {
      const g = gapFill(W, H, x, y, gap, p => match(p * 4));
      if (g) { seen = g.seen; filled = g.filled; }
    }
    if (!filled.length) while (stack.length) {
      const p = stack.pop();
      if (seen[p]) continue;
      seen[p] = 1;
      if (!match(p * 4)) continue;
      filled.push(p);
      const px = p % W;
      if (px > 0) stack.push(p - 1);
      if (px < W - 1) stack.push(p + 1);
      if (p >= W) stack.push(p - W);
      if (p < W * (H - 1)) stack.push(p + W);
    }
    // Paint the region and grow it by 1px so it tucks under anti-aliased line edges.
    const paint = new Uint8Array(W * H);
    for (const p of filled) {
      paint[p] = 1;
      const px = p % W;
      if (px > 0) paint[p - 1] = 1;
      if (px < W - 1) paint[p + 1] = 1;
      if (p >= W) paint[p - W] = 1;
      if (p < W * (H - 1)) paint[p + W] = 1;
    }
    for (let p = 0; p < paint.length; p++) {
      if (!paint[p]) continue;
      const i = p * 4;
      if (seen[p] && filled.length && match(i)) {
        d[i] = r; d[i + 1] = g; d[i + 2] = b; d[i + 3] = a;
      } else if (d[i + 3] < 255) {
        // edge pixel: put the fill behind the existing semi-transparent line pixel
        const ea = d[i + 3] / 255, fa = a / 255;
        const oa = ea + fa * (1 - ea);
        d[i] = Math.round((d[i] * ea + r * fa * (1 - ea)) / oa);
        d[i + 1] = Math.round((d[i + 1] * ea + g * fa * (1 - ea)) / oa);
        d[i + 2] = Math.round((d[i + 2] * ea + b * fa * (1 - ea)) / oa);
        d[i + 3] = Math.round(oa * 255);
      }
    }
    ctx.putImageData(img, 0, 0);
    commit(celAction('Fill', layer, f, before, isEmpty(cel) ? null : ctx.getImageData(0, 0, state.w, state.h)));
  }

  function pickColor(p) {
    scratchCtx.clearRect(0, 0, state.w, state.h);
    composite(scratchCtx, state.frame);
    const x = Math.max(0, Math.min(state.w - 1, Math.floor(p.x)));
    const y = Math.max(0, Math.min(state.h - 1, Math.floor(p.y)));
    const d = scratchCtx.getImageData(x, y, 1, 1).data;
    setColor('#' + [d[0], d[1], d[2]].map(v => v.toString(16).padStart(2, '0')).join(''));
    setStatus(`Picked ${state.color}`);
  }

  stage.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (viewSet.simpleButtons) { // a button: press it instead of drawing
      const hb = buttonAt(toCanvas(e));
      if (hb) { btnPress = hb; liveBtn = { layer: hb, state: 2 }; btnState = new Map([[hb.inst, 2]]); render(); try { stage.setPointerCapture(e.pointerId); } catch (err) { /* fine */ } return; }
    }
    stopPlay();
    const p = toCanvas(e);
    const tool = state.tool;
    if (tool === 'hand') return;
    if (['move', 'points', 'select'].includes(tool)) {
      const g = guideNear(p);
      if (g) { startGuideDrag(g.axis, g.index, e); return; }
    }
    if (state.frame >= state.frameCount) { setStatus(`Frame ${state.frame + 1} is past the end of the animation. Press F5 to make a layer last until here, or F6/F7 for a keyframe here.`); return; }
    if (startHintDrag(e, p)) return;
    if (tool === 'select') { startSelect(e, p); return; }
    if (tool === 'camera') { startCamDrag(e, p); return; }
    if (tool === 'bone') { startBone(e, p); return; }
    if (tool === 'picker') { pickColor(p); return; }
    const layer = curLayer();
    if (layer.type === 'folder') { setStatus(`"${layer.name}" is a folder. Click a layer inside it to draw.`); return; }
    if (!shown(layer)) { setStatus(`"${layer.name}" is hidden: show it to draw on it`); return; }
    if (isLocked(layer)) { setStatus(`"${layer.name}" is locked: unlock it to draw on it`); return; }
    if (layer.inst) {
      if (['move', 'free', 'rot3d', 'move3d'].includes(tool)) { startInstDrag(e, p, layer); if (instDrag && (tool === 'rot3d' || tool === 'move3d')) instDrag.mode = tool; }
      else setStatus(`"${layer.name}" shows the symbol "${layer.inst.sym.name}". Use Move (V) to place it, or double-click it to edit its drawing.`);
      return;
    }
    if (layer.skin) { setStatus('This drawing has bones: pose it with the Bone tool (K). To change the drawing itself, click Remove bones in the Bones panel.'); return; }
    if (tool === 'move') { startMove(e, p, layer); return; }
    if (tool === 'points') { startPoints(e, p, layer); return; }
    const tw = tweenAt(layer, state.frame);
    if (tw && (state.frame !== tw.start || !isIdentity(tw.from))) {
      setStatus(state.frame === tw.start
        ? 'The tween start is transformed. Draw on it after resetting its X, Y, scale, rotation and opacity, or use "Convert to frames".'
        : 'This frame is made by the tween. Paint on the first tween frame (it changes every frame), or use "Convert to frames".');
      return;
    }
    if (tool === 'free') { startFree(e, p, layer); return; }
    if (tool === 'width') { startWidth(e, p, layer); return; }
    if (tool === 'warp') { startWarp(e, p, layer); return; }
    if (tool === 'rot3d' || tool === 'move3d') { setStatus('The 3D tools work on symbol copies: pick a symbol layer'); return; }
    if (tool === 'deco' && state.decoMode !== 'symmetry') { if (isVector(layer) && !vecOf(layer.cels[state.frame])) { setStatus(PAINTED_MSG); return; } noteColor(state.color); decoFill(layer, state.frame, p); return; }
    if (tool === 'gradxf') { startGradXf(e, p, layer); return; }
    if (isVector(layer)) {
      if (tool === 'text') { e.preventDefault(); textDown(e, p, layer); return; }
      if (!vecOf(layer.cels[state.frame])) { setStatus(PAINTED_MSG); return; }
      if (tool === 'fill') { noteColor(state.color); vectorFill(layer, state.frame, p); return; }
      if (tool === 'ink') { noteColor(state.color); inkBottle(layer, state.frame, p); return; }
    }
    if (tool !== 'eraser') noteColor(state.color);
    if (tool === 'fill') { floodFill(layer, state.frame, p.x, p.y); return; }
    if (tool === 'ink') { inkBottle(layer, state.frame, p); return; }
    if (tool === 'text') { e.preventDefault(); textDown(e, p, layer); return; }
    if (tool === 'pen') { penDown(e, snapPoint(p), layer); return; }

    try { stage.setPointerCapture(e.pointerId); } catch (err) { /* keep drawing without capture */ }
    strokeCtx.clearRect(0, 0, state.w, state.h);
    const sp = ['line', 'rect', 'ellipse', 'poly'].includes(tool) ? snapPoint(p) : p;
    stroke = { tool, start: sp, last: p, pts: [p], layer, frame: state.frame, before: isVector(layer) ? null : celData(layer, state.frame) };
    if (tool === 'pencil') stroke.pts[0] = { ...p, p: 1 };
    if (tool === 'brush' || tool === 'eraser' || tool === 'pencil' || tool === 'deco') dot(stroke.pts[0]);
    scheduleRender();
  });

  stage.addEventListener('pointermove', e => {
    lastPointer = toCanvas(e);
    if (viewSet.simpleButtons && !stroke && !instDrag && !vdrag && !moving && !ftDrag) {
      const hb = buttonAt(lastPointer), st2 = hb ? (btnPress === hb ? 2 : 1) : 0;
      if ((liveBtn && liveBtn.layer) !== hb || (liveBtn && liveBtn.state) !== st2) {
        liveBtn = hb ? { layer: hb, state: st2 } : null;
        btnState = liveBtn ? new Map([[hb.inst, st2]]) : null;
        stage.style.cursor = hb ? 'pointer' : '';
        render();
      }
      if (hb || btnPress) return;
    }
    if (viewSet.rulers) drawRulers();
    if (!stroke && !vdrag && !pen && ['move', 'points', 'select'].includes(state.tool) && guideNear(lastPointer)) {
      stage.style.cursor = guideNear(lastPointer).axis === 'x' ? 'col-resize' : 'row-resize';
    }
    if (camDrag) { dragCam(e); return; }
    if (instDrag) { dragInst(e); return; }
    if (pose) { dragPose(e); return; }
    if (hintDrag) { dragHint(e); return; }
    if (boneDrag) { boneDrag.p = lastPointer; drawOverlay(); return; }
    if (skinDrag) { dragSkin(e); return; }
    if (marquee || selDrag) { dragSelect(e); return; }
    if (state.tool === 'select') { if (vdrag) dragPoints(e); else if (ftDrag) dragFree(e); else stage.style.cursor = selCursor(lastPointer); return; }
    if (xform) { dragXform(e); return; }
    if (ftDrag) { dragFree(e); return; }
    if (wDrag) { dragWidth(e); return; }
    if (textDrag) { dragTextObj(e); return; }
    if (warpDrag) { dragWarp(e); return; }
    if (gxDrag) { dragGradXf(e); return; }
    if (moving) { dragMove(e); return; }
    if (vdrag) { dragPoints(e); return; }
    if (state.tool === 'pen') { penMove(e); return; }
    if (state.tool === 'points' && vBoxOn()) {
      const h = hitVBox(lastPointer);
      stage.style.cursor = !h ? 'default' : h.kind === 'rotate' ? 'alias' : h.kind === 'inside' ? 'move' : h.kind === 'corner' ? 'nwse-resize' : h.hx ? 'ew-resize' : 'ns-resize';
    }
    if (state.tool === 'move') {
      const ed = editTarget();
      const mode = ed ? hitXform(ed, lastPointer) : 'move';
      stage.style.cursor = mode === 'rotate' ? 'alias' : mode === 'scale' ? 'nwse-resize' : 'move';
    }
    if (!stroke) { if (state.tool === 'brush' || state.tool === 'eraser') drawOverlay(); return; }
    const events = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
    if (stroke.tool === 'brush' || stroke.tool === 'eraser' || stroke.tool === 'pencil' || stroke.tool === 'deco') {
      // Smoothing: the line follows the pointer a little behind, which evens out shaky hands.
      const k = stroke.tool === 'pencil' ? 0 : state.smoothing;
      for (const ev of (events.length ? events : [e])) {
        const raw = toCanvas(ev);
        if (stroke.tool === 'pencil') raw.p = 1;
        const a = stroke.last;
        const p = k ? { x: a.x + (raw.x - a.x) * (1 - k), y: a.y + (raw.y - a.y) * (1 - k), p: a.p + (raw.p - a.p) * (1 - k) } : raw;
        segment(a, p);
        stroke.last = p;
        stroke.pts.push(p);
        stroke.raw = raw;
      }
    } else {
      stroke.end = snapPoint(toCanvas(e));
      stroke.shift = e.shiftKey;
      shape(stroke.start, stroke.end, e.shiftKey);
    }
    scheduleRender();
  });

  function endStroke() {
    if (!stroke) return;
    // a smoothed line lags behind: finish it where the pointer was lifted
    if (stroke.raw && (stroke.tool === 'brush' || stroke.tool === 'eraser' || stroke.tool === 'pencil' || stroke.tool === 'deco')) { segment(stroke.last, stroke.raw); stroke.pts.push(stroke.raw); }
    if (isVector(stroke.layer)) { endVecStroke(); return; }
    const { layer, frame, before, tool } = stroke;
    if (tool === 'pencil') { // redraw the line the way the pencil mode shapes it
      const sh = makeShape('pencil', stroke.start, stroke.start, false, stroke.pts);
      sh.alpha = 1;
      strokeCtx.clearRect(0, 0, state.w, state.h);
      drawShapes(strokeCtx, [sh]);
    }
    const cel = getCel(layer, frame, true);
    const ctx = cel.getContext('2d');
    mergeStroke(ctx);
    stroke = null;
    strokeCtx.clearRect(0, 0, state.w, state.h);
    const after = isEmpty(cel) ? null : ctx.getImageData(0, 0, state.w, state.h);
    if (!before && !after) { const { bk, tail } = layer; applyCel(layer, frame, null); layer.bk = bk; layer.tail = tail; refresh(); return; }
    const labels = { deco: 'Symmetry brush', pencil: 'Pencil', brush: 'Brush', eraser: 'Erase', line: 'Line', rect: 'Rectangle', ellipse: 'Ellipse', poly: state.polyStar ? 'Star' : 'Polygon' };
    commit(celAction(labels[tool], layer, frame, before, after));
  }
  // Simple buttons: with View → Enable simple buttons, buttons on the stage react to the pointer
  // (over, down) and do their action when clicked, while you work or play.
  let liveBtn = null, btnPress = null, btnHits = null;
  function buttonAt(p) {
    if (!p) return null;
    const key = `${dataSeq}:${state.frame}:${sceneIdx}:${editing ? 1 : 0}`;
    if (!btnHits || btnHits.key !== key) {
      const keep = btnState, list = [];
      state.layers.forEach(l => {
        if (!l.inst || !l.inst.sym || l.inst.sym.type !== 'button' || !shown(l) || state.frame < l.inst.start || state.frame > l.inst.end) return;
        btnState = new Map([[l.inst, 3]]);
        const B = instBox(l, state.frame);
        if (B) list.push([l, B]);
      });
      btnState = keep;
      btnHits = { key, list };
    }
    for (let i = btnHits.list.length - 1; i >= 0; i--) { const [l, B] = btnHits.list[i]; if (p.x >= B.x && p.y >= B.y && p.x < B.x + B.w && p.y < B.y + B.h) return l; }
    return null;
  }
  function runButton(a) {
    if (!a) return;
    const target = t => { if (t == null) return -1; const lab = labelsOf().find(x => x.name === t); if (lab) return lab.f; const n = parseInt(t, 10); return Number.isFinite(n) ? n - 1 : -1; };
    if (a.do === 'play') { if (!state.playing) togglePlay(); }
    else if (a.do === 'stop') stopPlay();
    else if (a.do === 'goPlay' || a.do === 'goStop') {
      const f = target(a.to);
      if (f < 0 || f >= state.frameCount) { setStatus(`The button goes to "${a.to}", which is not a frame label or frame number here`); return; }
      stopPlay(); state.frame = f; refresh();
      if (a.do === 'goPlay') togglePlay();
    } else if (a.do === 'link' && a.url) window.open(a.url, '_blank', 'noopener');
  }
  function endPointer() {
    if (btnPress) {
      const was = btnPress, hb = buttonAt(lastPointer);
      btnPress = null;
      liveBtn = hb ? { layer: hb, state: 1 } : null;
      btnState = liveBtn ? new Map([[hb.inst, 1]]) : null;
      render();
      if (hb === was) runButton(was.inst.action);
      return;
    }
    if (camDrag) endCamDrag();
    else if (instDrag) endInstDrag();
    else if (pose) endPose();
    else if (hintDrag) endHintDrag();
    else if (boneDrag) endBone();
    else if (skinDrag) endSkin();
    else if (marquee || selDrag) endSelect();
    else if (xform) endXform();
    else if (ftDrag) endFree();
    else if (wDrag) endWidth();
    else if (textDrag) endTextDrag();
    else if (warpDrag) endWarp();
    else if (gxDrag) endGradXf();
    else if (moving) endMove();
    else if (vdrag) endPoints();
    else if (pen && pen.dragging) { pen.dragging = null; drawOverlay(); }
    else endStroke();
  }
  stage.addEventListener('pointerup', endPointer);
  stage.addEventListener('pointercancel', () => { if (!cancelSelectDrag()) endPointer(); });
  stage.addEventListener('pointerleave', () => { lastPointer = null; drawOverlay(); });

  // ---------- Text tool ----------
  // Clicking makes a text box on the canvas. Enter (or clicking elsewhere) paints the text
  // into the drawing as one undo step; Esc throws it away.
  let textEdit = null; // { box (textarea), layer, frame, x, y }
  const LINE_H = 1.2;
  const textFont = (k = 1) => `${state.italic ? 'italic ' : ''}${state.bold ? 'bold ' : ''}${state.fontSize * k}px ${state.font}`;

  function fitTextBox() {
    const b = textEdit.box;
    b.style.width = '0'; b.style.height = '0';
    b.style.width = b.scrollWidth + 24 + 'px';
    b.style.height = b.scrollHeight + 'px';
  }
  function styleTextBox() {
    if (!textEdit) return;
    const q = clientOf(textEdit.x, textEdit.y), k = q.k, b = textEdit.box;
    b.style.left = q.x + 'px';
    b.style.top = q.y + 'px';
    b.style.transformOrigin = '0 0';
    b.style.transform = viewRot ? `rotate(${viewRot}deg)` : '';
    b.style.font = textFont(k);
    b.style.lineHeight = String(LINE_H);
    b.style.color = state.color;
    b.style.opacity = state.alpha;
    fitTextBox();
  }
  // Text objects: the layer they live on (a vector layer; on a paint layer, the text layer just above)
  function textLayerFor(layer) {
    if (isVector(layer)) return layer;
    const up = state.layers[state.layers.indexOf(layer) + 1];
    return up && up.textLayer && isVector(up) ? up : null;
  }
  function textHit(layer, f, p) {
    const L = textLayerFor(layer), cel = L && L.cels[f];
    if (!cel || !cel.texts) return null;
    for (let i = cel.texts.length - 1; i >= 0; i--) { const B = textBox(cel.texts[i]); if (p.x >= B.x0 - 4 && p.x <= B.x1 + 4 && p.y >= B.y0 - 4 && p.y <= B.y1 + 4) return { layer: L, cel, i }; }
    return null;
  }
  let textDrag = null;
  function textDown(e, p, layer) {
    const hit = textHit(layer, state.frame, p);
    if (!hit) { startText(p, layer); return; }
    commitText();
    textDrag = { ...hit, f: state.frame, p0: p, x0: hit.cel.texts[hit.i].x, y0: hit.cel.texts[hit.i].y, before: hit.cel.texts.map(t => ({ ...t })) };
    try { stage.setPointerCapture(e.pointerId); } catch (err) { /* fine */ }
  }
  function dragTextObj(e) {
    const d = textDrag, p = toCanvas(e), t = d.cel.texts[d.i];
    if (!d.moved && Math.hypot(p.x - d.p0.x, p.y - d.p0.y) * state.zoom < 4) return;
    d.moved = true;
    t.x = Math.round(d.x0 + p.x - d.p0.x); t.y = Math.round(d.y0 + p.y - d.p0.y);
    rasterVec(d.cel); scheduleRender();
  }
  function endTextDrag() {
    const d = textDrag;
    textDrag = null;
    if (d.moved) {
      const after = d.cel.texts.map(t => ({ ...t }));
      d.cel.texts = d.before; rasterVec(d.cel);
      commit(textsAction('Move text', d.layer, d.f, d.before, after));
      return;
    }
    // a click: edit this text
    const t = d.cel.texts[d.i];
    Object.assign(state, { font: t.font, fontSize: t.size, bold: !!t.bold, italic: !!t.italic, color: t.color, alpha: t.alpha == null ? 1 : t.alpha, textAlign: t.align || 'left', textKind: t.kind || 'static', textName: t.name || '' });
    showTextProps();
    startText({ x: t.x, y: t.y }, d.layer, { cel: d.cel, i: d.i, f: d.f, layer: d.layer });
  }
  function textsAction(label, layer, f, before, after) {
    const b = before.map(t => ({ ...t })), a = after.map(t => ({ ...t })), fresh = !layer.cels[f], spot = celSpot(layer, f);
    const put = list => {
      let c = layer.cels[f];
      if (!c) { c = getCel(layer, f, true, spot.range, spot.canvas); c.vec = []; }
      if (!c.vec) c.vec = [];
      c.texts = list.map(t => ({ ...t }));
      rasterVec(c);
    };
    return { label, do() { put(a); spot.seen(); state.frame = f; const i = state.layers.indexOf(layer); if (i >= 0) state.layer = i; }, undo() { put(b); if (fresh) applyCel(layer, f, null, spot.range); spot.back(); state.frame = f; } };
  }
  function showTextProps() {
    $('txtFont').value = state.font; $('txtSize').value = state.fontSize; $('txtBold').checked = !!state.bold; $('txtItalic').checked = !!state.italic;
    $('txtAlign').value = state.textAlign || 'left'; $('txtKind').value = state.textKind || 'static'; $('txtName').value = state.textName || '';
    $('txtNameRow').hidden = $('txtKind').value === 'static';
    if (/^#[0-9a-f]{6}$/i.test(state.color)) setColor(state.color);
  }
  function startText(p, layer, existing) {
    commitText();
    const box = document.createElement('textarea');
    box.className = 'text-edit';
    box.spellcheck = false;
    box.wrap = 'off';
    box.rows = 1;
    document.body.appendChild(box);
    textEdit = { box, layer, frame: state.frame, x: p.x, y: p.y, existing };
    if (existing) { const t = existing.cel.texts[existing.i]; box.value = t.text; t._editing = true; rasterVec(existing.cel); render(); }
    styleTextBox();
    box.addEventListener('input', fitTextBox);
    box.addEventListener('keydown', ev => {
      ev.stopPropagation(); // typing must not trigger tool and timeline keys
      if (ev.key === 'Escape') { ev.preventDefault(); cancelText(); }
      else if (ev.key === 'Enter' && !ev.shiftKey) { ev.preventDefault(); commitText(); }
    });
    box.addEventListener('blur', () => setTimeout(() => {
      // changing the font, size or color keeps the box open; clicking anywhere else puts it down
      const a = document.activeElement;
      if (textEdit && textEdit.box === box && !(a && a.closest && a.closest('#textPanel, .props'))) commitText();
    }, 0));
    setTimeout(() => box.focus(), 0);
    setStatus('Type your text. Enter puts it down, Shift+Enter starts a new line, Esc cancels.');
  }
  function cancelText() {
    if (!textEdit) return;
    textEdit.box.remove();
    const ex = textEdit.existing;
    textEdit = null;
    if (ex && ex.cel.texts[ex.i]) { delete ex.cel.texts[ex.i]._editing; rasterVec(ex.cel); render(); }
    setStatus('Text cancelled');
  }
  function commitText() {
    if (!textEdit) return;
    const { box, layer, frame, x, y, existing } = textEdit;
    textEdit = null;
    const text = box.value.replace(/\s+$/, '');
    box.remove();
    const obj = { x: Math.round(x), y: Math.round(y), text, font: state.font, size: state.fontSize, bold: !!state.bold, italic: !!state.italic, color: state.color, alpha: state.alpha,
      align: state.textAlign || 'left', kind: state.textKind || 'static', ...(state.textKind && state.textKind !== 'static' && state.textName ? { name: state.textName } : {}) };
    if (existing) { // changing a text that was there
      const t0 = existing.cel.texts[existing.i];
      if (t0) delete t0._editing;
      const before = existing.cel.texts.map(t => ({ ...t })), after = before.slice();
      if (text) after[existing.i] = { ...obj, x: t0.x, y: t0.y }; else after.splice(existing.i, 1);
      rasterVec(existing.cel);
      if (JSON.stringify(before) !== JSON.stringify(after)) commit(textsAction(text ? 'Edit text' : 'Delete text', existing.layer, existing.f, before, after));
      else render();
      return;
    }
    if (!text || !state.layers.includes(layer) || frame >= state.frameCount) return;
    const L = textLayerFor(layer);
    if (L) { // a vector layer (or the text layer above this paint layer)
      const c = L.cels[frame];
      if (c && !c.vec && contentBox(c)) { setStatus(PAINTED_MSG); return; }
      const before = c && c.texts ? c.texts.map(t => ({ ...t })) : [];
      commit(textsAction('Text', L, frame, before, before.concat([obj])));
    } else { // a paint layer: the text goes on a new text layer just above it, until the end
      const l = makeLayer(`Text ${state.layers.filter(q => q.textLayer).length + 1}`);
      l.vector = true; l.textLayer = true;
      const c = makeCanvas(); c.vec = []; c.texts = [obj]; rasterVec(c);
      addLayerWithCels('Text', l, Array(state.frameCount - frame).fill(c), frame, false);
    }
    setStatus('Text added. It stays editable: click it with the Text tool to change it, or drag it to move it.');
  }
  window.addEventListener('resize', styleTextBox);
  $('stageArea').addEventListener('scroll', styleTextBox);

  // ---------- Selection tools ----------
  // Two tools share this engine: Select (S: rectangle, ellipse, magic wand) and Lasso (L:
  // freehand, polygon, magnetic). Each one makes an area: one alpha value (0-255) per stage pixel, so
  // soft edges, adding, subtracting, growing and inverting all work the same way. On a paint layer the
  // pixels in the area are lifted off the drawing into a floating piece, which can be moved, scaled,
  // turned, flipped, copied or deleted, and is put back ("dropped") as one undo step when you press
  // Enter/Esc, click outside it or do anything else. On a vector layer the area picks whole lines.
  //   sel = { layer, frame, box: {x,y,w,h} (where it was lifted from), float (canvas),
  //           alpha + mask (the area, as numbers and as a canvas; none for a pasted picture),
  //           T: {x,y,sx,sy,rot}, hist (earlier T's, for Ctrl+Z), before (the drawing before
  //           selecting), label (undo name), changed, acted (made by an edit that Ctrl+Z takes back) }
  //   mesh = { n, P } after Distort or Warp: n × n points the piece is stretched through, from its centre
  let sel = null, marquee = null, selDrag = null;
  let selEdit = 'box'; // what dragging a handle does: 'box' (move, scale, turn), 'distort' or 'warp'
  const SEL_KEY = 'freeframe-select', LASSO_MODES = ['lasso', 'poly', 'magnetic'], SHAPE_MODES = ['rect', 'ellipse', 'wand'];
  const SEL_DEFAULT = {
    mode: 'rect', lasso: 'lasso', shape: 'rect', op: 'new', smooth: 20, feather: 0, aa: true, tight: true, auto: true,
    allLayers: false, contig: true, reach: 14, contrast: 12, pick: 'touch', keep: true, center: false, crisp: false, amount: 4, tol: 24, grid: 4,
  };
  const selSet = { ...SEL_DEFAULT };
  try {
    const o = JSON.parse(localStorage.getItem(SEL_KEY) || '{}') || {};
    Object.keys(SEL_DEFAULT).forEach(k => { if (typeof o[k] === typeof SEL_DEFAULT[k]) selSet[k] = o[k]; });
    if (!LASSO_MODES.includes(selSet.lasso)) selSet.lasso = 'lasso';
    if (!SHAPE_MODES.includes(selSet.shape)) selSet.shape = 'rect';
    if (!['touch', 'inside'].includes(selSet.pick)) selSet.pick = 'touch';
    selSet.op = 'new'; selSet.mode = selSet.shape; // always start simple
  } catch (e) { /* private mode */ }
  state.wandTol = selSet.tol;
  const saveSelSet = () => { try { localStorage.setItem(SEL_KEY, JSON.stringify({ ...selSet, tol: state.wandTol })); } catch (e) { /* private mode */ } };
  const isLasso = () => LASSO_MODES.includes(selSet.mode);
  let clipboard = null;           // { canvas, x, y }: last copied piece, in canvas coordinates
  let vecClip = null;             // the last copied vector lines (clipboard then has their picture)
  let clipMaybeReplaced = false;  // the user may have copied something in another app since
  let lastArea = null;            // { a, w, h }: the last area, for Reselect

  const identSel = () => ({ x: 0, y: 0, sx: 1, sy: 1, rot: 0 });
  const sameT = (a, b) => a.x === b.x && a.y === b.y && a.sx === b.sx && a.sy === b.sy && a.rot === b.rot;
  const selUnchanged = s => !s.changed && !s.mesh && sameT(s.T, identSel());

  function selGeom(s) {
    const r = s.T.rot * Math.PI / 180, cos = Math.cos(r), sin = Math.sin(r);
    const ox = s.box.x + s.box.w / 2 + s.T.x, oy = s.box.y + s.box.h / 2 + s.T.y;
    const sx = s.T.sx || 0.0001, sy = s.T.sy || 0.0001;
    return {
      ox, oy, cos, sin, hw: s.box.w / 2, hh: s.box.h / 2,
      toWorld: (lx, ly) => ({ x: ox + lx * sx * cos - ly * sy * sin, y: oy + lx * sx * sin + ly * sy * cos }),
      toLocal: p => {
        const dx = p.x - ox, dy = p.y - oy;
        return { x: (dx * cos + dy * sin) / sx, y: (-dx * sin + dy * cos) / sy };
      },
    };
  }

  // Draw with the piece's move, turn and scale: draw(ctx) works in coordinates from its centre.
  function withSelT(ctx, s, draw) {
    const g = selGeom(s);
    ctx.save();
    ctx.imageSmoothingEnabled = !selSet.crisp;
    ctx.imageSmoothingQuality = 'high';
    ctx.translate(g.ox, g.oy);
    ctx.rotate(s.T.rot * Math.PI / 180);
    ctx.scale(s.T.sx, s.T.sy);
    draw(ctx);
    ctx.restore();
  }
  const drawFloat = (ctx, s) => {
    if (s.mesh) { const m = meshCanvas(s); ctx.drawImage(m.canvas, m.x, m.y); } else withSelT(ctx, s, c => c.drawImage(s.float, -s.box.w / 2, -s.box.h / 2));
  };

  // ----- Distort and Warp: the piece is stretched through a grid of points -----
  function newMesh(s, n) {
    const P = [];
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) P.push([s.box.w * (c / (n - 1) - 0.5), s.box.h * (r / (n - 1) - 0.5)]);
    return { n, P };
  }
  // A smooth curve through n values at equal steps (straight when the values are in line), at t from 0 to 1
  function through(get, n, t) {
    const x = t * (n - 1), i = Math.max(0, Math.min(n - 2, Math.floor(x))), f = x - i;
    const g = k => (k < 0 ? 2 * get(0) - get(1) : k >= n ? 2 * get(n - 1) - get(n - 2) : get(k));
    const a = g(i - 1), b = g(i), c = g(i + 1), d = g(i + 2);
    return b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)));
  }
  const meshAt = (M, u, v) => [0, 1].map(k => through(r => through(c => M.P[r * M.n + c][k], M.n, u), M.n, v));
  function resampleMesh(M, n) {
    const P = [];
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) P.push(meshAt(M, c / (n - 1), r / (n - 1)));
    return { n, P };
  }
  const meshNow = () => sel.mesh || newMesh(sel, selSet.grid);
  // The stretched piece as a picture on the stage: { canvas, x, y }. Drawn pixel by pixel, so there are
  // no seams and see-through paint stays right; kept until something changes.
  function meshCanvas(s) {
    const o = s.drawn;
    if (o && o.mesh === s.mesh && o.float === s.float && o.crisp === selSet.crisp && sameT(o.T, s.T)) return o;
    const W = s.box.w, H = s.box.h, g = selGeom(s), N = 24, b = selSet.crisp ? 0 : 1, V = []; // (one clear pixel round it: soft edges)
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
      const sx = (W + 2 * b) * i / N - b, sy = (H + 2 * b) * j / N - b, [lx, ly] = meshAt(s.mesh, sx / W, sy / H), q = g.toWorld(lx, ly);
      V.push([q.x, q.y, sx, sy]);
      x0 = Math.min(x0, q.x); y0 = Math.min(y0, q.y); x1 = Math.max(x1, q.x); y1 = Math.max(y1, q.y);
    }
    x0 = Math.max(-state.w, Math.floor(x0)); y0 = Math.max(-state.h, Math.floor(y0));
    const w = Math.max(1, Math.min(2 * state.w, Math.ceil(x1)) - x0), h = Math.max(1, Math.min(2 * state.h, Math.ceil(y1)) - y0);
    if (!s.float._px) s.float._px = s.float.getContext('2d').getImageData(0, 0, W, H).data;
    const src = s.float._px, canvas = makeCanvas(w, h), ctx = canvas.getContext('2d'), img = ctx.createImageData(w, h), out = img.data;
    const put = (o4, sx, sy) => {
      if (selSet.crisp) {
        const X = Math.max(0, Math.min(W - 1, Math.floor(sx))), Y = Math.max(0, Math.min(H - 1, Math.floor(sy))), k = (Y * W + X) * 4;
        out[o4] = src[k]; out[o4 + 1] = src[k + 1]; out[o4 + 2] = src[k + 2]; out[o4 + 3] = src[k + 3];
        return;
      }
      const fx = sx - 0.5, fy = sy - 0.5, X = Math.floor(fx), Y = Math.floor(fy), tx = fx - X, ty = fy - Y;
      let r = 0, gr = 0, bl = 0, a = 0;
      for (let q = 0; q < 4; q++) {
        const xx = X + (q & 1), yy = Y + (q >> 1);
        if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
        const k = (yy * W + xx) * 4, m = src[k + 3] * (q & 1 ? tx : 1 - tx) * (q >> 1 ? ty : 1 - ty);
        r += src[k] * m; gr += src[k + 1] * m; bl += src[k + 2] * m; a += m;
      }
      if (a > 0) { out[o4] = r / a; out[o4 + 1] = gr / a; out[o4 + 2] = bl / a; }
      out[o4 + 3] = a;
    };
    const tri = (A, B, D) => {
      const ax = A[0] - x0, ay = A[1] - y0, bx = B[0] - x0, by = B[1] - y0, cx = D[0] - x0, cy = D[1] - y0, det = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
      if (Math.abs(det) < 1e-9) return;
      const X0 = Math.max(0, Math.floor(Math.min(ax, bx, cx))), X1 = Math.min(w - 1, Math.ceil(Math.max(ax, bx, cx))), Y0 = Math.max(0, Math.floor(Math.min(ay, by, cy))), Y1 = Math.min(h - 1, Math.ceil(Math.max(ay, by, cy)));
      for (let y = Y0; y <= Y1; y++) for (let x = X0; x <= X1; x++) {
        const px = x + 0.5 - ax, py = y + 0.5 - ay, p = (px * (cy - ay) - (cx - ax) * py) / det, q = ((bx - ax) * py - px * (by - ay)) / det;
        if (p < -1e-6 || q < -1e-6 || p + q > 1 + 1e-6) continue;
        put((y * w + x) * 4, A[2] + (B[2] - A[2]) * p + (D[2] - A[2]) * q, A[3] + (B[3] - A[3]) * p + (D[3] - A[3]) * q);
      }
    };
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const k = j * (N + 1) + i;
      tri(V[k], V[k + 1], V[k + N + 1]);
      tri(V[k + 1], V[k + N + 2], V[k + N + 1]);
    }
    ctx.putImageData(img, 0, 0);
    s.drawn = { canvas, x: x0, y: y0, mesh: s.mesh, float: s.float, crisp: selSet.crisp, T: { ...s.T } };
    return s.drawn;
  }
  // Going back to Transform: the stretched picture becomes the piece, with a straight box round it
  function bakeMesh() {
    const m = meshCanvas(sel), B = contentBox(m.canvas);
    if (!B) { sel.mesh = null; return; }
    const c = makeCanvas(B.w, B.h);
    c.getContext('2d').drawImage(m.canvas, -B.x, -B.y);
    Object.assign(sel, { float: c, box: { x: m.x + B.x, y: m.y + B.y, w: B.w, h: B.h }, T: identSel(), mesh: null, mask: null, alpha: null, outline: null, changed: true });
  }
  const SEL_EDIT_HINT = {
    box: 'Transform: drag inside to move, a corner or side to scale, the round handle to turn.', distort: 'Distort: drag a corner on its own, or a side to slant it. Drag inside to move.',
    warp: 'Warp: drag any point and the drawing bends with it. Drag inside to move; more points in the Selection settings.',
  };
  let vecEdit = 'box'; // the same for picked vector lines (done by the Free transform code)
  function setSelEdit(m) {
    if (vecSelOn()) { vecEdit = m; if (m !== 'box') { ftMode = m === 'warp' ? 'envelope' : 'distort'; updateFtInfo(); } }
    else if (sel) {
      if (sel.empty) { setStatus('Nothing is drawn in this selection'); return; }
      if (m === 'box' && sel.mesh) { selStep(); bakeMesh(); }
      selEdit = m;
      render();
    } else return;
    updateSelPanel(); drawOverlay();
    setStatus(SEL_EDIT_HINT[m]);
  }
  // the points shown in Distort and Warp, on the stage
  function meshHandles() {
    const M = meshNow(), n = M.n, g = selGeom(sel), at = (u, v) => { const [x, y] = meshAt(M, u, v); return g.toWorld(x, y); };
    if (selEdit === 'warp') return M.P.map(([x, y], i) => ({ ...g.toWorld(x, y), i, edge: i % n === 0 || i % n === n - 1 || i < n || i >= n * (n - 1) }));
    return [[0, 0], [1, 0], [1, 1], [0, 1], [0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]].map(([u, v]) => ({ ...at(u, v), u, v, edge: true }));
  }
  function meshBorder(M, g, lines) { // the stretched edge (and the grid lines) as a path
    const path = new Path2D(), run = fn => { for (let k = 0; k <= 32; k++) { const [x, y] = fn(k / 32), q = g.toWorld(x, y); if (k) path.lineTo(q.x, q.y); else path.moveTo(q.x, q.y); } };
    if (lines) { for (let k = 1; k < M.n - 1; k++) { const t = k / (M.n - 1); run(u => meshAt(M, u, t)); run(v => meshAt(M, t, v)); } return path; }
    const ring = t => (t < 1 ? meshAt(M, t, 0) : t < 2 ? meshAt(M, 1, t - 1) : t < 3 ? meshAt(M, 3 - t, 1) : meshAt(M, 0, 4 - t));
    for (let k = 0; k < 128; k++) { const [x, y] = ring(k / 32), q = g.toWorld(x, y); if (k) path.lineTo(q.x, q.y); else path.moveTo(q.x, q.y); }
    path.closePath();
    return path;
  }

  // Why the current layer/frame can't take a selection right now (or null if it can).
  function selBlockReason(layer, f, vecOk) {
    if (layer.type === 'folder') return `"${layer.name}" is a folder. Click a layer inside it.`;
    if (!shown(layer)) return `"${layer.name}" is hidden: show it to select on it`;
    if (isLocked(layer)) return `"${layer.name}" is locked: unlock it to select on it`;
    if (layer.inst) return `"${layer.name}" shows a symbol: use Move (V) to place it, or double-click it to edit its drawing.`;
    if (layer.skin) return `"${layer.name}" has bones: pose it with the Bone tool (K)`;
    if (tweenAt(layer, f)) return 'Selections don\'t work on tween frames. Use "Convert to frames" in the Motion tween panel first.';
    if (isVector(layer) && !vecOk) return `"${layer.name}" is a vector layer, which holds lines, not pictures. Pick or add a paint layer first.`;
    return null;
  }

  function tracePath(ctx, pts, dx, dy) {
    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(p.x + dx, p.y + dy) : ctx.moveTo(p.x + dx, p.y + dy)));
    ctx.closePath();
  }

  // ----- Areas: one alpha value per pixel -----
  function alphaOf(c) {
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data, a = new Uint8ClampedArray(c.width * c.height);
    for (let i = 0, j = 3; i < a.length; i++, j += 4) a[i] = d[j];
    return a;
  }
  function alphaCanvas(a, W, H, color) {
    const c = makeCanvas(W, H), g = c.getContext('2d'), img = g.createImageData(W, H), [r, gr, b] = color ? hexToRgb(color) : [0, 0, 0];
    for (let i = 0, j = 0; i < a.length; i++, j += 4) if (a[i]) { img.data[j] = r; img.data[j + 1] = gr; img.data[j + 2] = b; img.data[j + 3] = a[i]; }
    g.putImageData(img, 0, 0);
    return c;
  }
  function areaBox(a, W, H, also) { // the box round what is in the area (and, with `also`, has paint)
    let x0 = W, y0 = H, x1 = -1, y1 = -1;
    for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) {
      if (!a[i] || (also && !also[i * 4 + 3])) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      y1 = y;
    }
    return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  }
  function shapeArea(draw) { // the inside of a path
    const c = makeCanvas(), g = c.getContext('2d');
    g.fillStyle = '#000'; g.beginPath(); draw(g); g.fill();
    const a = alphaOf(c);
    if (!selSet.aa) for (let i = 0; i < a.length; i++) a[i] = a[i] >= 128 ? 255 : 0;
    return a;
  }
  function combineArea(op, a, b) {
    const o = new Uint8ClampedArray(b.length);
    for (let i = 0; i < o.length; i++) o[i] = op === 'add' ? Math.max(a[i], b[i]) : op === 'subtract' ? Math.min(a[i], 255 - b[i]) : Math.min(a[i], b[i]);
    return o;
  }
  // Three box blurs: close to a real soft blur, and quick at any size
  function blurArea(a, W, H, px) {
    const r = Math.max(1, Math.round(px / 2)), n = 2 * r + 1;
    let s = Float32Array.from(a), t = new Float32Array(a.length);
    const line = (from, step, len) => {
      let sum = 0;
      for (let k = -r; k <= r; k++) sum += s[from + step * Math.max(0, Math.min(len - 1, k))];
      for (let k = 0; k < len; k++) {
        t[from + step * k] = sum / n;
        sum += s[from + step * Math.min(len - 1, k + r + 1)] - s[from + step * Math.max(0, k - r)];
      }
    };
    for (let pass = 0; pass < 3; pass++) {
      for (let y = 0; y < H; y++) line(y * W, 1, W);
      [s, t] = [t, s];
      for (let x = 0; x < W; x++) line(x, W, H);
      [s, t] = [t, s];
    }
    return Uint8ClampedArray.from(s);
  }
  const invertArea = a => a.map(v => 255 - v);
  function growArea(a, W, H, px) { // every pixel up to px away joins in
    const d = new Float32Array(a.length), D = Math.SQRT2;
    for (let i = 0; i < d.length; i++) d[i] = a[i] >= 128 ? 0 : 1e6;
    for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) {
      if (x) d[i] = Math.min(d[i], d[i - 1] + 1);
      if (y) {
        d[i] = Math.min(d[i], d[i - W] + 1);
        if (x) d[i] = Math.min(d[i], d[i - W - 1] + D);
        if (x < W - 1) d[i] = Math.min(d[i], d[i - W + 1] + D);
      }
    }
    for (let y = H - 1, i = d.length - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--, i--) {
      if (x < W - 1) d[i] = Math.min(d[i], d[i + 1] + 1);
      if (y < H - 1) {
        d[i] = Math.min(d[i], d[i + W] + 1);
        if (x < W - 1) d[i] = Math.min(d[i], d[i + W + 1] + D);
        if (x) d[i] = Math.min(d[i], d[i + W - 1] + D);
      }
    }
    return a.map((v, i) => Math.max(v, Math.min(255, Math.max(0, (px + 1 - d[i]) * 255))));
  }
  const shrinkArea = (a, W, H, px) => invertArea(growArea(invertArea(a), W, H, px));
  // The area's edge as closed loops along the pixel borders (a Path2D, moved by -cx, -cy)
  function outlineOf(a, W, H, cx, cy) {
    const path = new Path2D(), B = areaBox(a, W, H);
    if (!B) return path;
    let top = 0;
    for (let i = 0; i < a.length; i++) if (a[i] > top) top = a[i];
    const t = Math.min(128, Math.ceil(top / 2)), X = B.x + B.w, Y = B.y + B.h, next = new Map(), N = W + 1;
    const on = (x, y) => x >= B.x && y >= B.y && x < X && y < Y && a[y * W + x] >= t;
    const edge = (p, q) => { const o = next.get(p); next.set(p, o === undefined ? q : [].concat(o, q)); };
    for (let y = B.y; y < Y; y++) for (let x = B.x; x < X; x++) {
      if (!on(x, y)) continue;
      const p = y * N + x;
      if (!on(x, y - 1)) edge(p, p + 1);
      if (!on(x + 1, y)) edge(p + 1, p + 1 + N);
      if (!on(x, y + 1)) edge(p + 1 + N, p + N);
      if (!on(x - 1, y)) edge(p + N, p);
    }
    if (next.size > 300000) { path.rect(B.x - cx, B.y - cy, B.w, B.h); return path; } // far too busy to show
    const take = p => {
      const o = next.get(p);
      if (!Array.isArray(o)) { next.delete(p); return o; }
      const q = o.pop();
      if (o.length === 1) next.set(p, o[0]);
      return q;
    };
    for (const start of [...next.keys()]) {
      while (next.has(start)) {
        let p = start, dir = 0, first = true;
        do {
          const q = take(p);
          if (q === undefined) break;
          if (q - p !== dir) {
            const x = p % N - cx, y = (p - p % N) / N - cy;
            if (first) path.moveTo(x, y); else path.lineTo(x, y);
            first = false; dir = q - p;
          }
          p = q;
        } while (p !== start);
        path.closePath();
      }
    }
    return path;
  }
  function selOutline(s) {
    if (!s.outline) {
      const cx = s.box.w / 2, cy = s.box.h / 2;
      s.outline = s.alpha ? outlineOf(s.alpha, state.w, state.h, s.box.x + cx, s.box.y + cy) : outlineOf(alphaOf(s.float), s.float.width, s.float.height, cx, cy);
    }
    return s.outline;
  }
  // The area as it is now, after moving, scaling or turning the piece
  function selAreaNow() {
    if (!sel) return null;
    if (sel.alpha && !sel.mesh && sameT(sel.T, identSel())) return sel.alpha;
    const c = makeCanvas();
    if (sel.mesh) { drawFloat(c.getContext('2d'), sel); return alphaOf(c); }
    withSelT(c.getContext('2d'), sel, g => (sel.mask ? g.drawImage(sel.mask, -sel.box.x - sel.box.w / 2, -sel.box.y - sel.box.h / 2) : g.drawImage(sel.float, -sel.box.w / 2, -sel.box.h / 2)));
    return alphaOf(c);
  }

  // Lift the pixels in the area off the drawing into a floating piece.
  function selectArea(layer, f, a, tight = selSet.tight) {
    const W = state.w, H = state.h, all = areaBox(a, W, H);
    if (!all) return false;
    const before = celData(layer, f), cel = layer.cels[f], paint = before && areaBox(a, W, H, before.data);
    const box = paint && tight ? paint : all, mask = alphaCanvas(a, W, H), float = makeCanvas(box.w, box.h);
    if (cel) {
      const fx = float.getContext('2d'), cx = cel.getContext('2d');
      fx.drawImage(cel, -box.x, -box.y);
      fx.globalCompositeOperation = 'destination-in';
      fx.drawImage(mask, -box.x, -box.y);
      fx.globalCompositeOperation = 'source-over';
      cx.save();
      cx.globalCompositeOperation = 'destination-out';
      cx.drawImage(mask, 0, 0);
      cx.restore();
      cel._bbox = undefined; cel._blob = null;
    }
    sel = { layer, frame: f, box, float, alpha: a, mask, empty: !paint, T: identSel(), hist: [], before, label: 'Move selection', changed: false };
    sel.first = selNow();
    selEdit = 'box';
    lastArea = { a, w: W, h: H };
    return true;
  }
  // Is anything on this layer inside the area?
  function areaHits(layer, f, a) {
    if (selBlockReason(layer, f, true)) return false;
    const cel = layer.cels[f];
    if (!cel) return false;
    if (isVector(layer)) return linesInArea(layer, f, a).length > 0;
    const d = cel.getContext('2d').getImageData(0, 0, state.w, state.h).data;
    for (let i = 0; i < a.length; i++) if (a[i] > 20 && d[i * 4 + 3] > 8) return true;
    return false;
  }
  // "Find the layer": nothing there on the current layer, but on another one: go to that one
  function findLayerFor(test) {
    if (test(curLayer())) return true;
    for (let i = state.layers.length - 1; i >= 0; i--) {
      if (i === state.layer || !test(state.layers[i])) continue;
      const name = state.layers[i].name;
      state.layer = i;
      setTimeout(() => setStatus(`Selected on "${name}", the layer this drawing is on`), 0);
      return true;
    }
    return false;
  }
  // Use a new area the way the New / Add / Subtract / Intersect buttons (or Shift, Alt) say.
  function useArea(a, op, noFind) {
    const f = state.frame, had = op !== 'new' && sel ? selAreaNow() : null;
    if (op !== 'new' && !had && !vecPicks().length) {
      if (op !== 'add') { setStatus('Nothing is selected yet. Select something first, then take away from it.'); return false; }
      op = 'new';
    }
    if (sel) dropSelection();
    if (had) a = combineArea(op, had, a);
    else if (op === 'new' && selSet.auto && !noFind) findLayerFor(l => areaHits(l, f, a));
    const layer = curLayer(), why = selBlockReason(layer, f, true);
    if (why) { setStatus(why); return false; }
    if (isVector(layer)) return pickLines(layer, linesInArea(layer, f, a), op);
    if (!selectArea(layer, f, a)) { setStatus('Nothing is left in the selection'); return false; }
    return true;
  }

  // ----- Vector layers: the area picks whole lines (they move, scale and turn with the Points tool's box) -----
  const vecPicks = () => (isVector(curLayer()) && vselShape() ? vPicked() : []);
  const vecSelOn = () => !sel && state.tool === 'select' && vecPicks().length > 0;
  function linesInArea(layer, f, a) {
    const v = vecOf(layer.cels[f]) || [], W = state.w, H = state.h, out = [];
    const on = (x, y) => { const X = Math.floor(x), Y = Math.floor(y); return X >= 0 && Y >= 0 && X < W && Y < H && a[Y * W + X] >= 128; };
    v.forEach((sh, i) => {
      const P = flattenPts(sh), n = P.length;
      let some = false, every = true;
      for (let j = 0; j < (sh.closed || n === 1 ? n : n - 1); j++) {
        const p = P[j], q = P[(j + 1) % n], k = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / 2));
        for (let s = 0; s <= k; s++) if (on(p[0] + (q[0] - p[0]) * s / k, p[1] + (q[1] - p[1]) * s / k)) some = true; else every = false;
      }
      if (n && (selSet.pick === 'inside' ? every : some)) out.push(i);
    });
    return out;
  }
  function lineAt(layer, f, p) { // the line (or filled shape) under the pointer
    const v = vecOf(layer.cels[f]) || [], tol = 7 / state.zoom;
    for (let i = v.length - 1; i >= 0; i--) {
      if (shapeDist(v[i], p, scratchCtx) <= tol + (v[i].line !== false ? v[i].size / 2 : 0)) return i;
      if (v[i].closed && v[i].fill && v[i].pts.length > 2) { tracePts(scratchCtx, v[i].pts, true, v[i].smooth); if (scratchCtx.isPointInPath(p.x, p.y)) return i; }
    }
    return -1;
  }
  function pickLines(layer, list, op) {
    const cel = layer.cels[state.frame], v = vecOf(cel);
    if (!v) { setStatus(PAINTED_MSG); return false; }
    const had = op === 'new' ? [] : vecPicks(), now = withGroups(v, list);
    const next = (op === 'add' ? [...new Set(had.concat(now))] : op === 'subtract' ? had.filter(i => !now.includes(i)) : op === 'intersect' ? had.filter(i => now.includes(i)) : now.slice()).sort((x, y) => x - y);
    vsel = next.length ? { cel, idx: next[next.length - 1], pt: -1, idxs: next.length > 1 ? next : undefined, box: true } : null;
    vecEdit = 'box';
    if (next.length) setStatus(`${next.length} line${next.length === 1 ? '' : 's'} selected. Drag to move, corners scale, edges stretch, the round handle turns. Delete removes.`);
    else setStatus(v.length ? 'No lines in that area' : 'Nothing is drawn on this layer in this frame');
    return next.length > 0;
  }
  function copyLines() {
    const v = vsel.cel.vec, list = vPicked();
    vecClip = cloneVec(list.map(i => v[i]));
    const c = makeCanvas();
    drawShapes(c.getContext('2d'), vecClip);
    const B = contentBox(c);
    if (B) { const k = makeCanvas(B.w, B.h); k.getContext('2d').drawImage(c, -B.x, -B.y); clipboard = { canvas: k, x: B.x, y: B.y }; toSystemClipboard(k); }
    clipMaybeReplaced = false;
    updateSelPanel();
    setStatus(`${list.length} line${list.length === 1 ? '' : 's'} copied. Paste with Ctrl+V: as lines on a vector layer, as a picture on a paint layer.`);
  }
  function pasteLines(shapes, by, label) {
    const layer = curLayer(), f = state.frame, why = selBlockReason(layer, f, true);
    if (why) { setStatus(why); return; }
    const before = vecOf(layer.cels[f]);
    if (!before) { setStatus(PAINTED_MSG); return; }
    const add = cloneVec(shapes), grp = new Map();
    let lastGrp = Math.max(0, ...before.map(s => s.grp || 0));
    add.forEach(s => {
      if (s.grp) { if (!grp.has(s.grp)) grp.set(s.grp, ++lastGrp); s.grp = grp.get(s.grp); }
      if (by) transformShape(s, [1, 0, 0, 1, by, by], 0);
    });
    if (state.tool !== 'select' && state.tool !== 'points') setTool('select');
    commit(vecAction(label, layer, f, before, before.concat(add)));
    const cel = layer.cels[f], idxs = add.map((_, i) => before.length + i);
    vsel = { cel, idx: idxs[idxs.length - 1], pt: -1, idxs: idxs.length > 1 ? idxs : undefined, box: true };
    refresh();
  }

  // Put the floating piece back into the drawing as one undo step.
  function dropSelection() {
    if (!sel) return;
    const s = sel;
    sel = null; selDrag = null; marquee = null;
    if (selUnchanged(s)) { applyCel(s.layer, s.frame, s.before); refresh(); return; }
    const cel = getCel(s.layer, s.frame, true);
    const ctx = cel.getContext('2d');
    drawFloat(ctx, s);
    const after = isEmpty(cel) ? null : ctx.getImageData(0, 0, state.w, state.h);
    const keepFrame = state.frame, keepLayer = state.layer;
    commit(celAction(s.label, s.layer, s.frame, s.before, after));
    state.frame = keepFrame; state.layer = keepLayer;
    refresh();
  }

  // Undo the selection entirely: the drawing goes back to how it was before selecting.
  function cancelSelection() {
    if (!sel) return;
    const s = sel;
    sel = null; selDrag = null; marquee = null;
    applyCel(s.layer, s.frame, s.before);
    refresh();
    setStatus('Selection cancelled');
  }
  const selNow = () => ({ T: { ...sel.T }, mesh: sel.mesh || null, float: sel.float, box: sel.box, mask: sel.mask, alpha: sel.alpha, outline: sel.outline, changed: sel.changed, edit: selEdit });
  const selBack = o => { const { edit, ...rest } = o; Object.assign(sel, rest, { T: { ...o.T } }); selEdit = edit; };
  const sameStep = o => sameT(o.T, sel.T) && o.mesh === (sel.mesh || null) && o.float === sel.float;
  const selStep = () => { sel.hist.push(selNow()); if (sel.hist.length > 60) sel.hist.shift(); };
  // Ctrl+Z with a selection: take back the last move, scale or turn; then the last edit (fill,
  // outline), keeping the selection; then the selection itself.
  function undoSelection() {
    while (sel.hist.length) {
      const o = sel.hist.pop();
      if (sameStep(o)) continue;
      selBack(o); render(); drawOverlay(); updateSelPanel(); setStatus('Undo: selection change');
      return;
    }
    if (!sel.acted) { cancelSelection(); return; }
    const a = sel.alpha, layer = sel.layer, f = sel.frame;
    dropSelection();
    undo();
    if (curLayer() === layer && state.frame === f) { selectArea(layer, f, a); refresh(); }
  }

  let selTouch = false; // the last press was a finger: bigger targets
  // What is under the pointer: { mode: 'move' | 'rotate' | 'scale', hx, hy } (hx, hy: which handle, -1 to 1)
  function hitSel(p) {
    if (!sel || !p) return null;
    const g = selGeom(sel), l = g.toLocal(p), reach = selTouch ? 16 : 8;
    if (selEdit !== 'box') {
      let best = null, d = reach * 1.5 / state.zoom;
      meshHandles().forEach(h => { const k = Math.hypot(h.x - p.x, h.y - p.y); if (k < d) { d = k; best = h; } });
      if (best) return { mode: 'mesh', h: best };
      return scratchCtx.isPointInPath(meshBorder(meshNow(), g), p.x, p.y) ? { mode: 'move' } : null;
    }
    const ax = state.zoom * Math.abs(sel.T.sx || 0.0001), ay = state.zoom * Math.abs(sel.T.sy || 0.0001);
    const sx = l.x * ax, sy = l.y * ay, hw = g.hw * ax, hh = g.hh * ay; // in screen pixels from the centre
    if (Math.hypot(sx, sy + hh + ROT_HANDLE) < reach * 1.5) return { mode: 'rotate' };
    const inside = Math.abs(sx) <= hw && Math.abs(sy) <= hh;
    const nx = Math.abs(Math.abs(sx) - hw) < reach, ny = Math.abs(Math.abs(sy) - hh) < reach;
    if (!(inside && (hw < reach * 2 || hh < reach * 2))) { // on a tiny piece the inside always moves it
      if (nx && ny) return { mode: 'scale', hx: Math.sign(sx) || 1, hy: Math.sign(sy) || 1 };
      if (nx && hh > reach * 2 && Math.abs(sy) < reach) return { mode: 'scale', hx: Math.sign(sx), hy: 0 };
      if (ny && hw > reach * 2 && Math.abs(sx) < reach) return { mode: 'scale', hx: 0, hy: Math.sign(sy) };
    }
    return inside ? { mode: 'move' } : null;
  }
  function selCursor(p) {
    const h = sel ? hitSel(p) : null;
    if (!h) {
      const b = vecSelOn() ? hitVBox(p) : null;
      if (!b || (b.kind === 'inside' && selSet.op !== 'new')) return 'crosshair';
      return b.kind === 'rotate' ? 'grab' : b.kind === 'inside' ? 'move' : b.kind === 'corner' ? (b.hx * b.hy > 0 ? 'nwse-resize' : 'nesw-resize') : b.hx ? 'ew-resize' : 'ns-resize';
    }
    if (h.mode === 'rotate') return 'grab';
    if (h.mode === 'mesh') return 'pointer';
    if (h.mode === 'move') return selSet.op === 'new' ? 'move' : 'crosshair';
    const a = Math.atan2(h.hy * Math.sign(sel.T.sy || 1), h.hx * Math.sign(sel.T.sx || 1)) * 180 / Math.PI + sel.T.rot;
    return ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'][((Math.round(a / 45) % 4) + 4) % 4];
  }
  const keyOp = e => (e.shiftKey && e.altKey ? 'intersect' : e.shiftKey ? 'add' : e.altKey ? 'subtract' : selSet.op);

  function startSelect(e, p) {
    selTouch = e.pointerType === 'touch';
    if (marquee && marquee.mode === 'poly') { // the polygon lasso: each click is a corner
      const a = marquee.pts[0], q = polyPoint(p, e);
      if (marquee.pts.length >= 3 && Math.hypot(p.x - a.x, p.y - a.y) * state.zoom < (selTouch ? 18 : 10)) { finishPoly(); return; }
      marquee.pts.push(q); marquee.p1 = q; drawOverlay();
      return;
    }
    const hold = () => { try { stage.setPointerCapture(e.pointerId); } catch (err) { /* fine */ } };
    const op = keyOp(e);
    if (sel) {
      const h = hitSel(p), copy = !!((e.ctrlKey || e.metaKey) && e.altKey && h && h.mode === 'move');
      if (copy) duplicateSelection(0); // Ctrl+Alt+drag: move a copy
      if (sel && h && (h.mode !== 'move' || op === 'new' || copy)) {
        selStep();
        selDrag = { ...h, p0: p, T0: { ...sel.T }, B0: selBounds(), M0: selEdit === 'box' ? null : meshNow() };
        hold();
        return;
      }
      if (op === 'new') dropSelection(); // clicked outside: put it down, then start a new selection
    } else if (vecSelOn()) {
      if (vecEdit !== 'box' && op === 'new') { ftMode = vecEdit === 'warp' ? 'envelope' : 'distort'; startFree(e, p, curLayer()); if (ftDrag) return; }
      const hit = vecEdit === 'box' ? hitVBox(p) : null;
      if (hit && (hit.kind !== 'inside' || op === 'new')) {
        const c = vsel.cel;
        vdrag = { mode: 'box', kind: hit.kind, hx: hit.hx, hy: hit.hy, B: hit.B, box0: hit.B, list: vPicked(), layer: curLayer(), f: state.frame, cel: c, p0: p, before: cloneVec(c.vec), moved: false, keep: selSet.keep, center: selSet.center };
        hold();
        return;
      }
      if (op === 'new') { vsel = null; refresh(); }
    }
    const why = selBlockReason(curLayer(), state.frame, true);
    if (why && !selSet.auto) { setStatus(why); return; }
    if (selSet.mode === 'wand') { wandSelect(p, op); return; }
    marquee = { mode: selSet.mode, p0: p, p1: p, pts: [p], op, shift0: e.shiftKey, alt0: e.altKey };
    if (selSet.mode === 'poly') { setStatus('Click the next corner (Shift: straight or 45°). The first corner, a double-click or Enter closes it; Backspace takes the last corner back.'); drawOverlay(); return; }
    if (selSet.mode === 'magnetic') {
      const E = edgeMap(), q = snapEdge(E, p);
      Object.assign(marquee, { edges: E, p0: q, p1: q, anchor: q, pts: [q], fixed: [q] });
    }
    hold();
    drawOverlay();
  }
  function polyPoint(p, e) { // Shift: straight up, across or at 45°
    if (!e.shiftKey || !marquee.pts.length) return p;
    const a = marquee.pts[marquee.pts.length - 1], d = Math.hypot(p.x - a.x, p.y - a.y), t = Math.round(Math.atan2(p.y - a.y, p.x - a.x) / (Math.PI / 4)) * Math.PI / 4;
    return { x: a.x + d * Math.cos(t), y: a.y + d * Math.sin(t) };
  }
  // The box being dragged. Shift pressed while dragging: square or circle; Alt: from the middle out.
  function marqueeBox(m) {
    let dx = m.p1.x - m.p0.x, dy = m.p1.y - m.p0.y;
    if (m.square) { const d = Math.max(Math.abs(dx), Math.abs(dy)); dx = d * (Math.sign(dx) || 1); dy = d * (Math.sign(dy) || 1); }
    const ax = m.mid ? m.p0.x - dx : m.p0.x, ay = m.mid ? m.p0.y - dy : m.p0.y, bx = m.p0.x + dx, by = m.p0.y + dy;
    return { x: Math.min(ax, bx), y: Math.min(ay, by), w: Math.abs(bx - ax), h: Math.abs(by - ay) };
  }

  function dragSelect(e) {
    const p = toCanvas(e);
    if (marquee) {
      const m = marquee;
      if (m.mode === 'lasso') {
        const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
        (evs.length ? evs : [e]).forEach(ev => {
          const q = toCanvas(ev), last = m.pts[m.pts.length - 1];
          if (Math.hypot(q.x - last.x, q.y - last.y) * state.zoom >= 1.5) m.pts.push(q);
        });
        m.p1 = p;
      } else if (m.mode === 'magnetic') magneticMove(m, p);
      else if (m.mode === 'poly') {
        m.p1 = polyPoint(p, e);
        m.near = m.pts.length >= 3 && Math.hypot(p.x - m.pts[0].x, p.y - m.pts[0].y) * state.zoom < 10;
      } else {
        if (!e.shiftKey) m.shift0 = false; // (Shift or Alt held from the start means add or subtract)
        if (!e.altKey) m.alt0 = false;
        m.square = e.shiftKey && !m.shift0; m.mid = e.altKey && !m.alt0;
        m.p1 = snapping() ? snapPoint(p) : p;
        const B = marqueeBox(m);
        $('selInfo').textContent = `${Math.round(B.w)} × ${Math.round(B.h)}`;
      }
      drawOverlay();
      return;
    }
    const { mode, p0, T0, hx, hy, B0 } = selDrag, T = sel.T, r = T0.rot * Math.PI / 180, cos = Math.cos(r), sin = Math.sin(r);
    if (mode === 'move') {
      let dx = p.x - p0.x, dy = p.y - p0.y;
      if (snapping()) { const t = snapPoint({ x: B0.x + dx, y: B0.y + dy }); dx = t.x - B0.x; dy = t.y - B0.y; }
      if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
      T.x = T0.x + Math.round(dx);
      T.y = T0.y + Math.round(dy);
    } else if (mode === 'mesh') { // a point of the grid, a corner, or a side (Shift: straight)
      let wx = p.x - p0.x, wy = p.y - p0.y;
      if (e.shiftKey) { if (Math.abs(wx) > Math.abs(wy)) wy = 0; else wx = 0; }
      const M = selDrag.M0, n = M.n, H = selDrag.h, dx = (wx * cos + wy * sin) / T0.sx, dy = (-wx * sin + wy * cos) / T0.sy;
      const near = (a, t) => (a === 0.5 ? 1 : a ? t : 1 - t); // a corner pulls everything towards it evenly; a side moves as one
      sel.mesh = { n, P: M.P.map(([x, y], i) => { const k = H.i !== undefined ? +(i === H.i) : near(H.u, (i % n) / (n - 1)) * near(H.v, Math.floor(i / n) / (n - 1)); return [x + dx * k, y + dy * k]; }) };
      if (['Move selection', 'Distort', 'Warp'].includes(sel.label)) sel.label = selEdit === 'warp' ? 'Warp' : 'Distort';
    } else if (mode === 'scale') { // the opposite corner or side stays where it is (Alt or "From the centre": the middle does)
      const mid = selSet.center !== e.altKey, keep = hx && hy && selSet.keep !== e.shiftKey, w = sel.box.w, h = sel.box.h, k2 = mid ? 2 : 1;
      const dx = ((p.x - p0.x) * cos + (p.y - p0.y) * sin) * k2, dy = (-(p.x - p0.x) * sin + (p.y - p0.y) * cos) * k2;
      const vx = hx * w * T0.sx, vy = hy * h * T0.sy; // from the side that stays to the handle
      let sx = T0.sx, sy = T0.sy;
      if (keep) {
        const k = ((vx + dx) * vx + (vy + dy) * vy) / (vx * vx + vy * vy || 1);
        sx *= k; sy *= k;
      } else {
        if (hx) sx = (vx + dx) / (hx * w);
        if (hy) sy = (vy + dy) / (hy * h);
        if (!T0.rot) { if (hx) sx = Math.round(sx * w) / w; if (hy) sy = Math.round(sy * h) / h; } // whole pixels: sharp edges
      }
      const lim = (v, n) => Math.sign(v || 1) * Math.max(1 / n, Math.min(50, Math.abs(v)));
      T.sx = lim(sx, w); T.sy = lim(sy, h);
      const mx = mid ? 0 : hx * w * (T.sx - T0.sx) / 2, my = mid ? 0 : hy * h * (T.sy - T0.sy) / 2;
      T.x = T0.x + mx * cos - my * sin; T.y = T0.y + mx * sin + my * cos;
    } else {
      const ox = sel.box.x + sel.box.w / 2 + T0.x, oy = sel.box.y + sel.box.h / 2 + T0.y;
      const a = T0.rot + (Math.atan2(p.y - oy, p.x - ox) - Math.atan2(p0.y - oy, p0.x - ox)) * 180 / Math.PI;
      const v = e.shiftKey ? Math.round(a / 15) * 15 : Math.round(a * 2) / 2;
      T.rot = ((v + 180) % 360 + 360) % 360 - 180;
    }
    render();
    updateSelPanel();
  }

  function finishPoly() {
    if (!marquee || marquee.mode !== 'poly') return;
    if (marquee.pts.length < 3) { setStatus('A polygon needs at least three corners'); return; }
    marquee.done = true;
    endSelect();
  }
  stage.addEventListener('dblclick', () => { if (marquee && marquee.mode === 'poly' && marquee.pts.length >= 3) finishPoly(); });
  function cancelMarquee() { marquee = null; updateSelPanel(); drawOverlay(); }
  // A second finger came down (pinch) or the system took the pointer: nothing half-done stays
  function cancelSelectDrag() {
    if (selDrag) { selBack(sel.hist.pop()); selDrag = null; refresh(); return true; }
    if (!marquee) return false;
    if (marquee.mode === 'poly' && marquee.pts.length > 1) { marquee.pts.pop(); drawOverlay(); } else cancelMarquee();
    return true;
  }

  // ----- Magnetic lasso: the line clings to the edges of the drawing -----
  // How strong the edge is at every pixel (0-1), in what the lasso looks at
  function edgeMap() {
    const W = state.w, H = state.h, c = makeCanvas(), g = c.getContext('2d'), cel = curLayer().cels && curLayer().cels[state.frame];
    if (selSet.allLayers || !cel || !contentBox(cel)) composite(g, state.frame);
    else { g.fillStyle = state.bg; g.fillRect(0, 0, W, H); g.drawImage(cel, 0, 0); }
    const d = g.getImageData(0, 0, W, H).data, m = new Float32Array(W * H);
    for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) {
      const l = (x ? i - 1 : i) * 4, r = (x < W - 1 ? i + 1 : i) * 4, u = (y ? i - W : i) * 4, b = (y < H - 1 ? i + W : i) * 4;
      let best = 0;
      for (let k = 0; k < 3; k++) best = Math.max(best, Math.abs(d[r + k] - d[l + k]) + Math.abs(d[b + k] - d[u + k]));
      m[i] = Math.min(1, best / 255);
    }
    return { m, W, H };
  }
  function snapEdge(E, p) { // the strongest, nearest edge within reach
    const R = Math.max(1, selSet.reach), X = Math.max(0, Math.min(E.W - 1, Math.floor(p.x))), Y = Math.max(0, Math.min(E.H - 1, Math.floor(p.y)));
    let best = 0, bx = X, by = Y;
    for (let y = Math.max(0, Y - R); y <= Math.min(E.H - 1, Y + R); y++) for (let x = Math.max(0, X - R); x <= Math.min(E.W - 1, X + R); x++) {
      const r = Math.hypot(x - X, y - Y), v = E.m[y * E.W + x];
      if (r > R || v * 100 < selSet.contrast) continue;
      const s = v * (1 - 0.7 * r / R);
      if (s > best) { best = s; bx = x; by = y; }
    }
    return { x: bx + 0.5, y: by + 0.5 };
  }
  function edgePath(E, A, B) { // the cheapest way from A to B, where walking along an edge costs least
    const pad = 12, ax = Math.floor(A.x), ay = Math.floor(A.y), bx = Math.floor(B.x), by = Math.floor(B.y);
    const x0 = Math.max(0, Math.min(ax, bx) - pad), y0 = Math.max(0, Math.min(ay, by) - pad), x1 = Math.min(E.W - 1, Math.max(ax, bx) + pad), y1 = Math.min(E.H - 1, Math.max(ay, by) + pad);
    const w = x1 - x0 + 1, h = y1 - y0 + 1;
    if (w * h > 90000) return [B]; // a long jump: straight
    const cost = new Int32Array(w * h).fill(0x7fffffff), from = new Int32Array(w * h).fill(-1), queue = [];
    const s = (ay - y0) * w + ax - x0, t = (by - y0) * w + bx - x0;
    cost[s] = 0; queue[0] = [s];
    for (let c = 0, found = false; c < queue.length && !found; c++) {
      const q = queue[c] || [];
      for (let n = 0; n < q.length; n++) {
        const i = q[n];
        if (cost[i] !== c) continue;
        if (i === t) { found = true; break; }
        const x = i % w, y = (i - x) / w;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const X = x + dx, Y = y + dy;
          if ((!dx && !dy) || X < 0 || Y < 0 || X >= w || Y >= h) continue;
          const j = Y * w + X, v = c + Math.round((2 + 30 * (1 - Math.min(1, E.m[(Y + y0) * E.W + X + x0] * 1.5))) * (dx && dy ? 1.414 : 1));
          if (v < cost[j]) { cost[j] = v; from[j] = i; (queue[v] || (queue[v] = [])).push(j); }
        }
      }
    }
    const out = [];
    for (let i = t; i >= 0 && i !== s; i = from[i]) out.push({ x: i % w + x0 + 0.5, y: Math.floor(i / w) + y0 + 0.5 });
    return out.reverse();
  }
  function magneticMove(m, p) {
    const q = snapEdge(m.edges, p);
    if (Math.hypot(q.x - m.p1.x, q.y - m.p1.y) < 1) return;
    m.p1 = q;
    const path = edgePath(m.edges, m.anchor, q);
    m.pts = m.fixed.concat(path);
    if (path.length > 45) { const n = path.length - 12; m.fixed.push(...path.slice(0, n)); m.anchor = path[n - 1]; } // the older part stays put
    else if (path.length === 1 && Math.hypot(q.x - m.anchor.x, q.y - m.anchor.y) > 45) { m.fixed.push(q); m.anchor = q; }
  }
  // Even out a hand-drawn loop: equal steps, then each point moves towards its neighbours
  function smoothLoop(pts, k) {
    if (k <= 0 || pts.length < 5) return pts;
    const step = 3 / state.zoom;
    let Q = [];
    pts.forEach((a, i) => {
      const b = pts[(i + 1) % pts.length], n = Math.min(400, Math.max(1, Math.round(Math.hypot(b.x - a.x, b.y - a.y) / step)));
      for (let s = 0; s < n; s++) Q.push([a.x + (b.x - a.x) * s / n, a.y + (b.y - a.y) * s / n]);
    });
    for (let r = Math.round(k * 0.6) + 1; r > 0; r--) Q = Q.map((q, i) => { const a = Q[(i + Q.length - 1) % Q.length], b = Q[(i + 1) % Q.length]; return [(a[0] + 2 * q[0] + b[0]) / 4, (a[1] + 2 * q[1] + b[1]) / 4]; });
    return Q.map(([x, y]) => ({ x, y }));
  }

  // Magic wand: the area of nearly the same colour around the point clicked (or that colour everywhere)
  function wandSelect(p, op) {
    const W = state.w, H = state.h, f = state.frame, x = Math.floor(p.x), y = Math.floor(p.y);
    if (x < 0 || y < 0 || x >= W || y >= H) { setStatus('Click inside the stage'); return; }
    if (selSet.auto && !selSet.allLayers && op === 'new') {
      findLayerFor(l => !selBlockReason(l, f, true) && !!l.cels[f] && (isVector(l) ? lineAt(l, f, p) >= 0 : l.cels[f].getContext('2d').getImageData(x, y, 1, 1).data[3] > 9));
    }
    const layer = curLayer(), why = selBlockReason(layer, f, true);
    if (why) { setStatus(why); return; }
    if (isVector(layer)) { // the line clicked, or every line of its colour
      const i = lineAt(layer, f, p), v = vecOf(layer.cels[f]) || [], col = s => (s.closed && s.fill ? s.fill : s.color);
      pickLines(layer, i < 0 ? [] : selSet.contig ? [i] : v.map((s, j) => j).filter(j => col(v[j]) === col(v[i])), op);
      refresh();
      return;
    }
    const had = op !== 'new' && sel ? selAreaNow() : null; // before the piece goes back into the drawing
    if (sel) dropSelection();
    const back = msg => { if (had) selectArea(layer, f, had); refresh(); setStatus(msg); };
    let src = layer.cels[f];
    if (selSet.allLayers) { src = makeCanvas(); composite(src.getContext('2d'), f); }
    if (!src) { back('Nothing is drawn here on this layer'); return; }
    const d = src.getContext('2d').getImageData(0, 0, W, H).data, s0 = (y * W + x) * 4, T = state.wandTol, t = [d[s0], d[s0 + 1], d[s0 + 2], d[s0 + 3]];
    if (t[3] < 10) { back('That spot is empty. Click a colour in the drawing.'); return; }
    const near = i => Math.abs(d[i] - t[0]) <= T && Math.abs(d[i + 1] - t[1]) <= T && Math.abs(d[i + 2] - t[2]) <= T && Math.abs(d[i + 3] - t[3]) <= Math.max(T, 40);
    let a = new Uint8ClampedArray(W * H), n = 0;
    if (selSet.contig) {
      const stack = [y * W + x];
      while (stack.length) {
        const q = stack.pop();
        if (a[q] || !near(q * 4)) continue;
        a[q] = 255; n++;
        const qx = q % W;
        if (qx > 0) stack.push(q - 1);
        if (qx < W - 1) stack.push(q + 1);
        if (q >= W) stack.push(q - W);
        if (q < W * (H - 1)) stack.push(q + W);
      }
    } else for (let i = 0; i < a.length; i++) if (near(i * 4)) { a[i] = 255; n++; }
    if (selSet.feather > 0) a = blurArea(a, W, H, selSet.feather);
    if (had) a = combineArea(op, had, a);
    const ok = selectArea(layer, f, a);
    refresh();
    setStatus(ok ? `Selected ${n} pixels of that colour. Drag to move, or Delete, Copy, Fill…` : 'Nothing is left in the selection');
  }

  function endSelect() {
    if (selDrag) { selDrag = null; if (sel && sel.hist.length && sameStep(sel.hist[sel.hist.length - 1])) sel.hist.pop(); refresh(); return; }
    if (marquee && marquee.mode === 'poly' && !marquee.done) return; // still adding corners
    const m = marquee, z = state.zoom, W = state.w, H = state.h;
    marquee = null;
    let a = null;
    if (m.mode === 'rect' || m.mode === 'ellipse') {
      const B = marqueeBox(m);
      if (B.w * z >= 3 && B.h * z >= 3) {
        if (m.mode === 'ellipse') a = shapeArea(g => g.ellipse(B.x + B.w / 2, B.y + B.h / 2, B.w / 2, B.h / 2, 0, 0, Math.PI * 2));
        else { const x = Math.floor(B.x + 0.02), y = Math.floor(B.y + 0.02); a = shapeArea(g => g.rect(x, y, Math.ceil(B.x + B.w - 0.02) - x, Math.ceil(B.y + B.h - 0.02) - y)); }
      }
    } else {
      let pts = m.pts;
      if (m.mode === 'magnetic' && pts.length > 2) pts = pts.concat(edgePath(m.edges, pts[pts.length - 1], m.p0));
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      pts.forEach(q => { x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); y0 = Math.min(y0, q.y); y1 = Math.max(y1, q.y); });
      if (pts.length >= 3 && (x1 - x0) * z >= 3 && (y1 - y0) * z >= 3) {
        if (m.mode !== 'poly') pts = smoothLoop(pts, m.mode === 'lasso' ? selSet.smooth : Math.min(6, selSet.smooth));
        a = shapeArea(g => tracePath(g, pts, 0, 0));
      }
    }
    let made = false;
    if (a) {
      if (selSet.feather > 0) a = blurArea(a, W, H, selSet.feather);
      made = useArea(a, m.op);
    } else { // only a click: on a vector layer it picks the line there
      const f = state.frame, at = l => isVector(l) && !selBlockReason(l, f, true) && lineAt(l, f, m.p0) >= 0;
      if (selSet.auto && m.op === 'new') findLayerFor(at);
      const l = curLayer(), why = selBlockReason(l, f, true);
      if (why) setStatus(why); else if (at(l)) pickLines(l, [lineAt(l, f, m.p0)], m.op);
    }
    refresh();
    if (made && sel) {
      setStatus(sel.empty ? 'Selected an empty area. You can paint inside it: pick the Brush.'
        : 'Selected. Drag it to move, drag a corner or side to scale, the round handle to turn. Enter when done, Ctrl+Z to go back.');
    }
  }

  function selectAll() {
    if (sel) dropSelection();
    const layer = curLayer(), f = state.frame;
    const reason = selBlockReason(layer, f, true);
    if (reason) { setStatus(reason); return; }
    const box = layer.cels[f] && contentBox(layer.cels[f]);
    if (!box) { setStatus('Nothing is drawn on this layer in this frame'); return; }
    if (state.tool !== 'select') setTool('select');
    if (isVector(layer)) { pickLines(layer, (vecOf(layer.cels[f]) || []).map((_, i) => i), 'new'); refresh(); return; }
    selectArea(layer, f, new Uint8ClampedArray(state.w * state.h).fill(255), true);
    refresh();
    setStatus('Selected everything on this layer in this frame');
  }
  function deselect() {
    if (marquee) cancelMarquee();
    if (sel) dropSelection(); else if (vecSelOn()) { vsel = null; refresh(); }
  }
  function reselect() {
    if (!lastArea || lastArea.w !== state.w || lastArea.h !== state.h) { setStatus('There is no earlier selection to bring back'); return; }
    if (state.tool !== 'select') setTool('select');
    useArea(lastArea.a, 'new', true);
    refresh();
  }
  // Change the selected area itself: grow, shrink, smooth, feather, border, invert
  function refineSelection(how) {
    if (vecSelOn() && how === 'invert') {
      const had = vecPicks();
      pickLines(curLayer(), vsel.cel.vec.map((_, i) => i).filter(i => !had.includes(i)), 'new');
      refresh();
      return;
    }
    if (!sel) { if (how === 'invert') selectAll(); else setStatus('Select something first'); return; }
    const W = state.w, H = state.h, n = Math.max(1, selSet.amount), a = selAreaNow(), layer = sel.layer, f = sel.frame;
    const b = how === 'invert' ? invertArea(a) : how === 'grow' ? growArea(a, W, H, n) : how === 'shrink' ? shrinkArea(a, W, H, n) : how === 'feather' ? blurArea(a, W, H, n)
      : how === 'smooth' ? blurArea(a, W, H, n * 2).map(v => (v - 128) * (1 + n) + 128) : combineArea('subtract', growArea(a, W, H, n / 2), shrinkArea(a, W, H, n / 2));
    if (!areaBox(b, W, H)) { setStatus('Nothing would be left in the selection'); return; }
    dropSelection();
    selectArea(layer, f, b);
    refresh();
    setStatus({ invert: 'Selected everything else', grow: `Selection ${n} px bigger`, shrink: `Selection ${n} px smaller`, feather: `Edges softened by ${n} px`, smooth: 'Selection edges smoothed', border: `Selected a ${n} px border` }[how]);
  }
  // Paint the area with the current colour, or draw a line along its edge
  function paintSelection(edge) {
    if (!sel && !vecSelOn()) return;
    noteColor(state.color);
    if (!sel) {
      editVecShape(edge ? 'Outline lines' : 'Fill lines', (v, i) => {
        if (edge) Object.assign(v[i], { line: true, color: state.color, size: state.size });
        else if (v[i].closed) { v[i].fill = state.color; v[i].fillAlpha = state.alpha; delete v[i].grad; } else v[i].color = state.color;
      });
      return;
    }
    const W = state.w, H = state.h, a = selAreaNow(), layer = sel.layer, f = sel.frame, half = Math.max(0.5, state.size / 2);
    dropSelection();
    const before = celData(layer, f), g = getCel(layer, f, true).getContext('2d');
    g.save();
    g.globalAlpha = state.alpha;
    g.drawImage(alphaCanvas(edge ? combineArea('subtract', growArea(a, W, H, half), shrinkArea(a, W, H, half)) : a, W, H, state.color), 0, 0);
    g.restore();
    commit(celAction(edge ? 'Outline selection' : 'Fill selection', layer, f, before, g.getImageData(0, 0, W, H)));
    selectArea(layer, f, a);
    if (sel) sel.acted = true;
    refresh();
    setStatus(edge ? 'Drew a line along the edge of the selection' : 'Filled the selection');
  }
  function duplicateSelection(by = 12) {
    if (vecSelOn()) { const v = vsel.cel.vec; pasteLines(vPicked().map(i => v[i]), by, 'Duplicate lines'); return; }
    if (!sel) return;
    const r = renderSelection(sel);
    dropSelection();
    pasteCanvas(r.canvas, { x: r.x + by, y: r.y + by });
    if (sel) { sel.label = 'Duplicate'; setStatus('Duplicated. Drag the copy into place, then press Enter.'); }
  }
  // The piece on a layer of its own, for as many frames as the drawing it came from lasts
  function selectionToLayer(cut) {
    if (!sel) return;
    const src = sel.layer, f = sel.frame, a = selAreaNow(), c = makeCanvas();
    drawFloat(c.getContext('2d'), sel);
    if (isEmpty(c)) { setStatus('There is nothing drawn in the selection'); return; }
    let from = f;
    while (isHeld(src, from)) from--;
    const to = spanEnd(src, f), nl = makeLayer(`${src.name} ${cut ? 'part' : 'copy'}`);
    groupUndo(cut ? 'Cut to new layer' : 'Copy to new layer', () => {
      if (cut) deleteSelection(); else dropSelection();
      addLayerWithCels('New layer', nl, new Array(Math.max(1, to - from + 1)).fill(c), from);
    });
    state.frame = f;
    if (curLayer() === nl) { selectArea(nl, f, a); if (sel) sel.acted = false; }
    refresh();
    setStatus(`${cut ? 'Moved' : 'Copied'} to the new layer "${nl.name}"`);
  }

  // The selection as it looks now (moved/scaled/rotated), as a separate picture.
  function renderSelection(s) {
    if (s.mesh) {
      const m = meshCanvas(s), B = contentBox(m.canvas) || { x: 0, y: 0, w: 1, h: 1 }, c = makeCanvas(B.w, B.h);
      c.getContext('2d').drawImage(m.canvas, -B.x, -B.y);
      return { canvas: c, x: m.x + B.x, y: m.y + B.y };
    }
    const g = selGeom(s);
    const pts = [[-g.hw, -g.hh], [g.hw, -g.hh], [g.hw, g.hh], [-g.hw, g.hh]].map(([x, y]) => g.toWorld(x, y));
    const x0 = Math.floor(Math.min(...pts.map(q => q.x)) + 1e-6), y0 = Math.floor(Math.min(...pts.map(q => q.y)) + 1e-6);
    const x1 = Math.ceil(Math.max(...pts.map(q => q.x)) - 1e-6), y1 = Math.ceil(Math.max(...pts.map(q => q.y)) - 1e-6);
    const c = makeCanvas(Math.max(1, x1 - x0), Math.max(1, y1 - y0)), ctx = c.getContext('2d');
    ctx.translate(-x0, -y0);
    drawFloat(ctx, s);
    return { canvas: c, x: x0, y: y0 };
  }

  // Also put it on the system clipboard as a picture, so it can be pasted into other apps.
  function toSystemClipboard(c) {
    try {
      if (navigator.clipboard && window.ClipboardItem && window.isSecureContext) {
        const blob = new Promise(res => c.toBlob(res, 'image/png'));
        navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]).catch(() => {});
      }
    } catch (e) { /* the app's own clipboard still works */ }
  }
  function copySelection() {
    if (vecSelOn()) { copyLines(); return true; }
    if (!sel) return false;
    clipboard = renderSelection(sel);
    vecClip = null;
    clipMaybeReplaced = false;
    toSystemClipboard(clipboard.canvas);
    updateSelPanel();
    setStatus('Copied. Paste with Ctrl+V on any frame or layer, or in another app.');
    return true;
  }

  function deleteSelection(label = 'Delete selection') {
    if (vecSelOn()) { deleteVecShape(); return; }
    if (!sel) return;
    sel.float = makeCanvas(1, 1);
    sel.mesh = null;
    sel.box = { x: sel.box.x, y: sel.box.y, w: 1, h: 1 };
    sel.changed = true;
    sel.label = label;
    dropSelection();
  }
  const cutSelection = () => { if (copySelection()) { deleteSelection('Cut'); setStatus('Cut. Paste with Ctrl+V.'); } };

  // Paste a picture as a new floating selection on the current layer and frame.
  // With `at`, it goes to that spot (paste in place); otherwise it's centred and shrunk to fit.
  function pasteCanvas(src, at) {
    if (sel) dropSelection();
    const layer = curLayer(), f = state.frame;
    const reason = selBlockReason(layer, f);
    if (reason) { setStatus(reason); return; }
    if (state.tool !== 'select') setTool('select');
    const float = makeCanvas(src.width, src.height);
    float.getContext('2d').drawImage(src, 0, 0);
    const fit = at ? 1 : Math.min(1, state.w / src.width, state.h / src.height);
    const x = at ? at.x : Math.round((state.w - src.width) / 2), y = at ? at.y : Math.round((state.h - src.height) / 2);
    sel = {
      layer, frame: f, box: { x, y, w: src.width, h: src.height }, float, hist: [],
      T: { ...identSel(), sx: fit, sy: fit }, before: celData(layer, f), label: 'Paste', changed: true,
    };
    selEdit = 'box';
    sel.first = selNow();
    refresh();
    setStatus('Pasted. Drag it into place, then press Enter.');
  }
  function pasteClip() {
    if (vecClip && isVector(curLayer())) { pasteLines(vecClip, 0, 'Paste lines'); setStatus('Lines pasted. Drag them into place.'); }
    else if (clipboard) pasteCanvas(clipboard.canvas, { x: clipboard.x, y: clipboard.y });
  }

  async function handlePaste(e) {
    if (e.target.matches && e.target.matches('input, textarea')) return;
    if (document.querySelector('dialog[open]')) return;
    const item = [...((e.clipboardData && e.clipboardData.items) || [])].find(i => i.type.startsWith('image/'));
    const file = item && item.getAsFile();
    if (!file && !clipboard) return;
    e.preventDefault();
    stopPlay();
    if (file && (clipMaybeReplaced || !clipboard)) {
      try {
        const bmp = await createImageBitmap(file);
        // Our own copy comes back from the system clipboard at the same size: keep its position.
        if (clipboard && bmp.width === clipboard.canvas.width && bmp.height === clipboard.canvas.height) pasteClip();
        else pasteCanvas(bmp, null);
        bmp.close();
        return;
      } catch (err) { if (!clipboard) { setStatus('That picture could not be pasted'); return; } }
    }
    pasteClip();
  }
  document.addEventListener('paste', handlePaste);
  window.addEventListener('blur', () => { clipMaybeReplaced = true; });

  // ----- Arrow keys: move what is selected, or else the drawing, by 1 pixel (Shift: 10) -----
  // Presses close together are one undo step.
  const NUDGE = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  let nudged = null; // the last nudge: { act (its undo step), at, what, … }
  const lastStep = () => undoStack[undoStack.length - 1];
  const nudgeGoesOn = what => !!nudged && nudged.act === lastStep() && nudged.what === what;
  function nudgeStep(what, fn) { // run a change that commits; join it to the nudge just before it
    const join = nudgeGoesOn(what) && performance.now() - nudged.at < 900, n = undoStack.length;
    fn();
    if (undoStack.length > n && join) {
      const a = undoStack.pop(), b = undoStack.pop(), acts = (b.acts || [b]).concat(a);
      undoStack.push({ label: b.label, acts, do() { acts.forEach(x => x.do()); }, undo() { acts.slice().reverse().forEach(x => x.undo()); } });
      refresh();
    }
    nudged = { act: lastStep(), at: performance.now(), what };
  }
  function nudge(dx, dy) {
    if (busy() || textEdit || pen) return;
    const l = curLayer(), f = state.frame, say = d => setStatus(d + ': arrow keys move it by 1 pixel, with Shift by 10');
    if (soundPicked && selSound) { if (dx) setSoundStart(selSound, Math.max(0, selSound.start + dx)); return; }
    if (state.tool === 'points' && vselShape()) { // the picked point, or the picked lines
      const pt = vBoxOn() ? -1 : vsel.pt;
      nudgeStep('lines' + pt, () => {
        if (pt < 0) transformPicked('Nudge lines', [1, 0, 0, 1, dx, dy], 0);
        else editVecShape('Nudge point', (v, i) => { const q = v[i].pts[pt]; q[0] += dx; q[1] += dy; });
      });
      return;
    }
    const why = l.type === 'folder' ? `"${l.name}" is a folder. Click a layer inside it.` : !shown(l) ? `"${l.name}" is hidden` : isLocked(l) ? `"${l.name}" is locked: unlock it to move its drawing`
      : l.skin ? `"${l.name}" has bones: pose it with the Bone tool (K)` : f >= state.frameCount ? 'There is nothing on this frame' : '';
    if (why) { setStatus(why); return; }
    if (l.inst) {
      if (f < l.inst.start || f > l.inst.end) { setStatus('The symbol copy is not on this frame'); return; }
      nudgeStep(l, () => moveCopyBy(l, f, dx, dy, 'Nudge symbol')); say('Symbol copy');
      return;
    }
    if (tweenAt(l, f)) { // the tween's key here, as with the Move tool
      const ed = editTarget();
      if (!ed) { setStatus('This frame is made by the shape tween. Move the drawing on its first frame or on the keyframe after it.'); return; }
      const b = pickT(ed.T), a = { ...b, x: b.x + dx, y: b.y + dy };
      nudgeStep(ed.tw, () => {
        if (ed.which) { commitTransform(ed.layer, ed.tw, ed.which, b, a, 'Nudge tween'); return; }
        const q = segmentKey(ed.tw, f), sk = keyOf(ed.tw, q);
        addTweenKey(l, ed.tw, { f, ...a, ease: q === 'from' ? ed.tw.ease : sk.ease, curve: q === 'from' ? ed.tw.curve : sk.curve });
      });
      return;
    }
    nudgeDrawing(l, f, dx, dy);
  }
  // The drawing on this frame (or on every selected keyframe). Always moved from the picture it
  // started as, so parts pushed off the stage come back when you go the other way.
  function nudgeDrawing(l, f, dx, dy) {
    const what = `${l.id}:${f}:${state.editMulti}:${JSON.stringify(tlSel)}`, goesOn = nudgeGoesOn(what);
    let items = goesOn ? nudged.items : null;
    if (!items) {
      const cel = l.cels[f];
      items = multiMoveTargets(l);
      if (!items) {
        if (!cel) { setStatus('Nothing is drawn on this frame'); return; }
        if (isVector(l) && cel.vec) items = [{ layer: l, f, cel, vec: cloneVec(cel.vec) }];
        else { const copy = makeCanvas(); copy.getContext('2d').drawImage(cel, 0, 0); items = [{ layer: l, f, cel, copy, before: celData(l, f) }]; }
      }
      items.forEach(m => { if (m.vec) { m.texts = (m.cel.texts || []).map(t => ({ ...t })); m.before = { vec: m.vec, texts: m.texts }; } });
    }
    const X = (goesOn ? nudged.dx : 0) + dx, Y = (goesOn ? nudged.dy : 0) + dy, join = goesOn && performance.now() - nudged.at < 900;
    const befores = join ? nudged.befores : goesOn ? nudged.afters : items.map(m => m.before);
    const afters = items.map(m => {
      if (m.vec) { const v = cloneVec(m.vec); v.forEach(sh => transformShape(sh, [1, 0, 0, 1, X, Y], 0)); return { vec: v, texts: m.texts.map(t => ({ ...t, x: t.x + X, y: t.y + Y })) }; }
      const c = makeCanvas(), g = c.getContext('2d');
      g.drawImage(m.copy, X, Y);
      return g.getImageData(0, 0, state.w, state.h);
    });
    const putVec = (m, o) => { const c = m.layer.cels[m.f] || getCel(m.layer, m.f, true); c.vec = cloneVec(o.vec); if (o.texts.length) c.texts = o.texts.map(t => ({ ...t })); rasterVec(c); };
    const acts = items.map((m, i) => (m.vec ? { do() { putVec(m, afters[i]); }, undo() { putVec(m, befores[i]); } } : celAction('', m.layer, m.f, befores[i], afters[i])));
    const li = state.layers.indexOf(l), here = () => { state.frame = f; state.layer = li; };
    if (join) undoStack.pop();
    const act = { label: items.length > 1 ? `Nudge drawings on ${items.length} frames` : 'Nudge drawing', do() { acts.forEach(a => a.do()); here(); }, undo() { acts.slice().reverse().forEach(a => a.undo()); here(); } };
    commit(act);
    nudged = { act, at: performance.now(), what, items, dx: X, dy: Y, befores, afters };
    setStatus(`Moved ${X}, ${Y} pixels. Arrow keys: 1 pixel, with Shift: 10. The , and . keys change the frame.`);
  }
  let selNudge = { s: null, at: 0 };
  function nudgeSelection(dx, dy) {
    if (!sel) { nudgeStep('lines', () => transformPicked('Nudge lines', [1, 0, 0, 1, dx, dy], 0)); return; }
    if (selNudge.s !== sel || performance.now() - selNudge.at > 900) selStep();
    selNudge = { s: sel, at: performance.now() };
    sel.T.x += dx; sel.T.y += dy;
    render();
    updateSelPanel();
  }

  // Keys that work on a selection. Returns true if the key was used.
  function handleSelectionKey(e) {
    const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey, use = fn => { e.preventDefault(); fn(); return true; };
    if (marquee) { // while drawing one
      const poly = marquee.mode === 'poly', back = () => { if (poly && marquee.pts.length > 1) { marquee.pts.pop(); drawOverlay(); } else cancelMarquee(); };
      if (e.key === 'Escape') return use(() => { cancelMarquee(); setStatus('Selection cancelled'); });
      if (mod && k === 'z') return use(back);
      if (poly && e.key === 'Enter') return use(finishPoly);
      if (poly && (e.key === 'Backspace' || e.key === 'Delete')) return use(back);
    }
    if (mod && e.altKey) return false; // Ctrl+Alt+…: frame commands
    if (mod && k === 'a' && !e.shiftKey) return use(selectAll);
    if (mod && k === 'v' && !e.shiftKey) return true; // the browser's paste event does the work
    if (!sel && !vecSelOn()) return false;
    if (mod && e.shiftKey && k === 'i') return use(() => refineSelection('invert'));
    if (mod && e.shiftKey && k === 'a') return use(deselect);
    if (mod && e.shiftKey && k === 'd') return use(() => duplicateSelection());
    if (mod && k === 'c' && !e.shiftKey) return use(copySelection);
    if (mod && k === 'x' && !e.shiftKey) return use(cutSelection);
    if (mod && k === 'z' && !e.shiftKey && sel) return use(undoSelection);
    if (mod) return false;
    if (e.key === 'Delete' || e.key === 'Backspace') return use(() => deleteSelection());
    if (e.key === 'Enter' || e.key === 'Escape') return use(() => { deselect(); setStatus('Selection put down'); });
    const step = e.shiftKey ? 10 : 1;
    if (NUDGE[e.key] && !e.altKey && !(e.target.matches && e.target.matches('input'))) return use(() => nudgeSelection(NUDGE[e.key][0] * step, NUDGE[e.key][1] * step));
    return false;
  }
  // Keys that only change the view or the selection tool: a floating piece stays up
  const keepsSelection = e => !e.ctrlKey && !e.metaKey && (['Shift', 'Control', 'Alt', 'Meta', 'CapsLock', ' ', '+', '=', '-', '0'].includes(e.key) || /^(b|e|x|s|l)$/i.test(e.key) || e.key === 'N'); // (N: Shift+N, the pencil)

  // The outline moves ("marching ants") while something is selected, unless the device asks for less motion.
  let antsAt = 0, antsTimer = 0;
  const calm = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
  function marchAnts() {
    if (antsTimer || calm.matches) return;
    antsTimer = setTimeout(() => {
      antsTimer = 0;
      if (state.tool !== 'select' || (!sel && !marquee) || state.playing) return;
      if (document.hidden) { marchAnts(); return; }
      antsAt = (antsAt + 1) % 8;
      drawOverlay();
    }, document.hidden ? 1000 : 120);
  }
  function drawSelectionOverlay() {
    const z = state.zoom;
    const ants = path => {
      octx.lineWidth = 1.2 / z;
      octx.setLineDash([]);
      octx.strokeStyle = 'rgba(255,255,255,.95)';
      octx.stroke(path);
      octx.setLineDash([4 / z, 4 / z]);
      octx.lineDashOffset = -antsAt / z;
      octx.strokeStyle = 'rgba(0,0,0,.95)';
      octx.stroke(path);
      octx.setLineDash([]);
      octx.lineDashOffset = 0;
    };
    if (sel || marquee) marchAnts();
    if (sel && sel.frame === state.frame && sel.layer === curLayer() && selEdit !== 'box') {
      const M = meshNow(), g = selGeom(sel), r = (selTouch ? 7 : 4.5) / z;
      if (selEdit === 'warp') { octx.lineWidth = 1 / z; octx.strokeStyle = 'rgba(79,140,255,.6)'; octx.stroke(meshBorder(M, g, true)); }
      ants(meshBorder(M, g));
      octx.lineWidth = 1.4 / z; octx.strokeStyle = '#4f8cff';
      meshHandles().forEach(h => {
        octx.fillStyle = h.edge ? '#fff' : '#bcd4ff';
        octx.beginPath();
        if (selEdit === 'warp') octx.arc(h.x, h.y, r, 0, Math.PI * 2); else octx.rect(h.x - r, h.y - r, 2 * r, 2 * r);
        octx.fill(); octx.stroke();
      });
    } else if (sel && sel.frame === state.frame && sel.layer === curLayer()) {
      const g = selGeom(sel), world = new Path2D();
      world.addPath(selOutline(sel), new DOMMatrix([g.cos * sel.T.sx, g.sin * sel.T.sx, -g.sin * sel.T.sy, g.cos * sel.T.sy, g.ox, g.oy]));
      const at = (x, y) => g.toWorld(x * g.hw, y * g.hh), box = [at(-1, -1), at(1, -1), at(1, 1), at(-1, 1)];
      octx.lineWidth = 1 / z;
      octx.strokeStyle = '#4f8cff';
      octx.beginPath(); box.forEach((q, i) => (i ? octx.lineTo(q.x, q.y) : octx.moveTo(q.x, q.y))); octx.closePath(); octx.stroke();
      ants(world);
      const hs = (selTouch ? 10 : 7) / z, sw = g.hw * 2 * Math.abs(sel.T.sx) * z, sh = g.hh * 2 * Math.abs(sel.T.sy) * z;
      const top = g.toWorld(0, -g.hh), rot = g.toWorld(0, -g.hh - ROT_HANDLE / (z * Math.abs(sel.T.sy || 1)));
      octx.lineWidth = 1.2 / z; octx.strokeStyle = '#4f8cff'; octx.fillStyle = '#fff';
      octx.beginPath(); octx.moveTo(top.x, top.y); octx.lineTo(rot.x, rot.y); octx.stroke();
      octx.beginPath(); octx.arc(rot.x, rot.y, (selTouch ? 7 : 5) / z, 0, Math.PI * 2); octx.fill(); octx.stroke();
      const room = selTouch ? 64 : 32; // side handles only where there is room for them
      [...box, ...(sw > room ? [at(0, -1), at(0, 1)] : []), ...(sh > room ? [at(-1, 0), at(1, 0)] : [])].forEach(q => { octx.fillRect(q.x - hs / 2, q.y - hs / 2, hs, hs); octx.strokeRect(q.x - hs / 2, q.y - hs / 2, hs, hs); });
    } else if (!sel && vecPicks().length) { if (vecEdit !== 'box') drawFreeOverlay(); else if (vBoxOn()) drawVBoxOverlay(); else drawPointsOverlay(); }
    placeSelPop();
    if (!marquee) return;
    const m = marquee, path = new Path2D(), boxy = m.mode === 'rect' || m.mode === 'ellipse';
    if (boxy) {
      const B = marqueeBox(m);
      if (m.mode === 'rect') path.rect(B.x, B.y, B.w, B.h); else path.ellipse(B.x + B.w / 2, B.y + B.h / 2, B.w / 2, B.h / 2, 0, 0, Math.PI * 2);
    } else {
      m.pts.forEach((q, i) => (i ? path.lineTo(q.x, q.y) : path.moveTo(q.x, q.y)));
      if (m.mode === 'poly' && !m.done) path.lineTo(m.near ? m.pts[0].x : m.p1.x, m.near ? m.pts[0].y : m.p1.y);
    }
    ants(path);
    if (boxy) return;
    const a = m.pts[0], b = m.mode === 'poly' ? m.p1 : m.pts[m.pts.length - 1];
    octx.strokeStyle = 'rgba(79,140,255,.75)'; octx.lineWidth = 1 / z; octx.setLineDash([2 / z, 3 / z]); // where it will close
    octx.beginPath(); octx.moveTo(b.x, b.y); octx.lineTo(a.x, a.y); octx.stroke();
    octx.setLineDash([]);
    octx.fillStyle = m.near ? '#4f8cff' : '#fff'; octx.strokeStyle = '#4f8cff';
    (m.mode === 'poly' ? m.pts : [a]).forEach((q, i) => { octx.beginPath(); octx.arc(q.x, q.y, (i === 0 ? (m.near ? 6 : 4) : 2.5) / z, 0, Math.PI * 2); octx.fill(); octx.stroke(); });
  }

  // ----- The Selection panel, and the bar in Simple mode -----
  const SEL_HINT = {
    rect: 'Drag a box. Shift while dragging: square; Alt: from the middle.', ellipse: 'Drag an oval. Shift while dragging: circle; Alt: from the middle.',
    lasso: 'Draw around what you want; letting go closes it.', poly: 'Click corner after corner. Enter or the first corner closes it; Backspace takes one back.',
    magnetic: 'Trace roughly along an edge: the line clings to it. Letting go closes it.', wand: 'Click a colour to select the area of that colour.',
  };
  const SEL_ANY = ['selFlipH', 'selFlipV', 'selCopy', 'selCut', 'selDelete', 'selDup', 'selDone', 'selFill', 'selEdge', 'selInvert', 'selX', 'selY', 'selW', 'selH', 'selRot', 'sbCopy', 'sbDup', 'sbFlip', 'sbFill', 'sbDel', 'sbDone'];
  const SEL_PIXELS = ['selGrow', 'selShrink', 'selSmooth', 'selFeather', 'selBorder', 'selToLayer', 'selCutLayer', 'selReset'];
  function updateSelPanel() {
    const panel = $('selPanel'), on = state.tool === 'select' || !!sel, vec = vecSelOn(), any = !!sel || vec;
    panel.hidden = !on;
    $('selBar').hidden = state.tool !== 'select';
    placeSelPop();
    if (!on) return;
    const mark = (b, x) => { b.classList.toggle('active', x); b.setAttribute('aria-pressed', x); };
    document.querySelectorAll('[data-selmode]').forEach(b => mark(b, b.dataset.selmode === selSet.mode));
    document.querySelectorAll('[data-selop]').forEach(b => mark(b, b.dataset.selop === selSet.op));
    document.querySelectorAll('[data-seledit]').forEach(b => { mark(b, any && b.dataset.seledit === (vec ? vecEdit : selEdit)); b.disabled = !any || !!(sel && sel.empty); });
    const onVec = isVector(curLayer());
    panel.querySelectorAll('[data-for], [data-vec]').forEach(r => { r.hidden = !!(r.dataset.for && !r.dataset.for.split(' ').includes(selSet.mode)) || !!(r.dataset.vec && (r.dataset.vec === 'only') !== onVec); });
    const T = sel && sel.T, list = vec ? vPicked() : [], r1 = v => Math.round(v * 10) / 10;
    $('selInfo').textContent = sel
      ? `${sel.box.w}×${sel.box.h}` + (T.x || T.y ? `, moved ${r1(T.x)}, ${r1(T.y)}` : '') +
        (T.sx !== 1 || T.sy !== 1 ? `, ${Math.round(Math.abs(T.sx) * 100)}%` + (Math.round(Math.abs(T.sx) * 100) !== Math.round(Math.abs(T.sy) * 100) ? ` × ${Math.round(Math.abs(T.sy) * 100)}%` : '') : '') +
        (T.rot ? `, ${r1(T.rot)}°` : '') + (T.sx < 0 ? ', flipped ⇋' : '') + (T.sy < 0 ? ', flipped ⇵' : '') + (sel.empty ? ', empty area' : '')
      : vec ? `${list.length} line${list.length === 1 ? '' : 's'} selected` : SEL_HINT[selSet.mode] + ' Ctrl+A selects everything.';
    SEL_ANY.forEach(id => { $(id).disabled = !any; });
    SEL_PIXELS.forEach(id => { $(id).disabled = !sel; });
    $('selReselect').disabled = !lastArea;
    document.querySelectorAll('[data-salign]').forEach(b => { b.disabled = !any; });
    const put = (id, v) => { const el = $(id); if (document.activeElement !== el) el.value = v; };
    if (sel) {
      const B = selBounds();
      put('selX', r1(B.x)); put('selY', r1(B.y));
      put('selW', r1(sel.box.w * Math.abs(sel.T.sx))); put('selH', r1(sel.box.h * Math.abs(sel.T.sy)));
      put('selRot', r1(sel.T.rot));
    } else if (vec) {
      const B = shapesBox(vsel.cel.vec, list);
      put('selX', r1(B.x0)); put('selY', r1(B.y0)); put('selW', r1(B.x1 - B.x0)); put('selH', r1(B.y1 - B.y0)); put('selRot', 0);
    } else ['selX', 'selY', 'selW', 'selH', 'selRot'].forEach(id => put(id, ''));
    $('selPaste').disabled = !clipboard;
  }
  // The buttons beside a selection: delete, transform, distort, warp and more. They sit under it (or
  // above, when there is no room) and step aside while you drag.
  function placeSelPop() {
    const el = $('selPop');
    if (!(sel || vecSelOn()) || state.tool !== 'select' || marquee || selDrag || vdrag || ftDrag || state.playing || (dockOpen() && overStage())) { if (!el.hidden) el.hidden = true; return; }
    let B;
    if (sel) B = selBounds(); else { const b = shapesBox(vsel.cel.vec, vPicked()); B = { x: b.x0, y: b.y0, w: b.x1 - b.x0, h: b.y1 - b.y0 }; }
    const C = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([a, b]) => clientOf(B.x + a * B.w, B.y + b * B.h)), A = $('stageArea').getBoundingClientRect();
    const x0 = Math.min(...C.map(q => q.x)), x1 = Math.max(...C.map(q => q.x)), y0 = Math.min(...C.map(q => q.y)), y1 = Math.max(...C.map(q => q.y));
    el.hidden = false;
    const w = el.offsetWidth, h = el.offsetHeight, rail = simpleOn ? $('ssRail').getBoundingClientRect().right : A.left, floor = simpleOn && !$('selBar').hidden ? $('selBar').getBoundingClientRect().top : A.bottom;
    const left = Math.max(rail, A.left) + 6, right = Math.max(left + w, A.right - 6);
    let y = y1 + 16;
    if (y + h > floor - 6) { y = y0 - h - ROT_HANDLE - 18; if (y < A.top + 6) y = floor - h - 6; }
    const pos = [Math.round(Math.max(left, Math.min(right - w, (x0 + x1) / 2 - w / 2))) + 'px', Math.round(Math.max(A.top + 6, y)) + 'px'];
    if (el.style.left !== pos[0]) el.style.left = pos[0];
    if (el.style.top !== pos[1]) el.style.top = pos[1];
  }
  $('stageArea').addEventListener('scroll', () => { if (!$('selPop').hidden) placeSelPop(); });
  function showSelMore() {
    const r = $('spMore').getBoundingClientRect(), pix = !!sel;
    showMenu(r.left, r.bottom + 4, [
      ['Cut', 'Ctrl+X', cutSelection, true], ['Paste', 'Ctrl+V', pasteClip, !!clipboard], ['Flip upside down', '', () => flipSelection(false), true],
      ['Outline along the edge', '', () => paintSelection(true), true], ['Select everything else', 'Ctrl+Shift+I', () => refineSelection('invert'), true], '-',
      ['Copy to new layer', '', () => selectionToLayer(false), pix], ['Cut to new layer', '', () => selectionToLayer(true), pix],
      ['Back to how it was', '', () => $('selReset').click(), pix], '-', ['All selection settings…', '', () => openToolSettings(), true],
    ]);
  }
  function markTool() {
    const t = state.tool === 'select' && isLasso() ? 'lasso' : state.tool;
    document.querySelectorAll('.tool').forEach(b => b.classList.toggle('active', b.dataset.tool === t));
  }
  function setSelMode(m) {
    selSet.mode = m;
    if (LASSO_MODES.includes(m)) selSet.lasso = m; else selSet.shape = m;
    if (marquee) { marquee = null; drawOverlay(); }
    saveSelSet();
    if (state.tool === 'select') markTool();
    updateSelPanel();
  }
  const nextSelMode = () => { const L = isLasso() ? LASSO_MODES : SHAPE_MODES; setSelMode(L[(L.indexOf(selSet.mode) + 1) % L.length]); setStatus(SEL_HINT[selSet.mode]); };
  document.querySelectorAll('[data-selmode]').forEach(b => b.addEventListener('click', () => setSelMode(b.dataset.selmode)));
  document.querySelectorAll('[data-seledit]').forEach(b => b.addEventListener('click', () => setSelEdit(b.dataset.seledit)));
  document.querySelectorAll('[data-selop]').forEach(b => b.addEventListener('click', () => { selSet.op = b.dataset.selop; updateSelPanel(); }));
  // settings: [element, name, and for numbers the range]
  const SEL_FIELDS = [['selLassoSmooth', 'smooth', 0, 100], ['selFeatherPx', 'feather', 0, 200], ['selReach', 'reach', 2, 60], ['selContrast', 'contrast', 1, 100], ['selAmount', 'amount', 1, 200], ['selGrid', 'grid', 3, 5],
    ['selAA', 'aa'], ['selTight', 'tight'], ['selAuto', 'auto'], ['selAllLayers', 'allLayers'], ['selContig', 'contig'], ['selKeep', 'keep'], ['selCenter', 'center'], ['selCrisp', 'crisp'], ['selPick', 'pick']];
  function showSelSet() {
    SEL_FIELDS.forEach(([id, k]) => { const el = $(id); if (el.type === 'checkbox') el.checked = selSet[k]; else el.value = selSet[k]; if ($(id + 'Val')) $(id + 'Val').textContent = selSet[k]; });
    $('wandTol').value = state.wandTol;
  }
  SEL_FIELDS.forEach(([id, k, min, max]) => {
    const el = $(id);
    el.addEventListener(el.type === 'range' ? 'input' : 'change', () => {
      if (el.type === 'checkbox') selSet[k] = el.checked;
      else if (min === undefined) selSet[k] = el.value;
      else {
        if (el.value !== '' && Number.isFinite(+el.value)) selSet[k] = Math.max(min, Math.min(max, Math.round(+el.value)));
        if (el.type === 'number') el.value = selSet[k];
      }
      if ($(id + 'Val')) $(id + 'Val').textContent = selSet[k];
      saveSelSet();
      if (k === 'grid' && sel) { if (sel.mesh) { selStep(); sel.mesh = resampleMesh(sel.mesh, selSet.grid); } render(); drawOverlay(); }
      if (k === 'crisp' && sel) render();
    });
  });
  showSelSet();
  $('selDefaults').onclick = () => {
    Object.assign(selSet, SEL_DEFAULT, { mode: selSet.mode, lasso: selSet.lasso, shape: selSet.shape });
    state.wandTol = SEL_DEFAULT.tol;
    saveSelSet(); showSelSet(); updateSelPanel();
    if (sel) render();
    setStatus('Selection settings are back to normal');
  };

  // the box around the selection as it is now (turned and scaled), on the stage
  function selBounds() {
    const g = selGeom(sel), C = [];
    if (sel.mesh) for (let j = 0; j <= 12; j++) for (let i = 0; i <= 12; i++) { const [x, y] = meshAt(sel.mesh, i / 12, j / 12); C.push(g.toWorld(x, y)); }
    else [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([a, b]) => C.push(g.toWorld(a * g.hw, b * g.hh)));
    const xs = C.map(q => q.x), ys = C.map(q => q.y), x = Math.min(...xs), y = Math.min(...ys);
    return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
  }
  function setVecValue(id, v) { // the same boxes for picked vector lines
    const B = shapesBox(vsel.cel.vec, vPicked()), cx = (B.x0 + B.x1) / 2, cy = (B.y0 + B.y1) / 2;
    if (id === 'selX') transformPicked('Move lines', [1, 0, 0, 1, v - B.x0, 0], 0);
    else if (id === 'selY') transformPicked('Move lines', [1, 0, 0, 1, 0, v - B.y0], 0);
    else if (id === 'selRot') {
      if (!v) return;
      const t = v * Math.PI / 180, co = Math.cos(t), si = Math.sin(t);
      transformPicked('Rotate', [co, si, -si, co, cx - co * cx + si * cy, cy - si * cx - co * cy], v);
    } else if (v > 0) {
      const k = v / (id === 'selW' ? B.x1 - B.x0 : B.y1 - B.y0), sx = id === 'selW' || selSet.keep ? k : 1, sy = id === 'selH' || selSet.keep ? k : 1;
      transformPicked('Scale lines', [sx, 0, 0, sy, B.x0 - sx * B.x0, B.y0 - sy * B.y0], 0);
    }
  }
  function setSelValue(id) {
    const v = +$(id).value, vec = vecSelOn();
    if (!sel && !vec) return;
    if ($(id).value === '' || !Number.isFinite(v)) { updateSelPanel(); return; }
    if (vec) { setVecValue(id, v); return; }
    const T = sel.T, B = selBounds();
    selStep();
    if (id === 'selX') T.x += v - B.x;
    if (id === 'selY') T.y += v - B.y;
    if (id === 'selW' && v > 0) { const s = Math.sign(T.sx || 1) * v / sel.box.w; if (selSet.keep) T.sy *= s / T.sx; T.sx = s; }
    if (id === 'selH' && v > 0) { const s = Math.sign(T.sy || 1) * v / sel.box.h; if (selSet.keep) T.sx *= s / T.sy; T.sy = s; }
    if (id === 'selRot') T.rot = v;
    if (id === 'selW' || id === 'selH') { const B2 = selBounds(); T.x += B.x - B2.x; T.y += B.y - B2.y; } // keep the top-left corner
    render();
    updateSelPanel();
  }
  ['selX', 'selY', 'selW', 'selH', 'selRot'].forEach(id => {
    $(id).addEventListener('change', () => setSelValue(id));
    $(id).addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); $(id).blur(); } });
  });
  document.querySelectorAll('[data-salign]').forEach(b => b.addEventListener('click', () => {
    if (vecSelOn()) {
      const B = shapesBox(vsel.cel.vec, vPicked()), { dx, dy } = alignDelta({ x: B.x0, y: B.y0, w: B.x1 - B.x0, h: B.y1 - B.y0 }, b.dataset.salign);
      transformPicked('Align', [1, 0, 0, 1, dx, dy], 0);
      return;
    }
    if (!sel) return;
    const { dx, dy } = alignDelta(selBounds(), b.dataset.salign);
    selStep();
    sel.T.x += dx; sel.T.y += dy;
    render();
    updateSelPanel();
  }));
  // Flip what you see: left-right or up-down on the stage, also when the piece is turned
  function flipSelection(h) {
    if (vecSelOn()) { flipPicked(h); return; }
    if (!sel) return;
    selStep();
    if (h) sel.T.sx *= -1; else sel.T.sy *= -1;
    sel.T.rot = -sel.T.rot || 0;
    render();
    updateSelPanel();
  }
  Object.entries({
    selFlipH: () => flipSelection(true), selFlipV: () => flipSelection(false), selCopy: copySelection, selCut: cutSelection, selDelete: () => deleteSelection(), selPaste: pasteClip,
    selDup: () => duplicateSelection(), selDone: deselect, selFill: () => paintSelection(false), selEdge: () => paintSelection(true), selToLayer: () => selectionToLayer(false), selCutLayer: () => selectionToLayer(true),
    selGrow: () => refineSelection('grow'), selShrink: () => refineSelection('shrink'), selSmooth: () => refineSelection('smooth'), selFeather: () => refineSelection('feather'), selBorder: () => refineSelection('border'),
    selInvert: () => refineSelection('invert'), selAll: selectAll, selReselect: reselect,
    selReset: () => { if (!sel) return; selStep(); selBack(sel.first); render(); drawOverlay(); updateSelPanel(); },
    sbCopy: copySelection, sbDup: () => duplicateSelection(), sbFlip: () => flipSelection(true), sbFill: () => paintSelection(false), sbDel: () => deleteSelection(), sbDone: deselect, sbMore: () => openToolSettings(), spMore: showSelMore,
  }).forEach(([id, fn]) => { $(id).onclick = () => { fn(); }; });

  // Anything you click outside the canvas and the panels that work on a selection puts it down
  // first, so every other command sees the finished drawing.
  const SEL_KEEP = '#btnDelDrawing, #ssWipe, #selPanel, #selBar, #selPop, #frameMenu, .dock-tool, #dockHide, #xfPanel, #brushPanel, #brushOptPanel, #shapeOptPanel, #fillOptPanel, #lineOptPanel, .tool, .dock-tabs, .dock-resize, #ssRail, #ssPop, #btnZoomIn, #btnZoomOut, #btnZoomFit, #btnRotL, #btnRotR, #viewRotVal';
  document.addEventListener('pointerdown', e => {
    if (!sel || e.target === stage || (e.target.closest && e.target.closest(SEL_KEEP))) return;
    const area = $('stageArea'), r = area.getBoundingClientRect(); // (its scroll bars only move the view)
    if (e.target === area && (e.clientX > r.left + area.clientWidth || e.clientY > r.top + area.clientHeight)) return;
    dropSelection();
  }, true);

  // ---------- Move tool ----------
  // On a tween's first/last frame it moves, scales and rotates that end of the tween.
  // On a normal frame it slides the drawing's pixels.
  let xform = null, moving = null;

  function startMove(e, p, layer) {
    const ed = editTarget();
    if (ed) {
      let key = ed.which ? keyOf(ed.tw, ed.which) : null;
      if (!key) {
        // an in-between frame: changing it makes a new key here (shown live while dragging)
        const s = segmentKey(ed.tw, state.frame), sk = keyOf(ed.tw, s);
        key = { f: state.frame, ...ed.T, ease: s === 'from' ? ed.tw.ease : sk.ease, curve: s === 'from' ? ed.tw.curve : sk.curve };
        ed.tw._preview = key;
      }
      xform = { ed, key, isNew: !ed.which, mode: hitXform(ed, p), p0: p, before: pickT(key) };
    } else {
      const multi = multiMoveTargets(layer);
      if (multi) {
        moving = { multi, p0: p, dx: 0, dy: 0 };
        try { stage.setPointerCapture(e.pointerId); } catch (err) { /* keep drawing without capture */ }
        setStatus(`Moving the drawings on ${multi.length} keyframes together (the frames selected in the timeline)`);
        return;
      }
      const f = state.frame, cel = layer.cels[f];
      if (!cel) { setStatus(tweenAt(layer, f) ? 'This frame is made by the shape tween. Move the drawing on its first frame or on the keyframe after it.' : 'Nothing to move on this frame'); return; }
      if (isVector(layer) && cel.vec) {
        moving = { layer, f, cel, vec: cloneVec(cel.vec), p0: p };
        try { stage.setPointerCapture(e.pointerId); } catch (err) { /* keep drawing without capture */ }
        return;
      }
      const copy = makeCanvas();
      copy.getContext('2d').drawImage(cel, 0, 0);
      moving = { layer, f, cel, copy, p0: p, before: celData(layer, f) };
    }
    try { stage.setPointerCapture(e.pointerId); } catch (err) { /* keep drawing without capture */ }
  }

  function dragXform(e) {
    const { ed, mode, p0, before } = xform;
    const p = toCanvas(e);
    const T = xform.key;
    const g0 = xformGeom(ed.box, before);
    if (mode === 'move') {
      let dx = p.x - p0.x, dy = p.y - p0.y;
      if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
      T.x = Math.round(before.x + dx);
      T.y = Math.round(before.y + dy);
    } else if (mode === 'scale') {
      const d0 = Math.max(1, Math.hypot(p0.x - g0.ox, p0.y - g0.oy));
      T.s = Math.max(0.01, Math.min(50, before.s * Math.hypot(p.x - g0.ox, p.y - g0.oy) / d0));
      T.s = Math.round(T.s * 100) / 100;
    } else {
      const a = Math.atan2(p.y - g0.oy, p.x - g0.ox) - Math.atan2(p0.y - g0.oy, p0.x - g0.ox);
      let rot = before.rot + a * 180 / Math.PI;
      rot = e.shiftKey ? Math.round(rot / 15) * 15 : Math.round(rot);
      T.rot = rot;
    }
    render();
    updateTweenPanel();
  }

  function endXform() {
    const { ed, before, key, isNew } = xform;
    xform = null;
    const after = pickT(key);
    if (isNew) delete ed.tw._preview;
    if (JSON.stringify(after) === JSON.stringify(before)) { refresh(); return; }
    if (isNew) addTweenKey(ed.layer, ed.tw, key);
    else commitTransform(ed.layer, ed.tw, ed.which, before, after, 'Transform tween');
  }
  const pickT = k => ({ x: k.x, y: k.y, s: k.s, rot: k.rot, alpha: k.alpha });

  function addTweenKey(layer, tw, key, label = 'Add tween key') {
    const i = state.layers.indexOf(layer);
    commit({
      label,
      do() { tw.mid = (tw.mid || []).concat(key).sort((a, b) => a.f - b.f); state.frame = key.f; if (i >= 0) state.layer = i; },
      undo() { tw.mid = tw.mid.filter(m => m !== key); state.frame = key.f; if (i >= 0) state.layer = i; },
    });
  }
  function removeTweenKey() {
    const ed = editTarget();
    if (!ed || !ed.which || ed.which === 'from' || ed.which === 'to') return;
    const { tw, which } = ed;
    commit({
      label: 'Remove tween key',
      do() { tw.mid = tw.mid.filter(m => m !== which); },
      undo() { tw.mid = tw.mid.concat(which).sort((a, b) => a.f - b.f); },
    });
  }

  // Several frames at once: with frames selected in the timeline (more than one), the Move tool
  // moves every drawing in the selection together, on every selected layer that can be edited.
  function multiMoveTargets(layer) {
    let S;
    if (tlSel) S = selInfo();
    else if (state.editMulti) S = { layers: [layer], f0: Math.max(0, state.frame - onionSet.before), f1: Math.min(state.frameCount - 1, state.frame + onionSet.after) }; // the onion band's frames
    else return null;
    if (S.f1 === S.f0 && S.layers.length < 2) return null;
    if (state.frame < S.f0 || state.frame > S.f1 || !S.layers.includes(layer)) return null;
    const out = [], seen = new Set();
    S.layers.forEach(l => {
      if (l.locked || l.inst || l.type === 'folder' || l.ref) return;
      for (let f = S.f0; f <= Math.min(S.f1, l.cels.length - 1); f++) {
        const cel = l.cels[f];
        if (!cel || seen.has(cel)) continue;
        seen.add(cel);
        const k = l.cels.indexOf(cel); // its keyframe
        if (isVector(l) && cel.vec) out.push({ layer: l, f: k, cel, vec: cloneVec(cel.vec) });
        else {
          const copy = makeCanvas();
          copy.getContext('2d').drawImage(cel, 0, 0);
          out.push({ layer: l, f: k, cel, copy, before: celData(l, k) });
        }
      }
    });
    return out.length > 1 ? out : null;
  }
  function shiftItem(m, dx, dy) {
    if (m.vec) {
      m.cel.vec = m.vec.map(sh => ({ ...sh, pts: sh.pts.map(q => [q[0] + dx, q[1] + dy, ...q.slice(2)]) }));
      rasterVec(m.cel);
      return;
    }
    const ctx = m.cel.getContext('2d');
    ctx.clearRect(0, 0, state.w, state.h);
    ctx.drawImage(m.copy, dx, dy);
    m.cel._bbox = undefined;
  }
  function endMultiMove() {
    const { multi, dx, dy } = moving;
    moving = null;
    if (!dx && !dy) { multi.forEach(m => shiftItem(m, 0, 0)); refresh(); return; }
    const acts = multi.map(m => {
      if (m.vec) { const after = m.cel.vec; m.cel.vec = m.vec; return vecAction('', m.layer, m.f, m.vec, after); }
      const after = isEmpty(m.cel) ? null : m.cel.getContext('2d').getImageData(0, 0, state.w, state.h);
      return celAction('', m.layer, m.f, m.before, after);
    });
    const f = state.frame, li = state.layer;
    commit({
      label: `Move drawings on ${multi.length} frames`,
      do() { acts.forEach(a => a.do()); state.frame = f; state.layer = li; },
      undo() { acts.slice().reverse().forEach(a => a.undo()); state.frame = f; state.layer = li; },
    });
    setStatus(`Moved the drawings on ${multi.length} keyframes`);
  }

  function dragMove(e) {
    const p = toCanvas(e);
    let dx = Math.round(p.x - moving.p0.x), dy = Math.round(p.y - moving.p0.y);
    if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
    if (moving.multi) {
      moving.multi.forEach(m => shiftItem(m, dx, dy));
      moving.dx = dx; moving.dy = dy;
      render();
      return;
    }
    if (moving.vec) {
      moving.cel.vec = moving.vec.map(s => ({ ...s, pts: s.pts.map(q => [q[0] + dx, q[1] + dy, ...q.slice(2)]) }));
      rasterVec(moving.cel);
      moving.dx = dx; moving.dy = dy;
      render();
      return;
    }
    const ctx = moving.cel.getContext('2d');
    ctx.clearRect(0, 0, state.w, state.h);
    ctx.drawImage(moving.copy, dx, dy);
    render();
  }

  function endMove() {
    if (moving.multi) { endMultiMove(); return; }
    const { layer, f, cel, before } = moving;
    if (moving.vec) {
      const { vec, dx, dy } = moving, after = cel.vec;
      moving = null;
      cel.vec = vec;
      if (!dx && !dy) { rasterVec(cel); refresh(); return; }
      commit(vecAction('Move drawing', layer, f, vec, after));
      return;
    }
    moving = null;
    const after = isEmpty(cel) ? null : cel.getContext('2d').getImageData(0, 0, state.w, state.h);
    commit(celAction('Move drawing', layer, f, before, after));
  }

  function commitTransform(layer, tw, which, before, after, label) {
    const focus = () => {
      state.frame = keyFrame(tw, which);
      const i = state.layers.indexOf(layer);
      if (i >= 0) state.layer = i;
    };
    commit({
      label,
      do() { Object.assign(keyOf(tw, which), after); focus(); },
      undo() { Object.assign(keyOf(tw, which), before); focus(); },
    });
  }

  // ---------- Vector tools ----------
  const PAINTED_MSG = 'This frame holds painted pixels (for example from "Convert to frames"), so it can\'t take vector lines. Use another frame, or clear it with Shift+F6.';
  const vecLabels = { deco: 'Symmetry brush', pencil: 'Pencil', brush: 'Brush', eraser: 'Erase lines', line: 'Line', rect: 'Rectangle', ellipse: 'Ellipse', poly: 'Polygon' };

  // A finished brush/line/rectangle/ellipse/eraser stroke on a vector layer.
  function endVecStroke() {
    const { layer, frame, tool, start, end, shift, pts } = stroke;
    stroke = null;
    strokeCtx.clearRect(0, 0, state.w, state.h);
    const before = cloneVec(vecOf(layer.cels[frame]) || []);
    let after;
    if (tool === 'eraser') { // the eraser takes away the lines it touches (or only their line or fill)
      const r = Math.max(1, state.size / 2), mode = state.eraseMode;
      const onLine = sh => sh.line !== false && sh.size > 0 && pts.some(q => shapeDist(sh, q, scratchCtx) <= r + sh.size / 2);
      const inFill = sh => {
        if (!sh.closed || !sh.fill || sh.pts.length < 3) return false;
        tracePts(scratchCtx, sh.pts, true, sh.smooth);
        return pts.some(q => scratchCtx.isPointInPath(q.x, q.y)) || pts.some(q => shapeDist(sh, q, scratchCtx) <= r);
      };
      after = [];
      before.forEach(sh => {
        if (mode === 'lines') {
          if (!onLine(sh)) after.push(sh);
          else if (sh.closed && sh.fill) after.push({ ...sh, line: false });
        } else if (mode === 'fills') {
          if (!inFill(sh)) after.push(sh);
          else if (sh.line !== false && sh.size > 0) { const n = { ...sh, fill: null }; delete n.grad; after.push(n); }
        } else if (!pts.some(q => shapeDist(sh, q, scratchCtx) <= r + (sh.line !== false ? sh.size / 2 : 0))) after.push(sh);
      });
      if (JSON.stringify(after) === JSON.stringify(before)) { refresh(); return; }
    } else {
      if (tool !== 'brush' && tool !== 'pencil' && tool !== 'deco' && (!end || Math.hypot(end.x - start.x, end.y - start.y) < 1)) { refresh(); return; }
      const sh = makeShape(tool === 'deco' ? 'brush' : tool, start, end, shift, pts);
      sh.pts = sh.pts.map(q => q.map(x => Math.round(x * 100) / 100));
      const made = tool === 'deco' ? symMatrices().map(m => ({ ...sh, pts: sh.pts.map(q => { const [x, y] = affPt(m, q[0], q[1]); return [Math.round(x * 100) / 100, Math.round(y * 100) / 100, q[2]]; }) })) : [sh];
      after = state.brushMode === 'behind' ? made.concat(before) : before.concat(made);
    }
    commit(vecAction(vecLabels[tool], layer, frame, before, after));
  }

  // Fill on a vector layer colours the inside of the closed shape you click.
  // Ink bottle: an outline in the current colour and size. On a vector layer it turns on (or
  // changes) the line of the shape clicked; on a paint layer it draws round the painted area clicked.
  function inkBottle(layer, f, p) {
    if (isVector(layer)) {
      const before = vecOf(layer.cels[f]) || [], tol = 8 / state.zoom;
      for (let i = before.length - 1; i >= 0; i--) {
        const sh = before[i];
        let hit = shapeDist(sh, p, scratchCtx) <= tol + (sh.line !== false ? sh.size / 2 : 0);
        if (!hit && sh.closed && sh.pts.length > 2) { tracePts(scratchCtx, sh.pts, true, sh.smooth); hit = scratchCtx.isPointInPath(p.x, p.y); }
        if (!hit) continue;
        const after = cloneVec(before);
        Object.assign(after[i], { line: true, color: state.color, size: state.size, alpha: state.alpha });
        if (state.lineStyle && state.lineStyle !== 'solid') after[i].style = state.lineStyle; else delete after[i].style;
        commit(vecAction('Ink bottle', layer, f, before, after));
        return;
      }
      setStatus('Click a shape to give it an outline');
      return;
    }
    const cel = layer.cels[f];
    const x = Math.floor(p.x), y = Math.floor(p.y), W = state.w, H = state.h;
    if (!cel || x < 0 || y < 0 || x >= W || y >= H) { setStatus('Click a painted area to draw an outline round it'); return; }
    const d = cel.getContext('2d').getImageData(0, 0, W, H).data;
    if (d[(y * W + x) * 4 + 3] < 20) { setStatus('Click a painted area (not an empty spot) to draw an outline round it'); return; }
    const m = new Uint8Array(W * H), stack = [y * W + x];
    while (stack.length) {
      const q = stack.pop();
      if (m[q] || d[q * 4 + 3] < 20) continue;
      m[q] = 1;
      const qx = q % W;
      if (qx > 0) stack.push(q - 1); if (qx < W - 1) stack.push(q + 1); if (q >= W) stack.push(q - W); if (q < W * (H - 1)) stack.push(q + W);
    }
    const mc = makeCanvas(), mx = mc.getContext('2d'), img = mx.createImageData(W, H);
    for (let i = 0; i < m.length; i++) if (m[i]) img.data[i * 4 + 3] = 255;
    mx.putImageData(img, 0, 0);
    const oc = makeCanvas(), ox = oc.getContext('2d'), r = Math.max(1, state.size / 2);
    for (let a = 0; a < 24; a++) { const t = a / 24 * Math.PI * 2; ox.drawImage(mc, Math.cos(t) * r, Math.sin(t) * r); }
    ox.drawImage(mc, 0, 0);
    ox.globalCompositeOperation = 'destination-out';
    ox.drawImage(mc, 0, 0); // only the ring outside the area
    ox.globalCompositeOperation = 'source-in';
    ox.fillStyle = state.color;
    ox.fillRect(0, 0, W, H);
    const before = celData(layer, f), cc = getCel(layer, f, true), cx = cc.getContext('2d');
    cx.save(); cx.globalAlpha = state.alpha; cx.drawImage(oc, 0, 0); cx.restore();
    cc._bbox = undefined; cc._blob = null;
    commit(celAction('Ink bottle', layer, f, before, cx.getImageData(0, 0, W, H)));
  }
  function vectorFill(layer, f, p) {
    const before = vecOf(layer.cels[f]) || [];
    for (let i = before.length - 1; i >= 0; i--) {
      const sh = before[i];
      if (!sh.closed || sh.pts.length < 3) continue;
      tracePts(scratchCtx, sh.pts, true, sh.smooth);
      if (!scratchCtx.isPointInPath(p.x, p.y)) continue;
      const after = cloneVec(before);
      Object.assign(after[i], { fill: state.color, fillAlpha: 1 });
      const fg = fillGrad();
      if (fg) after[i].grad = fg; else delete after[i].grad;
      commit(vecAction('Fill', layer, f, before, after));
      return;
    }
    setStatus('Click inside a closed shape: a rectangle, an ellipse, or a line you closed with the Points tool.');
  }

  // Points tool (A): click a line to pick it, drag it to move it, drag its square points to
  // reshape it. Alt+click on the line adds a point; Alt+click on a point removes it.
  let vsel = null;  // { cel, idx, pt }: the picked shape (pt = picked point or -1)
  // A smooth line as the same curve drawn with handles (exact: each curved piece of a smooth
  // line runs between two midpoints, so the midpoints become the points).
  function smoothToHandles(sh) {
    const P = sh.pts, n = P.length, r2 = x => Math.round(x * 100) / 100;
    if (!sh.smooth || n < 3) return;
    const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
    const pt = (m, toward) => [r2(m[0]), r2(m[1]), m[2], r2((toward[0] - m[0]) * 2 / 3), r2((toward[1] - m[1]) * 2 / 3)];
    if (sh.closed) sh.pts = P.map((q, i) => pt(mid(q, P[(i + 1) % n]), P[(i + 1) % n]));
    else {
      const out = [pt(P[0], P[1])];
      for (let i = 1; i < n - 1; i++) out.push(pt(mid(P[i], P[i + 1]), P[i + 1]));
      out.push(P[n - 1].slice(0, 3));
      sh.pts = out;
    }
    sh.smooth = false;
  }
  // A handle for a corner point, following the line through its neighbours.
  function autoHandle(sh, i) {
    const P = sh.pts, n = P.length, prev = P[sh.closed ? (i + n - 1) % n : Math.max(0, i - 1)], next = P[sh.closed ? (i + 1) % n : Math.min(n - 1, i + 1)];
    const k = (sh.closed || (i > 0 && i < n - 1)) ? 1 / 6 : 1 / 3;
    let hx = (next[0] - prev[0]) * k, hy = (next[1] - prev[1]) * k;
    if (!hx && !hy) hx = 20;
    P[i] = [P[i][0], P[i][1], P[i][2], Math.round(hx * 100) / 100, Math.round(hy * 100) / 100];
  }
  let vdrag = null; // { mode: 'pt' | 'shape', pi, layer, f, cel, p0, before, moved }
  function vselShape() {
    const c = curLayer().cels[state.frame];
    if (!vsel || !c || c !== vsel.cel || !c.vec || !c.vec[vsel.idx] || !isVector(curLayer())) return null;
    return c.vec[vsel.idx];
  }
  function startPoints(e, p, layer) {
    if (!isVector(layer)) { setStatus('The Points tool reshapes the lines on vector layers. Add one with + Vector.'); return; }
    const f = state.frame, c = layer.cels[f], tw = tweenAt(layer, f);
    if (tw && f !== tw.start) { setStatus('This frame is made by the tween. Reshape the drawing on its first frame or on the keyframe after it.'); return; }
    const v = vecOf(c);
    if (!v) { setStatus(PAINTED_MSG); return; }
    const tol = 7 / state.zoom, cur = vselShape();
    let mode = null, pi = -1;
    const hit = !e.shiftKey && hitVBox(p);
    if (hit) { // the transform box
      vdrag = { mode: 'box', kind: hit.kind, hx: hit.hx, hy: hit.hy, B: hit.B, box0: hit.B, list: vPicked(), layer, f, cel: c, p0: p, before: cloneVec(v), moved: false };
      try { stage.setPointerCapture(e.pointerId); } catch (err) { /* keep going without capture */ }
      return;
    }
    if (e.shiftKey) { // add or remove a line from the picked ones
      let idx = -1;
      for (let i = v.length - 1; i >= 0; i--) {
        if (shapeDist(v[i], p, scratchCtx) <= tol + (v[i].line !== false ? v[i].size / 2 : 0)) { idx = i; break; }
      }
      if (idx >= 0) {
        const list = cur ? vPicked() : [], grp = groupOf(v, idx);
        const next = list.includes(idx) ? list.filter(i => !grp.includes(i)) : [...new Set(list.concat(grp))];
        vsel = next.length ? { cel: c, idx: next[next.length - 1], pt: -1, idxs: next.length > 1 ? next.sort((a, b) => a - b) : undefined } : null;
        refresh();
        return;
      }
    }
    if (cur && vsel.pt >= 0 && cur.pts[vsel.pt] && cur.pts[vsel.pt].length > 4) { // drag a handle end (Alt: split it)
      const q = cur.pts[vsel.pt], o = hOut(q), n2 = hIn(q);
      const sign = Math.hypot(o[0] - p.x, o[1] - p.y) <= tol ? 1 : Math.hypot(n2[0] - p.x, n2[1] - p.y) <= tol ? -1 : 0;
      if (sign) {
        vdrag = { mode: 'h', sign, split: e.altKey, pi: vsel.pt, layer, f, cel: c, p0: p, before: cloneVec(v), moved: false };
        try { stage.setPointerCapture(e.pointerId); } catch (err) { /* keep going without capture */ }
        return;
      }
    }
    if (cur) {
      pi = cur.pts.findIndex(q => Math.hypot(q[0] - p.x, q[1] - p.y) <= tol);
      if (pi >= 0 && e.ctrlKey) { // pull a curve handle out of this point
        const before = cloneVec(v), sh = cloneVec([cur])[0];
        const wasSmooth = sh.smooth && sh.pts.length > 2;
        if (wasSmooth) { // the points move to the curve: drag the handle of the nearest new point
          smoothToHandles(sh);
          pi = nearestIdx(sh.pts, [p.x, p.y]);
          setStatus('The smooth line now has curve handles: its points sit on the curve.');
        }
        const vec = cloneVec(v);
        vec[vsel.idx] = sh;
        c.vec = vec;
        rasterVec(c);
        vsel.pt = pi;
        vdrag = { mode: 'h', sign: 1, pi, layer, f, cel: c, p0: p, before, moved: wasSmooth, fresh: true };
        try { stage.setPointerCapture(e.pointerId); } catch (err) { /* keep going without capture */ }
        refresh();
        return;
      }
      if (pi >= 0 && e.altKey) { // remove a point
        if (cur.pts.length <= (cur.closed ? 3 : 2)) { setStatus('A line needs at least ' + (cur.closed ? 3 : 2) + ' points. Press Delete to remove the whole line.'); return; }
        const after = cloneVec(v);
        after[vsel.idx].pts.splice(pi, 1);
        vsel.pt = -1;
        commit(vecAction('Remove point', layer, f, v, after));
        return;
      }
      if (pi < 0 && e.altKey && shapeDist(cur, p, scratchCtx) <= tol + cur.size / 2) { // add a point
        const n = cur.pts.length, segs = cur.closed ? n : n - 1;
        let best = Infinity, at = 1;
        for (let i = 0; i < segs; i++) {
          const d = shapeDist({ pts: [cur.pts[i], cur.pts[(i + 1) % n]] }, p, scratchCtx);
          if (d < best) { best = d; at = i + 1; }
        }
        const after = cloneVec(v);
        after[vsel.idx].pts.splice(at, 0, [Math.round(p.x * 100) / 100, Math.round(p.y * 100) / 100, 1]);
        vsel.pt = at;
        commit(vecAction('Add point', layer, f, v, after));
        return;
      }
      if (pi >= 0) mode = 'pt';
    }
    if (!mode) {
      let idx = -1;
      for (let i = v.length - 1; i >= 0; i--) {
        if (shapeDist(v[i], p, scratchCtx) <= tol + (v[i].line !== false ? v[i].size / 2 : 0)) { idx = i; break; }
      }
      if (idx < 0) { // empty space: drag a box around lines to pick them
        if (!e.shiftKey) vsel = null;
        vdrag = { mode: 'marquee', layer, f, cel: c, p0: p, p1: null, keep: e.shiftKey && cur ? vPicked() : [] };
        try { stage.setPointerCapture(e.pointerId); } catch (err) { /* keep going without capture */ }
        refresh();
        return;
      }
      if (v[idx].grp) { // a group: pick it all and move it with the box
        const list = groupOf(v, idx);
        vsel = { cel: c, idx: list[list.length - 1], pt: -1, idxs: list.length > 1 ? list : undefined };
        const hit2 = hitVBox(p) || { kind: 'inside', B: shapesBox(v, list) };
        vdrag = { mode: 'box', kind: 'inside', hx: 0, hy: 0, B: hit2.B, box0: hit2.B, list, layer, f, cel: c, p0: p, before: cloneVec(v), moved: false };
        try { stage.setPointerCapture(e.pointerId); } catch (err) { /* keep going without capture */ }
        refresh();
        return;
      }
      vsel = { cel: c, idx, pt: -1 };
      mode = 'shape';
    } else vsel.pt = pi;
    vdrag = { mode, pi, layer, f, cel: c, p0: p, before: cloneVec(v), moved: false };
    { // the point that snaps while dragging: the picked point, or the line's point nearest the pointer
      const sh0 = v[vsel.idx];
      vdrag.grab = mode === 'pt' ? sh0.pts[pi].slice(0, 2) : sh0.pts[nearestIdx(sh0.pts, [p.x, p.y])].slice(0, 2);
    }
    try { stage.setPointerCapture(e.pointerId); } catch (err) { /* keep going without capture */ }
    refresh();
  }
  function dragPoints(e) {
    const p = toCanvas(e);
    if (vdrag.mode === 'marquee') { vdrag.p1 = p; drawOverlay(); return; }
    if (vdrag.mode === 'box') {
      if (!vdrag.moved && Math.hypot(p.x - vdrag.p0.x, p.y - vdrag.p0.y) < 1) return;
      let M = boxMatrix(vdrag, p, e);
      if (vdrag.kind === 'inside' && snapping()) { // move: the picked lines' point nearest where you grabbed snaps
        if (!vdrag.grab) { let best = Infinity; vdrag.list.forEach(i => vdrag.before[i].pts.forEach(q => { const d = Math.hypot(q[0] - vdrag.p0.x, q[1] - vdrag.p0.y); if (d < best) { best = d; vdrag.grab = [q[0], q[1]]; } })); }
        const t = snapPoint({ x: vdrag.grab[0] + M[4], y: vdrag.grab[1] + M[5] }, (l, i) => l === vdrag.layer && vdrag.list.includes(i));
        M = [1, 0, 0, 1, t.x - vdrag.grab[0], t.y - vdrag.grab[1]];
      }
      const vec = cloneVec(vdrag.before);
      const deg = vdrag.kind === 'rotate' ? Math.atan2(M[1], M[0]) * 180 / Math.PI : 0;
      vdrag.list.forEach(i => transformShape(vec[i], M, deg));
      vdrag.M = M;
      vdrag.cel.vec = vec;
      rasterVec(vdrag.cel);
      vdrag.moved = true;
      render();
      return;
    }
    let dx = Math.round((p.x - vdrag.p0.x) * 100) / 100, dy = Math.round((p.y - vdrag.p0.y) * 100) / 100;
    if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
    if (!vdrag.moved && Math.hypot(dx, dy) < 1) return;
    if (vdrag.mode === 'h') { // handles follow the pointer; the opposite side mirrors it
      const sh = vdrag.cel.vec[vsel.idx], q = sh.pts[vdrag.pi], r2 = x => Math.round(x * 100) / 100;
      let hx = p.x - q[0], hy = p.y - q[1];
      if (e.shiftKey) { if (Math.abs(hx) > Math.abs(hy)) hy = 0; else hx = 0; }
      if (!vdrag.moved && Math.hypot(p.x - vdrag.p0.x, p.y - vdrag.p0.y) < 1) return;
      const vec = cloneVec(vdrag.cel.vec);
      // Alt (or a point that is already split): only this side of the handle moves
      if (vdrag.split || isSplit(q)) {
        const o = q.length > 4 ? [q[3], q[4]] : [0, 0], i = isSplit(q) ? [q[5], q[6]] : [-o[0], -o[1]];
        if (vdrag.sign > 0) { o[0] = r2(hx); o[1] = r2(hy); } else { i[0] = r2(hx); i[1] = r2(hy); }
        vec[vsel.idx].pts[vdrag.pi] = [q[0], q[1], q[2], o[0], o[1], i[0], i[1]];
      } else vec[vsel.idx].pts[vdrag.pi] = [q[0], q[1], q[2], r2(hx * vdrag.sign), r2(hy * vdrag.sign)];
      vdrag.cel.vec = vec;
      rasterVec(vdrag.cel);
      vdrag.moved = true;
      render();
      return;
    }
    if (snapping() && vdrag.grab) { // the grabbed point lands on the grid, a guide or another point
      const t = snapPoint({ x: vdrag.grab[0] + dx, y: vdrag.grab[1] + dy }, (l, i) => l === vdrag.layer && i === vsel.idx);
      dx = t.x - vdrag.grab[0]; dy = t.y - vdrag.grab[1];
    }
    const vec = cloneVec(vdrag.before), sh = vec[vsel.idx];
    if (vdrag.mode === 'pt') { sh.pts[vdrag.pi][0] += dx; sh.pts[vdrag.pi][1] += dy; }
    else { sh.pts.forEach(q => { q[0] += dx; q[1] += dy; }); if (sh.holes) sh.holes.forEach(H => H.forEach(q => { q[0] += dx; q[1] += dy; })); }
    vdrag.cel.vec = vec;
    rasterVec(vdrag.cel);
    vdrag.moved = true;
    render();
  }
  function endPoints() {
    const { layer, f, cel, before, moved, mode } = vdrag;
    if (mode === 'marquee') {
      const { p0, p1, keep } = vdrag;
      vdrag = null;
      if (p1 && Math.hypot(p1.x - p0.x, p1.y - p0.y) > 2 / state.zoom) {
        const x0 = Math.min(p0.x, p1.x), x1 = Math.max(p0.x, p1.x), y0 = Math.min(p0.y, p1.y), y1 = Math.max(p0.y, p1.y);
        const v = cel.vec || [];
        const touch = v.map((sh, i) => i).filter(i => { const b = shapesBox(v, [i]); return b.x0 <= x1 && b.x1 >= x0 && b.y0 <= y1 && b.y1 >= y0; });
        const list = withGroups(v, [...new Set(keep.concat(touch))]);
        vsel = list.length ? { cel, idx: list[list.length - 1], pt: -1, idxs: list.length > 1 ? list : undefined } : null;
        if (list.length > 1) setStatus(`${list.length} lines picked. Drag the box to move them; corners scale, edges stretch (Ctrl: slant), the round handle rotates.`);
      }
      refresh();
      return;
    }
    vdrag = null;
    if (!moved) { refresh(); return; }
    const after = cel.vec;
    cel.vec = before;
    const lbl = { h: 'Curve handle', pt: 'Move point', shape: 'Move line', box: 'Transform lines' }[mode] || 'Move line';
    commit(vecAction(lbl, layer, f, before, after));
  }
  // Change the picked shape (undoable).
  function editVecShape(label, change) {
    const sh = vselShape();
    if (!sh) return;
    const layer = curLayer(), f = state.frame, before = vsel.cel.vec, after = cloneVec(before);
    const list = vPicked();
    if (list.length > 1) list.forEach(i => change(after, i)); // the same change on every picked line
    else {
      const r = change(after, vsel.idx);
      if (typeof r === 'number') vsel.idx = r;
    }
    commit(vecAction(label, layer, f, before, after));
  }
  function deleteVecShape() {
    const list = vPicked();
    if (!list.length) return;
    const layer = curLayer(), f = state.frame, before = vsel.cel.vec, after = before.filter((sh, i) => !list.includes(i));
    vsel = null;
    commit(vecAction(list.length > 1 ? `Delete ${list.length} lines` : 'Delete line', layer, f, before, after));
  }

  const vp = {
    panel: $('vecPanel'), info: $('vpInfo'), color: $('vpColor'), size: $('vpSize'), line: $('vpLine'),
    fill: $('vpFill'), fillColor: $('vpFillColor'), closed: $('vpClosed'), smooth: $('vpSmooth'),
  };
  function updateVecPanel() {
    const sh = state.tool === 'points' ? vselShape() : null;
    vp.panel.hidden = !sh;
    if (!sh) return;
    const n = vsel.cel.vec.length, many = vPicked().length;
    $('vpBox').classList.toggle('active', vBoxOn());
    $('vpBox').disabled = many > 1;
    if (many > 1) {
      vp.info.textContent = `${many} lines picked. Changes here apply to all of them. Drag inside the box to move them; corners scale (Shift: keep the shape, Alt: from the centre), edges stretch (Ctrl: slant), the round handle rotates (Shift: 15° steps).`;
    } else vp.info.textContent = `Line ${vsel.idx + 1} of ${n} on this frame, ${sh.pts.length} points. Shape tweens pair lines by this order. Ctrl+drag a point to pull out curve handles; Alt+drag a handle end to bend one side only.`;
    const set = (el, prop, v) => { if (document.activeElement !== el) el[prop] = v; };
    set(vp.color, 'value', sh.color);
    set(vp.size, 'value', Math.round(sh.size * 10) / 10);
    set(vp.line, 'checked', sh.line !== false);
    set(vp.fill, 'checked', !!sh.fill);
    set(vp.fillColor, 'value', sh.fill || state.color);
    set($('vpFillType'), 'value', sh.grad ? sh.grad.type : 'solid');
    set($('vpColor2'), 'value', sh.grad ? sh.grad.to : state.color2);
    set($('vpGradAngle'), 'value', sh.grad ? Math.round(sh.grad.angle || 0) : 0);
    $('vpGradBox').hidden = !sh.fill || !sh.grad;
    $('vpFillType').disabled = !sh.fill;
    set(vp.closed, 'checked', !!sh.closed);
    set(vp.smooth, 'checked', !!sh.smooth);
    set($('vpStyle'), 'value', sh.style || 'solid');
    set($('vpTaperA'), 'value', Math.round((sh.taper ? sh.taper[0] : 0) * 100));
    set($('vpTaperB'), 'value', Math.round((sh.taper ? sh.taper[1] : 0) * 100));
    set($('vpProfile'), 'value', sh.profile || '');
    set($('vpCap'), 'value', sh.cap || 'round');
    set($('vpJoin'), 'value', sh.join || 'round');
    const picked = vPicked(), grouped = picked.some(i => vsel.cel.vec[i].grp);
    $('vpGroup').disabled = many < 2 || (grouped && new Set(picked.map(i => vsel.cel.vec[i].grp)).size === 1 && picked.every(i => vsel.cel.vec[i].grp));
    $('vpUngroup').disabled = !grouped;
    $('vpUnion').disabled = $('vpSubtract').disabled = $('vpIntersect').disabled = many < 2;
    vp.fill.disabled = vp.fillColor.disabled = !sh.closed;
    const q = sh.pts[vsel.pt];
    $('vpCurvePt').disabled = !q || sh.pts.length < 2;
    $('vpCornerPt').disabled = !q || q.length < 5;
    $('vpJoinPt').disabled = !q || !isSplit(q);
    { // exact values of the picked lines' box
      const B = shapesBox(vsel.cel.vec, vPicked()), r1 = x => Math.round(x * 10) / 10;
      set($('vpX'), 'value', r1(B.x0)); set($('vpY'), 'value', r1(B.y0));
      set($('vpW'), 'value', r1(B.x1 - B.x0)); set($('vpH'), 'value', r1(B.y1 - B.y0));
      $('vpDistH').disabled = $('vpDistV').disabled = many < 3;
      $('vpToStage').disabled = many < 2;
    }
    $('vpFront').disabled = vsel.idx >= n - 1 || many > 1;
    $('vpBack').disabled = vsel.idx <= 0 || many > 1;
    if (many > 1) $('vpCurvePt').disabled = $('vpCornerPt').disabled = $('vpJoinPt').disabled = true;
  }
  vp.color.addEventListener('change', () => editVecShape('Line colour', (v, i) => { v[i].color = vp.color.value; }));
  vp.size.addEventListener('change', () => editVecShape('Line width', (v, i) => { v[i].size = Math.max(0.5, Math.min(200, +vp.size.value || 1)); }));
  vp.line.addEventListener('change', () => editVecShape('Show outline', (v, i) => { v[i].line = vp.line.checked; }));
  vp.fill.addEventListener('change', () => editVecShape('Fill', (v, i) => { v[i].fill = vp.fill.checked ? vp.fillColor.value : null; v[i].fillAlpha = 1; if (!v[i].fill) delete v[i].grad; }));
  $('vpFillType').addEventListener('change', () => editVecShape('Fill type', (v, i) => {
    const t = $('vpFillType').value;
    if (t === 'solid') delete v[i].grad;
    else v[i].grad = { type: t, to: v[i].grad ? v[i].grad.to : $('vpColor2').value, angle: v[i].grad ? v[i].grad.angle : 0 };
  }));
  $('vpColor2').addEventListener('change', () => editVecShape('Gradient colour', (v, i) => { if (v[i].grad) v[i].grad = { ...v[i].grad, to: $('vpColor2').value }; }));
  $('vpGradAngle').addEventListener('change', () => editVecShape('Gradient angle', (v, i) => {
    if (v[i].grad) v[i].grad = { ...v[i].grad, angle: (((+$('vpGradAngle').value || 0) % 360) + 360) % 360 };
  }));
  $('fillType').addEventListener('change', () => { state.fillType = $('fillType').value; $('gradBox').hidden = !['linear', 'radial'].includes(state.fillType); $('gradStopsBox').hidden = $('gradBox').hidden; $('bitmapBox').hidden = state.fillType !== 'bitmap'; renderGradBar(); });
  $('color2').addEventListener('input', () => { state.color2 = $('color2').value; if (state.gradStops) { state.gradStops[state.gradStops.length - 1][1] = state.color2; } renderGradBar(); });
  // The gradient bar: a marker for each colour
  let gradPick = 0;
  function gradStopsNow() { return state.gradStops && state.gradStops.length >= 2 ? state.gradStops : [[0, state.color], [1, state.color2]]; }
  function renderGradBar() {
    const bar = $('gradBar'), stops = gradStopsNow().slice().sort((a, b) => a[0] - b[0]);
    bar.style.background = `linear-gradient(to right, ${stops.map(([p, c]) => `${c} ${Math.round(p * 100)}%`).join(', ')})`;
    bar.innerHTML = '';
    gradStopsNow().forEach(([p, c], i) => {
      const m = document.createElement('span');
      m.className = 'stop' + (i === gradPick ? ' on' : '');
      m.style.left = p * 100 + '%'; m.style.background = c;
      m.dataset.i = i;
      m.setAttribute('aria-label', `Colour ${c} at ${Math.round(p * 100)}%`);
      bar.appendChild(m);
    });
    $('gradStopColor').value = (gradStopsNow()[gradPick] || gradStopsNow()[0])[1];
  }
  $('gradBar').addEventListener('pointerdown', e => {
    const bar = $('gradBar'), R = bar.getBoundingClientRect(), pos = x => Math.max(0, Math.min(1, (x - R.left) / R.width));
    if (!state.gradStops) state.gradStops = gradStopsNow().map(q => q.slice());
    let i = e.target.dataset && e.target.dataset.i !== undefined ? +e.target.dataset.i : -1;
    if (i < 0) { // a new colour, the colour the bar has there
      const p = pos(e.clientX), st2 = state.gradStops.slice().sort((a, b) => a[0] - b[0]);
      let col = st2[0][1];
      for (let k = 0; k < st2.length - 1; k++) if (p >= st2[k][0] && p <= st2[k + 1][0]) { const t = (p - st2[k][0]) / Math.max(1e-6, st2[k + 1][0] - st2[k][0]), A = hexToRgb(st2[k][1]), B = hexToRgb(st2[k + 1][1]); col = '#' + A.map((v, j) => Math.round(v + (B[j] - v) * t).toString(16).padStart(2, '0')).join(''); }
      state.gradStops.push([p, col]); i = state.gradStops.length - 1;
    }
    gradPick = i; renderGradBar();
    const move = ev => {
      const off = Math.abs(ev.clientY - (R.top + R.height / 2)) > 40 && state.gradStops.length > 2;
      state.gradStops[i][0] = Math.round(pos(ev.clientX) * 1000) / 1000;
      bar.style.opacity = off ? 0.5 : 1;
      renderGradBar();
    };
    const up = ev => {
      document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', up);
      bar.style.opacity = 1;
      if (Math.abs(ev.clientY - (R.top + R.height / 2)) > 40 && state.gradStops.length > 2) { state.gradStops.splice(i, 1); gradPick = 0; renderGradBar(); }
    };
    document.addEventListener('pointermove', move); document.addEventListener('pointerup', up);
  });
  $('gradBar').addEventListener('dblclick', e => {
    const i = e.target.dataset && e.target.dataset.i !== undefined ? +e.target.dataset.i : -1;
    if (i >= 0 && state.gradStops && state.gradStops.length > 2) { state.gradStops.splice(i, 1); gradPick = 0; renderGradBar(); }
  });
  $('gradStopColor').addEventListener('input', () => {
    if (!state.gradStops) state.gradStops = gradStopsNow().map(q => q.slice());
    (state.gradStops[gradPick] || state.gradStops[0])[1] = $('gradStopColor').value;
    renderGradBar();
  });
  // A picture fill
  $('bitmapPick').onclick = () => $('bitmapInput').click();
  $('bitmapInput').addEventListener('change', async () => {
    const f = $('bitmapInput').files[0];
    $('bitmapInput').value = '';
    if (!f) return;
    try {
      const pic = await loadPicture(f), k = Math.min(1, 512 / Math.max(pic.width, pic.height)), c2 = makeCanvas(Math.max(1, Math.round(pic.width * k)), Math.max(1, Math.round(pic.height * k)));
      c2.getContext('2d').drawImage(pic, 0, 0, c2.width, c2.height);
      state.bitmapFill = c2.toDataURL('image/png');
      $('bitmapPrev').src = state.bitmapFill;
      setStatus('Picture ready: fill a vector shape with the Fill tool, or draw filled shapes');
    } catch (err) { setStatus(`"${f.name}" could not be read as a picture`); }
  });
  $('gradAngle').addEventListener('change', () => { state.gradAngle = (((+$('gradAngle').value || 0) % 360) + 360) % 360; });
  vp.fillColor.addEventListener('change', () => editVecShape('Fill colour', (v, i) => { v[i].fill = vp.fillColor.value; v[i].fillAlpha = 1; }));
  vp.closed.addEventListener('change', () => editVecShape('Close line', (v, i) => { v[i].closed = vp.closed.checked && v[i].pts.length > 2; }));
  vp.smooth.addEventListener('change', () => editVecShape('Smooth line', (v, i) => {
    v[i].smooth = vp.smooth.checked;
    if (v[i].smooth) v[i].pts = v[i].pts.map(q => q.slice(0, 3)); // a smooth line has no handles
  }));
  $('vpCurvePt').onclick = () => editVecShape('Curve point', (v, i) => {
    const sh = v[i];
    if (sh.smooth && sh.pts.length > 2) { // keep the curve as it is, then pick the nearest new point
      const at = sh.pts[vsel.pt];
      smoothToHandles(sh);
      vsel.pt = nearestIdx(sh.pts, at);
      if (sh.pts[vsel.pt].length > 4) return; // already curved: the line keeps its exact look
    }
    autoHandle(sh, vsel.pt);
  });
  $('vpJoinPt').onclick = () => editVecShape('Join handles', (v, i) => { // both sides line up again, keeping the leaving side
    const q = v[i].pts[vsel.pt];
    if (q && isSplit(q)) v[i].pts[vsel.pt] = q.slice(0, 5);
  });
  $('vpCornerPt').onclick = () => editVecShape('Corner point', (v, i) => { v[i].pts[vsel.pt] = v[i].pts[vsel.pt].slice(0, 3); });
  $('vpDelete').onclick = deleteVecShape;
  $('vpProfile').addEventListener('change', () => editVecShape('Width profile', (v, i) => { if ($('vpProfile').value) v[i].profile = $('vpProfile').value; else delete v[i].profile; }));
  $('vpCap').addEventListener('change', () => editVecShape('Line ends', (v, i) => { if ($('vpCap').value === 'round') delete v[i].cap; else v[i].cap = $('vpCap').value; }));
  $('vpJoin').addEventListener('change', () => editVecShape('Corners', (v, i) => { if ($('vpJoin').value === 'round') delete v[i].join; else v[i].join = $('vpJoin').value; }));

  // ---------- Groups of vector lines ----------
  // Lines with the same shape.grp number are a group: clicking one with the Points tool picks
  // them all, so they move, scale and turn together.
  const groupOf = (v, i) => (v[i] && v[i].grp ? v.map((sh, k) => k).filter(k => v[k].grp === v[i].grp) : [i]);
  const withGroups = (v, list) => [...new Set([].concat(...list.map(i => groupOf(v, i))))].sort((a, b) => a - b);
  function groupLines() {
    const list = vPicked();
    if (list.length < 2) { setStatus('Pick two or more lines to group (Shift+click, or drag a box around them)'); return; }
    const v = vsel.cel.vec, id = Math.max(0, ...v.map(sh => sh.grp || 0)) + 1;
    const layer = curLayer(), f = state.frame, before = v, after = cloneVec(v);
    list.forEach(i => { after[i].grp = id; });
    commit(vecAction('Group', layer, f, before, after));
    setStatus(`Grouped ${list.length} lines. Click any of them to pick the whole group.`);
  }
  function ungroupLines() {
    const list = vPicked(), v = vsel && vsel.cel.vec;
    if (!v || !list.some(i => v[i].grp)) { setStatus('The picked lines are not grouped'); return; }
    const layer = curLayer(), f = state.frame, after = cloneVec(v);
    list.forEach(i => { delete after[i].grp; });
    commit(vecAction('Ungroup', layer, f, v, after));
    setStatus('Ungrouped');
  }
  $('vpGroup').onclick = groupLines;
  $('vpUngroup').onclick = ungroupLines;

  // ---------- Join shapes: union, subtract, intersect ----------
  // The picked closed lines are drawn as pixels (finely), combined, and the result's edges are
  // traced back into vector lines. A hole is joined to the outside edge by a hairline cut.
  function traceMask(mask, W, H) {
    // edges between inside and outside pixels, each going round the inside clockwise
    const out = new Map(), key = (x, y) => y * (W + 1) + x;
    const add = (x0, y0, x1, y1) => { const k = key(x0, y0); if (!out.has(k)) out.set(k, []); out.get(k).push([x1, y1]); };
    const at = (x, y) => x >= 0 && y >= 0 && x < W && y < H && mask[y * W + x];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (!mask[y * W + x]) continue;
      if (!at(x, y - 1)) add(x, y, x + 1, y);
      if (!at(x + 1, y)) add(x + 1, y, x + 1, y + 1);
      if (!at(x, y + 1)) add(x + 1, y + 1, x, y + 1);
      if (!at(x - 1, y)) add(x, y + 1, x, y);
    }
    const loops = [];
    for (const [k0, list0] of out) {
      while (list0.length) {
        const sx = k0 % (W + 1), sy = (k0 - sx) / (W + 1), loop = [[sx, sy]];
        let [cx, cy] = list0.pop(), px = sx, py = sy;
        while (!(cx === sx && cy === sy)) {
          loop.push([cx, cy]);
          const l = out.get(key(cx, cy));
          if (!l || !l.length) break;
          // at a corner touching two ways, turn right so loops stay apart
          let pick = 0;
          if (l.length > 1) {
            const dx = cx - px, dy = cy - py;
            pick = l.findIndex(([nx, ny]) => (nx - cx) === -dy && (ny - cy) === dx);
            if (pick < 0) pick = 0;
          }
          const [nx, ny] = l.splice(pick, 1)[0];
          px = cx; py = cy; cx = nx; cy = ny;
        }
        if (loop.length > 3) loops.push(loop);
      }
    }
    return loops;
  }
  const loopArea = L => { let a = 0; for (let i = 0; i < L.length; i++) { const p = L[i], q = L[(i + 1) % L.length]; a += p[0] * q[1] - q[0] * p[1]; } return a / 2; };
  function inLoop(L, x, y) {
    let inside = false;
    for (let i = 0, j = L.length - 1; i < L.length; j = i++) {
      const [xi, yi] = L[i], [xj, yj] = L[j];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }
  // Smooth curves fitted to a closed outline (Schneider's method): straight where it is straight,
  // a sharp corner where it turns sharply. Points come back as [x, y, 1, outX, outY, inX, inY].
  function fitLoop(L, err) {
    const P0 = simplifyLoop(L, 1.2).map(q => [q[0], q[1]]);
    const n = P0.length;
    if (n < 3) return P0.map(q => [q[0], q[1], 1]);
    const sub = (a, b) => [a[0] - b[0], a[1] - b[1]], norm = v => { const l = Math.hypot(v[0], v[1]) || 1; return [v[0] / l, v[1] / l]; };
    const turn = i => { const a = norm(sub(P0[i], P0[(i - 1 + n) % n])), b = norm(sub(P0[(i + 1) % n], P0[i])); return Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1]))); };
    let corners = []; for (let i = 0; i < n; i++) if (turn(i) > 1.1) corners.push(i);
    if (!corners.length) { let far = 0, fd = -1; P0.forEach((q, i) => { const d = (q[0] - P0[0][0]) ** 2 + (q[1] - P0[0][1]) ** 2; if (d > fd) { fd = d; far = i; } }); corners = [0, far]; }
    const smoothAt = new Set(corners.length === 2 && turn(corners[0]) <= 1.1 ? corners : []);
    const tanAt = (i, dir) => smoothAt.has(i) ? norm(sub(P0[(i + 1) % n], P0[(i - 1 + n) % n])).map(v => v * dir) : norm(sub(P0[(i + dir + n) % n], P0[i]));
    const curves = [];
    for (let c = 0; c < corners.length; c++) {
      const a = corners[c], b = corners[(c + 1) % corners.length], pts = [];
      for (let i = a; ; i = (i + 1) % n) { pts.push(P0[i]); if (i === b && pts.length > 1) break; if (pts.length > n + 1) break; }
      const t1 = tanAt(a, 1), t2 = tanAt(b, -1);
      fitCubic(pts, t1, t2, err * err, curves);
    }
    // at least three points: split the longest curve in half (the shape stays exactly the same)
    while (curves.length && curves.length < 3) {
      let li = 0, ll = -1;
      curves.forEach((cv, i) => { const l = Math.hypot(cv[3][0] - cv[0][0], cv[3][1] - cv[0][1]) + Math.hypot(cv[1][0] - cv[0][0], cv[1][1] - cv[0][1]); if (l > ll) { ll = l; li = i; } });
      const [p0, p1, p2, p3] = curves[li], mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      const a1 = mid(p0, p1), b1 = mid(p1, p2), c1 = mid(p2, p3), a2 = mid(a1, b1), b2 = mid(b1, c1), m = mid(a2, b2);
      curves.splice(li, 1, [p0, a1, a2, m], [m, b2, c1, p3]);
    }
    // curves → points with their handles (straight pieces get none)
    const out = curves.map(cv => [cv[0][0], cv[0][1], 1, cv[1][0] - cv[0][0], cv[1][1] - cv[0][1], 0, 0]);
    curves.forEach((cv, i) => { const nx = out[(i + 1) % out.length]; nx[5] = cv[2][0] - cv[3][0]; nx[6] = cv[2][1] - cv[3][1]; });
    return out;
  }
  function fitCubic(pts, t1, t2, err2, out) {
    const add = (a, b) => [a[0] + b[0], a[1] + b[1]], sub = (a, b) => [a[0] - b[0], a[1] - b[1]], mul = (a, k) => [a[0] * k, a[1] * k], dot = (a, b) => a[0] * b[0] + a[1] * b[1];
    const first = pts[0], last = pts[pts.length - 1], dist = Math.hypot(last[0] - first[0], last[1] - first[1]);
    if (pts.length === 2) { out.push([first, first, last, last]); return; }
    // straight enough: a straight piece
    const dev = Math.max(...pts.map(q => Math.abs((last[0] - first[0]) * (first[1] - q[1]) - (first[0] - q[0]) * (last[1] - first[1])) / Math.max(1e-6, dist)));
    if (dev * dev < err2 * 0.25) { out.push([first, first, last, last]); return; }
    const u = [0];
    for (let i = 1; i < pts.length; i++) u.push(u[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const total = u[u.length - 1] || 1;
    for (let i = 0; i < u.length; i++) u[i] /= total;
    const bez = (b, t) => { const m = 1 - t; return add(add(mul(b[0], m * m * m), mul(b[1], 3 * m * m * t)), add(mul(b[2], 3 * m * t * t), mul(b[3], t * t * t))); };
    const gen = uu => {
      let C00 = 0, C01 = 0, C11 = 0, X0 = 0, X1 = 0;
      pts.forEach((p, i) => {
        const t = uu[i], m = 1 - t, b1 = 3 * t * m * m, b2 = 3 * t * t * m, A1 = mul(t1, b1), A2 = mul(t2, b2);
        C00 += dot(A1, A1); C01 += dot(A1, A2); C11 += dot(A2, A2);
        const tmp = sub(p, add(mul(first, m * m * m + b1), mul(last, b2 + t * t * t)));
        X0 += dot(A1, tmp); X1 += dot(A2, tmp);
      });
      const det = C00 * C11 - C01 * C01;
      let a1 = det ? (X0 * C11 - X1 * C01) / det : 0, a2 = det ? (C00 * X1 - C01 * X0) / det : 0;
      if (a1 < dist * 1e-6 || a2 < dist * 1e-6) { a1 = a2 = dist / 3; }
      return [first, add(first, mul(t1, a1)), add(last, mul(t2, a2)), last];
    };
    let uu = u, b = gen(uu);
    for (let iter = 0; iter < 5; iter++) {
      let worst = 0, at = 0;
      pts.forEach((p, i) => { const q = bez(b, uu[i]), d = (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2; if (d > worst) { worst = d; at = i; } });
      if (worst < err2) { out.push(b); return; }
      if (worst > err2 * 16 || iter === 4) {
        const k = Math.max(1, Math.min(pts.length - 2, at)), tc = (() => { const v = sub(pts[k - 1], pts[k + 1]), l = Math.hypot(v[0], v[1]) || 1; return [v[0] / l, v[1] / l]; })();
        fitCubic(pts.slice(0, k + 1), t1, tc, err2, out);
        fitCubic(pts.slice(k), [-tc[0], -tc[1]], t2, err2, out);
        return;
      }
      // Newton step: better parameters for each point
      uu = uu.map((t, i) => {
        const p = pts[i], m = 1 - t, q = bez(b, t);
        const d1 = add(add(mul(sub(b[1], b[0]), 3 * m * m), mul(sub(b[2], b[1]), 6 * m * t)), mul(sub(b[3], b[2]), 3 * t * t));
        const d2 = add(mul(add(sub(b[2], mul(b[1], 2)), b[0]), 6 * m), mul(add(sub(b[3], mul(b[2], 2)), b[1]), 6 * t));
        const num = dot(sub(q, p), d1), den = dot(d1, d1) + dot(sub(q, p), d2);
        return den ? Math.max(0, Math.min(1, t - num / den)) : t;
      });
      b = gen(uu);
    }
  }
  function joinShapes(op) {
    const list = vPicked();
    const names = { union: 'Union', subtract: 'Subtract', intersect: 'Intersect' };
    if (list.length < 2) { setStatus('Pick two or more closed lines to join (Shift+click them)'); return; }
    const v = vsel.cel.vec, shapes = list.map(i => v[i]);
    if (shapes.some(sh => !sh.closed || sh.pts.length < 3)) { setStatus('Only closed lines can be joined: tick "Closed" for each, or draw them with the rectangle, ellipse, polygon or pen tool'); return; }
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    shapes.forEach(sh => flattenPts(sh).forEach(q => { x0 = Math.min(x0, q[0]); y0 = Math.min(y0, q[1]); x1 = Math.max(x1, q[0]); y1 = Math.max(y1, q[1]); }));
    const k = Math.min(4, Math.max(0.5, 900 / Math.max(1, x1 - x0, y1 - y0)));
    const W = Math.ceil((x1 - x0) * k) + 4, H = Math.ceil((y1 - y0) * k) + 4;
    const c = makeCanvas(W, H), g = c.getContext('2d', { willReadFrequently: true });
    const maskOf = sh => {
      g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, W, H);
      g.setTransform(k, 0, 0, k, 2 - x0 * k, 2 - y0 * k);
      g.fillStyle = '#000'; tracePts(g, sh.pts, true, sh.smooth); g.fill();
      const d = g.getImageData(0, 0, W, H).data, m = new Uint8Array(W * H);
      for (let i = 0; i < m.length; i++) m[i] = d[i * 4 + 3] >= 128 ? 1 : 0;
      return m;
    };
    const masks = shapes.map(maskOf), res = masks[0].slice();
    for (let j = 1; j < masks.length; j++) {
      const m = masks[j];
      for (let i = 0; i < res.length; i++) res[i] = op === 'union' ? res[i] | m[i] : op === 'intersect' ? res[i] & m[i] : res[i] & (1 - m[i]);
    }
    if (!res.some(x => x)) { setStatus(op === 'intersect' ? 'The picked shapes don\'t overlap: nothing would be left' : 'Nothing would be left'); return; }
    const toStage = ([x, y]) => [Math.round(((x - 2) / k + x0) * 100) / 100, Math.round(((y - 2) / k + y0) * 100) / 100];
    if (!window.__ffOldJoin) { // curves fitted to the result's edges, holes kept as holes (with outlines)
      const loops2 = traceMask(res, W, H), outers2 = loops2.filter(L => loopArea(L) > 0), holes2 = loops2.filter(L => loopArea(L) < 0);
      const fitted = L => fitLoop(L, Math.max(0.6, 0.55 * k)).map(q => [Math.round(((q[0] - 2) / k + x0) * 100) / 100, Math.round(((q[1] - 2) / k + y0) * 100) / 100, 1,
        ...(q.length > 3 ? [Math.round(q[3] / k * 100) / 100, Math.round(q[4] / k * 100) / 100, Math.round(q[5] / k * 100) / 100, Math.round(q[6] / k * 100) / 100] : [])]);
      const base2 = shapes[0], made2 = [];
      outers2.forEach(O => {
        const pts = fitted(O);
        if (pts.length < 3) return;
        const hs = holes2.filter(Hh => inLoop(O, Hh[0][0] + 0.5, Hh[0][1] + 0.5) && !outers2.some(O2 => O2 !== O && loopArea(O2) < loopArea(O) && inLoop(O, O2[0][0] + 0.5, O2[0][1] + 0.5) && inLoop(O2, Hh[0][0] + 0.5, Hh[0][1] + 0.5))).map(fitted).filter(Hp => Hp.length > 2);
        const sh = { ...cloneVec([base2])[0], pts, closed: true, smooth: false };
        delete sh.grp; delete sh.holes;
        if (hs.length) sh.holes = hs;
        if (!sh.fill) sh.fill = base2.color;
        made2.push(sh);
      });
      if (!made2.length) { setStatus('Nothing would be left'); return; }
      if (made2.length > 1) { const id = Math.max(0, ...v.map(sh => sh.grp || 0)) + 1; made2.forEach(sh => { sh.grp = id; }); }
      const layer2 = curLayer(), f2 = state.frame, at2 = Math.min(...list), cel2 = vsel.cel;
      const after2 = v.filter((sh, i) => !list.includes(i));
      after2.splice(at2, 0, ...made2);
      commit(vecAction(names[op], layer2, f2, v, after2));
      vsel = { cel: cel2, idx: at2 + made2.length - 1, pt: -1, idxs: made2.length > 1 ? made2.map((_, i) => at2 + i) : undefined };
      refresh();
      const nh = made2.reduce((n, sh) => n + (sh.holes ? sh.holes.length : 0), 0);
      setStatus(`${names[op]}: ${made2.length} shape${made2.length > 1 ? 's (grouped)' : ''}${nh ? `, with ${nh} hole${nh > 1 ? 's' : ''}` : ''}`);
      return;
    }
    const loops = traceMask(res, W, H);
    const outers = loops.filter(L => loopArea(L) > 0), holes = loops.filter(L => loopArea(L) < 0);
    const tol = Math.max(0.6, 0.7 * k);
    const simp = L => { // a closed loop: split it at the point furthest from its start, simplify each half
      let far = 0, fd = -1;
      L.forEach((q, i) => { const d = (q[0] - L[0][0]) ** 2 + (q[1] - L[0][1]) ** 2; if (d > fd) { fd = d; far = i; } });
      const P3 = q => [q[0], q[1], 1];
      const a = simplify(L.slice(0, far + 1).map(P3), tol), b = simplify(L.slice(far).concat([L[0]]).map(P3), tol);
      return a.concat(b.slice(1, -1));
    };
    const base = shapes[0], made = [];
    let cut = false;
    outers.forEach(O => {
      let poly = simp(O);
      if (poly.length < 3) return;
      holes.filter(Hh => inLoop(O, Hh[0][0] + 0.5, Hh[0][1] + 0.5)).forEach(Hh => {
        const hp = simp(Hh);
        if (hp.length < 3) return;
        let best = [0, 0, Infinity];
        poly.forEach((p, a) => hp.forEach((q, b) => { const d = (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2; if (d < best[2]) best = [a, b, d]; }));
        const [a, b] = best, hole = hp.slice(b).concat(hp.slice(0, b));
        poly = poly.slice(0, a + 1).concat(hole, [hole[0]], poly.slice(a)); // in along the cut, round the hole, back out
        cut = true;
      });
      const sh = { ...cloneVec([base])[0], pts: poly.map(q => toStage(q).concat([1])), closed: true, smooth: false };
      delete sh.grp;
      if (!sh.fill) sh.fill = base.color;
      if (cut) sh.line = false; // the cut would show as a line
      made.push(sh);
    });
    if (!made.length) { setStatus('Nothing would be left'); return; }
    if (made.length > 1) { const id = Math.max(0, ...v.map(sh => sh.grp || 0)) + 1; made.forEach(sh => { sh.grp = id; }); }
    const layer = curLayer(), f = state.frame, at = Math.min(...list);
    const after = v.filter((sh, i) => !list.includes(i));
    after.splice(at, 0, ...made);
    const cel = vsel.cel;
    commit(vecAction(names[op], layer, f, v, after));
    vsel = { cel, idx: at + made.length - 1, pt: -1, idxs: made.length > 1 ? made.map((_, i) => at + i) : undefined };
    refresh();
    setStatus(`${names[op]}: ${made.length} shape${made.length > 1 ? 's (grouped)' : ''}${cut ? '. It has a hole, so it is shown without an outline (the hole is joined to the edge by a hairline cut)' : ''}`);
  }
  $('vpUnion').onclick = () => joinShapes('union');
  $('vpSubtract').onclick = () => joinShapes('subtract');
  $('vpIntersect').onclick = () => joinShapes('intersect');
  $('vpStyle').addEventListener('change', () => editVecShape('Line style', (v, i) => {
    if ($('vpStyle').value === 'solid') delete v[i].style; else v[i].style = $('vpStyle').value;
  }));
  [$('vpTaperA'), $('vpTaperB')].forEach(el => el.addEventListener('change', () => editVecShape('Taper', (v, i) => {
    const t = [$('vpTaperA'), $('vpTaperB')].map(x => Math.max(0, Math.min(50, +x.value || 0)) / 100);
    if (t[0] || t[1]) v[i].taper = t; else delete v[i].taper;
  })));
  $('lineStyle').addEventListener('change', () => { state.lineStyle = $('lineStyle').value; });
  [['taperA', 0], ['taperB', 1]].forEach(([id, k]) => $(id).addEventListener('input', () => {
    state.taper[k] = +$(id).value / 100;
    $(id + 'Val').textContent = $(id).value;
  }));
  document.querySelectorAll('[data-align]').forEach(b => { b.onclick = () => alignPicked(b.dataset.align); });
  $('vpDistH').onclick = () => distributePicked('x');
  $('vpDistV').onclick = () => distributePicked('y');
  [['vpX', 'x'], ['vpY', 'y'], ['vpW', 'w'], ['vpH', 'h']].forEach(([id, f]) => $(id).addEventListener('change', () => setPickedBox(f, +$(id).value)));
  [['vpRotBy', 'rot'], ['vpSkewBy', 'skew']].forEach(([id, f]) => $(id).addEventListener('change', () => { const v = +$(id).value; $(id).value = 0; setPickedBox(f, v); }));
  $('vpFlipH').onclick = () => flipPicked(true);
  $('vpFlipV').onclick = () => flipPicked(false);
  $('vpRot90').onclick = () => rotatePicked(90);
  $('vpBox').onclick = () => { if (vselShape()) { vsel.box = !vsel.box; vsel.pt = -1; refresh(); } };
  $('vpFront').onclick = () => editVecShape('Bring forward', (v, i) => { v.splice(i + 1, 0, v.splice(i, 1)[0]); return i + 1; });
  $('vpBack').onclick = () => editVecShape('Send backward', (v, i) => { v.splice(i - 1, 0, v.splice(i, 1)[0]); return i - 1; });

  // ---------- Pen tool (P) ----------
  // Click to place corner points, drag to pull out a curve. Click the first point to close the
  // shape; Enter or double-click ends an open line; Backspace takes the last point away; Esc
  // drops it. Works on vector layers (an editable line) and paint layers (painted in).
  let pen = null; // { layer, frame, pts, dragging, hover }
  const r2 = x => Math.round(x * 100) / 100;
  function penDown(e, p, layer) {
    const f = state.frame;
    if (pen && (pen.layer !== layer || pen.frame !== f)) finishPen(false);
    if (!pen) { pen = { layer, frame: f, pts: [] }; setStatus('Pen: click for corners, drag for curves. Click the first point to close; Enter or double-click to end; Backspace undoes a point; Esc drops the line.'); }
    const tol = 8 / state.zoom, P = pen.pts;
    if (e.detail >= 2 && P.length >= 2) { finishPen(false); return; }
    if (P.length >= 3 && Math.hypot(P[0][0] - p.x, P[0][1] - p.y) <= tol) { finishPen(true); return; }
    P.push([r2(p.x), r2(p.y), 1]);
    pen.dragging = { start: p };
    try { stage.setPointerCapture(e.pointerId); } catch (err) { /* keep going without capture */ }
    drawOverlay();
  }
  function penMove(e) {
    let p = toCanvas(e);
    if (!pen) { drawOverlay(); return; }
    if (!pen.dragging) p = snapPoint(p);
    pen.hover = p;
    if (pen.dragging) {
      const q = pen.pts[pen.pts.length - 1];
      let hx = p.x - q[0], hy = p.y - q[1];
      if (e.shiftKey) { const a = Math.round(Math.atan2(hy, hx) / (Math.PI / 4)) * (Math.PI / 4), L = Math.hypot(hx, hy); hx = Math.cos(a) * L; hy = Math.sin(a) * L; }
      pen.pts[pen.pts.length - 1] = Math.hypot(hx, hy) > 2 / state.zoom ? [q[0], q[1], 1, r2(hx), r2(hy)] : [q[0], q[1], 1];
    }
    drawOverlay();
  }
  function penShape(pts, closed) {
    const filled = closed && state.shapeFill;
    const sh = { color: state.color, size: state.size, alpha: state.alpha, closed, smooth: false, line: !filled, fill: filled ? state.color : null, pts };
    if (state.lineStyle && state.lineStyle !== 'solid') sh.style = state.lineStyle;
    if (state.taper && (state.taper[0] || state.taper[1]) && !closed) sh.taper = state.taper.slice();
    if (filled && state.fillType !== 'solid') sh.grad = { type: state.fillType, to: state.color2, angle: state.gradAngle };
    return sh;
  }
  function finishPen(closed) {
    const P = pen;
    pen = null;
    drawOverlay();
    if (!P || P.pts.length < 2 || !state.layers.includes(P.layer)) { if (P && P.pts.length) setStatus('A pen line needs at least two points'); return; }
    const { layer, frame } = P, sh = penShape(P.pts.map(q => q.slice()), closed && P.pts.length >= 3);
    if (isVector(layer)) {
      const before = cloneVec(vecOf(layer.cels[frame]) || []);
      commit(vecAction('Pen', layer, frame, before, before.concat([sh])));
    } else {
      const before = celData(layer, frame), cel = getCel(layer, frame, true), ctx = cel.getContext('2d');
      drawShapes(ctx, [sh]);
      commit(celAction('Pen', layer, frame, before, ctx.getImageData(0, 0, state.w, state.h)));
    }
  }
  function penKey(e) {
    if (!pen) return false;
    if (e.key === 'Enter') { e.preventDefault(); finishPen(false); return true; }
    if (e.key === 'Escape') { pen = null; drawOverlay(); setStatus('Pen line dropped'); return true; }
    if (e.key === 'Backspace' || e.key === 'Delete') {
      e.preventDefault();
      pen.pts.pop();
      if (!pen.pts.length) pen = null;
      drawOverlay();
      return true;
    }
    return false;
  }
  function drawPenOverlay() {
    if (!pen || pen.frame !== state.frame || pen.layer !== curLayer()) return;
    const z = state.zoom, P = pen.pts, last = P[P.length - 1];
    if (P.length > 1) { const sh = penShape(P, false); drawShapes(octx, [sh]); }
    octx.lineWidth = 1.2 / z;
    octx.strokeStyle = '#4f8cff';
    if (P.length > 1) { tracePts(octx, P, false, false); octx.stroke(); }
    const h = pen.hover;
    if (h && !pen.dragging && last) { // where the next piece of line would go
      octx.setLineDash([4 / z, 3 / z]);
      octx.beginPath();
      octx.moveTo(last[0], last[1]);
      const o = hOut(last);
      octx.bezierCurveTo(o[0], o[1], h.x, h.y, h.x, h.y);
      octx.stroke();
      octx.setLineDash([]);
    }
    if (last && last.length > 4) { // the last point's handle
      const o = hOut(last), n2 = hIn(last);
      octx.beginPath(); octx.moveTo(n2[0], n2[1]); octx.lineTo(o[0], o[1]); octx.stroke();
      [o, n2].forEach(q => { octx.beginPath(); octx.arc(q[0], q[1], 3.5 / z, 0, Math.PI * 2); octx.fillStyle = '#4f8cff'; octx.fill(); });
    }
    const hs = 7 / z, nearFirst = h && P.length >= 3 && Math.hypot(P[0][0] - h.x, P[0][1] - h.y) <= 8 / z;
    P.forEach((q, i) => {
      octx.fillStyle = i === P.length - 1 ? '#4f8cff' : '#fff';
      octx.strokeStyle = '#4f8cff';
      if (i === 0 && nearFirst) { octx.beginPath(); octx.arc(q[0], q[1], hs, 0, Math.PI * 2); octx.fillStyle = '#fbbf24'; octx.fill(); octx.stroke(); return; }
      octx.fillRect(q[0] - hs / 2, q[1] - hs / 2, hs, hs);
      octx.strokeRect(q[0] - hs / 2, q[1] - hs / 2, hs, hs);
    });
  }

  // ---------- Several vector lines at once, and the transform box ----------
  // Points tool: Shift+click adds or removes a line, dragging on empty space picks every line it
  // touches, Ctrl+A picks them all. With two or more lines (or "Transform box" for one) a box
  // appears: drag inside to move, corners to scale, edges to stretch (Ctrl: slant), the round
  // handle to rotate.
  // ---------- Width tool (W): make a vector line thicker or thinner at any spot ----------
  // A line's points carry a width factor (the third number, like pen pressure); the tool sets the
  // factor of the point nearest where you press (adding a point there first if none is close).
  let wDrag = null;
  function startWidth(e, p, layer) {
    const f = state.frame, cel = layer.cels[f], v = cel && vecOf(cel);
    if (!isVector(layer) || !v || !v.length) { setStatus('The Width tool works on vector lines'); return; }
    const tol = 10 / state.zoom;
    let best = null;
    v.forEach((sh, i) => {
      if (sh.line === false || !(sh.size > 0)) return;
      const d = shapeDist({ ...sh, fill: null }, p, scratchCtx);
      if (d <= tol + sh.size / 2 && (!best || d < best.d)) best = { i, d };
    });
    if (!best) { setStatus('Press on a vector line, then drag sideways'); return; }
    const before = cloneVec(v), sh = v[best.i], P = sh.pts;
    let k = -1, kd = 12 / state.zoom;
    P.forEach((q, j) => { const d = Math.hypot(q[0] - p.x, q[1] - p.y); if (d < kd) { kd = d; k = j; } });
    if (k < 0 && !hasHandles(P)) { // add a point on the nearest straight piece
      let seg = -1, sd = Infinity, at = null;
      const n = P.length, segs = sh.closed ? n : n - 1;
      for (let j = 0; j < segs; j++) {
        const a = P[j], b = P[(j + 1) % n], ex = b[0] - a[0], ey = b[1] - a[1], L = ex * ex + ey * ey;
        const t = L ? Math.max(0, Math.min(1, ((p.x - a[0]) * ex + (p.y - a[1]) * ey) / L)) : 0, qx = a[0] + t * ex, qy = a[1] + t * ey, d = Math.hypot(qx - p.x, qy - p.y);
        if (d < sd) { sd = d; seg = j; at = [qx, qy, a[2] + (b[2] - a[2]) * t]; }
      }
      if (seg >= 0) { P.splice(seg + 1, 0, at.map(x => Math.round(x * 100) / 100)); k = seg + 1; }
    }
    if (k < 0) { setStatus('Press closer to a point of this curved line'); return; }
    wDrag = { layer, f, cel, i: best.i, k, before, q: P[k].slice(0, 2) };
    rasterVec(cel);
    try { stage.setPointerCapture(e.pointerId); } catch (err) { /* fine */ }
  }
  function dragWidth(e) {
    const d = wDrag, p = toCanvas(e), sh = d.cel.vec[d.i];
    const w = Math.hypot(p.x - d.q[0], p.y - d.q[1]) * 2; // the line's full width at this point
    sh.pts[d.k][2] = Math.round(Math.max(0.05, Math.min(8, w / Math.max(0.5, sh.size))) * 100) / 100;
    rasterVec(d.cel);
    d.moved = true;
    setStatus(`Width here: ${Math.round(w)} px`);
    scheduleRender();
  }
  function endWidth() {
    const d = wDrag;
    wDrag = null;
    if (!d.moved) { d.cel.vec = d.before; rasterVec(d.cel); refresh(); return; }
    const after = cloneVec(d.cel.vec);
    d.cel.vec = d.before; rasterVec(d.cel);
    commit(vecAction('Width', d.layer, d.f, d.before, after));
  }

  // ---------- Warp tool (D): pins on a drawing; dragging one bends the drawing round it ----------
  let warpPins = null, warpDrag = null; // warpPins: { layer, f, pins: [[x, y]] }
  function warpField(pins, i, to) { // where a point goes when pin i moves to `to` and the other pins stay
    const dx = to[0] - pins[i][0], dy = to[1] - pins[i][1];
    return (x, y) => {
      let sw = 0, wi = 0;
      for (let j = 0; j < pins.length; j++) { const d2 = (x - pins[j][0]) ** 2 + (y - pins[j][1]) ** 2, w = 1 / Math.pow(d2 + 64, 1.5); sw += w; if (j === i) wi = w; }
      const k = sw ? wi / sw : 1;
      return [x + dx * k, y + dy * k];
    };
  }
  function startWarp(e, p, layer) {
    const f = state.frame, T = ftTarget(layer, f);
    if (!T) { setStatus('Nothing to warp here: draw something on this layer and frame first'); return; }
    if (!warpPins || warpPins.layer !== layer || warpPins.f !== f) warpPins = { layer, f, pins: [] };
    const tol = 9 / state.zoom, i = warpPins.pins.findIndex(q => Math.hypot(q[0] - p.x, q[1] - p.y) <= tol);
    if (i >= 0 && e.altKey) { warpPins.pins.splice(i, 1); drawOverlay(); return; }
    if (i < 0) {
      const B = T.B;
      if (p.x < B.x0 - tol || p.x > B.x1 + tol || p.y < B.y0 - tol || p.y > B.y1 + tol) { setStatus('Put pins on the drawing itself'); return; }
      warpPins.pins.push([p.x, p.y]);
      setStatus(warpPins.pins.length === 1 ? 'Pinned. Add more pins where the drawing should hold still, then drag a pin to bend it.' : `${warpPins.pins.length} pins`);
      drawOverlay();
      return;
    }
    // the whole drawing (all lines on a vector frame) is warped
    const all = { ...T, list: T.kind === 'vec' ? T.cel.vec.map((_, j) => j) : undefined };
    warpDrag = { layer, f, T: all, i, from: warpPins.pins[i].slice(), before: T.kind === 'vec' ? cloneVec(T.cel.vec) : celData(layer, f), src: T.kind === 'pix' ? copyCanvas(T.cel) : null };
    try { stage.setPointerCapture(e.pointerId); } catch (err) { /* fine */ }
  }
  function dragWarp(e) {
    const d = warpDrag, p = toCanvas(e);
    d.to = [p.x, p.y];
    warpPins.pins[d.i] = d.to.slice();
    const pins = warpPins.pins.map((q, j) => (j === d.i ? d.from : q)), F = warpField(pins, d.i, d.to);
    if (d.T.kind === 'vec') {
      const out = cloneVec(d.before);
      const wq = q => { const [x, y] = F(q[0], q[1]), r = [x, y, q[2]]; if (q.length > 4) { const o = F(q[0] + q[3], q[1] + q[4]); r.push(o[0] - x, o[1] - y); if (q.length > 6) { const ii = F(q[0] + q[5], q[1] + q[6]); r.push(ii[0] - x, ii[1] - y); } } return r.map(v => Math.round(v * 100) / 100); };
      out.forEach(sh => { sh.pts = sh.pts.map(wq); if (sh.holes) sh.holes = sh.holes.map(H => H.map(wq)); });
      d.T.cel.vec = out; rasterVec(d.T.cel);
    } else {
      const ctx = d.T.cel.getContext('2d'), N = 24, B = { x0: 0, y0: 0, x1: state.w, y1: state.h };
      ctx.clearRect(0, 0, state.w, state.h);
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
        const sx0 = state.w * i / N, sx1 = state.w * (i + 1) / N, sy0 = state.h * j / N, sy1 = state.h * (j + 1) / N;
        const P00 = F(sx0, sy0), P10 = F(sx1, sy0), P01 = F(sx0, sy1), P11 = F(sx1, sy1);
        warpTri(ctx, d.src, [sx0, sy0, sx1, sy0, sx0, sy1], [P00, P10, P01]);
        warpTri(ctx, d.src, [sx1, sy0, sx1, sy1, sx0, sy1], [P10, P11, P01]);
      }
      d.T.cel._bbox = undefined; d.T.cel._blob = null;
      void B;
    }
    d.moved = true;
    scheduleRender();
  }
  function endWarp() {
    const d = warpDrag;
    warpDrag = null;
    if (!d.moved) { refresh(); return; }
    if (d.T.kind === 'vec') { const after = cloneVec(d.T.cel.vec); d.T.cel.vec = d.before; rasterVec(d.T.cel); commit(vecAction('Warp', d.layer, d.f, d.before, after)); }
    else commit(celAction('Warp', d.layer, d.f, d.before, d.T.cel.getContext('2d').getImageData(0, 0, state.w, state.h)));
  }
  function drawWarpOverlay() {
    if (!warpPins || warpPins.layer !== curLayer() || warpPins.f !== state.frame) return;
    const z = state.zoom;
    octx.save();
    warpPins.pins.forEach((q, i) => {
      octx.fillStyle = warpDrag && warpDrag.i === i ? '#f59e0b' : '#4f8cff';
      octx.strokeStyle = '#fff'; octx.lineWidth = 1.5 / z;
      octx.beginPath(); octx.arc(q[0], q[1], 5 / z, 0, Math.PI * 2); octx.fill(); octx.stroke();
    });
    octx.restore();
  }
  $('warpClear').onclick = () => { warpPins = null; drawOverlay(); setStatus('Pins removed'); };

  // ---------- Deco tool (X): grid fill and vine fill (the symmetry brush paints like the brush) ----------
  function updateDecoPanel() {
    const m = state.decoMode;
    $('decoCopiesRow').hidden = $('decoMirrorRow').hidden = m !== 'symmetry';
    $('decoGapRow').hidden = $('decoShapeRow').hidden = m !== 'grid';
    $('decoLeafRow').hidden = $('decoLenRow').hidden = m !== 'vine';
    $('decoInfo').textContent = m === 'symmetry' ? 'Paint: every stroke is repeated round the middle of the stage.'
      : m === 'grid' ? 'Click to fill the stage with a grid of shapes in the current colour and size (inside a vector shape, only that shape).'
      : 'Click to grow a vine with leaves from that spot. The stem is the current colour.';
  }
  $('decoMode').addEventListener('change', e => { state.decoMode = e.target.value; updateDecoPanel(); });
  $('decoCopies').addEventListener('change', e => { state.decoCopies = Math.max(2, Math.min(16, +e.target.value || 6)); });
  $('decoMirror').addEventListener('change', e => { state.decoMirror = e.target.checked; });
  $('decoGap').addEventListener('change', e => { state.decoGap = Math.max(6, Math.min(400, +e.target.value || 40)); });
  $('decoShape').addEventListener('change', e => { state.decoShape = e.target.value; });
  $('decoLeaf').addEventListener('change', e => { state.decoLeaf = e.target.value; });
  $('decoLen').addEventListener('change', e => { state.decoLen = Math.max(50, Math.min(3000, +e.target.value || 600)); });
  function decoShapes(p, layer, f) {
    const col = state.color, base = { color: col, size: 1, alpha: state.alpha, closed: true, smooth: false, line: false, fill: col, fillAlpha: 1 };
    const out = [];
    if (state.decoMode === 'grid') {
      let inside = () => true;
      const v = isVector(layer) && vecOf(layer.cels[f]);
      if (v) for (let i = v.length - 1; i >= 0; i--) {
        const sh = v[i];
        if (!sh.closed || sh.pts.length < 3) continue;
        tracePts(scratchCtx, sh.pts, true, sh.smooth);
        if (scratchCtx.isPointInPath(p.x, p.y)) { const path = new Path2D(); tracePts(scratchCtx, sh.pts, true, sh.smooth); inside = (x, y) => { tracePts(scratchCtx, sh.pts, true, sh.smooth); return scratchCtx.isPointInPath(x, y); }; void path; break; }
      }
      const g = state.decoGap, r = Math.max(1, Math.min(g * 0.45, state.size / 2 + 2));
      for (let y = g / 2; y < state.h; y += g) for (let x = g / 2; x < state.w; x += g) {
        if (!inside(x, y)) continue;
        const pts = state.decoShape === 'dot' ? Array.from({ length: 8 }, (_, i) => [x + Math.cos(i / 8 * 6.283) * r * 1.08, y + Math.sin(i / 8 * 6.283) * r * 1.08, 1])
          : state.decoShape === 'diamond' ? [[x, y - r, 1], [x + r, y, 1], [x, y + r, 1], [x - r, y, 1]] : [[x - r, y - r, 1], [x + r, y - r, 1], [x + r, y + r, 1], [x - r, y + r, 1]];
        out.push({ ...base, smooth: state.decoShape === 'dot', pts: pts.map(q => q.map(n => Math.round(n * 100) / 100)) });
      }
      return out;
    }
    // vine: a wandering stem that branches, with leaves along it (the same click always grows the same vine)
    let seed = (Math.round(p.x) * 73856093) ^ (Math.round(p.y) * 19349663);
    const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296);
    const grow = (x, y, ang, len, width, depth) => {
      const pts = [[x, y, 1]];
      let turn = (rnd() - 0.5) * 0.08;
      for (let d = 0, k = 0; d < len; d += 8, k++) {
        turn += (rnd() - 0.5) * 0.05; turn = Math.max(-0.09, Math.min(0.09, turn));
        ang += turn; x += Math.cos(ang) * 8; y += Math.sin(ang) * 8;
        if (x < -20 || y < -20 || x > state.w + 20 || y > state.h + 20) break;
        pts.push([Math.round(x * 10) / 10, Math.round(y * 10) / 10, 1]);
        if (k % 3 === 2) { // a leaf
          const side = k % 6 === 2 ? 1 : -1, la = ang + side * 1.0, L = 10 + rnd() * 8, cx = x + Math.cos(la) * L * 0.5, cy = y + Math.sin(la) * L * 0.5;
          const nx = Math.cos(la), ny = Math.sin(la), wx = -ny * L * 0.32, wy = nx * L * 0.32;
          out.push({ ...base, color: state.decoLeaf, fill: state.decoLeaf, smooth: true, pts: [[x, y, 1], [cx + wx, cy + wy, 1], [x + nx * L, y + ny * L, 1], [cx - wx, cy - wy, 1]].map(q => q.map(n => Math.round(n * 10) / 10)) });
        }
        if (depth < 3 && k > 4 && rnd() < 0.06) grow(x, y, ang + (rnd() < 0.5 ? -1 : 1) * (0.5 + rnd() * 0.5), (len - d) * 0.6, width * 0.7, depth + 1);
      }
      if (pts.length > 1) out.unshift({ color: state.color, size: Math.max(1, width), alpha: state.alpha, closed: false, smooth: true, line: true, fill: null, pts: simplify(pts, 0.8) });
    };
    grow(p.x, p.y, -Math.PI / 2 + (rnd() - 0.5) * 1.2, state.decoLen, Math.max(1.5, state.size / 2), 0);
    return out;
  }
  function decoFill(layer, f, p) {
    const shapes = decoShapes(p, layer, f);
    if (!shapes.length) { setStatus('Nothing to fill here'); return; }
    const label = state.decoMode === 'grid' ? 'Grid fill' : 'Vine fill';
    if (isVector(layer)) {
      const before = cloneVec(vecOf(layer.cels[f]) || []);
      commit(vecAction(label, layer, f, before, before.concat(shapes)));
    } else {
      const before = celData(layer, f), cel = getCel(layer, f, true), ctx = cel.getContext('2d');
      drawShapes(ctx, shapes);
      cel._bbox = undefined; cel._blob = null;
      commit(celAction(label, layer, f, before, ctx.getImageData(0, 0, state.w, state.h)));
    }
    setStatus(`${label}: ${shapes.length} shapes`);
  }

  // ---------- Free transform (Q): scale and rotate, distort, envelope ----------
  // The drawing (or the picked vector lines) sits in a box; nine control points (corners, side
  // middles, centre) say where the box's parts go. The drawing follows a smooth (biquadratic)
  // mapping through them: straight when the points stay in line, bent in Envelope mode.
  let ftMode = 'scale', ftDrag = null;
  const ftGrid0 = B => [0, 1, 2].map(r => [0, 1, 2].map(c => [B.x0 + (B.x1 - B.x0) * c / 2, B.y0 + (B.y1 - B.y0) * r / 2]));
  function ftMap(G, u, v) {
    const bu = [(1 - u) * (1 - u), 2 * u * (1 - u), u * u], bv = [(1 - v) * (1 - v), 2 * v * (1 - v), v * v];
    let x = 0, y = 0;
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) { const w = bv[r] * bu[c]; x += G[r][c][0] * w; y += G[r][c][1] * w; }
    return [x, y];
  }
  // what the tool works on here: the picked vector lines (or all of them), or the painted drawing
  function ftTarget(layer, f) {
    const cel = layer.cels[f];
    if (!cel) return null;
    if (isVector(layer)) {
      const v = vecOf(cel) || [];
      if (!v.length) return null;
      const list = vsel && vsel.cel === cel && vPicked().length ? vPicked() : v.map((_, i) => i);
      return { kind: 'vec', cel, list, B: shapesBox(v, list) };
    }
    const b = contentBox(cel);
    return b ? { kind: 'pix', cel, B: { x0: b.x, y0: b.y, x1: b.x + b.w, y1: b.y + b.h } } : null;
  }
  function updateFtInfo() {
    document.querySelectorAll('[data-ftmode]').forEach(b => b.classList.toggle('active', b.dataset.ftmode === ftMode));
    $('ftInfo').textContent = ftMode === 'scale' ? 'Drag a corner to scale (Shift keeps the shape), a side to stretch, just outside a corner to rotate, inside to move.'
      : ftMode === 'distort' ? 'Drag a corner on its own: the drawing follows, like a picture on a stretched sheet.'
      : 'Drag any of the nine points to bend the drawing. Works on vector lines and painted drawings.';
  }
  document.querySelectorAll('[data-ftmode]').forEach(b => { b.onclick = () => { ftMode = b.dataset.ftmode; updateFtInfo(); drawOverlay(); }; });
  // ~ the handles shown in each mode: [row, col]
  const ftHandles = () => (ftMode === 'envelope' ? [[0, 0], [0, 1], [0, 2], [1, 0], [1, 1], [1, 2], [2, 0], [2, 1], [2, 2]]
    : ftMode === 'distort' ? [[0, 0], [0, 2], [2, 0], [2, 2]] : [[0, 0], [0, 1], [0, 2], [1, 0], [1, 2], [2, 0], [2, 1], [2, 2]]);
  function startFree(e, p, layer) {
    const f = state.frame, T = ftTarget(layer, f);
    if (!T) { setStatus('Nothing to transform here: draw something on this layer and frame first'); return; }
    const G = ftGrid0(T.B), z = state.zoom, tol = 8 / z;
    let hit = null;
    ftHandles().forEach(([r, c]) => { if (!hit && Math.hypot(G[r][c][0] - p.x, G[r][c][1] - p.y) <= tol) hit = [r, c]; });
    let kind = hit ? 'point' : null;
    if (!hit && ftMode === 'scale') { // just outside a corner: rotate; inside: move
      const near = [[0, 0], [0, 2], [2, 0], [2, 2]].some(([r, c]) => Math.hypot(G[r][c][0] - p.x, G[r][c][1] - p.y) <= 26 / z);
      const inside = p.x >= T.B.x0 && p.x <= T.B.x1 && p.y >= T.B.y0 && p.y <= T.B.y1;
      kind = inside ? 'move' : near ? 'rotate' : null;
    } else if (!hit) kind = p.x >= T.B.x0 && p.x <= T.B.x1 && p.y >= T.B.y0 && p.y <= T.B.y1 ? 'move' : null;
    if (!kind) return;
    ftDrag = { layer, f, T, G0: G, G: G.map(r => r.map(q => q.slice())), hit, kind, p0: p,
      before: T.kind === 'vec' ? cloneVec(T.cel.vec) : celData(layer, f), src: T.kind === 'pix' ? copyCanvas(T.cel) : null, others: [] };
    // the same change on the other keyframes of this layer in the selected frames (or the Edit multiple frames band)
    let f0 = f, f1 = f;
    if (tlSel) { const S = selInfo(); if (S.layers.includes(layer)) { f0 = S.f0; f1 = S.f1; } }
    else if (state.editMulti) { f0 = Math.max(0, f - onionSet.before); f1 = Math.min(state.frameCount - 1, f + onionSet.after); }
    const seen = new Set([T.cel]);
    for (let g = f0; g <= f1; g++) {
      const c = layer.cels[g];
      if (!c || seen.has(c) || tweenAt(layer, g)) continue;
      seen.add(c);
      const kf = layer.cels.indexOf(c), vec = T.kind === 'vec';
      if (vec !== !!c.vec) continue;
      const cb = !vec && contentBox(c);
      if (!vec && !cb) continue;
      ftDrag.others.push({ layer, f: kf, T: { kind: T.kind, cel: c, list: vec ? c.vec.map((_, i) => i) : undefined, B: T.B }, meshB: cb ? { x0: cb.x, y0: cb.y, x1: cb.x + cb.w, y1: cb.y + cb.h } : null, before: vec ? cloneVec(c.vec) : celData(layer, kf), src: vec ? null : copyCanvas(c) });
    }
    try { stage.setPointerCapture(e.pointerId); } catch (err) { /* fine */ }
  }
  function dragFree(e) {
    const d = ftDrag, p = toCanvas(e), G0 = d.G0, B = d.T.B, G = G0.map(r => r.map(q => q.slice()));
    const cx = (B.x0 + B.x1) / 2, cy = (B.y0 + B.y1) / 2, dx = p.x - d.p0.x, dy = p.y - d.p0.y;
    const each = fn => { for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) G[r][c] = fn(G0[r][c], r, c); };
    if (d.kind === 'move') each(q => [q[0] + dx, q[1] + dy]);
    else if (d.kind === 'rotate') {
      const a = Math.atan2(p.y - cy, p.x - cx) - Math.atan2(d.p0.y - cy, d.p0.x - cx), ang = e.shiftKey ? Math.round(a / (Math.PI / 12)) * (Math.PI / 12) : a;
      const co = Math.cos(ang), si = Math.sin(ang);
      each(q => [cx + (q[0] - cx) * co - (q[1] - cy) * si, cy + (q[0] - cx) * si + (q[1] - cy) * co]);
    } else if (ftMode === 'scale') { // from the opposite corner or side
      const [r, c] = d.hit, ox = c === 0 ? B.x1 : c === 2 ? B.x0 : cx, oy = r === 0 ? B.y1 : r === 2 ? B.y0 : cy;
      let sx = c === 1 ? 1 : (p.x - ox) / ((c === 0 ? B.x0 : B.x1) - ox), sy = r === 1 ? 1 : (p.y - oy) / ((r === 0 ? B.y0 : B.y1) - oy);
      if (e.shiftKey && c !== 1 && r !== 1) { const k = Math.max(Math.abs(sx), Math.abs(sy)); sx = Math.sign(sx || 1) * k; sy = Math.sign(sy || 1) * k; }
      each(q => [ox + (q[0] - ox) * sx, oy + (q[1] - oy) * sy]);
    } else if (ftMode === 'distort') { // the corner moves; the sides and the middle stay in line with the corners
      const C = { '0,0': G0[0][0], '0,2': G0[0][2], '2,0': G0[2][0], '2,2': G0[2][2] }, key = d.hit.join(',');
      C[key] = [G0[d.hit[0]][d.hit[1]][0] + dx, G0[d.hit[0]][d.hit[1]][1] + dy];
      each((q, r, c) => { const u = c / 2, v = r / 2, a = C['0,0'], b = C['0,2'], cc = C['2,0'], dd = C['2,2'];
        return [(1 - u) * (1 - v) * a[0] + u * (1 - v) * b[0] + (1 - u) * v * cc[0] + u * v * dd[0], (1 - u) * (1 - v) * a[1] + u * (1 - v) * b[1] + (1 - u) * v * cc[1] + u * v * dd[1]]; });
    } else { const [r, c] = d.hit; G[r][c] = [G0[r][c][0] + dx, G0[r][c][1] + dy]; }
    d.G = G;
    ftApply(d, false);
    d.others.forEach(o => { o.G = G; ftApply(o, false); });
    scheduleRender();
  }
  // run the mapping over the drawing: vector points (and their curve handles), or the pixels through a mesh
  function ftApply(d, final) {
    const B = d.T.B, W = Math.max(1e-6, B.x1 - B.x0), H = Math.max(1e-6, B.y1 - B.y0);
    const F = (x, y) => ftMap(d.G, (x - B.x0) / W, (y - B.y0) / H);
    if (d.T.kind === 'vec') {
      const out = cloneVec(d.before);
      const mapQ = q => {
        const [x, y] = F(q[0], q[1]), r = [x, y, q[2]];
        if (q.length > 4) { const o = F(q[0] + q[3], q[1] + q[4]); r.push(o[0] - x, o[1] - y); if (q.length > 6) { const ii = F(q[0] + q[5], q[1] + q[6]); r.push(ii[0] - x, ii[1] - y); } }
        return r.map(v => (final ? Math.round(v * 100) / 100 : v));
      };
      d.T.list.forEach(i => {
        out[i].pts = out[i].pts.map(mapQ);
        if (out[i].holes) out[i].holes = out[i].holes.map(H => H.map(mapQ));
      });
      d.T.cel.vec = out;
      rasterVec(d.T.cel);
      return out;
    }
    const ctx = d.T.cel.getContext('2d'), N = 16, src = d.src;
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, state.w, state.h); ctx.restore();
    // the mesh covers this drawing (on other frames it may lie outside the box the change is measured on)
    const MB = d.meshB || B, MW = Math.max(1e-6, MB.x1 - MB.x0), MH = Math.max(1e-6, MB.y1 - MB.y0);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const sx0 = MB.x0 + MW * i / N, sx1 = MB.x0 + MW * (i + 1) / N, sy0 = MB.y0 + MH * j / N, sy1 = MB.y0 + MH * (j + 1) / N;
      const P00 = F(sx0, sy0), P10 = F(sx1, sy0), P01 = F(sx0, sy1), P11 = F(sx1, sy1);
      warpTri(ctx, src, [sx0, sy0, sx1, sy0, sx0, sy1], [P00, P10, P01]);
      warpTri(ctx, src, [sx1, sy0, sx1, sy1, sx0, sy1], [P10, P11, P01]);
    }
    d.T.cel._bbox = undefined; d.T.cel._blob = null;
    return null;
  }
  // draw the triangle (s) of the source picture onto the triangle (D) of ctx (a little bigger, so no seams show)
  function warpTri(ctx, src, s, D) {
    const [x0, y0, x1, y1, x2, y2] = s, [[u0, v0], [u1, v1], [u2, v2]] = D;
    const det = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
    if (Math.abs(det) < 1e-9) return;
    const a = ((u1 - u0) * (y2 - y0) - (u2 - u0) * (y1 - y0)) / det, b = ((v1 - v0) * (y2 - y0) - (v2 - v0) * (y1 - y0)) / det;
    const c = ((u2 - u0) * (x1 - x0) - (u1 - u0) * (x2 - x0)) / det, dd = ((v2 - v0) * (x1 - x0) - (v1 - v0) * (x2 - x0)) / det;
    const e = u0 - a * x0 - c * y0, f = v0 - b * x0 - dd * y0;
    const mx = (u0 + u1 + u2) / 3, my = (v0 + v1 + v2) / 3, grow = q => { const L = Math.hypot(q[0] - mx, q[1] - my) || 1; return [q[0] + (q[0] - mx) / L * 1.6, q[1] + (q[1] - my) / L * 1.6]; };
    const [g0, g1, g2] = D.map(grow);
    ctx.save();
    ctx.beginPath(); ctx.moveTo(g0[0], g0[1]); ctx.lineTo(g1[0], g1[1]); ctx.lineTo(g2[0], g2[1]); ctx.closePath(); ctx.clip();
    ctx.setTransform(a, b, c, dd, e, f);
    ctx.drawImage(src, 0, 0);
    ctx.restore();
  }
  function endFree() {
    const d = ftDrag;
    ftDrag = null;
    const moved = d.G.some((r, i) => r.some((q, j) => Math.hypot(q[0] - d.G0[i][j][0], q[1] - d.G0[i][j][1]) > 0.01));
    if (!moved) { refresh(); return; }
    const label = ftMode === 'distort' ? 'Distort' : ftMode === 'envelope' ? 'Envelope' : 'Free transform';
    const acts = [d].concat(d.others).map(o => {
      if (o.T.kind === 'vec') { o.G = d.G; const after = ftApply(o, true); o.T.cel.vec = o.before; rasterVec(o.T.cel); return vecAction(label, o.layer, o.f, o.before, after); }
      return celAction(label, o.layer, o.f, o.before, o.T.cel.getContext('2d').getImageData(0, 0, state.w, state.h));
    });
    const here = d.f;
    commit({ label: d.others.length ? `${label} (${d.others.length + 1} frames)` : label, do() { acts.forEach(a => a.do()); state.frame = here; }, undo() { acts.slice().reverse().forEach(a => a.undo()); state.frame = here; } });
  }
  function drawFreeOverlay() {
    const layer = curLayer();
    if (!layer || layer.inst || state.playing) return;
    const T = ftDrag ? ftDrag.T : ftTarget(layer, state.frame);
    if (!T) return;
    const G = ftDrag ? ftDrag.G : ftGrid0(T.B), z = state.zoom, B = ftDrag ? T.B : T.B;
    const W = B.x1 - B.x0, H = B.y1 - B.y0, F = (u, v) => ftMap(G, u, v);
    octx.save();
    octx.lineWidth = 1 / z;
    octx.strokeStyle = '#4f8cff';
    octx.beginPath();
    const edge = (fn) => { for (let k = 0; k <= 24; k++) { const [x, y] = fn(k / 24); if (k) octx.lineTo(x, y); else octx.moveTo(x, y); } };
    edge(t => F(t, 0)); edge(t => F(1, t)); edge(t => F(1 - t, 1)); edge(t => F(0, 1 - t));
    if (ftMode === 'envelope') { edge(t => F(t, 0.5)); edge(t => F(0.5, t)); }
    octx.stroke();
    const r = 4 / z;
    ftHandles().forEach(([rr, cc]) => {
      const [x, y] = G[rr][cc];
      octx.fillStyle = '#fff'; octx.fillRect(x - r, y - r, 2 * r, 2 * r); octx.strokeRect(x - r, y - r, 2 * r, 2 * r);
    });
    octx.restore();
    void W; void H;
  }

  // ---------- Gradient transform (F) ----------
  let gxPick = null, gxDrag = null; // gxPick: { cel, idx } (the shape whose gradient is shown)
  function gxShape() { return gxPick && gxPick.cel.vec && gxPick.cel.vec[gxPick.idx] && gxPick.cel.vec[gxPick.idx].grad ? gxPick.cel.vec[gxPick.idx] : null; }
  function gxHandles(sh) {
    const [x0, y0, x1, y1] = gradBox(sh), G = gradGeom(sh, x0, y0, x1, y1);
    return { c: [G.cx, G.cy], end: [G.cx + G.dx * G.half, G.cy + G.dy * G.half], G };
  }
  function startGradXf(e, p, layer) {
    const f = state.frame, cel = layer.cels[f], v = cel && vecOf(cel);
    if (!isVector(layer) || !v) { setStatus('The Gradient transform tool works on vector shapes with a gradient fill'); return; }
    const sh = gxShape(), tol = 8 / state.zoom;
    if (sh && gxPick.cel === cel) {
      const H = gxHandles(sh);
      const which = Math.hypot(H.end[0] - p.x, H.end[1] - p.y) <= tol ? 'end' : Math.hypot(H.c[0] - p.x, H.c[1] - p.y) <= tol ? 'c' : null;
      if (which) {
        gxDrag = { which, layer, f, before: cloneVec(v), G: H.G };
        try { stage.setPointerCapture(e.pointerId); } catch (err) { /* fine */ }
        return;
      }
    }
    for (let i = v.length - 1; i >= 0; i--) {
      const s2 = v[i];
      if (!s2.closed || s2.pts.length < 3) continue;
      tracePts(scratchCtx, s2.pts, true, s2.smooth);
      if (!scratchCtx.isPointInPath(p.x, p.y)) continue;
      if (!s2.grad) { setStatus('That shape has a plain fill. Give it a gradient (Properties → Fill), then use this tool.'); gxPick = null; drawOverlay(); return; }
      gxPick = { cel, idx: i };
      setStatus('Drag the round handle to move the gradient, the square one to turn it and change its length');
      drawOverlay();
      return;
    }
    gxPick = null; drawOverlay();
    setStatus('Click inside a shape with a gradient fill');
  }
  function dragGradXf(e) {
    const d = gxDrag, p = toCanvas(e), sh = d.layer.cels[d.f].vec[gxPick.idx], g = { ...sh.grad };
    if (d.which === 'c') { g.cx = p.x; g.cy = p.y; if (!(g.len > 0)) g.len = d.G.half; }
    else {
      const cx = g.cx != null ? g.cx : d.G.cx, cy = g.cy != null ? g.cy : d.G.cy;
      g.cx = cx; g.cy = cy;
      g.angle = Math.round(Math.atan2(p.y - cy, p.x - cx) * 180 / Math.PI * 10) / 10;
      if (e.shiftKey) g.angle = Math.round(g.angle / 15) * 15;
      g.len = Math.max(2, Math.hypot(p.x - cx, p.y - cy));
    }
    g.cx = Math.round(g.cx * 10) / 10; g.cy = Math.round(g.cy * 10) / 10; g.len = Math.round(g.len * 10) / 10;
    sh.grad = g;
    rasterVec(d.layer.cels[d.f]);
    d.moved = true;
    scheduleRender();
  }
  function endGradXf() {
    const d = gxDrag;
    gxDrag = null;
    if (!d.moved) return;
    const cel = d.layer.cels[d.f], after = cloneVec(cel.vec);
    cel.vec = d.before; rasterVec(cel);
    commit(vecAction('Gradient transform', d.layer, d.f, d.before, after));
  }
  function drawGradXfOverlay() {
    const sh = gxShape();
    if (!sh || gxPick.cel !== curLayer().cels[state.frame]) return;
    const H = gxHandles(sh), z = state.zoom, r = 5 / z;
    octx.save();
    octx.lineWidth = 1.2 / z;
    octx.strokeStyle = '#4f8cff';
    octx.beginPath();
    if (sh.grad.type === 'radial') octx.arc(H.c[0], H.c[1], H.G.half, 0, Math.PI * 2);
    else { octx.moveTo(H.c[0] - H.G.dx * H.G.half, H.c[1] - H.G.dy * H.G.half); octx.lineTo(H.end[0], H.end[1]); }
    octx.stroke();
    octx.fillStyle = '#fff';
    octx.beginPath(); octx.arc(H.c[0], H.c[1], r, 0, Math.PI * 2); octx.fill(); octx.stroke();
    octx.fillRect(H.end[0] - r, H.end[1] - r, 2 * r, 2 * r); octx.strokeRect(H.end[0] - r, H.end[1] - r, 2 * r, 2 * r);
    octx.restore();
  }
  $('gxReset').onclick = () => {
    const sh = gxShape();
    if (!sh) { setStatus('Click a shape with a gradient fill first'); return; }
    const layer = curLayer(), f = state.frame, before = cloneVec(gxPick.cel.vec), after = cloneVec(before), g = after[gxPick.idx].grad;
    delete g.cx; delete g.cy; delete g.len;
    commit(vecAction('Fit gradient', layer, f, before, after));
  };

  const vPicked = () => {
    const sh = vselShape();
    if (!sh) return [];
    return vsel.idxs && vsel.idxs.length > 1 ? vsel.idxs.filter(i => vsel.cel.vec[i]) : [vsel.idx];
  };
  const vMulti = () => vPicked().length > 1;
  const vBoxOn = () => !!vselShape() && (vMulti() || !!vsel.box);
  function shapesBox(vec, list) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    list.forEach(i => vec[i].pts.forEach(q => { x0 = Math.min(x0, q[0]); y0 = Math.min(y0, q[1]); x1 = Math.max(x1, q[0]); y1 = Math.max(y1, q[1]); }));
    if (x1 - x0 < 1) { x0 -= 0.5; x1 += 0.5; }
    if (y1 - y0 < 1) { y0 -= 0.5; y1 += 0.5; }
    return { x0, y0, x1, y1 };
  }
  function hitVBox(p) {
    if (!p || !vBoxOn()) return null;
    const B = shapesBox(vsel.cel.vec, vPicked()), z = state.zoom, tol = 7 / z;
    const cx = (B.x0 + B.x1) / 2;
    if (Math.hypot(p.x - cx, p.y - (B.y0 - ROT_HANDLE / z)) <= tol * 1.4) return { kind: 'rotate', B };
    const sx = Math.abs(p.x - B.x0) <= tol ? -1 : Math.abs(p.x - B.x1) <= tol ? 1 : 0;
    const sy = Math.abs(p.y - B.y0) <= tol ? -1 : Math.abs(p.y - B.y1) <= tol ? 1 : 0;
    if (sx && sy) return { kind: 'corner', hx: sx, hy: sy, B };
    const cy = (B.y0 + B.y1) / 2;
    if (sx && Math.abs(p.y - cy) <= tol) return { kind: 'edge', hx: sx, hy: 0, B };
    if (sy && Math.abs(p.x - cx) <= tol) return { kind: 'edge', hx: 0, hy: sy, B };
    if (p.x >= B.x0 && p.x <= B.x1 && p.y >= B.y0 && p.y <= B.y1) return { kind: 'inside', B };
    return null;
  }
  // The transform for a drag on the box: [a, b, c, d, e, f] (x' = a x + c y + e, y' = b x + d y + f).
  function boxMatrix(d, p, e) {
    const { B, kind, hx, hy } = d, p0 = d.p0, cx = (B.x0 + B.x1) / 2, cy = (B.y0 + B.y1) / 2;
    if (kind === 'inside') {
      let dx = p.x - p0.x, dy = p.y - p0.y;
      if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
      return [1, 0, 0, 1, dx, dy];
    }
    if (kind === 'rotate') {
      let a = Math.atan2(p.y - cy, p.x - cx) - Math.atan2(p0.y - cy, p0.x - cx);
      if (e.shiftKey) a = Math.round(a / (Math.PI / 12)) * (Math.PI / 12);
      const co = Math.cos(a), si = Math.sin(a);
      return [co, si, -si, co, cx - co * cx + si * cy, cy - si * cx - co * cy];
    }
    // the side that stays put (Alt: the centre)
    const mid = !!d.center !== e.altKey, keep = d.keep === undefined ? e.shiftKey : d.keep !== e.shiftKey; // (the Select tool brings its own settings)
    const ax = mid ? cx : hx > 0 ? B.x0 : B.x1, ay = mid ? cy : hy > 0 ? B.y0 : B.y1;
    if (kind === 'edge' && (e.ctrlKey || e.metaKey)) { // slant
      if (hy) { const k = (p.x - p0.x) / ((hy > 0 ? B.y1 : B.y0) - ay || 1); return [1, 0, k, 1, -k * ay, 0]; }
      const k = (p.y - p0.y) / ((hx > 0 ? B.x1 : B.x0) - ax || 1); return [1, k, 0, 1, 0, -k * ax];
    }
    const ex = hx > 0 ? B.x1 : B.x0, ey = hy > 0 ? B.y1 : B.y0;
    let sx = hx ? (p.x - ax) / ((ex - ax) || 1) : 1, sy = hy ? (p.y - ay) / ((ey - ay) || 1) : 1;
    if (kind === 'corner' && keep) { const m = Math.max(Math.abs(sx), Math.abs(sy)); sx = Math.sign(sx || 1) * m; sy = Math.sign(sy || 1) * m; }
    return [sx, 0, 0, sy, ax - sx * ax, ay - sy * ay];
  }
  // Apply a transform to one line: points move, curve handles turn and stretch with it.
  function transformShape(sh, M, deg) {
    const [a, b, c, d, e, f] = M;
    if (sh.holes) sh.holes = sh.holes.map(H => H.map(q => { const r = [r2(a * q[0] + c * q[1] + e), r2(b * q[0] + d * q[1] + f), q[2]]; if (q.length > 4) r.push(r2(a * q[3] + c * q[4]), r2(b * q[3] + d * q[4])); if (q.length > 6) r.push(r2(a * q[5] + c * q[6]), r2(b * q[5] + d * q[6])); return r; }));
    sh.pts = sh.pts.map(q => {
      const r = [r2(a * q[0] + c * q[1] + e), r2(b * q[0] + d * q[1] + f), q[2]];
      if (q.length > 4) r.push(r2(a * q[3] + c * q[4]), r2(b * q[3] + d * q[4]));
      if (q.length > 6) r.push(r2(a * q[5] + c * q[6]), r2(b * q[5] + d * q[6]));
      return r;
    });
    if (a * d - b * c < 0) sh.pts.reverse().forEach((q, i, arr) => { // mirrored: keep the line's direction and handles right
      if (q.length > 6) arr[i] = [q[0], q[1], q[2], q[5], q[6], q[3], q[4]];
      else if (q.length > 4) arr[i] = [q[0], q[1], q[2], -q[3], -q[4]];
    });
    if (sh.taper && a * d - b * c < 0) sh.taper = [sh.taper[1], sh.taper[0]];
    if (sh.grad && deg) sh.grad = { ...sh.grad, angle: (((sh.grad.angle || 0) + deg) % 360 + 360) % 360 };
  }
  function transformPicked(label, M, deg) {
    const list = vPicked();
    if (!list.length) return;
    const layer = curLayer(), f = state.frame, before = vsel.cel.vec, after = cloneVec(before);
    list.forEach(i => transformShape(after[i], M, deg));
    commit(vecAction(label, layer, f, before, after));
  }
  function flipPicked(h) {
    const list = vPicked();
    if (!list.length) return;
    const B = shapesBox(vsel.cel.vec, list), cx = (B.x0 + B.x1) / 2, cy = (B.y0 + B.y1) / 2;
    transformPicked(h ? 'Flip left-right' : 'Flip up-down', h ? [-1, 0, 0, 1, 2 * cx, 0] : [1, 0, 0, -1, 0, 2 * cy], 0);
  }
  function rotatePicked(deg) {
    const list = vPicked();
    if (!list.length) return;
    const B = shapesBox(vsel.cel.vec, list), cx = (B.x0 + B.x1) / 2, cy = (B.y0 + B.y1) / 2, t = deg * Math.PI / 180;
    const co = Math.round(Math.cos(t) * 1e9) / 1e9, si = Math.round(Math.sin(t) * 1e9) / 1e9;
    transformPicked('Rotate', [co, si, -si, co, cx - co * cx + si * cy, cy - si * cx - co * cy], deg);
  }
  // Align and distribute the picked lines (one line, or "To stage": against the stage).
  function alignPicked(how) {
    const list = vPicked();
    if (!list.length) return;
    const vec = vsel.cel.vec, toStage = $('vpToStage').checked || list.length === 1;
    const U = toStage ? { x0: 0, y0: 0, x1: state.w, y1: state.h } : shapesBox(vec, list);
    const layer = curLayer(), f = state.frame, before = vec, after = cloneVec(before);
    list.forEach(i => {
      const b = shapesBox(vec, [i]);
      let dx = 0, dy = 0;
      if (how === 'left') dx = U.x0 - b.x0;
      if (how === 'hcenter') dx = (U.x0 + U.x1) / 2 - (b.x0 + b.x1) / 2;
      if (how === 'right') dx = U.x1 - b.x1;
      if (how === 'top') dy = U.y0 - b.y0;
      if (how === 'vcenter') dy = (U.y0 + U.y1) / 2 - (b.y0 + b.y1) / 2;
      if (how === 'bottom') dy = U.y1 - b.y1;
      transformShape(after[i], [1, 0, 0, 1, dx, dy], 0);
    });
    commit(vecAction('Align', layer, f, before, after));
  }
  function distributePicked(axis) {
    const list = vPicked();
    if (list.length < 3) { setStatus('Pick three or more lines to space them out evenly'); return; }
    const vec = vsel.cel.vec, mid = i => { const b = shapesBox(vec, [i]); return axis === 'x' ? (b.x0 + b.x1) / 2 : (b.y0 + b.y1) / 2; };
    const order = list.slice().sort((a, b) => mid(a) - mid(b)), a = mid(order[0]), z = mid(order[order.length - 1]);
    const layer = curLayer(), f = state.frame, before = vec, after = cloneVec(before);
    order.forEach((i, k) => {
      const d = a + (z - a) * k / (order.length - 1) - mid(i);
      transformShape(after[i], axis === 'x' ? [1, 0, 0, 1, d, 0] : [1, 0, 0, 1, 0, d], 0);
    });
    commit(vecAction('Distribute', layer, f, before, after));
  }
  // Exact values: X, Y, width and height of the picked lines' box; rotate and slant by an angle.
  function setPickedBox(field, value) {
    const list = vPicked();
    if (!list.length || !Number.isFinite(value)) return;
    const B = shapesBox(vsel.cel.vec, list), w = B.x1 - B.x0, h = B.y1 - B.y0, cx = (B.x0 + B.x1) / 2, cy = (B.y0 + B.y1) / 2;
    const keep = $('vpKeepShape').checked;
    let M = null, deg = 0, label = 'Transform lines';
    if (field === 'x') M = [1, 0, 0, 1, value - B.x0, 0];
    if (field === 'y') M = [1, 0, 0, 1, 0, value - B.y0];
    if (field === 'w' && value > 0) { const sx = value / w, sy = keep ? sx : 1; M = [sx, 0, 0, sy, B.x0 - sx * B.x0, B.y0 - sy * B.y0]; }
    if (field === 'h' && value > 0) { const sy = value / h, sx = keep ? sy : 1; M = [sx, 0, 0, sy, B.x0 - sx * B.x0, B.y0 - sy * B.y0]; }
    if (field === 'rot' && value) { const t = value * Math.PI / 180, co = Math.cos(t), si = Math.sin(t); M = [co, si, -si, co, cx - co * cx + si * cy, cy - si * cx - co * cy]; deg = value; label = 'Rotate'; }
    if (field === 'skew' && value) { const k = Math.tan(Math.max(-80, Math.min(80, value)) * Math.PI / 180); M = [1, 0, k, 1, -k * cy, 0]; label = 'Slant'; }
    if (!M) { updateVecPanel(); return; }
    transformPicked(label, M, deg);
  }

  function pickAllLines() {
    const layer = curLayer(), c = layer.cels[state.frame], v = isVector(layer) && vecOf(c);
    if (!v || !v.length) { setStatus('No vector lines on this frame'); return; }
    vsel = { cel: c, idx: v.length - 1, pt: -1, idxs: v.map((_, i) => i) };
    refresh();
  }
  function drawVBoxOverlay() {
    const list = vPicked(), vec = vsel.cel.vec, z = state.zoom;
    octx.lineWidth = 1.2 / z;
    octx.strokeStyle = '#4f8cff';
    list.forEach(i => { const sh = vec[i]; tracePts(octx, sh.pts, sh.closed, sh.smooth); octx.stroke(); });
    const B = vdrag && vdrag.box0 ? vdrag.box0 : shapesBox(vec, list), M = vdrag && vdrag.M ? vdrag.M : [1, 0, 0, 1, 0, 0];
    const T = (x, y) => [M[0] * x + M[2] * y + M[4], M[1] * x + M[3] * y + M[5]];
    const cs = [T(B.x0, B.y0), T(B.x1, B.y0), T(B.x1, B.y1), T(B.x0, B.y1)];
    octx.setLineDash([4 / z, 3 / z]);
    octx.beginPath(); cs.forEach((q, i) => (i ? octx.lineTo(q[0], q[1]) : octx.moveTo(q[0], q[1]))); octx.closePath(); octx.stroke();
    octx.setLineDash([]);
    if (vdrag && vdrag.M) return;
    const hs = 7 / z, cx = (B.x0 + B.x1) / 2, cy = (B.y0 + B.y1) / 2;
    const handles = [[B.x0, B.y0], [B.x1, B.y0], [B.x1, B.y1], [B.x0, B.y1], [cx, B.y0], [B.x1, cy], [cx, B.y1], [B.x0, cy]];
    octx.fillStyle = '#fff';
    handles.forEach(([x, y]) => { octx.fillRect(x - hs / 2, y - hs / 2, hs, hs); octx.strokeRect(x - hs / 2, y - hs / 2, hs, hs); });
    octx.beginPath(); octx.moveTo(cx, B.y0); octx.lineTo(cx, B.y0 - ROT_HANDLE / z); octx.stroke();
    octx.beginPath(); octx.arc(cx, B.y0 - ROT_HANDLE / z, 5 / z, 0, Math.PI * 2); octx.fillStyle = '#4f8cff'; octx.fill();
  }
  function drawMarquee() {
    if (!vdrag || vdrag.mode !== 'marquee' || !vdrag.p1) return;
    const z = state.zoom, a = vdrag.p0, b = vdrag.p1;
    octx.lineWidth = 1 / z;
    octx.strokeStyle = '#4f8cff';
    octx.fillStyle = 'rgba(79,140,255,.08)';
    octx.setLineDash([4 / z, 3 / z]);
    octx.fillRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
    octx.strokeRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
    octx.setLineDash([]);
  }

  function drawPointsOverlay() {
    drawMarquee();
    if (vBoxOn()) { drawVBoxOverlay(); return; }
    const sh = vselShape();
    if (!sh) return;
    const z = state.zoom;
    octx.lineWidth = 1.2 / z;
    octx.strokeStyle = '#4f8cff';
    tracePts(octx, sh.pts, sh.closed, sh.smooth);
    octx.stroke();
    if (sh.smooth && !hasHandles(sh.pts)) { // the points' own polygon, faintly
      octx.setLineDash([3 / z, 3 / z]);
      octx.strokeStyle = 'rgba(79,140,255,.5)';
      tracePts(octx, sh.pts, sh.closed, false);
      octx.stroke();
      octx.setLineDash([]);
    }
    const hs = 7 / z, sel = sh.pts[vsel.pt];
    if (sel && sel.length > 4) { // the picked point's handles
      octx.strokeStyle = '#4f8cff';
      octx.lineWidth = 1 / z;
      const o = hOut(sel), n2 = hIn(sel);
      octx.beginPath(); octx.moveTo(n2[0], n2[1]); octx.lineTo(sel[0], sel[1]); octx.lineTo(o[0], o[1]); octx.stroke();
      [o, n2].forEach(h => { octx.beginPath(); octx.arc(h[0], h[1], 4 / z, 0, Math.PI * 2); octx.fillStyle = '#4f8cff'; octx.fill(); });
    }
    sh.pts.forEach((q, i) => {
      octx.fillStyle = i === vsel.pt ? '#4f8cff' : '#fff';
      octx.strokeStyle = '#4f8cff';
      octx.fillRect(q[0] - hs / 2, q[1] - hs / 2, hs, hs);
      octx.strokeRect(q[0] - hs / 2, q[1] - hs / 2, hs, hs);
    });
  }

  function addVectorLayer() {
    addLayer();
    const l = curLayer();
    l.vector = true;
    l.name = `Vector ${state.layers.filter(isVector).length}`;
    refresh();
    setStatus('Vector layer: its lines stay editable. Draw with Brush, Line, Rectangle or Ellipse; reshape with the Points tool (A).');
  }

  // A shape tween from the keyframe at (or before) this frame to the next keyframe.
  function createShapeTween() {
    stopPlay();
    const layer = curLayer();
    if (!isVector(layer)) { setStatus('Shape tweens work on vector layers. Add one with + Vector and draw on two keyframes.'); return; }
    if (layer.skin) { setStatus('This drawing has bones: animate it with pose keys instead'); return; }
    if (isLocked(layer)) { setStatus(`"${layer.name}" is locked`); return; }
    if (tweenAt(layer, state.frame)) { setStatus('This frame is already part of a tween'); return; }
    let k = state.frame;
    while (k > 0 && !layer.cels[k] && !tweenAt(layer, k - 1)) k--; // an empty frame: start at the drawing before it
    while (k > 0 && isHeld(layer, k)) k--;
    const cel = layer.cels[k];
    if (!cel || !cel.vec || !cel.vec.length) { setStatus('Draw a vector shape on this keyframe first. It is where the shape tween starts.'); return; }
    let n = k + 1;
    // the next drawing after this one (empty frames in between are fine)
    while (n < state.frameCount && (layer.cels[n] === cel || (!layer.cels[n] && !tweenAt(layer, n)))) n++;
    const next = layer.cels[n];
    if (n >= state.frameCount || !next || !next.vec || !next.vec.length || tweenAt(layer, n)) {
      setStatus('Make a keyframe later on this layer (F6) and change the drawing there. The shape tween morphs into it.');
      return;
    }
    if (n - k < 2) { setStatus('Add frames between the two keyframes first (F5), so there is room for the change.'); return; }
    const before = layer.cels.slice();
    const tw = { shape: true, start: k, end: n - 1, ease: 'linear', from: identityT(), to: identityT(), mid: [] };
    commit({
      label: 'Create shape tween',
      do() { for (let f = k + 1; f < n; f++) layer.cels[f] = null; layer.tweens.push(tw); state.frame = Math.min(n - 1, k + 1); },
      undo() { layer.cels = before.slice(); layer.tweens.splice(layer.tweens.indexOf(tw), 1); state.frame = k; },
    });
    setStatus(`Shape tween: frames ${k + 1}–${n} morph into the keyframe at frame ${n + 1}. Press Space to play.`);
  }

  // Remove a shape tween: the frames hold the first drawing again, or (bake) each frame gets
  // its own editable vector drawing.
  function removeShapeTween(bake) {
    const layer = curLayer(), tw = tweenAt(layer, state.frame);
    if (!tw || !tw.shape) return;
    const idx = layer.tweens.indexOf(tw), before = layer.cels.slice(), after = before.slice();
    for (let f = tw.start + 1; f <= tw.end; f++) {
      if (!bake) { after[f] = before[tw.start]; continue; }
      const v = shapeTweenVec(layer, tw, f);
      const c = makeCanvas();
      if (v) { c.vec = v.map(sh => ({ ...sh, pts: sh.pts.map(q => q.map(x => Math.round(x * 100) / 100)) })); rasterVec(c); }
      else c.getContext('2d').drawImage(before[tw.start], 0, 0);
      after[f] = c;
    }
    commit({
      label: bake ? 'Convert shape tween to frames' : 'Remove shape tween',
      do() { layer.tweens.splice(idx, 1); layer.cels = after.slice(); },
      undo() { layer.tweens.splice(idx, 0, tw); layer.cels = before.slice(); },
    });
    setStatus(bake ? 'Every frame now has its own vector drawing' : 'Shape tween removed');
  }

  function updateShapePanel() {
    const tw = tweenAt(curLayer(), state.frame);
    const on = !!(tw && tw.shape);
    $('shapePanel').hidden = !on;
    if (!on) return;
    const n = tw.end - tw.start + 2, k = state.frame - tw.start + 1;
    const ok = !!shapeTweenVec(curLayer(), tw, tw.start + 1);
    $('stInfo').textContent = ok ? `Frame ${k} of ${n}: morphing from frame ${tw.start + 1} into frame ${tw.end + 2}.`
      : `There is no vector drawing on frame ${tw.end + 2} to morph into, so the first drawing just holds.`;
    if (document.activeElement !== $('stEase')) $('stEase').value = tw.ease;
    const nh = (tw.hints || []).length;
    $('stClearHints').hidden = !nh;
    $('stHintInfo').textContent = nh ? `${nh} hint${nh > 1 ? 's' : ''}: yellow dots on frame ${tw.start + 1}, green on frame ${tw.end + 2}. Alt+click a dot to remove it.` : '';
  }
  $('stEase').addEventListener('change', () => {
    const tw = tweenAt(curLayer(), state.frame);
    if (!tw || !tw.shape) return;
    const before = tw.ease, after = $('stEase').value;
    commit({ label: 'Change easing', do() { tw.ease = after; }, undo() { tw.ease = before; } });
  });
  // ---------- Shape hints ----------
  // Lettered dots: on the shape tween's first frame (yellow) and on the keyframe it morphs into
  // (green). Each pair says "this point becomes that point". Drag them with any drawing tool;
  // Alt+click removes one.
  let hintDrag = null;
  const cloneHints = hs => (hs || []).map(h => ({ a: h.a.slice(), b: h.b.slice() }));
  function hintTargets() {
    const l = curLayer(), f = state.frame;
    if (!isVector(l) || state.playing) return null;
    const tw = l.tweens.find(t => t.shape && (t.start === f || t.end + 1 === f) && t.hints && t.hints.length);
    return tw ? { tw, side: tw.start === f ? 'a' : 'b' } : null;
  }
  function setHints(tw, before, after, label) {
    commit({ label, do() { tw.hints = cloneHints(after); }, undo() { tw.hints = cloneHints(before); } });
  }
  function startHintDrag(e, p) {
    if (state.tool === 'camera' || state.tool === 'bone') return false;
    const ht = hintTargets();
    if (!ht) return false;
    const tol = 9 / state.zoom;
    const i = ht.tw.hints.findIndex(h => Math.hypot(h[ht.side][0] - p.x, h[ht.side][1] - p.y) <= tol);
    if (i < 0) return false;
    const before = cloneHints(ht.tw.hints);
    if (e.altKey) {
      setHints(ht.tw, before, before.filter((h, k) => k !== i), 'Remove shape hint');
      return true;
    }
    hintDrag = { ...ht, i, before, moved: false };
    try { stage.setPointerCapture(e.pointerId); } catch (err) { /* keep going without capture */ }
    return true;
  }
  function dragHint(e) {
    const p = toCanvas(e), h = hintDrag.tw.hints[hintDrag.i];
    h[hintDrag.side] = [Math.round(p.x), Math.round(p.y)];
    hintDrag.moved = true;
    drawOverlay();
  }
  function endHintDrag() {
    const { tw, before, moved } = hintDrag;
    hintDrag = null;
    if (!moved) { refresh(); return; }
    const after = cloneHints(tw.hints);
    tw.hints = before;
    setHints(tw, before, after, 'Move shape hint');
  }
  function drawHints() {
    const ht = hintTargets();
    if (!ht) return;
    const z = state.zoom, r = 8 / z;
    ht.tw.hints.forEach((h, i) => {
      const [x, y] = h[ht.side];
      octx.beginPath();
      octx.arc(x, y, r, 0, Math.PI * 2);
      octx.fillStyle = ht.side === 'a' ? '#facc15' : '#22c55e';
      octx.strokeStyle = 'rgba(0,0,0,.7)';
      octx.lineWidth = 1 / z;
      octx.fill(); octx.stroke();
      octx.fillStyle = '#111';
      octx.font = `bold ${11 / z}px sans-serif`;
      octx.textAlign = 'center';
      octx.textBaseline = 'middle';
      octx.fillText(String.fromCharCode(97 + i), x, y + 0.5 / z);
    });
  }
  $('stAddHint').onclick = () => {
    const tw = tweenAt(curLayer(), state.frame), l = curLayer();
    if (!tw || !tw.shape) return;
    const A = l.cels[tw.start] && l.cels[tw.start].vec, B = l.cels[tw.end + 1] && l.cels[tw.end + 1].vec;
    if (!A || !B || !A.length || !B.length) { setStatus('Both keyframes need a vector drawing before you add hints'); return; }
    const before = cloneHints(tw.hints), k = before.length;
    if (k >= 26) return;
    const pa = A[0].pts[k % A[0].pts.length], pb = B[0].pts[k % B[0].pts.length];
    setHints(tw, before, before.concat([{ a: [Math.round(pa[0]), Math.round(pa[1])], b: [Math.round(pb[0]), Math.round(pb[1])] }]), 'Add shape hint');
    state.frame = tw.start;
    refresh();
    const letter = String.fromCharCode(97 + k);
    setStatus(`Hint ${letter}: drag the yellow ${letter} onto a point of the first drawing, then on frame ${tw.end + 2} drag the green ${letter} onto the point it should become.`);
  };
  $('stClearHints').onclick = () => {
    const tw = tweenAt(curLayer(), state.frame);
    if (tw && tw.shape && tw.hints && tw.hints.length) setHints(tw, cloneHints(tw.hints), [], 'Remove shape hints');
  };
  $('stBake').onclick = () => removeShapeTween(true);
  $('stRemove').onclick = () => removeShapeTween(false);
  $('btnShapeTween').onclick = createShapeTween;
  $('btnAddVector').onclick = addVectorLayer;

  // ---------- Frames & layers ----------
  // Keyframes and held frames: a layer's frames can share one drawing (the same canvas object).
  // The first frame of such a run is its keyframe; the frames after it hold that drawing,
  // so drawing on any of them changes the whole run. An empty frame right after a drawing
  // is a blank keyframe; one inside empty frames is marked in l.bk (frame numbers, in order).
  // A blank keyframe owns the empty frames up to the next keyframe, like a drawing does.
  const isHeld = (l, f) => f > 0 && !!l.cels[f] && l.cels[f] === l.cels[f - 1];
  const isKey = (l, f) => !!l.cels[f] && !isHeld(l, f);
  // Nothing on this frame: no drawing, tween or symbol copy.
  const emptyAt = (l, f) => !l.cels[f] && !tweenAt(l, f) && !(l.inst && f >= l.inst.start && f <= l.inst.end);
  const marked = (l, f) => !!l.bk && l.bk.includes(f);
  const isBlankKey = (l, f) => !l.cels[f] && f > 0 && (!!l.cels[f - 1] || marked(l, f)) && !tweenAt(l, f);
  const unmark = (l, f) => { if (marked(l, f)) l.bk = l.bk.filter(x => x !== f); };
  function markBlank(l, f) {
    if (f > 0 && !marked(l, f)) l.bk = (l.bk || []).concat(f).sort((a, b) => a - b);
    l.tail = Math.max(l.tail == null ? -1 : l.tail, blankEnd(l, f)); // empty on purpose, not a layer that just ends
  }
  function heldRun(l, f) { // the frames showing the same drawing
    let a = f, b = f;
    while (a > 0 && l.cels[a - 1] === l.cels[f]) a--;
    while (b + 1 < l.cels.length && l.cels[b + 1] === l.cels[f]) b++;
    return [a, b];
  }
  function blankEnd(l, f) { let e = f; while (e + 1 < state.frameCount && emptyAt(l, e + 1) && !isBlankKey(l, e + 1)) e++; return e; }
  // The frames a new drawing on empty frame f fills: the whole run of its blank keyframe. In Simple
  // mode every picture of the strip is a frame of its own, so only that one.
  function emptyRun(l, f) {
    if (simpleOn || !emptyAt(l, f)) return [f, f];
    let a = f;
    while (a > 0 && !isBlankKey(l, a) && emptyAt(l, a - 1)) a--;
    return [a, blankEnd(l, f)];
  }
  // Empty frames a to b: they become one blank keyframe, and a blank keyframe after them stays one.
  function blankOut(l, a, b) {
    const next = b + 1 < state.frameCount && isBlankKey(l, b + 1);
    for (let f = a; f <= b; f++) { l.cels[f] = null; unmark(l, f); }
    if (next) markBlank(l, b + 1);
    if (a > 0 && emptyAt(l, a - 1)) markBlank(l, a); else l.tail = Math.max(l.tail == null ? -1 : l.tail, b);
  }
  function spanEnd(l, f) {
    let e = f;
    while (l.cels[f] && e + 1 < state.frameCount && l.cels[e + 1] === l.cels[f]) e++;
    return e;
  }
  function copyCanvas(c) {
    if (!c) return null;
    const n = makeCanvas();
    trackCanvas(n); // undo steps that change many frames keep these: the packer may pack them too
    n.getContext('2d').drawImage(c, 0, 0);
    if (c.vec) n.vec = cloneVec(c.vec);
    if (c.texts) n.texts = c.texts.map(t => ({ ...t }));
    return n;
  }

  // Change one layer's frames without adding or removing any (undoable).
  function changeLayerCels(label, layer, goTo, change) {
    const before = layer.cels.slice(), after = before.slice();
    change(after);
    const back = state.frame;
    commit({
      label,
      do() { layer.cels = after.slice(); state.frame = goTo; },
      undo() { layer.cels = before.slice(); state.frame = back; },
    });
  }

  function frameBlockReason(layer, f) {
    if (layer.type === 'folder') return `"${layer.name}" is a folder. Click a layer inside it.`;
    if (isLocked(layer)) return `"${layer.name}" is locked`;
    if (tweenAt(layer, f)) return 'That frame is part of a tween. Remove or convert the tween first.';
    return '';
  }

  // F6: make a keyframe holding a copy of the drawing, so it can be changed on its own.
  function insertKeyframe() {
    if (state.tool === 'camera') { // with the Camera tool, F6 adds a camera key here
      setCamKey(state.frame, { ...identCam(), ...(camAt(state.frame) || {}) }, 'Add camera key');
      return;
    }
    if (curLayer().inst) { // on a symbol layer, F6 adds a key for the symbol copy here
      const l = curLayer();
      if (state.frame < l.inst.start || state.frame > l.inst.end) { setStatus('The symbol is not shown on this frame'); return; }
      setInstKey(l, state.frame, { ...instAt(l.inst, state.frame) }, 'Add symbol key');
      return;
    }
    const twHere = tweenAt(curLayer(), state.frame);
    if (twHere && twHere.shape) { setStatus('Shape tween frames are made from the keyframes on each side. Use "Convert to frames" to change one.'); return; }
    if (twHere) { // inside a tween, F6 adds a tween key with the in-between values
      const tw = twHere, f = state.frame;
      if (f === tw.start || f === tw.end || (tw.mid || []).some(m => m.f === f)) { setStatus('There is already a tween key on this frame'); return; }
      if (isLocked(curLayer())) { setStatus(`"${curLayer().name}" is locked`); return; }
      const s = segmentKey(tw, f), sk = keyOf(tw, s);
      addTweenKey(curLayer(), tw, { f, ...pickT(tweenTransformAt(tw, f)), ease: s === 'from' ? tw.ease : sk.ease, curve: s === 'from' ? tw.curve : sk.curve });
      setStatus(`Tween key at frame ${f + 1}: move it to change the path`);
      return;
    }
    keyframesSel(false);
  }

  // F7: make an empty keyframe (the drawing before it stops here).
  function insertBlankKeyframe() {
    keyframesSel(true);
  }

  // Shift+F6 removes a keyframe and Shift+F7 a blank keyframe (kind; without it, either): the run before
  // goes on over its frames, so the number of frames stays the same. Works on every selected frame.
  function clearKeyframe(kind) {
    const S = selInfo(), l0 = curLayer(), f0 = state.frame, what = kind === 'blank' ? 'blank keyframe' : 'keyframe', skipped = [];
    const is = (l, f) => (kind !== 'blank' && isKey(l, f)) || (kind !== 'key' && isBlankKey(l, f));
    let n = 0, first = null;
    const ok = frameEdit('Remove ' + what, () => {
      editableLayers(S.layers, skipped).forEach(l => {
        if (l.inst || l.skin) return;
        for (let f = Math.max(1, S.f0); f <= Math.min(S.f1, state.frameCount - 1); f++) {
          if (!is(l, f) || tweenAt(l, f)) continue;
          const end = l.cels[f] ? spanEnd(l, f) : blankEnd(l, f), prev = l.cels[f - 1] || null;
          if (prev) for (let g = f; g <= end; g++) { l.cels[g] = prev; unmark(l, g); }
          else { // empty before it too: those frames join that blank keyframe
            blankOut(l, f, end);
            unmark(l, f);
          }
          n++; first = first || [f, end, prev];
        }
      });
      return n ? 1 : false;
    });
    if (ok) setStatus(n > 1 ? `${n} ${what}s removed. The number of frames is the same.` : `Frames ${first[0] + 1}–${first[1] + 1} now ${first[2] ? 'hold the drawing' : 'belong to the blank keyframe'} before them`);
    else if (skipped.length) setStatus(skipped.join('; '));
    else if (f0 === 0 && S.f1 === 0) setStatus('The first frame always starts a drawing. Erase it or delete the frame instead.');
    else if (tweenAt(l0, f0)) setStatus(frameBlockReason(l0, f0));
    else if (kind === 'blank' && isKey(l0, f0)) setStatus('This keyframe has a drawing: Shift+F6 removes it');
    else if (kind === 'key' && isBlankKey(l0, f0)) setStatus('This is a blank keyframe: Shift+F7 removes it');
    else setStatus(`This frame is not a ${what}`);
  }

  // Move to the previous/next keyframe on the current layer.
  function goKeyframe(dir) {
    const l = curLayer();
    for (let f = state.frame + dir; f >= 0 && f < state.frameCount; f += dir) {
      const tw = tweenAt(l, f);
      if (isKey(l, f) || isBlankKey(l, f) || (tw && (f === tw.start || f === tw.end || (tw.mid || []).some(m => m.f === f)))) { goFrame(f); return; }
    }
    goFrame(dir < 0 ? 0 : state.frameCount - 1);
  }

  // Add a frame after the current one. Every layer holds its drawing into it (like F5), except
  // the current layer for mode 'key' (a copy it can change on its own) or 'blank' (empty).
  function insertFrame(mode = 'hold') {
    if (mode === true) mode = 'key';
    const at = state.frame + 1;
    const src = state.frame;
    const cels = state.layers.map((l, i) => {
      const tw = tweenAt(l, src);
      // inside a tween (or at the end of a shape tween, before the drawing it morphs into): the tween just gets longer
      if (tw && (tw.end >= at || tw.shape)) return null;
      if (i === state.layer && mode === 'key') return copyCanvas(l.cels[src]);
      if (i === state.layer && mode === 'blank') return null;
      return l.cels[src] || null;
    });
    const tweens = snapTweens(), soundStarts = snapSounds(), camKeys = state.camera, insts = snapInsts();
    commit({
      label: { key: 'Insert keyframe', blank: 'Insert blank keyframe' }[mode] || 'Insert frame',
      do() {
        state.layers.forEach((l, i) => l.cels.splice(at, 0, cels[i]));
        shiftCamKeys(at, 1);
        shiftInsts(at, 1);
        state.sounds.forEach(s => { if (s.start >= at) s.start++; }); // sounds after it move right
        // tweens after the new frame move right; a tween it lands inside gets one frame longer
        state.layers.forEach(l => l.tweens.forEach(t => {
          if (t.start >= at) { t.start++; t.end++; } else if (t.end >= at || (t.shape && t.end + 1 >= at)) t.end++;
          (t.mid || []).forEach(m => { if (m.f >= at) m.f++; });
        }));
        state.frameCount++; state.frame = at;
      },
      undo() {
        state.layers.forEach(l => l.cels.splice(at, 1));
        state.camera = camKeys;
        restoreInsts(insts);
        restoreTweens(tweens);
        restoreSounds(soundStarts);
        state.frameCount--; state.frame = src;
      },
    });
  }

  function deleteFrame() {
    if (state.frameCount <= 1) return;
    const at = state.frame;
    const tweens = snapTweens(), soundStarts = snapSounds(), camKeys = state.camera, insts = snapInsts();
    let removed;
    commit({
      label: 'Delete frame',
      do() {
        removed = state.layers.map(l => l.cels.splice(at, 1)[0]);
        shiftCamKeys(at, -1);
        shiftInsts(at, -1);
        state.sounds.forEach(s => { if (s.start > at) s.start--; }); // sounds after it move left
        state.layers.forEach(l => {
          // deleting a tween's first frame deletes its drawing, so the tween goes too
          l.tweens = l.tweens.filter(t => {
            if (t.start === at) return false;
            if (t.start > at) { t.start--; t.end--; } else if (t.end >= at) t.end--;
            if (t.mid) t.mid = t.mid.filter(m => m.f !== at).map(m => { if (m.f > at) m.f--; return m; })
              .filter(m => m.f > t.start && m.f < t.end);
            return t.end > t.start;
          });
        });
        state.frameCount--; state.frame = Math.min(at, state.frameCount - 1);
      },
      undo() {
        state.layers.forEach((l, i) => l.cels.splice(at, 0, removed[i]));
        state.camera = camKeys;
        restoreInsts(insts);
        restoreTweens(tweens);
        restoreSounds(soundStarts);
        state.frameCount++; state.frame = at;
      },
    });
  }

  // ---------- Frame editing on the selected layers ----------
  // Timeline actions work on the frames you select (one cell, or a block across frames and
  // layers) and change only those layers. Frames past a layer's last frame are empty; the
  // animation is as long as its longest layer.
  function layerEnd(l) {
    if (l.type === 'folder') return -1;
    if (l.inst) return l.inst.end;
    let e = -1;
    for (let f = l.cels.length - 1; f >= 0; f--) if (l.cels[f]) { e = f; break; }
    for (const t of l.tweens) e = Math.max(e, t.end);
    if (l.tail != null) e = Math.max(e, l.tail); // the layer goes on with empty frames up to here
    return e;
  }
  function snapFrames() {
    return {
      count: state.frameCount, frame: state.frame, layer: state.layer,
      layers: state.layers.map(l => ({ l, cels: l.cels.slice(), tail: l.tail, bk: l.bk, inst: l.inst ? [l.inst.start, l.inst.end, l.inst.keys] : null, poses: l.skin ? l.skin.poses : null })),
      tweens: snapTweens(),
      labels: labelsOf().map(x => ({ ...x })), range: state.range ? { ...state.range } : null,
    };
  }
  function restoreFrames(sn) {
    state.frameCount = sn.count; state.frame = sn.frame; state.layer = sn.layer;
    sn.layers.forEach(({ l, cels, tail, bk, inst, poses }) => {
      l.cels = cels.slice();
      if (bk) l.bk = bk; else delete l.bk;
      if (tail == null) delete l.tail; else l.tail = tail;
      if (inst && l.inst) [l.inst.start, l.inst.end, l.inst.keys] = inst;
      if (poses && l.skin) l.skin.poses = poses;
    });
    restoreTweens(sn.tweens);
    state.labels = sn.labels.map(x => ({ ...x }));
    state.range = sn.range ? { ...sn.range } : null;
  }
  // Labels and the play range move with frames inserted (by > 0) or removed (by < 0) at `at`
  // on every layer.
  function shiftMarks(at, by) {
    const last = at - by - 1;
    state.labels = labelsOf()
      .filter(x => by > 0 || x.f < at || x.f > last)
      .map(x => (x.f >= at ? { ...x, f: x.f + by } : x));
    const r = state.range;
    if (!r) return;
    if (by > 0) { state.range = { a: r.a >= at ? r.a + by : r.a, b: r.b >= at ? r.b + by : r.b }; return; }
    const a = r.a < at ? r.a : r.a > last ? r.a + by : at, b = r.b < at ? r.b : r.b > last ? r.b + by : at - 1;
    state.range = b < a ? null : { a, b };
  }
  // Make every layer as long as the animation. grow: the animation is at least `min` frames.
  function fitFrames(min) {
    let n = Math.max(1, min || 1);
    state.layers.forEach(l => { n = Math.max(n, layerEnd(l) + 1); });
    state.camera.forEach(k => { n = Math.max(n, k.f + 1); });
    state.frameCount = n;
    state.layers.forEach(l => {
      if (l.cels.length > n) l.cels.length = n;
      while (l.cels.length < n) l.cels.push(null);
    });
  }
  // Run `mutate` as one undoable step. It returns a minimum length for the animation, or false
  // when nothing changed.
  function frameEdit(label, mutate) {
    const before = snapFrames();
    const min = mutate();
    if (min === false) { restoreFrames(before); refresh(); return false; }
    // edits never make the animation shorter, except removing frames ({ exact: length })
    fitFrames(min && typeof min === 'object' ? min.exact : Math.max(before.count, min || 1));
    const after = snapFrames();
    restoreFrames(before);
    [before, after].forEach(sn => sn.layers.forEach(x => x.cels.forEach(trackCanvas))); // drawings only this undo step keeps can be packed too
    commit({ label, do() { restoreFrames(after); }, undo() { restoreFrames(before); } });
    return true;
  }
  const grow = (l, n) => { while (l.cels.length < n) l.cels.push(null); };
  // Shift one layer's tweens, symbol keys and pose keys for frames inserted (by > 0) or removed
  // (by < 0, frames at..at-by-1) at `at`.
  function shiftLayer(l, at, by) {
    if (l.bk) l.bk = by > 0 ? l.bk.map(f => (f > at ? f + by : f)) : l.bk.filter(f => f < at || f >= at - by).map(f => (f >= at ? f + by : f));
    if (l.tail != null) {
      if (by > 0) { if (l.tail >= at) l.tail += by; } else {
        const last = at - by - 1;
        l.tail = l.tail > last ? l.tail + by : Math.min(l.tail, at - 1);
        if (l.tail < 0) delete l.tail;
      }
    }
    if (by > 0) {
      l.tweens.forEach(t => {
        if (t.start >= at) { t.start += by; t.end += by; } else if (t.end >= at || (t.shape && t.end + 1 >= at)) t.end += by;
        (t.mid || []).forEach(m => { if (m.f >= at) m.f += by; });
      });
      if (l.skin) l.skin.poses = l.skin.poses.map(k => (k.f >= at ? { ...k, f: k.f + by } : k));
      if (l.inst) {
        const i = l.inst;
        if (i.start >= at) { i.start += by; i.end += by; } else if (i.end >= at) i.end += by;
        i.keys = i.keys.map(k => (k.f >= at ? { ...k, f: k.f + by } : k));
      }
      return;
    }
    const k = -by, last = at + k - 1, gone = f => f >= at && f <= last;
    const moveF = f => (f > last ? f - k : f);
    l.tweens = l.tweens.filter(t => {
      if (gone(t.start)) return false;
      const e = t.end;
      t.start = moveF(t.start);
      t.end = e > last ? e - k : Math.min(e, at - 1);
      if (t.mid) t.mid = t.mid.filter(m => !gone(m.f)).map(m => { m.f = moveF(m.f); return m; }).filter(m => m.f > t.start && m.f < t.end);
      return t.end > t.start;
    });
    if (l.skin) l.skin.poses = l.skin.poses.filter(q => !gone(q.f)).map(q => ({ ...q, f: moveF(q.f) }));
    if (l.inst) {
      const i = l.inst, s = i.start, e = i.end;
      i.start = s > last ? s - k : Math.min(s, at);
      i.end = e > last ? e - k : Math.min(e, at - 1);
      if (i.end < i.start) i.end = i.start;
      const keep = i.keys.filter(q => !gone(q.f)).map(q => ({ ...q, f: moveF(q.f) }));
      if (keep.length) i.keys = keep;
      else if (i.keys.length) i.keys = [{ ...instAt(i, s), f: i.start }];
    }
  }
  // Insert `k` frames into layer l at `at`, each holding `fill` (a drawing or null).
  function insertOnLayer(l, at, k, fill) {
    grow(l, at);
    l.cels.splice(at, 0, ...Array(k).fill(fill));
    shiftLayer(l, at, k);
  }
  function editableLayers(layers, skipped) {
    return layers.filter(l => {
      if (l.type === 'folder') return false;
      if (isLocked(l)) { skipped.push(`"${l.name}" is locked`); return false; }
      return true;
    });
  }
  function selInfo() {
    if (!tlSel) return { layers: [curLayer()], rows: [state.layer], f0: state.frame, f1: state.frame };
    const r0 = Math.min(tlSel.a.row, tlSel.b.row), r1 = Math.max(tlSel.a.row, tlSel.b.row);
    const rows = tlOrder.slice(r0, r1 + 1).filter(i => state.layers[i]);
    return { layers: rows.map(i => state.layers[i]), rows, f0: Math.min(tlSel.a.f, tlSel.b.f), f1: Math.max(tlSel.a.f, tlSel.b.f) };
  }

  // F5: frames on the selected layers. Past a layer's end, its last drawing (or tween, or symbol)
  // now lasts up to the selected frame; inside it, as many frames as are selected are added.
  function insertFramesSel() {
    const { layers, f0, f1 } = selInfo(), k = f1 - f0 + 1, skipped = [];
    const real = state.layers.filter(l => l.type !== 'folder'), all = real.every(l => layers.includes(l));
    const ok = frameEdit(k > 1 ? `Insert ${k} frames` : 'Insert frame', () => {
      const list = editableLayers(layers, skipped);
      if (!list.length) return false;
      if (all && list.length === real.length && list.some(l => f0 <= layerEnd(l))) shiftMarks(f0, k);
      list.forEach(l => {
        const end = layerEnd(l);
        if (end < 0 && f0 < state.frameCount) l.tail = state.frameCount - 1; // nothing drawn yet: more empty frames
        else if (f0 > end) {
          if (l.inst) { l.inst.end = f1; return; }
          const tw = l.tweens.find(t => t.end === end && !t.shape);
          grow(l, f1 + 1);
          if (tw) { tw.end = f1; return; }
          const last = end >= 0 ? l.cels[end] : null;
          for (let f = end + 1; f <= f1; f++) l.cels[f] = last;
          if (!last) l.tail = f1;
          return;
        }
        if (l.inst) { shiftLayer(l, f0 <= l.inst.start ? f0 : Math.min(f0, l.inst.end), k); return; }
        const inTween = l.tweens.some(t => f0 > t.start && (f0 <= t.end || (t.shape && f0 === t.end + 1)));
        insertOnLayer(l, f0, k, inTween ? null : l.cels[f0] || null);
      });
      return f1 + 1;
    });
    if (skipped.length) setStatus(skipped.join('; '));
    else if (ok) setStatus(k > 1 ? `${k} frames added` : 'Frame added');
  }
  // Shift+F5: remove the selected frames from the selected layers; later frames move left.
  function removeFramesSel() {
    const { layers, f0, f1 } = selInfo(), k = f1 - f0 + 1, skipped = [];
    const all = state.layers.filter(l => l.type !== 'folder').every(l => layers.includes(l));
    const ok = frameEdit(k > 1 ? `Remove ${k} frames` : 'Remove frame', () => {
      const list = editableLayers(layers, skipped).filter(l => f0 <= layerEnd(l) || all);
      if (!list.length && !all) return false;
      list.forEach(l => {
        if (l.inst) { shiftLayer(l, f0, -k); return; }
        // what is left of a blank keyframe whose first frame goes stays a blank keyframe
        let stay = f0 > 0 && f1 + 1 < state.frameCount && emptyAt(l, f1 + 1) && isBlankKey(l, f1 + 1);
        for (let f = f0; f <= f1 && !stay && f0 > 0 && f1 + 1 < state.frameCount && emptyAt(l, f1 + 1); f++) stay = isKey(l, f) || isBlankKey(l, f);
        if (f0 < l.cels.length) l.cels.splice(f0, Math.min(k, l.cels.length - f0));
        shiftLayer(l, f0, -k);
        if (stay && !l.cels[f0 - 1] && !marked(l, f0)) l.bk = (l.bk || []).concat(f0).sort((a, b) => a - b);
      });
      if (all) { state.camera = state.camera.filter(q => q.f < f0 || q.f > f1).map(q => (q.f > f1 ? { ...q, f: q.f - k } : q)); shiftMarks(f0, -k); }
      state.frame = Math.min(state.frame, f0);
      return { exact: Math.max(1, state.frameCount - k) }; // never shorter than the longest layer
    });
    if (skipped.length) setStatus(skipped.join('; '));
    else if (!ok) setStatus('These frames are already empty; the longest layer sets the length of the animation');
    tlSel = null;
  }
  // F6 / F7 on one layer at frame f: from there to the end of its run, the frames become a keyframe (a
  // copy of the drawing before) or a blank keyframe. The number of frames never changes: F5 adds frames.
  function keyOnLayer(l, f, blank) {
    if (l.inst || l.skin || f >= state.frameCount || tweenAt(l, f)) return false;
    grow(l, state.frameCount);
    if (isHeld(l, f)) {
      const e = spanEnd(l, f);
      if (blank) blankOut(l, f, e);
      else { const c = copyCanvas(l.cels[f]); for (let g = f; g <= e; g++) l.cels[g] = c; }
      return true;
    }
    if (l.cels[f]) return false; // already a keyframe
    if (blank) {
      if (f === 0 || isBlankKey(l, f)) return false;
      markBlank(l, f);
      return true;
    }
    let p = f; // the last drawing before it
    while (p >= 0 && !l.cels[p]) p--;
    if (p < 0) { if (f === 0 || isBlankKey(l, f)) return false; markBlank(l, f); return true; }
    const e = blankEnd(l, f), c = copyCanvas(l.cels[p]);
    if (f > layerEnd(l)) for (let g = p + 1; g < f; g++) if (!tweenAt(l, g)) l.cels[g] = l.cels[p]; // a layer that just ended there: its drawing lasts until here
    for (let g = f; g <= e; g++) l.cels[g] = c;
    return true;
  }
  function keyframesSel(blank) {
    const { layers, f0, f1 } = selInfo(), skipped = [], single = f0 === f1 && layers.length === 1, l0 = layers[0], what = blank ? 'blank keyframe' : 'keyframe';
    if (f0 >= state.frameCount) { setStatus(`The animation ends at frame ${state.frameCount}. Press F5 here to add frames first.`); return false; }
    // on a keyframe, the next frame gets the new one (F6 on a blank keyframe fills it with the drawing before)
    const starts = single && !tweenAt(l0, f0) && (isKey(l0, f0) || ((f0 === 0 || isBlankKey(l0, f0)) && !l0.cels[f0] && (blank || !l0.cels.slice(0, f0).some(Boolean))));
    const at = starts ? f0 + 1 : f0;
    if (starts && at >= state.frameCount) { setStatus('This is the last frame. Press F5 to add frames, then add the keyframe.'); return false; }
    const ok = frameEdit('Insert ' + what, () => {
      let any = false;
      editableLayers(layers, skipped).forEach(l => {
        for (let f = at; f <= Math.max(at, Math.min(f1, state.frameCount - 1)); f++) if (keyOnLayer(l, f, blank)) any = true;
      });
      return any ? 1 : false;
    });
    if (ok && starts) { state.frame = at; tlSel = null; refresh(); }
    if (!ok && !skipped.length) setStatus(starts ? `Frame ${at + 1} is already a keyframe. Press F5 to add frames between them.` : `There is already a keyframe here`);
    else if (skipped.length) setStatus(skipped.join('; '));
    return ok;
  }

  // Frame clipboard: copied frames, one row per layer, with the tweens that fit inside them.
  let frameClip = null;
  function copyRange(l, f0, f1) {
    const map = new Map(), cels = [];
    for (let f = f0; f <= f1; f++) {
      const c = l.cels[f];
      if (c && !map.has(c)) map.set(c, copyCanvas(c));
      cels.push(c ? map.get(c) : null);
    }
    const tweens = l.tweens.filter(t => t.start >= f0 && (t.shape ? t.end + 1 : t.end) <= f1).map(t => cloneTween(t, -f0));
    const bk = []; // blank keyframes in them (an empty first frame starts one)
    for (let f = f0; f <= f1; f++) if (isBlankKey(l, f) || (f === f0 && emptyAt(l, f))) bk.push(f - f0);
    return { cels, tweens, bk, vector: !!l.vector };
  }
  function cloneTween(t, by) {
    return {
      ...t, _cache: undefined, start: t.start + by, end: t.end + by,
      from: { ...t.from }, to: { ...t.to }, curve: t.curve ? t.curve.slice() : t.curve,
      mid: (t.mid || []).map(m => ({ ...m, f: m.f + by })), hints: t.hints ? t.hints.map(h => ({ a: h.a.slice(), b: h.b.slice() })) : undefined,
    };
  }
  const tweenSpanEnd = t => (t.shape ? t.end + 1 : t.end);
  function clearRange(l, f0, f1) {
    if (f0 <= layerEnd(l)) l.tail = Math.max(l.tail == null ? -1 : l.tail, Math.min(f1, layerEnd(l)));
    grow(l, f1 + 1);
    l.tweens = l.tweens.filter(t => t.start > f1 || tweenSpanEnd(t) < f0 || (t.shape && t.end < f0));
    blankOut(l, f0, f1);
  }
  function pasteRange(l, at, row) {
    const n = row.cels.length, map = new Map();
    clearRange(l, at, at + n - 1);
    row.cels.forEach((c, i) => {
      if (c && !map.has(c)) map.set(c, copyCanvas(c));
      l.cels[at + i] = c ? map.get(c) : null;
    });
    const next = at + n, keep = (l.bk || []).filter(f => f < at || f >= next).concat((row.bk || []).map(f => f + at)).filter(f => f > 0);
    l.bk = keep.sort((a, b) => a - b);
    row.tweens.forEach(t => l.tweens.push(cloneTween(t, at)));
    l.tail = Math.max(l.tail == null ? -1 : l.tail, at + n - 1);
    l.tweens.sort((a, b) => a.start - b.start);
    return at + n;
  }
  const frameLayer = l => l.type !== 'folder' && !l.inst && !l.skin;
  function copyFramesSel(cut) {
    const { layers, f0, f1 } = selInfo();
    const rows = layers.filter(frameLayer);
    if (!rows.length) { setStatus('Copy frames works on drawing layers (not symbol copies, folders or drawings with bones)'); return; }
    frameClip = { rows: rows.map(l => copyRange(l, f0, f1)) };
    if (cut) clearFramesSel('Cut frames');
    else setStatus(`Copied ${f1 - f0 + 1} frame${f1 > f0 ? 's' : ''} from ${rows.length} layer${rows.length > 1 ? 's' : ''}. Click a frame and paste with Ctrl+Alt+V.`);
  }
  // Delete, and the Delete drawing button: whatever is selected goes (a selection, vector lines, a sound,
  // a symbol copy); with nothing selected, the drawing on this frame. Keyframes and frames always stay.
  function deletePicked() {
    if (busy() && !sel) return;
    const l = curLayer();
    if (sel || vecSelOn()) { deleteSelection(); setStatus('Deleted what was selected'); }
    else if (state.tool === 'points' && vselShape()) deleteVecShape();
    else if (soundPicked && selSound) removeSound(selSound);
    else if (l.inst && !isLocked(l)) {
      if (state.frame < l.inst.start || state.frame > l.inst.end) { setStatus('The symbol copy is not on this frame'); return; }
      if (state.layers.filter(o => !isFolder(o)).length < 2) { setStatus('This is the only layer. Add another layer first, then delete the symbol copy.'); return; }
      deleteLayer(); setStatus('Symbol copy deleted. The symbol is still in the Library.');
    } else eraseKeysSel();
  }
  // Delete: erase the drawings of the selected keyframes (or of the keyframe the selected frame shows).
  // Each one becomes a blank keyframe with the same frames, ready to be drawn on again.
  function eraseKeysSel() {
    const { layers, f0, f1 } = selInfo(), skipped = [];
    let n = 0, tween = false;
    const ok = frameEdit('Delete drawing', () => {
      editableLayers(layers, skipped).forEach(l => {
        if (!frameLayer(l)) { skipped.push(l.inst ? `"${l.name}" shows a symbol, not a drawing` : `"${l.name}" has bones: remove them first`); return; }
        for (let f = f0; f <= Math.min(f1, state.frameCount - 1); f++) {
          if (!l.cels[f]) continue;
          const [a, b] = heldRun(l, f);
          let inTween = false;
          for (let g = a; g <= b; g++) if (tweenAt(l, g)) inTween = true;
          if (inTween) tween = true; else { blankOut(l, a, b); n++; }
          f = b;
        }
      });
      return n ? 1 : false;
    });
    if (ok) setStatus(`${n > 1 ? n + ' drawings' : 'Drawing'} deleted. The blank keyframe${n > 1 ? 's stay' : ' stays'}: Shift+F7 removes ${n > 1 ? 'them' : 'it'}.`);
    else if (tween) setStatus('This drawing is part of a tween. Remove the tween first.');
    else if (skipped.length) setStatus(skipped.join('; '));
    else setStatus('This blank keyframe has no drawing to delete. Shift+F7 removes the blank keyframe itself.');
  }
  function clearFramesSel(label = 'Clear frames') {
    const { layers, f0, f1 } = selInfo(), skipped = [];
    frameEdit(label, () => {
      const list = editableLayers(layers, skipped).filter(frameLayer);
      if (!list.length) return false;
      list.forEach(l => clearRange(l, f0, f1));
      return 1;
    });
    if (skipped.length) setStatus(skipped.join('; '));
  }
  function pasteFramesSel() {
    if (!frameClip) { setStatus('Copy some frames first (right-click frames → Copy frames)'); return; }
    const { rows, f0 } = selInfo(), skipped = [];
    const start = rows.length ? tlOrder.indexOf(rows[0]) : tlOrder.indexOf(state.layer);
    const n = frameClip.rows[0].cels.length;
    const ok = frameEdit('Paste frames', () => {
      let min = 1, any = false;
      frameClip.rows.forEach((row, i) => {
        const l = state.layers[tlOrder[start + i]];
        if (!l || !frameLayer(l)) return;
        if (isLocked(l)) { skipped.push(`"${l.name}" is locked`); return; }
        if (!!l.vector !== row.vector) { skipped.push(`"${l.name}" is a ${l.vector ? 'vector' : 'paint'} layer; those frames are ${row.vector ? 'vector' : 'paint'} frames`); return; }
        min = Math.max(min, pasteRange(l, f0, row));
        any = true;
      });
      return any ? min : false;
    });
    if (ok) {
      tlSel = { a: { row: start, f: f0 }, b: { row: start + frameClip.rows.length - 1, f: f0 + n - 1 } };
      renderTimeline();
      setStatus(skipped.length ? 'Pasted. ' + skipped.join('; ') : `Pasted ${n} frame${n > 1 ? 's' : ''}`);
    } else if (skipped.length) setStatus(skipped.join('; '));
  }
  function reverseFramesSel() {
    const { layers, f0, f1 } = selInfo(), skipped = [];
    if (f0 === f1) { setStatus('Select two or more frames to reverse'); return; }
    frameEdit('Reverse frames', () => {
      const list = editableLayers(layers, skipped).filter(frameLayer).filter(l => {
        if (l.tweens.some(t => t.start <= f1 && tweenSpanEnd(t) >= f0)) { skipped.push(`"${l.name}" has a tween in those frames`); return false; }
        return true;
      });
      if (!list.length) return false;
      list.forEach(l => { grow(l, f1 + 1); const part = l.cels.slice(f0, f1 + 1).reverse(); part.forEach((c, i) => { l.cels[f0 + i] = c; }); });
      return 1;
    });
    if (skipped.length) setStatus(skipped.join('; '));
  }
  function keyframesEachSel() { // every selected frame becomes its own keyframe
    const { layers, f0, f1 } = selInfo(), skipped = [];
    frameEdit('Convert to keyframes', () => {
      let any = false;
      editableLayers(layers, skipped).filter(frameLayer).forEach(l => {
        const old = l.cels.slice();
        for (let f = Math.max(1, f0); f <= Math.min(f1, old.length - 1); f++) {
          if (old[f] && old[f] === old[f - 1] && !tweenAt(l, f)) { l.cels[f] = copyCanvas(old[f]); any = true; }
        }
      });
      return any ? 1 : false;
    });
  }
  // Drag selected frames to another place (Alt: copy them there instead).
  function moveFramesSel(df, copy) {
    const { layers, f0, f1 } = selInfo(), skipped = [];
    if (!df) return;
    const to = Math.max(0, f0 + df);
    const ok = frameEdit(copy ? 'Copy frames' : 'Move frames', () => {
      const list = editableLayers(layers, skipped).filter(frameLayer);
      if (!list.length) return false;
      let min = 1;
      list.forEach(l => {
        const row = copyRange(l, f0, f1);
        if (!copy) clearRange(l, f0, f1);
        min = Math.max(min, pasteRange(l, to, row));
      });
      return min;
    });
    if (ok && tlSel) { tlSel.a.f += to - f0; tlSel.b.f += to - f0; state.frame = Math.max(0, state.frame + to - f0); }
    if (skipped.length) setStatus(skipped.join('; '));
  }
  function selectAllFrames() {
    tlSel = { a: { row: 0, f: 0 }, b: { row: Math.max(0, tlOrder.length - 1), f: state.frameCount - 1 } };
    renderTimeline();
  }

  // Undo support for frame edits: remember each tween's own object and its frame range,
  // so later undo steps that point at a tween still find the same object.
  function snapTweens() {
    return state.layers.map(l => ({ l, list: l.tweens.slice(), ranges: l.tweens.map(t => [t, t.start, t.end, (t.mid || []).slice(), (t.mid || []).map(m => [m, m.f])]) }));
  }
  const snapSounds = () => state.sounds.map(s => [s, s.start]);
  const restoreSounds = snap => snap.forEach(([s, v]) => { s.start = v; });
  function restoreTweens(snap) {
    snap.forEach(({ l, list, ranges }) => {
      l.tweens = list.slice();
      ranges.forEach(([t, s, e, mid, fs]) => { t.start = s; t.end = e; t.mid = mid.slice(); fs.forEach(([m, f]) => { m.f = f; }); });
    });
  }

  // Run `fn` when a dialog is confirmed with its value="ok" button (or Enter in a field).
  function onDialogOk(id, fn) {
    const dlg = $(id);
    dlg.querySelector('form').addEventListener('submit', e => {
      const btn = e.submitter;
      if (btn && btn.value !== 'ok') return; // Cancel
      e.preventDefault();
      dlg.close('ok');
      fn();
    });
  }

  // ---------- Tween commands ----------
  function openTweenDialog() {
    stopPlay();
    const layer = curLayer(), f = state.frame;
    if (layer.type === 'folder') { setStatus('Folders hold layers. Click a layer inside it to tween.'); return; }
    if (isLocked(layer) || !shown(layer)) { setStatus(`Unlock and show "${layer.name}" to tween it`); return; }
    if (layer.inst) { setStatus('Symbol copies move with keys instead: go to another frame and move it with the Move tool (or press F6).'); return; }
    if (tweenAt(layer, f)) { setStatus('This frame is already part of a tween'); return; }
    if (!layer.cels[f] || !contentBox(layer.cels[f])) {
      setStatus('Draw something on this frame first. That drawing is what the tween moves.');
      return;
    }
    $('twLen').value = Math.max(2, state.fps);
    $('tweenDialog').showModal();
  }

  function createTween(len, ease) {
    const layer = curLayer(), start = state.frame;
    if (layer.skin) { setStatus('This drawing has bones: animate it with pose keys (drag its joints with the Bone tool)'); return; }
    const end = start + len - 1;
    if (layer.tweens.some(t => t.start <= end && t.end >= start)) {
      alert('Another tween on this layer is in the way. Use a shorter length or a different layer.');
      return;
    }
    const covered = layer.cels.slice(start + 1, end + 1);
    const lost = covered.filter(c => c && c !== layer.cels[start]).length;
    // The tween gets its own copy of a held drawing, so the frames around it keep theirs.
    const startCel = layer.cels[start];
    const ownCel = isHeld(layer, start) || layer.cels[start + 1] === startCel ? copyCanvas(startCel) : startCel;
    if (lost && !confirm(`${lost} drawing(s) on this layer in frames ${start + 2}–${end + 1} will be replaced by the tween. Continue?`)) return;
    const oldCount = state.frameCount;
    const tw = { start, end, ease, from: identityT(), to: identityT(), mid: [] };
    commit({
      label: 'Create tween',
      do() {
        while (state.frameCount <= end) {
          state.layers.forEach(l => l.cels.push(null));
          state.frameCount++;
        }
        layer.cels[start] = ownCel;
        for (let f = start + 1; f <= end; f++) layer.cels[f] = null;
        layer.tweens.push(tw);
        state.frame = end;
      },
      undo() {
        layer.tweens.splice(layer.tweens.indexOf(tw), 1);
        layer.cels[start] = startCel;
        covered.forEach((c, i) => { layer.cels[start + 1 + i] = c; });
        while (state.frameCount > oldCount) {
          state.layers.forEach(l => l.cels.pop());
          state.frameCount--;
        }
        state.frame = start;
      },
    });
    setTool('move');
    setStatus('Tween created. Now move, scale or rotate the drawing on this last frame. Drag the corners to scale, the round handle to rotate.');
  }

  function removeTween(bake) {
    const ed = editTarget();
    if (!ed) return;
    const { layer, tw } = ed;
    const idx = layer.tweens.indexOf(tw);
    const old = layer.cels.slice(tw.start, tw.end + 1);
    let baked = null;
    if (bake) {
      baked = [];
      const src = layer.cels[tw.start], box = src && contentBox(src);
      for (let f = tw.start; f <= tw.end; f++) {
        const c = makeCanvas();
        if (src && src.vec && box) { // vector: move the lines themselves, so they stay editable
          const T = tweenTransformAt(tw, f), cx = box.x + box.w / 2, cy = box.y + box.h / 2;
          const r = T.rot * Math.PI / 180, cos = Math.cos(r), sin = Math.sin(r);
          c.vec = src.vec.map(sh => ({
            ...sh, size: sh.size * T.s, alpha: (sh.alpha == null ? 1 : sh.alpha) * Math.max(0, Math.min(1, T.alpha)),
            pts: sh.pts.map(([x, y, w, hx, hy, ...rest]) => {
              const lx = (x - cx) * T.s, ly = (y - cy) * T.s;
              const q = [cx + T.x + lx * cos - ly * sin, cy + T.y + lx * sin + ly * cos, w];
              if (hx != null) q.push((hx * cos - hy * sin) * T.s, (hx * sin + hy * cos) * T.s);
              if (rest.length) q.push((rest[0] * cos - rest[1] * sin) * T.s, (rest[0] * sin + rest[1] * cos) * T.s);
              return q;
            }),
          }));
          rasterVec(c);
          baked.push(c.vec.length ? c : null);
          continue;
        }
        drawTween(c.getContext('2d'), layer, tw, f);
        baked.push(isEmpty(c) ? null : c);
      }
    }
    commit({
      label: bake ? 'Convert tween to frames' : 'Remove tween',
      do() {
        layer.tweens.splice(idx, 1);
        if (baked) baked.forEach((c, i) => { layer.cels[tw.start + i] = c; });
      },
      undo() {
        layer.tweens.splice(idx, 0, tw);
        old.forEach((c, i) => { layer.cels[tw.start + i] = c; });
      },
    });
    setStatus(bake ? 'Tween converted: every frame is now a normal drawing' : 'Tween removed');
  }

  // ---------- Tween panel ----------
  const tp = {
    panel: $('tweenPanel'), info: $('tpInfo'), ease: $('tpEase'),
    x: $('tpX'), y: $('tpY'), scale: $('tpScale'), rot: $('tpRot'), alpha: $('tpAlpha'),
  };
  function updateTweenPanel() {
    const ed = editTarget();
    tp.panel.hidden = !ed;
    if (!ed) return;
    const { tw, which, T } = ed;
    const n = tw.end - tw.start + 1, k = state.frame - tw.start + 1, nKeys = 2 + (tw.mid || []).length;
    tp.info.textContent = `Frame ${k} of ${n}, ${nKeys} keys: ` + (which === 'from' ? 'start key'
      : which === 'to' ? 'end key' : which ? 'a key in the middle'
      : 'in-between. Moving it, or typing a value, adds a key here (F6 adds one as it is).');
    const set = (el, v) => { if (document.activeElement !== el) el.value = v; };
    const seg = segmentKey(tw, state.frame), sk = keyOf(tw, seg);
    const segEase = seg === 'from' ? tw.ease : sk.ease;
    set(tp.ease, segEase);
    set(tp.x, Math.round(T.x));
    set(tp.y, Math.round(T.y));
    set(tp.scale, Math.round(T.s * 100));
    set(tp.rot, Math.round(T.rot));
    set(tp.alpha, Math.round(T.alpha * 100));
    tp.panel.querySelector('.tp-fields').classList.remove('disabled');
    $('tpRemoveKey').hidden = !which || which === 'from' || which === 'to';
    $('curveBox').hidden = segEase !== 'custom';
    if (segEase === 'custom') drawCurve();
  }
  ['x', 'y', 'scale', 'rot', 'alpha'].forEach(k => tp[k].addEventListener('change', () => {
    const ed = editTarget();
    if (!ed) return;
    const num = (el, def) => (Number.isFinite(+el.value) && el.value !== '' ? +el.value : def);
    const after = {
      x: num(tp.x, 0), y: num(tp.y, 0),
      s: Math.max(0.01, Math.min(50, num(tp.scale, 100) / 100)),
      rot: num(tp.rot, 0),
      alpha: Math.max(0, Math.min(1, num(tp.alpha, 100) / 100)),
    };
    if (!ed.which) { // in-between: add a key with these values
      const s = segmentKey(ed.tw, state.frame), sk = keyOf(ed.tw, s);
      addTweenKey(ed.layer, ed.tw, { f: state.frame, ...after, ease: s === 'from' ? ed.tw.ease : sk.ease, curve: s === 'from' ? ed.tw.curve : sk.curve });
      return;
    }
    commitTransform(ed.layer, ed.tw, ed.which, pickT(keyOf(ed.tw, ed.which)), after, 'Edit tween');
  }));
  // The easing (and custom curve) of the stretch this frame is in, stored on its first key.
  function setSegmentEase(ease, curve, label = 'Change easing') {
    const ed = editTarget();
    if (!ed) return;
    const tw = ed.tw, seg = segmentKey(tw, state.frame);
    const obj = seg === 'from' ? tw : seg;
    const before = { ease: obj.ease, curve: obj.curve };
    const after = { ease, curve: ease === 'custom' ? (curve || obj.curve || DEFAULT_CURVE).slice() : obj.curve };
    commit({ label, do() { Object.assign(obj, after); }, undo() { Object.assign(obj, before); } });
  }
  tp.ease.addEventListener('change', () => setSegmentEase(tp.ease.value));
  $('tpRemoveKey').onclick = removeTweenKey;

  // Custom curve editor: drag the two round handles. The square is time (left to right) by
  // progress (bottom to top); going above or below the square overshoots or pulls back.
  const curveCv = $('curveCanvas'), cctx = curveCv.getContext('2d');
  const CV = { pad: 16, size: 128 }; // the 0..1 square, with room above and below
  const cvX = x => CV.pad + x * CV.size, cvY = y => CV.pad + CV.size * 0.25 + (1 - y) * CV.size;
  const cvFromX = px => (px - CV.pad) / CV.size, cvFromY = py => 1 - (py - CV.pad - CV.size * 0.25) / CV.size;
  let curveDrag = null;
  function currentCurve() {
    const ed = editTarget();
    if (!ed) return null;
    const seg = segmentKey(ed.tw, state.frame), obj = seg === 'from' ? ed.tw : seg;
    return obj.ease === 'custom' ? (curveDrag ? curveDrag.c : obj.curve || DEFAULT_CURVE) : null;
  }
  function drawCurve() {
    const c = currentCurve();
    const W = curveCv.width, H = curveCv.height;
    cctx.clearRect(0, 0, W, H);
    if (!c) return;
    cctx.fillStyle = '#1b1c21';
    cctx.fillRect(cvX(0), cvY(1), CV.size, CV.size);
    cctx.strokeStyle = '#3a3c45';
    cctx.lineWidth = 1;
    for (let i = 1; i < 4; i++) {
      cctx.beginPath(); cctx.moveTo(cvX(i / 4), cvY(0)); cctx.lineTo(cvX(i / 4), cvY(1)); cctx.stroke();
      cctx.beginPath(); cctx.moveTo(cvX(0), cvY(i / 4)); cctx.lineTo(cvX(1), cvY(i / 4)); cctx.stroke();
    }
    const [x1, y1, x2, y2] = c;
    cctx.strokeStyle = '#a855f7';
    cctx.beginPath(); cctx.moveTo(cvX(0), cvY(0)); cctx.lineTo(cvX(x1), cvY(y1)); cctx.stroke();
    cctx.beginPath(); cctx.moveTo(cvX(1), cvY(1)); cctx.lineTo(cvX(x2), cvY(y2)); cctx.stroke();
    cctx.strokeStyle = '#e9d5ff';
    cctx.lineWidth = 2;
    cctx.beginPath();
    cctx.moveTo(cvX(0), cvY(0));
    cctx.bezierCurveTo(cvX(x1), cvY(y1), cvX(x2), cvY(y2), cvX(1), cvY(1));
    cctx.stroke();
    cctx.fillStyle = '#a855f7';
    for (const [x, y] of [[x1, y1], [x2, y2]]) { cctx.beginPath(); cctx.arc(cvX(x), cvY(y), 5, 0, Math.PI * 2); cctx.fill(); }
    $('curveVals').textContent = c.map(v => v.toFixed(2)).join(', ');
  }
  function curvePoint(e) {
    const r = curveCv.getBoundingClientRect();
    return { x: (e.clientX - r.left) * curveCv.width / r.width, y: (e.clientY - r.top) * curveCv.height / r.height };
  }
  curveCv.addEventListener('pointerdown', e => {
    const c = currentCurve();
    if (!c) return;
    const p = curvePoint(e);
    const d1 = Math.hypot(p.x - cvX(c[0]), p.y - cvY(c[1])), d2 = Math.hypot(p.x - cvX(c[2]), p.y - cvY(c[3]));
    curveDrag = { h: d1 <= d2 ? 0 : 2, c: c.slice(), before: c.slice() };
    try { curveCv.setPointerCapture(e.pointerId); } catch (err) { /* keep dragging without capture */ }
    moveCurve(e);
  });
  function moveCurve(e) {
    if (!curveDrag) return;
    const p = curvePoint(e), c = curveDrag.c;
    c[curveDrag.h] = Math.round(Math.max(0, Math.min(1, cvFromX(p.x))) * 100) / 100;
    c[curveDrag.h + 1] = Math.round(Math.max(-0.5, Math.min(1.5, cvFromY(p.y))) * 100) / 100;
    // show it on the canvas while dragging
    const ed = editTarget(), seg = ed && segmentKey(ed.tw, state.frame), obj = seg && (seg === 'from' ? ed.tw : seg);
    if (obj) obj.curve = c.slice();
    render();
    drawCurve();
  }
  curveCv.addEventListener('pointermove', moveCurve);
  const endCurve = () => {
    if (!curveDrag) return;
    const { c, before } = curveDrag;
    curveDrag = null;
    const ed = editTarget(), seg = ed && segmentKey(ed.tw, state.frame), obj = seg && (seg === 'from' ? ed.tw : seg);
    if (obj) obj.curve = before; // committed below as one undo step
    if (c.join() !== before.join()) setSegmentEase('custom', c, 'Change ease curve'); else refresh();
  };
  curveCv.addEventListener('pointerup', endCurve);
  curveCv.addEventListener('pointercancel', endCurve);
  document.querySelectorAll('[data-curve]').forEach(b => b.addEventListener('click', () => {
    setSegmentEase('custom', b.dataset.curve.split(',').map(Number), 'Change ease curve');
  }));
  $('tpBake').onclick = () => removeTween(true);
  $('tpRemove').onclick = () => removeTween(false);
  $('btnTween').onclick = openTweenDialog;
  onDialogOk('tweenDialog', () => {
    const len = Math.max(2, Math.min(999, Math.round(+$('twLen').value) || 12));
    createTween(len, $('twEase').value);
  });

  // ---------- Layer list edits (layers, folders, order) ----------
  // Folders are rows of type 'folder' in the layer list; the layers inside one sit directly
  // below it and point at it with layer.folder. One level deep (no folders inside folders).
  // Every edit records the whole list and each layer's folder, so undo puts back exactly that.
  function layerEdit(label, change) {
    const snap = () => ({ list: state.layers.slice(), folders: state.layers.map(l => l.folder || null), cur: state.layer });
    const before = snap();
    if (change() === false) return;
    const after = snap();
    const apply = s => {
      state.layers.splice(0, state.layers.length, ...s.list); // same array (a symbol being edited shares it)
      s.list.forEach((l, i) => { l.folder = s.folders[i]; });
      state.layer = s.cur;
    };
    apply(before);
    commit({ label, do() { apply(after); }, undo() { apply(before); } });
  }
  const isFolder = l => l && l.type === 'folder';
  // The block of rows that moves together: a folder with its layers, or one layer.
  function unitAt(i) {
    const L = state.layers, l = L[i];
    const f = isFolder(l) ? l : l.folder;
    if (!f) return [i, i];
    const top = L.indexOf(f);
    let bottom = top;
    while (bottom > 0 && L[bottom - 1].folder === f) bottom--;
    return [bottom, top];
  }

  function addLayer() {
    const layer = makeLayer();
    layerEdit('New layer', () => {
      const cur = curLayer();
      if (isFolder(cur)) { // new layer goes in at the top of the folder
        state.layers.splice(state.layer, 0, layer);
        layer.folder = cur;
      } else {
        state.layers.splice(state.layer + 1, 0, layer);
        layer.folder = cur.folder || null;
        state.layer++;
      }
      if (layer.folder) layer.folder.open = true;
    });
  }

  function addFolder() {
    const folder = makeLayer(`Folder ${state.layers.filter(isFolder).length + 1}`);
    folder.type = 'folder';
    folder.open = true;
    layerEdit('New folder', () => {
      const cur = curLayer();
      if (isFolder(cur) || cur.folder) { // no folders in folders: put an empty one above this folder
        const top = unitAt(state.layer)[1];
        state.layers.splice(top + 1, 0, folder);
        state.layer = top + 1;
      } else { // the current layer goes into the new folder
        state.layers.splice(state.layer + 1, 0, folder);
        cur.folder = folder;
      }
    });
    setStatus(`Made "${folder.name}". Move layers into it with ▲ ▼, or add new layers while a layer inside it is selected. Double-click to rename.`);
  }

  function deleteLayer() {
    const cur = curLayer();
    const drawingLayers = state.layers.filter(l => !isFolder(l));
    if (!isFolder(cur) && drawingLayers.length <= 1) return;
    layerEdit(isFolder(cur) ? 'Delete folder' : 'Delete layer', () => {
      const at = state.layer;
      if (isFolder(cur)) state.layers.forEach(l => { if (l.folder === cur) l.folder = null; }); // keep its layers
      state.layers.splice(at, 1); // symbol copies that followed it stop following (see parentOf)
      state.layer = Math.max(0, Math.min(at, state.layers.length - 1));
    });
    if (isFolder(cur)) setStatus(`Folder deleted. The layers that were in it are kept.`);
  }

  // ▲ (dir 1) / ▼ (dir -1). A layer in a folder moves within it and steps out at its ends;
  // a layer next to a folder steps into it; a folder moves with all its layers.
  function moveLayer(dir) {
    const L = state.layers, from = state.layer, cur = L[from];
    if (isFolder(cur)) {
      const [b, t] = unitAt(from);
      const ni = dir > 0 ? t + 1 : b - 1;
      if (ni < 0 || ni >= L.length) return;
      const [nb, nt] = unitAt(ni);
      layerEdit('Move folder', () => {
        const block = L.splice(b, t - b + 1);
        const insertAt = dir > 0 ? b + (nt - nb + 1) : nb;
        L.splice(insertAt, 0, ...block);
        state.layer = L.indexOf(cur);
      });
      return;
    }
    const to = from + dir;
    layerEdit('Move layer', () => {
      const f = cur.folder;
      if (f) {
        if (dir > 0 && L[to] === f) { [L[from], L[to]] = [L[to], L[from]]; cur.folder = null; state.layer = to; }
        else if (dir < 0 && (to < 0 || L[to].folder !== f)) { cur.folder = null; } // steps out below the folder
        else { [L[from], L[to]] = [L[to], L[from]]; state.layer = to; }
        return;
      }
      if (to < 0 || to >= L.length) return false;
      const n = L[to];
      if (dir < 0 && isFolder(n) && n.open) { // into the top of the folder below
        [L[from], L[to]] = [L[to], L[from]]; cur.folder = n; state.layer = to;
      } else if (dir > 0 && n.folder && n.folder.open) { // into the bottom of the folder above
        [L[from], L[to]] = [L[to], L[from]]; cur.folder = n.folder; state.layer = to;
      } else { // past a closed folder, or a plain swap
        const [nb, nt] = unitAt(to);
        L.splice(from, 1);
        const insertAt = dir > 0 ? nt : nb;
        L.splice(insertAt, 0, cur);
        state.layer = insertAt;
      }
    });
  }

  // ---------- Sound ----------
  let audioCtx = null, soundSeq = 1, selSound = null;
  const playingNodes = [], scrubNodes = [];

  function getAudioCtx() {
    if (!audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      audioCtx = new AC();
    }
    if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    return audioCtx;
  }

  // A sound can be trimmed: trimIn seconds skipped at its start, trimOut seconds cut off its end.
  const soundLen = s => Math.max(0.01, s.buffer.duration - (s.trimIn || 0) - (s.trimOut || 0));
  const soundFrames = s => Math.max(1, Math.ceil(soundLen(s) * state.fps));

  // Sound files the browser itself can't read: AIFF and AIFC (Mac), AU/SND, and WAV with µ-law, A-law
  // or IMA ADPCM (voice recorders, phones). Returns an AudioBuffer, or null if the file isn't one of these.
  function decodeOtherAudio(bytes) {
    const u = new Uint8Array(bytes), dv = new DataView(u.buffer, u.byteOffset, u.byteLength), tag = p => String.fromCharCode(u[p], u[p + 1], u[p + 2], u[p + 3]);
    const ulaw = b => { b = ~b & 255; const t = (((b & 15) << 3) + 0x84) << ((b & 0x70) >> 4); return ((b & 0x80) ? 0x84 - t : t - 0x84) / 32768; };
    const alaw = b => { b ^= 0x55; const e = (b & 0x70) >> 4; let t = (b & 15) << 4; t = e ? (t + 0x108) << (e - 1) : t + 8; return ((b & 0x80) ? t : -t) / 32768; };
    // read interleaved samples: fmt = 'pcm' (bits, little/big endian), 'float', 'ulaw', 'alaw'
    const build = (sr, ch, start, end, kind, bits, le) => {
      const bps = kind === 'ulaw' || kind === 'alaw' ? 1 : bits / 8, n = Math.floor((Math.min(end, u.length) - start) / (bps * ch));
      if (!(sr > 0) || !(ch > 0) || n < 1) return null;
      const out = Array.from({ length: ch }, () => new Float32Array(n));
      let p = start;
      for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++, p += bps) {
        let v;
        if (kind === 'ulaw') v = ulaw(u[p]);
        else if (kind === 'alaw') v = alaw(u[p]);
        else if (kind === 'float') v = bits === 64 ? dv.getFloat64(p, le) : dv.getFloat32(p, le);
        else if (bits === 8) v = le ? (u[p] - 128) / 128 : dv.getInt8(p) / 128; // WAV 8-bit is unsigned, AIFF/AU signed
        else if (bits === 16) v = dv.getInt16(p, le) / 32768;
        else if (bits === 24) { const b0 = u[p + (le ? 0 : 2)], b1 = u[p + 1], b2 = u[p + (le ? 2 : 0)]; v = (((b2 << 24) | (b1 << 16) | (b0 << 8)) >> 8) / 8388608; }
        else v = dv.getInt32(p, le) / 2147483648;
        out[c][i] = v;
      }
      return { sr, out };
    };
    let res = null;
    if (u.length >= 12 && tag(0) === 'FORM' && (tag(8) === 'AIFF' || tag(8) === 'AIFC')) {
      let p = 12, ch = 0, bits = 16, sr = 0, comp = 'NONE', data = -1, dataEnd = 0;
      while (p + 8 <= u.length) {
        const id = tag(p), len = dv.getUint32(p + 4);
        if (id === 'COMM') {
          ch = dv.getUint16(p + 8); bits = dv.getUint16(p + 14);
          const ex = dv.getUint16(p + 16) & 0x7fff, hi = dv.getUint32(p + 18), lo = dv.getUint32(p + 22);
          sr = (hi * 4294967296 + lo) * Math.pow(2, ex - 16383 - 63);
          if (tag(8) === 'AIFC' && len >= 22) comp = tag(p + 26);
        } else if (id === 'SSND') { data = p + 16 + dv.getUint32(p + 8); dataEnd = p + 8 + len; }
        p += 8 + len + (len & 1);
      }
      if (data < 0) return null;
      const c = comp.toLowerCase();
      if (c === 'none' || c === 'twos') res = build(sr, ch, data, dataEnd, 'pcm', bits, false);
      else if (c === 'sowt') res = build(sr, ch, data, dataEnd, 'pcm', bits, true);
      else if (c === 'fl32' || c === 'fl64') res = build(sr, ch, data, dataEnd, 'float', c === 'fl32' ? 32 : 64, false);
      else if (c === 'ulaw') res = build(sr, ch, data, dataEnd, 'ulaw', 8, false);
      else if (c === 'alaw') res = build(sr, ch, data, dataEnd, 'alaw', 8, false);
    } else if (u.length >= 24 && tag(0) === '.snd') {
      const off = dv.getUint32(4), size = dv.getUint32(8), enc = dv.getUint32(12), sr = dv.getUint32(16), ch = dv.getUint32(20);
      const end = size === 0xffffffff ? u.length : off + size;
      const K = { 1: ['ulaw', 8], 2: ['pcm', 8], 3: ['pcm', 16], 4: ['pcm', 24], 5: ['pcm', 32], 6: ['float', 32], 7: ['float', 64], 27: ['alaw', 8] }[enc];
      if (K) res = build(sr, ch, off, end, K[0], K[1], false);
    } else if (u.length >= 12 && tag(0) === 'RIFF' && tag(8) === 'WAVE') {
      let p = 12, fmt = null, data = -1, dataEnd = 0;
      while (p + 8 <= u.length) {
        const id = tag(p), len = dv.getUint32(p + 4, true);
        if (id === 'fmt ') fmt = { tag: dv.getUint16(p + 8, true), ch: dv.getUint16(p + 10, true), sr: dv.getUint32(p + 12, true), align: dv.getUint16(p + 20, true), bits: dv.getUint16(p + 22, true), ext: len >= 40 ? dv.getUint16(p + 32, true) : 0 };
        else if (id === 'data') { data = p + 8; dataEnd = p + 8 + len; }
        p += 8 + len + (len & 1);
      }
      if (!fmt || data < 0) return null;
      const t = fmt.tag === 0xfffe ? fmt.ext : fmt.tag;
      if (t === 7) res = build(fmt.sr, fmt.ch, data, dataEnd, 'ulaw', 8, true);
      else if (t === 6) res = build(fmt.sr, fmt.ch, data, dataEnd, 'alaw', 8, true);
      else if (t === 1) res = build(fmt.sr, fmt.ch, data, dataEnd, 'pcm', fmt.bits, true);
      else if (t === 3) res = build(fmt.sr, fmt.ch, data, dataEnd, 'float', fmt.bits, true);
      else if (t === 0x11) { // IMA ADPCM: blocks, each starting with a predictor and step index per channel
        const ST = [7, 8, 9, 10, 11, 12, 13, 14, 16, 17, 19, 21, 23, 25, 28, 31, 34, 37, 41, 45, 50, 55, 60, 66, 73, 80, 88, 97, 107, 118, 130, 143, 157, 173, 190, 209, 230, 253, 279, 307, 337, 371, 408, 449, 494, 544, 598, 658, 724, 796, 876, 963, 1060, 1166, 1282, 1411, 1552, 1707, 1878, 2066, 2272, 2499, 2749, 3024, 3327, 3660, 4026, 4428, 4871, 5358, 5894, 6484, 7132, 7845, 8630, 9493, 10442, 11487, 12635, 13899, 15289, 16818, 18500, 20350, 22385, 24623, 27086, 29794, 32767];
        const IDX = [-1, -1, -1, -1, 2, 4, 6, 8];
        const ch = fmt.ch, align = fmt.align, perBlock = (align - 4 * ch) * 2 / ch + 1, blocks = Math.floor((Math.min(dataEnd, u.length) - data) / align);
        if (ch < 1 || align <= 4 * ch || blocks < 1) return null;
        const out = Array.from({ length: ch }, () => new Float32Array(blocks * perBlock));
        for (let b = 0; b < blocks; b++) {
          const q = data + b * align, pred = [], idx = [];
          for (let c = 0; c < ch; c++) { pred[c] = dv.getInt16(q + 4 * c, true); idx[c] = Math.min(88, u[q + 4 * c + 2]); out[c][b * perBlock] = pred[c] / 32768; }
          let r = q + 4 * ch, k = 1;
          while (k < perBlock) { // groups of 4 bytes (8 samples) per channel
            for (let c = 0; c < ch; c++) for (let j = 0; j < 8; j++) {
              const nib = (u[r + c * 4 + (j >> 1)] >> ((j & 1) * 4)) & 15, step = ST[idx[c]];
              let diff = step >> 3; if (nib & 1) diff += step >> 2; if (nib & 2) diff += step >> 1; if (nib & 4) diff += step;
              pred[c] = Math.max(-32768, Math.min(32767, pred[c] + (nib & 8 ? -diff : diff)));
              idx[c] = Math.max(0, Math.min(88, idx[c] + IDX[nib & 7]));
              if (k + j < perBlock) out[c][b * perBlock + k + j] = pred[c] / 32768;
            }
            r += 4 * ch; k += 8;
          }
        }
        res = { sr: fmt.sr, out };
      }
    }
    if (!res) return null;
    const ctx = getAudioCtx(), buf = ctx.createBuffer(res.out.length, res.out[0].length, Math.max(3000, Math.min(768000, Math.round(res.sr))));
    res.out.forEach((d, c) => buf.copyToChannel(d, c));
    return buf;
  }
  async function decodeAudio(bytes) {
    const ctx = getAudioCtx();
    if (!ctx) throw new Error('This browser cannot play sound');
    return ctx.decodeAudioData(bytes.slice(0));
  }

  // Waveform picture for a timeline clip (cached until the FPS changes the clip's width).
  function waveUrl(s) {
    const key = `${state.fps}/${s.trimIn || 0}/${s.trimOut || 0}`;
    if (s._wave && s._wave.key === key) return s._wave.url;
    const W = Math.max(1, Math.min(16000, soundFrames(s) * 18)), H = 40;
    const c = makeCanvas(W, H), ctx = c.getContext('2d');
    const chans = [];
    for (let i = 0; i < Math.min(2, s.buffer.numberOfChannels); i++) chans.push(s.buffer.getChannelData(i));
    const sr = s.buffer.sampleRate;
    const first = Math.floor((s.trimIn || 0) * sr);
    const len = Math.max(1, Math.min(chans[0].length - first, Math.floor(soundLen(s) * sr)));
    ctx.fillStyle = '#4ade80';
    for (let x = 0; x < W; x++) {
      const a = first + Math.floor(x * len / W), b = Math.max(a + 1, first + Math.floor((x + 1) * len / W));
      const step = Math.max(1, Math.floor((b - a) / 300));
      let m = 0;
      for (const d of chans) for (let i = a; i < b; i += step) { const v = Math.abs(d[i]); if (v > m) m = v; }
      const hh = Math.max(1, m * (H - 4));
      ctx.fillRect(x, (H - hh) / 2, 1, hh);
    }
    s._wave = { key, url: c.toDataURL() };
    return s._wave.url;
  }

  function addEndFrames(n) {
    for (let i = 0; i < n; i++) { state.layers.forEach(l => l.cels.push(null)); state.frameCount++; }
  }
  function removeEndFrames(n) {
    for (let i = 0; i < n; i++) { state.layers.forEach(l => l.cels.pop()); state.frameCount--; }
  }

  async function importSound(file) {
    stopPlay();
    let bytes, buffer;
    try {
      bytes = await file.arrayBuffer();
      try { buffer = await decodeAudio(bytes); } catch (err) {
        buffer = decodeOtherAudio(bytes); // a format the browser can't play: read it here and keep it as WAV
        if (!buffer) throw err;
        bytes = wavBytes(buffer).buffer;
        file = { name: file.name, type: 'audio/wav' };
      }
    } catch (err) {
      if (isVideoFile(file)) { setStatus('The video has no sound track that can be read here'); return; }
      alert(`Could not read "${file.name}" as sound. The app reads MP3, WAV, OGG, Opus, FLAC, M4A/AAC, AIFF and AU files.`);
      return;
    }
    const s = {
      id: soundSeq++, name: file.name.replace(/\.[^.]+$/, '') || 'Sound', mime: file.type || 'audio/mpeg',
      bytes, buffer, start: state.frame, volume: 1, muted: false,
    };
    const need = s.start + soundFrames(s);
    let extra = 0;
    if (need > state.frameCount && confirm(
      `"${s.name}" is ${buffer.duration.toFixed(1)} s long, which runs past the end of your animation.\n\n` +
      `Add ${need - state.frameCount} empty frames so the whole sound fits?\n` +
      '(Cancel keeps the animation length, and the sound is cut off at the end.)')) {
      extra = need - state.frameCount;
    }
    commit({
      label: 'Add sound',
      do() { addEndFrames(extra); state.sounds.push(s); selSound = s; },
      undo() {
        state.sounds.splice(state.sounds.indexOf(s), 1);
        removeEndFrames(extra);
        if (selSound === s) selSound = null;
      },
    });
    setStatus(`Added "${s.name}" (${buffer.duration.toFixed(1)} s) at frame ${s.start + 1}. Drag its green bar in the timeline to move it.`);
  }

  function removeSound(s) {
    const idx = state.sounds.indexOf(s);
    if (idx < 0) return;
    stopPlay();
    commit({
      label: 'Remove sound',
      do() { state.sounds.splice(idx, 1); if (selSound === s) selSound = null; },
      undo() { state.sounds.splice(idx, 0, s); selSound = s; },
    });
  }

  function soundEdit(label, s, key, after) {
    const before = s[key];
    if (before === after) { refresh(); return; }
    commit({
      label,
      do() { s[key] = after; selSound = s; },
      undo() { s[key] = before; selSound = s; },
    });
    if (state.playing) scheduleSounds();
  }
  const setSoundStart = (s, f) => soundEdit('Move sound', s, 'start', Math.max(0, f));
  const setSoundMuted = (s, m) => soundEdit(m ? 'Mute sound' : 'Unmute sound', s, 'muted', m);

  function playSource(s, when, offset, until) {
    const src = audioCtx.createBufferSource();
    src.buffer = s.buffer;
    const g = audioCtx.createGain();
    g.gain.value = s.volume;
    src.connect(g).connect(audioCtx.destination);
    src.start(when, Math.max(0, offset));
    if (until != null) src.stop(until);
    return src;
  }
  function stopNodes(list) {
    list.forEach(n => { try { n.stop(); } catch (e) { /* already stopped */ } });
    list.length = 0;
  }

  // Schedule every sound for the loop that started at audio time playT0.
  function scheduleSounds() {
    stopNodes(playingNodes);
    if (!useAudioClock || !state.soundOn) return;
    const now = audioCtx.currentTime;
    const loopEnd = playT0 + (playHi() + 1) / state.fps;
    for (const s of state.sounds) {
      if (s.muted) continue;
      const st = playT0 + s.start / state.fps, tin = s.trimIn || 0;
      const end = Math.min(st + soundLen(s), loopEnd);
      if (end <= now + 0.005) continue;
      playingNodes.push(st >= now ? playSource(s, st, tin, end) : playSource(s, now, tin + now - st, end));
    }
  }

  // A short blip of sound for the frame you step to, so you can find beats and lip-sync.
  function scrubAudio(f) {
    if (state.playing || !state.soundOn || !state.sounds.length) return;
    if (!getAudioCtx()) return;
    stopNodes(scrubNodes);
    const now = audioCtx.currentTime, len = Math.max(1 / state.fps, 0.08);
    for (const s of state.sounds) {
      if (s.muted) continue;
      const t = (f - s.start) / state.fps;
      if (t >= 0 && t < soundLen(s)) scrubNodes.push(playSource(s, now, (s.trimIn || 0) + t, now + len));
    }
  }

  // Sound panel
  const sp = { panel: $('soundPanel'), info: $('spInfo'), start: $('spStart'), vol: $('spVol'), volVal: $('spVolVal'), mute: $('spMute') };
  let volBefore = null;
  function updateSoundPanel() {
    if (selSound && !state.sounds.includes(selSound)) selSound = null;
    sp.panel.hidden = !selSound;
    if (!selSound) return;
    const s = selSound;
    const frames = soundFrames(s), end = s.start + frames;
    const trimmed = (s.trimIn || 0) + (s.trimOut || 0) > 0;
    sp.info.textContent = `${s.name}: ${soundLen(s).toFixed(2)} s (${frames} frames)` +
      (trimmed ? `, trimmed from ${s.buffer.duration.toFixed(2)} s` : '') +
      (end > state.frameCount ? `. The last ${end - state.frameCount} frames are past the end and won't be heard.` : '');
    if (document.activeElement !== sp.start) sp.start.value = s.start + 1;
    if (document.activeElement !== $('spTrimIn')) $('spTrimIn').value = +(s.trimIn || 0).toFixed(2);
    if (document.activeElement !== $('spTrimOut')) $('spTrimOut').value = +(s.trimOut || 0).toFixed(2);
    if (volBefore === null) sp.vol.value = Math.round(s.volume * 100);
    sp.volVal.textContent = Math.round(s.volume * 100);
    sp.mute.checked = s.muted;
  }
  sp.start.addEventListener('change', () => {
    if (!selSound) return;
    const v = Math.round(+sp.start.value);
    setSoundStart(selSound, Number.isFinite(v) ? v - 1 : selSound.start);
  });
  sp.vol.addEventListener('input', () => {
    if (!selSound) return;
    if (volBefore === null) volBefore = selSound.volume;
    selSound.volume = +sp.vol.value / 100;
    sp.volVal.textContent = sp.vol.value;
    playingNodes.length && scheduleSounds();
  });
  sp.vol.addEventListener('change', () => {
    if (!selSound || volBefore === null) return;
    const after = selSound.volume;
    selSound.volume = volBefore;
    volBefore = null;
    soundEdit('Change volume', selSound, 'volume', after);
  });
  sp.mute.addEventListener('change', () => { if (selSound) setSoundMuted(selSound, sp.mute.checked); });
  // Trim: keep at least 0.05 s of sound between the two cuts.
  [['spTrimIn', 'trimIn', 'trimOut', 'Trim sound start'], ['spTrimOut', 'trimOut', 'trimIn', 'Trim sound end']].forEach(([id, key, other, label]) => {
    $(id).addEventListener('change', () => {
      const s = selSound;
      if (!s) return;
      const max = Math.max(0, s.buffer.duration - (s[other] || 0) - 0.05);
      const v = Math.max(0, Math.min(max, +$(id).value || 0));
      soundEdit(label, s, key, Math.round(v * 1000) / 1000);
    });
  });
  $('spRemove').onclick = () => { if (selSound) removeSound(selSound); };
  $('spPreview').onclick = () => {
    if (!selSound || !getAudioCtx()) return;
    stopPlay();
    stopNodes(scrubNodes);
    const now = audioCtx.currentTime;
    scrubNodes.push(playSource(selSound, now, selSound.trimIn || 0, now + soundLen(selSound)));
  };
  $('btnAddSound').onclick = () => {
    if (editing) { setStatus('Sounds go on the main timeline. Click Done to leave the symbol first.'); return; }
    getAudioCtx();
    $('audioInput').click();
  };
  $('audioInput').addEventListener('change', e => {
    const f = e.target.files[0];
    if (f) importSound(f);
    e.target.value = '';
  });
  $('soundOn').addEventListener('change', e => {
    state.soundOn = e.target.checked;
    if (!state.soundOn) { stopNodes(playingNodes); stopNodes(scrubNodes); }
    else if (state.playing) { stopPlay(); play(); }
  });

  // Mix all sounds into one track for export (repeats included, cut at each loop's end).
  // `from` and `len` pick a stretch of the timeline (frames from..from+len-1), repeated to fill
  // totalFrames; a sound that began before the stretch is heard from the right point.
  // tracks: [{ s (sound), start, end (frames on the export's timeline) }]; the scene on screen when left out.
  async function renderMix(totalFrames, from = 0, len = state.frameCount, tracks = null) {
    const active = (tracks || state.sounds.map(s => ({ s, start: s.start, end: state.frameCount })))
      .filter(t => !t.s.muted && t.start < Math.min(t.end, from + len));
    if (!active.length || typeof OfflineAudioContext === 'undefined') return null;
    const sr = 48000, dur = totalFrames / state.fps, loopDur = len / state.fps;
    const ctx = new OfflineAudioContext(2, Math.max(1, Math.ceil(dur * sr)), sr);
    const reps = Math.ceil(totalFrames / len);
    for (let r = 0; r < reps; r++) {
      const repStart = r * loopDur;
      for (const t of active) {
        const s = t.s;
        let st = repStart + (t.start - from) / state.fps, off = s.trimIn || 0, left = soundLen(s);
        if (st < repStart) { const skip = repStart - st; off += skip; left -= skip; st = repStart; }
        const end = Math.min(st + left, repStart + (Math.min(t.end, from + len) - from) / state.fps, (r + 1) * loopDur, dur);
        if (left <= 0 || st >= dur || end <= st) continue;
        const src = ctx.createBufferSource();
        src.buffer = s.buffer;
        const g = ctx.createGain();
        g.gain.value = s.volume;
        src.connect(g).connect(ctx.destination);
        src.start(st, off);
        src.stop(end);
      }
    }
    return ctx.startRendering();
  }

  function toBase64(buf) {
    const b = new Uint8Array(buf);
    let s = '';
    for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
    return btoa(s);
  }
  function fromBase64(str) {
    const s = atob(str), b = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
    return b.buffer;
  }

  // ---------- Playback ----------
  // While playing, the frame shown is worked out from a clock. When sound is on, the clock is
  // the audio clock, so picture and sound can't drift apart.
  let playRaf = 0, playT0 = 0, useAudioClock = false;
  const clock = () => (useAudioClock ? audioCtx.currentTime : performance.now() / 1000);

  async function play() {
    if (state.playing) return;
    if (state.frame < playLo() || state.frame > playHi() || (!state.loop && state.frame === playHi())) state.frame = playLo();
    state.playing = true;
    stopNodes(scrubNodes);
    useAudioClock = false;
    if (state.soundOn && state.sounds.some(s => !s.muted)) {
      const ctx = getAudioCtx();
      if (ctx) {
        try { await Promise.race([ctx.resume(), new Promise(r => setTimeout(r, 300))]); } catch (e) { /* no sound */ }
        useAudioClock = ctx.state === 'running';
      }
      if (!state.playing) return; // stopped while waiting
    }
    playT0 = clock() - state.frame / state.fps;
    scheduleSounds();
    const tick = () => {
      if (!state.playing) return;
      let f = Math.floor((clock() - playT0) * state.fps + 1e-6);
      const lo = playLo(), hi = playHi();
      if (f > hi) {
        if (lo === 0 && hi === state.frameCount - 1 && playNextScene()) return;
        if (!state.loop) { state.frame = hi; stopPlay(); return; }
        const loopLen = (hi - lo + 1) / state.fps;
        while (f > hi) {
          playT0 += loopLen;
          f = Math.floor((clock() - playT0) * state.fps + 1e-6);
        }
        scheduleSounds();
      }
      if (f !== state.frame) { state.frame = Math.max(0, f); refresh(); }
      playRaf = requestAnimationFrame(tick);
    };
    refresh();
    playRaf = requestAnimationFrame(tick);
  }
  function stopPlay() {
    if (!state.playing) return;
    state.playing = false;
    cancelAnimationFrame(playRaf);
    stopNodes(playingNodes);
    refresh();
  }
  const togglePlay = () => (state.playing ? stopPlay() : play());

  function goFrame(f) {
    stopPlay();
    state.frame = Math.max(0, Math.min(state.frameCount - 1, f));
    refresh();
    scrubAudio(state.frame);
  }

  // ---------- Files ----------
  // In the desktop app, files are saved where you choose (a Save dialog) instead of Downloads.
  let publishCollect = null; // while publishing or testing: the files made, instead of saving each one
  // In the Android and iOS apps there is no Downloads folder: files go to Documents/Animation on the
  // device, and exports open the share sheet (to send them to Drive, a messenger, another app…).
  const nativeApp = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
  const nativePlugin = name => { const C = window.Capacitor; return (C.Plugins && C.Plugins[name]) || (C.registerPlugin ? C.registerPlugin(name) : null); };
  async function saveOnDevice(blob, name, share) {
    try {
      const data = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1] || ''); r.onerror = rej; r.readAsDataURL(blob); });
      const FS = nativePlugin('Filesystem');
      if (FS.requestPermissions) await FS.requestPermissions().catch(() => {}); // only asks on older Android
      const w = await FS.writeFile({ path: `Animation/${name}`, data, directory: 'DOCUMENTS', recursive: true });
      setStatus(`Saved ${name} in Documents/Animation`);
      if (share) { const Sh = nativePlugin('Share'); if (Sh) await Sh.share({ title: name, files: [w.uri] }).catch(() => {}); }
    } catch (err) { alert('Could not save the file: ' + (err && err.message || err)); }
  }
  function download(blob, name, share) {
    if (publishCollect) { publishCollect.push({ blob, name }); return; }
    const cap = window.FreeFrame && window.FreeFrame.captureDownloads; // the self-test catches files here
    if (cap) { cap(blob, name); return; }
    if (desk) {
      blob.arrayBuffer().then(buf => desk.save(name, buf)).then(r => {
        if (r) setStatus(`Saved ${r.name}`);
      }).catch(err => alert('Could not save the file: ' + err.message));
      return;
    }
    if (nativeApp) { saveOnDevice(blob, name, share); return; }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  // The parts of a saved project that are the same in a .ffa file and in an autosave.
  // While a symbol is being edited, the main timeline is put away in editing.stash.
  const mainState = () => (editing ? editing.stash : state);
  // The first scene's timeline is stored at the top level (so older versions still open it),
  // the others in `scenes`.
  const projectMeta = () => {
    const g = state.guides;
    return {
      app: APP_ID, version: FILE_VERSION,
      width: state.w, height: state.h, background: state.bg, fps: state.fps,
      guides: g && (g.x.length || g.y.length) ? { x: g.x.slice(), y: g.y.slice() } : undefined,
      sceneName: scenes[0].name, scene: sceneIdx,
    };
  };
  // One scene's timeline: celFn and soundFn say how drawings and sound files are stored.
  const serScene = (d, celFn, soundFn) => ({
    frameCount: d.frameCount, frame: d.frame, layer: d.layer,
    camera: d.camera.map(k => ({ ...k })),
    labels: (d.labels || []).map(x => ({ ...x })),
    range: d.range ? { ...d.range } : undefined,
    layers: d.layers.map(l => serLayer(l, celFn, d.layers)),
    sounds: d.sounds.map(soundFn),
  });
  const serScenes = (celFn, soundFn) => {
    const all = scenes.map((sc, i) => ({ name: sc.name, ...serScene(sceneOf(i), celFn, soundFn) }));
    const first = all[0];
    delete first.name;
    return { ...first, scenes: all.length > 1 ? all.slice(1) : undefined };
  };
  const layerMeta = l => ({
    name: l.name, visible: l.visible, locked: l.locked, type: l.type || 'normal', vector: l.vector || undefined,
    tail: l.tail != null ? l.tail : undefined, blanks: l.bk && l.bk.length ? l.bk : undefined,
    color: l.color || undefined, outline: l.outline || undefined, see: l.see || undefined, rowH: l.rowH > 1 ? l.rowH : undefined, masked: l.masked || undefined, textLayer: l.textLayer || undefined,
    ref: l.ref || undefined, refAlpha: l.ref && l.refAlpha != null ? l.refAlpha : undefined,
    tweens: l.tweens.map(t => ({
      shape: t.shape || undefined, hints: t.hints && t.hints.length ? cloneHints(t.hints) : undefined, start: t.start, end: t.end, ease: t.ease, curve: t.curve, from: { ...t.from }, to: { ...t.to },
      mid: (t.mid || []).map(m => ({ ...m })),
    })),
    inst: l.inst ? {
      sym: l.inst.sym.id, start: l.inst.start, end: l.inst.end, first: l.inst.first, mode: l.inst.mode,
      tint: l.inst.tint, tintAmt: l.inst.tintAmt, keys: l.inst.keys.map(k => ({ ...k })),
      pivot: l.inst.pivot ? l.inst.pivot.slice() : undefined, bone: l.inst.bone || undefined, lockRot: l.inst.lockRot || undefined,
      limit: l.inst.limit ? l.inst.limit.slice() : undefined,
      fx: l.inst.fx ? { ...l.inst.fx } : undefined, blend: l.inst.blend || undefined, fxKeys: l.inst.fxKeys || undefined,
      action: l.inst.action ? { ...l.inst.action } : undefined,
      orient: l.inst.orient || undefined, pathRev: l.inst.pathRev || undefined,
      persp: l.inst.persp != null ? l.inst.persp : undefined,
    } : undefined,
    skin: l.skin ? { rest: cloneVec(l.skin.rest), joints: l.skin.joints.map(j => ({ ...j, limit: j.limit ? j.limit.slice() : undefined })), poses: l.skin.poses.map(k => ({ ...k, rot: k.rot.slice() })) } : undefined,
  });
  const soundMeta = s => ({ name: s.name, mime: s.mime, start: s.start, volume: s.volume, muted: s.muted, trimIn: s.trimIn || 0, trimOut: s.trimOut || 0 });
  // A layer with its drawings: celFn turns a drawing into a PNG data URL (file) or Blob promise (autosave).
  // Folders and parents are saved as positions in the same layer list.
  const serLayer = (l, celFn, list) => {
    const d = { ...layerMeta(l), cels: l.cels.map((c, f) => (isHeld(l, f) ? true : c ? celFn(c) : null)) };
    if (l.type === 'folder') d.open = l.open !== false;
    if (l.vector) d.vecs = l.cels.map((c, f) => (isHeld(l, f) || !c || !c.vec ? null : cloneVec(c.vec)));
    if (l.vector && l.cels.some(c => c && c.texts && c.texts.length)) d.texts = l.cels.map((c, f) => (isHeld(l, f) || !c || !c.texts || !c.texts.length ? null : c.texts.map(t => { const o = { ...t }; delete o._editing; return o; })));
    if (l.folder && list.includes(l.folder)) d.folder = list.indexOf(l.folder);
    const p = l.inst && parentOf(l, list);
    if (p) { d.inst.parent = list.indexOf(p); d.inst.base = l.inst.base.slice(); }
    if (l.inst && l.inst.path && list.includes(l.inst.path)) d.inst.path = list.indexOf(l.inst.path);
    return d;
  };
  const serSymbols = celFn => state.symbols.map(s => ({
    id: s.id, name: s.name, type: s.type || undefined, frameCount: symFrames(s), layers: s.layers.map(l => serLayer(l, celFn, s.layers)),
  }));

  // Save: in the desktop app straight to the project's file (Save As asks where);
  // in the browser it downloads animation.ffa. Resolves to true once saved.
  function projectFileData() {
    const png = c => c.toDataURL('image/png');
    return {
      ...projectMeta(),
      ...serScenes(png, s => ({ ...soundMeta(s), data: toBase64(s.bytes) })),
      symbols: serSymbols(png),
    };
  }
  async function saveProject(saveAs = false) {
    const data = projectFileData();
    if (desk) {
      try {
        const r = await desk.save(projectFile ? projectFile.name : 'animation.ffa', JSON.stringify(data), saveAs || !projectFile ? undefined : projectFile.path);
        if (!r) return false; // cancelled
        projectFile = r;
        dirty = false;
        updateTitle();
        setStatus(`Saved ${r.name}`);
        return true;
      } catch (err) {
        alert('Could not save the project: ' + err.message);
        return false;
      }
    }
    download(new Blob([JSON.stringify(data)], { type: 'application/json' }), 'animation.ffa');
    dirty = false;
    updateTitle();
    setStatus('Project saved as animation.ffa (check your Downloads folder)');
  }

  function loadImage(src) {
    return new Promise((res, rej) => {
      const img = new Image();
      img.onload = () => res(img);
      img.onerror = rej;
      img.src = src;
    });
  }

  // Build a project from saved data (a .ffa file or an autosave). Everything is loaded first;
  // the current project is only replaced once that has worked.
  // Drawings may be PNG data URLs (.ffa) or Blobs (autosave); sounds base64 (.ffa) or bytes (autosave).
  let projectToken = Math.random(); // which project is open (changes with every new or opened one)
  async function loadProjectData(data, opt = {}) {
    if (galReady && !galOpening) setGalleryCurrent(null, ''); // opened from somewhere else: not one of My animations (yet)
    if (!data || data.app !== APP_ID || !Array.isArray(data.layers) || !data.layers.length) {
      throw new Error('Not an Animation project file (.ffa)');
    }
    const w = data.width | 0, h = data.height | 0, frameCount = data.frameCount | 0;
    if (!(w > 0 && h > 0 && w <= 8192 && h <= 8192 && frameCount > 0)) throw new Error('The project size is missing or broken');
    let seq = 1;
    const num = (v, d) => (Number.isFinite(+v) ? +v : d);
    const hex = (v, d) => (/^#[0-9a-f]{6}$/i.test(v) ? v : d);
    const parseVec = v => (!Array.isArray(v) ? null : v
      .filter(sh => sh && Array.isArray(sh.pts) && sh.pts.length)
      .map(sh => ({
        pts: sh.pts.filter(q => Array.isArray(q)).map(q => { const r = [num(q[0], 0), num(q[1], 0), Math.max(0, num(q[2], 1))]; if (q.length > 4 && (num(q[3], 0) || num(q[4], 0) || num(q[5], 0) || num(q[6], 0))) { r.push(num(q[3], 0), num(q[4], 0)); if (q.length > 6) r.push(num(q[5], 0), num(q[6], 0)); } return r; }),
        ...(Array.isArray(sh.holes) ? { holes: sh.holes.filter(H => Array.isArray(H) && H.length > 2).slice(0, 200).map(H => H.filter(q => Array.isArray(q)).map(q => { const r = [num(q[0], 0), num(q[1], 0), 1]; if (q.length > 4) { r.push(num(q[3], 0), num(q[4], 0)); if (q.length > 6) r.push(num(q[5], 0), num(q[6], 0)); } return r; })) } : {}),
        color: hex(sh.color, '#000000'), size: Math.max(0, num(sh.size, 4)), alpha: Math.max(0, Math.min(1, num(sh.alpha, 1))),
        closed: !!sh.closed, smooth: !!sh.smooth, line: sh.line !== false, fill: sh.fill ? hex(sh.fill, null) : null,
        fillAlpha: Math.max(0, Math.min(1, num(sh.fillAlpha, 1))),
        ...(LINE_STYLES.includes(sh.style) && sh.style !== 'solid' ? { style: sh.style } : {}),
        ...(['butt', 'square'].includes(sh.cap) ? { cap: sh.cap } : {}),
        ...(['miter', 'bevel'].includes(sh.join) ? { join: sh.join } : {}),
        ...(['swell', 'pinch', 'start', 'end', 'wave'].includes(sh.profile) ? { profile: sh.profile } : {}),
        ...(Number.isInteger(sh.grp) && sh.grp > 0 ? { grp: sh.grp } : {}),
        ...(sh.fill && sh.grad && GRAD_TYPES.includes(sh.grad.type)
          ? { grad: { type: sh.grad.type, to: hex(sh.grad.to, '#000000'), angle: ((num(sh.grad.angle, 0) % 360) + 360) % 360, ...(sh.grad.lock ? { lock: true } : {}), ...(Number.isFinite(sh.grad.cx) && Number.isFinite(sh.grad.cy) ? { cx: sh.grad.cx, cy: sh.grad.cy } : {}), ...(sh.grad.len > 0 ? { len: +sh.grad.len } : {}), ...(Array.isArray(sh.grad.stops) && sh.grad.stops.length >= 2 ? { stops: sh.grad.stops.slice(0, 32).filter(q => Array.isArray(q) && Number.isFinite(+q[0]) && /^#[0-9a-f]{6}$/i.test(q[1])).map(q => [Math.max(0, Math.min(1, +q[0])), q[1]]) } : {}), ...(sh.grad.type === 'bitmap' && typeof sh.grad.img === 'string' && /^data:image\/(png|jpeg|webp|gif);base64,/.test(sh.grad.img) && sh.grad.img.length < 8e6 ? { img: sh.grad.img } : {}) } } : {}),
        ...(Array.isArray(sh.taper) && sh.taper.length === 2 && sh.taper.every(Number.isFinite) && (sh.taper[0] || sh.taper[1])
          ? { taper: sh.taper.map(x => Math.max(0, Math.min(0.5, x))) } : {}),
      }))
      .filter(sh => sh.pts.length));
    function parsePe(pe) {
      if (!pe || typeof pe !== 'object') return undefined;
      const o = {};
      ['x', 'y', 's', 'rot', 'alpha', 'rx', 'ry'].forEach(n => {
        const e = pe[n];
        if (typeof e === 'string' && EASES[e]) o[n] = e;
        else if (Array.isArray(e) && e.length === 4 && e.every(Number.isFinite)) o[n] = [Math.max(0, Math.min(1, e[0])), Math.max(-3, Math.min(4, e[1])), Math.max(0, Math.min(1, e[2])), Math.max(-3, Math.min(4, e[3]))];
      });
      return Object.keys(o).length ? o : undefined;
    }
    function parseAction(a) {
      if (!a || typeof a !== 'object' || !BTN_ACTIONS.includes(a.do)) return undefined;
      const o = { do: a.do };
      if (typeof a.to === 'string' && a.to.trim()) o.to = a.to.trim().slice(0, 120);
      if (typeof a.url === 'string' && /^(https?:\/\/|mailto:)/i.test(a.url.trim())) o.url = a.url.trim().slice(0, 500);
      return o;
    }
    function parseFx(fx) {
      if (!fx || typeof fx !== 'object') return undefined;
      const out = {};
      Object.keys(FX_DEFAULT).forEach(k => {
        const d = FX_DEFAULT[k], v = fx[k];
        if (v === undefined) return;
        if (typeof d === 'boolean') { if (v) out[k] = true; }
        else if (typeof d === 'string') { if (/^#[0-9a-f]{6}$/i.test(v)) out[k] = v; }
        else if (typeof d === 'number' && Number.isFinite(+v)) out[k] = Math.max(-500, Math.min(500, +v));
      });
      return Object.keys(out).length ? out : undefined;
    }
    async function parseLayers(list, frameCount) {
    const layers = [];
    for (const ld of list) {
      const l = {
        id: seq, name: ld.name || `Layer ${seq}`, visible: ld.visible !== false, locked: !!ld.locked,
        type: ['guide', 'mask', 'folder'].includes(ld.type) ? ld.type : 'normal',
        open: ld.open !== false, vector: !!ld.vector,
        ...(Number.isInteger(ld.tail) && ld.tail >= 0 ? { tail: Math.min(ld.tail, frameCount - 1) } : {}),
        ...(Array.isArray(ld.blanks) ? { bk: [...new Set(ld.blanks)].filter(f => Number.isInteger(f) && f > 0 && f < frameCount).sort((a, b) => a - b) } : {}),
        ...(/^#[0-9a-f]{6}$/i.test(ld.color) ? { color: ld.color } : {}),
        ...(ld.outline ? { outline: true } : {}),
        ...(+ld.see >= 5 && +ld.see <= 95 ? { see: Math.round(+ld.see) } : {}),
        ...([2, 3].includes(ld.rowH) ? { rowH: ld.rowH } : {}),
        ...(ld.masked ? { masked: true } : {}),
        ...(ld.textLayer ? { textLayer: true } : {}),
        ...(ld.ref && ld.type === 'guide' ? { ref: true, refAlpha: Math.max(0.05, Math.min(1, Number.isFinite(+ld.refAlpha) ? +ld.refAlpha : 0.5)) } : {}),
        cels: new Array(frameCount).fill(null),
        tweens: (ld.tweens || [])
          .filter(t => t.start >= 0 && t.end > t.start && t.end < frameCount)
          .map(t => ({
            shape: !!t.shape || undefined, start: t.start,
            hints: Array.isArray(t.hints) ? t.hints.filter(h => h && [h.a, h.b].every(q => Array.isArray(q) && q.length === 2 && q.every(Number.isFinite))).slice(0, 26).map(h => ({ a: h.a.slice(), b: h.b.slice() })) : undefined, end: t.end, ease: validEase(t.ease) ? t.ease : 'linear', curve: validCurve(t.curve),
            from: { ...identityT(), ...t.from }, to: { ...identityT(), ...t.to },
            mid: (Array.isArray(t.mid) ? t.mid : [])
              .filter(m => m && m.f > t.start && m.f < t.end)
              .map(m => ({ ...identityT(), ...m, f: m.f, ease: validEase(m.ease) ? m.ease : 'linear', curve: validCurve(m.curve) }))
              .filter((m, i, a) => !a.slice(0, i).some(o => o.f === m.f))
              .sort((a, b) => a.f - b.f),
          })),
      };
      seq++;
      for (let f = 0; f < frameCount; f++) {
        const v = ld.cels && ld.cels[f];
        if (v === true) { l.cels[f] = f > 0 ? l.cels[f - 1] : null; continue; } // holds the drawing before it
        if (!v) continue;
        const c = makeCanvas(w, h);
        const img = typeof v === 'string' ? await loadImage(v) : await createImageBitmap(v);
        c.getContext('2d').drawImage(img, 0, 0);
        if (img.close) img.close();
        if (v instanceof Blob) c._blob = Promise.resolve(v); // already encoded: reuse for autosave
        l.cels[f] = c;
      }
      // vector lines: rebuilt from their saved points (the saved picture is only a fallback)
      if (l.vector && Array.isArray(ld.vecs)) {
        ld.vecs.forEach((v, f) => {
          const c = l.cels[f], shapes = parseVec(v);
          if (!c || !shapes || isHeld(l, f)) return;
          c.vec = shapes;
          const tl = Array.isArray(ld.texts) && Array.isArray(ld.texts[f]) ? ld.texts[f] : null;
          if (tl) c.texts = tl.filter(t => t && typeof t.text === 'string').slice(0, 500).map(t => ({
            x: num(t.x, 0), y: num(t.y, 0), text: t.text.slice(0, 5000), font: typeof t.font === 'string' ? t.font.slice(0, 120) : 'sans-serif',
            size: Math.max(4, Math.min(800, num(t.size, 36))), bold: !!t.bold, italic: !!t.italic, color: hex(t.color, '#000000'), alpha: Math.max(0, Math.min(1, num(t.alpha, 1))),
            align: ['center', 'right'].includes(t.align) ? t.align : 'left', kind: ['dynamic', 'input'].includes(t.kind) ? t.kind : 'static',
            ...(typeof t.name === 'string' && t.name.trim() ? { name: t.name.trim().slice(0, 40) } : {}),
          }));
          const blob = c._blob;
          rasterVec(c);
          c._blob = blob;
        });
      }
      if (l.vector && ld.skin && Array.isArray(ld.skin.joints) && ld.skin.joints.length) {
        const J = ld.skin.joints.slice(0, 200), rest = parseVec(ld.skin.rest);
        const okJ = J.every((j, i) => j && Number.isFinite(j.x) && Number.isFinite(j.y) && (i === 0 ? j.parent === -1 : Number.isInteger(j.parent) && j.parent >= 0 && j.parent < i));
        if (okJ && rest) {
          const poses = (Array.isArray(ld.skin.poses) ? ld.skin.poses : [])
            .filter(k => k && Number.isInteger(k.f) && k.f >= 0 && k.f < frameCount && Number.isFinite(k.x) && Number.isFinite(k.y) && Array.isArray(k.rot))
            .map(k => ({ f: k.f, x: k.x, y: k.y, rot: J.map((_, i) => (Number.isFinite(k.rot[i]) ? k.rot[i] : 0)), ease: EASES[k.ease] ? k.ease : 'inout' }))
            .sort((a, b) => a.f - b.f).filter((k, i, arr) => !i || k.f !== arr[i - 1].f);
          l.skin = { rest, joints: J.map(j => { const o = { x: j.x, y: j.y, parent: j.parent }; if (Array.isArray(j.limit) && j.limit.length === 2 && j.limit.every(Number.isFinite) && j.limit[0] <= j.limit[1]) o.limit = j.limit.slice(); return o; }), poses };
        }
      }
      if (ld.inst && ld.inst.sym != null) {
        const i = ld.inst, end = Math.min(frameCount - 1, num(i.end, frameCount - 1));
        l.inst = {
          symId: i.sym, start: Math.max(0, Math.min(end, i.start | 0)), end, first: Math.max(0, i.first | 0),
          mode: ['loop', 'once', 'single'].includes(i.mode) ? i.mode : 'loop',
          tint: /^#[0-9a-f]{6}$/i.test(i.tint) ? i.tint : '#ffffff', tintAmt: Math.max(0, Math.min(1, num(i.tintAmt, 0))),
          pivot: Array.isArray(i.pivot) && i.pivot.length === 2 && i.pivot.every(Number.isFinite) ? i.pivot.slice() : undefined,
          bone: !!i.bone || undefined, lockRot: !!i.lockRot || undefined,
          limit: Array.isArray(i.limit) && i.limit.length === 2 && i.limit.every(Number.isFinite) && i.limit[0] <= i.limit[1] ? i.limit.slice() : undefined,
          orient: i.orient ? true : undefined, pathRev: i.pathRev ? true : undefined,
          persp: Number.isFinite(+i.persp) && i.persp !== null && i.persp !== undefined ? Math.max(0, Math.min(10000, +i.persp)) : undefined,
          fx: parseFx(i.fx), blend: BLENDS.includes(i.blend) && i.blend !== 'normal' ? i.blend : undefined, fxKeys: i.fxKeys ? true : undefined,
          action: parseAction(i.action),
          keys: (Array.isArray(i.keys) ? i.keys : [])
            .filter(k => k && Number.isInteger(k.f))
            .map(k => ({
              f: k.f, x: num(k.x, w / 2), y: num(k.y, h / 2), s: Math.max(0.01, num(k.s, 1)), rot: num(k.rot, 0),
              alpha: Math.max(0, Math.min(1, num(k.alpha, 1))), ease: EASES[k.ease] ? k.ease : 'inout',
              ...(num(k.rx, 0) ? { rx: num(k.rx, 0) } : {}), ...(num(k.ry, 0) ? { ry: num(k.ry, 0) } : {}),
              ...(parsePe(k.pe) ? { pe: parsePe(k.pe) } : {}),
              ...(k.fx && typeof k.fx === 'object' ? { fx: parseFx(k.fx) || {} } : {}),
              ...(Number.isInteger(k.sf) && k.sf >= 0 ? { sf: k.sf } : {}),
              ...(k.hold ? { hold: true } : {}),
            }))
            .sort((a, b) => a.f - b.f),
        };
      }
      layers.push(l);
    }
    // folders and parents were saved as positions in this list
    list.forEach((ld, i) => {
      const l = layers[i], fo = layers[ld.folder];
      if (Number.isInteger(ld.folder) && fo && fo.type === 'folder' && fo !== l) l.folder = fo;
      const p = ld.inst && Number.isInteger(ld.inst.parent) ? layers[ld.inst.parent] : null;
      const base = ld.inst && Array.isArray(ld.inst.base) && ld.inst.base.length === 6 && ld.inst.base.every(Number.isFinite) ? ld.inst.base : null;
      if (l.inst && p && p !== l && base) { l.inst.parent = p; l.inst.base = base.slice(); }
      const pa = ld.inst && Number.isInteger(ld.inst.path) ? layers[ld.inst.path] : null;
      if (l.inst && pa && pa !== l && pa.vector) l.inst.path = pa;
    });
    return layers;
    }
    const broken = [];
    async function parseSounds(list) {
      const out = [];
      for (const sd of Array.isArray(list) ? list : []) {
        try {
          const bytes = sd.bytes ? sd.bytes.slice(0) : fromBase64(sd.data);
          out.push({
            id: soundSeq++, name: sd.name || 'Sound', mime: sd.mime || 'audio/mpeg', bytes,
            buffer: await decodeAudio(bytes), start: Math.max(0, sd.start | 0),
            volume: Number.isFinite(sd.volume) ? sd.volume : 1, muted: !!sd.muted,
            trimIn: Math.max(0, +sd.trimIn || 0), trimOut: Math.max(0, +sd.trimOut || 0),
          });
        } catch (e) { broken.push(sd.name || 'Sound'); }
      }
      return out;
    }
    // One scene's timeline (the first is at the top level of the file, the others in data.scenes).
    async function parseScene(sd, fc) {
      if (!(fc > 0 && fc <= 100000) || !Array.isArray(sd.layers) || !sd.layers.length) return null;
      const layers = await parseLayers(sd.layers, fc);
      const labels = (Array.isArray(sd.labels) ? sd.labels : [])
        .filter(x => x && Number.isInteger(x.f) && x.f >= 0 && x.f < fc && typeof x.name === 'string' && (x.name.trim() || x.stop))
        .map(x => ({ f: x.f, name: x.name.trim().slice(0, 120), ...(x.stop ? { stop: true } : {}) }))
        .sort((a, b) => a.f - b.f)
        .filter((x, i, a) => !i || a[i - 1].f !== x.f);
      const R = sd.range;
      const range = R && Number.isInteger(R.a) && Number.isInteger(R.b) && R.a >= 0 && R.b >= R.a && R.a < fc ? { a: R.a, b: Math.min(R.b, fc - 1) } : null;
      const camera = (Array.isArray(sd.camera) ? sd.camera : [])
        .filter(k => k && Number.isInteger(k.f) && k.f >= 0 && k.f < fc)
        .map(k => ({ f: k.f, x: num(k.x, 0), y: num(k.y, 0), zoom: Math.max(0.05, num(k.zoom, 1)), rot: num(k.rot, 0), ease: EASES[k.ease] ? k.ease : 'inout' }))
        .sort((a, b) => a.f - b.f)
        .filter((k, i, a) => !i || a[i - 1].f !== k.f);
      return {
        layers, frameCount: fc, labels, range, camera, sounds: await parseSounds(sd.sounds),
        frame: Math.max(0, Math.min(fc - 1, sd.frame | 0)),
        layer: Number.isInteger(sd.layer) ? Math.max(0, Math.min(layers.length - 1, sd.layer)) : layers.length - 1,
        undo: [], redo: [],
      };
    }
    const sceneList = [];
    const first = await parseScene(data, frameCount);
    if (!first) throw new Error('The project has no layers');
    sceneList.push({ name: typeof data.sceneName === 'string' && data.sceneName.trim() ? data.sceneName.trim().slice(0, 80) : 'Scene 1', d: first });
    for (const sd of (Array.isArray(data.scenes) ? data.scenes : []).slice(0, 200)) {
      const d = sd && await parseScene(sd, sd.frameCount | 0);
      if (d) sceneList.push({ name: typeof sd.name === 'string' && sd.name.trim() ? sd.name.trim().slice(0, 80) : `Scene ${sceneList.length + 1}`, d });
    }
    // Symbols, then point every symbol layer at its symbol (a missing one leaves an empty layer).
    const symbols = [];
    for (const sd of Array.isArray(data.symbols) ? data.symbols : []) {
      const fc = Math.max(1, sd.frameCount | 0);
      const sl = Array.isArray(sd.layers) && sd.layers.length ? await parseLayers(sd.layers, fc) : [];
      if (!sl.length) continue;
      symbols.push({ id: sd.id, name: sd.name || 'Symbol', type: sd.type === 'clip' || sd.type === 'button' ? sd.type : undefined, layers: sl, frameCount: fc });
    }
    const byId = new Map(symbols.map(s => [s.id, s]));
    for (const l of [].concat(...sceneList.map(x => x.d.layers), ...symbols.map(s => s.layers))) {
      if (!l.inst) continue;
      const sym = byId.get(l.inst.symId);
      delete l.inst.symId;
      if (sym) l.inst.sym = sym; else delete l.inst;
    }
    let maxId = 0;
    symbols.forEach((s, i) => { s.id = i + 1; maxId = i + 1; }); // fresh ids, kept by object
    if (opt.parseOnly) return { scenes: sceneList, symbols, w, h, broken };

    projectToken = Math.random();
    stopPlay();
    state.w = w; state.h = h; state.bg = data.background || '#ffffff';
    state.fps = Math.max(1, Math.min(60, data.fps | 0 || 12));
    setupCanvases();
    layerSeq = seq;
    editing = null; $('symBar').hidden = true;
    state.symbols = symbols; symSeq = maxId + 1;
    const gd = data.guides, okList = a => (Array.isArray(a) ? a.filter(Number.isFinite).slice(0, 200) : []);
    state.guides = { x: okList(gd && gd.x), y: okList(gd && gd.y) };
    const cur = Number.isInteger(data.scene) ? Math.max(0, Math.min(sceneList.length - 1, data.scene)) : 0;
    scenes = sceneList.map((x, i) => ({ name: x.name, data: i === cur ? null : x.d }));
    sceneIdx = cur;
    loadScene(sceneList[cur].d);
    $('fps').value = state.fps;
    zoomFit();
    refresh();
    return { broken };
  }

  // file: a File (browser), or { name, path, text } from the desktop app.
  async function openProject(file) {
    try {
      const { broken } = await loadProjectData(JSON.parse(file.text instanceof Function ? await file.text() : file.text));
      projectFile = file.path ? { name: file.name, path: file.path } : null;
      dirty = false;
      updateTitle();
      noteChange(); // autosave now holds the opened project
      if (broken.length) alert(`These sounds could not be loaded and were skipped: ${broken.join(', ')}`);
      setStatus(`Opened ${file.name}`);
    } catch (err) {
      alert('Could not open this file: ' + err.message);
    }
  }

  // ---------- Autosave ----------
  // The project on screen is kept in the browser's IndexedDB storage: 2 s after you stop changing
  // things (at least every 20 s while you keep working), and when the tab is hidden or closed.
  // On the next start the app offers to bring it back.
  const AUTOSAVE_DB = 'freeframe', AUTOSAVE_STORE = 'autosave', AUTOSAVE_KEY = 'current';
  let autosaveDelay = 2000; // Preferences
  let changeSeq = 0, savedSeq = 0, autosaveOn = false, autosaveTimer = 0, pendingSince = 0, autosaving = false;
  let dbPromise = null, autosaveErrorShown = false;
  // Set just before the app reloads itself into a new version (see "Updates while the app is open"):
  // the autosaved work then comes back quietly, at the same frame and layer.
  const UPDATED_KEY = 'freeframe-updated';
  let updatedReload = null;
  try { updatedReload = JSON.parse(sessionStorage.getItem(UPDATED_KEY) || 'null'); sessionStorage.removeItem(UPDATED_KEY); } catch (e) { /* no storage */ }

  function markDirty() { dirty = true; noteChange(); }

  function noteChange() {
    dataSeq++;
    changeSeq++;
    if (!autosaveOn) return;
    const now = Date.now();
    if (!pendingSince) pendingSince = now;
    clearTimeout(autosaveTimer);
    autosaveTimer = setTimeout(autosaveNow, Math.max(0, Math.min(autosaveDelay, pendingSince + Math.max(20000, autosaveDelay * 4) - now)));
    showAutosave('pending');
  }

  function openDb() {
    if (!dbPromise) {
      dbPromise = new Promise((res, rej) => {
        if (!window.indexedDB) { rej(new Error('This browser has no storage for autosave')); return; }
        const r = indexedDB.open(AUTOSAVE_DB, 1);
        r.onupgradeneeded = () => r.result.createObjectStore(AUTOSAVE_STORE);
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error || new Error('Storage is not available'));
        r.onblocked = () => rej(new Error('Storage is busy in another tab'));
      });
      dbPromise.catch(() => { dbPromise = null; });
    }
    return dbPromise;
  }
  async function dbRun(mode, fn) {
    const db = await openDb();
    return new Promise((res, rej) => {
      const tx = db.transaction(AUTOSAVE_STORE, mode);
      const req = fn(tx.objectStore(AUTOSAVE_STORE));
      tx.oncomplete = () => res(req ? req.result : undefined);
      tx.onerror = () => rej(tx.error || new Error('Storage error'));
      tx.onabort = () => rej(tx.error || new Error('Storage error'));
    });
  }
  const readAutosave = () => dbRun('readonly', st => st.get(AUTOSAVE_KEY));
  const writeAutosave = rec => dbRun('readwrite', st => st.put(rec, AUTOSAVE_KEY));
  const clearAutosave = () => dbRun('readwrite', st => st.delete(AUTOSAVE_KEY));

  // ---------- My animations: every project kept on the device (Simple mode's home screen) ----------
  // Stored in the same database as the autosave: 'meta:<id>' (name, time, picture) and 'proj:<id>' (the project).
  var galleryId = null, galleryName = '', galOpening = false, galReady = false;
  function setGalleryCurrent(id, name) {
    galleryId = id; galleryName = name || '';
    try { localStorage.setItem('freeframe-gallery-current', JSON.stringify(id ? { id, name: galleryName } : null)); } catch (err) { /* private browsing */ }
  }
  try { const g = JSON.parse(localStorage.getItem('freeframe-gallery-current') || 'null'); if (g && g.id) { galleryId = g.id; galleryName = g.name || ''; } } catch (err) { /* none */ }
  const galList = () => dbRun('readonly', st => st.getAll(IDBKeyRange.bound('meta:', 'meta:\uffff')));
  const galRead = id => dbRun('readonly', st => st.get('proj:' + id));
  const galMeta = id => dbRun('readonly', st => st.get('meta:' + id));
  const galDelete = id => dbRun('readwrite', st => { st.delete('proj:' + id); return st.delete('meta:' + id); });
  function projectThumb() {
    const W = 320, H = Math.max(1, Math.round(W * state.h / state.w)), c = makeCanvas(W, H), g = c.getContext('2d');
    g.fillStyle = state.bg; g.fillRect(0, 0, W, H); g.setTransform(W / state.w, 0, 0, H / state.h, 0, 0);
    try { drawFrameLayers(g, 0, {}); } catch (err) { /* a picture still loading */ }
    return c.toDataURL('image/jpeg', 0.82);
  }
  async function galWrite(id, name, data) {
    const meta = { id, name, savedAt: Date.now(), thumb: projectThumb(), frames: state.frameCount, w: state.w, h: state.h, fps: state.fps };
    await dbRun('readwrite', st => { st.put({ data }, 'proj:' + id); return st.put(meta, 'meta:' + id); });
  }
  const hasWork = () => state.frameCount > 1 || state.sounds.length || state.layers.some(l => l.inst || (l.cels || []).some(c => c && (c.vec ? c.vec.length || (c.texts || []).length : contentBox(c))));
  const newGalleryId = () => 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  async function galNextName() { const all = await galList().catch(() => []); for (let n = all.length + 1; ; n++) { const nm = `Animation ${n}`; if (!all.some(m => m.name === nm)) return nm; } }
  // keep what's on screen in My animations (a new entry if it isn't one yet and has something in it)
  async function galKeepCurrent() {
    if (!galleryId) { if (!hasWork()) return; setGalleryCurrent(newGalleryId(), await galNextName()); }
    await galWrite(galleryId, galleryName, await autosaveData());
  }
  // A simple layout is wanted: chosen before, or a phone, or the Android and iOS apps (not in the self-test)
  function simpleWanted() {
    let saved = null; try { saved = localStorage.getItem('freeframe-simple'); } catch (err) { /* private browsing */ }
    if (saved != null) return saved === '1';
    if (/[?&]selftest\b/.test(location.search)) return false;
    const phone = window.matchMedia && window.matchMedia('(max-width: 900px)').matches;
    return phone || !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
  }

  // PNG of a drawing, encoded once and reused until the drawing changes (applyCel clears it).
  function celBlob(c) {
    if (!c._blob) {
      const p = new Promise((res, rej) => c.toBlob(b => (b ? res(b) : rej(new Error('Could not encode a drawing'))), 'image/png'));
      p.catch(() => { if (c._blob === p) c._blob = null; }); // try again next time
      c._blob = p;
    }
    return c._blob;
  }

  async function autosaveData() {
    // Everything is read right now (toBlob takes its picture of each drawing immediately),
    // so the saved copy is one consistent moment even though encoding finishes later.
    const meta = projectMeta();
    const sc = serScenes(celBlob, s => ({ ...soundMeta(s), bytes: s.bytes }));
    const symbols = serSymbols(celBlob);
    const every = sc.layers.concat(...(sc.scenes || []).map(x => x.layers), ...symbols.map(s => s.layers));
    for (const l of every) l.cels = await Promise.all(l.cels);
    return { ...meta, ...sc, symbols };
  }

  async function autosaveNow() {
    clearTimeout(autosaveTimer);
    if (!autosaveOn || autosaving || changeSeq === savedSeq) return;
    if (busy()) { autosaveTimer = setTimeout(autosaveNow, 1000); return; } // mid-stroke: wait
    autosaving = true;
    const seq = changeSeq;
    showAutosave('saving');
    try {
      const data = await autosaveData();
      await writeAutosave({ savedAt: Date.now(), data });
      if (galleryId) await galWrite(galleryId, galleryName, data); // and in My animations
      savedSeq = seq;
      pendingSince = changeSeq === seq ? 0 : Date.now();
      showAutosave(changeSeq === seq ? 'saved' : 'pending');
      autosaveErrorShown = false;
    } catch (err) {
      showAutosave('error', err);
      if (!autosaveErrorShown) {
        autosaveErrorShown = true;
        setStatus('Autosave failed: ' + (err && err.message ? err.message : err) + '. Use Save to keep your work.');
      }
    } finally {
      autosaving = false;
      if (changeSeq !== savedSeq) autosaveTimer = setTimeout(autosaveNow, 2000);
    }
  }

  function showAutosave(kind, err) {
    const el = $('autosaveState');
    el.className = 'autosave ' + kind;
    const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    el.textContent = {
      idle: 'Autosave on', pending: 'Unsaved changes…', saving: 'Autosaving…', saved: `Autosaved ${time}`,
      error: 'Autosave failed', off: 'Autosave off', other: 'Autosave is on in another tab',
    }[kind] || '';
    el.title = kind === 'error' ? String(err && err.message ? err.message : err)
      : kind === 'other' ? 'This project is open in another tab, which does the autosaving. Use Save here to keep work from this tab.'
      : kind === 'off' ? 'This browser does not allow storage, so work is only kept when you use Save.'
      : 'Your work is kept in this browser automatically. Use Save to keep a file you can move or back up.';
  }

  function timeAgo(t) {
    const s = Math.round((Date.now() - t) / 1000);
    if (s < 60) return 'just now';
    if (s < 3600) return `${Math.round(s / 60)} min ago`;
    if (s < 86400) return `${Math.round(s / 3600)} h ago`;
    return new Date(t).toLocaleString();
  }

  // Only one tab autosaves at a time, so two open tabs can't overwrite each other's work.
  function claimAutosaveTab() {
    if (!navigator.locks || !navigator.locks.request) return Promise.resolve(true);
    return new Promise(res => {
      navigator.locks.request('freeframe-autosave', { ifAvailable: true }, lock => {
        res(!!lock);
        return lock ? new Promise(() => {}) : undefined; // hold it until the tab closes
      }).catch(() => res(true));
    });
  }

  function askRestore(info) {
    return new Promise(res => {
      const dlg = $('restoreDialog'), form = dlg.querySelector('form');
      $('restoreInfo').textContent = info;
      const noEscape = e => e.preventDefault();
      const onSubmit = e => {
        e.preventDefault();
        form.removeEventListener('submit', onSubmit);
        dlg.removeEventListener('cancel', noEscape);
        dlg.close();
        res(!e.submitter || e.submitter.value === 'ok');
      };
      form.addEventListener('submit', onSubmit);
      dlg.addEventListener('cancel', noEscape);
      dlg.showModal();
    });
  }

  async function startAutosave() {
    if (!(await claimAutosaveTab())) { showAutosave('other'); return; }
    let rec;
    try { rec = await readAutosave(); } catch (err) { showAutosave('off'); return; }
    const d = rec && rec.data;
    const hasWork = d && Array.isArray(d.layers) &&
      (d.frameCount > 1 || (d.sounds && d.sounds.length) || d.layers.some(l => (l.cels || []).some(Boolean)));
    if (hasWork && (simpleWanted() || updatedReload)) { // the simple layout, or back from an update: bring the work back quietly; it is (or becomes) one of My animations
      try { galOpening = true; await loadProjectData(d); } catch (err) { /* left in storage */ } finally { galOpening = false; }
      dirty = !!(updatedReload && updatedReload.dirty);
      if (updatedReload) {
        const fr = updatedReload.frame | 0, ly = updatedReload.layer | 0;
        if (fr >= 0 && fr < state.frameCount) state.frame = fr;
        if (ly >= 0 && ly < state.layers.length) state.layer = ly;
        refresh();
      }
      updateTitle();
    } else if (hasWork) {
      const n = (k, word) => `${k} ${word}${k === 1 ? '' : 's'}`;
      const info = `Autosaved ${timeAgo(rec.savedAt)}: ${n(d.frameCount, 'frame')}, ${n(d.layers.length, 'layer')}` +
        (d.sounds && d.sounds.length ? `, ${n(d.sounds.length, 'sound')}` : '') + '.';
      if (await askRestore(info)) {
        try {
          const { broken } = await loadProjectData(d);
          dirty = true; // not saved to a file yet
          updateTitle();
          if (broken.length) alert(`These sounds could not be restored: ${broken.join(', ')}`);
          setStatus('Restored your autosaved work. Use Save to keep it as a file too.');
        } catch (err) {
          alert('Could not restore the autosaved work: ' + err.message +
            '\nIt has been kept in storage. Make any change to replace it with the current project.');
        }
      } else {
        try { await clearAutosave(); } catch (e) { /* nothing to remove */ }
      }
    }
    savedSeq = changeSeq; // what's stored now matches the screen (or there's nothing worth storing)
    autosaveOn = true;
    galReady = true;
    showAutosave('idle');
    if (simpleWanted() && !updatedReload) setTimeout(() => { if (simpleOn) showHome(); }, 50);
    if (updatedReload) toast('The app was updated to the newest version');
  }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'hidden') return;
    if (sel) dropSelection(); // so the autosave has the finished drawing
    autosaveNow();
  });
  window.addEventListener('pagehide', () => autosaveNow());

  // A plain ZIP file (no compression: PNGs are compressed already).
  const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c >>> 0;
    }
    return t;
  })();
  function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 255] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }
  function makeZip(files) { // files: [{ name, data: Uint8Array }]
    const enc = new TextEncoder(), parts = [], central = [];
    let offset = 0;
    const now = new Date();
    const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
    const dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
    for (const f of files) {
      const name = enc.encode(f.name), crc = crc32(f.data), size = f.data.length;
      const local = new DataView(new ArrayBuffer(30));
      local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true); local.setUint16(6, 0x0800, true);
      local.setUint16(8, 0, true); local.setUint16(10, dosTime, true); local.setUint16(12, dosDate, true);
      local.setUint32(14, crc, true); local.setUint32(18, size, true); local.setUint32(22, size, true);
      local.setUint16(26, name.length, true); local.setUint16(28, 0, true);
      parts.push(local, name, f.data);
      const cen = new DataView(new ArrayBuffer(46));
      cen.setUint32(0, 0x02014b50, true); cen.setUint16(4, 20, true); cen.setUint16(6, 20, true);
      cen.setUint16(8, 0x0800, true); cen.setUint16(10, 0, true); cen.setUint16(12, dosTime, true);
      cen.setUint16(14, dosDate, true); cen.setUint32(16, crc, true); cen.setUint32(20, size, true);
      cen.setUint32(24, size, true); cen.setUint16(28, name.length, true);
      cen.setUint32(42, offset, true);
      central.push(cen, name);
      offset += 30 + name.length + size;
    }
    const cenSize = central.reduce((s, p) => s + p.byteLength, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
    end.setUint32(12, cenSize, true); end.setUint32(16, offset, true);
    return new Blob([...parts, ...central, end], { type: 'application/zip' });
  }

  // ---------- Export ----------
  // One dialog for every format. The format, size, quality and so on are remembered.
  const EXPORT_KEY = 'freeframe-export';
  const EXPORT_DEFAULT = { format: 'video', size: '1', width: 1920, bg: 'color', trim: false, quality: 'high', codec: 'auto', mbps: '', repeat: '1', loop: true };
  let exportSet = { ...EXPORT_DEFAULT };
  try { Object.assign(exportSet, JSON.parse(localStorage.getItem(EXPORT_KEY) || '{}')); } catch (e) { /* defaults */ }
  const EX_QUALITY = { normal: { bpp: 0.08, q: 0.8 }, high: { bpp: 0.16, q: 0.92 }, best: { bpp: 0.32, q: 1 } };
  const EX_ANIM = ['video', 'gif', 'webp', 'apng', 'html', 'svg', 'lottie'];
  const pause0 = () => new Promise(r => setTimeout(r, 0));
  const toBlobP = (c, type, q) => new Promise(res => c.toBlob(res, type, q));
  const blobBytes = async b => new Uint8Array(await b.arrayBuffer());
  const pad = (n, w = 4) => String(n).padStart(w, '0');
  let webpOk = null; // can this browser write WebP pictures?
  const canWebp = () => webpOk != null ? webpOk : (webpOk = makeCanvas(2, 2).toDataURL('image/webp').startsWith('data:image/webp'));

  function fillExportWhat() {
    const sel = $('exWhat'), prev = sel.value;
    sel.innerHTML = '';
    const opt = (parent, value, text) => { const o = document.createElement('option'); o.value = value; o.textContent = text; parent.appendChild(o); };
    opt(sel, 'all', scenes.length > 1 ? `The whole animation (all ${scenes.length} scenes)` : 'The whole animation');
    if (scenes.length > 1) {
      const g = document.createElement('optgroup'); g.label = 'One scene';
      scenes.forEach((x, i) => opt(g, 'scene:' + i, `${i + 1}. ${x.name}`));
      sel.appendChild(g);
    }
    const layers = state.layers.map((l, i) => ({ l, i })).filter(({ l }) => l.type === 'normal').reverse();
    if (layers.length > 1) {
      const g = document.createElement('optgroup'); g.label = 'One layer (with the camera)';
      layers.forEach(({ l, i }) => opt(g, 'layer:' + i, l.name));
      sel.appendChild(g);
    }
    if (state.symbols.length) {
      const g = document.createElement('optgroup'); g.label = 'One symbol (its own timeline)';
      state.symbols.forEach(sy => opt(g, 'sym:' + sy.id, sy.name));
      sel.appendChild(g);
    }
    sel.value = [...sel.options].some(o => o.value === prev) ? prev : 'all';
  }
  function readExportForm() {
    Object.assign(exportSet, {
      format: $('exFormat').value, size: $('exSize').value, width: Math.round(+$('exWidth').value) || exportSet.width,
      bg: $('exBg').value, trim: $('exTrim').checked, quality: $('exQuality').value, codec: $('exCodec').value,
      mbps: $('exMbps').value, repeat: $('exRepeat').value, loop: $('exLoop').checked,
    });
    try { localStorage.setItem(EXPORT_KEY, JSON.stringify(exportSet)); } catch (e) { /* private mode */ }
  }
  // What to export and how, from the dialog: frame range, size, background…
  function exportPlan() {
    const S = exportSet, fmt = S.format, what = $('exWhat').value;
    const sym = what.startsWith('sym:') ? state.symbols.find(x => String(x.id) === what.slice(4)) || null : null;
    const layer = what.startsWith('layer:') ? state.layers[+what.slice(6)] || null : null;
    // The timelines to play one after another: every scene, one scene, or just the one on screen.
    const sceneIds = sym ? [] : layer ? [sceneIdx] : what.startsWith('scene:') ? [Math.max(0, Math.min(scenes.length - 1, +what.slice(6)))] : scenes.map((x, i) => i);
    let offset = 0;
    const parts = sceneIds.map(i => { const d = sceneOf(i), p = { i, d, offset, n: d.frameCount }; offset += d.frameCount; return p; });
    const tracks = [].concat(...parts.map(p => p.d.sounds.map(snd => ({ s: snd, start: p.offset + snd.start, end: p.offset + p.n }))));
    const scenePart = what.startsWith('scene:') && parts[0] ? scenes[parts[0].i] : null;
    const total = sym ? Math.max(1, symFrames(sym)) : offset;
    const clampF = (v, lo, def) => { const n = Math.round(+v); return Number.isFinite(n) && n >= 1 ? Math.max(lo, Math.min(total, n)) : def; };
    let from, to;
    if (fmt === 'png') from = to = clampF($('exFrame').value, 1, 1) - 1;
    else { from = clampF($('exFrom').value, 1, 1) - 1; to = clampF($('exTo').value, from + 1, total) - 1; }
    const nameOf = x => x.name.replace(/[\\/:*?"<>|]+/g, '').trim().replace(/\s+/g, '-') || 'part';
    const stem = projectFile ? projectFile.name.replace(/\.ffa$/i, '') : 'animation';
    const P = {
      fmt, sym, layer, total, from, to, n: to - from + 1,
      transparent: fmt !== 'video' && S.bg === 'transparent', trim: S.trim,
      quality: EX_QUALITY[S.quality] || EX_QUALITY.high, loop: S.loop, repeat: Math.max(1, +S.repeat || 1),
      base: stem + (sym ? '-' + nameOf(sym) : layer ? '-' + nameOf(layer) : scenePart ? '-' + nameOf(scenePart) : ''),
      ox: 0, oy: 0, cw: state.w, ch: state.h, parts, tracks,
      here: (parts.find(p => p.i === sceneIdx) || { offset: 0 }).offset + state.frame,
    };
    sizePlan(P);
    return P;
  }
  function sizePlan(P) {
    const S = exportSet;
    let scale = S.size === 'w' ? (+S.width || P.cw) / P.cw : (+S.size || 1);
    const max = P.fmt === 'video' ? 4096 : 8192;
    P.fitted = scale > Math.min(max / P.cw, max / P.ch);
    scale = Math.max(0.01, Math.min(scale, max / P.cw, max / P.ch));
    P.scale = scale;
    P.w = Math.max(1, Math.round(P.cw * scale));
    P.h = Math.max(1, Math.round(P.ch * scale));
  }
  // Draw frame f of what is being exported onto ctx (sized P.w × P.h).
  // Work canvases follow an enlarged export, up to 8192 pixels wide or tall.
  const exportRes = P => (P.scale > 1 ? Math.max(1, Math.min(P.scale, 8192 / state.w, 8192 / state.h)) : 1);
  function exportDraw(ctx, f, P) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    if (!P.transparent) { ctx.fillStyle = state.bg; ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height); }
    ctx.setTransform(P.scale, 0, 0, P.scale, -P.ox * P.scale, -P.oy * P.scale);
    const opts = { sharp: P.scale > 1 };
    bufRes = exportRes(P); drawScale = P.scale;
    try {
      if (P.sym) drawFrameLayers(ctx, f, opts, P.sym.layers);
      else if (P.layer) drawScene(ctx, f, { ...opts, only: P.layer });
      else {
        const part = P.parts.find(p => f >= p.offset && f < p.offset + p.n) || P.parts[P.parts.length - 1];
        drawScene(ctx, Math.min(part.n - 1, f - part.offset), opts, part.i === sceneIdx ? null : part.d);
      }
    } finally { bufRes = 1; drawScale = 1; }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }
  const exportProgress = (what, i, n) => { $('status').textContent = `Exporting ${what}… ${i}/${n}`; };
  // The smallest box holding every drawn pixel over the frames being exported (canvas pixels).
  async function exportBounds(P) {
    const c = makeCanvas(), ctx = c.getContext('2d', { willReadFrequently: true });
    const Q = { ...P, scale: 1, ox: 0, oy: 0, transparent: true };
    const W = state.w, H = state.h;
    let x0 = W, y0 = H, x1 = -1, y1 = -1;
    for (let i = 0; i < P.n; i++) {
      exportDraw(ctx, P.from + i, Q);
      const px = new Uint32Array(ctx.getImageData(0, 0, W, H).data.buffer);
      for (let y = 0; y < H; y++) {
        const row = y * W;
        let first = -1, last = -1;
        for (let x = 0; x < W; x++) if (px[row + x] >>> 24) { first = x; break; }
        if (first < 0) continue;
        for (let x = W - 1; x >= first; x--) if (px[row + x] >>> 24) { last = x; break; }
        if (first < x0) x0 = first;
        if (last > x1) x1 = last;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
      exportProgress('(finding the drawing)', i + 1, P.n);
      if (i % 4 === 3) await pause0();
    }
    if (x1 < 0) return null;
    x0 = Math.max(0, x0 - 1); y0 = Math.max(0, y0 - 1);
    x1 = Math.min(W - 1, x1 + 1); y1 = Math.min(H - 1, y1 + 1);
    return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  }
  // Render every frame; frames identical to the one before are joined into one longer frame.
  // encode(canvas, imageData) turns a frame into what the format stores. Each run gets .ms.
  async function collectRuns(P, encode, label) {
    const c = makeCanvas(P.w, P.h), ctx = c.getContext('2d', { willReadFrequently: true });
    const runs = [];
    let prev = null;
    for (let i = 0; i < P.n; i++) {
      exportDraw(ctx, P.from + i, P);
      const img = ctx.getImageData(0, 0, P.w, P.h), cur = new Uint32Array(img.data.buffer);
      let same = !!prev && prev.length === cur.length;
      if (same) for (let k = 0; k < cur.length; k++) if (cur[k] !== prev[k]) { same = false; break; }
      if (same) runs[runs.length - 1].count++;
      else runs.push({ start: i, count: 1, item: await encode(c, img) });
      prev = cur;
      exportProgress(label, i + 1, P.n);
      if (i % 4 === 3) await pause0();
    }
    const at = i => Math.round(i * 1000 / state.fps);
    runs.forEach(r => { r.ms = at(r.start + r.count) - at(r.start); });
    return runs;
  }
  const sizeText = n => n >= 1048576 ? (n / 1048576).toFixed(2) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
  function exported(blob, name, what) {
    download(blob, name, true);
    setStatus(`Exported ${name} (${what ? what + ', ' : ''}${sizeText(blob.size)})`);
  }

  // ----- PNG chunks, for APNG -----
  function pngChunks(bytes) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), out = [];
    for (let p = 8; p + 8 <= bytes.length;) {
      const len = dv.getUint32(p);
      out.push({ type: String.fromCharCode(...bytes.subarray(p + 4, p + 8)), data: bytes.subarray(p + 8, p + 8 + len) });
      p += 12 + len;
    }
    return out;
  }
  function pngChunk(type, data) {
    const b = new Uint8Array(12 + data.length), dv = new DataView(b.buffer);
    dv.setUint32(0, data.length);
    for (let i = 0; i < 4; i++) b[4 + i] = type.charCodeAt(i);
    b.set(data, 8);
    dv.setUint32(8 + data.length, crc32(b.subarray(4, 8 + data.length)));
    return b;
  }
  function buildApng(runs, w, h, loop) {
    const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])];
    const first = pngChunks(runs[0].item);
    const ihdr = first.find(c => c.type === 'IHDR').data;
    parts.push(pngChunk('IHDR', ihdr));
    const actl = new DataView(new ArrayBuffer(8));
    actl.setUint32(0, runs.length); actl.setUint32(4, loop ? 0 : 1);
    parts.push(pngChunk('acTL', new Uint8Array(actl.buffer)));
    let seq = 0;
    runs.forEach((r, i) => {
      const chunks = i ? pngChunks(r.item) : first;
      const hd = chunks.find(c => c.type === 'IHDR').data;
      if (hd.join() !== ihdr.join()) throw new Error('The PNG pictures came out in different formats. Try a transparent or a coloured background.');
      const fc = new DataView(new ArrayBuffer(26));
      fc.setUint32(0, seq++); fc.setUint32(4, w); fc.setUint32(8, h); fc.setUint32(12, 0); fc.setUint32(16, 0);
      fc.setUint16(20, Math.min(65535, r.ms)); fc.setUint16(22, 1000); fc.setUint8(24, 0); fc.setUint8(25, 0); // replace the whole picture
      parts.push(pngChunk('fcTL', new Uint8Array(fc.buffer)));
      chunks.filter(c => c.type === 'IDAT').forEach(c => {
        if (!i) { parts.push(pngChunk('IDAT', c.data)); return; }
        const d = new Uint8Array(4 + c.data.length);
        new DataView(d.buffer).setUint32(0, seq++);
        d.set(c.data, 4);
        parts.push(pngChunk('fdAT', d));
      });
    });
    parts.push(pngChunk('IEND', new Uint8Array(0)));
    return new Blob(parts, { type: 'image/apng' });
  }

  // ----- WebP chunks, for animated WebP -----
  const fourcc = (b, p) => String.fromCharCode(b[p], b[p + 1], b[p + 2], b[p + 3]);
  function webpChunks(bytes) {
    const out = [];
    if (fourcc(bytes, 0) !== 'RIFF' || fourcc(bytes, 8) !== 'WEBP') throw new Error('This browser did not make a WebP picture.');
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    for (let p = 12; p + 8 <= bytes.length;) {
      const size = dv.getUint32(p + 4, true);
      out.push({ type: fourcc(bytes, p), raw: bytes.subarray(p, p + 8 + size + (size & 1)) });
      p += 8 + size + (size & 1);
    }
    return out;
  }
  function riffChunk(type, payload) {
    const n = payload.length, b = new Uint8Array(8 + n + (n & 1));
    for (let i = 0; i < 4; i++) b[i] = type.charCodeAt(i);
    new DataView(b.buffer).setUint32(4, n, true);
    b.set(payload, 8);
    return b;
  }
  const u24 = (b, p, v) => { b[p] = v & 255; b[p + 1] = (v >> 8) & 255; b[p + 2] = (v >> 16) & 255; };
  function buildWebp(runs, w, h, loop, alpha) {
    const vp8x = new Uint8Array(10);
    vp8x[0] = 0x02 | (alpha ? 0x10 : 0); // animation (+ alpha)
    u24(vp8x, 4, w - 1); u24(vp8x, 7, h - 1);
    const anim = new Uint8Array(6); // background colour 0 (clear), loop count
    anim[4] = loop ? 0 : 1;
    const chunks = [riffChunk('VP8X', vp8x), riffChunk('ANIM', anim)];
    for (const r of runs) {
      const inner = webpChunks(r.item).filter(c => c.type === 'ALPH' || c.type === 'VP8 ' || c.type === 'VP8L');
      const len = inner.reduce((t, c) => t + c.raw.length, 0);
      const pl = new Uint8Array(16 + len);
      u24(pl, 6, w - 1); u24(pl, 9, h - 1); u24(pl, 12, Math.min(0xffffff, r.ms));
      pl[15] = 0x02; // don't blend with the frame before: replace it
      let p = 16;
      for (const c of inner) { pl.set(c.raw, p); p += c.raw.length; }
      chunks.push(riffChunk('ANMF', pl));
    }
    const body = chunks.reduce((t, c) => t + c.length, 0);
    const head = new Uint8Array(12);
    head.set([82, 73, 70, 70]); new DataView(head.buffer).setUint32(4, 4 + body, true); head.set([87, 69, 66, 80], 8);
    return new Blob([head, ...chunks], { type: 'image/webp' });
  }

  // ----- Sound as a WAV file, for the web page -----
  function wavBytes(buf) {
    const ch = buf.numberOfChannels, n = buf.length, sr = buf.sampleRate;
    const dv = new DataView(new ArrayBuffer(44 + n * ch * 2));
    const str = (p, t) => { for (let i = 0; i < t.length; i++) dv.setUint8(p + i, t.charCodeAt(i)); };
    str(0, 'RIFF'); dv.setUint32(4, 36 + n * ch * 2, true); str(8, 'WAVE');
    str(12, 'fmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, ch, true);
    dv.setUint32(24, sr, true); dv.setUint32(28, sr * ch * 2, true); dv.setUint16(32, ch * 2, true); dv.setUint16(34, 16, true);
    str(36, 'data'); dv.setUint32(40, n * ch * 2, true);
    const data = []; for (let c = 0; c < ch; c++) data.push(buf.getChannelData(c));
    let p = 44;
    for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) {
      const v = Math.max(-1, Math.min(1, data[c][i]));
      dv.setInt16(p, v < 0 ? v * 0x8000 : v * 0x7fff, true); p += 2;
    }
    return new Uint8Array(dv.buffer);
  }
  // A small, self-contained page that plays the frames (and the sound), with click to pause.
  function htmlPage(title, A, bg) {
    const data = JSON.stringify(A).replace(/</g, '\\u003c');
    return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escHtml(title)}</title>
<style>
html,body{margin:0;height:100%}
body{display:flex;align-items:center;justify-content:center;background:${bg}}
canvas{max-width:100vw;max-height:100vh;cursor:pointer;display:block}
#play{position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);width:72px;height:72px;border-radius:50%;border:0;background:rgba(0,0,0,.6);color:#fff;font-size:30px;cursor:pointer}
#play[hidden]{display:none}
</style></head><body>
<canvas id="c" width="${A.w}" height="${A.h}" role="img" aria-label="${escHtml(title)}"></canvas>
<button id="play" aria-label="Play" hidden>&#9654;</button>
<script>
// Made with Animation. Click or press Space to pause and play.
(function () {
  var A = ${data};
  var c = document.getElementById('c'), x = c.getContext('2d'), btn = document.getElementById('play');
  var starts = [], total = 0;
  A.frames.forEach(function (f) { starts.push(total); total += f[1]; });
  var au = A.sound ? new Audio(A.sound) : null;
  var playing = false, t0 = 0, pos = 0, shown = -1;
  var imgs = A.images.map(function (src) { var i = new Image(); i.src = src; return i; });
  function frameAt(ms) { var lo = 0, hi = starts.length - 1; while (lo < hi) { var m = (lo + hi + 1) >> 1; if (starts[m] <= ms) lo = m; else hi = m - 1; } return lo; }
  function draw(i) { if (i === shown) return; shown = i; x.clearRect(0, 0, c.width, c.height); x.drawImage(imgs[A.frames[i][0]], 0, 0); }
  function tick(now) {
    if (!playing) return;
    var ms = now - t0;
    if (ms >= total) {
      if (A.loop) { ms = ms % total; t0 = now - ms; if (au) { au.currentTime = ms / 1000; au.play().catch(function () {}); } }
      else { pos = total; draw(A.frames.length - 1); stop(); return; }
    }
    pos = ms; draw(frameAt(ms));
    requestAnimationFrame(tick);
  }
  function play() {
    if (playing) return;
    if (pos >= total) pos = 0;
    playing = true; btn.hidden = true; t0 = performance.now() - pos;
    if (au) { au.currentTime = pos / 1000; au.play().catch(function () {}); }
    requestAnimationFrame(tick);
  }
  function stop() { playing = false; if (au) au.pause(); btn.hidden = false; }
  c.addEventListener('click', function () { if (playing) stop(); else play(); });
  btn.addEventListener('click', play);
  document.addEventListener('keydown', function (e) { if (e.key === ' ') { e.preventDefault(); if (playing) stop(); else play(); } });
  Promise.all(imgs.map(function (i) { return i.decode ? i.decode().catch(function () {}) : null; })).then(function () {
    draw(0);
    if (au || A.frames.length < 2) btn.hidden = A.frames.length < 2; // with sound, the browser wants a click first
    else play();
  });
})();
<\/script>
</body></html>
`;
  }

  // ----- The interactive web page: buttons and stops -----
  // For each part (scene) of the export: its layers, labels and the button copies in it.
  function interactiveParts(P) {
    let any = false;
    const parts = P.parts.map(p => {
      const d = p.i === sceneIdx ? null : p.d, layers = d ? d.layers : state.layers, labels = (d ? d.labels : state.labels) || [];
      const buttons = layers.filter(l => l.inst && l.inst.sym && l.inst.sym.type === 'button' && l.visible !== false);
      const inputs = layers.some(l => l.vector && shown(l) && l.cels.some(c => c && c.texts && c.texts.some(t => t.kind === 'input')));
      if (buttons.length || labels.some(x => x.stop) || inputs) any = true;
      return { ...p, d, layers, labels, buttons };
    });
    return any ? parts : null;
  }
  async function htmlInteractive(P, type) {
    const parts = interactiveParts(P), images = [], seen = new Map(), actions = [], labels = {}, stops = [], masks = [];
    const c = makeCanvas(P.w, P.h), ctx = c.getContext('2d', { willReadFrequently: true });
    const hc = makeCanvas(P.w, P.h), hx = hc.getContext('2d', { willReadFrequently: true });
    const img = () => { const u = c.toDataURL(type, P.quality.q); if (!seen.has(u)) { seen.set(u, images.length); images.push(u); } return seen.get(u); };
    const frames = [];
    const total = P.n;
    for (let i = 0; i < total; i++) {
      const g = P.from + i, part = parts.find(p => g >= p.offset && g < p.offset + p.n) || parts[parts.length - 1];
      const f = Math.min(part.n - 1, g - part.offset), fr = { i: 0, b: [], t: [] };
      part.layers.forEach((l, li) => { // input text: a real text box over the page
        const c = l.vector && shown(l) && l.cels[f];
        if (!c || !c.texts) return;
        c.texts.forEach((t, ti) => {
          if (t.kind !== 'input') return;
          const B = textBox(t), k = P.scale;
          fr.t.push([Math.round((t.x - P.ox) * k), Math.round((t.y - P.oy) * k), Math.round(Math.max(60, B.w + 8) * k), Math.round((B.y1 - B.y0 + 4) * k), `${t.italic ? 'italic ' : ''}${t.bold ? 'bold ' : ''}${Math.round(t.size * k)}px ${t.font}`, t.color, t.text, `${part.i}:${l.id}:${ti}`, t.name || '']);
        });
      });
      btnState = null;
      exportDraw(ctx, g, P);
      fr.i = img();
      for (const l of part.buttons) {
        const inst = l.inst;
        if (f < inst.start || f > inst.end) continue;
        // the clickable area: the hit frame's box
        btnState = new Map([[inst, 3]]);
        hx.setTransform(1, 0, 0, 1, 0, 0); hx.clearRect(0, 0, P.w, P.h);
        hx.setTransform(P.scale, 0, 0, P.scale, -P.ox * P.scale, -P.oy * P.scale);
        drawScene(hx, f, { only: l }, part.d);
        hx.setTransform(1, 0, 0, 1, 0, 0);
        delete hc._bbox;
        const B = contentBox(hc);
        if (!B) continue;
        const mk = makeCanvas(B.w, B.h); mk.getContext('2d').drawImage(hc, B.x, B.y, B.w, B.h, 0, 0, B.w, B.h);
        const murl = mk.toDataURL('image/png');
        let mi = masks.indexOf(murl);
        if (mi < 0) { mi = masks.length; masks.push(murl); }
        const states = [1, 2].map(st => { btnState = new Map([[inst, st]]); exportDraw(ctx, g, P); return img(); });
        let a = -1;
        if (inst.action) { a = actions.findIndex(x => JSON.stringify(x) === JSON.stringify(inst.action)); if (a < 0) { a = actions.length; actions.push({ ...inst.action }); } }
        fr.b.push([B.x, B.y, B.w, B.h, states[0], states[1], a, mi]);
      }
      btnState = null;
      frames.push(fr);
      exportProgress('web page', i + 1, total);
      if (i % 2 === 1) await pause0();
    }
    btnState = null;
    parts.forEach(p => p.labels.forEach(x => {
      const at = p.offset + x.f - P.from;
      if (at < 0 || at >= total) return;
      if (x.name && !x.name.startsWith('//') && labels[x.name] == null) labels[x.name] = at;
      if (x.stop) stops.push(at);
    }));
    let sound = null;
    $('status').textContent = 'Exporting web page… mixing sound';
    const mix = await renderMix(P.n, P.from, P.n, P.tracks);
    if (mix) sound = 'data:audio/wav;base64,' + toBase64(wavBytes(mix).buffer);
    const title = P.base.replace(/-/g, ' ');
    const page = htmlPageInteractive(title, { w: P.w, h: P.h, fps: state.fps, loop: P.loop, frames, images, actions, labels, stops, sound, masks }, P.transparent ? '#ffffff' : state.bg);
    const nb = new Set(frames.flatMap(fr => fr.b.map(b => b[0] + ',' + b[1]))).size;
    exported(new Blob([page], { type: 'text/html' }), `${P.base}.html`, `interactive web page, ${P.w}×${P.h}${nb ? ', with buttons' : ''}${stops.length ? `, ${stops.length} stop${stops.length > 1 ? 's' : ''}` : ''}${sound ? ', with sound' : ''}`);
  }
  function htmlPageInteractive(title, A, bg) {
    const data = JSON.stringify(A).replace(/</g, '\\u003c');
    return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escHtml(title)}</title>
<style>
html,body{margin:0;height:100%}
body{display:flex;align-items:center;justify-content:center;background:${bg}}
canvas{max-width:100vw;max-height:100vh;display:block}
#play{position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);width:72px;height:72px;border-radius:50%;border:0;background:rgba(0,0,0,.6);color:#fff;font-size:30px;cursor:pointer}
#play[hidden]{display:none}
#stage{position:relative;display:inline-block}
.ffin{position:absolute;box-sizing:border-box;border:1px solid #888;background:#fff;padding:0 3px;transform-origin:0 0}
</style></head><body>
<div id="stage"><canvas id="c" width="${A.w}" height="${A.h}" role="img" aria-label="${escHtml(title)}"></canvas></div>
<button id="play" aria-label="Play" hidden>&#9654;</button>
<script>
// Made with Animation. Buttons work with the mouse or touch; Space pauses and plays.
(function () {
  var A = ${data};
  var c = document.getElementById('c'), x = c.getContext('2d'), btn = document.getElementById('play');
  var imgs = A.images.map(function (src) { var i = new Image(); i.src = src; return i; });
  var au = A.sound ? new Audio(A.sound) : null, step = 1000 / A.fps;
  var cur = 0, playing = false, last = 0, acc = 0, hover = -1, down = -1, shown = -1, started = false;
  var stops = {}; A.stops.forEach(function (f) { stops[f] = 1; });
  var boxes = {};
  function inputs() { // the input text boxes of this frame
    var fr = A.frames[cur], on = {}, k = c.clientWidth / c.width;
    (fr.t || []).forEach(function (t) {
      var el = boxes[t[7]];
      if (!el) { el = document.createElement('input'); el.className = 'ffin'; el.value = t[6]; if (t[8]) el.name = el.id = t[8]; el.setAttribute('aria-label', t[8] || 'Text'); el.addEventListener('keydown', function (e) { e.stopPropagation(); }); document.getElementById('stage').appendChild(el); boxes[t[7]] = el; }
      el.style.left = t[0] * k + 'px'; el.style.top = t[1] * k + 'px'; el.style.width = t[2] + 'px'; el.style.height = t[3] + 'px'; el.style.font = t[4]; el.style.color = t[5]; el.style.transform = 'scale(' + k + ')';
      el.hidden = false; on[t[7]] = 1;
    });
    for (var key in boxes) if (!on[key]) boxes[key].hidden = true;
  }
  window.addEventListener('resize', function () { inputs(); });
  function draw() {
    inputs();
    var fr = A.frames[cur], b = hover >= 0 ? fr.b[hover] : null, i = fr.i;
    if (b) i = down === hover ? b[5] : b[4];
    if (i === shown) return;
    shown = i; x.clearRect(0, 0, c.width, c.height); x.drawImage(imgs[i], 0, 0);
  }
  function syncSound() { if (!au) return; if (playing) { au.currentTime = cur / A.fps; au.play().catch(function () {}); } else au.pause(); }
  function go(f, play) {
    cur = Math.max(0, Math.min(A.frames.length - 1, f)); hover = down = -1; acc = 0;
    playing = play && !stops[cur]; last = performance.now(); syncSound(); draw(); if (playing) requestAnimationFrame(tick);
  }
  function tick(now) {
    if (!playing) return;
    acc += now - last; last = now;
    while (acc >= step && playing) {
      acc -= step;
      if (cur + 1 >= A.frames.length) { if (A.loop) { cur = 0; syncSound(); } else { playing = false; syncSound(); break; } }
      else cur++;
      if (stops[cur]) { playing = false; syncSound(); }
    }
    draw();
    if (playing) requestAnimationFrame(tick);
  }
  function play() { if (playing) return; started = true; btn.hidden = true; if (cur + 1 >= A.frames.length && !A.loop) cur = 0; playing = true; last = performance.now(); syncSound(); requestAnimationFrame(tick); }
  function stop() { playing = false; syncSound(); }
  function target(t) { if (t == null) return -1; if (A.labels[t] != null) return A.labels[t]; var n = parseInt(t, 10); return isFinite(n) ? n - 1 : -1; }
  function run(a) {
    if (!a) return;
    if (a.do === 'play') play();
    else if (a.do === 'stop') stop();
    else if (a.do === 'goPlay' || a.do === 'goStop') { var f = target(a.to); if (f >= 0) go(f, a.do === 'goPlay'); }
    else if (a.do === 'link' && a.url) window.open(a.url, '_blank', 'noopener');
  }
  // the clickable area: the shape of the button's hit frame
  var maskData = (A.masks || []).map(function (src) {
    var o = { d: null, w: 0 }, im = new Image();
    im.onload = function () { var k = document.createElement('canvas'); k.width = im.width; k.height = im.height; var x2 = k.getContext('2d'); x2.drawImage(im, 0, 0); o.d = x2.getImageData(0, 0, im.width, im.height).data; o.w = im.width; };
    im.src = src;
    return o;
  });
  function hitAt(e) {
    var r = c.getBoundingClientRect(), px = (e.clientX - r.left) * c.width / r.width, py = (e.clientY - r.top) * c.height / r.height, bs = A.frames[cur].b;
    for (var k = bs.length - 1; k >= 0; k--) {
      var b = bs[k];
      if (!(px >= b[0] && py >= b[1] && px < b[0] + b[2] && py < b[1] + b[3])) continue;
      var m = maskData[b[7]];
      if (!m || !m.d) return k;
      if (m.d[((Math.floor(py - b[1]) * m.w) + Math.floor(px - b[0])) * 4 + 3] > 10) return k;
    }
    return -1;
  }
  c.addEventListener('pointermove', function (e) { var h = hitAt(e); if (h !== hover) { hover = h; if (h < 0) down = -1; c.style.cursor = h >= 0 ? 'pointer' : ''; draw(); } });
  c.addEventListener('pointerleave', function () { hover = down = -1; c.style.cursor = ''; draw(); });
  c.addEventListener('pointerdown', function (e) { hover = hitAt(e); down = hover; draw(); });
  c.addEventListener('pointerup', function (e) {
    var h = hitAt(e), was = down; down = -1;
    if (h >= 0 && h === was) { var ai = A.frames[cur].b[h][6]; draw(); run(A.actions[ai]); }
    else draw();
  });
  btn.addEventListener('click', play);
  document.addEventListener('keydown', function (e) { if (e.key === ' ') { e.preventDefault(); if (playing) stop(); else play(); } });
  Promise.all(imgs.map(function (i) { return i.decode ? i.decode().catch(function () {}) : null; })).then(function () {
    draw();
    if (stops[0] || A.frames.length < 2) return;
    if (au) btn.hidden = false; // with sound, the browser wants a click first
    else play();
  });
  window.AnimationPage = window.FreeFramePage = { frame: function () { return cur; }, playing: function () { return playing; }, text: function (name) { for (var k in boxes) if (boxes[k].name === name) return boxes[k].value; return null; } };
})();
<\/script>
</body></html>
`;
  }

  // ----- SVG: vector lines and symbol copies as vectors, anything else as pictures -----
  const n2 = v => +(+v).toFixed(2);
  const xmlEsc = t => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  function svgPathD(pts, closed, smooth) {
    const P = q => `${n2(q[0])} ${n2(q[1])}`;
    if (hasHandles(pts) && pts.length > 1) {
      const n = pts.length;
      let d = 'M' + P(pts[0]);
      for (let i = 0; i < (closed ? n : n - 1); i++) { const a = pts[i], b = pts[(i + 1) % n]; d += `C${P(hOut(a))} ${P(hIn(b))} ${P(b)}`; }
      return d + (closed ? 'Z' : '');
    }
    if (!smooth || pts.length < 3) return pts.map((q, i) => (i ? 'L' : 'M') + P(q)).join('') + (closed ? 'Z' : '');
    const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    if (closed) {
      const n = pts.length;
      let d = 'M' + P(mid(pts[n - 1], pts[0]));
      for (let i = 0; i < n; i++) d += `Q${P(pts[i])} ${P(mid(pts[i], pts[(i + 1) % n]))}`;
      return d + 'Z';
    }
    let d = 'M' + P(pts[0]);
    for (let i = 1; i < pts.length - 1; i++) d += `Q${P(pts[i])} ${P(mid(pts[i], pts[i + 1]))}`;
    return d + 'L' + P(pts[pts.length - 1]);
  }
  function svgDef(X, markup) { const id = 'f' + (X.n++); X.defs.push(markup.replace('ID', id)); return id; }
  async function cropUrl(c, box, sx) { // a picture of the box of canvas c
    const k = makeCanvas(Math.max(1, box.w), Math.max(1, box.h));
    k.getContext('2d').drawImage(c, box.x, box.y, box.w, box.h, 0, 0, box.w, box.h);
    return k.toDataURL('image/png');
  }
  function svgImageUse(X, url, box, R) {
    let id = X.urls.get(url);
    if (!id) { id = svgDef(X, `<image id="ID" x="${n2(box.x / R)}" y="${n2(box.y / R)}" width="${n2(box.w / R)}" height="${n2(box.h / R)}" href="${url}"/>`); X.urls.set(url, id); }
    return `<use href="#${id}"/>`;
  }
  // anything that can't be a vector: drawn as a picture (at the export's sharpness), cropped to what was drawn
  async function svgRaster(draw, X) {
    const R = X.R, c = makeCanvas(Math.round(state.w * R), Math.round(state.h * R)), ctx = c.getContext('2d');
    ctx.setTransform(R, 0, 0, R, 0, 0);
    const b0 = bufRes, s0 = drawScale;
    bufRes = R; drawScale = R;
    try { draw(ctx); } finally { bufRes = b0; drawScale = s0; }
    const box = contentBox(c);
    if (!box) return '';
    return svgImageUse(X, await cropUrl(c, box), box, R);
  }
  async function svgCel(cel, X) {
    if (X.cels.has(cel)) return X.cels.get(cel);
    const box = contentBox(cel);
    const out = box ? svgImageUse(X, await cropUrl(cel, box), box, 1) : '';
    X.cels.set(cel, out);
    return out;
  }
  function svgGrad(s, X) {
    const P = flattenPts(s);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    if (s.grad.lock) { x0 = 0; y0 = 0; x1 = state.w; y1 = state.h; }
    else for (const q of P) { x0 = Math.min(x0, q[0]); y0 = Math.min(y0, q[1]); x1 = Math.max(x1, q[0]); y1 = Math.max(y1, q[1]); }
    const g = s.grad, G = gradGeom(s, x0, y0, x1, y1), stops = Array.isArray(g.stops) && g.stops.length >= 2 ? g.stops.map(([p, col]) => `<stop offset="${n2(p)}" stop-color="${col}"/>`).join('') : `<stop offset="0" stop-color="${s.fill}"/><stop offset="1" stop-color="${g.to || s.fill}"/>`;
    if (g.type === 'bitmap') { const im = bitmapFor(g.img); return svgDef(X, `<pattern id="ID" patternUnits="userSpaceOnUse" x="${n2(x0)}" y="${n2(y0)}" width="${im ? im.naturalWidth : 64}" height="${im ? im.naturalHeight : 64}"><image href="${g.img}" width="${im ? im.naturalWidth : 64}" height="${im ? im.naturalHeight : 64}"/></pattern>`); }
    if (g.type === 'radial') return svgDef(X, `<radialGradient id="ID" gradientUnits="userSpaceOnUse" cx="${n2(G.cx)}" cy="${n2(G.cy)}" r="${n2(G.half)}">${stops}</radialGradient>`);
    return svgDef(X, `<linearGradient id="ID" gradientUnits="userSpaceOnUse" x1="${n2(G.cx - G.dx * G.half)}" y1="${n2(G.cy - G.dy * G.half)}" x2="${n2(G.cx + G.dx * G.half)}" y2="${n2(G.cy + G.dy * G.half)}">${stops}</linearGradient>`);
  }
  async function svgShapeMarkup(s, X) {
    const pts = s.pts;
    if (!pts.length) return '';
    const a = Math.max(0, Math.min(1, s.alpha == null ? 1 : s.alpha));
    let o = '';
    if (s.closed && s.fill && pts.length > 2) {
      const fa = a * (s.fillAlpha == null ? 1 : s.fillAlpha);
      const holesD = (s.holes || []).filter(H => H.length > 2).map(H => svgPathD(H, true, false)).join('');
      o += `<path d="${svgPathD(pts, true, s.smooth)}${holesD}"${holesD ? ' fill-rule="evenodd"' : ''} fill="${s.grad ? `url(#${svgGrad(s, X)})` : s.fill}"${fa < 1 ? ` fill-opacity="${n2(fa)}"` : ''}/>`;
      if (holesD && s.line !== false && s.size > 0) o += `<path d="${holesD}" fill="none" stroke="${s.color}" stroke-width="${n2(s.size)}"${a < 1 ? ` stroke-opacity="${n2(a)}"` : ''}/>`;
    }
    if (s.line !== false && s.size > 0) {
      if (s.taper || s.profile || (s.style && s.style !== 'solid')) { o += await svgRaster(c => drawShapes(c, [{ ...s, fill: null, grad: undefined }]), X); return o; }
      const common = ` stroke="${s.color}" stroke-linecap="${s.cap || 'round'}" stroke-linejoin="${s.join || 'round'}"${a < 1 ? ` stroke-opacity="${n2(a)}"` : ''}`;
      const even = pts.every(p => Math.abs(p[2] - pts[0][2]) < 0.02);
      if (pts.length === 1) o += `<circle cx="${n2(pts[0][0])}" cy="${n2(pts[0][1])}" r="${n2(Math.max(0.5, s.size * pts[0][2] / 2))}" fill="${s.color}"${a < 1 ? ` fill-opacity="${n2(a)}"` : ''}/>`;
      else if (even) o += `<path d="${svgPathD(pts, s.closed, s.smooth)}" fill="none" stroke-width="${n2(Math.max(0.5, s.size * pts[0][2]))}"${common}/>`;
      else { // pen pressure: each piece has its own width
        const P = hasHandles(pts) ? flattenPts(s) : pts, n = P.length, segs = s.closed && !hasHandles(pts) ? n : n - 1;
        o += `<g fill="none"${common}>`;
        for (let i = 0; i < segs; i++) { const p = P[i], q = P[(i + 1) % n]; o += `<line x1="${n2(p[0])}" y1="${n2(p[1])}" x2="${n2(q[0])}" y2="${n2(q[1])}" stroke-width="${n2(Math.max(0.5, s.size * (p[2] + q[2]) / 2))}"/>`; }
        o += '</g>';
      }
    }
    return o;
  }
  function svgTexts(texts) {
    return (texts || []).map(t => {
      const B = textBox(t), anchor = t.align === 'center' ? 'middle' : t.align === 'right' ? 'end' : 'start', ax = t.align === 'center' ? t.x + B.w / 2 : t.align === 'right' ? t.x + B.w : t.x;
      return `<text x="${n2(ax)}" y="${n2(t.y)}" font-family="${xmlEsc(t.font)}" font-size="${n2(t.size)}"${t.bold ? ' font-weight="bold"' : ''}${t.italic ? ' font-style="italic"' : ''} fill="${t.color}"${(t.alpha == null ? 1 : t.alpha) < 1 ? ` fill-opacity="${n2(t.alpha)}"` : ''} text-anchor="${anchor}" dominant-baseline="text-before-edge">` +
        B.lines.map((line, i) => `<tspan x="${n2(ax)}" y="${n2(t.y + t.size * 0.1 + i * t.size * 1.2)}">${xmlEsc(line)}</tspan>`).join('') + '</text>';
    }).join('');
  }
  async function svgShapesMarkup(shapes, X) { let o = ''; for (const s of shapes) o += await svgShapeMarkup(s, X); return o; }
  // A symbol copy's tint and effects as an SVG filter (the same steps, in the same order, as on the canvas)
  function svgFilter(fx, inst, X) {
    const F = { ...FX_DEFAULT, ...(fx || {}) }, P = [];
    let inp = 'SourceGraphic', n = 0;
    const step = (tag, attrs, kids = '') => { const out = 'r' + (n++); P.push(`<${tag} in="${inp}" ${attrs} result="${out}">${kids}</${tag}>`); inp = out; };
    if (inst.tintAmt > 0) { const t = Math.min(1, inst.tintAmt), [R, G, B] = hexToRgb(inst.tint || '#ffffff').map(v => v / 255); step('feColorMatrix', `type="matrix" values="${[1 - t, 0, 0, 0, t * R, 0, 1 - t, 0, 0, t * G, 0, 0, 1 - t, 0, t * B, 0, 0, 0, 1, 0].map(n2).join(' ')}"`); }
    if (F.bright !== 100) { const b = F.bright / 100; step('feComponentTransfer', '', `<feFuncR type="linear" slope="${n2(b)}"/><feFuncG type="linear" slope="${n2(b)}"/><feFuncB type="linear" slope="${n2(b)}"/>`); }
    if (F.contrast !== 100) { const c = F.contrast / 100, i = 0.5 - 0.5 * c; step('feComponentTransfer', '', ['R', 'G', 'B'].map(ch => `<feFunc${ch} type="linear" slope="${n2(c)}" intercept="${n2(i)}"/>`).join('')); }
    if (F.sat !== 100) step('feColorMatrix', `type="saturate" values="${n2(F.sat / 100)}"`);
    if (F.hue) step('feColorMatrix', `type="hueRotate" values="${n2(F.hue)}"`);
    if (F.blur > 0) step('feGaussianBlur', `stdDeviation="${n2(F.blur)}"`);
    const shadow = (dx, dy, r, col, a) => step('feDropShadow', `dx="${n2(dx)}" dy="${n2(dy)}" stdDeviation="${n2(r)}" flood-color="${col}" flood-opacity="${n2(Math.max(0, Math.min(1, a)))}"`);
    if (F.glow) { shadow(0, 0, F.glBlur / 2, F.glColor, F.glAlpha); shadow(0, 0, F.glBlur, F.glColor, F.glAlpha); }
    if (F.shadow) shadow(F.shX, F.shY, F.shBlur, F.shColor, F.shAlpha);
    if (!P.length) return null;
    return svgDef(X, `<filter id="ID" filterUnits="userSpaceOnUse" x="-10000" y="-10000" width="20000" height="20000" color-interpolation-filters="sRGB">${P.join('')}</filter>`);
  }
  async function svgLayer(layer, f, layers, depth, X) {
    if (layer.inst) {
      const inst = layer.inst;
      if (!inst.sym || f < inst.start || f > inst.end || symFrames(inst.sym) < 1 || depth > 5) return '';
      const k = instAt(inst, f), fx = fxAt(inst, f);
      if ((fx && fx.bevel) || tilt3d(inst, k)) return svgRaster(c => drawLayer(c, layer, f, { layers, depth, sharp: true }), X); // no SVG match: a picture
      const inner = await svgLayers(symFrameFor(inst, f, false), inst.sym.layers, depth + 1, X, null);
      if (!inner) return '';
      const m = worldMatrix(layer, f, layers);
      const placed = `<g transform="matrix(${[m.a, m.b, m.c, m.d, m.e, m.f].map(n2).join(' ')})">${inner}</g>`;
      const flt = svgFilter(fx, inst, X), blend = BLENDS.includes(inst.blend) && inst.blend !== 'normal' ? (inst.blend === 'lighter' ? 'plus-lighter' : inst.blend) : null;
      // effects work in stage pixels (as on the canvas), so the filter sits outside the copy's own placement
      return `<g${flt ? ` filter="url(#${flt})"` : ''}${blend ? ` style="mix-blend-mode:${blend}"` : ''}${k.alpha < 1 ? ` opacity="${n2(Math.max(0, k.alpha))}"` : ''}>${placed}</g>`;
    }
    const cel = layer.cels[f];
    if (layer.skin) return cel ? svgShapesMarkup(skinVec(layer, f), X) : '';
    const tw = tweenAt(layer, f);
    if (tw) { // tweens as vectors: a shape tween's in-between shapes, or the drawing moved, turned, scaled and faded
      const src = layer.cels[tw.start];
      const drawingOf = async c => (!c ? '' : c.vec ? (await svgShapesMarkup(c.vec, X)) + svgTexts(c.texts) : svgCel(c, X));
      if (tw.shape) { const v = f === tw.start ? null : shapeTweenVec(layer, tw, f); return v ? svgShapesMarkup(v, X) : drawingOf(src); }
      const box = src && contentBox(src);
      if (!box) return '';
      const T = tweenTransformAt(tw, f), cx = box.x + box.w / 2, cy = box.y + box.h / 2, r = T.rot * Math.PI / 180;
      const a = Math.cos(r) * T.s, b = Math.sin(r) * T.s, e = cx + T.x - a * cx + b * cy, f2 = cy + T.y - b * cx - a * cy;
      const inner = await drawingOf(src);
      return inner ? `<g transform="matrix(${[a, b, -b, a, e, f2].map(n2).join(' ')})"${T.alpha < 1 ? ` opacity="${n2(Math.max(0, T.alpha))}"` : ''}>${inner}</g>` : '';
    }
    if (!cel) return '';
    if (cel.vec) return (await svgShapesMarkup(cel.vec, X)) + svgTexts(cel.texts);
    return svgCel(cel, X);
  }
  async function svgLayers(f, layers, depth, X, only) {
    let out = '';
    for (let i = 0; i < layers.length; i++) {
      const layer = layers[i];
      if (only && layer !== only) continue;
      if ((!shown(layer) && layer !== only) || layer.type === 'mask' || layer.type === 'folder' || layer.type === 'guide') continue;
      const mask = maskedBy(i, layers);
      if (mask) { // a real SVG mask: the masked layer shows where the mask layer has paint
        const mk = await svgLayer(mask, f, layers, depth, X);
        if (!mk) continue;
        const id = svgDef(X, `<mask id="ID" maskUnits="userSpaceOnUse" x="-100000" y="-100000" width="200000" height="200000" style="mask-type:alpha">${mk}</mask>`);
        const body = await svgLayer(layer, f, layers, depth, X);
        if (body) out += `<g mask="url(#${id})">${body}</g>`;
      }
      else out += await svgLayer(layer, f, layers, depth, X);
    }
    return out;
  }
  // One frame of the export (g counts across scenes), in stage units
  async function svgFrame(g, P, X) {
    if (P.sym) return svgLayers(g, P.sym.layers, 0, X, null);
    let f = g, sd = null;
    if (!P.layer) { const part = P.parts.find(p => g >= p.offset && g < p.offset + p.n) || P.parts[P.parts.length - 1]; f = Math.min(part.n - 1, g - part.offset); sd = part.i === sceneIdx ? null : part.d; }
    const layers = sd ? sd.layers : state.layers, cam = sd ? camAt(f, sd.camera) : camAt(f);
    const body = await svgLayers(f, layers, 0, X, P.layer || null);
    if (!body || isIdentCam(cam)) return body;
    const m = new DOMMatrix().translate(state.w / 2, state.h / 2).scale(cam.zoom).rotate(-cam.rot).translate(-state.w / 2 - cam.x, -state.h / 2 - cam.y);
    return `<g transform="matrix(${[m.a, m.b, m.c, m.d, m.e, m.f].map(n2).join(' ')})">${body}</g>`;
  }
  const svgX = P => ({ defs: [], urls: new Map(), cels: new Map(), n: 0, R: exportRes(P) });
  function svgDoc(P, X, content) {
    const S = P.scale;
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${P.w}" height="${P.h}" viewBox="0 0 ${P.w} ${P.h}">\n` +
      `<!-- Made with Animation -->\n<defs>${X.defs.join('\n')}</defs>\n` +
      (P.transparent ? '' : `<rect width="${P.w}" height="${P.h}" fill="${state.bg}"/>\n`) +
      `<g transform="matrix(${n2(S)} 0 0 ${n2(S)} ${n2(-P.ox * S)} ${n2(-P.oy * S)})">\n${content}\n</g>\n</svg>\n`;
  }
  async function animatedSvg(P) {
    const X = svgX(P), runs = [];
    for (let i = 0; i < P.n; i++) {
      const body = await svgFrame(P.from + i, P, X);
      if (runs.length && runs[runs.length - 1].body === body) runs[runs.length - 1].end = i + 1;
      else runs.push({ body, start: i, end: i + 1 });
      exportProgress('SVG', i + 1, P.n);
      if (i % 4 === 3) await pause0();
    }
    const N = P.n, dur = n2(N / state.fps);
    const content = runs.length === 1 ? runs[0].body : runs.map(r => {
      const a = r.start / N, b = r.end / N, kt = v => +v.toFixed(5);
      const [values, times] = a === 0 ? ['inline;none', `0;${kt(b)}`] : b === 1 ? ['none;inline', `0;${kt(a)}`] : ['none;inline;none', `0;${kt(a)};${kt(b)}`];
      return `<g display="${a === 0 ? 'inline' : 'none'}"><animate attributeName="display" values="${values}" keyTimes="${times}" dur="${dur}s" calcMode="discrete" ${P.loop ? 'repeatCount="indefinite"' : 'fill="freeze"'}/>${r.body}</g>`;
    }).join('\n');
    return { doc: svgDoc(P, X, content), runs: runs.length };
  }

  // ----- Lottie: real shapes, with movement -----
  // Each layer becomes Lottie shape layers: paths with fills (colours, gradients, holes) and strokes.
  // Symbol copies and motion tweens keep one drawing and get animated position, turn, scale and
  // opacity; masks become track mattes. What Lottie can't hold exactly (painted pixels, text, effects,
  // tapered or dashed lines, bitmap fills) is a picture, for that layer only.
  const r3 = v => Math.round(v * 1000) / 1000;
  const lotCol = hex => { const [r, g, b] = hexToRgb(hex || '#000000'); return [r3(r / 255), r3(g / 255), r3(b / 255), 1]; };
  const lotStatic = k => ({ a: 0, k });
  const LOT_TR = () => ({ ty: 'tr', p: lotStatic([0, 0]), a: lotStatic([0, 0]), s: lotStatic([100, 100]), r: lotStatic(0), o: lotStatic(100), sk: lotStatic(0), sa: lotStatic(0) });
  // a matrix without skew → position, turn (degrees) and scale (%); null if it skews
  function lotDecompose(m) {
    const sx = Math.hypot(m.a, m.b);
    if (sx < 1e-9) return null;
    const det = m.a * m.d - m.b * m.c, sy = det / sx;
    if (Math.abs(m.a * m.c + m.b * m.d) > 1e-6 * Math.max(1, Math.abs(det))) return null;
    return { p: [r3(m.e), r3(m.f)], r: r3(Math.atan2(m.b, m.a) * 180 / Math.PI), s: [r3(sx * 100), r3(sy * 100)] };
  }
  // a path as Lottie vertices with in and out handles (relative to each vertex)
  function lotPath(pts, closed, smooth) {
    const n = pts.length, P = q => [q[0], q[1]], segs = [];
    let start;
    if (hasHandles(pts) && n > 1) {
      start = P(pts[0]);
      for (let k = 0; k < (closed ? n : n - 1); k++) { const a = pts[k], b = pts[(k + 1) % n]; segs.push([hOut(a), hIn(b), P(b)]); }
    } else if (!smooth || n < 3) {
      start = P(pts[0]);
      for (let k = 1; k < n; k++) segs.push([P(pts[k - 1]), P(pts[k]), P(pts[k])]);
      if (closed && n > 1) segs.push([P(pts[n - 1]), P(pts[0]), P(pts[0])]);
    } else { // the curve through the midpoints (as drawn): quadratic pieces, written as cubic ones
      const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      const quad = (p0, c, p1) => [[p0[0] + 2 / 3 * (c[0] - p0[0]), p0[1] + 2 / 3 * (c[1] - p0[1])], [p1[0] + 2 / 3 * (c[0] - p1[0]), p1[1] + 2 / 3 * (c[1] - p1[1])], p1];
      if (closed) { start = mid(pts[n - 1], pts[0]); let cur = start; for (let k = 0; k < n; k++) { const e = mid(pts[k], pts[(k + 1) % n]); segs.push(quad(cur, pts[k], e)); cur = e; } }
      else { start = P(pts[0]); let cur = start; for (let k = 1; k < n - 1; k++) { const e = mid(pts[k], pts[k + 1]); segs.push(quad(cur, pts[k], e)); cur = e; } segs.push([cur, P(pts[n - 1]), P(pts[n - 1])]); }
    }
    const m = segs.length, v = [start], ii = [[0, 0]], oo = [];
    const cnt = closed ? m : m + 1;
    for (let k = 0; k < (closed ? m - 1 : m); k++) v.push(segs[k][2]);
    for (let k = 0; k < cnt; k++) {
      oo.push(k < m ? [r3(segs[k][0][0] - v[k][0]), r3(segs[k][0][1] - v[k][1])] : [0, 0]);
      if (k > 0) ii.push([r3(segs[k - 1][1][0] - v[k][0]), r3(segs[k - 1][1][1] - v[k][1])]);
    }
    if (closed && m) ii[0] = [r3(segs[m - 1][1][0] - start[0]), r3(segs[m - 1][1][1] - start[1])];
    return { ty: 'sh', ks: lotStatic({ i: ii, o: oo, v: v.map(q => [r3(q[0]), r3(q[1])]), c: !!closed }) };
  }
  function lotGradFill(s, op, rule) {
    const P = flattenPts(s);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    if (s.grad.lock) { x0 = 0; y0 = 0; x1 = state.w; y1 = state.h; }
    else for (const q of P) { x0 = Math.min(x0, q[0]); y0 = Math.min(y0, q[1]); x1 = Math.max(x1, q[0]); y1 = Math.max(y1, q[1]); }
    const g = s.grad, G = gradGeom(s, x0, y0, x1, y1);
    const stops = Array.isArray(g.stops) && g.stops.length >= 2 ? g.stops : [[0, s.fill], [1, g.to || s.fill]];
    const k = []; stops.forEach(([p, col]) => k.push(r3(p), ...lotCol(col).slice(0, 3)));
    const radial = g.type === 'radial';
    return { ty: 'gf', o: lotStatic(r3(op * 100)), r: rule, g: { p: stops.length, k: lotStatic(k) }, t: radial ? 2 : 1,
      s: lotStatic(radial ? [r3(G.cx), r3(G.cy)] : [r3(G.cx - G.dx * G.half), r3(G.cy - G.dy * G.half)]),
      e: lotStatic(radial ? [r3(G.cx + G.half), r3(G.cy)] : [r3(G.cx + G.dx * G.half), r3(G.cy + G.dy * G.half)]), h: lotStatic(0), a: lotStatic(0) };
  }
  const lotGroup = (it, tr) => ({ ty: 'gr', it: [...it, tr || LOT_TR()] });
  // one shape → Lottie items (front first); null if it can only be a picture
  function lotShape(s) {
    const pts = s.pts;
    if (!pts.length) return [];
    const lined = s.line !== false && s.size > 0;
    if ((lined && (s.taper || s.profile || (s.style && s.style !== 'solid'))) || (s.grad && s.grad.type === 'bitmap')) return null;
    const a = Math.max(0, Math.min(1, s.alpha == null ? 1 : s.alpha)), out = [];
    const holes = (s.holes || []).filter(H => H.length > 2);
    const stroke = w => ({ ty: 'st', c: lotStatic(lotCol(s.color)), o: lotStatic(r3(a * 100)), w: lotStatic(r3(w)), lc: { butt: 1, round: 2, square: 3 }[s.cap || 'round'] || 2, lj: { miter: 1, round: 2, bevel: 3 }[s.join || 'round'] || 2, ml: 4 });
    if (lined) {
      if (pts.length === 1) out.push(lotGroup([{ ty: 'el', d: 1, p: lotStatic([r3(pts[0][0]), r3(pts[0][1])]), s: lotStatic(Array(2).fill(r3(2 * Math.max(0.5, s.size * pts[0][2] / 2)))) }, { ty: 'fl', c: lotStatic(lotCol(s.color)), o: lotStatic(r3(a * 100)), r: 1 }]));
      else if (pts.every(p => Math.abs(p[2] - pts[0][2]) < 0.02)) out.push(lotGroup([lotPath(pts, s.closed, s.smooth), stroke(Math.max(0.5, s.size * pts[0][2]))]));
      else { // pen pressure: each piece has its own width
        const P = hasHandles(pts) ? flattenPts(s) : pts, n = P.length, segs = s.closed && !hasHandles(pts) ? n : n - 1, parts = [];
        for (let i = 0; i < segs; i++) { const p = P[i], q = P[(i + 1) % n]; parts.push(lotGroup([lotPath([p, q], false, false), stroke(Math.max(0.5, s.size * (p[2] + q[2]) / 2))])); }
        out.push(lotGroup(parts.reverse()));
      }
      if (holes.length && s.closed && s.fill && pts.length > 2) out.push(lotGroup([...holes.map(H => lotPath(H, true, false)), { ...stroke(s.size), lc: 1, lj: 1 }]));
    }
    if (s.closed && s.fill && pts.length > 2) {
      const fa = a * (s.fillAlpha == null ? 1 : s.fillAlpha), rule = holes.length ? 2 : 1;
      out.push(lotGroup([lotPath(pts, true, s.smooth), ...holes.map(H => lotPath(H, true, false)), s.grad ? lotGradFill(s, fa, rule) : { ty: 'fl', c: lotStatic(lotCol(s.fill)), o: lotStatic(r3(fa * 100)), r: rule }]));
    }
    return out;
  }
  function lotShapes(shapes) { // a drawing (back to front) → Lottie items (front first), or null
    const out = [];
    for (const sh of shapes) { const it = lotShape(sh); if (!it) return null; out.unshift(...it); }
    return out;
  }
  const IDENT = () => new DOMMatrix();
  // A layer on one frame: { items, M, o } (its drawing in its own space, placed by M, faded by o),
  // 'pic' when it can't be shapes, or null when there is nothing.
  function lotPiece(layer, f, layers, depth) {
    if (layer.inst) {
      const inst = layer.inst;
      if (!inst.sym || f < inst.start || f > inst.end || symFrames(inst.sym) < 1 || depth > 5) return null;
      const k = instAt(inst, f), fx = fxAt(inst, f);
      if (fxFilter(fx) !== 'none' || (fx && fx.bevel) || (inst.blend && inst.blend !== 'normal') || inst.tintAmt > 0 || tilt3d(inst, k)) return 'pic';
      const items = lotLayers(symFrameFor(inst, f, false), inst.sym.layers, depth + 1);
      if (items === 'pic') return 'pic';
      return items.length ? { items, M: worldMatrix(layer, f, layers), o: Math.max(0, Math.min(1, k.alpha)) } : null;
    }
    const cel = layer.cels[f];
    const drawing = c => (!c ? [] : c.vec ? ((c.texts || []).length ? null : lotShapes(c.vec)) : contentBox(c) ? null : []);
    if (layer.skin) { if (!cel) return null; const items = lotShapes(skinVec(layer, f)); return items ? { items, M: IDENT(), o: 1 } : 'pic'; }
    const tw = tweenAt(layer, f);
    if (tw) {
      const src = layer.cels[tw.start];
      if (tw.shape) { const v = f === tw.start ? null : shapeTweenVec(layer, tw, f), items = v ? lotShapes(v) : drawing(src); return !items ? 'pic' : items.length ? { items, M: IDENT(), o: 1 } : null; }
      const box = src && contentBox(src);
      if (!box) return null;
      const items = drawing(src);
      if (!items) return 'pic';
      const T = tweenTransformAt(tw, f), cx = box.x + box.w / 2, cy = box.y + box.h / 2, r = T.rot * Math.PI / 180;
      const a = Math.cos(r) * T.s, b = Math.sin(r) * T.s;
      return items.length ? { items, M: new DOMMatrix([a, b, -b, a, cx + T.x - a * cx + b * cy, cy + T.y - b * cx - a * cy]), o: Math.max(0, Math.min(1, T.alpha)) } : null;
    }
    const items = drawing(cel);
    return !items ? 'pic' : items.length ? { items, M: IDENT(), o: 1 } : null;
  }
  function lotLayers(f, layers, depth) { // the layers inside a symbol, as nested groups (front first), or 'pic'
    const out = [];
    for (let i = 0; i < layers.length; i++) {
      const layer = layers[i];
      if (!shown(layer) || layer.type === 'mask' || layer.type === 'folder' || layer.type === 'guide') continue;
      if (maskedBy(i, layers)) return 'pic';
      const pc = lotPiece(layer, f, layers, depth);
      if (!pc) continue;
      if (pc === 'pic') return 'pic';
      const d = lotDecompose(pc.M);
      if (!d) return 'pic';
      out.unshift(lotGroup(pc.items, { ...LOT_TR(), p: lotStatic(d.p), r: lotStatic(d.r), s: lotStatic(d.s), o: lotStatic(r3(pc.o * 100)) }));
    }
    return out;
  }
  async function lottieDoc(P) {
    const R = exportRes(P), S = P.scale, root = new DOMMatrix([S, 0, 0, S, -P.ox * S, -P.oy * S]);
    const assets = [], urlIds = new Map(), slots = new Map();
    const picture = async (layer, f, layers, base) => { // a layer drawn as a picture, cropped
      const c = makeCanvas(Math.round(state.w * R), Math.round(state.h * R)), ctx = c.getContext('2d');
      ctx.setTransform(R, 0, 0, R, 0, 0);
      const b0 = bufRes, s0 = drawScale; bufRes = R; drawScale = R;
      try { drawLayer(ctx, layer, f, { layers, depth: 0, sharp: true }); } finally { bufRes = b0; drawScale = s0; }
      const box = contentBox(c);
      if (!box) return null;
      const k = makeCanvas(box.w, box.h); k.getContext('2d').drawImage(c, box.x, box.y, box.w, box.h, 0, 0, box.w, box.h);
      const url = k.toDataURL('image/png');
      let id = urlIds.get(url);
      if (!id) { id = 'img_' + assets.length; urlIds.set(url, id); assets.push({ id, w: box.w, h: box.h, u: '', p: url, e: 1 }); }
      return { key: 'img:' + id, img: id, M: base.multiply(new DOMMatrix([1 / R, 0, 0, 1 / R, box.x / R, box.y / R])), o: 1 };
    };
    const entry = async (layer, f, layers, base) => {
      let pc = lotPiece(layer, f, layers, 0);
      if (!pc) return null;
      if (pc !== 'pic') { const M = base.multiply(pc.M); if (lotDecompose(M)) return { key: JSON.stringify(pc.items), items: pc.items, M, o: pc.o }; }
      return picture(layer, f, layers, base);
    };
    for (let i = 0; i < P.n; i++) {
      const g = P.from + i;
      let f = g, layers, cam = null, pi = 0;
      if (P.sym) layers = P.sym.layers;
      else {
        let sd = null;
        if (!P.layer) { const part = P.parts.find(p => g >= p.offset && g < p.offset + p.n) || P.parts[P.parts.length - 1]; f = Math.min(part.n - 1, g - part.offset); sd = part.i === sceneIdx ? null : part.d; pi = P.parts.indexOf(part); }
        layers = sd ? sd.layers : state.layers; cam = sd ? camAt(f, sd.camera) : camAt(f);
      }
      let base = root;
      if (cam && !isIdentCam(cam)) base = root.multiply(new DOMMatrix().translate(state.w / 2, state.h / 2).scale(cam.zoom).rotate(-cam.rot).translate(-state.w / 2 - cam.x, -state.h / 2 - cam.y));
      for (let li = 0; li < layers.length; li++) {
        const layer = layers[li];
        if (P.layer && layer !== P.layer) continue;
        if ((!shown(layer) && layer !== P.layer) || layer.type === 'mask' || layer.type === 'folder' || layer.type === 'guide') continue;
        const mask = maskedBy(li, layers);
        const e = await entry(layer, f, layers, base);
        let m = null;
        if (e && mask) { m = await entry(mask, f, layers, base); if (!m) continue; }
        if (!e) continue;
        let sl = slots.get(layer);
        if (!sl) { sl = { ord: pi * 100000 + li, name: layer.name, runs: [] }; slots.set(layer, sl); }
        const key = e.key + '|' + (m ? m.key : ''), last = sl.runs[sl.runs.length - 1];
        const fr = { t: i, M: e.M, o: e.o, mM: m && m.M, mo: m && m.o };
        if (last && last.key === key && last.end === i) { last.end = i + 1; last.frames.push(fr); }
        else sl.runs.push({ key, e, m, start: i, end: i + 1, frames: [fr] });
      }
      exportProgress('Lottie', i + 1, P.n);
      if (i % 4 === 3) await pause0();
    }
    // animated values: one hold key wherever a value changes (the timeline moves frame by frame)
    const prop = (vals, run) => {
      const same = vals.every(v => JSON.stringify(v) === JSON.stringify(vals[0]));
      if (same) return lotStatic(vals[0]);
      const k = [];
      vals.forEach((v, j) => { if (!j || JSON.stringify(v) !== JSON.stringify(vals[j - 1])) k.push({ t: run.frames[j].t, s: Array.isArray(v) ? v : [v], h: 1 }); });
      return { a: 1, k };
    };
    const ksOf = (run, Mk, ok) => {
      const D = run.frames.map(fr => lotDecompose(fr[Mk]));
      return { o: prop(run.frames.map(fr => r3(fr[ok] * 100)), run), r: prop(D.map(d => d.r), run), p: prop(D.map(d => d.p), run), a: lotStatic([0, 0]), s: prop(D.map(d => d.s), run) };
    };
    const out = [];
    let ind = 1, shapesN = 0;
    const lay = (part, run, Mk, ok, nm, extra) => {
      const L = { ddd: 0, ind: ind++, nm, sr: 1, ks: ksOf(run, Mk, ok), ao: 0, ip: run.start, op: run.end, st: 0, bm: 0, ...extra };
      if (part.img) { L.ty = 2; L.refId = part.img; } else { L.ty = 4; L.shapes = part.items; shapesN++; }
      return L;
    };
    [...slots.values()].sort((p, q) => q.ord - p.ord).forEach(sl => sl.runs.forEach(run => {
      if (run.m) out.push(lay(run.m, run, 'mM', 'mo', sl.name + ' (mask)', { td: 1 }));
      out.push(lay(run.e, run, 'M', 'o', sl.name, run.m ? { tt: 1 } : {}));
    }));
    if (!P.transparent) out.push({ ddd: 0, ind: ind++, ty: 1, nm: 'Background', sc: state.bg, sw: P.w, sh: P.h, sr: 1, ks: { o: lotStatic(100), r: lotStatic(0), p: lotStatic([0, 0]), a: lotStatic([0, 0]), s: lotStatic([100, 100]) }, ao: 0, ip: 0, op: P.n, st: 0, bm: 0 });
    return { json: JSON.stringify({ v: '5.7.4', fr: state.fps, ip: 0, op: P.n, w: P.w, h: P.h, nm: P.base, ddd: 0, assets, layers: out }), pictures: assets.length, shapeLayers: shapesN };
  }

  const EXPORTERS = {
    async svg(P) {
      const { doc, runs } = await animatedSvg(P);
      exported(new Blob([doc], { type: 'image/svg+xml' }), `${P.base}.svg`, `${runs > 1 ? `animated SVG, ${runs} different frames` : 'SVG'}, ${P.w}×${P.h}`);
    },
    async svgframes(P) {
      const files = [];
      for (let i = 0; i < P.n; i++) {
        const X = svgX(P), body = await svgFrame(P.from + i, P, X);
        files.push({ name: `frame-${pad(P.from + i + 1)}.svg`, data: new TextEncoder().encode(svgDoc(P, X, body)) });
        exportProgress('SVG frames', i + 1, P.n);
        if (i % 4 === 3) await pause0();
      }
      exported(makeZip(files), `${P.base}-svg-frames.zip`, `${P.n} SVG frames, ${P.w}×${P.h}`);
    },
    async lottie(P) {
      const { json, pictures, shapeLayers } = await lottieDoc(P);
      exported(new Blob([json], { type: 'application/json' }), `${P.base}.json`, `Lottie, ${P.n} frames: ${shapeLayers} shape layer${shapeLayers === 1 ? '' : 's'}${pictures ? `, ${pictures} picture${pictures > 1 ? 's' : ''}` : ''}, ${P.w}×${P.h}`);
    },
    async png(P) {
      const c = makeCanvas(P.w, P.h);
      exportDraw(c.getContext('2d'), P.from, P);
      exported(await toBlobP(c, 'image/png'), `${P.base}-frame-${pad(P.from + 1, 3)}.png`, `${P.w}×${P.h}`);
    },
    async frames(P) {
      const c = makeCanvas(P.w, P.h), ctx = c.getContext('2d'), files = [];
      for (let i = 0; i < P.n; i++) {
        exportDraw(ctx, P.from + i, P);
        files.push({ name: `frame-${pad(P.from + i + 1)}.png`, data: await blobBytes(await toBlobP(c, 'image/png')) });
        exportProgress('PNG frames', i + 1, P.n);
      }
      exported(makeZip(files), `${P.base}-frames.zip`, `${P.n} PNG frames, ${P.w}×${P.h}`);
    },
    async sheet(P) {
      const n = P.n, MAX = 16384;
      const cols = Math.ceil(Math.sqrt(n)), rows = Math.ceil(n / cols);
      const fit = Math.min(1, MAX / (P.w * cols), MAX / (P.h * rows));
      const fw = Math.max(1, Math.floor(P.w * fit)), fh = Math.max(1, Math.floor(P.h * fit));
      const sheet = makeCanvas(fw * cols, fh * rows), sx = sheet.getContext('2d');
      const c = makeCanvas(P.w, P.h), ctx = c.getContext('2d');
      const frames = [];
      for (let i = 0; i < n; i++) {
        exportDraw(ctx, P.from + i, P);
        const x = (i % cols) * fw, y = Math.floor(i / cols) * fh;
        sx.drawImage(c, x, y, fw, fh);
        frames.push({ frame: P.from + i + 1, x, y, w: fw, h: fh });
        exportProgress('sprite sheet', i + 1, n);
      }
      const png = await toBlobP(sheet, 'image/png');
      if (!png) throw new Error('The sheet is too big for this browser. Try fewer frames or a smaller size.');
      const json = JSON.stringify({ image: 'spritesheet.png', fps: state.fps, frameWidth: fw, frameHeight: fh, columns: cols, rows, loop: P.loop, frames }, null, 2);
      exported(makeZip([
        { name: 'spritesheet.png', data: await blobBytes(png) },
        { name: 'spritesheet.json', data: new TextEncoder().encode(json) },
      ]), `${P.base}-spritesheet.zip`, `${cols}×${rows} frames of ${fw}×${fh}${fit < 1 ? ', made smaller to fit' : ''}`);
    },
    async gif(P) {
      const runs = await collectRuns(P, (c, img) => img, 'GIF');
      $('status').textContent = 'Exporting GIF… building colours';
      await pause0();
      const bytes = window.encodeGif(P.w, P.h, runs.map(r => r.item), runs.map(r => r.ms), P.loop, { transparent: P.transparent });
      exported(new Blob([bytes], { type: 'image/gif' }), `${P.base}.gif`, `${P.w}×${P.h}`);
    },
    async apng(P) {
      const runs = await collectRuns(P, async c => blobBytes(await toBlobP(c, 'image/png')), 'APNG');
      exported(buildApng(runs, P.w, P.h, P.loop), `${P.base}.png`, `animated PNG, ${P.w}×${P.h}`);
    },
    async webp(P) {
      if (!canWebp()) throw new Error('This browser cannot make WebP pictures. Try a recent Chrome, Edge or Firefox, or choose Animated PNG.');
      const runs = await collectRuns(P, async c => blobBytes(await toBlobP(c, 'image/webp', P.quality.q)), 'WebP');
      exported(buildWebp(runs, P.w, P.h, P.loop, P.transparent), `${P.base}.webp`, `animated WebP, ${P.w}×${P.h}`);
    },
    async html(P) {
      const type = canWebp() ? 'image/webp' : 'image/png';
      if (!P.sym && !P.layer && interactiveParts(P)) return htmlInteractive(P, type);
      const runs = await collectRuns(P, c => c.toDataURL(type, P.quality.q), 'web page');
      const images = [], seen = new Map();
      const frames = runs.map(r => {
        if (!seen.has(r.item)) { seen.set(r.item, images.length); images.push(r.item); }
        return [seen.get(r.item), r.ms];
      });
      let sound = null;
      if (!P.sym && !P.layer) {
        $('status').textContent = 'Exporting web page… mixing sound';
        const mix = await renderMix(P.n, P.from, P.n, P.tracks);
        if (mix) sound = 'data:audio/wav;base64,' + toBase64(wavBytes(mix).buffer);
      }
      const title = P.base.replace(/-/g, ' ');
      const page = htmlPage(title, { w: P.w, h: P.h, loop: P.loop, frames, images, sound }, P.transparent ? '#ffffff' : state.bg);
      exported(new Blob([page], { type: 'text/html' }), `${P.base}.html`, `web page, ${P.w}×${P.h}${sound ? ', with sound' : ''}`);
    },
    async video(P) {
      const frames = P.n * P.repeat;
      $('status').textContent = 'Exporting video… mixing sound';
      const audio = !P.sym && !P.layer ? await renderMix(frames, P.from, P.n, P.tracks) : null;
      const mbps = +exportSet.mbps;
      const { blob, ext, audio: hasAudio } = await window.exportVideo({
        width: P.w, height: P.h, fps: state.fps, frameCount: frames, audio,
        prefer: exportSet.codec === 'auto' ? undefined : exportSet.codec,
        bitrate: mbps > 0 ? Math.round(mbps * 1e6) : Math.max(500e3, Math.round(P.w * P.h * state.fps * P.quality.bpp)),
        drawFrame(ctx, i) { exportDraw(ctx, P.from + (i % P.n), P); },
        onProgress(p) { $('status').textContent = `Exporting video… ${Math.round(p * 100)}%`; },
      });
      download(blob, `${P.base}.${ext}`);
      setStatus(`Exported ${P.base}.${ext} (${sizeText(blob.size)})` +
        (audio && !hasAudio ? '. This browser could not add the sound.' : hasAudio ? ' with sound' : ''));
    },
  };

  let exporting = false;
  // ---------- Publish: several formats at once, with settings kept as profiles ----------
  const PUB_KEY = 'freeframe-publish';
  const PUB_DEFAULT = { formats: ['video', 'html'], size: '1', bg: 'color', quality: 'high', loop: true };
  const pubStore = (() => { try { const v = JSON.parse(localStorage.getItem(PUB_KEY)); if (v && v.cur) return v; } catch (e) { /* none yet */ } return { cur: { ...PUB_DEFAULT }, profiles: {}, name: 'Default' }; })();
  const savePub = () => { try { localStorage.setItem(PUB_KEY, JSON.stringify(pubStore)); } catch (e) { /* private mode */ } };
  function pubShow(o) {
    document.querySelectorAll('[data-pubfmt]').forEach(b => { b.checked = o.formats.includes(b.dataset.pubfmt); });
    $('pubSize').value = o.size; $('pubBg').value = o.bg; $('pubQuality').value = o.quality; $('pubLoop').checked = o.loop !== false;
    pubInfo();
  }
  function pubRead() {
    return { formats: [...document.querySelectorAll('[data-pubfmt]')].filter(b => b.checked).map(b => b.dataset.pubfmt), size: $('pubSize').value, bg: $('pubBg').value, quality: $('pubQuality').value, loop: $('pubLoop').checked };
  }
  function pubInfo() {
    const o = pubRead(), k = +o.size;
    $('pubInfo').textContent = o.formats.length ? `${o.formats.length} file${o.formats.length === 1 ? '' : 's'}, ${Math.round(state.w * k)}×${Math.round(state.h * k)}.` : 'Tick at least one kind of file.';
  }
  function fillProfiles() {
    const sel = $('pubProfile');
    sel.innerHTML = ['Default', ...Object.keys(pubStore.profiles)].map(n => `<option>${escHtml(n)}</option>`).join('');
    sel.value = pubStore.profiles[pubStore.name] || pubStore.name === 'Default' ? pubStore.name : 'Default';
    $('pubDelProfile').disabled = sel.value === 'Default';
  }
  function openPublish() {
    if (document.querySelector('dialog[open]')) return;
    if (editing) { setStatus('Click Done to leave the symbol first'); return; }
    stopPlay();
    fillProfiles();
    pubShow(pubStore.cur);
    $('pubDialog').showModal();
  }
  $('pubProfile').addEventListener('change', () => {
    const n = $('pubProfile').value;
    pubStore.name = n;
    pubShow(n === 'Default' ? { ...PUB_DEFAULT } : pubStore.profiles[n]);
    $('pubDelProfile').disabled = n === 'Default';
  });
  $('pubSaveProfile').onclick = async () => {
    const o = pubRead();
    $('pubDialog').close();
    const n = await askText('Profile name', pubStore.name !== 'Default' ? pubStore.name : 'My profile', 'Keeps which files to make and their settings.');
    if (n && n.trim() && n.trim() !== 'Default') { pubStore.profiles[n.trim().slice(0, 40)] = o; pubStore.name = n.trim().slice(0, 40); pubStore.cur = o; savePub(); }
    fillProfiles(); pubShow(o);
    $('pubDialog').showModal();
  };
  $('pubDelProfile').onclick = () => {
    const n = $('pubProfile').value;
    if (n === 'Default' || !confirm(`Delete the profile "${n}"?`)) return;
    delete pubStore.profiles[n]; pubStore.name = 'Default'; savePub(); fillProfiles(); pubShow({ ...PUB_DEFAULT });
  };
  $('pubDialog').addEventListener('change', pubInfo);
  $('pubDialog').querySelector('form').addEventListener('submit', e => {
    const v = e.submitter ? e.submitter.value : 'ok';
    if (v === 'cancel') return;
    e.preventDefault();
    pubStore.cur = pubRead();
    if (pubStore.name !== 'Default' && pubStore.profiles[pubStore.name]) pubStore.profiles[pubStore.name] = pubStore.cur;
    savePub();
    $('pubDialog').close();
    if (v === 'ok') publishNow();
    else setStatus('Publish settings kept. Shift+F12 publishes.');
  });
  // the export plan for one format with the publish settings (every scene, every frame)
  function pubPlan(fmt, o) {
    const saved = exportSet;
    exportSet = { ...exportSet, format: fmt, size: String(o.size), bg: o.bg, quality: o.quality, loop: o.loop !== false, trim: false, repeat: '1', codec: 'auto', mbps: '' };
    const prev = $('exWhat').value;
    if (![...$('exWhat').options].some(x => x.value === 'all')) { const op = document.createElement('option'); op.value = 'all'; op.textContent = 'Everything'; $('exWhat').appendChild(op); }
    $('exWhat').value = 'all';
    try {
      const P = exportPlan();
      P.from = 0; P.to = P.total - 1; P.n = P.total;
      return P;
    } finally { exportSet = saved; $('exWhat').value = prev; }
  }
  async function makeFiles(o, label) {
    const files = [];
    publishCollect = files;
    const saved = exportSet;
    try {
      for (const fmt of o.formats) {
        exportSet = { ...exportSet, format: fmt, size: String(o.size), bg: o.bg, quality: o.quality, loop: o.loop !== false, trim: false, repeat: '1', codec: 'auto', mbps: '' };
        const P = pubPlan(fmt, o);
        $('status').textContent = `${label}: ${fmt}…`;
        await EXPORTERS[fmt](P);
      }
    } finally { publishCollect = null; exportSet = saved; }
    return files;
  }
  async function publishNow() {
    if (exporting) return;
    if (editing) { setStatus('Click Done to leave the symbol first'); return; }
    const o = pubStore.cur;
    if (!o.formats.length) { openPublish(); return; }
    exporting = true;
    $('btnExport').disabled = true;
    stopPlay();
    try {
      const files = await makeFiles(o, 'Publishing');
      if (desk && desk.pickFolder && !(window.FreeFrame && window.FreeFrame.captureDownloads)) {
        const dir = await desk.pickFolder();
        if (!dir) { setStatus('Publishing cancelled'); return; }
        const sep = dir.includes('\\') ? '\\' : '/';
        for (const f of files) await desk.save(f.name, await f.blob.arrayBuffer(), dir.replace(/[\\/]+$/, '') + sep + f.name);
        setStatus(`Published ${files.length} file${files.length === 1 ? '' : 's'} to ${dir}: ${files.map(f => f.name).join(', ')}`);
      } else if (files.length === 1) download(files[0].blob, files[0].name);
      else {
        const zip = makeZip(await Promise.all(files.map(async f => ({ name: f.name, data: new Uint8Array(await f.blob.arrayBuffer()) }))));
        const stem = projectFile ? projectFile.name.replace(/\.ffa$/i, '') : 'animation';
        download(zip, `${stem}-published.zip`);
        setStatus(`Published ${files.length} files in ${stem}-published.zip: ${files.map(f => f.name).join(', ')}`);
      }
    } catch (err) {
      alert('Publishing failed: ' + (err && err.message ? err.message : err));
      setStatus('Publishing failed');
    } finally { exporting = false; $('btnExport').disabled = false; }
  }
  // ---------- Test movie: the animation as the web page plays it (buttons, stops, input text, sound) ----------
  async function testMovie() {
    if (exporting || document.querySelector('dialog[open]')) return;
    if (editing) { setStatus('Click Done to leave the symbol first'); return; }
    stopPlay();
    exporting = true;
    try {
      const k = Math.min(1, 1100 / state.w, 700 / state.h);
      const files = await makeFiles({ formats: ['html'], size: k, bg: 'color', quality: 'normal', loop: true }, 'Getting the test ready');
      const page = await files[0].blob.text();
      $('testFrame').srcdoc = page;
      $('testInfo').textContent = 'Plays like the exported web page: buttons react, stops stop, input text can be typed in. Space pauses.';
      $('testDialog').showModal();
      setStatus('Test movie');
    } catch (err) {
      setStatus('The test movie could not be made: ' + (err && err.message ? err.message : err));
    } finally { exporting = false; }
  }
  $('testDialog').addEventListener('close', () => { $('testFrame').srcdoc = ''; });
  async function runExport() {
    if (exporting) return;
    readExportForm();
    const P = exportPlan();
    exporting = true;
    $('btnExport').disabled = true;
    try {
      if (P.trim) {
        const box = await exportBounds(P);
        if (box) { P.ox = box.x; P.oy = box.y; P.cw = box.w; P.ch = box.h; sizePlan(P); }
      }
      await EXPORTERS[P.fmt](P);
    } catch (err) {
      alert('Export failed: ' + (err && err.message ? err.message : err));
      setStatus('Export failed');
    } finally {
      exporting = false;
      $('btnExport').disabled = false;
    }
  }

  let infoSeq = 0;
  async function updateExportInfo() {
    readExportForm();
    const S = exportSet, fmt = S.format, anim = EX_ANIM.includes(fmt);
    const what = $('exWhat').value, whole = what === 'all';
    $('exWidth').hidden = S.size !== 'w';
    $('exRangeRow').hidden = fmt === 'png';
    $('exFrameRow').hidden = fmt !== 'png';
    $('exBgRow').hidden = fmt === 'video';
    $('exQualityRow').hidden = !['video', 'webp', 'html'].includes(fmt);
    $('exCodecRow').hidden = $('exRateRow').hidden = $('exRepeatRow').hidden = fmt !== 'video';
    $('exLoopRow').hidden = !anim || fmt === 'video' || fmt === 'lottie';
    const P = exportPlan();
    $('exFrom').max = $('exTo').max = $('exFrame').max = P.total;
    const secs = (P.n * (fmt === 'video' ? P.repeat : 1) / state.fps).toFixed(1);
    let t = `${P.w}×${P.h}${P.trim ? ' or less (cropped)' : ''}` +
      (fmt === 'png' ? `, frame ${P.from + 1}.` : `, frames ${P.from + 1}–${P.to + 1} (${P.n}), ${secs} s at ${state.fps} fps.`);
    if (P.fitted) t += ` Made smaller to fit the ${fmt === 'video' ? 4096 : 8192}-pixel limit.`;
    if (P.scale > 1) t += ' Painted drawing is enlarged from the canvas and can look soft; vector lines, masks and effects stay sharp.';
    if (P.sym) t += ' The symbol is shown with its own timeline, as on the canvas when you edit it.';
    if (fmt === 'gif') t += P.transparent ? ' GIF has no soft edges: each pixel is either see-through or solid.' : ' GIF uses at most 256 colours.';
    if (fmt === 'webp') t += canWebp() ? ' Full colour and soft transparency in a small file; plays in all current browsers.' : ' This browser cannot make WebP: choose Animated PNG instead.';
    if (fmt === 'apng') t += ' Lossless full colour and soft transparency; plays in all current browsers, but files are bigger than WebP.';
    if (fmt === 'html') t += ` One .html file with the pictures${!P.sym && !P.layer ? ' and sound' : ''} inside: open it in any browser or put it on a website. ${!P.sym && !P.layer && interactiveParts(P) ? 'It has buttons or stops, so it is interactive: buttons react to the mouse and do their action.' : 'Click it to pause.'}`;
    if (fmt === 'frames') t += ' One ZIP file with a PNG per frame.';
    if (fmt === 'svg' || fmt === 'svgframes') t += (fmt === 'svg' ? ' One .svg file that plays in any browser.' : ' One ZIP file with an SVG per frame.') + ' Vector lines and symbol copies stay vectors (sharp at any size); painted drawing, tweens, masks and effects go in as pictures.';
    if (fmt === 'lottie') t += ' A Lottie .json file for apps and websites (lottie-web, Lottie for Android and iOS). Vector drawings stay shapes, and symbol copies and motion tweens move; painted drawing, text and effects go in as pictures.';
    if (fmt === 'sheet') t += ' All frames in one PNG, and a JSON file saying where each frame is (for games).';
    if ((P.sym || P.layer) && (fmt === 'video' || fmt === 'html')) t += ' Sound is only added when exporting whole scenes.';
    if (P.parts.length > 1) t += ` The ${P.parts.length} scenes play one after another.`;
    const info = $('exInfo'), seq = ++infoSeq;
    info.textContent = t;
    if (fmt !== 'video') return;
    const withSound = !P.sym && !P.layer && P.tracks.some(t => !t.s.muted && t.start <= P.to);
    info.textContent = t + ' Checking video format…';
    const kind = await window.videoSupport(P.w, P.h, state.fps, withSound);
    if (seq !== infoSeq) return;
    const snd = withSound ? ' with sound' : '';
    const auto = kind === 'mp4' ? ` Saves an MP4${snd} that plays on any computer, phone or website.`
      : kind === 'webm' ? ` This browser can't make ${withSound ? 'MP4 with sound' : 'MP4'}, so it saves a WebM${snd}, recorded in real time (about ${secs} s).`
      : kind === 'mp4-silent' ? ' Saves an MP4, but this browser cannot add the sound to it.'
      : ' This browser cannot export video. Try a recent Chrome, Edge or Firefox.';
    info.textContent = t + (S.codec === 'webm' ? ` Saves a WebM${snd}, recorded in real time (about ${secs} s).` : auto);
  }

  function openExport(format) {
    if (exporting) return;
    if (editing) { setStatus('Click Done to leave the symbol first, then export.'); return; }
    stopPlay();
    const S = exportSet;
    if (format) S.format = format;
    $('exFormat').value = S.format; $('exSize').value = S.size; $('exWidth').value = S.width;
    $('exBg').value = S.bg; $('exTrim').checked = !!S.trim; $('exQuality').value = S.quality;
    $('exCodec').value = S.codec; $('exMbps').value = S.mbps; $('exRepeat').value = S.repeat; $('exLoop').checked = S.loop !== false;
    fillExportWhat();
    resetExportRange();
    $('exportDialog').showModal();
    updateExportInfo();
  }
  function resetExportRange() {
    const P = exportPlan();
    $('exFrom').value = 1; $('exTo').value = P.total;
    $('exFrame').value = P.sym ? 1 : P.here + 1;
  }
  $('btnExport').onclick = () => openExport();
  ['exFormat', 'exSize', 'exWidth', 'exFrom', 'exTo', 'exFrame', 'exBg', 'exTrim', 'exQuality', 'exCodec', 'exMbps', 'exRepeat', 'exLoop']
    .forEach(id => $(id).addEventListener('change', updateExportInfo));
  $('exWhat').addEventListener('change', () => { resetExportRange(); updateExportInfo(); });
  $('exSize').addEventListener('change', () => { if (exportSet.size === 'w') $('exWidth').focus(); });
  $('exAll').onclick = () => { $('exFrom').value = 1; $('exTo').value = exportPlan().total; updateExportInfo(); };
  onDialogOk('exportDialog', runExport);

  // ---------- Controls ----------
  function setTool(t) {
    if (t === 'lasso') { if (!isLasso()) setSelMode(selSet.lasso); t = 'select'; }
    else if (t === 'select' && isLasso()) setSelMode(selSet.shape);
    if (pen && t !== 'pen') finishPen(false);
    if (t === 'camera' && editing) { setStatus('The camera belongs to the main timeline. Click Done to leave the symbol first.'); return; }
    const painting = ['brush', 'eraser', 'pencil', 'deco'].includes(t);
    if (t !== 'select') {
      if (sel) { // switching from a selection to a brush or the eraser: they only paint inside it
        if (painting) { const a = selAreaNow(); paintMask = { layer: sel.layer, frame: sel.frame, mask: alphaCanvas(a, state.w, state.h), outline: outlineOf(a, state.w, state.h, 0, 0) }; setTimeout(() => setStatus('Painting and erasing only inside the selection. Pick another tool (or press Esc) to paint anywhere again.'), 0); }
        dropSelection();
      }
      marquee = null;
    }
    if (!painting) paintMask = null;
    if (t !== 'text') commitText();
    state.tool = t;
    $('textPanel').hidden = t !== 'text';
    $('ftPanel').hidden = t !== 'free';
    $('gxPanel').hidden = t !== 'gradxf';
    $('decoPanel').hidden = t !== 'deco';
    $('warpPanel').hidden = t !== 'warp';
    if (t === 'deco') updateDecoPanel();
    if (t !== 'warp') warpPins = null;
    if (t === 'free') updateFtInfo();
    updateCamPanel();
    if (t === 'camera') setStatus('Camera: you now see what will be exported. Drag to pan, Shift+drag to zoom, Alt+drag to rotate.');
    scheduleRender();
    renderTimeline(); // shows or hides the camera row
    markTool();
    stage.style.cursor = t === 'picker' ? 'copy' : t === 'fill' ? 'cell' : t === 'move' || t === 'camera' ? 'move' : t === 'text' ? 'text' : t === 'points' || t === 'bone' ? 'default' : t === 'hand' ? 'grab' : t === 'zoom' ? 'zoom-in' : (t === 'brush' || t === 'eraser') ? '' : 'crosshair';
    stage.classList.toggle('ring-cursor', t === 'brush' || t === 'eraser'); // the size circle is the cursor, so no + on top of it
    if (t === 'hand') setStatus('Hand: drag to move the view (Shift+drag turns it). You can also hold Space, or drag with the middle mouse button, with any tool.');
    if (t === 'zoom') setStatus('Zoom: click to zoom in, Alt+click to zoom out, or drag a box to zoom to it');
    if (t === 'pen') setStatus('Pen: click for corners, drag for curves. Click the first point to close the shape; Enter or double-click ends an open line.');
    if (t === 'poly') setStatus(`${state.polyStar ? 'Star' : 'Polygon'}: drag from the centre out to a corner (Shift: turn in 15° steps). Sides and star settings are in the Color and brush panel.`);
    $('shapeOpts').classList.toggle('lit', t === 'rect' || t === 'poly');
    if (t === 'bone') setStatus('Bone tool: drag from one symbol copy to another to join them. Drag a joined copy to pose the chain (Shift: turn only that one, Alt: start a new bone from it).');
    drawOverlay();
    updateSelPanel();
    updateVecPanel();
    if (toolSet && !toolSet.own) showToolPanels(TOOL_PANELS[t] || ['docPanel'], toolLabel());
    if (SS_SHAPES.some(([k]) => k === t)) lastShape = t;
  }
  var lastShape = 'rect';
  function setColor(c) { state.color = c; $('color').value = c; $('colorHex').value = c; $('colorHex').classList.remove('bad'); syncHSB(); }
  // Hue, saturation and brightness sliders for the current colour
  function rgb2hsb([r, g, b]) { r /= 255; g /= 255; b /= 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn; let h = 0; if (d) h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; return [Math.round(((h * 60) + 360) % 360), mx ? Math.round(d / mx * 100) : 0, Math.round(mx * 100)]; }
  function hsb2hex(h, s2, v) { s2 /= 100; v /= 100; const f = n => { const k = (n + h / 60) % 6; return v - v * s2 * Math.max(0, Math.min(k, 4 - k, 1)); }; return '#' + [f(5), f(3), f(1)].map(x => Math.round(x * 255).toString(16).padStart(2, '0')).join(''); }
  let hsbBusy = false;
  function syncHSB() {
    if (hsbBusy || !/^#[0-9a-f]{6}$/i.test(state.color)) return;
    const [hh, ss, bb] = rgb2hsb(hexToRgb(state.color));
    $('hsbH').value = hh; $('hsbS').value = ss; $('hsbB').value = bb;
    $('hsbHVal').textContent = hh + '°'; $('hsbSVal').textContent = ss + '%'; $('hsbBVal').textContent = bb + '%';
    $('hsbS').style.accentColor = $('hsbB').style.accentColor = state.color;
  }
  ['hsbH', 'hsbS', 'hsbB'].forEach(id => $(id).addEventListener('input', () => {
    hsbBusy = true;
    setColor(hsb2hex(+$('hsbH').value, +$('hsbS').value, +$('hsbB').value));
    hsbBusy = false;
    $('hsbHVal').textContent = $('hsbH').value + '°'; $('hsbSVal').textContent = $('hsbS').value + '%'; $('hsbBVal').textContent = $('hsbB').value + '%';
  }));
  // Palettes: GIMP/Krita .gpl, JSON (a list of hex codes) or any text with hex codes in it
  $('palImport').onclick = () => $('palInput').click();
  $('palInput').addEventListener('change', async () => {
    const f = $('palInput').files[0];
    $('palInput').value = '';
    if (!f) return;
    const text = await f.text(), found = [];
    if (/^GIMP Palette/m.test(text)) text.split('\n').forEach(line => { const m = /^\s*(\d+)\s+(\d+)\s+(\d+)/.exec(line); if (m) found.push('#' + [m[1], m[2], m[3]].map(x => Math.min(255, +x).toString(16).padStart(2, '0')).join('')); });
    else (text.match(/#?\b[0-9a-f]{6}\b/gi) || []).forEach(x => found.push('#' + x.replace('#', '').toLowerCase()));
    const add = [...new Set(found)].filter(c2 => !colorStore.mine.includes(c2)).slice(0, 36 - colorStore.mine.length);
    colorStore.mine.push(...add); saveColors(); renderColors();
    setStatus(add.length ? `Added ${add.length} colour${add.length === 1 ? '' : 's'} from "${f.name}" to your colours` : `No new colours found in "${f.name}"`);
  });
  $('palExport').onclick = () => {
    const list = colorStore.mine.length ? colorStore.mine : SWATCHES;
    const gpl = 'GIMP Palette\nName: Animation colours\nColumns: 6\n#\n' + list.map(c2 => { const [r, g, b] = hexToRgb(c2); return `${String(r).padStart(3)} ${String(g).padStart(3)} ${String(b).padStart(3)}\t${c2}`; }).join('\n') + '\n';
    download(new Blob([gpl], { type: 'text/plain' }), 'animation-colours.gpl');
    setStatus(`Saved ${list.length} colours as animation-colours.gpl`);
  };
  // Recent colours (the last 12 drawn with) and your own saved colours, kept in this browser.
  const COLORS_KEY = 'freeframe-colors';
  const colorStore = (() => { try { const v = JSON.parse(localStorage.getItem(COLORS_KEY)); if (v && Array.isArray(v.recent) && Array.isArray(v.mine)) return v; } catch (e) { /* none yet */ } return { recent: [], mine: [] }; })();
  const saveColors = () => { try { localStorage.setItem(COLORS_KEY, JSON.stringify(colorStore)); } catch (e) { /* private mode */ } };
  function colorButtons(el, list, removable) {
    el.innerHTML = '';
    list.forEach((c, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.style.background = c;
      b.title = c + (removable ? ' (right-click to remove)' : '');
      b.setAttribute('aria-label', 'Colour ' + c);
      b.onclick = () => setColor(c);
      if (removable) b.oncontextmenu = e => { e.preventDefault(); colorStore.mine.splice(i, 1); saveColors(); renderColors(); };
      el.appendChild(b);
    });
  }
  function renderColors() {
    colorButtons($('recentColors'), colorStore.recent, false);
    colorButtons($('mySwatches'), colorStore.mine, true);
  }
  function noteColor(c) {
    if (colorStore.recent[0] === c) return;
    colorStore.recent = [c].concat(colorStore.recent.filter(x => x !== c)).slice(0, 12);
    saveColors();
    renderColors();
  }
  $('swAdd').onclick = () => {
    if (!colorStore.mine.includes(state.color)) colorStore.mine = colorStore.mine.concat(state.color).slice(-36);
    saveColors();
    renderColors();
  };
  $('colorHex').addEventListener('keydown', e => {
    e.stopPropagation(); // typing a code must not run shortcuts
    if (e.key !== 'Enter') return;
    let v = e.target.value.trim().toLowerCase();
    if (!v.startsWith('#')) v = '#' + v;
    if (/^#[0-9a-f]{3}$/.test(v)) v = '#' + [...v.slice(1)].map(ch => ch + ch).join('');
    if (/^#[0-9a-f]{6}$/.test(v)) setColor(v); else e.target.classList.add('bad');
  });
  $('colorHex').addEventListener('blur', e => { e.target.value = state.color; e.target.classList.remove('bad'); });
  renderColors();
  function setSize(s) {
    state.size = Math.max(1, Math.min(80, Math.round(s)));
    $('size').value = state.size;
    $('sizeVal').textContent = state.size;
  }

  // One tap on a tool picks it and puts open tool settings away; a double tap opens the settings of
  // that tool: the Properties panel with only the sections that belong to it.
  const TOOL_PANELS = {
    brush: ['brushPanel', 'brushOptPanel', 'lineOptPanel'], pencil: ['brushPanel', 'brushOptPanel', 'fillOptPanel', 'lineOptPanel'], eraser: ['brushOptPanel'],
    line: ['brushPanel', 'shapeOptPanel', 'brushOptPanel', 'lineOptPanel'], pen: ['brushPanel', 'shapeOptPanel', 'brushOptPanel', 'lineOptPanel'],
    rect: ['shapeOptPanel', 'brushPanel', 'fillOptPanel', 'brushOptPanel'], ellipse: ['shapeOptPanel', 'brushPanel', 'fillOptPanel', 'brushOptPanel'], poly: ['shapeOptPanel', 'brushPanel', 'fillOptPanel', 'brushOptPanel'],
    fill: ['brushPanel', 'fillOptPanel', 'brushOptPanel'], ink: ['brushPanel', 'brushOptPanel', 'lineOptPanel'], picker: ['brushPanel', 'infoPanel'],
    move: ['xfPanel', 'instPanel', 'tweenPanel', 'infoPanel'], free: ['ftPanel', 'xfPanel', 'infoPanel'], select: ['selPanel', 'xfPanel'], points: ['vecPanel', 'xfPanel', 'infoPanel'],
    width: ['vecPanel', 'lineOptPanel'], warp: ['warpPanel', 'infoPanel'], deco: ['decoPanel', 'brushPanel'], gradxf: ['gxPanel', 'fillOptPanel'], text: ['textPanel', 'brushPanel'],
    bone: ['skinPanel', 'instPanel', 'infoPanel'], rot3d: ['instPanel', 'infoPanel'], move3d: ['instPanel', 'infoPanel'], camera: ['camPanel'], hand: ['docPanel'], zoom: ['docPanel'],
  };
  const overStage = () => simpleOn || window.matchMedia('(max-width: 900px)').matches; // there the panel covers the canvas
  const dockOpen = () => (simpleOn ? document.body.classList.contains('ss-more') : !$('dock').hidden);
  function showToolPanels(ids, title) {
    const body = $('dockBody');
    body.dataset.tool = '1';
    body.querySelectorAll(':scope > .tween-panel').forEach(p => {
      const k = ids.indexOf(p.id);
      p.classList.toggle('for-tool', k >= 0);
      p.style.order = k >= 0 ? k + 1 : '';
      if (k >= 0 && p.classList.contains('folded')) setFolded(p, false);
    });
    $('dockToolHead').hidden = false;
    $('dockToolName').textContent = title;
  }
  function clearToolPanels() {
    toolSet = null;
    const body = $('dockBody');
    delete body.dataset.tool;
    body.querySelectorAll('.for-tool').forEach(p => { p.classList.remove('for-tool'); p.style.order = ''; });
    $('dockToolHead').hidden = true;
  }
  const toolLabel = () => { const b = document.querySelector(`.tool[data-tool="${state.tool === 'select' && isLasso() ? 'lasso' : state.tool}"] small`); return (b ? b.textContent : 'Tool') + ' settings'; };
  function openToolSettings(ids, title) {
    const opened = !dockOpen() || !!(toolSet && toolSet.opened);
    if ($('ssPop')) $('ssPop').hidden = true;
    if (!dockOpen()) togglePanel('dock', true);
    showDockTab('props');
    toolSet = { opened, own: !!ids };
    showToolPanels(ids || TOOL_PANELS[state.tool] || ['docPanel'], title || toolLabel());
    $('dockBody').scrollTop = 0;
    placeSelPop();
  }
  function closeToolSettings() {
    if ($('ssProps')) $('ssProps').hidden = true;
    const shut = dockOpen() && (overStage() || (toolSet && toolSet.opened));
    if (toolSet) clearToolPanels();
    if (shut) togglePanel('dock', false);
  }
  $('dockToolAll').onclick = () => clearToolPanels();
  let toolTap = { t: '', at: 0 };
  function tapTool(t, pick, open = () => openToolSettings()) {
    const now = performance.now(), twice = toolTap.t === t && now - toolTap.at < 400;
    toolTap = { t: twice ? '' : t, at: now };
    if (twice) { open(); return; }
    closeToolSettings();
    pick();
  }
  document.querySelectorAll('.tool').forEach(b => b.addEventListener('click', () => tapTool(b.dataset.tool, () => setTool(b.dataset.tool))));
  $('color').addEventListener('input', e => { state.color = e.target.value; $('colorHex').value = e.target.value; syncHSB(); });
  setTimeout(() => { syncHSB(); renderGradBar(); renderBrushLib(); }, 0);
  $('brushMode').addEventListener('change', e => { state.brushMode = e.target.value; });
  $('eraseMode').addEventListener('change', e => { state.eraseMode = e.target.value; });
  $('fillGap').addEventListener('change', e => { state.fillGap = +e.target.value || 0; });
  $('lineCap').addEventListener('change', e => { state.cap = e.target.value; });
  $('lineJoin').addEventListener('change', e => { state.join = e.target.value; });
  $('lineProfile').addEventListener('change', e => { state.profile = e.target.value; });
  $('pencilMode').addEventListener('change', e => { state.pencilMode = e.target.value; });
  $('tipRound').addEventListener('input', e => { state.tipRound = Math.max(0.1, Math.min(1, +e.target.value / 100)); $('tipRoundVal').textContent = e.target.value; });
  $('tipAngle').addEventListener('change', e => { state.tipAngle = ((+e.target.value || 0) % 360); });
  $('brushTexture').addEventListener('change', e => { state.texture = e.target.value; });
  // Brush library: ready-made brushes and your own (size, opacity, smoothing, pressure, line style, tapers, width profile, ends)
  const BRUSH_KEY = 'freeframe-brushes';
  const BRUSHES = [
    { name: 'Ink pen', size: 3, alpha: 1, smoothing: 0.5, pressure: true, style: 'solid', taper: [0, 0], profile: '', cap: 'round' },
    { name: 'Marker', size: 14, alpha: 0.85, smoothing: 0.3, pressure: false, style: 'solid', taper: [0, 0], profile: '', cap: 'round' },
    { name: 'Sketch', size: 2, alpha: 0.6, smoothing: 0.1, pressure: true, style: 'solid', taper: [0, 0], profile: '', cap: 'round' },
    { name: 'Chalk', size: 12, alpha: 1, smoothing: 0.3, pressure: false, style: 'chalk', taper: [0, 0], profile: '', cap: 'round' },
    { name: 'Calligraphy', size: 10, alpha: 1, smoothing: 0.6, pressure: true, style: 'solid', taper: [0.3, 0.3], profile: '', cap: 'round' },
    { name: 'Flat nib', size: 18, alpha: 1, smoothing: 0.5, pressure: false, style: 'solid', taper: [0, 0], profile: '', cap: 'round', tipRound: 0.2, tipAngle: 45 },
    { name: 'Charcoal', size: 16, alpha: 0.9, smoothing: 0.3, pressure: true, style: 'solid', taper: [0, 0], profile: '', cap: 'round', texture: 'grain' },
    { name: 'Spray', size: 34, alpha: 1, smoothing: 0.2, pressure: false, style: 'solid', taper: [0, 0], profile: '', cap: 'round', texture: 'spray' },
    { name: 'Oil on canvas', size: 20, alpha: 0.9, smoothing: 0.4, pressure: true, style: 'solid', taper: [0, 0], profile: '', cap: 'round', tipRound: 0.6, tipAngle: -30, texture: 'canvas' },
    { name: 'Swell', size: 12, alpha: 1, smoothing: 0.5, pressure: false, style: 'solid', taper: [0, 0], profile: 'swell', cap: 'round' },
    { name: 'Dashed', size: 4, alpha: 1, smoothing: 0.5, pressure: false, style: 'dashed', taper: [0, 0], profile: '', cap: 'butt' },
    { name: 'Dotted', size: 5, alpha: 1, smoothing: 0.5, pressure: false, style: 'dotted', taper: [0, 0], profile: '', cap: 'round' },
    { name: 'Wavy', size: 10, alpha: 1, smoothing: 0.5, pressure: false, style: 'solid', taper: [0, 0], profile: 'wave', cap: 'round' },
  ];
  const myBrushes = () => { try { return JSON.parse(localStorage.getItem(BRUSH_KEY)) || []; } catch (err) { return []; } };
  function brushPreview(b) {
    const c2 = makeCanvas(128, 44), g = c2.getContext('2d');
    const pts = Array.from({ length: 9 }, (_, i) => [10 + i * 13.5, 22 + Math.sin(i / 8 * Math.PI * 2) * 9, b.pressure ? 0.5 + 0.5 * Math.sin(i / 8 * Math.PI) : 1]);
    const sh = { pts, color: '#111827', size: Math.min(16, b.size * 1.4), alpha: b.alpha, closed: false, smooth: true, line: true, fill: null, ...(b.style !== 'solid' ? { style: b.style } : {}), ...(b.taper[0] || b.taper[1] ? { taper: b.taper } : {}), ...(b.profile ? { profile: b.profile } : {}), ...(b.cap !== 'round' ? { cap: b.cap } : {}) };
    if ((b.tipRound || 1) < 0.99 || (b.texture && b.texture !== 'none')) { // a paint-layer brush: stamps through the texture
      const w = Math.min(16, b.size * 1.2), P = flattenPts(sh);
      g.fillStyle = '#111827';
      for (let i = 1; i < P.length; i++) for (let t = 0; t < 1; t += 0.1) {
        const x = P[i - 1][0] + (P[i][0] - P[i - 1][0]) * t, y = P[i - 1][1] + (P[i][1] - P[i - 1][1]) * t;
        g.beginPath(); g.ellipse(x, y, w / 2, w / 2 * (b.tipRound || 1), (b.tipAngle || 0) * Math.PI / 180, 0, Math.PI * 2); g.fill();
      }
      if (b.texture && b.texture !== 'none') { g.globalCompositeOperation = 'destination-in'; g.fillStyle = g.createPattern(paperTexture(b.texture), 'repeat'); g.fillRect(0, 0, 128, 44); g.globalCompositeOperation = 'source-over'; }
      return c2;
    }
    drawShapes(g, [sh]);
    return c2;
  }
  function renderBrushLib() {
    const box = $('brushLib');
    box.innerHTML = '';
    BRUSHES.concat(myBrushes().map(b => ({ ...b, mine: true }))).forEach((b, i) => {
      const btn = document.createElement('button');
      btn.type = 'button'; btn.className = b.mine ? 'mine' : '';
      btn.title = `${b.name}: size ${b.size}, opacity ${Math.round(b.alpha * 100)}%${b.style !== 'solid' ? ', ' + b.style : ''}${b.profile ? ', ' + b.profile : ''}${b.mine ? '. Right-click to remove.' : ''}`;
      btn.appendChild(brushPreview(b));
      const lab = document.createElement('span'); lab.textContent = b.name; btn.appendChild(lab);
      btn.onclick = () => useBrush(b);
      if (b.mine) btn.oncontextmenu = e => { e.preventDefault(); const list = myBrushes(); list.splice(i - BRUSHES.length, 1); try { localStorage.setItem(BRUSH_KEY, JSON.stringify(list)); } catch (err) { /* private mode */ } renderBrushLib(); };
      box.appendChild(btn);
    });
  }
  function useBrush(b) {
    const set = (id, v, ev) => { $(id).value = v; $(id).dispatchEvent(new Event(ev)); };
    set('size', b.size, 'input'); set('alpha', Math.round(b.alpha * 100), 'input'); set('smoothing', Math.round(b.smoothing * 100), 'input');
    $('pressure').checked = !!b.pressure; $('pressure').dispatchEvent(new Event('change'));
    set('lineStyle', b.style, 'change'); set('taperA', Math.round(b.taper[0] * 100), 'input'); set('taperB', Math.round(b.taper[1] * 100), 'input');
    set('lineProfile', b.profile || '', 'change'); set('lineCap', b.cap || 'round', 'change');
    set('tipRound', Math.round((b.tipRound || 1) * 100), 'input'); set('tipAngle', b.tipAngle || 0, 'change'); set('brushTexture', b.texture || 'none', 'change');
    if (!['brush', 'pencil', 'line', 'pen'].includes(state.tool)) setTool('brush');
    setStatus(`Brush: ${b.name}${b.style !== 'solid' || b.profile || b.taper[0] || b.taper[1] ? ' (its line style shows on vector layers)' : ''}`);
  }
  $('brushSave').onclick = async () => {
    const name = await askText('Brush name', 'My brush', 'Keeps the size, opacity, smoothing, pen pressure, line style, tapers, width profile and line ends.');
    if (name == null || !name.trim()) return;
    const list = myBrushes();
    list.push({ name: name.trim().slice(0, 30), size: state.size, alpha: state.alpha, smoothing: state.smoothing, pressure: !!state.pressure, style: state.lineStyle || 'solid', taper: (state.taper || [0, 0]).slice(), profile: state.profile || '', cap: state.cap || 'round', tipRound: state.tipRound, tipAngle: state.tipAngle, texture: state.texture });
    try { localStorage.setItem(BRUSH_KEY, JSON.stringify(list)); } catch (err) { /* private mode */ }
    renderBrushLib();
    setStatus(`Saved the brush "${name.trim()}"`);
  };
  $('lockFill').addEventListener('change', e => { state.lockFill = e.target.checked; });
  $('wandTol').addEventListener('change', e => { state.wandTol = Math.max(0, Math.min(255, +e.target.value || 0)); e.target.value = state.wandTol; saveSelSet(); });
  $('size').addEventListener('input', e => setSize(+e.target.value));
  $('alpha').addEventListener('input', e => {
    state.alpha = +e.target.value / 100;
    $('alphaVal').textContent = e.target.value;
  });
  $('shapeFill').addEventListener('change', e => { state.shapeFill = e.target.checked; });
  $('cornerR').addEventListener('input', e => { state.cornerR = Math.max(0, Math.min(1000, +e.target.value || 0)); });
  $('polySides').addEventListener('input', e => { state.polySides = Math.max(3, Math.min(24, Math.round(+e.target.value) || 5)); });
  $('polyStar').addEventListener('change', e => { state.polyStar = e.target.checked; $('starDepthBox').hidden = !state.polyStar; });
  $('starDepth').addEventListener('input', e => { state.starDepth = Math.max(0.05, Math.min(0.95, (+e.target.value || 50) / 100)); });
  $('smoothing').addEventListener('input', e => {
    state.smoothing = +e.target.value / 100;
    $('smoothVal').textContent = e.target.value;
  });
  $('pressure').addEventListener('change', e => { state.pressure = e.target.checked; });
  $('txtFont').addEventListener('change', e => { state.font = e.target.value; styleTextBox(); });
  $('txtSize').addEventListener('input', e => { state.fontSize = Math.max(6, Math.min(400, +e.target.value || 36)); styleTextBox(); });
  $('txtBold').addEventListener('change', e => { state.bold = e.target.checked; styleTextBox(); });
  $('txtItalic').addEventListener('change', e => { state.italic = e.target.checked; styleTextBox(); });
  $('txtAlign').addEventListener('change', e => { state.textAlign = e.target.value; });
  $('txtKind').addEventListener('change', e => { state.textKind = e.target.value; $('txtNameRow').hidden = e.target.value === 'static'; });
  $('txtName').addEventListener('change', e => { state.textName = e.target.value.trim().slice(0, 40); });
  $('txtName').addEventListener('keydown', e => e.stopPropagation());

  const sw = $('swatches');
  SWATCHES.forEach(c => {
    const b = document.createElement('button');
    b.style.background = c;
    b.title = c;
    b.onclick = () => setColor(c);
    sw.appendChild(b);
  });

  $('btnNew').onclick = () => { fillNewDefaults(); $('newDialog').showModal(); };
  onDialogOk('newDialog', async () => {
    if (await newFromTemplate()) return;
    const clamp = (v, lo, hi, def) => (Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.round(v))) : def);
    stopPlay();
    newProject(clamp(+$('newW').value, 16, 4096, 960), clamp(+$('newH').value, 16, 4096, 540),
               $('newBg').value, clamp(+$('newFps').value, 1, 60, 12));
    projectFile = null;
    updateTitle();
    noteChange(); // autosave now holds the new, empty project
  });
  const openAny = async () => {
    if (!desk) { $('fileInput').click(); return; }
    if (dirty && !confirm('Open another animation? Changes not saved to a file are lost (the autosave keeps them only until it is replaced).')) return;
    const f = await desk.openDialog().catch(err => { alert('Could not open the file: ' + err.message); return null; });
    if (f) openProject(f);
  };
  $('btnOpen').onclick = openAny;
  $('fileInput').addEventListener('change', e => {
    const f = e.target.files[0];
    if (f) openProject(f);
    e.target.value = '';
  });
  $('btnSave').onclick = () => saveProject();
  if (desk) {
    // Menu commands from the desktop app's menu bar
    const clickIt = id => () => { const b = $(id); if (b && !b.disabled) b.click(); };
    const commands = {
      new: clickIt('btnNew'), open: openAny, save: () => saveProject(), 'save-as': () => saveProject(true),
      export: () => openExport(), prefs: () => openPrefs(), document: () => openDoc(), shortcuts: () => openKeys(), tour: () => startTour(), sample: id => openSample(id), manual: () => openManual(), 'export-video': () => openExport('video'), 'export-gif': () => openExport('gif'),
      'export-webp': () => openExport('webp'), 'export-html': () => openExport('html'), 'export-svg': () => openExport('svg'), 'export-lottie': () => openExport('lottie'),
      find: () => openFind(), 'publish-settings': () => openPublish(), publish: () => publishNow(), 'test-movie': () => testMovie(), 'copy-layers': () => copyLayers(), 'paste-layers': () => pasteLayers(), 'save-template': () => { fillNewDefaults(); $('newDialog').showModal(); $('newSaveTpl').click(); },
      'export-png': () => openExport('png'), 'export-frames': () => openExport('frames'),
      'toggle-panels': () => toggleDock(), 'toggle-tools': () => togglePanel('tools'), 'toggle-timeline': () => togglePanel('timeline'), 'toggle-all-panels': toggleAllPanels, undo, redo, 'zoom-in': () => setZoom(state.zoom * 1.25), 'zoom-out': () => setZoom(state.zoom / 1.25), 'zoom-fit': zoomFit,
      'save-and-close': async () => { if (await saveProject()) desk.closeNow(); },
    };
    desk.onCommand((cmd, arg) => {
      if (document.querySelector('dialog[open]') && cmd !== 'save-and-close') return;
      if (commands[cmd]) commands[cmd](arg);
    });
    desk.onOpen(f => {
      if (dirty && !confirm(`Open "${f.name}"? Changes not saved to a file are lost.`)) return;
      openProject(f);
    });
  }
  $('btnUndo').onclick = undo;
  $('btnRedo').onclick = redo;

  $('btnFirst').onclick = () => goFrame(0);
  $('btnPrev').onclick = () => goFrame(state.frame - 1);
  $('btnNext').onclick = () => goFrame(state.frame + 1);
  $('btnLast').onclick = () => goFrame(state.frameCount - 1);
  $('btnPlay').onclick = togglePlay;
  $('btnAddFrame').onclick = () => { stopPlay(); insertFramesSel(); };
  $('btnKeyFrame').onclick = () => { stopPlay(); insertKeyframe(); };
  $('btnBlankKey').onclick = () => { stopPlay(); insertBlankKeyframe(); };
  $('btnDelFrame').onclick = () => { stopPlay(); removeFramesSel(); };
  $('btnDelDrawing').onclick = () => { stopPlay(); deletePicked(); };
  $('btnAddLayer').onclick = addLayer;
  $('btnAddFolder').onclick = addFolder;
  $('btnDelLayer').onclick = deleteLayer;
  $('btnLayerUp').onclick = () => moveLayer(1);
  $('btnLayerDown').onclick = () => moveLayer(-1);
  $('onion').addEventListener('change', e => { state.onion = e.target.checked; refresh(); });
  // Small pictures of keyframe drawings for the Preview frame view (made again after any change)
  let thumbSeq = -1, thumbs = new Map();
  function celThumb(c) {
    if (thumbSeq !== dataSeq) { thumbs = new Map(); thumbSeq = dataSeq; }
    let u = thumbs.get(c);
    if (!u) {
      const H = 40, W = Math.max(8, Math.round(H * state.w / state.h)), t = makeCanvas(W, H), g = t.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); g.drawImage(c, 0, 0, W, H);
      u = t.toDataURL('image/png'); thumbs.set(c, u);
    }
    return u;
  }
  function showFrameView() {
    const r = $('btnFrameView').getBoundingClientRect(), names = ['Tiny', 'Small', 'Normal', 'Medium', 'Large'];
    const on = b => (b ? '✓ ' : '');
    showMenu(r.left, r.bottom + 2, [
      ...TL_WIDTHS.map((w, i) => [on(FW === w && !tlView2.preview) + names[i], '', () => { FW = w; tlView2.preview = false; saveTlPrefs(); renderTimeline(); }, true]),
      '-',
      [on(tlView2.short) + 'Short rows', '', () => { tlView2.short = !tlView2.short; tlView2.preview = false; saveTlPrefs(); renderTimeline(); }, true],
      [on(tlView2.preview) + 'Preview (pictures in the frames)', '', () => { tlView2.preview = !tlView2.preview; if (tlView2.preview) FW = TL_WIDTHS[TL_WIDTHS.length - 1]; saveTlPrefs(); renderTimeline(); }, true],
      '-', ['Timeline settings…', 'double-tap the ruler', openTimelineSettings, true],
    ]);
  }
  $('btnFrameView').onclick = showFrameView;
  function setFrameWidth(dir) {
    const i = Math.max(0, Math.min(TL_WIDTHS.length - 1, TL_WIDTHS.indexOf(FW) + dir));
    if (TL_WIDTHS[i] === FW) return;
    FW = TL_WIDTHS[i];
    saveTlPrefs();
    renderTimeline();
    setStatus(`Timeline frames ${FW} px wide`);
  }
  $('btnTlNarrow').onclick = () => setFrameWidth(-1);
  $('btnTlWide').onclick = () => setFrameWidth(1);
  tlScroll.addEventListener('wheel', e => { if (e.ctrlKey) { e.preventDefault(); setFrameWidth(e.deltaY > 0 ? -1 : 1); } }, { passive: false });
  // Onion skin settings
  const onionUI = { before: $('onBefore'), after: $('onAfter'), colBefore: $('onColBefore'), colAfter: $('onColAfter'), alpha: $('onAlpha'), fade: $('onFade'), current: $('onCurrent') };
  function showOnionUI() {
    onionUI.before.value = onionSet.before; onionUI.after.value = onionSet.after;
    onionUI.colBefore.value = onionSet.colBefore; onionUI.colAfter.value = onionSet.colAfter;
    onionUI.alpha.value = Math.round(onionSet.alpha * 100); $('onAlphaVal').textContent = onionUI.alpha.value + '%';
    onionUI.fade.checked = onionSet.fade; onionUI.current.checked = onionSet.current; $('onOutline').checked = !!onionSet.outline;
  }
  function readOnionUI() {
    const n = (v, d) => Math.max(0, Math.min(30, Number.isFinite(+v) ? Math.round(+v) : d));
    onionSet.before = n(onionUI.before.value, 1); onionSet.after = n(onionUI.after.value, 1);
    onionSet.colBefore = onionUI.colBefore.value; onionSet.colAfter = onionUI.colAfter.value;
    onionSet.alpha = Math.max(0.05, Math.min(0.8, +onionUI.alpha.value / 100));
    onionSet.fade = onionUI.fade.checked; onionSet.current = onionUI.current.checked; onionSet.outline = $('onOutline').checked;
    $('onAlphaVal').textContent = Math.round(onionSet.alpha * 100) + '%';
    saveTlPrefs();
    if (!state.onion) { state.onion = true; $('onion').checked = true; }
    refresh();
  }
  Object.values(onionUI).forEach(el => el.addEventListener('input', readOnionUI));
  $('onOutline').addEventListener('change', readOnionUI);
  $('btnOnionSet').onclick = () => { showOnionUI(); $('onionDialog').showModal(); };
  $('onionDialog').querySelector('form').addEventListener('submit', e => {
    if (!e.submitter || e.submitter.value !== 'reset') return;
    e.preventDefault(); // Reset keeps the box open
    Object.assign(onionSet, ONION_DEFAULT);
    saveTlPrefs();
    showOnionUI();
    refresh();
  });
  $('loop').addEventListener('change', e => { state.loop = e.target.checked; render(); });
  $('fps').addEventListener('change', e => {
    state.fps = Math.max(1, Math.min(60, Math.round(+e.target.value) || 12));
    e.target.value = state.fps;
    markDirty();
    // sound clips change length in frames; replay so the timing uses the new speed
    if (state.playing) { stopPlay(); play(); } else refresh();
  });
  $('btnZoomIn').onclick = () => setZoom(state.zoom * 1.25);
  $('btnZoomOut').onclick = () => setZoom(state.zoom / 1.25);
  $('btnZoomFit').onclick = zoomFit;

  $('stageArea').addEventListener('wheel', e => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    zoomAt(state.zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1), e.clientX, e.clientY);
  }, { passive: false });

  const TOOL_KEYS = { w: 'width', d: 'warp', x: 'deco', j: 'rot3d', m: 'move3d', q: 'free', f: 'gradxf', n: 'line', u: 'ink', z: 'zoom', h: 'hand', p: 'pen', y: 'poly', b: 'brush', e: 'eraser', l: 'lasso', r: 'rect', o: 'ellipse', g: 'fill', i: 'picker', v: 'move', a: 'points', k: 'bone', s: 'select', t: 'text', c: 'camera' };
  document.addEventListener('keydown', e => {
    const typing = !!(e.target.matches && e.target.matches('input[type=number], input[type=text], textarea, select'));
    if ($('graphDialog').open && (e.ctrlKey || e.metaKey) && !typing && ['z', 'y'].includes(e.key.toLowerCase())) { // undo works in the graph editor
      e.preventDefault();
      if (e.key.toLowerCase() === 'y' || e.shiftKey) redo(); else undo();
      return;
    }
    if (document.querySelector('dialog[open]')) return;
    if (!typing && state.tool === 'pen' && penKey(e)) return;
    if (!typing && state.tool === 'points' && (e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'a') { e.preventDefault(); pickAllLines(); return; }
    if (!typing && handleSelectionKey(e)) return;
    // any other key (play, next frame, save…) puts a floating selection down first
    if (sel && !typing && !keepsSelection(e)) dropSelection(); // (a brush key keeps it, to paint inside it)
    if (!typing && !$('newDialog').open && runShortcut(e)) return;
    if (e.key === 'T' && e.shiftKey && !typing && !e.ctrlKey && !e.metaKey && !e.altKey) { openTweenDialog(); return; }
    const k = e.key.toLowerCase();
    const mod = e.ctrlKey || e.metaKey;
    if (mod && k === 's') { e.preventDefault(); saveProject(e.shiftKey); return; }
    if (typing || $('newDialog').open) return;
    if (mod && k === 'z' && !e.shiftKey) { e.preventDefault(); undo(); return; }
    if (mod && (k === 'y' || (k === 'z' && e.shiftKey))) { e.preventDefault(); redo(); return; }
    if (mod && e.shiftKey && k === 'e') { e.preventDefault(); openExport(); return; }
    if (mod && k === 'd') { e.preventDefault(); stopPlay(); insertKeyframe(); return; }
    if (mod && e.shiftKey && k === 'r') { e.preventDefault(); toggleView('rulers', 'Rulers'); return; }
    if (mod && k === 'r') { e.preventDefault(); $('importInput').click(); return; }
    if (mod && e.code === 'Quote') { e.preventDefault(); if (e.shiftKey) toggleView('snapGrid', 'Snap to grid'); else toggleView('grid', 'Grid'); return; }
    if (mod && e.code === 'Semicolon') { e.preventDefault(); if (e.shiftKey) toggleView('snapGuides', 'Snap to guides'); else toggleView('guides', 'Guides'); return; }
    if (e.key === 'F8' && !mod) { e.preventDefault(); convertToSymbol(); return; }
    if (mod && e.altKey && ['c', 'x', 'v', 'a'].includes(k)) {
      e.preventDefault(); stopPlay();
      if (k === 'c') copyFramesSel(false); else if (k === 'x') copyFramesSel(true); else if (k === 'v') pasteFramesSel(); else selectAllFrames();
      return;
    }
    if (e.altKey && !mod && e.key === 'Backspace') { e.preventDefault(); clearFramesSel(); return; }
    if (e.key === 'Escape' && $('frameMenu')) { closeFrameMenu(); return; }
    if (e.key === 'F4' && !mod && !e.altKey) { e.preventDefault(); if (e.shiftKey) toggleAllPanels(); else toggleDock(); return; }
    if (e.key === 'F2' && !mod && !e.altKey) { e.preventDefault(); togglePanel(e.shiftKey ? 'tools' : 'timeline'); return; }
    if (e.key === 'Escape' && editing) { exitSymbol(); return; }
    // Timeline keys, as in most animation programs: F5 frame, F6 keyframe, F7 blank keyframe.
    if (!mod && !e.altKey && /^F[567]$/.test(e.key)) {
      e.preventDefault(); // F5 would reload the page
      stopPlay();
      if (e.key === 'F5') { if (e.shiftKey) removeFramesSel(); else insertFramesSel(); }
      else if (e.key === 'F6') { if (e.shiftKey) clearKeyframe('key'); else insertKeyframe(); }
      else if (e.shiftKey) clearKeyframe('blank'); else insertBlankKeyframe();
      return;
    }
    if (mod && e.shiftKey && e.key === 'Enter') { e.preventDefault(); testMovie(); return; }
    if (mod && e.key === 'Enter') { e.preventDefault(); stopPlay(); goFrame(0); togglePlay(); return; }
    if (mod) return;
    if (e.key === ' ') { // hold Space and drag to move the view; a quick tap plays
      e.preventDefault();
      if (!e.repeat && !spaceHeld) { spaceHeld = true; spaceUsed = false; stage.style.cursor = 'grab'; }
      return;
    }
    if (e.key === 'Enter') { e.preventDefault(); togglePlay(); return; }
    if (e.shiftKey && (e.code === 'Comma' || e.code === 'Period')) { e.preventDefault(); stopPlay(); goKeyframe(e.code === 'Comma' ? -1 : 1); return; }
    if (e.key === ',') { e.preventDefault(); goFrame(state.frame - 1); return; }
    if (e.key === '.') { e.preventDefault(); goFrame(state.frame + 1); return; }
    if (NUDGE[e.key] && !e.altKey) { // the arrows never change the frame: they move what is selected, or the drawing
      if (e.target.matches && e.target.matches('input, [role=tab], .layer-row *')) return; // (a slider keeps its arrows)
      e.preventDefault(); stopPlay();
      const k = e.shiftKey ? 10 : 1;
      nudge(NUDGE[e.key][0] * k, NUDGE[e.key][1] * k);
      return;
    }
    if (e.key === 'Home') { goFrame(0); return; }
    if (e.key === 'End') { goFrame(state.frameCount - 1); return; }
    if (e.key === 'Insert') { stopPlay(); insertFramesSel(); return; }
    if (e.key === 'Delete' && e.shiftKey) { stopPlay(); removeFramesSel(); return; }
    if ((e.key === 'Delete' || e.key === 'Backspace') && !e.altKey && !e.shiftKey && !(e.target.matches && e.target.matches('input'))) { e.preventDefault(); stopPlay(); deletePicked(); return; }
    if (e.key === '[') { setSize(state.size - (state.size > 10 ? 2 : 1)); return; }
    if (e.key === ']') { setSize(state.size + (state.size >= 10 ? 2 : 1)); return; }
    if (e.key === '+' || e.key === '=') { setZoom(state.zoom * 1.25); return; }
    if (e.key === '-') { setZoom(state.zoom / 1.25); return; }
    if (e.key === '0') { zoomFit(); return; }
    if (TOOL_KEYS[k]) setTool(TOOL_KEYS[k]);
  });

  // ---------- Document settings: stage size, background, frame rate ----------
  const ANCHORS = { tl: [0, 0], t: [0.5, 0], tr: [1, 0], l: [0, 0.5], c: [0.5, 0.5], r: [1, 0.5], bl: [0, 1], b: [0.5, 1], br: [1, 1] };
  // The Document section at the top of Properties: frame rate, size and stage colour
  function updateDocPanel() {
    const set = (id, v) => { if (document.activeElement !== $(id)) $(id).value = v; };
    $('dpName').textContent = projectFile ? projectFile.name.replace(/\.ffa$/i, '') : 'Untitled';
    $('dpInfo').textContent = `${scenes.length > 1 ? `${scenes.length} scenes · ` : ''}${state.frameCount} frame${state.frameCount === 1 ? '' : 's'} · ${(state.frameCount / state.fps).toFixed(1)} s`;
    set('dpFps', state.fps); set('dpW', state.w); set('dpH', state.h); set('dpBg', state.bg);
  }
  function docChange(o) {
    if (editing) { setStatus('Click Done to leave the symbol first'); updateDocPanel(); return; }
    applyDoc({ w: state.w, h: state.h, fit: 'anchor', anchor: 'c', bg: state.bg, fps: state.fps, keep: true, ...o });
  }
  $('dpFps').addEventListener('change', () => { const v = Math.round(+$('dpFps').value); if (v >= 1 && v <= 60 && v !== state.fps) docChange({ fps: v }); else updateDocPanel(); });
  ['dpW', 'dpH'].forEach(id => $(id).addEventListener('change', () => {
    const w = Math.round(+$('dpW').value), hh = Math.round(+$('dpH').value);
    if (w >= 16 && w <= 4096 && hh >= 16 && hh <= 4096 && (w !== state.w || hh !== state.h)) docChange({ w, h: hh }); else updateDocPanel();
  }));
  $('dpBg').addEventListener('change', () => { if ($('dpBg').value !== state.bg) docChange({ bg: $('dpBg').value }); });
  ['dpFps', 'dpW', 'dpH'].forEach(id => $(id).addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') $(id).blur(); }));
  $('dpMore').onclick = () => openDoc();
  // ---------- Transform section: exact scale, rotation, skew and flips for what you have picked ----------
  function xfTarget() {
    const l = curLayer();
    if (!l) return null;
    if (sel && sel.layer === l && sel.frame === state.frame) return { kind: 'sel', what: 'the selection' };
    if (l.inst && state.frame >= l.inst.start && state.frame <= l.inst.end) return { kind: 'inst', layer: l, what: `the symbol copy "${l.name}"` };
    if (['points', 'select'].includes(state.tool) && vsel && vsel.cel === l.cels[state.frame] && vPicked().length) return { kind: 'vec', layer: l, list: vPicked(), what: `${vPicked().length} picked line${vPicked().length === 1 ? '' : 's'}` };
    const T = l.type !== 'folder' && !l.skin && !tweenAt(l, state.frame) ? ftTarget(l, state.frame) : null;
    if (T) return { kind: T.kind === 'vec' ? 'vec' : 'pix', layer: l, list: T.list, T, what: T.kind === 'vec' ? 'every line on this frame' : 'the drawing on this frame' };
    return null;
  }
  function updateXfPanel() {
    const t = ['points', 'select', 'move', 'free'].includes(state.tool) ? xfTarget() : null;
    $('xfPanel').hidden = !t;
    if (!t) return;
    $('xfWhat').textContent = `Changes ${t.what}.`;
    $('xfCopy').disabled = !(t.kind === 'vec' || t.kind === 'inst');
  }
  function applyXf(copy, flip) {
    const t = xfTarget();
    if (!t) return;
    let sx = (+$('xfW').value || 100) / 100, sy = ($('xfLink').checked ? sx : (+$('xfH').value || 100) / 100);
    let rot = +$('xfRot').value || 0, skew = +$('xfSkew').value || 0;
    if (flip) { sx = flip === 'h' ? -1 : 1; sy = flip === 'v' ? -1 : 1; rot = 0; skew = 0; }
    const r = rot * Math.PI / 180, k = Math.tan(Math.max(-80, Math.min(80, skew)) * Math.PI / 180), co = Math.cos(r), si = Math.sin(r);
    // rotate × skew × scale, about the middle of what is picked
    const L = [co * sx + -si * 0, si * sx, (co * k - si) * sy, (si * k + co) * sy];
    const about = (cx, cy) => [L[0], L[1], L[2], L[3], cx - L[0] * cx - L[2] * cy, cy - L[1] * cx - L[3] * cy];
    if (t.kind === 'sel') {
      if (skew) setStatus('A selection can be scaled, turned and flipped; skew works on vector lines and drawings');
      if (flip) { flipSelection(flip === 'h'); return; }
      selStep();
      sel.T.sx *= sx; sel.T.sy *= sy; sel.T.rot = Math.round((sel.T.rot + rot) * 10) / 10; render(); updateSelPanel(); return;
    }
    if (t.kind === 'inst') {
      const l = t.layer, k0 = instAt(l.inst, state.frame), s2 = Math.max(0.01, k0.s * Math.sqrt(Math.abs(sx * sy)));
      if (copy) { duplicateLayer(); }
      const L2 = curLayer();
      setInstKey(L2, state.frame, { x: k0.x, y: k0.y, s: s2, rot: k0.rot + rot, alpha: k0.alpha, rx: k0.rx || 0, ry: (k0.ry || 0) + (sx < 0 ? 180 : 0) + (sy < 0 ? 0 : 0) }, 'Transform');
      return;
    }
    if (t.kind === 'vec') {
      const v = t.layer.cels[state.frame].vec, B = shapesBox(v, t.list), M = about((B.x0 + B.x1) / 2, (B.y0 + B.y1) / 2);
      const after = cloneVec(v);
      const targets = copy ? t.list.map(i => { const c2 = cloneVec([v[i]])[0]; delete c2.grp; after.push(c2); return after.length - 1; }) : t.list;
      targets.forEach(i => transformShape(after[i], M, rot));
      commit(vecAction(copy ? 'Transform a copy' : 'Transform', t.layer, state.frame, v, after));
      return;
    }
    // a painted drawing: through the Free transform mesh
    const B = t.T.B, cx = (B.x0 + B.x1) / 2, cy = (B.y0 + B.y1) / 2, M = about(cx, cy);
    const G = ftGrid0(B).map(rw => rw.map(([x, y]) => [M[0] * x + M[2] * y + M[4], M[1] * x + M[3] * y + M[5]]));
    const d = { layer: t.layer, f: state.frame, T: t.T, G, before: celData(t.layer, state.frame), src: copyCanvas(t.T.cel) };
    ftApply(d, true);
    commit(celAction('Transform', t.layer, state.frame, d.before, t.T.cel.getContext('2d').getImageData(0, 0, state.w, state.h)));
  }
  $('xfApply').onclick = () => applyXf(false);
  $('xfCopy').onclick = () => applyXf(true);
  $('xfFlipH').onclick = () => applyXf(false, 'h');
  $('xfFlipV').onclick = () => applyXf(false, 'v');
  $('xfLink').addEventListener('change', () => { $('xfH').disabled = $('xfLink').checked; });
  $('xfW').addEventListener('input', () => { if ($('xfLink').checked) $('xfH').value = $('xfW').value; });
  ['xfW', 'xfH', 'xfRot', 'xfSkew'].forEach(id => $(id).addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); applyXf(false); } }));
  $('xfH').disabled = true;
  // ---------- Info: where the pointer is, the colour under it, the size of what is picked ----------
  let infoQueued = false;
  function updateInfo() {
    infoQueued = false;
    if ($('dockBody').dataset.show !== 'props' || $('infoPanel').classList.contains('folded')) return;
    const p = lastPointer;
    if (p) {
      $('inX').textContent = Math.round(p.x); $('inY').textContent = Math.round(p.y);
      const x = Math.floor(p.x), y = Math.floor(p.y);
      if (x >= 0 && y >= 0 && x < state.w && y < state.h) {
        const d = stage.getContext('2d').getImageData(x, y, 1, 1).data, hx = '#' + [d[0], d[1], d[2]].map(v => v.toString(16).padStart(2, '0')).join('');
        $('inCol').textContent = `${hx}  ${Math.round(d[3] / 2.55)}%`; $('inSw').style.background = hx;
      } else { $('inCol').textContent = '–'; $('inSw').style.background = 'transparent'; }
    }
    const t = xfTarget();
    let size = '–';
    if (t && t.kind === 'sel') size = `${Math.round(sel.box.w * Math.abs(sel.T.sx))} × ${Math.round(sel.box.h * Math.abs(sel.T.sy))}`;
    else if (t && t.kind === 'vec') { const B = shapesBox(t.layer.cels[state.frame].vec, t.list); size = `${Math.round(B.x1 - B.x0)} × ${Math.round(B.y1 - B.y0)}`; }
    else if (t && t.kind === 'pix') size = `${Math.round(t.T.B.x1 - t.T.B.x0)} × ${Math.round(t.T.B.y1 - t.T.B.y0)}`;
    else if (t && t.kind === 'inst') { const k = instAt(t.layer.inst, state.frame); size = `${Math.round(k.s * 100)}%, ${Math.round(k.rot)}°`; }
    $('inSize').textContent = size;
  }
  stage.addEventListener('pointermove', () => { if (!infoQueued) { infoQueued = true; requestAnimationFrame(updateInfo); } });
  // ---------- Frame picker: choose the symbol frame a copy shows ----------
  function openFramePicker() {
    const l = curLayer();
    if (!l || !l.inst) return;
    const inst = l.inst, n = Math.min(240, symFrames(inst.sym)), here = symFrameFor(inst, state.frame, true);
    $('fpInfo').textContent = `"${inst.sym.name}" has ${symFrames(inst.sym)} frame${symFrames(inst.sym) === 1 ? '' : 's'}. Click one: the copy shows it from frame ${state.frame + 1} on (a key is set here).`;
    const grid = $('fpGrid');
    grid.innerHTML = '';
    for (let f = 0; f < n; f++) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = f === here ? 'on' : ''; b.setAttribute('role', 'option'); b.setAttribute('aria-selected', String(f === here));
      const W = 100, H = Math.max(8, Math.round(100 * state.h / state.w)), c2 = makeCanvas(W, H), g = c2.getContext('2d');
      g.scale(W / state.w, H / state.h); drawFrameLayers(g, f, { depth: 1, still: true }, inst.sym.layers);
      const img = document.createElement('img'); img.src = c2.toDataURL(); img.alt = '';
      const lab = document.createElement('span'); lab.textContent = `Frame ${f + 1}`;
      b.append(img, lab);
      b.onclick = () => { $('fpDialog').close(); pickSymFrame(l, f); };
      grid.appendChild(b);
    }
    $('fpDialog').showModal();
  }
  function pickSymFrame(layer, sf) {
    const inst = layer.inst, f = state.frame, before = { keys: inst.keys, mode: inst.mode };
    const old = inst.keys.find(k => k.f === f), k = keyedAt(inst, f);
    const keys = old ? inst.keys.map(q => (q === old ? { ...q, sf } : q)) : inst.keys.concat({ f, x: k.x, y: k.y, s: k.s, rot: k.rot, alpha: k.alpha, ease: 'linear', ...(k.rx ? { rx: k.rx } : {}), ...(k.ry ? { ry: k.ry } : {}), sf }).sort((a, b) => a.f - b.f);
    commit({ label: 'Pick symbol frame', do() { inst.keys = keys; inst.mode = 'single'; }, undo() { inst.keys = before.keys; inst.mode = before.mode; } });
    setStatus(`"${layer.name}" shows symbol frame ${sf + 1} from frame ${f + 1} on`);
  }
  $('ipFramePick').onclick = openFramePicker;
  function docOpts() {
    const num = (id, lo, hi, d) => Math.max(lo, Math.min(hi, Math.round(+$(id).value) || d));
    return {
      w: num('docW', 16, 4096, state.w), h: num('docH', 16, 4096, state.h), fit: $('docFit').value, anchor: $('docAnchor').value,
      bg: $('docBg').value, fps: num('docFps', 1, 60, state.fps), keep: $('docKeep').checked,
    };
  }
  function updateDocInfo() {
    const o = docOpts(), sized = o.w !== state.w || o.h !== state.h, timed = o.fps !== state.fps;
    $('docFitRow').hidden = !sized;
    $('docAnchorRow').hidden = !sized || o.fit === 'scale';
    $('docKeepRow').hidden = !timed;
    const notes = [];
    if (timed) {
      const sec = n => (n / o.fps).toFixed(n / o.fps < 10 ? 2 : 1) + ' s';
      if (o.keep) {
        const n = Math.max(1, Math.round(state.frameCount * o.fps / state.fps));
        notes.push(`${state.frameCount} frames at ${state.fps} fps become ${n} frames at ${o.fps} fps (${sec(n)}), in every scene and symbol.` +
          (o.fps < state.fps ? ' With fewer frames, keys that land on the same frame are merged: the later one is kept.' : ''));
      } else notes.push(`The animation plays ${o.fps > state.fps ? 'faster' : 'slower'}: ${state.frameCount} frames last ${sec(state.frameCount)}.`);
    }
    if (sized) notes.push(o.fit === 'scale' ? `Drawings, symbols, the camera and guides are scaled by ${Math.round(Math.min(o.w / state.w, o.h / state.h) * 100)}% and centred.` : 'Drawings keep their size; the stage grows or shrinks around them.');
    if (sized || (timed && o.keep)) notes.push('Undo (Ctrl+Z) brings the old settings back; the undo steps from before are cleared.');
    $('docInfo').textContent = notes.join(' ');
  }
  function openDoc() {
    if (document.querySelector('dialog[open]')) return;
    if (editing) exitSymbol();
    stopPlay();
    $('docW').value = state.w; $('docH').value = state.h; $('docBg').value = state.bg; $('docFps').value = state.fps;
    $('docKeep').checked = true;
    updateDocInfo();
    $('docDialog').showModal();
  }
  ['docW', 'docH', 'docFit', 'docAnchor', 'docFps', 'docKeep'].forEach(id => $(id).addEventListener('input', updateDocInfo));
  $('btnDoc').onclick = openDoc;
  $('docDialog').querySelector('form').addEventListener('submit', e => {
    if (!e.submitter || e.submitter.value !== 'ok') return;
    const o = docOpts();
    setTimeout(() => applyDoc(o), 0); // after the box has closed
  });
  async function applyDoc(o) {
    const sized = o.w !== state.w || o.h !== state.h, retime = o.fps !== state.fps && o.keep;
    if (!sized && !retime) { // only the background or the playing speed: a normal undo step
      const before = { bg: state.bg, fps: state.fps }, after = { bg: o.bg, fps: o.fps };
      if (before.bg === after.bg && before.fps === after.fps) return;
      const set = v => { state.bg = v.bg; state.fps = v.fps; $('fps').value = v.fps; };
      commit({ label: 'Document settings', do() { set(after); }, undo() { set(before); } });
      return;
    }
    commitText();
    if (sel) dropSelection();
    setStatus('Changing the document…');
    await new Promise(r => setTimeout(r, 30)); // let the message show
    try {
      const old = projectFileData(), next = await reshapeProject(JSON.parse(JSON.stringify(old)), o);
      const load = async (data, undoList, redoList) => {
        await loadProjectData(data);
        undoStack = undoList; redoStack = redoList;
        markDirty();
        refresh();
      };
      const entry = {
        label: 'Document settings',
        do() { load(next, [entry], []); },
        undo() { load(old, [], [entry]); },
      };
      await load(next, [entry], []);
      setStatus(`The document is now ${o.w}×${o.h}, ${o.fps} fps, ${state.frameCount} frames`);
    } catch (err) {
      alert('Could not change the document: ' + err.message);
    }
  }
  // Works on the saved form of the project (every scene and symbol): re-times the frames to the
  // new frame rate and moves or scales everything to the new stage size.
  async function reshapeProject(d, o) {
    const ow = d.width, oh = d.height, nw = o.w, nh = o.h;
    const r = o.keep ? o.fps / d.fps : 1, M = f => Math.round(f * r);
    let s = 1, dx = 0, dy = 0;
    if (nw !== ow || nh !== oh) {
      if (o.fit === 'scale') { s = Math.min(nw / ow, nh / oh); dx = (nw - ow * s) / 2; dy = (nh - oh * s) / 2; }
      else { const [ax, ay] = ANCHORS[o.anchor] || ANCHORS.c; dx = Math.round((nw - ow) * ax); dy = Math.round((nh - oh) * ay); }
    }
    const geo = nw !== ow || nh !== oh;
    const T = [s, 0, 0, s, dx, dy];                                       // the stage
    const Ts = [s, 0, 0, s, nw / 2 - s * ow / 2, nh / 2 - s * oh / 2];    // inside symbols: their centre stays the centre
    const TsInv = affInv(Ts);
    const imgs = new Map();
    const moveImg = async (url, A) => {
      const key = A.join() + url;
      if (!imgs.has(key)) imgs.set(key, (async () => {
        const img = await loadImage(url), c = makeCanvas(nw, nh), g = c.getContext('2d');
        g.setTransform(...A);
        g.drawImage(img, 0, 0);
        return c.toDataURL('image/png');
      })());
      return imgs.get(key);
    };
    const mq = q => { const [x, y] = affPt(A0, q[0], q[1]), n = [x, y, q[2]]; for (let i = 3; i < q.length; i++) n.push(q[i] * s); return n; };
    let A0 = null;
    const moveVec = (v, A) => { A0 = A; return v.map(sh => ({
      ...sh, size: (sh.size || 0) * s,
      pts: sh.pts.map(mq), ...(sh.holes ? { holes: sh.holes.map(H => H.map(mq)) } : {}),
    })); };
    const byF = (list, map) => { // keys moved to new frames; two on one frame: the later one stays
      const out = new Map();
      list.forEach(k => out.set(map(k.f), { ...k, f: map(k.f) }));
      return [...out.values()].sort((a, b) => a.f - b.f);
    };
    async function layers(list, fc, nfc, A) {
      const Mc = f => Math.min(nfc - 1, M(f)); // the last frame stays the last frame
      for (const ld of list || []) {
        if (r !== 1) {
          const old = ld.cels || [], has = [];
          for (let f = 0; f < fc; f++) has[f] = old[f] === true ? !!has[f - 1] : !!old[f];
          const cels = new Array(nfc).fill(null), vecs = ld.vecs ? new Array(nfc).fill(null) : null, texts = ld.texts ? new Array(nfc).fill(null) : null;
          let src = 0;
          for (let g = 0; g < nfc; g++) {
            while (src + 1 < fc && M(src + 1) <= g) src++;
            if (M(src) === g) {
              let pick = src; // the latest key landing on this frame
              for (let f = src; f >= 0 && M(f) === g; f--) if (old[f] !== true) { pick = f; break; }
              cels[g] = old[pick] === undefined ? null : old[pick];
              if (vecs && old[pick] && old[pick] !== true) vecs[g] = ld.vecs[pick] || null;
              if (texts && old[pick] && old[pick] !== true) texts[g] = ld.texts[pick] || null;
            } else cels[g] = has[src] ? true : null;
          }
          ld.cels = cels;
          if (vecs) ld.vecs = vecs;
          if (texts) ld.texts = texts;
          if (Number.isInteger(ld.tail)) ld.tail = Math.max(0, M(ld.tail + 1) - 1);
          if (Array.isArray(ld.blanks)) ld.blanks = [...new Set(ld.blanks.map(M))];
          ld.tweens = (ld.tweens || []).map(t => ({
            ...t, start: Mc(t.start), end: Mc(t.end),
            mid: byF(t.mid || [], Mc).filter(m => m.f > Mc(t.start) && m.f < Mc(t.end)),
          })).filter(t => t.end > t.start);
          if (ld.inst) {
            const i = ld.inst;
            i.start = Mc(i.start); i.end = Math.min(nfc - 1, Math.max(i.start, M(i.end + 1) - 1));
            i.keys = byF(i.keys || [], Mc);
            i.first = M(i.first || 0);
          }
          if (ld.skin && ld.skin.poses) ld.skin.poses = byF(ld.skin.poses, Mc);
        }
        if (geo) {
          ld.cels = await Promise.all((ld.cels || []).map(v => (typeof v === 'string' ? moveImg(v, A) : v)));
          if (ld.vecs) ld.vecs = ld.vecs.map(v => (Array.isArray(v) ? moveVec(v, A) : v));
          if (ld.texts) ld.texts = ld.texts.map(v => (Array.isArray(v) ? v.map(t => { const [x, y] = affPt(A, t.x, t.y); return { ...t, x, y, size: t.size * s }; }) : v));
          if (ld.skin) {
            if (Array.isArray(ld.skin.rest)) ld.skin.rest = moveVec(ld.skin.rest, A);
            (ld.skin.joints || []).forEach(j => { [j.x, j.y] = affPt(A, j.x, j.y); });
          }
          (ld.tweens || []).forEach(t => {
            [t.from, t.to, ...(t.mid || [])].forEach(k => { if (k) { k.x = (k.x || 0) * s; k.y = (k.y || 0) * s; } });
            if (t.hints) t.hints.forEach(hh => { hh.a = affPt(A, hh.a[0], hh.a[1]); hh.b = affPt(A, hh.b[0], hh.b[1]); });
          });
          if (ld.inst) {
            const i = ld.inst;
            (i.keys || []).forEach(k => { [k.x, k.y] = affPt(A, k.x, k.y); });
            if (i.pivot) i.pivot = i.pivot.map(v => v * s);
            if (i.base) i.base = affMul(affMul(A, i.base), TsInv);
          }
        }
      }
    }
    for (const sd of d.symbols || []) {
      const fc = Math.max(1, sd.frameCount | 0), nfc = Math.max(1, M(fc));
      await layers(sd.layers, fc, nfc, Ts);
      sd.frameCount = nfc;
    }
    for (const sc of [d].concat(d.scenes || [])) {
      const fc = Math.max(1, sc.frameCount | 0), nfc = Math.max(1, M(fc));
      await layers(sc.layers, fc, nfc, T);
      sc.frameCount = nfc;
      sc.frame = Math.min(nfc - 1, M(sc.frame || 0));
      sc.camera = byF(sc.camera || [], f => Math.min(nfc - 1, M(f)));
      if (geo) sc.camera.forEach(k => { const [x, y] = affPt(T, ow / 2 + k.x, oh / 2 + k.y); k.x = x - nw / 2; k.y = y - nh / 2; });
      const labels = new Map();
      (sc.labels || []).forEach(x => { if (!labels.has(M(x.f))) labels.set(M(x.f), { ...x, f: Math.min(nfc - 1, M(x.f)) }); });
      sc.labels = [...labels.values()];
      if (sc.range) { const a = M(sc.range.a), b = Math.max(a, M(sc.range.b + 1) - 1); sc.range = { a: Math.min(a, nfc - 1), b: Math.min(b, nfc - 1) }; }
      (sc.sounds || []).forEach(x => { x.start = M(x.start || 0); });
    }
    if (geo && d.guides) d.guides = { x: (d.guides.x || []).map(v => v * s + dx), y: (d.guides.y || []).map(v => v * s + dy) };
    d.width = nw; d.height = nh; d.fps = o.fps; d.background = o.bg;
    return d;
  }

  // ---------- Help: tour, sample animation ----------
  const TOUR_KEY = 'freeframe-tour';
  const TOUR_FULL = [
    { el: null, title: 'Welcome to Animation', text: 'A quick look round, in 8 short steps. Use the arrow keys or the buttons; Esc closes the tour. You can start it again from the ? button.' },
    { el: '#toolbar', title: 'Tools', text: 'Brush, eraser, shapes, pen, fill, text, the Move tool for symbols and more. Each has a key, shown when you point at it (B is the brush).' },
    { el: '#stageArea', title: 'The canvas', text: 'Draw here. Ctrl+wheel zooms, Space+drag moves the view. The View menu turns on rulers, a grid, guides and snapping.' },
    { el: '#timelinePanel', title: 'The timeline', text: 'Each row is a layer, each cell a frame. F6 adds a keyframe (a new drawing), F5 makes the drawing last longer. Press Enter to play, and turn on onion skin to see the frames around this one.' },
    { el: '#dock', title: 'Properties', text: 'Settings for what you are doing: brush and colour, the selected shape, symbol copies (motion, effects, 3D tilt), sounds, the camera. Click a panel title to fold it.' },
    { el: '.dock-tabs', title: 'Library, Scenes and History', text: 'The tabs at the top of the panels. Scenes play one after another. The Library keeps your symbols. History lets you jump back several steps at once.' },
    { el: '#btnExport', title: 'Export', text: 'Make a video (up to 4K), a GIF, animated WebP or PNG, a web page that plays your animation, or PNG pictures.' },
    { el: '#btnHelp', title: 'Help and preferences', text: 'Open the sample animation to see how it is made, change keyboard shortcuts, or switch to the light theme with the ⚙ button. Have fun!' },
  ];
  const TOUR_SIMPLE = [
    { el: null, title: 'Welcome to Animation', text: 'A quick look round, in 5 short steps. You can start it again from ☰ → Help.' },
    { el: '#ssRail', title: 'Tools', text: 'Brush, pencil, eraser, fill, lasso, move, text and shapes. Tap the colour circle for colours; the slider sets the size. Tap the brush again for all its settings.' },
    { el: '#stageArea', title: 'The canvas', text: 'Draw with a finger or a stylus. Pinch with two fingers to zoom and drag to move. Tap with two fingers to undo, with three to redo.' },
    { el: '#ssStrip', title: 'Frames', text: 'Each picture is a frame. + adds an empty frame after this one, the copy button copies this frame, and ▶ plays your animation. Turn on onion skin (top right) to see the frames before and after.' },
    { el: '#ssMenuBtn', title: 'Everything else', text: 'Layers are at the top right. ☰ has New, Open, Save, Export, all the settings and "Full interface", the complete layout with the timeline and every tool. Have fun!' },
  ];
  let TOUR = TOUR_FULL;
  let tour = null;
  function startTour() {
    TOUR = simpleOn ? TOUR_SIMPLE : TOUR_FULL;
    if (document.querySelector('dialog[open]')) return;
    endTour();
    stopPlay();
    const blocker = document.createElement('div'); blocker.className = 'tour-blocker';
    const spot = document.createElement('div'); spot.className = 'tour-spot';
    const card = document.createElement('div'); card.className = 'tour-card';
    card.setAttribute('role', 'dialog'); card.setAttribute('aria-modal', 'true'); card.setAttribute('aria-labelledby', 'tourTitle');
    document.body.append(blocker, spot, card);
    tour = { i: 0, blocker, spot, card };
    blocker.onclick = () => showTourStep(tour.i + 1);
    showTourStep(0);
  }
  function endTour(done = true) {
    if (!tour) return;
    tour.blocker.remove(); tour.spot.remove(); tour.card.remove();
    tour = null;
    if (done) try { localStorage.setItem(TOUR_KEY, '1'); } catch (e) { /* private mode */ }
  }
  function showTourStep(i) {
    if (!tour) return;
    if (i >= TOUR.length) { endTour(); return; }
    i = Math.max(0, i);
    tour.i = i;
    const step = TOUR[i], { spot, card } = tour;
    const el = step.el && document.querySelector(step.el);
    const r = el && !el.hidden && el.getBoundingClientRect();
    const has = r && r.width > 0 && r.height > 0;
    if (has) Object.assign(spot.style, { display: '', left: r.left - 4 + 'px', top: r.top - 4 + 'px', width: r.width + 8 + 'px', height: r.height + 8 + 'px' });
    else Object.assign(spot.style, { display: '', left: '50%', top: '50%', width: '0px', height: '0px' });
    card.innerHTML = '';
    const h = document.createElement('h4'); h.id = 'tourTitle'; h.textContent = step.title;
    const p = document.createElement('p'); p.textContent = step.text;
    const menu = document.createElement('menu');
    const count = document.createElement('span'); count.className = 'tour-step grow'; count.textContent = `${i + 1} of ${TOUR.length}`;
    const mk = (label, fn, primary) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = label; if (primary) b.className = 'primary'; b.onclick = fn; return b; };
    const skip = mk(i === TOUR.length - 1 ? 'Close' : 'Skip tour', () => endTour());
    const back = mk('Back', () => showTourStep(i - 1)); back.disabled = i === 0;
    const next = mk(i === TOUR.length - 1 ? 'Done' : 'Next', () => showTourStep(i + 1), true);
    menu.append(count, skip, back, next);
    card.append(h, p, menu);
    // put the card beside the highlighted part, inside the window
    const z = uiScale, W = window.innerWidth, H = window.innerHeight, cw = 330 * z, ch = card.getBoundingClientRect().height || 170 * z;
    let x = W / 2 - cw / 2, y = H / 2 - ch / 2;
    if (has) {
      if (r.right + 16 + cw < W) { x = r.right + 16; y = r.top; }
      else if (r.left - 16 - cw > 0) { x = r.left - 16 - cw; y = r.top; }
      else if (r.bottom + 16 + ch < H) { x = r.left; y = r.bottom + 16; }
      else { x = r.left; y = r.top - 16 - ch; }
    }
    x = Math.max(8, Math.min(W - cw - 8, x)); y = Math.max(8, Math.min(H - ch - 8, y));
    card.style.left = x / z + 'px'; card.style.top = y / z + 'px';
    next.focus();
  }
  window.addEventListener('keydown', e => {
    if (!tour) return;
    if (e.key === 'Escape') endTour();
    else if (e.key === 'ArrowRight' || e.key === 'Enter') showTourStep(tour.i + 1);
    else if (e.key === 'ArrowLeft') showTourStep(tour.i - 1);
    else if (e.key !== 'Tab') return;
    if (e.key !== 'Tab') { e.preventDefault(); e.stopPropagation(); }
  }, true);
  window.addEventListener('resize', () => { if (tour) showTourStep(tour.i); });

  // A small finished animation to look at and take apart: a ball (a symbol) bouncing over a hill.
  const SAMPLES = [
    { id: 'ball', name: 'Bouncing ball', about: 'A symbol ("Ball") with motion keys, over a vector background. Press Enter to play; pick the Ball layer to see its keys.' },
    { id: 'menu', name: 'Button menu (interactive web page)', about: 'A Play button on a menu frame that stops. Export it as a Web page and click the button: the ball runs, then the page comes back to the menu.' },
    { id: 'morph', name: 'Shape morph and mask reveal', about: 'A square that turns into a star (shape tween), and a stripy picture revealed through a growing circle (a mask layer with its own shape tween).' },
    { id: 'arm', name: 'Waving arm (bones)', about: 'A vector arm bent by three bones with pose keys. Pick the Arm layer and the Bone tool (K) to pose it on other frames.' },
    { id: 'talk', name: 'Talking face (sound and lip sync)', about: 'A face that speaks a made-up voice. The Mouth symbol has six mouth drawings; Lip sync (6 shapes, from speech sounds) picked one for each frame. Press Enter to play with sound.' },
  ];
  // Pictures for the samples: drawn here, so nothing needs to be loaded
  function samplePic(w, h, draw) { const c = makeCanvas(w, h); draw(c.getContext('2d')); return c.toDataURL('image/png'); }
  function sampleProject(id = 'ball') {
    if (id === 'menu') return sampleMenu();
    if (id === 'morph') return sampleMorph();
    if (id === 'arm') return sampleArm();
    if (id === 'talk') return sampleTalk();
    const N = 48, dot = makeCanvas(1, 1).toDataURL('image/png');
    const ring = (cx, cy, r, n) => Array.from({ length: n }, (_, i) => { const a = i / n * 2 * Math.PI; return [Math.round((cx + r * Math.cos(a)) * 10) / 10, Math.round((cy + r * Math.sin(a)) * 10) / 10, 1]; });
    const shape = (pts, o) => ({ pts, color: '#000000', size: 3, alpha: 1, closed: true, smooth: false, line: true, fill: null, fillAlpha: 1, ...o });
    const vecLayer = (name, shapes, n) => ({ name, visible: true, locked: false, type: 'normal', vector: true, tweens: [], cels: [dot].concat(Array(n - 1).fill(true)), vecs: [shapes].concat(Array(n - 1).fill(null)) });
    const key = (f, x, y, rot, ease) => ({ f, x, y, s: 1, rot, alpha: 1, ease });
    return {
      app: APP_ID, version: FILE_VERSION, width: 960, height: 540, background: '#e0f2fe', fps: 24,
      frameCount: N, frame: 0, sceneName: 'Bouncing ball', labels: [{ f: 0, name: 'Bounce' }],
      layers: [
        vecLayer('Background', [
          shape(ring(820, 110, 50, 24), { line: false, fill: '#fde047', smooth: true }),
          shape([[0, 450, 1], [960, 450, 1], [960, 540, 1], [0, 540, 1]], { line: false, fill: '#86efac' }),
        ], N),
        {
          name: 'Ball', visible: true, locked: false, type: 'normal', tweens: [], cels: Array(N).fill(null),
          inst: {
            sym: 1, start: 0, end: N - 1, first: 0, mode: 'loop', tint: '#ffffff', tintAmt: 0,
            keys: [key(0, 100, 80, 0, 'in'), key(12, 280, 410, 120, 'out'), key(24, 460, 150, 240, 'in'), key(36, 640, 410, 360, 'out'), key(47, 820, 230, 450, 'linear')],
          },
        },
      ],
      sounds: [],
      symbols: [{ id: 1, name: 'Ball', frameCount: 1, layers: [vecLayer('Layer 1', [
        shape(ring(480, 270, 40, 20), { smooth: true, fill: '#ef4444', color: '#7f1d1d' }),
        shape([[452, 262, 1], [480, 250, 1], [508, 262, 1]], { closed: false, smooth: true, color: '#fecaca', size: 5 }),
      ], 1)] }],
    };
  }
  const sampleBits = () => {
    const dot = makeCanvas(1, 1).toDataURL('image/png');
    const ring = (cx, cy, r, n) => Array.from({ length: n }, (_, i) => { const a = i / n * 2 * Math.PI; return [Math.round((cx + r * Math.cos(a)) * 10) / 10, Math.round((cy + r * Math.sin(a)) * 10) / 10, 1]; });
    const shape = (pts, o) => ({ pts, color: '#000000', size: 3, alpha: 1, closed: true, smooth: false, line: true, fill: null, fillAlpha: 1, ...o });
    const rect = (x0, y0, x1, y1, o) => shape([[x0, y0, 1], [x1, y0, 1], [x1, y1, 1], [x0, y1, 1]], o);
    const layer = (name, o) => ({ name, visible: true, locked: false, type: 'normal', tweens: [], ...o });
    return { dot, ring, shape, rect, layer };
  };
  function sampleMenu() {
    const N = 24, { dot, ring, shape, rect, layer } = sampleBits();
    const label = (text, size, color) => samplePic(960, 540, g => { g.fillStyle = color; g.font = `bold ${size}px system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 480, 270); });
    const btn = col => [rect(400, 240, 560, 300, { fill: col, color: '#1e3a8a', size: 3 })];
    return {
      app: APP_ID, version: FILE_VERSION, width: 960, height: 540, background: '#f1f5f9', fps: 12, frameCount: N, frame: 0,
      labels: [{ f: 0, name: 'menu', stop: true }, { f: 1, name: 'show' }],
      layers: [
        layer('Background', { vector: true, cels: [dot].concat(Array(N - 1).fill(true)), vecs: [[rect(0, 440, 960, 540, { line: false, fill: '#cbd5e1' })]].concat(Array(N - 1).fill(null)) }),
        layer('Title', { cels: [samplePic(960, 540, g => { g.fillStyle = '#0f172a'; g.font = 'bold 44px system-ui, sans-serif'; g.textAlign = 'center'; g.fillText('My little show', 480, 170); })].concat(Array(N - 1).fill(null)) }),
        layer('Play button', { cels: Array(N).fill(null), inst: { sym: 1, start: 0, end: 0, first: 0, mode: 'loop', tint: '#ffffff', tintAmt: 0, keys: [{ f: 0, x: 480, y: 300, s: 1, rot: 0, alpha: 1 }], action: { do: 'goPlay', to: 'show' } } }),
        layer('Ball', { cels: Array(N).fill(null), inst: { sym: 2, start: 1, end: N - 1, first: 0, mode: 'loop', tint: '#ffffff', tintAmt: 0,
          keys: [{ f: 1, x: 80, y: 400, s: 1, rot: 0, alpha: 1, ease: 'out' }, { f: 12, x: 480, y: 160, s: 1, rot: 180, alpha: 1, ease: 'in' }, { f: N - 1, x: 880, y: 400, s: 1, rot: 360, alpha: 1 }] } }),
      ],
      sounds: [],
      symbols: [
        { id: 1, name: 'Play button', type: 'button', frameCount: 4, layers: [
          layer('Shape', { vector: true, cels: [dot, dot, dot, dot], vecs: [btn('#3b82f6'), btn('#60a5fa'), btn('#1d4ed8'), [rect(396, 236, 564, 304, { fill: '#000000' })]] }),
          layer('Text', { cels: [label('Play', 30, '#ffffff'), label('Play ▶', 30, '#ffffff'), label('Play ▶', 30, '#dbeafe'), null] }),
        ] },
        { id: 2, name: 'Ball', frameCount: 1, layers: [layer('Layer 1', { vector: true, cels: [dot], vecs: [[shape(ring(480, 270, 36, 20), { smooth: true, fill: '#f97316', color: '#7c2d12' })]] })] },
      ],
    };
  }
  function sampleMorph() {
    const N = 36, { dot, ring, shape, rect, layer } = sampleBits();
    const star = (cx, cy, r1, r2, n) => Array.from({ length: n * 2 }, (_, i) => { const a = i / (n * 2) * 2 * Math.PI - Math.PI / 2, r = i % 2 ? r2 : r1; return [Math.round((cx + r * Math.cos(a)) * 10) / 10, Math.round((cy + r * Math.sin(a)) * 10) / 10, 1]; });
    const stripes = samplePic(960, 540, g => { const cols = ['#ef4444', '#f97316', '#eab308', '#22c55e', '#3b82f6', '#8b5cf6']; for (let i = 0; i < 24; i++) { g.fillStyle = cols[i % cols.length]; g.fillRect(500 + i * 20, 0, 20, 540); } });
    const held = (first, at, second) => { const cels = Array(N).fill(null), vecs = Array(N).fill(null); cels[0] = dot; vecs[0] = first; cels[at] = dot; vecs[at] = second; for (let f = at + 1; f < N; f++) cels[f] = true; return { cels, vecs }; };
    return {
      app: APP_ID, version: FILE_VERSION, width: 960, height: 540, background: '#ffffff', fps: 12, frameCount: N, frame: 0,
      layers: [
        layer('Morph', { vector: true, ...held([rect(150, 170, 350, 370, { fill: '#2563eb', color: '#1e3a8a', size: 4 })], 24, [shape(star(250, 270, 130, 55, 5), { fill: '#f59e0b', color: '#92400e', size: 4 })]), tweens: [{ shape: true, start: 0, end: 23, ease: 'inout', from: {}, to: {}, mid: [] }] }),
        layer('Stripes', { locked: true, cels: [stripes].concat(Array(N - 1).fill(true)) }), // locked, with the mask: the mask shows while you work
        { ...layer('Reveal', { vector: true, ...held([shape(ring(740, 270, 20, 32), { smooth: true, fill: '#000000', line: false })], 24, [shape(ring(740, 270, 230, 32), { smooth: true, fill: '#000000', line: false })]), tweens: [{ shape: true, start: 0, end: 23, ease: 'out', from: {}, to: {}, mid: [] }] }), type: 'mask', locked: true },
      ],
      sounds: [], symbols: [],
    };
  }
  function sampleArm() {
    const N = 24, { dot, ring, shape, layer } = sampleBits();
    // the arm: a long outline with points every 20 px, so it bends smoothly at the joints
    const top = [], bottom = [];
    for (let x = 300; x <= 540; x += 20) { top.push([x, 254, 1]); bottom.unshift([x, 286, 1]); }
    const arm = shape(top.concat(bottom), { fill: '#fca5a5', color: '#7f1d1d', size: 3 });
    const hand = shape(ring(560, 270, 24, 20), { smooth: true, fill: '#fca5a5', color: '#7f1d1d', size: 3 });
    const pose = (f, r1, r2, ease = 'inout') => ({ f, x: 0, y: 0, rot: [0, r1, r2], ease });
    return {
      app: APP_ID, version: FILE_VERSION, width: 960, height: 540, background: '#ecfccb', fps: 12, frameCount: N, frame: 0,
      layers: [
        layer('Body', { vector: true, cels: [dot].concat(Array(N - 1).fill(true)), vecs: [[shape(ring(240, 300, 90, 28), { smooth: true, fill: '#60a5fa', color: '#1e3a8a', size: 3 }), shape(ring(240, 160, 50, 24), { smooth: true, fill: '#fde68a', color: '#92400e', size: 3 })]].concat(Array(N - 1).fill(null)) }),
        layer('Arm', { vector: true, cels: [dot].concat(Array(N - 1).fill(true)), vecs: [[arm, hand]].concat(Array(N - 1).fill(null)),
          skin: { rest: [arm, hand], joints: [{ x: 300, y: 270, parent: -1 }, { x: 420, y: 270, parent: 0 }, { x: 540, y: 270, parent: 1 }], poses: [pose(0, -30, -20), pose(6, -35, -65), pose(12, -30, -20), pose(18, -35, -65), pose(23, -30, -20)] } }),
      ],
      sounds: [], symbols: [],
    };
  }
  // A face that talks: a made-up voice (vowels, hisses and pauses, made here) and six mouth drawings,
  // lip-synced from the voice's speech sounds.
  function sampleTalk() {
    const { dot, ring, shape, layer } = sampleBits(), sr = 22050, fps = 12;
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const V = { ah: [[730, 90], [1090, 110], [2440, 170]], ee: [[270, 60], [2290, 100], [3010, 170]], eh: [[530, 70], [1840, 100], [2480, 170]], aw: [[570, 80], [840, 90], [2410, 170]], oo: [[300, 60], [870, 90], [2240, 170]] };
    // "hello, my friend, see you soon!" in rough sounds: [sound, seconds]
    const words = [['-', 0.35], ['eh', 0.18], ['aw', 0.24], ['-', 0.12], ['m', 0.07], ['ah', 0.22], ['ee', 0.14], ['f', 0.12], ['eh', 0.22], ['-', 0.3], ['s', 0.16], ['ee', 0.24], ['oo', 0.2], ['-', 0.1], ['s', 0.14], ['oo', 0.32], ['-', 0.45]];
    const total = words.reduce((a, w) => a + w[1], 0), n = Math.ceil(total * sr), d = new Float32Array(n);
    let at = 0, prev = 0;
    words.forEach(([w, len], wi) => {
      const m = Math.round(len * sr), f0a = 135 - wi * 2, tmp = new Float32Array(m); // the voice slowly gets lower
      let peak = 0;
      for (let j = 0; j < m; j++) {
        let v = 0;
        if (V[w]) { const f0 = f0a; for (let h = 1; h * f0 < 5000; h++) { const fr = h * f0; let a = 1 / h; for (const [Fk, B] of V[w]) a *= 1 / Math.sqrt((1 - (fr / Fk) ** 2) ** 2 + (fr * B / (Fk * Fk)) ** 2); v += a * Math.sin(2 * Math.PI * fr * j / sr + h); } }
        else if (w === 's' || w === 'f') { const x = rnd() * 2 - 1; v = x - prev; prev = x; }
        tmp[j] = v; peak = Math.max(peak, Math.abs(v));
      }
      const level = V[w] ? 0.55 : w === 's' ? 0.22 : w === 'f' ? 0.16 : 0; // each sound at a natural loudness
      for (let j = 0; j < m && at + j < n; j++) { const env = Math.min(1, j / (0.02 * sr), (m - j) / (0.03 * sr)); d[at + j] = peak ? tmp[j] / peak * level * env : 0; }
      at += m;
    });
    const ctx = getAudioCtx(), buf = ctx.createBuffer(1, n, sr); buf.copyToChannel(d, 0);
    const N = Math.ceil(total * fps) + 2;
    const fps0 = state.fps; state.fps = fps; // the shapes are worked out at the sample's frame rate
    let pick; try { pick = lipShapes(null, 2, speechShapes({ buffer: buf, start: 0, trimIn: 0, trimOut: 0 }, 0, N - 1)); } finally { state.fps = fps0; }
    const keys = []; pick.forEach((p, f) => { if (!keys.length || keys[keys.length - 1].sf !== p) keys.push({ f, x: 480, y: 270, s: 1, rot: 0, alpha: 1, ease: 'linear', sf: p }); });
    const oval = (cx, cy, rx, ry, k = 28) => Array.from({ length: k }, (_, i) => { const a = i / k * 2 * Math.PI; return [Math.round((cx + rx * Math.cos(a)) * 10) / 10, Math.round((cy + ry * Math.sin(a)) * 10) / 10, 1]; });
    const lip = { color: '#7f1d1d', size: 4 }, inside = '#450a0a', teeth = (x0, x1, y0, y1) => shape([[x0, y0, 1], [x1, y0, 1], [x1, y1, 1], [x0, y1, 1]], { fill: '#ffffff', line: false });
    const mouths = [
      [shape([[446, 345, 1], [480, 352, 1], [514, 345, 1]], { closed: false, smooth: true, ...lip })], // closed: M, B, P, rest
      [shape(oval(480, 350, 32, 26), { smooth: true, fill: inside, ...lip }), shape(oval(480, 362, 16, 8), { smooth: true, fill: '#f87171', line: false })], // A, I
      [shape(oval(480, 348, 36, 12), { smooth: true, fill: inside, ...lip }), teeth(456, 504, 338, 344)], // E
      [shape(oval(480, 350, 20, 22), { smooth: true, fill: inside, ...lip })], // O
      [shape(oval(480, 348, 11, 12), { smooth: true, fill: inside, ...lip })], // U, W
      [shape(oval(480, 348, 30, 9), { smooth: true, fill: inside, ...lip }), teeth(458, 502, 340, 348)], // F, V, S
    ];
    const face = [
      shape(ring(480, 280, 150, 40), { smooth: true, fill: '#fcd9b6', color: '#9a3412', size: 4 }),
      shape(ring(425, 240, 14, 16), { smooth: true, fill: '#1f2937', line: false }), shape(ring(535, 240, 14, 16), { smooth: true, fill: '#1f2937', line: false }),
      shape([[400, 205, 1], [425, 196, 1], [450, 205, 1]], { closed: false, smooth: true, color: '#78350f', size: 5 }), shape([[510, 205, 1], [535, 196, 1], [560, 205, 1]], { closed: false, smooth: true, color: '#78350f', size: 5 }),
      shape([[480, 262, 1], [470, 300, 1], [488, 302, 1]], { closed: false, smooth: true, color: '#c2410c', size: 4 }),
      shape(ring(395, 310, 18, 16), { smooth: true, fill: '#fca5a5', line: false, alpha: 0.6 }), shape(ring(565, 310, 18, 16), { smooth: true, fill: '#fca5a5', line: false, alpha: 0.6 }),
    ];
    return {
      app: APP_ID, version: FILE_VERSION, width: 960, height: 540, background: '#e0e7ff', fps, frameCount: N, frame: 0,
      layers: [
        layer('Face', { vector: true, cels: [dot].concat(Array(N - 1).fill(true)), vecs: [face].concat(Array(N - 1).fill(null)) }),
        layer('Mouth', { cels: Array(N).fill(null), inst: { sym: 1, start: 0, end: N - 1, first: 0, mode: 'single', tint: '#ffffff', tintAmt: 0, keys } }),
      ],
      sounds: [{ name: 'Voice (made up)', mime: 'audio/wav', start: 0, volume: 1, muted: false, data: toBase64(wavBytes(buf).buffer) }],
      symbols: [{ id: 1, name: 'Mouth', frameCount: 6, layers: [layer('Mouths', { vector: true, cels: mouths.map(() => dot), vecs: mouths })] }],
    };
  }
  async function openSample(id = 'ball') {
    if (document.querySelector('dialog[open]')) return;
    if (dirty && !confirm('Open the sample animation? Changes not saved to a file are lost (the autosave keeps them only until it is replaced).')) return;
    try {
      const S = SAMPLES.find(x => x.id === id) || SAMPLES[0];
      await loadProjectData(sampleProject(S.id));
      projectFile = null;
      dirty = false;
      updateTitle();
      noteChange();
      setStatus(`The sample "${S.name}": ${S.about}`);
    } catch (err) {
      alert('Could not open the sample: ' + err.message);
    }
  }
  // ---------- The manual: README.md shown inside the app, with contents and search ----------
  function mdInline(t) {
    const codes = [];
    t = escHtml(t).replace(/`([^`]+)`/g, (m, c) => { codes.push(c); return `\u0000${codes.length - 1}\u0000`; });
    t = t.replace(/!\[([^\]]*)\]\((docs\/[\w\/.-]+\.png)\)/g, '<img src="$2" alt="$1" loading="lazy">'); // pictures, only from the app's own docs folder
    t = t.replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/(^|[^\w*])\*([^*\s][^*]*?)\*(?=[^\w*]|$)/g, '$1<i>$2</i>')
      .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
    return t.replace(/\u0000(\d+)\u0000/g, (m, i) => `<code>${codes[+i]}</code>`);
  }
  const slugOf = t => t.toLowerCase().replace(/<[^>]+>/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  function mdToHtml(md) {
    const L = md.replace(/\r/g, '').split('\n'), out = [];
    let para = [], list = null; // list: stack of { indent, html: [] }
    const flushPara = () => { if (para.length) { out.push(`<p>${mdInline(para.join(' '))}</p>`); para = []; } };
    const closeLists = (to = -1) => { while (list && list.length && list[list.length - 1].indent > to) { const done = list.pop(); const html = `<ul>${done.items.map(x => `<li>${x}</li>`).join('')}</ul>`; if (list.length) list[list.length - 1].items[list[list.length - 1].items.length - 1] += html; else out.push(html); } if (list && !list.length) list = null; };
    for (let i = 0; i < L.length; i++) {
      const line = L[i];
      if (/^```/.test(line)) {
        flushPara(); closeLists();
        const code = []; i++;
        while (i < L.length && !/^```/.test(L[i])) code.push(L[i++]);
        out.push(`<pre><code>${escHtml(code.join('\n'))}</code></pre>`);
        continue;
      }
      const hd = /^(#{1,4})\s+(.*)$/.exec(line);
      if (hd) { flushPara(); closeLists(); const n = hd[1].length, txt = mdInline(hd[2]); out.push(`<h${n} id="m-${slugOf(txt)}">${txt}</h${n}>`); continue; }
      if (/^\s*\|/.test(line)) {
        flushPara(); closeLists();
        const rows = [];
        while (i < L.length && /^\s*\|/.test(L[i])) rows.push(L[i++]);
        i--;
        const cells = r => r.trim().replace(/^\||\|$/g, '').split('|').map(x => x.trim());
        const body = rows.filter((r, k) => !(k === 1 && /^[\s|:-]+$/.test(r)));
        out.push('<table>' + body.map((r, k) => `<tr>${cells(r).map(x => (k === 0 ? `<th>${mdInline(x)}</th>` : `<td>${mdInline(x)}</td>`)).join('')}</tr>`).join('') + '</table>');
        continue;
      }
      const li = /^(\s*)(?:[-*]|\d+\.)\s+(.*)$/.exec(line);
      if (li) {
        flushPara();
        const ind = li[1].length;
        if (!list) list = [];
        if (!list.length || ind > list[list.length - 1].indent) list.push({ indent: ind, items: [] });
        else closeLists(ind);
        if (!list) list = [{ indent: ind, items: [] }];
        list[list.length - 1].items.push(mdInline(li[2]));
        continue;
      }
      if (!line.trim()) { flushPara(); if (list && !(i + 1 < L.length && /^\s+\S/.test(L[i + 1]))) closeLists(); continue; }
      if (list && /^\s+\S/.test(line)) { const top = list[list.length - 1]; top.items[top.items.length - 1] += ' ' + mdInline(line.trim()); continue; }
      closeLists();
      para.push(line.trim());
    }
    flushPara(); closeLists();
    // each chapter (from one ## heading to the next) in its own section, for searching
    return out.join('\n').split(/(?=<h2 )/).map(part => `<section>${part}</section>`).join('\n');
  }
  let manualHtml = null;
  async function openManual() {
    if (document.querySelector('dialog[open]')) return;
    if (!manualHtml) {
      try {
        const md = desk && desk.readManual ? await desk.readManual() : await (await fetch('README.md')).text();
        manualHtml = mdToHtml(md);
      } catch (err) { setStatus('The manual could not be read'); return; }
    }
    $('manText').innerHTML = manualHtml;
    $('manToc').innerHTML = [...$('manText').querySelectorAll('h1, h2')].map(h => `<a href="#${h.id}" data-to="${h.id}">${h.textContent}</a>`).join('');
    $('manSearch').value = '';
    $('manCount').textContent = '';
    $('manualDialog').showModal();
    $('manSearch').focus();
  }
  $('manToc').addEventListener('click', e => {
    const a = e.target.closest('a[data-to]');
    if (!a) return;
    e.preventDefault();
    const h = document.getElementById(a.dataset.to);
    if (h) { h.scrollIntoView({ block: 'start' }); $('manText').focus({ preventScroll: true }); }
  });
  function searchManual() {
    const q = $('manSearch').value.trim(), text = $('manText');
    text.innerHTML = manualHtml;
    const toc = [...$('manToc').querySelectorAll('a')];
    if (q.length < 2) { toc.forEach(a => { a.hidden = false; }); $('manCount').textContent = ''; return; }
    const re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
    let hits = 0, first = null;
    text.querySelectorAll('section').forEach(sec => {
      const found = re.test(sec.textContent); re.lastIndex = 0;
      sec.hidden = !found;
      const h = sec.querySelector('h1, h2'), a = h && toc.find(x => x.dataset.to === h.id);
      if (a) a.hidden = !found;
      if (!found) return;
      const walk = document.createTreeWalker(sec, NodeFilter.SHOW_TEXT), nodes = [];
      while (walk.nextNode()) nodes.push(walk.currentNode);
      nodes.forEach(n => {
        if (!re.test(n.nodeValue)) { re.lastIndex = 0; return; }
        re.lastIndex = 0;
        const span = document.createElement('span');
        span.innerHTML = escHtml(n.nodeValue).replace(new RegExp(escHtml(q).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), m => { hits++; return `<mark>${m}</mark>`; });
        n.replaceWith(span);
      });
      if (!first) first = sec.querySelector('mark');
    });
    $('manCount').textContent = hits ? `${hits} found` : 'Not found';
    if (first) first.scrollIntoView({ block: 'center' });
  }
  let manTimer = null;
  $('manSearch').addEventListener('input', () => { clearTimeout(manTimer); manTimer = setTimeout(searchManual, 150); });
  $('manSearch').addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); clearTimeout(manTimer); searchManual(); } });
  function showHelpMenu() {
    const old = document.querySelector('.help-pop');
    if (old) { old.remove(); return; }
    const pop = document.createElement('div');
    pop.className = 'help-pop';
    pop.setAttribute('role', 'menu');
    const item = (label, fn) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = label; b.setAttribute('role', 'menuitem'); b.onclick = () => { close(); fn(); }; pop.appendChild(b); };
    const away = e => { if (!pop.contains(e.target) && e.target !== $('btnHelp')) close(); };
    const close = () => { pop.remove(); document.removeEventListener('pointerdown', away, true); };
    item('Getting-started tour', startTour);
    item('Manual (F1)', openManual);
    item('Keyboard shortcuts…', openKeys);
    SAMPLES.forEach(S => item(`Sample: ${S.name}`, () => openSample(S.id)));
    document.body.appendChild(pop);
    const r = $('btnHelp').getBoundingClientRect(), z = uiScale;
    pop.style.top = (r.bottom + 4) / z + 'px';
    pop.style.left = Math.max(4, Math.min(window.innerWidth - pop.getBoundingClientRect().width - 4, r.left)) / z + 'px';
    document.addEventListener('pointerdown', away, true);
    pop.querySelector('button').focus();
  }
  $('btnHelp').onclick = showHelpMenu;
  // The first time the app is used, the tour starts by itself (not over the restore question).
  setTimeout(() => {
    let seen = true;
    try { seen = !!localStorage.getItem(TOUR_KEY); } catch (e) { /* private mode */ }
    if (!seen && !simpleWanted() && !/[?&]selftest\b/.test(location.search) && !document.querySelector('dialog[open]')) startTour();
  }, 900);

  // ---------- Preferences ----------
  const PREFS_KEY = 'freeframe-prefs';
  const PREFS_DEFAULT = { theme: 'dark', ui: 1, bigText: false, undo: 40, autosave: 2, newW: 960, newH: 540, newFps: 12, newBg: '#ffffff', finger: 'auto', awake: true, orient: 'any' };
  let prefs = { ...PREFS_DEFAULT };
  try { Object.assign(prefs, JSON.parse(localStorage.getItem(PREFS_KEY) || '{}')); } catch (e) { /* defaults */ }
  var uiScale = 1;
  const clampN = (v, lo, hi, def) => { const n = Math.round(+v); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : def; };
  if (window.matchMedia) { try { window.matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => { if (prefs.theme === 'auto') applyPrefs(); }); } catch (err) { /* old browser */ } }
  function applyPrefs() {
    const deviceLight = window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches;
    document.body.classList.toggle('light', prefs.theme === 'light' || (prefs.theme === 'auto' && deviceLight));
    if (nativeApp) { // the Android and iOS apps: screen on, which way it may turn
      const N = nativePlugin('FreeFrameNative');
      if (N) { try { N.keepScreenOn({ on: prefs.awake !== false }).catch(() => {}); N.setOrientation({ orientation: prefs.orient || 'any' }).catch(() => {}); } catch (err) { /* older app */ } }
    }
    document.body.classList.toggle('big-text', !!prefs.bigText);
    uiScale = [0.9, 1, 1.15, 1.3].includes(+prefs.ui) ? +prefs.ui : 1;
    document.documentElement.style.setProperty('--ui-zoom', uiScale);
    MAX_HISTORY = clampN(prefs.undo, 10, 500, 40);
    while (undoStack.length > MAX_HISTORY) undoStack.shift();
    histSig = null;
    autosaveDelay = clampN(prefs.autosave, 1, 60, 2) * 1000;
    if (typeof drawRulers === 'function') afterLayout();
  }
  function fillNewDefaults() {
    $('newW').value = prefs.newW; $('newH').value = prefs.newH; $('newFps').value = prefs.newFps; $('newBg').value = prefs.newBg;
    fillTemplates();
  }
  // ---------- Templates: ready-made sizes, and your own projects kept as starting points ----------
  const TPL_KEY = 'freeframe-templates';
  const BUILT_TPL = [
    { id: 'web', name: 'Web video: 960×540, 12 fps', w: 960, h: 540, fps: 12 },
    { id: 'hd', name: 'HD video: 1920×1080, 24 fps', w: 1920, h: 1080, fps: 24 },
    { id: '4k', name: '4K video: 3840×2160, 24 fps', w: 3840, h: 2160, fps: 24 },
    { id: 'square', name: 'Square post: 1080×1080, 24 fps', w: 1080, h: 1080, fps: 24 },
    { id: 'story', name: 'Phone story: 1080×1920, 30 fps', w: 1080, h: 1920, fps: 30 },
    { id: 'gif', name: 'Small GIF: 480×270, 12 fps', w: 480, h: 270, fps: 12 },
    { id: 'sprite', name: 'Game sprite: 256×256, 12 fps, see-through', w: 256, h: 256, fps: 12 },
  ];
  const userTemplates = () => { try { return JSON.parse(localStorage.getItem(TPL_KEY)) || []; } catch (err) { return []; } };
  function fillTemplates() {
    const sel = $('newTpl'), list = userTemplates();
    sel.innerHTML = '<option value="">Empty: the size below</option>';
    const g1 = document.createElement('optgroup'); g1.label = 'Ready-made sizes';
    BUILT_TPL.forEach(t => { const o = document.createElement('option'); o.value = 'b:' + t.id; o.textContent = t.name; g1.appendChild(o); });
    sel.appendChild(g1);
    if (list.length) {
      const g2 = document.createElement('optgroup'); g2.label = 'Your templates';
      list.forEach((t, i) => { const o = document.createElement('option'); o.value = 'u:' + i; o.textContent = t.name; g2.appendChild(o); });
      sel.appendChild(g2);
    }
    tplChanged();
  }
  function tplChanged() {
    const v = $('newTpl').value, user = v.startsWith('u:');
    ['newW', 'newH', 'newFps', 'newBg'].forEach(id => { $(id).disabled = user; });
    $('newDelTpl').hidden = !user;
    $('newTplInfo').textContent = '';
    if (v.startsWith('b:')) {
      const t = BUILT_TPL.find(x => 'b:' + x.id === v);
      $('newW').value = t.w; $('newH').value = t.h; $('newFps').value = t.fps;
    } else if (user) {
      const t = userTemplates()[+v.slice(2)];
      if (t) {
        try {
          const d = JSON.parse(t.data);
          $('newW').value = d.width; $('newH').value = d.height; $('newFps').value = d.fps; $('newBg').value = d.background || '#ffffff';
          $('newTplInfo').textContent = `Starts with everything in "${t.name}": its layers, drawings, symbols and settings.`;
        } catch (err) { $('newTplInfo').textContent = 'This template could not be read.'; }
      }
    }
  }
  $('newTpl').addEventListener('change', tplChanged);
  $('newSaveTpl').onclick = async () => {
    const name = await askText('Template name', 'My template', 'The project that is open now becomes a starting point under New project. It is kept in this browser or app.');
    if (name == null || !name.trim()) { $('newDialog').showModal(); return; }
    const list = userTemplates().filter(t => t.name !== name.trim());
    list.push({ name: name.trim().slice(0, 80), data: JSON.stringify(projectFileData()) });
    try { localStorage.setItem(TPL_KEY, JSON.stringify(list)); setStatus(`Saved the template "${name.trim()}"`); }
    catch (err) { setStatus('That project is too big to keep as a template here (about 5 MB at most). Remove sounds or big pictures and try again.'); }
    fillNewDefaults();
    if (!$('newDialog').open) $('newDialog').showModal();
    $('newTpl').value = 'u:' + (list.length - 1); tplChanged();
  };
  $('newDelTpl').onclick = () => {
    const v = $('newTpl').value;
    if (!v.startsWith('u:')) return;
    const list = userTemplates(), t = list[+v.slice(2)];
    if (!t || !confirm(`Delete the template "${t.name}"? This can't be undone.`)) return;
    list.splice(+v.slice(2), 1);
    try { localStorage.setItem(TPL_KEY, JSON.stringify(list)); } catch (err) { /* nothing to free */ }
    fillTemplates();
  };
  async function newFromTemplate() {
    const v = $('newTpl').value;
    if (!v.startsWith('u:')) return false;
    const t = userTemplates()[+v.slice(2)];
    if (!t) return false;
    try { await loadProjectData(JSON.parse(t.data)); } catch (err) { alert('Could not start from this template: ' + err.message); return true; }
    projectFile = null;
    updateTitle();
    noteChange();
    setStatus(`New project from the template "${t.name}"`);
    return true;
  }
  function showPrefs(p) {
    $('pfTheme').value = p.theme; $('pfUi').value = String(p.ui); $('pfBigText').checked = !!p.bigText;
    $('pfFinger').value = p.finger || 'auto'; $('pfAwake').checked = p.awake !== false; $('pfOrient').value = p.orient || 'any';
    document.querySelectorAll('#prefsDialog .pf-native').forEach(e => { e.hidden = !nativeApp; });
    $('pfUndo').value = p.undo; $('pfAutosave').value = String(p.autosave);
    $('pfW').value = p.newW; $('pfH').value = p.newH; $('pfFps').value = p.newFps; $('pfBg').value = p.newBg;
  }
  function openPrefs() {
    if (document.querySelector('dialog[open]')) return;
    stopPlay();
    showPrefs(prefs);
    $('prefsDialog').showModal();
  }
  $('btnPrefs').onclick = openPrefs;
  $('pfReset').onclick = () => showPrefs(PREFS_DEFAULT);
  $('pfKeys').onclick = () => { $('prefsDialog').close(); openKeys(); };
  onDialogOk('prefsDialog', () => {
    prefs = {
      theme: ['light', 'auto'].includes($('pfTheme').value) ? $('pfTheme').value : 'dark', ui: +$('pfUi').value || 1, bigText: $('pfBigText').checked,
      finger: ['auto', 'on', 'off'].includes($('pfFinger').value) ? $('pfFinger').value : 'auto', awake: $('pfAwake').checked, orient: ['any', 'portrait', 'landscape'].includes($('pfOrient').value) ? $('pfOrient').value : 'any',
      undo: clampN($('pfUndo').value, 10, 500, 40), autosave: clampN($('pfAutosave').value, 1, 60, 2),
      newW: clampN($('pfW').value, 16, 4096, 960), newH: clampN($('pfH').value, 16, 4096, 540),
      newFps: clampN($('pfFps').value, 1, 60, 12), newBg: $('pfBg').value || '#ffffff',
    };
    try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch (e) { /* private mode */ }
    applyPrefs();
    refresh();
    setStatus('Preferences saved');
  });

  // ---------- Keyboard shortcuts ----------
  // Every command here can get another key (Preferences → Keyboard shortcuts). Keys are written
  // like "Ctrl+Shift+E"; letters and digits follow the key's place on the keyboard.
  const KEYS_KEY = 'freeframe-keys';
  const timelineEdit = fn => () => { stopPlay(); fn(); };
  const KEY_CMDS = [
    ['save', 'File', 'Save', 'Ctrl+S', () => saveProject()],
    ['import', 'File', 'Import…', 'Ctrl+R', () => $('importInput').click()],
    ['export', 'File', 'Export…', 'Ctrl+Shift+E', () => openExport()],
    ['prefs', 'File', 'Preferences…', 'Ctrl+,', () => openPrefs()],
    ['simpleButtons', 'View', 'Enable simple buttons', 'Ctrl+Alt+B', () => { toggleView('simpleButtons', 'Simple buttons'); liveBtn = null; btnState = null; render(); }],
    ['publishSettings', 'File', 'Publish settings…', 'Ctrl+Shift+F12', () => openPublish()],
    ['publish', 'File', 'Publish', 'Shift+F12', () => publishNow()],
    ['testMovie', 'File', 'Test movie', 'Ctrl+Shift+Enter', () => testMovie()],
    ['manual', 'Help', 'Manual', 'F1', () => openManual()],
    ['find', 'Edit', 'Find and replace…', 'Ctrl+F', () => openFind()],
    ['copyLayers', 'Edit', 'Copy layers', 'Ctrl+Alt+Shift+C', () => copyLayers()],
    ['pasteLayers', 'Edit', 'Paste layers', 'Ctrl+Alt+Shift+V', () => pasteLayers()],
    ['group', 'Edit', 'Group vector lines', 'Ctrl+G', () => groupLines()],
    ['ungroup', 'Edit', 'Ungroup vector lines', 'Ctrl+Shift+G', () => ungroupLines()],
    ['document', 'File', 'Document settings…', 'Ctrl+J', () => openDoc()],
    ['undo', 'Edit', 'Undo', 'Ctrl+Z', () => undo()],
    ['redo', 'Edit', 'Redo', 'Ctrl+Y', () => redo()],
    ['symbol', 'Edit', 'Convert to symbol', 'F8', () => convertToSymbol()],
    ['play', 'Timeline', 'Play / stop', 'Enter', () => togglePlay()],
    ['playStart', 'Timeline', 'Play from the first frame', 'Ctrl+Enter', () => { stopPlay(); goFrame(0); togglePlay(); }],
    ['prev', 'Timeline', 'Previous frame', ',', () => goFrame(state.frame - 1)],
    ['next', 'Timeline', 'Next frame', '.', () => goFrame(state.frame + 1)],
    ['prevKey', 'Timeline', 'Previous keyframe', 'Shift+,', timelineEdit(() => goKeyframe(-1))],
    ['nextKey', 'Timeline', 'Next keyframe', 'Shift+.', timelineEdit(() => goKeyframe(1))],
    ['first', 'Timeline', 'First frame', 'Home', () => goFrame(0)],
    ['last', 'Timeline', 'Last frame', 'End', () => goFrame(state.frameCount - 1)],
    ['insFrame', 'Timeline', 'Insert frame', 'F5', timelineEdit(() => insertFramesSel())],
    ['delFrame', 'Timeline', 'Remove frame', 'Shift+F5', timelineEdit(() => removeFramesSel())],
    ['keyframe', 'Timeline', 'Insert keyframe', 'F6', timelineEdit(() => insertKeyframe())],
    ['keyframe2', 'Timeline', 'Insert keyframe (second key)', 'Ctrl+D', timelineEdit(() => insertKeyframe())],
    ['clearKey', 'Timeline', 'Remove keyframe', 'Shift+F6', timelineEdit(() => clearKeyframe('key'))],
    ['clearBlank', 'Timeline', 'Remove blank keyframe', 'Shift+F7', timelineEdit(() => clearKeyframe('blank'))],
    ['blankKey', 'Timeline', 'Insert blank keyframe', 'F7', timelineEdit(() => insertBlankKeyframe())],
    ['tween', 'Timeline', 'Motion tween…', 'Shift+T', () => openTweenDialog()],
    ['prevScene', 'Timeline', 'Previous scene', 'Shift+PageUp', () => switchScene(sceneIdx - 1)],
    ['nextScene', 'Timeline', 'Next scene', 'Shift+PageDown', () => switchScene(sceneIdx + 1)],
    ['zoomIn', 'View', 'Zoom in', '=', () => setZoom(state.zoom * 1.25)],
    ['rotViewL', 'View', 'Turn the view left', 'Alt+,', () => setViewRot(viewRot - 15)],
    ['rotViewR', 'View', 'Turn the view right', 'Alt+.', () => setViewRot(viewRot + 15)],
    ['rotView0', 'View', 'Set the view straight', 'Alt+0', () => setViewRot(0)],
    ['zoomOut', 'View', 'Zoom out', '-', () => setZoom(state.zoom / 1.25)],
    ['zoomFit', 'View', 'Fit to window', '0', () => zoomFit()],
    ['rulers', 'View', 'Rulers', 'Ctrl+Shift+R', () => toggleView('rulers', 'Rulers')],
    ['grid', 'View', 'Grid', "Ctrl+'", () => toggleView('grid', 'Grid')],
    ['snapGrid', 'View', 'Snap to grid', "Ctrl+Shift+'", () => toggleView('snapGrid', 'Snap to grid')],
    ['guides', 'View', 'Guides', 'Ctrl+;', () => toggleView('guides', 'Guides')],
    ['snapGuides', 'View', 'Snap to guides', 'Ctrl+Shift+;', () => toggleView('snapGuides', 'Snap to guides')],
    ['dock', 'View', 'Properties panel', 'F4', () => toggleDock()],
    ['allPanels', 'View', 'Hide or show all panels', 'Shift+F4', () => toggleAllPanels()],
    ['timelinePanel', 'View', 'Timeline', 'F2', () => togglePanel('timeline')],
    ['toolsPanel', 'View', 'Tools', 'Shift+F2', () => togglePanel('tools')],
  ].map(([id, group, label, def, run]) => ({ id, group, label, def, run }));
  const toolTitles = new Map();
  document.querySelectorAll('.tool[data-tool]').forEach(b => toolTitles.set(b, b.title));
  Object.entries(TOOL_KEYS).forEach(([k, tool]) => {
    const b = document.querySelector(`.tool[data-tool="${tool}"]`);
    const label = b ? b.title.split(' (')[0] : tool;
    KEY_CMDS.push({ id: 'tool-' + tool, group: 'Tools', label, def: k.toUpperCase(), run: () => (state.tool === 'select' && tool === (isLasso() ? 'lasso' : 'select') ? nextSelMode() : setTool(tool)), tool });
  });
  // (pressing S or L again goes to the next kind: box, oval, wand; freehand, polygon, magnetic)
  KEY_CMDS.push({ id: 'tool-pencil', group: 'Tools', label: 'Pencil', def: 'Shift+N', run: () => setTool('pencil'), tool: 'pencil' });
  const KEY_DEFAULTS = new Set(KEY_CMDS.map(c => c.def));
  let keyOver = {};
  try { keyOver = JSON.parse(localStorage.getItem(KEYS_KEY) || '{}') || {}; } catch (e) { keyOver = {}; }
  const shortcutOf = c => (Object.prototype.hasOwnProperty.call(keyOver, c.id) ? keyOver[c.id] : c.def);
  let keyMapCache = null;
  function keyMap() {
    if (!keyMapCache) { keyMapCache = new Map(); KEY_CMDS.forEach(c => { const k = shortcutOf(c); if (k) keyMapCache.set(k, c); }); }
    return keyMapCache;
  }
  const CODE_KEYS = { Comma: ',', Period: '.', Slash: '/', Semicolon: ';', Quote: "'", BracketLeft: '[', BracketRight: ']', Minus: '-', Equal: '=', Backslash: '\\', Backquote: '`' };
  function comboOf(e) {
    if (['Shift', 'Control', 'Alt', 'Meta', 'AltGraph', 'CapsLock'].includes(e.key)) return null;
    let k;
    if (/^Key[A-Z]$/.test(e.code)) k = e.code.slice(3);
    else if (/^Digit\d$/.test(e.code)) k = e.code.slice(5);
    else if (CODE_KEYS[e.code]) k = CODE_KEYS[e.code];
    else if (e.key === ' ') k = 'Space';
    else if (!e.key || e.key === 'Unidentified') return null;
    else k = e.key.length === 1 ? e.key.toUpperCase() : e.key.replace(/^Arrow/, '');
    return (e.ctrlKey || e.metaKey ? 'Ctrl+' : '') + (e.altKey ? 'Alt+' : '') + (e.shiftKey ? 'Shift+' : '') + k;
  }
  // Called from the main key handler. True when the key was a shortcut (or a default key whose
  // command now has another key, so it does nothing).
  function runShortcut(e) {
    const combo = comboOf(e);
    if (!combo) return false;
    const cmd = keyMap().get(combo);
    if (cmd) { e.preventDefault(); cmd.run(); return true; }
    if (KEY_DEFAULTS.has(combo)) { e.preventDefault(); return true; }
    return false;
  }
  function saveKeys() {
    keyMapCache = null;
    try { localStorage.setItem(KEYS_KEY, JSON.stringify(keyOver)); } catch (e) { /* private mode */ }
    // tool buttons show their key in the tooltip
    KEY_CMDS.filter(c => c.tool).forEach(c => {
      const b = document.querySelector(`.tool[data-tool="${c.tool}"]`);
      if (!b) return;
      const k = shortcutOf(c), orig = toolTitles.get(b);
      b.title = orig.replace(`(${c.def})`, k ? `(${k})` : '(no key)');
    });
  }
  function setKey(cmd, combo) {
    if (combo) KEY_CMDS.forEach(c => { if (c !== cmd && shortcutOf(c) === combo) keyOver[c.id] = ''; });
    if (combo === cmd.def) delete keyOver[cmd.id]; else keyOver[cmd.id] = combo;
    saveKeys();
  }
  let keyListen = null; // { cmd, btn } while waiting for the new keys
  function renderKeys() {
    const list = $('keysList'), q = $('keysFind').value.trim().toLowerCase();
    list.innerHTML = '';
    let group = null;
    KEY_CMDS.forEach(c => {
      const k = shortcutOf(c);
      if (q && !c.label.toLowerCase().includes(q) && !(k || '').toLowerCase().includes(q) && !c.group.toLowerCase().includes(q)) return;
      if (c.group !== group) { group = c.group; const hd = document.createElement('h4'); hd.textContent = group; list.appendChild(hd); }
      const row = document.createElement('div');
      row.className = 'key-row' + (k !== c.def ? ' changed' : '');
      const name = document.createElement('span');
      name.textContent = c.label;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = k || 'none';
      btn.className = k ? '' : 'none';
      btn.title = `Click, then press the new keys (default: ${c.def})`;
      btn.setAttribute('aria-label', `${c.label}: ${k || 'no key'}. Click to change`);
      btn.onclick = () => {
        if (keyListen) keyListen.btn.classList.remove('listening');
        keyListen = { cmd: c, btn };
        btn.classList.add('listening');
        btn.textContent = 'Press keys…';
      };
      row.append(name, btn);
      list.appendChild(row);
    });
  }
  function openKeys() {
    if (document.querySelector('dialog[open]')) return;
    stopPlay();
    keyListen = null;
    $('keysFind').value = '';
    renderKeys();
    $('keysDialog').showModal();
  }
  $('keysFind').addEventListener('input', renderKeys);
  $('keysReset').onclick = () => {
    if (!confirm('Put every keyboard shortcut back to how it was at first?')) return;
    keyOver = {}; keyListen = null; saveKeys(); renderKeys();
    setStatus('Keyboard shortcuts reset');
  };
  $('keysDialog').addEventListener('keydown', e => {
    if (!keyListen) return;
    e.preventDefault(); e.stopPropagation();
    const { cmd } = keyListen;
    if (e.key === 'Escape') { keyListen = null; renderKeys(); return; }
    if ((e.key === 'Delete' || e.key === 'Backspace') && !e.ctrlKey && !e.altKey && !e.shiftKey) { keyListen = null; setKey(cmd, ''); renderKeys(); return; }
    const combo = comboOf(e);
    if (!combo) return; // only a modifier so far
    if (combo === 'Space') { setStatus('Space is kept for moving the view and playing'); return; }
    const other = KEY_CMDS.find(c => c !== cmd && shortcutOf(c) === combo);
    keyListen = null;
    setKey(cmd, combo);
    renderKeys();
    setStatus(other ? `${combo} now does "${cmd.label}" (taken from "${other.label}")` : `${combo} now does "${cmd.label}"`);
  }, true);
  $('keysDialog').addEventListener('cancel', e => { if (keyListen) e.preventDefault(); }); // Esc stops listening first
  saveKeys();
  applyPrefs();

  document.addEventListener('keyup', e => {
    if (e.key !== ' ' || !spaceHeld) return;
    spaceHeld = false;
    if (!handDrag) setTool(state.tool); // the tool's own cursor again
    const typing = !!(e.target.matches && e.target.matches('input[type=number], input[type=text], textarea, select'));
    if (!spaceUsed && !typing && !document.querySelector('dialog[open]')) togglePlay();
  });
  window.addEventListener('blur', () => { spaceHeld = false; });

  window.addEventListener('beforeunload', e => {
    if (dirty && !desk) { e.preventDefault(); e.returnValue = ''; } // the desktop app asks in its own window
  });

  // ---------- Start ----------
  newProject(960, 540, '#ffffff', 12);
  setColor(state.color);
  startAutosave();
  // Exposed for debugging in the browser console.
  // ---------- Screen-reader names ----------
  // Buttons that show only a symbol (▶, ⟨, 👁…) get their name from their tooltip; colour
  // swatches say their colour; dialogs are named by their heading. New controls are named as
  // they appear.
  function nameControls(root) {
    root.querySelectorAll('button, [role=button]').forEach(b => {
      if (b.getAttribute('aria-label') || /[A-Za-z0-9]/.test(b.textContent)) return;
      const t = b.title || (b.style.background && `Colour ${b.style.background}`) || '';
      const name = t.split(/[.:(]/)[0].trim() || t;
      if (name) b.setAttribute('aria-label', name);
    });
    root.querySelectorAll('dialog').forEach((d, i) => {
      if (d.getAttribute('aria-labelledby') || d.getAttribute('aria-label')) return;
      const h3 = d.querySelector('h3');
      if (!h3) return;
      if (!h3.id) h3.id = `dlgTitle${i}_${d.id}`;
      d.setAttribute('aria-labelledby', h3.id);
    });
  }
  nameControls(document);
  let nameQueued = false;
  new MutationObserver(() => {
    if (nameQueued) return;
    nameQueued = true;
    setTimeout(() => { nameQueued = false; nameControls(document.body); }, 50);
  }).observe(document.body, { childList: true, subtree: true });
  stage.setAttribute('role', 'img');
  stage.setAttribute('aria-label', 'Drawing stage');
  // ---------- Start screen: kinds of project, preset sizes, details, samples and recent files ----------
  const IC = d => `<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const START_KINDS = [
    { id: 'anim', name: 'Animation', icon: IC('<circle cx="16" cy="16" r="11"/><circle cx="16" cy="10" r="2.5"/><circle cx="16" cy="22" r="2.5"/><circle cx="10" cy="16" r="2.5"/><circle cx="22" cy="16" r="2.5"/>'),
      presets: [['Full HD', 1920, 1080, 24], ['HD', 1280, 720, 24], ['4K', 3840, 2160, 24], ['Standard', 640, 480, 24], ['Web video', 960, 540, 12]] },
    { id: 'social', name: 'Social', icon: IC('<rect x="9" y="4" width="14" height="24" rx="3"/><path d="M14 24h4"/><path d="M13 13l3 3 4-5"/>'),
      presets: [['Square post', 1080, 1080, 30], ['Story or reel', 1080, 1920, 30], ['Landscape post', 1280, 720, 30], ['Portrait post', 1080, 1350, 30]] },
    { id: 'game', name: 'Game', icon: IC('<path d="M8 11h16a5 5 0 0 1 5 5v2a5 5 0 0 1-9 3l-1-1h-6l-1 1a5 5 0 0 1-9-3v-2a5 5 0 0 1 5-5z"/><path d="M10 15v4M8 17h4"/><circle cx="21" cy="16" r="1"/><circle cx="23.5" cy="18.5" r="1"/>'),
      presets: [['Sprite', 256, 256, 12], ['Small sprite', 128, 128, 12], ['Phone, landscape', 1334, 750, 30], ['Desktop game', 1920, 1080, 60]] },
    { id: 'edu', name: 'Education', icon: IC('<path d="M4 12l12-6 12 6-12 6z"/><path d="M9 14.5V21c0 2 3.5 3.5 7 3.5s7-1.5 7-3.5v-6.5"/><path d="M28 12v7"/>'),
      presets: [['Lesson video', 1280, 720, 24], ['Slide (4:3)', 1024, 768, 12], ['Whiteboard', 1920, 1080, 12]] },
    { id: 'ads', name: 'Ads', icon: IC('<path d="M5 13v6h4l10 5V8L9 13z"/><path d="M23 12a5 5 0 0 1 0 8"/><path d="M9 19l2 6h3l-2-6"/>'),
      presets: [['Medium rectangle', 300, 250, 24], ['Leaderboard', 728, 90, 24], ['Skyscraper', 160, 600, 24], ['Large rectangle', 336, 280, 24], ['Billboard', 970, 250, 24]] },
    { id: 'web', name: 'Web', icon: IC('<circle cx="16" cy="16" r="11"/><path d="M5 16h22M16 5c3.5 3.5 3.5 18.5 0 22M16 5c-3.5 3.5-3.5 18.5 0 22"/>'),
      presets: [['Banner animation', 960, 540, 24], ['Small GIF', 480, 270, 12], ['Hero header', 1920, 600, 24], ['Sticker', 512, 512, 24]] },
    { id: 'mine', name: 'Your templates', icon: IC('<path d="M8 4h11l5 5v19H8z"/><path d="M19 4v5h5"/><path d="M12 17l3 3 5-6"/>'), presets: [] },
    { id: 'custom', name: 'Advanced', icon: IC('<path d="M6 9h12M22 9h4M6 16h4M14 16h12M6 23h14M24 23h2"/><circle cx="20" cy="9" r="2"/><circle cx="12" cy="16" r="2"/><circle cx="22" cy="23" r="2"/>'), presets: [] },
  ];
  // small pictures of the samples
  const SAMPLE_PICS = {
    ball: '<svg viewBox="0 0 170 96"><rect width="170" height="96" fill="#e0f2fe"/><rect y="80" width="170" height="16" fill="#86efac"/><circle cx="145" cy="20" r="10" fill="#fde047"/><path d="M20 20 Q50 90 75 76 Q100 30 125 76" fill="none" stroke="#94a3b8" stroke-dasharray="3 4"/><circle cx="75" cy="68" r="10" fill="#ef4444" stroke="#7f1d1d" stroke-width="1.5"/></svg>',
    menu: '<svg viewBox="0 0 170 96"><rect width="170" height="96" fill="#f1f5f9"/><rect y="78" width="170" height="18" fill="#cbd5e1"/><text x="85" y="32" text-anchor="middle" font-size="13" font-weight="700" fill="#0f172a" font-family="system-ui,sans-serif">My little show</text><rect x="60" y="46" width="50" height="20" rx="3" fill="#3b82f6" stroke="#1e3a8a"/><text x="85" y="60" text-anchor="middle" font-size="10" fill="#fff" font-family="system-ui,sans-serif">Play</text></svg>',
    talk: '<svg viewBox="0 0 170 96"><rect width="170" height="96" fill="#e0e7ff"/><circle cx="85" cy="50" r="36" fill="#fcd9b6" stroke="#9a3412" stroke-width="1.5"/><circle cx="72" cy="40" r="4" fill="#1f2937"/><circle cx="98" cy="40" r="4" fill="#1f2937"/><ellipse cx="85" cy="66" rx="9" ry="7" fill="#450a0a" stroke="#7f1d1d" stroke-width="1.5"/><path d="M130 40q6 8 0 16M138 34q10 14 0 28" fill="none" stroke="#6366f1" stroke-width="2" stroke-linecap="round"/></svg>',
    morph: '<svg viewBox="0 0 170 96"><rect width="170" height="96" fill="#fff"/><rect x="18" y="30" width="36" height="36" fill="#2563eb" stroke="#1e3a8a" stroke-width="1.5"/><path d="M62 48h10m-4-4 4 4-4 4" stroke="#64748b" fill="none"/><path d="M96 26l6 13 14 1-11 9 4 14-13-8-12 8 4-14-11-9 14-1z" fill="#f59e0b" stroke="#92400e" stroke-width="1.5"/><clipPath id="spc"><circle cx="146" cy="48" r="18"/></clipPath><g clip-path="url(#spc)"><rect x="126" y="28" width="7" height="40" fill="#ef4444"/><rect x="133" y="28" width="7" height="40" fill="#eab308"/><rect x="140" y="28" width="7" height="40" fill="#22c55e"/><rect x="147" y="28" width="7" height="40" fill="#3b82f6"/><rect x="154" y="28" width="7" height="40" fill="#8b5cf6"/></g></svg>',
    arm: '<svg viewBox="0 0 170 96"><rect width="170" height="96" fill="#ecfccb"/><circle cx="52" cy="60" r="22" fill="#60a5fa" stroke="#1e3a8a"/><circle cx="52" cy="26" r="12" fill="#fde68a" stroke="#92400e"/><path d="M70 56 L95 40 L105 16" fill="none" stroke="#7f1d1d" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/><path d="M70 56 L95 40 L105 16" fill="none" stroke="#fca5a5" stroke-width="6.5" stroke-linecap="round" stroke-linejoin="round"/><circle cx="106" cy="13" r="6" fill="#fca5a5" stroke="#7f1d1d"/><circle cx="70" cy="56" r="2" fill="#1d4ed8"/><circle cx="95" cy="40" r="2" fill="#1d4ed8"/></svg>',
  };
  const stSet = { kind: 'anim', pick: 0 };
  const aspectIcon = (w, h) => {
    const k = Math.min(80 / w, 48 / h), rw = Math.max(6, w * k), rh = Math.max(6, h * k), x = (96 - rw) / 2, y = (60 - rh) / 2;
    return `<svg viewBox="0 0 96 60" aria-hidden="true"><rect x="${x}" y="${y}" width="${rw}" height="${rh}" rx="3" fill="none" stroke="currentColor" stroke-width="2"/><path d="M${48 - 5} ${30 - 6}l10 6-10 6z" fill="currentColor" opacity=".7"/></svg>`;
  };
  function stPresets() {
    const K = START_KINDS.find(k => k.id === stSet.kind);
    if (K.id === 'mine') return userTemplates().map((t, i) => { let d = {}; try { d = JSON.parse(t.data); } catch (err) { /* broken */ } return { name: t.name, w: d.width | 0, h: d.height | 0, fps: d.fps | 0, bg: d.background, tpl: i }; });
    if (K.id === 'custom') return [];
    return K.presets.map(([name, w, h, fps]) => ({ name, w, h, fps }));
  }
  function renderStart() {
    $('stTabs').innerHTML = START_KINDS.map(k => `<button type="button" role="tab" data-kind="${k.id}" aria-selected="${k.id === stSet.kind}">${k.icon}<span>${k.name}</span></button>`).join('');
    const list = stPresets(), K = START_KINDS.find(k => k.id === stSet.kind);
    $('stPresetTitle').textContent = K.id === 'mine' ? `Your templates (${list.length})` : K.id === 'custom' ? 'Your own size' : `Presets (${list.length})`;
    $('stCards').innerHTML = list.length ? list.map((p, i) => `<button type="button" class="st-card" role="option" data-i="${i}" aria-selected="${i === stSet.pick}">${aspectIcon(p.w || 16, p.h || 9)}<b></b><small>${p.w} × ${p.h}${p.fps ? `, ${p.fps} fps` : ''}</small></button>`).join('')
      : `<p class="hint">${K.id === 'mine' ? 'No templates yet. Make a project you like starting from, then click "Save current as template…" on the left.' : 'Type any size and frame rate under Details, then click Create.'}</p>`;
    [...$('stCards').querySelectorAll('.st-card b')].forEach((b, i) => { b.textContent = list[i].name; });
    const p = list[stSet.pick];
    if (p) { $('stW').value = p.w; $('stH').value = p.h; $('stFps').value = p.fps || 12; if (p.bg) $('stBg').value = p.bg; }
    const user = !!(p && p.tpl != null);
    ['stW', 'stH', 'stFps', 'stBg'].forEach(id => { $(id).disabled = user; });
    $('stDelTpl').hidden = !user;
    $('stInfo').textContent = user ? `Starts with everything in "${p.name}": its layers, drawings, symbols and settings.` : dirty ? 'The project that is open has changes not saved to a file: creating a new one replaces it (the autosave keeps it only until then).' : '';
    $('stSamples').innerHTML = SAMPLES.map(S => `<button type="button" class="st-sample" data-sample="${S.id}" title="${escHtml(S.about)}">${SAMPLE_PICS[S.id] || ''}<span>${escHtml(S.name)}</span></button>`).join('');
    $('stShow').checked = prefs.startScreen !== false;
  }
  async function renderRecent() {
    const box = $('stRecent');
    if (!desk || !desk.recentFiles) { box.innerHTML = '<p class="hint">Projects you open in the desktop app are listed here. In the browser, your work is kept automatically.</p>'; return; }
    let list = [];
    try { list = await desk.recentFiles(); } catch (err) { /* none */ }
    box.innerHTML = list.length ? '' : '<p class="hint">No recent files yet.</p>';
    list.forEach(f => {
      const b = document.createElement('button');
      b.type = 'button';
      b.innerHTML = '<span></span><small></small>';
      b.firstChild.textContent = f.name.replace(/\.ffa$/i, '');
      b.lastChild.textContent = f.folder;
      b.title = f.path;
      b.onclick = () => { $('startDialog').close(); desk.openRecent(f.path); };
      box.appendChild(b);
    });
  }
  function openStart() {
    if (document.querySelector('dialog[open]')) return;
    stopPlay();
    stSet.pick = 0;
    if (stSet.kind === 'custom') { $('stW').value = state.w; $('stH').value = state.h; $('stFps').value = state.fps; }
    $('stBg').value = prefs.newBg || '#ffffff';
    renderStart();
    renderRecent();
    $('startDialog').showModal();
  }
  $('stTabs').addEventListener('click', e => {
    const b = e.target.closest('[data-kind]');
    if (!b) return;
    stSet.kind = b.dataset.kind; stSet.pick = 0;
    renderStart();
  });
  $('stCards').addEventListener('click', e => { const b = e.target.closest('.st-card'); if (!b) return; stSet.pick = +b.dataset.i; renderStart(); });
  $('stCards').addEventListener('dblclick', e => { if (e.target.closest('.st-card')) $('stCreate').click(); });
  ['stW', 'stH', 'stFps'].forEach(id => $(id).addEventListener('input', () => {
    const p = stPresets()[stSet.pick];
    if (p && p.tpl == null && (+$('stW').value !== p.w || +$('stH').value !== p.h || +$('stFps').value !== p.fps)) { // a changed size is your own
      $('stCards').querySelectorAll('.st-card').forEach(b => b.setAttribute('aria-selected', 'false'));
    }
  }));
  $('stShow').addEventListener('change', () => { prefs.startScreen = $('stShow').checked; try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch (err) { /* private mode */ } });
  $('stOpen').onclick = () => { $('startDialog').close(); openAny(); };
  $('stSaveTpl').onclick = async () => {
    $('startDialog').close();
    const name = await askText('Template name', 'My template', 'The project that is open now becomes a starting point under "Your templates". It is kept in this browser or app.');
    if (name != null && name.trim()) {
      const list = userTemplates().filter(t => t.name !== name.trim());
      list.push({ name: name.trim().slice(0, 80), data: JSON.stringify(projectFileData()) });
      try { localStorage.setItem(TPL_KEY, JSON.stringify(list)); setStatus(`Saved the template "${name.trim()}"`); stSet.kind = 'mine'; stSet.pick = list.length - 1; }
      catch (err) { setStatus('That project is too big to keep as a template here (about 5 MB at most). Remove sounds or big pictures and try again.'); }
    }
    renderStart(); renderRecent();
    $('startDialog').showModal();
  };
  $('stDelTpl').onclick = () => {
    const p = stPresets()[stSet.pick];
    if (!p || p.tpl == null || !confirm(`Delete the template "${p.name}"? This can't be undone.`)) return;
    const list = userTemplates();
    list.splice(p.tpl, 1);
    try { localStorage.setItem(TPL_KEY, JSON.stringify(list)); } catch (err) { /* nothing to free */ }
    stSet.pick = 0;
    renderStart();
  };
  $('stCreate').onclick = async () => {
    const p = stPresets()[stSet.pick];
    $('startDialog').close();
    if (p && p.tpl != null) {
      const t = userTemplates()[p.tpl];
      try { await loadProjectData(JSON.parse(t.data)); } catch (err) { alert('Could not start from this template: ' + err.message); return; }
      projectFile = null; updateTitle(); noteChange();
      setStatus(`New project from the template "${t.name}"`);
      return;
    }
    const clamp = (v, lo, hi, def) => (Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.round(v))) : def);
    stopPlay();
    newProject(clamp(+$('stW').value, 16, 4096, 960), clamp(+$('stH').value, 16, 4096, 540), $('stBg').value, clamp(+$('stFps').value, 1, 60, 12));
    projectFile = null;
    updateTitle();
    noteChange();
    setStatus(`New ${state.w}×${state.h} project at ${state.fps} fps`);
  };
  $('stSamples').addEventListener('click', e => {
    const b = e.target.closest('[data-sample]');
    if (!b) return;
    $('startDialog').close();
    openSample(b.dataset.sample);
  });
  // New project opens the start screen; when it closes the first time, the tour starts for new users
  $('btnNew').onclick = openStart;
  $('startDialog').addEventListener('close', () => {
    let seen = true;
    try { seen = !!localStorage.getItem(TOUR_KEY); } catch (e) { /* private mode */ }
    if (!seen && !simpleWanted() && !/[?&]selftest\b/.test(location.search)) setTimeout(() => { if (!document.querySelector('dialog[open]')) startTour(); }, 300);
  });
  // When the app starts (not over the question about restoring unsaved work)
  setTimeout(() => {
    if (prefs.startScreen !== false && !simpleWanted() && !updatedReload && !/[?&]selftest\b/.test(location.search) && !document.querySelector('dialog[open]')) openStart(); // Simple mode opens My animations instead
  }, 500);
  // Installed as a web app (Add to Home Screen on iPhone and iPad): keep working offline. Not in the
  // desktop or mobile apps (they have their files already), and not on this computer's test server
  // unless asked (?pwa=1), so changes there show at once.
  if ('serviceWorker' in navigator && !desk && !nativeApp && location.protocol !== 'file:') {
    const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
    if (!local || /[?&]pwa=1/.test(location.search)) {
      navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {});
      startUpdater();
    }
  }
  // ---------- Updates while the app is open ----------
  // The web version asks the server every 5 minutes (and when you come back to it, or get back
  // online) whether its files changed. When they did, it reloads into the new version as soon as
  // your work is autosaved and you have stopped for 20 s, or the app is in the background. Nothing
  // happens mid-stroke, during playback or with a dialog open; the work comes back by itself.
  const updater = { sig: '', ready: false, lastInput: Date.now(), timer: 0, told: false };
  async function versionSig() {
    const parts = await Promise.all(['index.html', 'app.js', 'styles.css'].map(async f => {
      const r = await fetch(f, { method: 'HEAD', cache: 'no-store' });
      if (!r.ok) throw new Error(f + ': ' + r.status);
      return r.headers.get('etag') || r.headers.get('last-modified') || r.headers.get('content-length') || '';
    }));
    return parts.join('|');
  }
  async function checkForUpdate() {
    if (updater.ready || navigator.onLine === false) return;
    let sig;
    try { sig = await versionSig(); } catch (e) { return; } // offline or the server is busy: next time
    if (!sig.replace(/\|/g, '')) return; // nothing to compare
    if (!updater.sig) { updater.sig = sig; return; }
    if (sig !== updater.sig) { updater.ready = true; tryApplyUpdate(); }
  }
  function updateSafe() {
    if (busy() || state.playing || autosaving || document.querySelector('dialog[open]')) return false;
    return autosaveOn ? changeSeq === savedSeq : !dirty;
  }
  function tryApplyUpdate() {
    clearTimeout(updater.timer);
    if (!updater.ready) return;
    if ((document.hidden || Date.now() - updater.lastInput > 20000) && updateSafe()) {
      try { sessionStorage.setItem(UPDATED_KEY, JSON.stringify({ dirty, frame: state.frame, layer: state.layer })); } catch (e) { /* comes back with the usual question */ }
      location.reload();
      return;
    }
    if (autosaveOn && changeSeq !== savedSeq) autosaveNow(); // get the work stored first
    else if (!autosaveOn && dirty && !updater.told) { // nowhere to keep the work: leave it to you
      updater.told = true;
      toast('A new version of the app is ready: save your work, then refresh the page');
    }
    updater.timer = setTimeout(tryApplyUpdate, 5000);
  }
  function startUpdater() {
    const touched = () => { updater.lastInput = Date.now(); };
    ['pointerdown', 'keydown', 'wheel'].forEach(t => window.addEventListener(t, touched, { capture: true, passive: true }));
    setTimeout(checkForUpdate, 3000);
    setInterval(checkForUpdate, 5 * 60 * 1000);
    window.addEventListener('online', checkForUpdate);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) { tryApplyUpdate(); return; }
      checkForUpdate();
      navigator.serviceWorker.getRegistration().then(r => r && r.update()).catch(() => {});
    });
  }
  // ---------- Simple mode: a clean screen for drawing and animating ----------
  // A slim tool rail, the canvas, a strip of frames with pictures and a layers sheet. Everything else is
  // in the ☰ menu (and "All settings" opens the full Properties panel). It starts on phones; the
  // Simple / Full switch is kept.
  var simpleOn = false, simpleBuilt = false, simpleTimer = 0, simpleSeq = -1, simpleCount = -1;
  const SIMPLE_KEY = 'freeframe-simple';
  const SVG = d => `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
  const SS_ICONS = {
    brush: '<path d="M14.5 5.5l4 4L10 18l-4-4z"/><path d="M6 14c-2 0-3 1.5-3 3.5V20h2.5C7.5 20 9 19 9 17"/>',
    pencil: '<path d="M4 20l1-4L16 5l3 3L8 19z"/><path d="M14 7l3 3"/>',
    eraser: '<path d="M8 19l-4-4 9-9 7 7-6 6z"/><path d="M8 19h12"/>',
    fill: '<path d="M5 12l7-7 7 7-7 7z"/><path d="M5 12h14"/><path d="M20 16s1.5 2 1.5 3a1.5 1.5 0 0 1-3 0c0-1 1.5-3 1.5-3z"/>',
    select: '<path d="M12 4c4.5 0 8 1.8 8 4.5S16.5 13 12 13 4 11.2 4 8.5 7.5 4 12 4z" stroke-dasharray="2.5 2"/><path d="M7 12.5c-.5 2-.2 4 1 5.5"/>',
    move: '<path d="M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3"/>',
    text: '<path d="M5 6h14M12 6v13M9 19h6"/>',
    shapes: '<rect x="3.5" y="11.5" width="8" height="8" rx="1"/><circle cx="16" cy="8" r="4.5"/>',
    picker: '<path d="M14 4l6 6M16 6l-9.5 9.5-1 3.5 3.5-1L18.5 8.5"/>',
    menu: '<path d="M4 7h16M4 12h16M4 17h16"/>', undo: '<path d="M9 7L4 12l5 5"/><path d="M4 12h10a6 6 0 0 1 0 12" transform="translate(0 -6)"/>',
    redo: '<path d="M15 7l5 5-5 5"/><path d="M20 12H10a6 6 0 0 0 0 12" transform="translate(0 -6)"/>',
    onion: '<circle cx="9" cy="12" r="5.5"/><circle cx="15" cy="12" r="5.5" stroke-dasharray="2 2"/>', layers: '<path d="M12 4l8 4-8 4-8-4z"/><path d="M4 12l8 4 8-4M4 16l8 4 8-4"/>',
    share: '<path d="M12 15V4M8 8l4-4 4 4"/><path d="M5 12v7a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-7"/>', play: '<path d="M7 5l12 7-12 7z" fill="currentColor"/>', pause: '<path d="M7 5h3v14H7zM14 5h3v14h-3z" fill="currentColor"/>',
    add: '<path d="M12 5v14M5 12h14"/>', dup: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>', del: '<path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13"/>',
    eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>', eyeOff: '<path d="M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6 0 10 7 10 7a17 17 0 0 1-3.2 3.9M6.6 6.6C3.8 8.4 2 12 2 12s4 7 10 7a9.6 9.6 0 0 0 4.4-1.1"/>',
    lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>', unlock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 7.5-2"/>',
    wipe: '<rect x="3.5" y="4" width="17" height="16" rx="2.5" stroke-dasharray="3 2.4"/><path d="M9 9l6 6M15 9l-6 6"/>',
    home: '<path d="M4 11l8-7 8 7"/><path d="M6 10v10h12V10"/>', sliders: '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>', speed: '<circle cx="12" cy="13" r="8"/><path d="M12 13l4-3M12 5V3"/>',
    up: '<path d="M12 19V5M6 11l6-6 6 6"/>', down: '<path d="M12 5v14M6 13l6 6 6-6"/>', close: '<path d="M6 6l12 12M18 6L6 18"/>', more: '<circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/>',
  };
  const SS_TOOLS = [['brush', 'Brush'], ['pencil', 'Pencil'], ['eraser', 'Eraser'], ['fill', 'Fill'], ['select', 'Lasso'], ['move', 'Move'], ['text', 'Text'], ['shapes', 'Shapes'], ['picker', 'Pick colour']];
  const SS_SHAPES = [['line', 'Line'], ['rect', 'Rectangle'], ['ellipse', 'Ellipse'], ['poly', 'Polygon or star']];
  const SS_COLORS = ['#000000', '#ffffff', '#6b7280', '#ef4444', '#f97316', '#facc15', '#22c55e', '#14b8a6', '#3b82f6', '#6366f1', '#a855f7', '#ec4899', '#92400e', '#fcd9b6', '#1e3a8a', '#065f46'];
  let ssRecent = [];
  function buildSimple() {
    if (simpleBuilt) return;
    simpleBuilt = true;
    const el = (tag, attrs, html) => { const e = document.createElement(tag); Object.entries(attrs || {}).forEach(([k, v]) => e.setAttribute(k, v)); if (html != null) e.innerHTML = html; return e; };
    const ico = (id, name, label, cls = 'ss-ico') => `<button type="button" id="${id}" class="${cls}" title="${label}" aria-label="${label}">${SVG(SS_ICONS[name])}</button>`;
    const top = el('div', { id: 'ssTop', class: 'ss-top' }, ico('ssMenuBtn', 'menu', 'Menu') + '<span class="ss-title" id="ssTitle"></span>' +
      ico('ssUndo', 'undo', 'Undo (or tap with two fingers)') + ico('ssRedo', 'redo', 'Redo (or tap with three fingers)') + ico('ssWipe', 'wipe', 'Delete the drawing, or what is selected (the frame stays)') + '<span class="ss-gap"></span>' +
      ico('ssOnion', 'onion', 'Onion skin: see the frames before and after') + ico('ssLayersBtn', 'layers', 'Layers') + ico('ssPropsBtn', 'sliders', 'Settings') + ico('ssShare', 'share', 'Export and share'));
    document.body.insertBefore(top, document.body.firstChild);
    const rail = el('div', { id: 'ssRail', class: 'ss-rail', role: 'toolbar', 'aria-label': 'Tools' },
      SS_TOOLS.map(([t, n]) => ico('ssTool-' + t, t, n, 'ss-tool')).join('') +
      '<button type="button" id="ssColor" class="ss-color" title="Colour" aria-label="Colour"><span></span></button>' +
      '<label class="ss-size" title="Size"><input type="range" id="ssSize" min="1" max="80" aria-label="Size"><span id="ssSizeVal"></span></label>');
    document.querySelector('.main').appendChild(rail);
    const strip = el('div', { id: 'ssStrip', class: 'ss-strip' }, ico('ssPlay', 'play', 'Play or pause', 'ss-ico ss-play') +
      '<div class="ss-frames" id="ssFrames" role="listbox" aria-label="Frames"></div>' +
      ico('ssAdd', 'add', 'New frame after this one', 'ss-ico ss-add') + ico('ssDup', 'dup', 'Copy this frame') + ico('ssDel', 'del', 'Delete this frame') +
      '<button type="button" id="ssFps" class="ss-chip" title="Speed: frames per second" aria-label="Speed"></button>');
    document.body.insertBefore(strip, $('status'));
    const sheet = el('div', { id: 'ssLayers', class: 'ss-sheet', hidden: '' }, '<div class="ss-sheet-head"><b>Layers</b><span class="ss-gap"></span>' +
      ico('ssLayerAdd', 'add', 'New layer') + ico('ssLayerUp', 'up', 'Move layer up') + ico('ssLayerDown', 'down', 'Move layer down') + ico('ssLayerDel', 'del', 'Delete layer') + ico('ssLayersClose', 'close', 'Close') +
      '</div><div class="ss-layer-list" id="ssLayerList" role="listbox" aria-label="Layers"></div>');
    document.body.appendChild(sheet);
    const pop = el('div', { id: 'ssPop', class: 'ss-pop', hidden: '' });
    document.body.appendChild(pop);
    const props = el('div', { id: 'ssProps', class: 'ss-sheet ss-props', hidden: '', role: 'dialog', 'aria-label': 'Settings' },
      '<div class="ss-sheet-head"><b>Settings</b><span class="ss-gap"></span>' + ico('ssPropsClose', 'close', 'Close') + '</div><div class="ss-props-body" id="ssPropsBody"></div>');
    document.body.appendChild(props);
    const home = el('div', { id: 'ssHome', class: 'ss-home', hidden: '', role: 'dialog', 'aria-label': 'My animations' },
      '<div class="ss-home-head"><b>My animations</b><span class="ss-gap"></span>' + ico('ssHomeMenu', 'more', 'More') + '</div><div class="ss-home-grid" id="ssHomeGrid"></div>');
    document.body.appendChild(home);
    // tools
    SS_TOOLS.forEach(([t]) => {
      $('ssTool-' + t).onclick = () => tapTool('ss-' + t, () => {
        if (t === 'shapes') { setTool(lastShape); showPop($('ssTool-shapes'), SS_SHAPES.map(([k, n]) => [(k === lastShape ? '✓ ' : '') + n, () => setTool(k)])); return; }
        $('ssPop').hidden = true;
        setTool(t === 'select' ? 'lasso' : t);
      }, () => { if (['brush', 'pencil', 'eraser'].includes(t)) showBrushPanel(t); else openToolSettings(); }); // a double tap: its settings
    });
    $('ssColor').onclick = () => showColors();
    $('ssSize').addEventListener('input', () => { $('size').value = $('ssSize').value; $('size').dispatchEvent(new Event('input')); $('ssSizeVal').textContent = $('ssSize').value; });
    // top bar
    $('ssMenuBtn').onclick = () => showPop($('ssMenuBtn'), [
      ['My animations', () => showHome()], ['New animation…', () => showNewSheet()], ['Open…', () => $('btnOpen').click()], ['Save', () => $('btnSave').click()], ['Import…', () => $('btnImport').click()],
      ['Export…', () => $('btnExport').click()], ['Settings', () => showSimpleProps()], ['All settings (Properties)', () => openSimpleSettings()],
      ['Help and samples', () => $('btnHelp').click()], ['Full interface', () => setSimple(false)],
    ]);
    $('ssUndo').onclick = () => undo();
    $('ssRedo').onclick = () => redo();
    $('ssWipe').onclick = () => { stopPlay(); deletePicked(); };
    $('ssOnion').onclick = () => $('onion').click();
    $('ssLayersBtn').onclick = () => { $('ssLayers').hidden = !$('ssLayers').hidden; $('ssProps').hidden = true; queueSimple(); };
    $('ssPropsBtn').onclick = () => { if ($('ssProps').hidden) showSimpleProps(); else $('ssProps').hidden = true; };
    $('ssPropsClose').onclick = () => { $('ssProps').hidden = true; };
    $('ssLayersClose').onclick = () => { $('ssLayers').hidden = true; };
    $('ssShare').onclick = () => $('btnExport').click();
    // frames
    $('ssPlay').onclick = () => togglePlay();
    $('ssAdd').onclick = () => simpleNewFrame(false);
    $('ssDup').onclick = () => simpleNewFrame(true);
    $('ssDel').onclick = () => simpleDeleteFrame();
    $('ssFrames').addEventListener('click', e => { if (longFired) { longFired = false; return; } const c = e.target.closest('.ss-frame'); if (c) goFrame(+c.dataset.f); });
    longPress($('ssFrames'), '.ss-frame', card => frameMenu(+card.dataset.f, card));
    onDoubleTap($('ssFrames'), t => !!t.closest('.ss-frame'), e => { const c = e.target.closest('.ss-frame'); setTimeout(() => frameMenu(+c.dataset.f, c), 30); }); // the same menu
    onDoubleTap($('ssStrip'), t => !t.closest('button'), () => openTimelineSettings());
    longPress($('ssLayerList'), '.ss-layer', (row, tg) => { const l = state.layers[+row.dataset.l]; if (l && tg && tg.closest && tg.closest('.ss-eye')) { toggleSee(l); refresh(); } else layerMenu(+row.dataset.l, row); });
    $('ssFps').onclick = () => showPop($('ssFps'), [6, 8, 10, 12, 15, 24, 30].map(v => [`${v} frames a second${v === state.fps ? '  ✓' : ''}`, () => { $('fps').value = v; $('fps').dispatchEvent(new Event('change')); queueSimple(); }]));
    $('ssHomeMenu').onclick = () => showPop($('ssHomeMenu'), [['Open a file…', () => { hideHome(); $('btnOpen').click(); }], ['Help and samples', () => { hideHome(); $('btnHelp').click(); }], ['Full interface', () => { hideHome(); setSimple(false); }]]);
    $('ssHomeGrid').addEventListener('click', e => {
      if (longFired) { longFired = false; return; }
      const more = e.target.closest('.ss-tile-more'); if (more) { tileMenu(more.closest('.ss-tile').dataset.id, more); return; }
      const t = e.target.closest('.ss-tile'); if (!t) return;
      if (t.dataset.id === 'new') showNewSheet(); else openGallery(t.dataset.id);
    });
    longPress($('ssHomeGrid'), '.ss-tile[data-id]:not([data-id="new"])', t => tileMenu(t.dataset.id, t));
    // layers
    $('ssLayerAdd').onclick = () => addLayer();
    $('ssLayerDel').onclick = () => deleteLayer();
    $('ssLayerUp').onclick = () => $('btnLayerUp').click();
    $('ssLayerDown').onclick = () => $('btnLayerDown').click();
    $('ssLayerList').addEventListener('click', e => {
      if (longFired) { longFired = false; return; }
      const row = e.target.closest('.ss-layer');
      if (!row) return;
      const l = state.layers[+row.dataset.l];
      if (!l) return;
      if (e.target.closest('.ss-eye')) { l.visible = !l.visible; markDirty(); }
      else if (e.target.closest('.ss-lock')) { l.locked = !l.locked; markDirty(); }
      else state.layer = +row.dataset.l;
      refresh();
    });
    document.addEventListener('pointerdown', e => { const p = $('ssPop'); if (p && !p.hidden && !p.contains(e.target) && !e.target.closest('#ssMenuBtn, #ssColor, #ssTool-shapes')) p.hidden = true; }, true);
    // thumbnails are drawn when their frame scrolls into view
    ssObserver = new IntersectionObserver(list => list.forEach(x => { if (x.isIntersecting) drawFrameThumb(x.target); }), { root: $('ssFrames'), rootMargin: '0px 200px' });
  }
  let ssObserver = null, longFired = false;
  // Press and hold (a finger or a stylus; a right-click with a mouse) on a frame, a layer or an animation
  function longPress(box, sel, fn) {
    let timer = 0, at = null;
    box.addEventListener('pointerdown', e => {
      const t = e.target.closest(sel); if (!t || e.pointerType === 'mouse') return;
      at = { x: e.clientX, y: e.clientY };
      const tg = e.target; clearTimeout(timer); timer = setTimeout(() => { longFired = true; fn(t, tg); }, 450);
    });
    box.addEventListener('pointermove', e => { if (at && Math.hypot(e.clientX - at.x, e.clientY - at.y) > 10) { clearTimeout(timer); at = null; } });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(n => box.addEventListener(n, () => { clearTimeout(timer); at = null; if (longFired) setTimeout(() => { longFired = false; }, 60); })); // only the tap that ends a long press is ignored
    box.addEventListener('contextmenu', e => { const t = e.target.closest(sel); if (!t) return; e.preventDefault(); if (!longFired) fn(t, e.target); else longFired = false; });
  }
  function frameMenu(f, card) {
    goFrame(f);
    showPop(card, [
      ['Empty frame before', () => simpleInsertBlank(f)], ['Empty frame after', () => simpleNewFrame(false)], ['Copy frame', () => simpleNewFrame(true)],
      ['Move left', () => simpleMoveFrame(f, -1)], ['Move right', () => simpleMoveFrame(f, 1)], ['Delete frame', () => simpleDeleteFrame()],
      ['Layer settings…', () => showLayerProps(curLayer())], ['Add a sound here…', () => $('btnAddSound').click()], ['Timeline settings…', () => openTimelineSettings()],
    ]);
  }
  function layerMenu(i, row) {
    state.layer = i; refresh();
    const l = state.layers[i];
    showPop(row, [
      ['Rename…', async () => { const n = await askText('Rename the layer', l.name); if (n && n.trim()) { l.name = n.trim(); markDirty(); refresh(); } }],
      ['Duplicate', () => duplicateLayer()], [l.visible ? 'Hide' : 'Show', () => { l.visible = !l.visible; markDirty(); refresh(); }],
      [l.locked ? 'Unlock' : 'Lock', () => { l.locked = !l.locked; markDirty(); refresh(); }], [l.see ? 'Make solid' : 'See-through', () => { toggleSee(l); refresh(); }],
      ['Properties…', () => showLayerProps(l)], ['Delete', () => deleteLayer()],
    ]);
  }
  // an empty frame at f (frame f and the ones after move right); other layers hold their drawing
  function simpleInsertBlank(f) {
    stopPlay();
    const l = curLayer();
    groupUndo('Empty frame', () => {
      tlSel = { a: { row: 0, f }, b: { row: tlOrder.length - 1, f } };
      insertFramesSel();
      tlSel = null; state.frame = f;
      if (l && !l.inst && !l.skin && l.type !== 'folder' && !isLocked(l) && l.cels[f]) { frameEdit('Empty frame', () => { blankOut(l, f, f); return 1; }); }
    });
    state.frame = f; refresh();
  }
  // swap frame f with its neighbour, on every drawing layer
  function simpleMoveFrame(f, dir) {
    stopPlay();
    const g = f + dir;
    if (g < 0 || g >= state.frameCount) { setStatus(dir < 0 ? 'This is the first frame' : 'This is the last frame'); return; }
    frameEdit(dir < 0 ? 'Move frame left' : 'Move frame right', () => {
      state.layers.forEach(l => {
        if (!frameLayer(l) || l.tweens.some(t => (f >= t.start && f <= t.end + 1) || (g >= t.start && g <= t.end + 1))) return;
        grow(l, state.frameCount);
        const a = l.cels[f], b = l.cels[g];
        l.cels[f] = b; l.cels[g] = a;
      });
      state.frame = g;
      return 1;
    });
    state.frame = g; refresh();
  }
  // Brush, pencil and eraser: a small panel with ready-made brushes, size, opacity, smoothing and a preview
  function showBrushPanel(tool) {
    const p = $('ssPop');
    const slider = (id, label, min, max) => `<label class="ss-slider"><span>${label}</span><input type="range" min="${min}" max="${max}" data-for="${id}" value="${$(id).value}"><b>${$(id).value}</b></label>`;
    const brushes = tool === 'eraser' ? '' : `<div class="ss-chips">${BRUSHES.map((b, i) => `<button type="button" class="ss-chip" data-b="${i}">${escHtml(b.name)}</button>`).join('')}</div>`;
    p.innerHTML = `<canvas class="ss-preview" width="260" height="64"></canvas>${brushes}` + slider('size', 'Size', 1, 80) + (tool === 'eraser' ? '' : slider('alpha', 'Opacity', 5, 100) + slider('smoothing', 'Smoothing', 0, 90)) +
      '<button type="button" class="ss-more-btn">More settings…</button>';
    p.classList.add('ss-wide');
    const preview = () => {
      const cv = p.querySelector('.ss-preview'), g = cv.getContext('2d');
      g.clearRect(0, 0, cv.width, cv.height);
      g.globalAlpha = tool === 'eraser' ? 1 : (+$('alpha').value || 100) / 100;
      g.strokeStyle = tool === 'eraser' ? '#9ca3af' : state.color; g.lineWidth = Math.min(40, +$('size').value || 6); g.lineCap = g.lineJoin = 'round';
      g.beginPath(); for (let x = 20; x <= 240; x += 4) g.lineTo(x, 32 + 14 * Math.sin(x / 26)); g.stroke();
    };
    p.querySelectorAll('input[type=range]').forEach(r => r.addEventListener('input', () => { const t = $(r.dataset.for); t.value = r.value; t.dispatchEvent(new Event('input')); r.nextElementSibling.textContent = r.value; preview(); queueSimple(); }));
    p.querySelectorAll('.ss-chip[data-b]').forEach(b => { b.onclick = () => { useBrush(BRUSHES[+b.dataset.b]); if (tool !== 'brush') setTool(tool); showBrushPanel(tool); }; });
    p.querySelector('.ss-more-btn').onclick = () => { p.hidden = true; openToolSettings(); };
    placePop($('ssTool-' + tool));
    preview();
  }
  // ---- the home screen: My animations ----
  async function showHome() {
    if (!simpleOn) setSimple(true);
    stopPlay();
    try { await autosaveNow(); await galKeepCurrent(); } catch (err) { setStatus('Could not keep this animation: ' + (err && err.message || err)); }
    let list = [];
    try { list = (await galList()).sort((a, b) => b.savedAt - a.savedAt); } catch (err) { /* storage unavailable */ }
    const tile = m => `<div class="ss-tile" role="button" tabindex="0" data-id="${m.id}" aria-label="${escHtml(m.name)}"><div class="ss-tile-pic" style="aspect-ratio:${m.w || 16}/${m.h || 9}">${m.thumb ? `<img src="${m.thumb}" alt="">` : ''}</div>` +
      `<div class="ss-tile-info"><b>${escHtml(m.name)}</b><small>${m.frames || 1} frame${m.frames === 1 ? '' : 's'} · ${timeAgo(m.savedAt)}</small></div>` +
      `<button type="button" class="ss-tile-more ss-ico" aria-label="More for ${escHtml(m.name)}">${SVG(SS_ICONS.more)}</button></div>`;
    $('ssHomeGrid').innerHTML = `<div class="ss-tile ss-tile-new" role="button" tabindex="0" data-id="new" aria-label="New animation"><div class="ss-tile-pic">${SVG(SS_ICONS.add)}</div><div class="ss-tile-info"><b>New animation</b></div></div>` + list.map(tile).join('');
    $('ssHome').hidden = false;
    document.body.classList.add('ss-at-home');
  }
  function hideHome() {
    $('ssHome').hidden = true; document.body.classList.remove('ss-at-home'); requestAnimationFrame(() => zoomFit());
    let seen = true; try { seen = !!localStorage.getItem(TOUR_KEY); } catch (err) { /* private mode */ }
    if (!seen && !/[?&]selftest\b/.test(location.search)) setTimeout(() => { if (!document.querySelector('dialog[open]')) startTour(); }, 400); // the first time: the short tour
  }
  async function openGallery(id) {
    try {
      const [rec, meta] = await Promise.all([galRead(id), galMeta(id)]);
      if (!rec || !rec.data) { alert('This animation could not be found.'); return; }
      galOpening = true;
      try { await loadProjectData(rec.data); } finally { galOpening = false; }
      setGalleryCurrent(id, meta ? meta.name : 'Animation');
      projectFile = null; dirty = false; updateTitle();
      noteChange(); // the autosave follows the animation now open
      hideHome();
      setStatus(`"${galleryName}"`);
    } catch (err) { alert('Could not open this animation: ' + (err && err.message || err)); }
  }
  const NEW_SIZES = [['Wide', 'for videos and screens', 1280, 720], ['Tall', 'for phone stories', 720, 1280], ['Square', 'for posts', 1080, 1080], ['Small', 'quick sketches', 640, 360]];
  function showNewSheet() {
    const p = $('ssPop');
    let size = 0, fps = 12;
    const draw = () => {
      p.innerHTML = '<b class="ss-pop-title">New animation</b><div class="ss-sizes">' + NEW_SIZES.map(([n, why, w, h], i) => `<button type="button" class="ss-size-opt${i === size ? ' on' : ''}" data-i="${i}"><span class="ss-size-box" style="aspect-ratio:${w}/${h}"></span><b>${n}</b><small>${w} × ${h}<br>${why}</small></button>`).join('') + '</div>' +
        '<div class="ss-chips"><span>Speed</span>' + [8, 12, 24].map(v => `<button type="button" class="ss-chip${v === fps ? ' on' : ''}" data-fps="${v}">${v} fps</button>`).join('') + '</div><button type="button" class="ss-create">Create</button>';
      p.querySelectorAll('.ss-size-opt').forEach(b => { b.onclick = () => { size = +b.dataset.i; draw(); }; });
      p.querySelectorAll('[data-fps]').forEach(b => { b.onclick = () => { fps = +b.dataset.fps; draw(); }; });
      p.querySelector('.ss-create').onclick = async () => {
        p.hidden = true;
        try { await autosaveNow(); await galKeepCurrent(); } catch (err) { /* keep going */ }
        const [, , w, h] = NEW_SIZES[size];
        galOpening = true; try { newProject(w, h, '#ffffff', fps); } finally { galOpening = false; }
        projectFile = null;
        setGalleryCurrent(newGalleryId(), await galNextName());
        try { await galWrite(galleryId, galleryName, await autosaveData()); } catch (err) { /* the autosave tries again */ }
        hideHome(); setTool('brush'); refresh();
        setStatus(`"${galleryName}": draw your first frame, then + for the next`);
      };
    };
    p.classList.add('ss-wide');
    draw();
    p.hidden = false;
    p.style.left = Math.max(8, (innerWidth - p.offsetWidth) / 2) + 'px'; p.style.top = Math.max(8, (innerHeight - p.offsetHeight) / 2) + 'px';
  }
  function tileMenu(id, anchor) {
    showPop(anchor, [
      ['Open', () => openGallery(id)],
      ['Rename…', async () => { const m = await galMeta(id); const n = await askText('Rename the animation', m ? m.name : ''); if (!n || !n.trim() || !m) return; m.name = n.trim(); await dbRun('readwrite', st => st.put(m, 'meta:' + id)); if (id === galleryId) setGalleryCurrent(id, m.name); showHome(); }],
      ['Duplicate', async () => { const [rec, m] = await Promise.all([galRead(id), galMeta(id)]); if (!rec || !m) return; const nid = newGalleryId(); await dbRun('readwrite', st => { st.put(rec, 'proj:' + nid); return st.put({ ...m, id: nid, name: m.name + ' copy', savedAt: Date.now() }, 'meta:' + nid); }); showHome(); }],
      ['Delete', async () => { const m = await galMeta(id); if (!confirm(`Delete "${m ? m.name : 'this animation'}"? This can't be undone.`)) return; await galDelete(id); if (id === galleryId) { galOpening = true; try { newProject(state.w, state.h, state.bg, state.fps); } finally { galOpening = false; } setGalleryCurrent(null, ''); } showHome(); }], // the one that was open: its canvas is cleared too, so it isn't kept again
    ]);
  }
  function showPop(anchor, items) {
    const p = $('ssPop');
    p.innerHTML = '';
    p.classList.remove('ss-wide');
    items.forEach(([label, fn]) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = label; b.onclick = () => { p.hidden = true; fn(); }; p.appendChild(b); });
    placePop(anchor);
  }
  function placePop(anchor) {
    const p = $('ssPop'), r = anchor.getBoundingClientRect();
    p.hidden = false;
    const w = p.offsetWidth, h = p.offsetHeight;
    let x = r.right + 8, y = r.top;
    if (x + w > innerWidth - 8) { x = Math.max(8, r.left); y = r.bottom + 6; }
    p.style.left = Math.max(8, Math.min(innerWidth - w - 8, x)) + 'px';
    p.style.top = Math.max(8, Math.min(innerHeight - h - 8, y)) + 'px';
  }
  function showColors() {
    const p = $('ssPop');
    p.classList.remove('ss-wide');
    const sw = c => `<button type="button" class="ss-sw${c.toLowerCase() === state.color.toLowerCase() ? ' on' : ''}" data-c="${c}" style="background:${c}" title="${c}" aria-label="Colour ${c}"></button>`;
    p.innerHTML = `<div class="ss-swatches">${SS_COLORS.map(sw).join('')}</div>` + (ssRecent.length ? `<small>Recent</small><div class="ss-swatches">${ssRecent.map(sw).join('')}</div>` : '') +
      `<label class="ss-pick">More colours <input type="color" id="ssColorIn" value="${state.color}"></label>`;
    p.querySelectorAll('.ss-sw').forEach(b => { b.onclick = () => { useColor(b.dataset.c); p.hidden = true; }; });
    $('ssColorIn').addEventListener('input', () => useColor($('ssColorIn').value));
    placePop($('ssColor'));
  }
  function useColor(c) {
    setColor(c);
    ssRecent = [c, ...ssRecent.filter(x => x.toLowerCase() !== c.toLowerCase())].slice(0, 8);
    queueSimple();
  }
  function openSimpleSettings() { if (toolSet) clearToolPanels(); togglePanel('dock', true); }
  // The everyday settings in plain words; everything else is one tap away (All settings, or the Full interface)
  function showSimpleProps() {
    $('ssLayers').hidden = true; $('ssPop').hidden = true; document.body.classList.remove('ss-more');
    const row = (label, ctrl, hint) => `<label class="ss-prop"><span>${label}${hint ? `<small>${hint}</small>` : ''}</span>${ctrl}</label>`;
    const range = (key, min, max, val) => `<span class="ss-prop-range"><input type="range" min="${min}" max="${max}" value="${val}" data-k="${key}"><b>${val}</b></span>`;
    const sw = (key, on) => `<input type="checkbox" class="ss-switch" data-k="${key}"${on ? ' checked' : ''}>`;
    const fpsOpts = [6, 8, 10, 12, 15, 24, 30].concat(state.fps).filter((v, i, a) => a.indexOf(v) === i).sort((a, b) => a - b);
    $('ssPropsBody').innerHTML = modeSwitch() +
      '<h4>This animation</h4>' +
      (galleryId ? row('Name', `<input type="text" data-k="name" value="${escHtml(galleryName)}" maxlength="60">`) : '') +
      row('Speed', `<select data-k="fps">${fpsOpts.map(v => `<option value="${v}"${v === state.fps ? ' selected' : ''}>${v} frames a second</option>`).join('')}</select>`, `${state.frameCount} frame${state.frameCount === 1 ? '' : 's'} = ${(state.frameCount / state.fps).toFixed(1)} s`) +
      row('Size', `<span class="ss-prop-val">${state.w} × ${state.h}</span>`) +
      row('Background', `<input type="color" data-k="bg" value="${state.bg}">`) +
      row('Play again from the start', sw('loop', $('loop').checked)) +
      '<h4>Drawing</h4>' +
      row('Brush size', range('size', 1, 80, $('size').value)) +
      row('See-through', range('alpha', 5, 100, $('alpha').value), 'lower = lighter') +
      row('Steady lines', range('smoothing', 0, 90, $('smoothing').value), 'higher = smoother') +
      '<h4>Onion skin</h4>' +
      row('Show the frames around this one', sw('onion', $('onion').checked)) +
      row('Frames before', range('onBefore', 0, 10, onionSet.before)) +
      row('Frames after', range('onAfter', 0, 10, onionSet.after)) +
      '<button type="button" class="ss-more-btn" data-k="all">All settings…</button>';
    const body = $('ssPropsBody');
    body.querySelectorAll('[data-k]').forEach(c => {
      const k = c.dataset.k;
      const go = () => {
        if (k === 'name') { const n = c.value.trim(); if (n && galleryId) { setGalleryCurrent(galleryId, n); galMeta(galleryId).then(m => { if (m) { m.name = n; return dbRun('readwrite', st => st.put(m, 'meta:' + galleryId)); } }).catch(() => {}); } }
        else if (k === 'fps') { $('fps').value = c.value; $('fps').dispatchEvent(new Event('change')); }
        else if (k === 'bg') { if (c.value !== state.bg) docChange({ bg: c.value }); }
        else if (k === 'loop' || k === 'onion') { if ($(k).checked !== c.checked) $(k).click(); }
        else if (k === 'onBefore' || k === 'onAfter') { onionUI[k === 'onBefore' ? 'before' : 'after'].value = c.value; readOnionUI(); }
        else if (k === 'all') { $('ssProps').hidden = true; openSimpleSettings(); return; }
        else { $(k).value = c.value; $(k).dispatchEvent(new Event('input')); }
        if (c.type === 'range') c.nextElementSibling.textContent = c.value;
        queueSimple();
      };
      if (c.tagName === 'BUTTON') c.onclick = go;
      else c.addEventListener(c.type === 'range' || c.type === 'color' ? 'input' : 'change', go);
    });
    wireModeSwitch(body);
    $('ssProps').hidden = false;
  }
  // The Simple | Full switch: shows which layout is on, and changes it with one tap
  const modeSwitch = () => `<div class="ff-mode" role="radiogroup" aria-label="Interface"><button type="button" role="radio" data-mode="simple" aria-checked="${simpleOn}" class="${simpleOn ? 'on' : ''}">Simple</button><button type="button" role="radio" data-mode="full" aria-checked="${!simpleOn}" class="${simpleOn ? '' : 'on'}">Full</button></div>`;
  function wireModeSwitch(box) { box.querySelectorAll('.ff-mode [data-mode]').forEach(b => { b.onclick = () => { const want = b.dataset.mode === 'simple'; if ($('ssProps')) $('ssProps').hidden = true; if (want !== simpleOn) setSimple(want); syncModeSwitches(); }; }); }
  function syncModeSwitches() { document.querySelectorAll('.ff-mode [data-mode]').forEach(b => { const on = (b.dataset.mode === 'simple') === simpleOn; b.classList.toggle('on', on); b.setAttribute('aria-checked', on); }); }
  // A new frame after this one on every layer: empty on this layer (or a copy of its drawing)
  function simpleNewFrame(copy) {
    stopPlay();
    const l = curLayer();
    if (!l || l.type === 'folder') { setStatus('Pick a layer first'); return; }
    const f = state.frame, rows = tlOrder.length;
    groupUndo(copy ? 'Copy frame' : 'New frame', () => {
      tlSel = { a: { row: 0, f }, b: { row: rows - 1, f } };
      insertFramesSel();
      tlSel = null;
      state.frame = f + 1;
      if (!l.inst && !l.skin && !isLocked(l)) { if (copy ? l.cels[f] : l.cels[f + 1]) keyframesSel(!copy); }
      state.frame = f + 1;
    });
    tlSel = null; refresh();
    setStatus(copy ? `Frame ${f + 2}: a copy of frame ${f + 1}` : `Frame ${f + 2}: a new empty frame`);
  }
  function simpleDeleteFrame() {
    stopPlay();
    if (state.frameCount < 2) { setStatus('The animation needs at least one frame'); return; }
    const f = state.frame;
    tlSel = { a: { row: 0, f }, b: { row: tlOrder.length - 1, f } };
    removeFramesSel();
    tlSel = null;
    state.frame = Math.min(f, state.frameCount - 1); refresh();
  }
  function drawFrameThumb(card) {
    const f = +card.dataset.f, cv = card.querySelector('canvas');
    if (!cv || cv._seq === dataSeq) return;
    cv._seq = dataSeq;
    const g = cv.getContext('2d'), k = cv.width / state.w;
    g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = state.bg; g.fillRect(0, 0, cv.width, cv.height);
    g.setTransform(k, 0, 0, k, 0, 0);
    try { drawFrameLayers(g, f, {}); } catch (err) { /* a picture still loading */ }
  }
  function queueSimple() { if (!simpleOn) return; clearTimeout(simpleTimer); simpleTimer = setTimeout(updateSimple, 60); }
  function updateSimple() {
    if (!simpleOn || !simpleBuilt) return;
    // tools, colour, size, onion
    SS_TOOLS.forEach(([t]) => { const on = t === 'shapes' ? SS_SHAPES.some(([k]) => k === state.tool) : state.tool === t; $('ssTool-' + t).classList.toggle('on', on); $('ssTool-' + t).setAttribute('aria-pressed', on); });
    $('ssColor').querySelector('span').style.background = state.color;
    $('ssSize').value = $('size').value; $('ssSizeVal').textContent = $('size').value;
    $('ssOnion').classList.toggle('on', $('onion').checked);
    $('ssPlay').innerHTML = SVG(SS_ICONS[state.playing ? 'pause' : 'play']);
    $('ssTitle').textContent = `${state.frame + 1} / ${state.frameCount}`;
    $('ssFps').textContent = `${state.fps} fps`;
    $('ssUndo').disabled = !undoStack.length; $('ssRedo').disabled = !redoStack.length;
    // frame strip: one card per frame, the pictures drawn as they come into view
    const box = $('ssFrames');
    if (simpleCount !== state.frameCount) {
      simpleCount = state.frameCount;
      ssObserver.disconnect();
      const H = 54, W = Math.max(30, Math.round(H * state.w / state.h));
      box.innerHTML = Array.from({ length: state.frameCount }, (_, f) => `<button type="button" class="ss-frame" role="option" data-f="${f}" aria-label="Frame ${f + 1}"><canvas width="${W}" height="${H}"></canvas><span>${f + 1}</span></button>`).join('');
      box.querySelectorAll('.ss-frame').forEach(c => ssObserver.observe(c));
      simpleSeq = -1;
    }
    if (simpleSeq !== dataSeq) { simpleSeq = dataSeq; box.querySelectorAll('.ss-frame').forEach(c => { const r = c.getBoundingClientRect(), R = box.getBoundingClientRect(); if (r.right > R.left - 200 && r.left < R.right + 200) drawFrameThumb(c); }); }
    box.querySelectorAll('.ss-frame.on').forEach(c => { c.classList.remove('on'); c.setAttribute('aria-selected', 'false'); });
    const cur = box.querySelector(`.ss-frame[data-f="${state.frame}"]`);
    if (cur) { cur.classList.add('on'); cur.setAttribute('aria-selected', 'true'); if (!state.playing) cur.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
    // onion skin: the frames it shows get its colour (before / after), fainter further away
    box.querySelectorAll('.ss-frame.ss-onion').forEach(c => { c.classList.remove('ss-onion'); c.style.removeProperty('--oc'); c.style.removeProperty('--oo'); c.removeAttribute('data-onion'); });
    if (state.onion && !state.playing) {
      const mark = (k, n, col, sign) => {
        const g = onionFrame(state.frame + sign * k);
        if (g < 0 || g === state.frame) return;
        const c = box.querySelector(`.ss-frame[data-f="${g}"]`);
        if (!c || c.classList.contains('ss-onion')) return;
        c.classList.add('ss-onion'); c.style.setProperty('--oc', col);
        c.style.setProperty('--oo', onionSet.fade ? String(1 - (k - 1) / (n + 1)) : '1');
        c.dataset.onion = (sign < 0 ? '−' : '+') + k;
      };
      for (let k = 1; k <= onionSet.before; k++) mark(k, onionSet.before, onionSet.colBefore, -1);
      for (let k = 1; k <= onionSet.after; k++) mark(k, onionSet.after, onionSet.colAfter, 1);
    }
    // layers sheet
    if (!$('ssLayers').hidden) {
      $('ssLayerList').innerHTML = tlOrder.map(i => {
        const l = state.layers[i];
        return `<div class="ss-layer${i === state.layer ? ' on' : ''}" role="option" aria-selected="${i === state.layer}" data-l="${i}"><canvas width="64" height="36" data-l="${i}"></canvas><span class="ss-lname">${escHtml(l.name)}</span>` +
          `<button type="button" class="ss-eye ss-ico" title="${l.visible ? 'Hide' : 'Show'}" aria-label="${l.visible ? 'Hide' : 'Show'} ${escHtml(l.name)}">${SVG(SS_ICONS[l.visible ? 'eye' : 'eyeOff'])}${l.see && l.visible ? '<i class="ss-see">◐</i>' : ''}</button>` +
          `<button type="button" class="ss-lock ss-ico" title="${l.locked ? 'Unlock' : 'Lock'}" aria-label="${l.locked ? 'Unlock' : 'Lock'} ${escHtml(l.name)}">${SVG(SS_ICONS[l.locked ? 'lock' : 'unlock'])}</button></div>`;
      }).join('');
      $('ssLayerList').querySelectorAll('canvas').forEach(cv => {
        const g = cv.getContext('2d'), k = cv.width / state.w; g.fillStyle = state.bg; g.fillRect(0, 0, cv.width, cv.height); g.setTransform(k, 0, 0, k, 0, 0);
        try { drawLayer(g, state.layers[+cv.dataset.l], state.frame, { layers: state.layers }); } catch (err) { /* nothing to show */ }
      });
    }
  }
  function setSimple(on) {
    simpleOn = !!on;
    try { localStorage.setItem(SIMPLE_KEY, simpleOn ? '1' : '0'); } catch (err) { /* private browsing */ }
    if (simpleOn) buildSimple();
    document.body.classList.toggle('simple', simpleOn);
    document.body.classList.remove('ss-more');
    if ($('ssPop')) $('ssPop').hidden = true;
    if ($('ssLayers') && !simpleOn) $('ssLayers').hidden = true;
    if ($('ssHome') && !simpleOn) hideHome();
    syncModeSwitches();
    if ($('ssProps') && !simpleOn) $('ssProps').hidden = true;
    simpleCount = -1;
    afterLayout();
    requestAnimationFrame(() => requestAnimationFrame(() => zoomFit())); // the canvas fits the new space
    if (simpleOn) { updateSimple(); setStatus('Simple mode: ☰ has everything else, and "Full interface" switches back'); }
    else setStatus('Full interface. "Simple" at the top switches to the clean layout.');
  }
  {
    const b = document.createElement('div');
    b.id = 'btnSimple'; b.title = 'Simple: a clean screen with just the tools, the canvas, the frames and the layers. Full: every tool and panel.';
    b.innerHTML = modeSwitch();
    $('btnHelp').parentNode.insertBefore(b, $('btnHelp'));
    wireModeSwitch(b);
    let saved = null; try { saved = localStorage.getItem(SIMPLE_KEY); } catch (err) { /* private browsing */ }
    const phone = window.matchMedia && window.matchMedia('(max-width: 900px)').matches;
    // the Android and iOS apps start in Simple mode on every device; elsewhere only on phones
    if (saved === '1' || (saved == null && (phone || nativeApp) && !new URLSearchParams(location.search).has('selftest'))) setTimeout(() => setSimple(true), 0);
  }
  // The Android Back button: closes the open menu, sheet, panel or dialog, stops playback; true if it did
  window.FreeFrameBack = () => {
    const d = [...document.querySelectorAll('dialog[open]')].pop();
    if (d) { d.close(); return true; }
    if (tour) { endTour(); return true; }
    if ($('frameMenu')) { closeFrameMenu(); return true; }
    const pop = document.querySelector('#ssPop:not([hidden]), .help-pop, .ctx-menu'); // floating menus only
    if (pop) { if (pop.id === 'ssPop') pop.hidden = true; else pop.remove(); return true; }
    if (simpleOn && document.body.classList.contains('ss-more')) { document.body.classList.remove('ss-more'); return true; }
    if (simpleOn && $('ssLayers') && !$('ssLayers').hidden) { $('ssLayers').hidden = true; return true; }
    if (simpleOn && $('ssProps') && !$('ssProps').hidden) { $('ssProps').hidden = true; return true; }
    if (state.playing) { stopPlay(); return true; }
    if (textEdit) { commitText(); return true; }
    if (editing) { exitSymbol(); return true; }
    if (simpleOn && $('ssHome') && $('ssHome').hidden) { showHome(); return true; } // from an animation, Back goes to My animations
    autosaveNow(); // going to the background: keep the work
    return false;
  };
  window.FreeFrame = { updater, checkForUpdate, tryApplyUpdate, updateSafe, state, render, refresh, autosaveNow, renderMix, projectData: projectFileData, loadProject: loadProjectData, applyDoc, speechShapes, memoryUse, packIdle, undoMemory, setSimple, showHome, captureDownloads: null };
})();
