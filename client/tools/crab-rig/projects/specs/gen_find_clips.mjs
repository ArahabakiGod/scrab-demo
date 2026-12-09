import fs from "node:fs";
import path from "node:path";

const outDir = process.argv[2];
const projectPath = process.argv[3];
const root = "../../../../..";

const SHELL0 = [200, 118];
const GRIP = [283.5, 46.1];
const LEGS = ["l1", "l2", "l3", "r1", "r2", "r3"];
const SIDE = { l: 1, r: -1 };

const D2R = Math.PI / 180;
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const smooth = (u) => { u = clamp(u); return u * u * (3 - 2 * u); };
function kf(t, keys) {
  const n = keys.length;
  if (t <= keys[0][0]) return keys[0][1];
  if (t >= keys[n - 1][0]) return keys[n - 1][1];
  let i = 0;
  while (i < n - 2 && t >= keys[i + 1][0]) i++;
  const [t0, v0] = keys[i], [t1, v1] = keys[i + 1];
  const p0 = keys[Math.max(0, i - 1)], p3 = keys[Math.min(n - 1, i + 2)];
  const dt = t1 - t0, u = (t - t0) / dt;
  const m1 = (v1 - p0[1]) / Math.max(1e-6, t1 - p0[0]), m2 = (p3[1] - v0) / Math.max(1e-6, p3[0] - t0);
  const u2 = u * u, u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * v0 + (u3 - 2 * u2 + u) * dt * m1 + (-2 * u3 + 3 * u2) * v1 + (u3 - u2) * dt * m2;
}
function lin(t, keys) {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 0; i < keys.length - 1; i++) {
    const [t0, v0] = keys[i], [t1, v1] = keys[i + 1];
    if (t <= t1) return v0 + (v1 - v0) * smooth((t - t0) / (t1 - t0));
  }
  return keys[keys.length - 1][1];
}
const wob = (t, w, k, ph) => Math.sin(k * w * t + ph) - Math.sin(ph);

class Pose {
  constructor() { this.d = {}; }
  p(id) { return (this.d[id] ||= {}); }
  set(id, o) { Object.assign(this.p(id), o); return this; }
  add(id, o) { const p = this.p(id); for (const k of Object.keys(o)) p[k] = (p[k] ?? 0) + o[k]; return this; }
  shell({ rot = 0, about = null, dx = 0, dy = 0 }) {
    let x = dx, y = dy;
    if (about && rot) {
      const c = Math.cos(rot * D2R), s = Math.sin(rot * D2R), ex = SHELL0[0] - about[0], ey = SHELL0[1] - about[1];
      x += (c - 1) * ex - s * ey; y += s * ex + (c - 1) * ey;
    }
    return this.set("shell", { rot, x, y });
  }
  ops() {
    return Object.entries(this.d).map(([part, o]) => {
      const op = { part };
      for (const k of ["rot", "x", "y"]) if (o[k] !== undefined) op[k] = Math.round(o[k] * 1e3) / 1e3;
      if (o.sx !== undefined || o.sy !== undefined) op.scale = [Math.round((o.sx ?? 1) * 1e4) / 1e4, Math.round((o.sy ?? 1) * 1e4) / 1e4];
      return op;
    });
  }
}
function legs(pose, f) {
  for (const leg of LEGS) {
    const { up, lo } = f(leg);
    const sg = SIDE[leg[0]];
    pose.set(`leg_${leg}_upper`, { rot: sg * up });
    pose.set(`leg_${leg}_lower`, { rot: -sg * lo });
  }
}
const eyes = (pose, { l = [0, 0], r = [0, 0], scale = 1 }) => {
  pose.set("eye_l_pupil", { x: l[0], y: l[1], sx: scale, sy: scale });
  pose.set("eye_r_pupil", { x: r[0], y: r[1], sx: scale, sy: scale });
};

function build(name, { dur, step = 1 / 12, fn, loop = false, end = "keep", interp = "cubic" }) {
  const poses = [];
  const n = Math.round(dur / step);
  const last = loop ? n - 1 : n;
  for (let i = 0; i <= last; i++) {
    const t = Math.round(i * step * 1e6) / 1e6;
    poses.push({ t, ops: fn(t).ops() });
  }
  const spec = { root, project: projectPath, clip: name, fps: 24, loop, interp, secondary: false, clawLife: false, end, dur, poses };
  fs.writeFileSync(path.join(outDir, `${name}.spec.json`), JSON.stringify(spec));
  console.log(`spec ${name}: ${poses.length} ключей, ${dur} с`);
}

const LOOK_UP = { l: [8, -5], r: [-9, -5] };
const LOOK_DOWN = { l: [4, 9], r: [-6, 9] };
const HANG = -6;
const HANG_LEG = { l1: [22, 14], l2: [26, 16], l3: [20, 12], r1: [4, 2], r2: [6, 3], r3: [4, 2] };

