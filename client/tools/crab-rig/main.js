
const SPRITE = { w: 420, h: 270 };
const VIEWS = { "34": "3/4 (как спрайт)", front: "Анфас", back: "Со спины" };
const GIZMO = { rot: 74, hit: 10, knob: 7 };
const CAM0 = { x: 210, y: 140, z: 1.7 };
const SHELL_S = 0.456;
const ALPHA_HIT = 24;
const TL = { label: 190, row: 20, ruler: 26 };
const HISTORY = 120;
const KEY = (view) => `crabrig.v1.${view}`;
const PROPS = ["x", "y", "rot", "sx", "sy"];
const DEFAULT_PROP = { x: 0, y: 0, rot: 0, sx: 1, sy: 1 };
const D2R = Math.PI / 180;

const LAYOUT = {
  backpack: { at: [238, 50], s: 0.28, rot: 0, z: 10, center: true },
  leg_l3: { at: [104, 114], knee: [68, 100], foot: [28, 160], z: 20 },
  leg_l2: { at: [92, 150], knee: [52, 168], foot: [42, 220], z: 22 },
  leg_l1: { at: [95, 140], knee: [35, 142], foot: [6, 240], z: 24 },
  leg_r1: { at: [285, 122], knee: [356, 108], foot: [414, 228], z: 20 },
  leg_r2: { at: [298, 142], knee: [340, 152], foot: [388, 218], z: 22 },
  leg_r3: { at: [298, 152], knee: [352, 168], foot: [344, 252], z: 24 },
  eye_l: { at: [121, 92], s: 0.38, rot: 0, z: 50 },
  eye_r: { at: [243, 106], s: 0.38, rot: 0, z: 52 },
  claw_l: { at: [112, 134], s: 0.40, rot: 0, z: 60 },
  claw_r: { at: [255, 152], s: 0.42, rot: 0, z: 62 },
};
const LEG_RANGE = [0.40, 0.56];

const $ = (s, el = document) => el.querySelector(s);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const round = (v, n = 2) => Math.round(v * 10 ** n) / 10 ** n;
const deep = (o) => JSON.parse(JSON.stringify(o));
function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === "class") e.className = v;
    else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (v !== undefined && v !== null && v !== false) e.setAttribute(k, v === true ? "" : v);
  }
  for (const c of kids.flat()) if (c != null) e.append(c.nodeType ? c : document.createTextNode(c));
  return e;
}
function labelOf(id) {
  const side = (s) => (s === "l" ? "правая" : "левая");
  let m;
  if (id === "shell") return "Панцирь";
  if (id === "backpack") return "Рюкзак";
  if ((m = id.match(/^eye_([lr])(_pupil|_glint)?$/))) return `${m[1] === "l" ? "Правый" : "Левый"} ${m[2] === "_pupil" ? "зрачок" : m[2] === "_glint" ? "блик" : "глаз"}`;
  if ((m = id.match(/^claw_([lr])(_arm|_finger)?$/))) return `Клешня ${side(m[1])}${m[2] === "_arm" ? ": предплечье" : m[2] === "_finger" ? ": малый палец" : ""}`;
  if ((m = id.match(/^leg_([lr])(\d)_(upper|lower)$/))) return `Нога ${m[1] === "l" ? "П" : "Л"}${m[2]} ${m[3] === "upper" ? "верх" : "низ"}`;
  return id;
}

const S = {
  view: "34", mode: "setup",      // setup: расстановка; anim: анимация
  sel: null,                      // id выбранной части
  clipName: null, t: 0, playing: false, speed: 1,
  cam: { ...CAM0 }, ghost: false, ghostAlpha: 0.45, joints: true, grid: true, onion: false,
  solo: false,                    // показывать только выбранную часть (временно, на проект не влияет)
  selKey: null,                   // {part, t}
  tlScroll: 0, fileHandle: null,
};
let P = null;
let byId = {};
let A = null;
let sprite = null;
const undoStack = [], redoStack = [];

const loadImg = (src) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error(src)); i.src = src; });
async function loadAssets(view) {
  const joints = await (await fetch(`parts/${view}/joints.json`)).json();
  const imgs = {}, alpha = {};
  await Promise.all(Object.keys(joints).map(async (n) => {
    const im = await loadImg(`parts/${view}/${n}.png`);
    imgs[n] = im;
    const c = document.createElement("canvas"); c.width = im.width; c.height = im.height;
    const g = c.getContext("2d", { willReadFrequently: true }); g.drawImage(im, 0, 0);
    const d = g.getImageData(0, 0, im.width, im.height).data, a = new Uint8Array(im.width * im.height);
    for (let i = 0; i < a.length; i++) a[i] = d[i * 4 + 3];
    alpha[n] = a;
  }));
  return { joints, imgs, alpha };
}

function buildDefault(view, J) {
  const parts = [];
  const mk = (id, o) => parts.push({ id, parent: null, x: 0, y: 0, rot: 0, sx: 1, sy: 1, px: 0, py: 0, z: 0, visible: true, locked: false, ...o });
  const piv = (id) => J[id].pivot || [J[id].w / 2, J[id].h / 2];
  const center = (id) => [J[id].w / 2, J[id].h / 2];
  mk("shell", { x: 200, y: 118, sx: SHELL_S, sy: SHELL_S, px: center("shell")[0], py: center("shell")[1], z: 40 });
  const toShell = (at) => [(at[0] - 200) / SHELL_S, (at[1] - 118) / SHELL_S];
  const ang = (v) => Math.atan2(v[1], v[0]) / D2R;
  for (const [name, r] of Object.entries(LAYOUT)) {
    if (name.startsWith("leg_")) {
      const up = `${name}_upper`, lo = `${name}_lower`;
      if (!J[up] || !J[lo]) continue;
      const vU = [J[up].tip[0] - J[up].pivot[0], J[up].tip[1] - J[up].pivot[1]];
      const vL = [J[lo].tip[0] - J[lo].pivot[0], J[lo].tip[1] - J[lo].pivot[1]];
      const dK = [r.knee[0] - r.at[0], r.knee[1] - r.at[1]], dF = [r.foot[0] - r.knee[0], r.foot[1] - r.knee[1]];
      const want = (Math.hypot(...dK) / Math.hypot(...vU) + Math.hypot(...dF) / Math.hypot(...vL)) / 2;
      const s = clamp(want, LEG_RANGE[0], LEG_RANGE[1]);
      const rot = ang(dK) - ang(vU);
      const [lx, ly] = toShell(r.at);
      mk(up, { parent: "shell", x: lx, y: ly, rot, sx: s / SHELL_S, sy: s / SHELL_S, px: J[up].pivot[0], py: J[up].pivot[1], z: r.z });
      mk(lo, { parent: up, x: J[up].tip[0] - J[up].pivot[0], y: J[up].tip[1] - J[up].pivot[1], rot: ang(dF) - ang(vL) - rot, px: J[lo].pivot[0], py: J[lo].pivot[1], z: r.z - 1 });
    } else if (J[name] && J[`${name}_arm`]) {
      const arm = `${name}_arm`, [lx, ly] = toShell(r.at), sc = r.s / SHELL_S;
      mk(arm, { parent: "shell", x: lx, y: ly, rot: r.rot, sx: sc, sy: sc, px: J[arm].pivot[0], py: J[arm].pivot[1], z: r.z - 0.2 });
      mk(name, { parent: arm, x: J[name].anchor[0] - J[arm].anchor[0], y: J[name].anchor[1] - J[arm].anchor[1], px: J[name].pivot[0], py: J[name].pivot[1], z: r.z });
      const fin = `${name}_finger`;
      if (J[fin]) mk(fin, { parent: name, x: J[fin].anchor[0] - J[name].pivot[0], y: J[fin].anchor[1] - J[name].pivot[1], px: J[fin].pivot[0], py: J[fin].pivot[1], z: r.z - 0.1 });
    } else if (J[name]) {
      const [lx, ly] = toShell(r.at);
      const pv = r.center ? center(name) : piv(name);
      mk(name, { parent: "shell", x: lx, y: ly, rot: r.rot, sx: r.s / SHELL_S, sy: r.s / SHELL_S, px: pv[0], py: pv[1], z: r.z });
    }
  }
  for (const side of ["l", "r"]) {
    for (const tag of ["pupil", "glint"]) {
      const id = `eye_${side}_${tag}`, eye = `eye_${side}`;
      if (!J[id] || !J[eye]) continue;
      const pv = piv(eye), pup = `eye_${side}_pupil`;
      if (tag === "glint" && J[pup]) { // блик едет вместе со зрачком: ребёнок зрачка, положение относительно его центра
        mk(id, { parent: pup, x: J[id].at[0] - J[pup].at[0], y: J[id].at[1] - J[pup].at[1], px: J[id].pivot[0], py: J[id].pivot[1], z: byId0(parts, eye).z + 0.2 });
        continue;
      }
      mk(id, { parent: eye, x: J[id].at[0] - pv[0], y: J[id].at[1] - pv[1], px: J[id].pivot[0], py: J[id].pivot[1], z: byId0(parts, eye).z + (tag === "pupil" ? 0.1 : 0.2) });
    }
  }
  if (view === "back") { // со спины рюкзак ближе всех к зрителю, клешни закрыты панцирем
    const set = (id, o) => { const q = byId0(parts, id); if (q) Object.assign(q, o); };
    set("backpack", { z: 45, x: 0, y: -62, sx: 0.28 / SHELL_S, sy: 0.28 / SHELL_S });
    set("claw_l", { z: 30 }); set("claw_r", { z: 30 });
  }
  return { v: 1, view, parts, anims: {} };
}
const byId0 = (parts, id) => parts.find((p) => p.id === id);

function migrateClaws(proj, J) {
  for (const s of ["l", "r"]) {
    const hand = `claw_${s}`, arm = `${hand}_arm`;
    const old = proj.parts.find((q) => q.id === hand);
    if (!J[arm] || !old || proj.parts.some((q) => q.id === arm)) continue;
    const E = J[hand].anchor, oldPivot = [old.px, old.py];
    const armPart = { visible: old.visible, locked: old.locked, id: arm, parent: old.parent, x: old.x, y: old.y, rot: old.rot, sx: old.sx, sy: old.sy, px: old.px - J[arm].origin[0], py: old.py - J[arm].origin[1], z: old.z - 0.2 };
    Object.assign(old, { parent: arm, x: E[0] - oldPivot[0], y: E[1] - oldPivot[1], rot: 0, sx: 1, sy: 1, px: E[0], py: E[1] });
    proj.parts.push(armPart);
    for (const c of Object.values(proj.anims || {})) if (c.tracks && c.tracks[hand]) { c.tracks[arm] = c.tracks[hand]; delete c.tracks[hand]; }
  }
}
function reindex() { byId = Object.fromEntries(P.parts.map((p) => [p.id, p])); }
function mergeWithAssets(proj, J, view) {
  migrateClaws(proj, J);
  const def = buildDefault(view, J);
  const have = new Set(proj.parts.map((p) => p.id));
  for (const p of def.parts) {
    if (have.has(p.id)) continue;
    proj.parts.push(p);
    const host = /_finger$/.test(p.id) && proj.parts.find((q) => q.id === p.parent);
    if (host) p.z = host.z - 0.1;
  }
  proj.parts = proj.parts.filter((p) => J[p.id]);
  for (const p of proj.parts) if (p.parent && !J[p.parent]) p.parent = null;
  for (const side of ["l", "r"]) {
    const g = proj.parts.find((q) => q.id === `eye_${side}_glint`), pu = proj.parts.find((q) => q.id === `eye_${side}_pupil`);
    if (g && pu && g.parent === `eye_${side}`) {
      const mk = (q) => new DOMMatrix().translate(q.x, q.y).rotate(q.rot).scale(q.sx, q.sy);
      const d = decompose(mk(pu).inverse().multiply(mk(g)));
      Object.assign(g, { parent: pu.id, x: d.x, y: d.y, rot: d.rot, sx: d.sx, sy: d.sy });
    }
  }
  proj.anims ||= {};
  for (const c of Object.values(proj.anims)) { c.tracks ||= {}; c.interp ||= "cubic"; c.fps ||= 24; c.dur ||= 1; if (c.loop === undefined) c.loop = true; }
  return proj;
}
async function setView(view, project) {
  S.playing = false;
  A = await loadAssets(view);
  S.view = view;
  let proj = project;
  if (!proj) { try { proj = JSON.parse(localStorage.getItem(KEY(view)) || "null"); } catch { proj = null; } }
  P = mergeWithAssets(proj || buildDefault(view, A.joints), A.joints, view);
  P.view = view;
  reindex();
  S.sel = byId.shell ? "shell" : P.parts[0].id;
  const names = Object.keys(P.anims);
  S.clipName = names[0] || null;
  S.t = 0; S.selKey = null; S.fileHandle = null;
  if (!S.clipName) S.mode = "setup";
  undoStack.length = 0; redoStack.length = 0;
  S.ghost = view === "34" && S.ghost;
  rebuildAll();
}
let saveTimer = 0;
function autosave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { try { localStorage.setItem(KEY(S.view), JSON.stringify(P)); } catch { /* места нет: не страшно, есть файл */ } }, 250);
}
function changed() { reindex(); autosave(); }
function snap() {
  undoStack.push(JSON.stringify(P));
  if (undoStack.length > HISTORY) undoStack.shift();
  redoStack.length = 0;
}
function undo() {
  if (!undoStack.length) return;
  redoStack.push(JSON.stringify(P));
  P = JSON.parse(undoStack.pop()); reindex(); autosave();
  if (!byId[S.sel]) S.sel = P.parts[0].id;
  if (S.clipName && !P.anims[S.clipName]) S.clipName = Object.keys(P.anims)[0] || null;
  rebuildAll();
}
function redo() {
  if (!redoStack.length) return;
  undoStack.push(JSON.stringify(P));
  P = JSON.parse(redoStack.pop()); reindex(); autosave();
  if (!byId[S.sel]) S.sel = P.parts[0].id;
  rebuildAll();
}