const GRIP_CLAW = { arm: 245, hand: -92, finger: 22, fingerOpen: -16 };

function hang(t, w, amp = 1) {
  const p = new Pose();
  const th = HANG + amp * (3.2 * wob(t, w, 1, 0.4) + 1.2 * wob(t, w, 3, 1.1));
  p.shell({ rot: th, about: GRIP });
  p.set("claw_r_arm", { rot: GRIP_CLAW.arm });
  p.set("claw_r", { rot: GRIP_CLAW.hand });
  p.set("claw_r_finger", { rot: GRIP_CLAW.finger });
  const ph = { l1: 0.3, l2: 1.7, l3: 2.6, r1: 4.1, r2: 5.2, r3: 0.9 }, kk = { l1: 1, l2: 2, l3: 1, r1: 2, r2: 1, r3: 3 };
  legs(p, (leg) => {
    const [bu, bl] = HANG_LEG[leg];
    const s = amp * wob(t, w, kk[leg], ph[leg]);
    return { up: bu + 4 * s, lo: bl - 3 * wob(t - 0.15, w, kk[leg], ph[leg]) * amp };
  });
  p.set("claw_l_arm", { rot: -6 + 11 * wob(t, w, 2, 0.8) * amp });
  p.set("claw_l", { rot: 7 * wob(t, w, 1, 2.2) * amp });
  p.set("claw_l_finger", { rot: 1.5 * wob(t, w, 3, 0.5) * amp });
  p.set("backpack", { rot: -4 * wob(t - 0.1, w, 1, 0.4) * amp, y: 2.2 * wob(t, w, 2, 1.4) * amp });
  p.set("eye_l", { rot: 2.2 * wob(t - 0.1, w, 1, 0.4) * amp });
  p.set("eye_r", { rot: 2.2 * wob(t - 0.1, w, 1, 0.4) * amp });
  eyes(p, { l: [LOOK_UP.l[0] - 2 + 2 * wob(t, w, 1, 1.6), LOOK_UP.l[1] + 5 + 3 * wob(t, w, 2, 0.2)], r: [LOOK_UP.r[0] + 2 + 2 * wob(t, w, 1, 2.6), LOOK_UP.r[1] + 5 + 3 * wob(t, w, 2, 1.0)] });
  return p;
}
const CARRY_DUR = 2.4;
const CARRY_W = (2 * Math.PI) / CARRY_DUR;

build("surprise", {
  dur: 1.25,
  fn(t) {
    const p = new Pose();
    const dy = (tt) => kf(tt, [[0, 0], [0.09, 9], [0.2, -30], [0.31, -62], [0.43, -28], [0.52, 8], [0.6, 10], [0.72, -5], [0.84, 0], [1.25, 0]]);
    const y = dy(t);
    p.shell({ dy: y });
    const air = clamp(-y / 62), crouch = clamp(y / 10);
    legs(p, () => ({ up: 14 * air + 10 * crouch, lo: 16 * air + 12 * crouch }));
    const j = kf(t, [[0, 0], [0.1, 0], [0.3, 1], [0.8, 1], [1.25, 0]]);
    const big = kf(t, [[0, 1], [0.08, 1], [0.2, 1.28], [0.85, 1.28], [1.25, 1]]);
    eyes(p, { l: [7 * j, -1 * j], r: [-8 * j, -1 * j], scale: big });
    p.set("eye_l", { sy: 1 + 0.12 * air + 0.04 * j, y: 0 }).set("eye_r", { sy: 1 + 0.12 * air + 0.04 * j, y: 0 });
    const shake = Math.sin(t * 38) * j * 2.2;
    p.set("claw_r_arm", { rot: 155 * j + shake }).set("claw_r", { rot: -60 * j - shake * 0.6 });
    p.set("claw_l_arm", { rot: -155 * j - shake }).set("claw_l", { rot: 60 * j + shake * 0.6 });
    p.set("claw_r_finger", { rot: 12 * j }).set("claw_l_finger", { rot: -12 * j });
    p.set("backpack", { y: (-(y - dy(t - 0.07)) * 0.5) / 0.46 });
    return p;
  },
});