const clip = () => (S.clipName ? P.anims[S.clipName] : null);
const frameT = (c) => 1 / (c?.fps || 24);
const quant = (t, c) => Math.round(t / frameT(c)) * frameT(c);
function sample(keys, t, c, def) {
  const n = keys.length;
  if (!n) return def;
  if (n === 1) return keys[0].v;
  const dur = c.dur, loop = c.loop;
  if (loop) t = ((t % dur) + dur) % dur;
  let i = -1;
  for (let k = 0; k < n; k++) { if (keys[k].t <= t) i = k; else break; }
  const K = (idx) => {
    if (!loop) return keys[clamp(idx, 0, n - 1)];
    const w = Math.floor(idx / n), m = ((idx % n) + n) % n;
    return { t: keys[m].t + w * dur, v: keys[m].v };
  };
  if (!loop) { if (i < 0) return keys[0].v; if (i === n - 1) return keys[n - 1].v; }
  const a = K(i), b = K(i + 1), dt = b.t - a.t, u = dt > 1e-9 ? (t - a.t) / dt : 0;
  if (c.interp === "step") return a.v;
  if (c.interp === "linear") return a.v + (b.v - a.v) * u;
  const p0 = K(i - 1), p3 = K(i + 2);
  const tan = (p, q, r) => ((r.t - p.t) > 1e-9 ? (r.v - p.v) / (r.t - p.t) : 0);
  const m1 = tan(p0, a, b), m2 = tan(a, b, p3), u2 = u * u, u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * a.v + (u3 - 2 * u2 + u) * dt * m1 + (-2 * u3 + 3 * u2) * b.v + (u3 - u2) * dt * m2;
}
function effective(p, t) {
  const e = { x: p.x, y: p.y, rot: p.rot, sx: p.sx, sy: p.sy };
  const c = clip(), tr = c && t != null ? c.tracks[p.id] : null;
  if (tr) {
    e.x += sample(tr.x || [], t, c, 0); e.y += sample(tr.y || [], t, c, 0); e.rot += sample(tr.rot || [], t, c, 0);
    e.sx *= sample(tr.sx || [], t, c, 1); e.sy *= sample(tr.sy || [], t, c, 1);
  }
  return e;
}
function worldMatrices(t) {
  const M = {};
  const get = (id) => {
    if (M[id]) return M[id];
    const p = byId[id], e = effective(p, t);
    const par = p.parent && byId[p.parent] ? get(p.parent) : new DOMMatrix();
    return (M[id] = par.translate(e.x, e.y).rotate(e.rot).scale(e.sx, e.sy));
  };
  for (const p of P.parts) get(p.id);
  return M;
}
const poseTime = () => (S.mode === "anim" || S.playing ? S.t : null);
function setKey(c, id, prop, t, v) {
  const tr = (c.tracks[id] ||= {});
  const arr = (tr[prop] ||= []);
  const f = arr.find((k) => Math.abs(k.t - t) < 1e-6);
  if (f) f.v = v; else { arr.push({ t, v }); arr.sort((a, b) => a.t - b.t); }
}
function keysAt(c, id, t) { const tr = c.tracks[id]; if (!tr) return false; return PROPS.some((p) => (tr[p] || []).some((k) => Math.abs(k.t - t) < 1e-6)); }
function keyTimes(c, id) {
  const tr = c.tracks[id]; if (!tr) return [];
  const set = new Set();
  for (const p of PROPS) for (const k of tr[p] || []) set.add(round(k.t, 5));
  return [...set].sort((a, b) => a - b);
}
function keyAllProps(c, id, t) {
  const p = byId[id], e = effective(p, t);
  setKey(c, id, "x", t, e.x - p.x); setKey(c, id, "y", t, e.y - p.y); setKey(c, id, "rot", t, e.rot - p.rot);
  setKey(c, id, "sx", t, e.sx / p.sx); setKey(c, id, "sy", t, e.sy / p.sy);
}
function deleteKeysAt(c, id, t) {
  const tr = c.tracks[id]; if (!tr) return;
  for (const p of PROPS) tr[p] = (tr[p] || []).filter((k) => Math.abs(k.t - t) > 1e-6);
  if (PROPS.every((p) => !(tr[p] || []).length)) delete c.tracks[id];
}
function setEff(p, change) {
  if (S.mode === "setup") { Object.assign(p, change); changed(); return; }
  const c = clip(); if (!c) return;
  const t = quant(S.t, c);
  for (const [k, v] of Object.entries(change)) setKey(c, p.id, k, t, k === "sx" || k === "sy" ? v / p[k] : v - p[k]);
  S.selKey = { part: p.id, t };
  changed();
}

const stage = $("#stage"), sctx = stage.getContext("2d");
let dpr = 1, SW = 1, SH = 1;
function camCss() { return new DOMMatrix().translate(SW / 2, SH / 2).scale(S.cam.z).translate(-S.cam.x, -S.cam.y); }
function sorted() { return [...P.parts].sort((a, b) => a.z - b.z); }
function drawParts(ctx, base, M, alpha, tint) {
  for (const p of sorted()) {
    if (!p.visible || (S.solo && S.sel && p.id !== S.sel)) continue;
    ctx.globalAlpha = alpha;
    ctx.setTransform(base.multiply(M[p.id]));
    ctx.drawImage(A.imgs[p.id], -p.px, -p.py);
  }
  ctx.globalAlpha = 1;
}
function drawStage() {
  const w = stage.clientWidth, hgt = stage.clientHeight;
  if (w !== SW || hgt !== SH || stage.width !== Math.round(w * dpr)) {
    dpr = window.devicePixelRatio || 1; SW = w; SH = hgt;
    stage.width = Math.round(w * dpr); stage.height = Math.round(hgt * dpr);
  }
  const g = sctx, D = new DOMMatrix([dpr, 0, 0, dpr, 0, 0]);
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.fillStyle = "#e9e6dd"; g.fillRect(0, 0, stage.width, stage.height);
  const cam = D.multiply(camCss());
  if (S.grid) {
    g.setTransform(cam); g.lineWidth = 1 / (S.cam.z * dpr);
    g.strokeStyle = "#0000001a"; g.beginPath();
    for (let x = -100; x <= 520; x += 20) { g.moveTo(x, -100); g.lineTo(x, 380); }
    for (let y = -100; y <= 380; y += 20) { g.moveTo(-100, y); g.lineTo(520, y); }
    g.stroke();
    g.strokeStyle = "#c0301a66"; g.lineWidth = 2 / (S.cam.z * dpr); g.strokeRect(0, 0, SPRITE.w, SPRITE.h);
  }
  if (S.ghost && sprite) { g.setTransform(cam); g.globalAlpha = S.ghostAlpha; g.drawImage(sprite, 0, 0, SPRITE.w, SPRITE.h); g.globalAlpha = 1; }
  const t = poseTime();
  const c = clip();
  if (S.onion && S.mode === "anim" && c) {
    const step = Math.max(frameT(c) * 3, c.dur / 16);
    for (const dt of [-step, step]) drawParts(g, cam, worldMatrices(c.loop ? ((S.t + dt) % c.dur + c.dur) % c.dur : clamp(S.t + dt, 0, c.dur)), 0.22);
  }
  const M = worldMatrices(t);
  drawParts(g, cam, M, 1);
  g.setTransform(D);
  drawGizmo(g, M);
}
function screenOf(M, id, lx, ly) { return camCss().multiply(M[id]).transformPoint(new DOMPoint(lx, ly)); }
function gizmoOf(M, id) {
  const p = byId[id], im = A.imgs[id];
  const m = camCss().multiply(M[id]);
  const o = m.transformPoint(new DOMPoint(0, 0));
  const up = m.transformPoint(new DOMPoint(0, -1)), ux = up.x - o.x, uy = up.y - o.y, ul = Math.hypot(ux, uy) || 1;
  return {
    o, knobRot: { x: o.x + (ux / ul) * GIZMO.rot, y: o.y + (uy / ul) * GIZMO.rot },
    corners: [[0, 0], [im.width, 0], [im.width, im.height], [0, im.height]].map(([x, y]) => m.transformPoint(new DOMPoint(x - p.px, y - p.py))),
  };
}
function drawGizmo(g, M) {
  const id = S.sel; if (!id || !byId[id]) return;
  const gz = gizmoOf(M, id), p = byId[id];
  g.lineWidth = 1.5; g.strokeStyle = "#1a8fd0"; g.setLineDash([5, 4]);
  g.beginPath(); gz.corners.forEach((c, i) => (i ? g.lineTo(c.x, c.y) : g.moveTo(c.x, c.y))); g.closePath(); g.stroke(); g.setLineDash([]);
  g.strokeStyle = "#e0701a"; g.beginPath(); g.moveTo(gz.o.x, gz.o.y); g.lineTo(gz.knobRot.x, gz.knobRot.y); g.stroke();
  const dot = (pt, r, fill, stroke) => { g.beginPath(); g.arc(pt.x, pt.y, r, 0, 7); g.fillStyle = fill; g.fill(); g.strokeStyle = stroke; g.lineWidth = 2; g.stroke(); };
  dot(gz.knobRot, GIZMO.knob, "#fff", "#e0701a");
  const sc = gz.corners[2]; g.fillStyle = "#fff"; g.strokeStyle = "#1a8fd0"; g.lineWidth = 2; g.fillRect(sc.x - 6, sc.y - 6, 12, 12); g.strokeRect(sc.x - 6, sc.y - 6, 12, 12);
  dot(gz.o, 6, S.mode === "setup" ? "#e22" : "#999", "#fff");
  if (S.joints) {
    for (const q of P.parts) {
      if (q.id === id) continue;
      const o = camCss().multiply(M[q.id]).transformPoint(new DOMPoint(0, 0));
      g.beginPath(); g.arc(o.x, o.y, 3, 0, 7); g.fillStyle = q.parent ? "#2a8a4a" : "#c03030"; g.fill();
    }
  }
}