build("gull_grab", {
  dur: 1.7,
  fn(t) {
    const p = new Pose();
    const look = smooth((t - 0.0) / 0.25);
    const armRaise = kf(t, [[0.15, 0], [0.35, 60], [0.5, 140], [0.68, 245], [0.8, 245]]);
    const handRaise = kf(t, [[0.15, 0], [0.4, -30], [0.68, -92], [0.8, -92]]);
    const finger = kf(t, [[0.2, 0], [0.65, GRIP_CLAW.fingerOpen], [0.78, GRIP_CLAW.fingerOpen], [0.88, GRIP_CLAW.finger + 3], [0.95, GRIP_CLAW.finger]]);
    const lift = kf(t, [[0.9, 0], [1.2, 1.0], [1.45, 1.06], [1.7, 1]]);
    p.shell({ rot: HANG * lift - 3 * look * (1 - lift), about: lift > 0 ? GRIP : null, dy: lift > 0 ? 0 : 2 * look });
    p.set("claw_r_arm", { rot: armRaise }).set("claw_r", { rot: handRaise }).set("claw_r_finger", { rot: finger });
    const lx = LOOK_UP.l[0] * look, ly = LOOK_UP.l[1] * look, rx = LOOK_UP.r[0] * look, ry = LOOK_UP.r[1] * look;
    const drift = smooth((t - 1.1) / 0.5);
    eyes(p, { l: [lx + (-2 + 0) * drift, ly + 5 * drift], r: [rx + 2 * drift, ry + 5 * drift] });
    p.set("eye_l", { sy: 1 + 0.06 * look }).set("eye_r", { sy: 1 + 0.06 * look });
    const delays = { l1: 0.0, l2: 0.05, l3: 0.1, r1: 0.03, r2: 0.08, r3: 0.13 };
    legs(p, (leg) => {
      const tt = t - delays[leg];
      const stretch = kf(tt, [[0.9, 0], [1.1, -10], [1.28, -6], [1.5, 0.0], [1.7, 0]]);
      const pull = kf(tt, [[1.15, 0], [1.4, 1.0], [1.7, 1]]);
      const [bu, bl] = HANG_LEG[leg];
      return { up: stretch * 1 + bu * pull, lo: bl * pull };
    });
    const back = kf(t, [[0.9, 0], [1.25, 1], [1.7, 1]]);
    p.set("claw_l_arm", { rot: -6 * back - 8 * Math.sin(Math.PI * clamp((t - 0.95) / 0.5)) });
    p.set("claw_l", { rot: 0 });
    p.set("backpack", { rot: -3 * Math.sin(Math.PI * clamp((t - 0.95) / 0.7)) });
    return p;
  },
});

build("gull_carry", { dur: CARRY_DUR, loop: true, fn: (t) => hang(t, CARRY_W) });

{
  const w = CARRY_W;
  build("gull_fall", {
    dur: 0.55,
    fn(t) {
      const p = hang(0, w);
      const spread = kf(t, [[0, 0], [0.15, 1], [0.55, 1]]);
      const th = kf(t, [[0, HANG], [0.12, HANG * 0.6], [0.3, 4], [0.45, 0], [0.55, 0]]);
      p.shell({ rot: th, about: GRIP });
      const rel = kf(t, [[0, 0], [0.1, 0], [0.3, 0.5], [0.55, 1]]);
      p.set("claw_r_arm", { rot: kf(t, [[0, 245], [0.12, 245], [0.3, 125], [0.55, 0]]) });
      p.set("claw_r", { rot: kf(t, [[0, -92], [0.12, -92], [0.3, -50], [0.55, 0]]) });
      p.set("claw_r_finger", { rot: kf(t, [[0, GRIP_CLAW.finger], [0.08, GRIP_CLAW.fingerOpen], [0.3, -6], [0.55, 0]]) });
      const look = smooth(t / 0.22);
      const hx = LOOK_UP.l[0] - 2, hy = LOOK_UP.l[1] + 5;
      eyes(p, { l: [hx + (LOOK_DOWN.l[0] - hx) * look, hy + (LOOK_DOWN.l[1] - hy) * look], r: [LOOK_UP.r[0] + 2 + (LOOK_DOWN.r[0] - LOOK_UP.r[0] - 2) * look, LOOK_UP.r[1] + 5 + (LOOK_DOWN.r[1] - LOOK_UP.r[1] - 5) * look] });
      legs(p, (leg) => {
        const [bu, bl] = HANG_LEG[leg];
        return { up: bu + (12 - bu) * spread, lo: bl + (-4 - bl) * spread };
      });
      p.set("claw_l_arm", { rot: kf(t, [[0, -6], [0.18, -34], [0.35, -14], [0.55, 0]]) });
      p.set("claw_l", { rot: kf(t, [[0, 0], [0.2, -12], [0.55, 0]]) });
      p.set("claw_l_finger", { rot: 0 });
      p.set("backpack", { rot: kf(t, [[0, 0], [0.15, 6], [0.35, -3], [0.55, 0]]), y: kf(t, [[0, 0], [0.18, -4], [0.4, 1], [0.55, 0]]) });
      p.set("eye_l", { rot: 0 }).set("eye_r", { rot: 0 });
      return p;
    },
  });
}