let drag = null;
const toWorld = (ev) => camCss().inverse().transformPoint(new DOMPoint(ev.offsetX, ev.offsetY));
function hitPart(ev) {
  const w = toWorld(ev), M = worldMatrices(poseTime());
  for (const p of sorted().reverse()) {
    if (!p.visible || p.locked || (S.solo && S.sel && p.id !== S.sel)) continue;
    const q = M[p.id].inverse().transformPoint(w), ix = Math.floor(q.x + p.px), iy = Math.floor(q.y + p.py), im = A.imgs[p.id];
    if (ix < 0 || iy < 0 || ix >= im.width || iy >= im.height) continue;
    if (A.alpha[p.id][iy * im.width + ix] > ALPHA_HIT) return p.id;
  }
  return null;
}
function parentLinear(p, M) { // обратная линейная часть матрицы родителя: перевод сдвига мира в локальный
  const pm = p.parent ? M[p.parent] : new DOMMatrix();
  const inv = pm.inverse(), o = inv.transformPoint(new DOMPoint(0, 0));
  return (dx, dy) => { const r = inv.transformPoint(new DOMPoint(dx, dy)); return { x: r.x - o.x, y: r.y - o.y }; };
}
function parentRotation(p, M) { if (!p.parent) return 0; const m = M[p.parent]; return Math.atan2(m.b, m.a) / D2R; }
stage.addEventListener("pointerdown", (ev) => {
  stage.setPointerCapture(ev.pointerId);
  const pt = { x: ev.offsetX, y: ev.offsetY };
  if (ev.button === 1 || ev.button === 2) {
    drag = { kind: "pan", sx: pt.x, sy: pt.y, cx: S.cam.x, cy: S.cam.y, left: false, moved: true }; return;
  }
  if (S.playing) { S.playing = false; buildClipbar(); }
  const M = worldMatrices(poseTime());
  if (S.sel && byId[S.sel] && !byId[S.sel].locked) {
    const gz = gizmoOf(M, S.sel), p = byId[S.sel], e = effective(p, poseTime());
    const near = (a, r) => Math.hypot(a.x - pt.x, a.y - pt.y) <= r;
    if (near(gz.knobRot, GIZMO.hit)) { snap(); drag = { kind: "rot", a0: Math.atan2(pt.y - gz.o.y, pt.x - gz.o.x), r0: e.rot, id: p.id }; return; }
    if (near(gz.corners[2], GIZMO.hit)) { snap(); drag = { kind: "scale", d0: Math.hypot(pt.x - gz.o.x, pt.y - gz.o.y) || 1, sx0: e.sx, sy0: e.sy, id: p.id }; return; }
    if (S.mode === "setup" && near(gz.o, GIZMO.hit)) { snap(); drag = { kind: "pivot", id: p.id }; return; }
  }
  const hit = hitPart(ev);
  if (hit) {
    S.sel = hit; refreshSel();
    if (!byId[hit].locked) {
      snap();
      const e = effective(byId[hit], poseTime());
      drag = { kind: "move", id: hit, w0: toWorld(ev), x0: e.x, y0: e.y };
    }
  } else { drag = { kind: "pan", sx: pt.x, sy: pt.y, cx: S.cam.x, cy: S.cam.y, left: true, moved: false }; }
});
stage.addEventListener("pointermove", (ev) => {
  if (!drag) return;
  const pt = { x: ev.offsetX, y: ev.offsetY };
  if (drag.kind === "pan") { if (Math.hypot(pt.x - drag.sx, pt.y - drag.sy) > 3) drag.moved = true; S.cam.x = drag.cx - (pt.x - drag.sx) / S.cam.z; S.cam.y = drag.cy - (pt.y - drag.sy) / S.cam.z; return; }
  const p = byId[drag.id], M = worldMatrices(poseTime());
  if (drag.kind === "move") {
    const w = toWorld(ev), d = parentLinear(p, M)(w.x - drag.w0.x, w.y - drag.w0.y);
    setEff(p, { x: drag.x0 + d.x, y: drag.y0 + d.y });
  } else if (drag.kind === "rot") {
    const o = gizmoOf(M, p.id).o;
    let r = drag.r0 + (Math.atan2(pt.y - o.y, pt.x - o.x) - drag.a0) / D2R;
    if (ev.shiftKey) r = Math.round(r / 5) * 5;
    setEff(p, { rot: r });
  } else if (drag.kind === "scale") {
    const o = gizmoOf(M, p.id).o, k = (Math.hypot(pt.x - o.x, pt.y - o.y) || 1) / drag.d0;
    setEff(p, ev.shiftKey ? { sx: drag.sx0 * k, sy: drag.sy0 } : { sx: drag.sx0 * k, sy: drag.sy0 * k });
  } else if (drag.kind === "pivot") {
    const w = toWorld(ev), q = M[p.id].inverse().transformPoint(w);
    movePivot(p, p.px + q.x, p.py + q.y);
  }
});
stage.addEventListener("pointerup", () => {
  if (drag && drag.kind === "pan" && drag.left && !drag.moved) deselect();
  drag = null; refreshAfterEdit();
});
function deselect() { if (!S.sel) return; S.sel = null; S.selKey = null; refreshSel(); }
stage.addEventListener("contextmenu", (e) => e.preventDefault());
stage.addEventListener("wheel", (ev) => {
  ev.preventDefault();
  if (ev.altKey && S.sel) {
    const p = byId[S.sel], e = effective(p, poseTime()), k = Math.exp(-ev.deltaY * 0.0012);
    snap(); setEff(p, { sx: e.sx * k, sy: e.sy * k }); refreshAfterEdit(); return;
  }
  const w = toWorld(ev), k = Math.exp(-ev.deltaY * 0.0015);
  S.cam.z = clamp(S.cam.z * k, 0.3, 14);
  const w2 = toWorld(ev);
  S.cam.x += w.x - w2.x; S.cam.y += w.y - w2.y;
}, { passive: false });
function movePivot(p, npx, npy) {
  const d = [npx - p.px, npy - p.py];
  const o = new DOMMatrix().rotate(p.rot).scale(p.sx, p.sy).transformPoint(new DOMPoint(d[0], d[1]));
  p.x += o.x; p.y += o.y; p.px = npx; p.py = npy;
  for (const q of P.parts) if (q.parent === p.id) { q.x -= d[0]; q.y -= d[1]; }
  changed();
}