build("land", {
  dur: 0.8,
  fn(t) {
    const p = new Pose();
    const dy = kf(t, [[0, 0], [0.07, 26], [0.18, -6], [0.3, 3.5], [0.45, 0], [0.8, 0]]);
    p.shell({ dy });
    const flare = kf(t, [[0, 1], [0.07, 0], [0.8, 0]]);
    const bend = clamp(dy / 26, -0.3, 1);
    legs(p, () => ({ up: 12 * flare + 22 * bend, lo: -4 * flare + 26 * bend }));
    p.set("claw_r_arm", { y: -dy / 0.46 });
    p.set("claw_l_arm", { y: -dy / 0.46 });
    const ey = kf(t - 0.03, [[0, 0], [0.07, 26], [0.17, -8], [0.3, 3], [0.45, 0], [0.8, 0]]);
    p.set("eye_l", { y: ey }).set("eye_r", { y: ey });
    const look = kf(t, [[0, 1], [0.1, 1], [0.5, 0], [0.8, 0]]);
    eyes(p, { l: [LOOK_DOWN.l[0] * look, LOOK_DOWN.l[1] * look], r: [LOOK_DOWN.r[0] * look, LOOK_DOWN.r[1] * look], scale: 1 + 0.12 * kf(t, [[0, 0], [0.07, 1], [0.5, 0], [0.8, 0]]) });
    p.set("backpack", { y: kf(t - 0.04, [[0, 0], [0.08, 6], [0.2, -3], [0.4, 0], [0.8, 0]]) });
    p.meta = { dy };
    return p;
  },
});

const STRIKE_ARM = 330, STRIKE_HAND = -22;
const PLANT = {
  rummage: [0.3, 1.25], pull: 1.25, windup: [1.65, 1.95], strike: [1.95, 2.17], contact: 2.17, back: 2.95,
};
build("plant_flag", {
  dur: 3.1,
  fn(t) {
    const p = new Pose();
    const [r0, r1] = PLANT.rummage;
    const inRum = clamp((t - r0) / 0.12) * (1 - clamp((t - r1 + 0.1) / 0.1));
    const rum = Math.sin((t - r0) * 26) * inRum;
    const jig = Math.sin((t - r0) * 19 + 1) * inRum;
    const reach = kf(t, [[0, 0], [0.12, 0.35], [0.28, 1], [r1, 1], [PLANT.pull + 0.2, 1]]);
    let arm = 185 * reach, hand = -70 * reach;
    arm += 9 * rum;
    hand += -12 * rum;
    const up = kf(t, [[PLANT.pull - 0.05, 0], [PLANT.pull + 0.25, 1], [PLANT.windup[0], 1]]);
    arm += 60 * up; hand += -22 * up;
    const wind = kf(t, [[PLANT.windup[0], 0], [PLANT.windup[1], 1], [PLANT.strike[0], 1]]);
    const strike = kf(t, [[PLANT.strike[0], 0], [PLANT.contact, 1], [PLANT.contact + 0.2, 1]]);
    const back = kf(t, [[PLANT.contact + 0.2, 0], [PLANT.back, 1]]);
    arm += -42 * wind + (STRIKE_ARM - 203) * strike;                    // 245 -> 203 -> STRIKE_ARM
    hand += -18 * wind + (STRIKE_HAND + 110) * strike;                  // -92 -> -110 -> STRIKE_HAND
    p.set("claw_r_arm", { rot: arm * (1 - back) + 360 * back });
    p.set("claw_r", { rot: hand * (1 - back) });
    p.set("claw_r_finger", { rot: 8 * clamp(reach) * (1 - back) - 4 * rum });
    const lean = -3 * wind + 6 * strike;
    p.shell({ rot: lean * (1 - back) + 1.8 * jig, dx: 1.5 * rum, dy: 2.5 * Math.abs(rum) + 5 * strike * (1 - back) });
    legs(p, () => ({ up: 3 * Math.abs(rum) + 6 * strike * (1 - back), lo: 5 * strike * (1 - back) }));
    const pack = clamp(reach) * (1 - up);
    const tgt = kf(t, [[PLANT.pull, 0], [PLANT.pull + 0.3, 1], [PLANT.back - 0.2, 1], [PLANT.back + 0.1, 0]]);
    eyes(p, {
      l: [6 * pack + 14 * tgt, -4 * pack + 7 * tgt + 1 * jig],
      r: [-8 * pack - 2 * tgt, -4 * pack + 7 * tgt + 1 * jig],
    });
    p.set("eye_l", { rot: 2 * jig }).set("eye_r", { rot: -2 * jig });
    p.set("claw_l_arm", { rot: 5 * clamp(reach) * (1 - back) });
    p.set("claw_l_finger", { rot: 1 * Math.sin(t * 7) });
    p.set("backpack", { rot: 4 * rum * 0.6, y: 3 * Math.abs(jig) });
    return p;
  },
});