const top = $("#top"), partsEl = $("#parts"), propsEl = $("#props"), clipbar = $("#clipbar");
function toast(msg) { const t = $("#toast"); t.textContent = msg; t.style.opacity = 1; clearTimeout(toast.k); toast.k = setTimeout(() => (t.style.opacity = 0), 1800); }
function buildTop() {
  top.replaceChildren();
  const view = h("select", { onchange: async (e) => { await setView(e.target.value); } }, Object.entries(VIEWS).map(([k, v]) => h("option", { value: k, selected: k === S.view }, v)));
  const modeBtn = (m, label) => h("button", { class: S.mode === m ? "on" : "", onclick: () => setMode(m) }, label);
  top.append(
    h("span", { class: "dim" }, "Вид:"), view, h("span", { class: "sep" }),
    h("span", { class: "modeSw" }, modeBtn("setup", "Расстановка"), modeBtn("anim", "Анимация")), h("span", { class: "sep" }),
    h("button", { onclick: undo, title: "Ctrl+Z" }, "Отменить"), h("button", { onclick: redo, title: "Ctrl+Y" }, "Повторить"), h("span", { class: "sep" }),
    h("button", { onclick: () => saveFile(false), title: "Ctrl+S. В файл пишется всё сразу: расстановка частей и все клипы анимаций этого вида" }, "Сохранить всё"), h("button", { onclick: () => saveFile(true), title: "то же, но в новый файл" }, "Сохранить как…"),
    h("button", { onclick: openFile }, "Открыть…"), h("button", { onclick: resetProject, title: "вернуть стартовую раскладку этого вида" }, "Сбросить вид"), h("span", { class: "sep" }),
    h("label", {}, h("input", { type: "checkbox", checked: S.ghost, onchange: (e) => { S.ghost = e.target.checked; } }), " призрак спрайта "),
    h("input", { type: "range", min: 0.1, max: 1, step: 0.05, value: S.ghostAlpha, oninput: (e) => { S.ghostAlpha = Number(e.target.value); } }),
    h("label", {}, h("input", { type: "checkbox", checked: S.joints, onchange: (e) => { S.joints = e.target.checked; } }), " шарниры"),
    h("label", {}, h("input", { type: "checkbox", checked: S.grid, onchange: (e) => { S.grid = e.target.checked; } }), " сетка"),
    h("button", { onclick: () => { S.cam = { ...CAM0 }; } }, "Вписать"),
    h("button", { onclick: deselect, title: "Esc или клик по пустому месту" }, "Отменить выделение"), h("span", { class: "sep" }),
    h("button", { onclick: exportSheet }, "PNG-кадры клипа"),
  );
}
function setMode(m) {
  if (m === "anim" && !clip()) {
    snap(); const name = "idle"; P.anims[name] = { dur: 1, fps: 24, loop: true, interp: "cubic", tracks: {} }; S.clipName = name; changed();
  }
  S.mode = m; S.playing = false; S.t = 0; rebuildAll();
}
function depthOf(p) { let d = 0, q = p; while (q.parent && byId[q.parent] && d < 8) { d++; q = byId[q.parent]; } return d; }
function setAllVisible(v) { snap(); for (const p of P.parts) p.visible = v; changed(); buildParts(); }
function toggleSolo() { if (!S.sel) { toast("Сначала выберите часть"); return; } S.solo = !S.solo; buildParts(); toast(S.solo ? "Видна только выбранная часть" : "Видны все части"); }
function toggleVisible(p) { snap(); p.visible = !p.visible; changed(); buildParts(); }
function buildParts() {
  partsEl.replaceChildren(h("div", { class: "pbar" },
    h("button", { onclick: () => setAllVisible(true), title: "включить видимость всех частей" }, "Показать все"),
    h("button", { onclick: () => setAllVisible(false), title: "выключить видимость всех частей" }, "Скрыть все"),
    h("label", { title: "Shift+V: показывать только выбранную часть, остальные временно скрыты (проект не меняется)" },
      h("input", { type: "checkbox", checked: S.solo, onchange: toggleSolo }), " только выбранная"),
    h("div", { class: "dim phint" }, "Кружок слева: видимость (V). Квадрат: замок. Alt+клик по кружку: только эта часть.")));
  for (const p of sorted().reverse()) {
    const row = h("div", { class: "prow" + (p.id === S.sel ? " sel" : "") + (p.visible ? "" : " hid"), onclick: () => { S.sel = p.id; refreshSel(); } },
      h("button", { class: "ic" + (p.visible ? " act" : ""), title: "видимость части (V); Alt+клик: показать только эту часть", onclick: (e) => {
        e.stopPropagation();
        if (e.altKey) { S.sel = p.id; S.solo = !S.solo; buildParts(); buildProps(); return; }
        toggleVisible(p);
      } }, p.visible ? "●" : "○"),
      h("button", { class: "ic" + (p.locked ? " act" : ""), title: "замок: часть не выбирается кликом по сцене", onclick: (e) => { e.stopPropagation(); snap(); p.locked = !p.locked; changed(); buildParts(); } }, p.locked ? "■" : "□"),
      h("span", { class: "nm", style: `padding-left:${depthOf(p) * 12}px` }, labelOf(p.id)));
    partsEl.append(row);
  }
}
const fieldRefs = {};
function numField(key, label, step, get, set, wrap) {
  const inp = h("input", { type: "number", step, onfocus: () => snap(), oninput: (e) => { if (e.target.value === "") return; set(Number(e.target.value)); refreshAfterEdit(true); } });
  fieldRefs[key] = { inp, get };
  return [h("label", {}, label), inp];
}
function buildProps() {
  propsEl.replaceChildren(); for (const k of Object.keys(fieldRefs)) delete fieldRefs[k];
  const p = byId[S.sel];
  if (!p) { propsEl.append(h("div", { class: "full dim" }, "Ничего не выбрано. Кликните по части на сцене или в списке.")); return; }
  const E = () => effective(p, poseTime());
  const setE = (patch) => setEff(p, patch);
  if (S.mode === "setup") {
    const sel = h("select", { onchange: (e) => reparent(p, e.target.value || null) },
      h("option", { value: "" }, "— нет (корень) —"),
      P.parts.filter((q) => q.id !== p.id && !isDescendant(q, p)).map((q) => h("option", { value: q.id, selected: q.id === p.parent }, labelOf(q.id))));
    propsEl.append(h("label", {}, "Родитель"), sel);
  }
  propsEl.append(...numField("x", "X", 0.1, () => E().x, (v) => setE({ x: v })));
  propsEl.append(...numField("y", "Y", 0.1, () => E().y, (v) => setE({ y: v })));
  propsEl.append(...numField("rot", "Поворот °", 0.5, () => E().rot, (v) => setE({ rot: v })));
  propsEl.append(...numField("sx", "Масштаб X", 0.01, () => E().sx, (v) => setE({ sx: v })));
  propsEl.append(...numField("sy", "Масштаб Y", 0.01, () => E().sy, (v) => setE({ sy: v })));
  if (S.mode === "setup") {
    propsEl.append(...numField("px", "Шарнир X (px детали)", 1, () => p.px, (v) => movePivot(p, v, p.py)));
    propsEl.append(...numField("py", "Шарнир Y (px детали)", 1, () => p.py, (v) => movePivot(p, p.px, v)));
    propsEl.append(h("div", { class: "full row2" }, h("button", { onclick: () => moveZ(p, 1) }, "Выше ▲"), h("button", { onclick: () => moveZ(p, -1) }, "Ниже ▼"), h("button", { onclick: () => centerPivot(p) }, "Шарнир в центр")));
  } else {
    const c = clip();
    propsEl.append(h("div", { class: "full row2" },
      h("button", { onclick: () => { snap(); keyAllProps(c, p.id, quant(S.t, c)); S.selKey = { part: p.id, t: quant(S.t, c) }; changed(); }, title: "K" }, "Ключ части"),
      h("button", { onclick: () => { snap(); delete c.tracks[p.id]; S.selKey = null; changed(); } }, "Очистить ключи части")));
  }
}
function isDescendant(q, of) { let c = q; for (let i = 0; i < 20 && c; i++) { if (c.parent === of.id) return true; c = byId[c.parent]; } return false; }
function decompose(m) {
  const sx = Math.hypot(m.a, m.b), det = m.a * m.d - m.b * m.c;
  const sy = det / (sx || 1);
  return { x: m.e, y: m.f, rot: Math.atan2(m.b, m.a) / D2R, sx, sy };
}
function reparent(p, newParent) {
  snap();
  const M = worldMatrices(null);
  const par = newParent ? M[newParent] : new DOMMatrix();
  const local = par.inverse().multiply(M[p.id]);
  const d = decompose(local);
  Object.assign(p, { parent: newParent, x: d.x, y: d.y, rot: d.rot, sx: d.sx, sy: d.sy });
  changed(); rebuildAll();
}
function moveZ(p, dir) {
  snap();
  const arr = sorted(), i = arr.indexOf(p), j = i + dir;
  if (j < 0 || j >= arr.length) return;
  arr.splice(i, 1); arr.splice(j, 0, p);
  arr.forEach((q, k) => (q.z = k * 10));
  changed(); buildParts();
}
function centerPivot(p) { snap(); movePivot(p, A.imgs[p.id].width / 2, A.imgs[p.id].height / 2); buildProps(); }
function refreshSel() { S.selKey = S.selKey && S.selKey.part === S.sel ? S.selKey : null; buildParts(); buildProps(); }
function refreshAfterEdit(fromField) { buildParts(); if (!fromField) refreshFields(true); }
function refreshFields(force) {
  for (const [k, f] of Object.entries(fieldRefs)) {
    if (document.activeElement === f.inp && !force) continue;
    f.inp.value = round(f.get(), 3);
  }
}
function buildClipbar() {
  clipbar.replaceChildren();
  if (S.mode !== "anim") { clipbar.append(h("span", { class: "dim" }, "Режим «Расстановка»: перетаскивайте части, тяните оранжевый рычаг для поворота, квадрат для масштаба, красный центр (шарнир) тоже можно двигать. Для анимации включите режим «Анимация».")); return; }
  const c = clip();
  const names = Object.keys(P.anims);
  const sel = h("select", { onchange: (e) => { S.clipName = e.target.value; S.t = 0; S.selKey = null; rebuildAll(); } }, names.map((n) => h("option", { value: n, selected: n === S.clipName }, n)));
  const numI = (val, step, min, on) => h("input", { type: "number", value: val, step, min, onchange: (e) => { snap(); on(Number(e.target.value)); changed(); buildClipbar(); } });
  clipbar.append(
    h("span", { class: "dim" }, "Клип:"), sel,
    h("button", { onclick: () => { const n = prompt("Имя нового клипа", "walk"); if (!n || P.anims[n]) return; snap(); P.anims[n] = { dur: 1, fps: 24, loop: true, interp: "cubic", tracks: {} }; S.clipName = n; changed(); rebuildAll(); } }, "+ Новый"),
    h("button", { onclick: () => { const n = prompt("Имя копии", `${S.clipName}_copy`); if (!n || P.anims[n]) return; snap(); P.anims[n] = deep(c); S.clipName = n; changed(); rebuildAll(); } }, "Дублировать"),
    h("button", { onclick: () => { const n = prompt("Новое имя", S.clipName); if (!n || n === S.clipName || P.anims[n]) return; snap(); P.anims[n] = P.anims[S.clipName]; delete P.anims[S.clipName]; S.clipName = n; changed(); rebuildAll(); } }, "Переименовать"),
    h("button", { onclick: () => { if (!confirm(`Удалить клип «${S.clipName}»?`)) return; snap(); delete P.anims[S.clipName]; S.clipName = Object.keys(P.anims)[0] || null; if (!S.clipName) S.mode = "setup"; changed(); rebuildAll(); } }, "Удалить"),
    h("span", { class: "sep" }),
    h("span", { class: "dim" }, "длина, с"), numI(c.dur, 0.05, 0.1, (v) => { c.dur = Math.max(0.1, v); }),
    h("span", { class: "dim" }, "кадров/с"), numI(c.fps, 1, 1, (v) => { c.fps = Math.max(1, Math.round(v)); }),
    h("label", {}, h("input", { type: "checkbox", checked: c.loop, onchange: (e) => { snap(); c.loop = e.target.checked; changed(); } }), " цикл"),
    h("select", { title: "интерполяция между ключами", onchange: (e) => { snap(); c.interp = e.target.value; changed(); } },
      [["cubic", "плавная"], ["linear", "линейная"], ["step", "ступенями"]].map(([v, l]) => h("option", { value: v, selected: c.interp === v }, l))),
    h("span", { class: "sep" }),
    h("button", { id: "playBtn", onclick: togglePlay, title: "Пробел" }, S.playing ? "Пауза" : "Играть"),
    h("button", { onclick: () => { S.playing = false; S.t = 0; buildClipbar(); } }, "В начало"),
    h("select", { onchange: (e) => { S.speed = Number(e.target.value); } }, [0.25, 0.5, 1, 2].map((v) => h("option", { value: v, selected: v === S.speed }, `×${v}`))),
    h("span", { id: "tread", class: "dim" }, ""),
    h("span", { class: "sep" }),
    h("button", { onclick: keySelected, title: "K" }, "Ключ части"),
    h("button", { onclick: keyAll, title: "поставить ключи всем частям: фиксирует позу целиком" }, "Ключ всем частям"),
    h("button", { onclick: copyPose, title: "запомнить позу текущего кадра" }, "Копировать позу"),
    h("button", { onclick: pastePose, title: "записать запомненную позу ключами в текущий кадр" }, "Вставить позу"),
    h("label", {}, h("input", { type: "checkbox", checked: S.onion, onchange: (e) => { S.onion = e.target.checked; } }), " «луковица»"),
  );
}
function togglePlay() { if (S.mode !== "anim" || !clip()) return; S.playing = !S.playing; buildClipbar(); }
function keySelected() { const c = clip(); if (!c || !S.sel) return; snap(); const t = quant(S.t, c); keyAllProps(c, S.sel, t); S.selKey = { part: S.sel, t }; changed(); }
let poseBuffer = null;
function copyPose() {
  const c = clip(); if (!c) return;
  poseBuffer = Object.fromEntries(P.parts.map((p) => [p.id, effective(p, S.t)]));
  toast("Поза скопирована");
}
function pastePose() {
  const c = clip(); if (!c || !poseBuffer) { toast("Сначала скопируйте позу"); return; }
  snap(); const t = quant(S.t, c);
  for (const p of P.parts) {
    const e = poseBuffer[p.id]; if (!e) continue;
    setKey(c, p.id, "x", t, e.x - p.x); setKey(c, p.id, "y", t, e.y - p.y); setKey(c, p.id, "rot", t, e.rot - p.rot);
    setKey(c, p.id, "sx", t, e.sx / p.sx); setKey(c, p.id, "sy", t, e.sy / p.sy);
  }
  changed(); toast("Поза вставлена всем частям");
}
function keyAll() { const c = clip(); if (!c) return; snap(); const t = quant(S.t, c); for (const p of P.parts) keyAllProps(c, p.id, t); changed(); toast("Ключи поставлены всем частям"); }
function rebuildAll() { buildTop(); buildParts(); buildProps(); buildClipbar(); updateHint(); }
function updateHint() {
  $("#hint").textContent = S.mode === "setup"
    ? "Колесо: масштаб вида · Alt+колесо: масштаб части · правая/средняя кнопка или пустое место: сдвиг · Shift при повороте: шаг 5° · V: скрыть/показать часть · Shift+V: только выбранная"
    : "Любое движение части пишет ключ в текущий кадр · Space: играть · ←/→: кадр · K: ключ части · Del: удалить выбранный ключ";
}

const tl = $("#tl"), tctx = tl.getContext("2d");
let tdrag = null;
function tlGeom() {
  const c = clip(), w = tl.clientWidth, usable = Math.max(50, w - TL.label - 48);
  return { c, w, pps: usable / Math.max(0.1, c ? c.dur : 1), x0: TL.label + 8 };
}
const rowsList = () => sorted().reverse();
function drawTimeline() {
  const w = tl.clientWidth, hgt = tl.clientHeight;
  if (tl.width !== Math.round(w * dpr) || tl.height !== Math.round(hgt * dpr)) { tl.width = Math.round(w * dpr); tl.height = Math.round(hgt * dpr); }
  const g = tctx; g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.fillStyle = "#23252f"; g.fillRect(0, 0, w, hgt);
  const c = clip();
  if (S.mode !== "anim" || !c) { g.fillStyle = "#9a9db0"; g.font = "13px system-ui"; g.fillText("Таймлайн появится в режиме «Анимация»", 14, 30); return; }
  const { pps, x0 } = tlGeom();
  g.font = "11px system-ui"; g.textBaseline = "middle";
  g.fillStyle = "#2c2f3c"; g.fillRect(0, 0, w, TL.ruler);
  const ft = frameT(c);
  for (let t = 0; t <= c.dur + 1e-6; t += ft) {
    const x = x0 + t * pps, whole = Math.abs(t - Math.round(t)) < 1e-6;
    if (pps * ft < 4 && !whole) continue;
    g.strokeStyle = whole ? "#9a9db0" : "#555a70"; g.beginPath(); g.moveTo(x, TL.ruler - (whole ? 12 : 5)); g.lineTo(x, TL.ruler); g.stroke();
    if (whole) { g.fillStyle = "#cfd2e0"; g.fillText(`${round(t, 1)} с`, x + 3, 9); }
  }
  const rows = rowsList(), top0 = TL.ruler - S.tlScroll;
  g.save(); g.beginPath(); g.rect(0, TL.ruler, w, hgt - TL.ruler); g.clip();
  rows.forEach((p, i) => {
    const y = top0 + i * TL.row;
    if (y > hgt || y + TL.row < TL.ruler) return;
    g.fillStyle = p.id === S.sel ? "#5cc8ff2a" : i % 2 ? "#ffffff08" : "#00000000"; g.fillRect(0, y, w, TL.row);
    g.fillStyle = p.id === S.sel ? "#9fe0ff" : "#cfd2e0"; g.fillText(labelOf(p.id), 8 + depthOf(p) * 10, y + TL.row / 2);
    for (const t of keyTimes(c, p.id)) {
      const x = x0 + t * pps, y0 = y + TL.row / 2, sel = S.selKey && S.selKey.part === p.id && Math.abs(S.selKey.t - t) < 1e-6;
      g.fillStyle = sel ? "#fff" : "#ffd25a"; g.strokeStyle = "#000a"; g.beginPath();
      g.moveTo(x, y0 - 6); g.lineTo(x + 6, y0); g.lineTo(x, y0 + 6); g.lineTo(x - 6, y0); g.closePath(); g.fill(); g.stroke();
    }
  });
  g.restore();
  g.strokeStyle = "#474c63"; g.beginPath(); g.moveTo(TL.label, 0); g.lineTo(TL.label, hgt); g.stroke();
  const px = x0 + clamp(S.t, 0, c.dur) * pps;
  g.strokeStyle = "#ff5050"; g.lineWidth = 2; g.beginPath(); g.moveTo(px, 0); g.lineTo(px, hgt); g.stroke(); g.lineWidth = 1;
  g.fillStyle = "#ff5050"; g.beginPath(); g.moveTo(px - 6, 0); g.lineTo(px + 6, 0); g.lineTo(px, 10); g.closePath(); g.fill();
}
function tlPoint(ev) { const r = tl.getBoundingClientRect(); return { x: ev.clientX - r.left, y: ev.clientY - r.top }; }
function tlTime(x) { const { pps, x0, c } = tlGeom(); return clamp((x - x0) / pps, 0, c.dur); }
tl.addEventListener("pointerdown", (ev) => {
  if (S.mode !== "anim" || !clip()) return;
  tl.setPointerCapture(ev.pointerId);
  const c = clip(), { pps, x0 } = tlGeom(), pt = tlPoint(ev);
  S.playing = false;
  if (pt.y < TL.ruler) { tdrag = { kind: "scrub" }; S.t = quant(tlTime(pt.x), c); return; }
  const row = Math.floor((pt.y - TL.ruler + S.tlScroll) / TL.row), p = rowsList()[row];
  if (!p) return;
  if (pt.x < TL.label) { S.sel = p.id; refreshSel(); return; }
  S.sel = p.id; buildParts(); buildProps();
  const hit = keyTimes(c, p.id).find((t) => Math.abs(x0 + t * pps - pt.x) < 8);
  if (hit !== undefined) { S.selKey = { part: p.id, t: hit }; S.t = hit; snap(); tdrag = { kind: "key", part: p.id, t: hit }; return; }
  if (ev.altKey || ev.detail === 2) { snap(); const t = quant(tlTime(pt.x), c); S.t = t; keyAllProps(c, p.id, t); S.selKey = { part: p.id, t }; changed(); return; }
  S.t = quant(tlTime(pt.x), c); S.selKey = null; tdrag = { kind: "scrub" };
});
tl.addEventListener("pointermove", (ev) => {
  if (!tdrag) return;
  const c = clip(), pt = tlPoint(ev), t = quant(tlTime(pt.x), c);
  if (tdrag.kind === "scrub") { S.t = t; return; }
  if (tdrag.kind === "key" && Math.abs(t - tdrag.t) > 1e-6) {
    const tr = c.tracks[tdrag.part];
    for (const prop of PROPS) {
      const arr = tr[prop] || [];
      const k = arr.find((q) => Math.abs(q.t - tdrag.t) < 1e-6); if (!k) continue;
      const other = arr.find((q) => Math.abs(q.t - t) < 1e-6 && q !== k); if (other) arr.splice(arr.indexOf(other), 1);
      k.t = t; arr.sort((a, b) => a.t - b.t);
    }
    tdrag.t = t; S.selKey = { part: tdrag.part, t }; S.t = t; changed();
  }
});
tl.addEventListener("pointerup", () => { tdrag = null; });
tl.addEventListener("wheel", (ev) => { ev.preventDefault(); const max = Math.max(0, rowsList().length * TL.row - (tl.clientHeight - TL.ruler)); S.tlScroll = clamp(S.tlScroll + ev.deltaY * 0.5, 0, max); }, { passive: false });

async function saveFile(as) {
  const json = JSON.stringify(P, null, 1);
  try {
    if (window.showSaveFilePicker) {
      if (as || !S.fileHandle) S.fileHandle = await showSaveFilePicker({ suggestedName: `crab_rig_${S.view}.json`, types: [{ description: "Проект краба", accept: { "application/json": [".json"] } }] });
      const w = await S.fileHandle.createWritable(); await w.write(json); await w.close();
      toast(`Сохранено: ${S.fileHandle.name} (клипов: ${Object.keys(P.anims).length})`); return;
    }
  } catch (e) { if (e.name === "AbortError") return; }
  const a = h("a", { href: URL.createObjectURL(new Blob([json], { type: "application/json" })), download: `crab_rig_${S.view}.json` }); a.click();
  toast(`Файл скачан (клипов: ${Object.keys(P.anims).length})`);
}
function openFile() {
  const inp = h("input", { type: "file", accept: ".json,application/json", onchange: async () => {
    const f = inp.files[0]; if (!f) return;
    try {
      const proj = JSON.parse(await f.text());
      if (!proj.parts) throw new Error("нет частей");
      await setView(proj.view && VIEWS[proj.view] ? proj.view : S.view, proj);
      toast(`Открыто: ${f.name}`);
    } catch (e) { alert(`Не получилось открыть файл: ${e.message}`); }
  } });
  inp.click();
}
async function resetProject() {
  if (!confirm("Вернуть стартовую раскладку этого вида? Расстановка и анимации будут потеряны (если не сохранены в файл).")) return;
  localStorage.removeItem(KEY(S.view));
  const view = S.view; await setView(view, buildDefault(view, A.joints)); autosave();
}
function exportSheet() {
  const c = clip(); if (!c) { alert("Сначала включите режим «Анимация» и создайте клип."); return; }
  const n = Math.max(1, Math.round(c.dur * c.fps)), cols = Math.min(n, 8), rows = Math.ceil(n / cols);
  const cell = { w: 500, h: 350, ox: 40, oy: 70 };
  const cv = h("canvas", { width: cols * cell.w, height: rows * cell.h }), g = cv.getContext("2d");
  const keepT = S.t, keepClip = clip(), keepSolo = S.solo;
  S.solo = false;
  for (let i = 0; i < n; i++) {
    const M = worldMatrices(i / c.fps), base = new DOMMatrix().translate((i % cols) * cell.w + cell.ox, Math.floor(i / cols) * cell.h + cell.oy);
    drawParts(g, base, M, 1);
  }
  S.t = keepT; S.solo = keepSolo; g.setTransform(1, 0, 0, 1, 0, 0);
  cv.toBlob((b) => { const a = h("a", { href: URL.createObjectURL(b), download: `crab_${S.view}_${S.clipName}_${n}f.png` }); a.click(); toast(`Кадров: ${n}, сетка ${cols}×${rows}`); });
}

document.addEventListener("keydown", (ev) => {
  const tag = ev.target.tagName;
  if (tag === "INPUT" && ev.target.type !== "checkbox" && ev.target.type !== "range") { if (ev.key === "Enter") ev.target.blur(); return; }
  if (tag === "SELECT") return;
  if (ev.key === " " && tag === "BUTTON") ev.target.blur();
  const c = clip();
  if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "z") { ev.preventDefault(); ev.shiftKey ? redo() : undo(); return; }
  if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "y") { ev.preventDefault(); redo(); return; }
  if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "s") { ev.preventDefault(); saveFile(false); return; }
  if (ev.key === "Escape") { deselect(); return; }
  if (ev.key === "v" || ev.key === "V") {
    if (ev.shiftKey) toggleSolo(); else if (S.sel && byId[S.sel]) toggleVisible(byId[S.sel]);
    return;
  }
  if (ev.key === " ") { ev.preventDefault(); togglePlay(); return; }
  if (ev.key === "k" || ev.key === "K") { if (S.mode === "anim") keySelected(); return; }
  if (ev.key === "f" || ev.key === "F") { S.cam = { ...CAM0 }; return; }
  if (ev.key === "ArrowLeft" || ev.key === "ArrowRight") {
    const d = ev.key === "ArrowLeft" ? -1 : 1;
    if (ev.shiftKey && S.sel) { snap(); const p = byId[S.sel], e = effective(p, poseTime()); setEff(p, { x: e.x + d, y: e.y }); refreshAfterEdit(); }
    else if (S.mode === "anim" && c) { S.playing = false; S.t = clamp(quant(S.t, c) + d * frameT(c), 0, c.dur); }
    ev.preventDefault(); return;
  }
  if ((ev.key === "ArrowUp" || ev.key === "ArrowDown") && ev.shiftKey && S.sel) { snap(); const p = byId[S.sel], e = effective(p, poseTime()); setEff(p, { y: e.y + (ev.key === "ArrowUp" ? -1 : 1) }); refreshAfterEdit(); ev.preventDefault(); return; }
  if ((ev.key === "[" || ev.key === "]") && S.sel) { snap(); const p = byId[S.sel], e = effective(p, poseTime()); setEff(p, { rot: e.rot + (ev.key === "]" ? 1 : -1) }); refreshAfterEdit(); return; }
  if ((ev.key === "Delete" || ev.key === "Backspace") && S.mode === "anim" && c && S.selKey) { snap(); deleteKeysAt(c, S.selKey.part, S.selKey.t); S.selKey = null; changed(); ev.preventDefault(); }
});
document.addEventListener("keyup", (ev) => { if (ev.key === " " && ev.target.tagName !== "INPUT") ev.preventDefault(); });
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  const c = clip();
  if (S.playing && c && S.mode === "anim") {
    S.t += dt * S.speed;
    if (S.t >= c.dur) { if (c.loop) S.t %= c.dur; else { S.t = c.dur; S.playing = false; buildClipbar(); } }
  }
  if (P && A) {
    drawStage(); drawTimeline(); refreshFields(false);
    const tr = $("#tread"); if (tr && c) tr.textContent = `${S.t.toFixed(2)} с · кадр ${Math.round(S.t * c.fps)} из ${Math.round(c.dur * c.fps)}`;
  }
  requestAnimationFrame(frame);
}
(async function init() {
  sprite = await loadImg("sprite.png").catch(() => null);
  await setView("34");
  window.__rig = { S, get P() { return P; }, effective, worldMatrices, setMode, keyAll, sample };
  requestAnimationFrame(frame);
})();
