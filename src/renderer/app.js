'use strict';

/* ================= 基础 ================= */

const $ = (s) => document.querySelector(s);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

function anim(el, frames, opts) {
  const a = el.animate(frames, Object.assign({ fill: 'forwards' }, opts));
  return a.finished.catch(() => {});
}

const ASSET = '../../assets/';

const PETS = {
  dress: {
    name: '粉裙灭霸',
    img: ASSET + 'pets/dress.png',
    h: 470,
    head: { x: .5, y: .1, r: .17 },
    // 举着比耶的那只手：遮罩中心 + 肩点 + 摆动幅度
    arm: { cx: .64, cy: .15, r: .2, px: .5, py: .34, deg: -26 },
    eye: { x: .5, y: .12 },
  },
  lying: {
    name: '躺平灭霸',
    img: ASSET + 'pets/lying_alt.png',
    h: 300,
    head: { x: .22, y: .26, r: .26 },
    arm: { cx: .17, cy: .4, r: .2, px: .29, py: .55, deg: 30 },
    eye: { x: .22, y: .26 },
  },
};

const RAC_RUN = { img: ASSET + 'props/raccoon-run.png', h: 208, head: { x: .5, y: .18, r: .22 } };
const RAC_LIVE = {
  seq: { dir: 'props/raccoon/', files: window.SEQ_RAC || [], boxes: window.SEQ_RAC_BOX || null },
  fps: 9,
  h: 250,
};

const state = {
  pet: 'dress',
  sound: true,
  keyLabels: false,
  paused: false,
  lane: .5,
  busy: false,
  pending: null,
  lastInput: Date.now(),
  lastKey: 0,
  asleep: false,
  dragging: false,
  scale: 1,
};

/* ================= 音频 ================= */

const audioCache = {};
function play(name, volume = 1) {
  if (!state.sound) return;
  let a = audioCache[name];
  if (!a) {
    a = new Audio(ASSET + 'audio/' + name + '.wav');
    a.preload = 'auto';
    audioCache[name] = a;
  }
  try {
    a.pause();
    a.currentTime = 0;
    a.volume = volume;
    const p = a.play();
    if (p && p.catch) p.catch(() => {});
  } catch (_) {}
}

/* ================= 逐帧素材 ================= */

const imageCache = {};
function loadImage(url) {
  if (imageCache[url]) return imageCache[url];
  const im = new Image();
  im.decoding = 'sync';
  const p = new Promise((resolve) => {
    im.onload = () => {
      const done = () => resolve(im);
      if (im.decode) im.decode().then(done, done);
      else done();
    };
    im.onerror = () => resolve(null);
  });
  im.src = url;
  imageCache[url] = p;
  return p;
}

class SeqPlayer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.frames = [];
    this.boxes = null;
    this.offsets = null;
    this.pos = 0;
    this.order = [];
    this.fps = 8;
    this.playing = false;
    this.acc = 0;
    this.last = 0;
    this.ready = false;
    this.ratio = 1;
    this.cur = 0;
    this.prev = 0;
    this.blend = 1;
    this.blendDur = 95;
    this._tick = this._tick.bind(this);
  }

  /* 每帧人物在画布里的位置都不一样，直接播会“一跳一跳”。
     这里按底边中点把所有帧对齐到同一位置，并用交叉淡入消除跳帧。 */
  setFrames(frames, boxes, fps) {
    this.frames = frames;
    this.boxes = boxes && boxes.length === frames.length ? boxes : null;
    this.fps = fps || 8;

    let cw, ch;
    if (this.boxes) {
      cw = Math.max(...this.boxes.map((b) => b[2]));
      ch = Math.max(...this.boxes.map((b) => b[3]));
      this.offsets = this.boxes.map((b) => [
        Math.round(cw / 2 - (b[0] + b[2] / 2)),
        Math.round(ch - (b[1] + b[3])),
      ]);
    } else {
      cw = frames[0].width;
      ch = frames[0].height;
      this.offsets = frames.map(() => [0, 0]);
    }

    this.canvas.width = cw;
    this.canvas.height = ch;
    this.ratio = cw / ch;

    const n = frames.length;
    this.order = [];
    for (let i = 0; i < n; i++) this.order.push(i);
    for (let i = n - 2; i >= 1; i--) this.order.push(i);

    this.pos = 0;
    this.cur = 0;
    this.prev = 0;
    this.blend = 1;
    this.ready = true;
    this._render();
  }

  _render() {
    const ctx = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;
    ctx.clearRect(0, 0, w, h);

    const p = this.frames[this.prev];
    const c = this.frames[this.cur];

    if (p && this.blend < 1) {
      const o = this.offsets[this.prev];
      ctx.globalAlpha = 1;
      ctx.drawImage(p, o[0], o[1]);
      if (c) {
        const o2 = this.offsets[this.cur];
        ctx.globalAlpha = this.blend;
        ctx.drawImage(c, o2[0], o2[1]);
      }
    } else if (c) {
      const o = this.offsets[this.cur];
      ctx.globalAlpha = 1;
      ctx.drawImage(c, o[0], o[1]);
    }
    ctx.globalAlpha = 1;
  }

  start() {
    if (this.playing || !this.ready) return;
    this.playing = true;
    this.last = performance.now();
    this.acc = 0;
    requestAnimationFrame(this._tick);
  }

  stop() { this.playing = false; }

  _tick(t) {
    if (!this.playing) return;
    const dt = Math.min(120, t - this.last);
    this.last = t;

    const dur = 1000 / this.fps;
    this.acc += dt;
    if (this.acc >= dur) {
      this.acc = this.acc % dur;
      this.prev = this.cur;
      this.pos = (this.pos + 1) % this.order.length;
      this.cur = this.order[this.pos];
      this.blend = 0;
    }
    if (this.blend < 1) {
      this.blend = Math.min(1, this.blend + dt / this.blendDur);
    }
    this._render();
    requestAnimationFrame(this._tick);
  }
}

const framesCache = {};

/* 预热：把换班会用到的角色大图、浣熊帧序列提前解码好，
   换人时直接命中缓存，不再现加载现解码（这是之前换角色卡顿的主因） */
let warmed = false;
async function warmup() {
  if (warmed) return;
  warmed = true;
  try {
    await Promise.all(Object.keys(PETS).map(async (id) => {
      const s = PETS[id];
      if (s.img) await loadImage(s.img);
      if (s.pushImg) await loadImage(s.pushImg);
    }));
  } catch (e) {}
  try {
    if (RAC_RUN && RAC_RUN.img) await loadImage(RAC_RUN.img);
    if (RAC_LIVE && RAC_LIVE.seq) await getFrames(RAC_LIVE.seq.dir, RAC_LIVE.seq.files);
    if (RAC_LIVE && RAC_LIVE.pushImg) await loadImage(RAC_LIVE.pushImg);
  } catch (e) {}
}
async function getFrames(dir, files) {
  if (framesCache[dir]) return framesCache[dir];
  const urls = files.map((f) => ASSET + dir + f);
  const imgs = await Promise.all(urls.map(loadImage));
  const frames = imgs.filter(Boolean);
  if (!frames.length) return null;
  framesCache[dir] = frames;
  return frames;
}

/* ================= 角色 ================= */

/* 宠物形象：静态大图 + 头部软遮罩旋转（摇头/点头）+ 换手图（扒拉鼠标） */
class PetView {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.off = document.createElement('canvas');
    this.offCtx = this.off.getContext('2d');
    this.img = null;
    this.pushImg = null;
    this.spec = null;
    this.w = 0;
    this.h = 0;
    this.angle = 0;
    this.targetAngle = 0;
    this.idlePhase = 0;
    this.pushBlend = 0;
    this.pushTarget = 0;
    this.headR = 0;
    this.headC = { x: 0, y: 0 };
    this.last = 0;
    this.raf = 0;
    this._tick = this._tick.bind(this);
  }

  async load(spec) {
    this.spec = spec;
    const [base, push] = await Promise.all([
      loadImage(spec.img),
      spec.pushImg ? loadImage(spec.pushImg) : Promise.resolve(null),
    ]);
    if (!base) return false;
    this.img = base;
    this.pushImg = push;
    this.applySize();
    // 换角色后必须立刻画一帧：静止状态下 _tick 会跳过重绘，否则新角色是空画布
    this.painted = false;
    this._render();
    return true;
  }

  applySize() {
    const spec = this.spec;
    const bh = Math.min(940, this.img.height);
    const scale = bh / this.img.height;
    const bw = Math.round(this.img.width * scale);

    this.canvas.width = bw;
    this.canvas.height = bh;
    this.off.width = bw;
    this.off.height = bh;

    const hd = spec.head || { x: .5, y: .16, r: .2 };
    this.headC = { x: hd.x * bw, y: hd.y * bh };
    this.headR = hd.r * bh;
  }

  /* 摇头：给一个目标角度，缓动过去 */
  sway(deg, holdMs) {
    this.targetAngle = deg;
    this.swayUntil = performance.now() + (holdMs || 700);
  }

  pat() {
    this.pushT0 = 0;
    this.targetAngle = 12;
    this.swayUntil = performance.now() + 900;
  }

  /* 推：手臂绕肩转动 + 身体后仰，单图局部形变，不会出现两张图叠影 */
  shove() {
    const now = performance.now();
    this.armT0 = now;
    this.armDur = 1000;
    this.targetAngle = -2.5;
    this.swayUntil = now + 700;
  }

  start() {
    if (this.raf) return;
    this.last = performance.now();
    this.painted = false;
    this.raf = requestAnimationFrame(this._tick);
  }

  stop() {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  _tick(t) {
    const dt = Math.min(64, t - this.last) / 1000;
    this.last = t;
    const now = performance.now();

    if (!this.swayUntil || now > this.swayUntil) this.targetAngle = 0;

    // 手臂推出去的时间轴（0 → 1 → 0）：整体后仰+挤压，不做局部切割
    let arm = 0;
    if (this.armT0) {
      const p = (now - this.armT0) / this.armDur;
      if (p >= 1) {
        this.armT0 = 0;
        this.armAmt = 0;
        this.sq = 0;
      } else if (p < 0.26) {
        arm = easeInOut(p / 0.26) * 0.2;
      } else if (p < 0.66) {
        arm = 0.2 + easeInOut((p - 0.26) / 0.4) * 0.8;
      } else {
        arm = 1 - easeInOut((p - 0.66) / 0.34);
      }
      this.armAmt = arm;
      this.sq = arm;
      this.pushOff = Math.sin(p * Math.PI) * 24;
    }

    this.angle += (this.targetAngle - this.angle) * Math.min(1, dt * 4.2);

    const still =
      Math.abs(this.angle) < 0.06 && Math.abs(this.targetAngle) < 0.06 && !this.armT0 && (this.armAmt || 0) < 0.004;

    if (!still || !this.painted) {
      this._render();
      this.painted = true;
    }
    this.raf = requestAnimationFrame(this._tick);
  }

  /* 按“底边对齐 + 同高”绘制，避免两张图比例不同时人物忽大忽小 */
  _drawFit(ctx, img, alpha) {
    const w = this.canvas.width;
    const h = this.canvas.height;
    let scale = h / img.height;
    if (img.width * scale > w) scale = w / img.width;
    const dw = img.width * scale;
    const dh = img.height * scale;
    ctx.globalAlpha = alpha;
    ctx.drawImage(img, (w - dw) / 2, h - dh, dw, dh);
    ctx.globalAlpha = 1;
  }

  /* 局部椭圆遮罩 + 绕点旋转（头、手臂共用） */
  _partRotate(ctx, center, radius, pivot, deg) {
    const w = this.canvas.width;
    const h = this.canvas.height;
    const oc = this.offCtx;
    oc.clearRect(0, 0, w, h);
    this._drawFit(oc, this.img, 1);

    // 羽化范围拉长，边缘过渡更软，避免“头和身体分家”
    const g = oc.createRadialGradient(center.x, center.y, radius * 0.18, center.x, center.y, radius);
    g.addColorStop(0, 'rgba(0,0,0,1)');
    g.addColorStop(0.35, 'rgba(0,0,0,0.96)');
    g.addColorStop(0.72, 'rgba(0,0,0,0.55)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    oc.globalCompositeOperation = 'destination-in';
    oc.fillStyle = g;
    oc.fillRect(0, 0, w, h);
    oc.globalCompositeOperation = 'source-over';

    ctx.save();
    ctx.translate(pivot.x, pivot.y);
    ctx.rotate((deg * Math.PI) / 180);
    ctx.translate(-pivot.x, -pivot.y);
    ctx.drawImage(this.off, 0, 0);
    ctx.restore();
  }

  _render() {
    const ctx = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;
    if (!this.img) return;

    ctx.clearRect(0, 0, w, h);

    // 整体动作：以脚底为轴轻微摆动 + 前后位移 + 挤压，不切割身体，绝不会“变成两个人”
    const baseX = w / 2;
    const baseY = h;
    ctx.save();
    ctx.translate(baseX + (this.pushOff || 0), baseY);
    ctx.rotate(((this.angle || 0) * Math.PI) / 180);
    ctx.translate(-baseX, -baseY);

    const squashY = 1 - (this.sq || 0) * 0.035;
    const squashX = 1 + (this.sq || 0) * 0.028;
    ctx.translate(baseX, baseY);
    ctx.scale(squashX, squashY);
    ctx.translate(-baseX, -baseY);

    this._drawFit(ctx, this.img, 1);
    ctx.restore();
  }
}

const easeInOut = (x) => (x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2);

class Actor {
  constructor(id) {
    this.el = document.getElementById(id);
    this.canvas = this.el.querySelector('canvas');
    this.img = this.el.querySelector('img');
    this.player = new SeqPlayer(this.canvas);
    this.view = null;
    this.x = 0;
    this.w = 0;
    this.h = 0;
    this.mode = '';
  }

  async use(spec) {
    // 保持当前缩放比例，避免换角色后大小跳回 100%
    const h = Math.round(spec.h * (state.scale || 1));

    if (spec.seq) {
      const frames = await getFrames(spec.seq.dir, spec.seq.files);
      if (!frames) {
        console.error('seq load failed: ' + spec.seq.dir);
        return;
      }
      this.player.setFrames(frames, spec.seq.boxes, spec.fps || 8);
      this.player.start();

      this.canvas.classList.remove('hidden');
      this.img.classList.add('hidden');
      this.mode = 'seq';
      this.canvas.style.height = h + 'px';
      this.w = Math.round(h * (this.player.ratio || 1));
      this.h = h;
    } else {
      if (this.player) this.player.stop();
      this.mode = 'img';

      if (!this.view) this.view = new PetView(this.canvas);
      if (this.view.spec !== spec) {
        const ok = await this.view.load(spec);
        if (!ok) console.error('image load failed: ' + spec.img);
      }
      this.view.start();

      this.canvas.classList.remove('hidden');
      this.img.classList.add('hidden');
      this.canvas.style.height = h + 'px';
      this.h = h;
      this.w = Math.round(h * (this.canvas.width / this.canvas.height));
    }

    this.el.style.width = this.w + 'px';
    if (!this.w) this.w = 260;
    // 角色变高变矮，窗口跟着调整，保证头顶不被裁
    if (!state.busy && window.petAPI && window.petAPI.setStage) window.petAPI.setStage(this.h + 96);
  }

  setX(x) {
    this.el.getAnimations({ subtree: false }).forEach((a) => a.cancel());
    this.x = x;
    this.el.style.transform = `translate3d(${x}px, 0, 0)`;
  }
}

const petActor = new Actor('pet');
const racActor = new Actor('raccoon');
const world = $('#world');
const fxLayer = $('#fx');
const keyLayer = $('#keys');
const bubble = $('#bubble');
const bubbleText = $('#bubbleText');
const petEl = $('#pet');
const tiltEl = $('#petTilt');
const pulseEl = $('#petPulse');
const racPulseEl = $('#racPulse');

/* ================= 位置 ================= */

function petTargetX() { return window.innerWidth * state.lane; }

function relayout() {
  if (state.busy || state.dragging) return;
  petActor.setX(petTargetX() - petActor.w / 2);
}

/* ================= 特效 ================= */

function dust(x, bottom, scale = 1) {
  const d = document.createElement('div');
  d.className = 'dust';
  d.style.left = x + 'px';
  d.style.bottom = bottom + 'px';
  fxLayer.appendChild(d);
  anim(d, [
    { transform: `translate(0,0) scale(${.35 * scale})`, opacity: .85 },
    { transform: `translate(${rand(-14, 14)}px, ${-rand(10, 26)}px) scale(${1.5 * scale})`, opacity: 0 },
  ], { duration: rand(430, 620), easing: 'ease-out' }).then(() => d.remove());
}

function burstDust(x, bottom, n) {
  for (let i = 0; i < n; i++) setTimeout(() => dust(x + rand(-24, 24), bottom + rand(0, 10), rand(.6, 1.2)), i * 22);
}

function speedLine(x) {
  const l = document.createElement('div');
  l.className = 'speedline';
  const w = rand(40, 96);
  l.style.width = w + 'px';
  l.style.left = (x - w) + 'px';
  l.style.bottom = rand(24, 200) + 'px';
  fxLayer.appendChild(l);
  anim(l, [
    { transform: 'translateX(0)', opacity: 0 },
    { transform: 'translateX(-26px)', opacity: .95, offset: .25 },
    { transform: 'translateX(-90px)', opacity: 0 },
  ], { duration: rand(300, 460), easing: 'linear' }).then(() => l.remove());
}

function tear(x, bottom) {
  const t = document.createElement('div');
  t.className = 'tear';
  t.style.left = x + 'px';
  t.style.bottom = bottom + 'px';
  fxLayer.appendChild(t);
  anim(t, [
    { transform: 'translate(0,0) scale(.5)', opacity: 0 },
    { transform: 'translate(0,4px) scale(1)', opacity: 1, offset: .15 },
    { transform: `translate(${rand(-8, 8)}px, ${rand(70, 130)}px) scale(1.05)`, opacity: .9, offset: .8 },
    { transform: `translate(${rand(-14, 14)}px, ${rand(130, 190)}px) scale(.7)`, opacity: 0 },
  ], { duration: rand(760, 1120), easing: 'cubic-bezier(.4,0,.9,.6)' }).then(() => t.remove());
}

function tearBurst(duration) {
  const cfg = PETS[state.pet] || PETS.dress;
  const start = Date.now();
  const tick = () => {
    if (Date.now() - start > duration) return;
    const left = petActor.x + cfg.eye.x * petActor.w + rand(-petActor.w * .12, petActor.w * .12);
    const bottom = petActor.h * (1 - cfg.eye.y) + rand(-6, 6);
    tear(left, bottom);
    setTimeout(tick, rand(55, 105));
  };
  tick();
}

function tearTrail(x, bottom) {
  const t = document.createElement('div');
  t.className = 'tear';
  t.style.left = (x + rand(-6, 6)) + 'px';
  t.style.bottom = (bottom + rand(-8, 18)) + 'px';
  t.style.transform = 'scale(.8)';
  fxLayer.appendChild(t);
  anim(t, [
    { transform: 'translate(0,0) scale(.8)', opacity: .95 },
    { transform: `translate(${rand(30, 80)}px, ${rand(-26, 26)}px) scale(.5)`, opacity: 0 },
  ], { duration: rand(420, 700), easing: 'ease-out' }).then(() => t.remove());
}

function puddle(x) {
  const p = $('#puddle');
  p.style.left = x + 'px';
  anim(p, [
    { opacity: 0, transform: 'scale(.2,.3)' },
    { opacity: 1, transform: 'scale(1,.85)', offset: .35 },
    { opacity: 1, transform: 'scale(1.02,.9)', offset: .75 },
    { opacity: 0, transform: 'scale(1.1,.7)' },
  ], { duration: 2600, easing: 'ease-out' }).then(() => {
    p.style.opacity = '0';
    p.style.transform = 'scale(.3, .4)';
  });
}

function shake(power, ms) {
  const frames = [];
  const steps = 10;
  for (let i = 0; i <= steps; i++) {
    const k = 1 - i / steps;
    frames.push({ transform: `translate(${rand(-power, power) * k}px, ${rand(-power * .6, power * .6) * k}px)` });
  }
  anim(world, frames.concat([{ transform: 'translate(0,0)' }]), { duration: ms, easing: 'linear' });
}

/* ================= 气泡 ================= */

let bubbleTimer = null;
function showBubble(text, opt = {}) {
  const { tone = 'normal', x = petActor.x + petActor.w / 2, y = petActor.h + 22, small = false, hold = 0 } = opt;
  bubble.className = 'show';
  if (tone === 'angry') bubble.classList.add('angry');
  if (tone === 'sad') bubble.classList.add('sad');
  if (small) bubble.classList.add('small');
  bubbleText.textContent = text;
  bubble.style.left = x + 'px';
  bubble.style.bottom = y + 'px';
  if (bubbleTimer) clearTimeout(bubbleTimer);
  if (hold > 0) bubbleTimer = setTimeout(hideBubble, hold);
}

function hideBubble() {
  if (bubbleTimer) { clearTimeout(bubbleTimer); bubbleTimer = null; }
  bubble.classList.remove('show');
}

/* ================= 键位 ================= */

function spawnKeycap(label) {
  if (!state.keyLabels) return;
  const cap = document.createElement('div');
  cap.className = 'keycap';
  cap.textContent = label;
  const x = petActor.x + petActor.w * .5 + rand(-petActor.w * .3, petActor.w * .3);
  cap.style.left = x + 'px';
  cap.style.bottom = (petActor.h + rand(2, 28)) + 'px';
  keyLayer.appendChild(cap);
  anim(cap, [
    { transform: 'translate(-50%, 8px) scale(.7)', opacity: 0 },
    { transform: 'translate(-50%, -6px) scale(1)', opacity: 1, offset: .25 },
    { transform: `translate(${rand(-10, 10) - 50}%, -58px) scale(1)`, opacity: 0 },
  ], { duration: 980, easing: 'cubic-bezier(.2,.8,.3,1)' }).then(() => cap.remove());
}

function clearKeycaps() { keyLayer.innerHTML = ''; }

/* ================= 反应 ================= */

function squash(power = 1) {
  anim(pulseEl, [
    { transform: 'scale(1,1)' },
    { transform: `scale(${1 + .03 * power}, ${1 - .05 * power})`, offset: .35 },
    { transform: `scale(${1 - .015 * power}, ${1 + .025 * power})`, offset: .65 },
    { transform: 'scale(1,1)' },
  ], { duration: 190, easing: 'ease-out' });
}

function petTremble() {
  const frames = [];
  for (let i = 0; i < 12; i++) frames.push({ transform: `translateX(${rand(-4, 4)}px) rotate(${rand(-1.6, 1.6)}deg)` });
  frames.push({ transform: 'translateX(0) rotate(0)' });
  anim(tiltEl, frames, { duration: 720, easing: 'linear' });
}

function leanTo(mouseX) {
  if (state.busy || state.dragging) return;
  const center = petActor.x + petActor.w / 2;
  const norm = clamp((mouseX - center) / (window.innerWidth * .3), -1, 1);
  const high = Math.abs(norm) > .62;
  tiltEl.style.transform =
    `rotate(${(norm * 9).toFixed(2)}deg) translateX(${(norm * 26).toFixed(1)}px) scale(${high ? 1.025 : 1})`;
  if (petEl.classList.contains('sleep')) wake();
}

let hoverState = false;
let zzzTimer = null;

function startZzz() {
  state.asleep = true;
  petEl.classList.add('sleep');
  const spawn = () => {
    if (!state.asleep) return;
    const z = document.createElement('div');
    z.className = 'zzz';
    z.textContent = 'z';
    z.style.left = (petActor.x + petActor.w * .72 + rand(-8, 8)) + 'px';
    z.style.bottom = (petActor.h * .7) + 'px';
    fxLayer.appendChild(z);
    anim(z, [
      { transform: 'translate(0,0) scale(.6)', opacity: 0 },
      { transform: 'translate(10px,-26px) scale(1)', opacity: .9, offset: .35 },
      { transform: 'translate(26px,-64px) scale(1.25)', opacity: 0 },
    ], { duration: 2400, easing: 'ease-out' }).then(() => z.remove());
  };
  spawn();
  zzzTimer = setInterval(spawn, 1200);
}

function wake() {
  state.lastInput = Date.now();
  if (!state.asleep) return;
  state.asleep = false;
  petEl.classList.remove('sleep');
  if (zzzTimer) clearInterval(zzzTimer);
  zzzTimer = null;
  anim(pulseEl, [
    { transform: 'scale(1,1)' },
    { transform: 'scale(1.05,.94)', offset: .4 },
    { transform: 'scale(1,1)' },
  ], { duration: 420, easing: 'ease-out' });
}

setInterval(() => {
  if (state.busy || state.dragging) return;
  if (!state.asleep && Date.now() - state.lastInput > 75000) startZzz();
}, 5000);

let idleLifeTimer = null;
function idleLife() {
  if (state.busy || state.dragging || state.asleep) return;
  const roll = Math.random();
  const dir = Math.random() < .5 ? -1 : 1;

  if (roll < .45) {
    // 原地晃一下 / 伸懒腰
    anim(tiltEl, [
      { transform: 'rotate(0deg)' },
      { transform: `rotate(${dir * rand(4, 9)}deg) translateX(${dir * rand(6, 16)}px)`, offset: .35 },
      { transform: `rotate(${dir * rand(1, 3)}deg) translateY(-3px)`, offset: .7 },
      { transform: 'rotate(0deg)' },
    ], { duration: rand(1400, 2400), easing: 'ease-in-out' });
  } else if (roll < .78) {
    // 自己蹦两下
    anim(pulseEl, [
      { transform: 'scale(1,1) translateY(0)' },
      { transform: 'scale(1.04,.94) translateY(3px)', offset: .18 },
      { transform: 'scale(.97,1.05) translateY(-16px)', offset: .45 },
      { transform: 'scale(1.03,.96) translateY(2px)', offset: .72 },
      { transform: 'scale(1,1) translateY(0)' },
    ], { duration: 720, easing: 'ease-out' });
  } else {
    // 踱步到旁边去
    walkTo(rand(window.innerWidth * .1, window.innerWidth * .9) - petActor.w / 2, rand(700, 1100));
  }

  idleLifeTimer = setTimeout(idleLife, rand(3200, 6200));
}

function walkTo(targetX, dur) {
  if (state.busy || state.dragging) return;
  const from = petActor.x;
  const to = clamp(targetX, 6, window.innerWidth - petActor.w - 6);
  if (Math.abs(to - from) < 30) return;

  const steps = 14;
  const frames = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = from + (to - from) * (t * t * (3 - 2 * t));
    const hop = Math.abs(Math.sin(t * Math.PI * 3)) * 9;
    const rot = Math.sign(to - from) * Math.sin(t * Math.PI * 3) * 2.4;
    frames.push({ transform: `translate3d(${x.toFixed(1)}px, ${(-hop).toFixed(1)}px, 0) rotate(${rot.toFixed(2)}deg)` });
    if (i % 4 === 0) setTimeout(() => dust(x + petActor.w * .5, 6, .5), t * dur);
  }
  anim(petActor.el, frames, { duration: dur, easing: 'linear' }).then(() => {
    petActor.setX(to);
    state.lane = clamp((to + petActor.w / 2) / window.innerWidth, .08, .92);
    window.petAPI.setLane(state.lane);
  });
}

function startIdle() {
  state.lastInput = Date.now();
  leanTo(lastMouseX);
  clearTimeout(idleLifeTimer);
  idleLifeTimer = setTimeout(idleLife, rand(3000, 5200));
}

/* ================= 换班 ================= */

async function handover(nextId) {
  if (!PETS[nextId]) return;
  if (state.busy) { state.pending = nextId; return; }
  warmup();
  if (nextId === state.pet) return;

  state.busy = true;
  state.pending = null;
  const _T0 = performance.now();
  wake();
  hideBubble();
  clearKeycaps();
  tiltEl.style.transform = 'rotate(0deg)';

  const W = window.innerWidth;
  const petX = petActor.x + petActor.w / 2;
  const petH = petActor.h;

  try {
    await sleep(100);

    // 1. 浣熊冲进来
    await racActor.use(RAC_RUN);
    racActor.el.style.display = 'block';
    const stopX = petX - petActor.w / 2 - racActor.w - 18;
    const startX = -racActor.w - 70;
    racActor.setX(startX);

    const frames = [];
    const N = 26;
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      const x = startX + (stopX - startX) * (1 - Math.pow(1 - t, 2.3));
      const hop = Math.abs(Math.sin(t * Math.PI * 6.5)) * 13;
      const rot = Math.sin(t * Math.PI * 6.5) * 3;
      frames.push({ transform: `translate3d(${x}px, ${-hop}px, 0) rotate(${rot}deg)` });
      if (i % 2 === 0) setTimeout(() => dust(x + racActor.w * .32, 10, rand(.55, .95)), t * 720);
      if (i % 3 === 0) setTimeout(() => speedLine(x + racActor.w * .12), t * 720);
    }
    await anim(racActor.el, frames, { duration: 720, easing: 'linear' });
    racActor.setX(stopX);

    // 2. 刹车
    shake(7, 300);
    await anim(racActor.el, [
      { transform: `translate3d(${stopX}px,0,0) rotate(0)` },
      { transform: `translate3d(${stopX + 24}px,-6px,0) rotate(4.5deg)`, offset: .45 },
      { transform: `translate3d(${stopX + 4}px,0,0) rotate(-2deg)`, offset: .75 },
      { transform: `translate3d(${stopX}px,0,0) rotate(0)` },
    ], { duration: 240, easing: 'ease-out' });
    burstDust(stopX + racActor.w * .38, 12, 7);

    // 3. 立起来开骂（真实影片动作）
    await racActor.use(RAC_LIVE);
    const racX = petX - petActor.w / 2 - racActor.w + 4;
    racActor.setX(racX);
    await anim(racActor.el, [
      { transform: `translate3d(${racX}px, 0, 0) scale(.9) rotate(0)` },
      { transform: `translate3d(${racX}px, -12px, 0) scale(1.06) rotate(-5deg)` },
    ], { duration: 250, easing: 'cubic-bezier(.2,1.7,.4,1)' });

    play('rc_line', 1);
    showBubble('灭霸你个扎皮！🍺', { tone: 'angry', x: racActor.x + racActor.w * .5, y: racActor.h + 12 });
    petTremble();

    // 等这句台词播完再往下走，避免和后面的哭声叠在一起变成杂音
    await sleep(1750);

    // 4. 灭霸掉眼泪
    showBubble('呜呜呜……', { tone: 'sad', x: petX, y: petH + 18 });
    tearBurst(700);
    anim(pulseEl, [
      { transform: 'scale(1,1)' },
      { transform: 'scale(.97,.94) translateY(4px)', offset: .5 },
      { transform: 'scale(.98,.96) translateY(3px)' },
    ], { duration: 900, easing: 'ease-out' });

    await sleep(420);

    // 5. 灭霸哭着跑走（浣熊同时让开）
    // 跑走这 0.5 秒里顺手把下一个角色图读进内存，避免换人瞬间空窗
    loadImage(PETS[nextId].img);
    if (PETS[nextId].pushImg) loadImage(PETS[nextId].pushImg);
    play('th_leave1', 1);
    showBubble('我不跟你们玩了！', { tone: 'sad', x: petX, y: petH + 18, small: true, hold: 1500 });
    petEl.getAnimations({ subtree: false }).forEach((a) => a.cancel());

    const from = petActor.x;
    const to = W + petActor.w * 1.2;
    const fframes = [];
    const M = 16;
    for (let i = 0; i <= M; i++) {
      const t = i / M;
      const x = from + (to - from) * (t * t * .85 + t * .15);
      const hop = Math.abs(Math.sin(t * Math.PI * 4)) * 18;
      const rot = -9 * Math.min(1, t * 4) - Math.sin(t * Math.PI * 4) * 4;
      fframes.push({ transform: `translate3d(${x}px, ${-hop}px, 0) rotate(${rot}deg)` });
      if (i % 3 === 0) setTimeout(() => { dust(x - 20, 10, .7); tearTrail(x + petActor.w * .6, petH * .55); }, t * 520);
    }

    // 浣熊同步溜走
    const outX = -racActor.w - 90;
    anim(racActor.el, [
      { transform: `translate3d(${racX}px,0,0) rotate(-5deg)` },
      { transform: `translate3d(${racX - 40}px,-18px,0) rotate(0)`, offset: .3 },
      { transform: `translate3d(${outX}px,0,0) rotate(6deg)` },
    ], { duration: 420, easing: 'cubic-bezier(.5,0,.85,.55)' }).then(() => {
      racActor.el.style.display = 'none';
      if (racActor.player) racActor.player.stop();
    });

    await anim(petActor.el, fframes, { duration: 450, easing: 'linear' });
    petEl.style.display = 'none';
    puddle(petX);
    hideBubble();

    // 6. 新灭霸直接入场
    await petActor.use(PETS[nextId]);
    petEl.style.display = 'block';
    petEl.classList.remove('sleep');

    const inFrom = -petActor.w - 80;
    petActor.setX(inFrom);

    const inframes = [];
    const K = 16;
    for (let i = 0; i <= K; i++) {
      const t = i / K;
      const x = inFrom + (petX - petActor.w / 2 - inFrom) * (1 - Math.pow(1 - t, 2));
      const hop = Math.abs(Math.sin(t * Math.PI * 3)) * 14;
      inframes.push({ transform: `translate3d(${x}px, ${-hop}px, 0) rotate(${Math.sin(t * Math.PI * 3) * 2.2}deg)` });
    }
    await anim(petActor.el, inframes, { duration: 460, easing: 'cubic-bezier(.22,1,.36,1)' });
    petActor.setX(petX - petActor.w / 2);
    anim(pulseEl, [{ transform: 'scale(.94,1.07)' }, { transform: 'scale(1,1)' }], { duration: 320, easing: 'ease-out' });
    showBubble('我回来了～', { x: petX, y: petH + 16, small: true, hold: 1300 });

    state.pet = nextId;
  } catch (err) {
    console.error('handover error: ' + (err && err.stack || err));
  } finally {
    // 兜底：无论发生什么，角色都要回到台面上
    petEl.style.display = 'block';
    if (!state.pet || !PETS[state.pet]) state.pet = nextId;
    state.busy = false;
    try {
      await petActor.use(PETS[state.pet] || PETS.dress);
      petActor.setX(petTargetX() - petActor.w / 2);
    } catch (_) {}
    console.log('[handover] ' + nextId + ' cost=' + Math.round(performance.now() - _T0) + 'ms');
    // 演出结束后再按当前缩放统一校准一次尺寸和窗口高度
    applyScale(state.scale, false);
    startIdle();
    if (state.pending) {
      const p = state.pending;
      state.pending = null;
      setTimeout(() => handover(p), 60);
    }
  }
}

/* ================= 摸头 / 点击互动 ================= */

function heart(x, y, size, dur) {
  const h = document.createElement('div');
  h.className = 'heart';
  h.textContent = Math.random() < .5 ? '♥' : '♡';
  h.style.left = x + 'px';
  h.style.bottom = y + 'px';
  h.style.fontSize = size + 'px';
  fxLayer.appendChild(h);
  anim(h, [
    { transform: 'translate(0,0) scale(.3) rotate(-12deg)', opacity: 0 },
    { transform: `translate(${rand(-8, 8)}px, ${-14}px) scale(1) rotate(6deg)`, opacity: .95, offset: .2 },
    { transform: `translate(${rand(-26, 26)}px, ${-dur / 14}px) scale(1.05) rotate(${rand(-14, 14)}deg)`, opacity: .9, offset: .62 },
    { transform: `translate(${rand(-40, 40)}px, ${-dur / 8}px) scale(.8) rotate(${rand(-20, 20)}deg)`, opacity: 0 },
  ], { duration: dur, easing: 'cubic-bezier(.2,.6,.4,1)' }).then(() => h.remove());
}

function heartBurst(n) {
  const cfg = PETS[state.pet] || PETS.dress;
  const cx = petActor.x + petActor.w * .5;
  const cy = petActor.h * (1 - cfg.eye.y) + 26;
  for (let i = 0; i < n; i++) {
    setTimeout(() => heart(cx + rand(-petActor.w * .42, petActor.w * .42), cy + rand(-6, 30), rand(9, 15), rand(760, 1150)), i * 90);
  }
}

function blush() {
  const cfg = PETS[state.pet] || PETS.dress;
  const cx = petActor.x + petActor.w * .5;
  const cy = petActor.h * (1 - cfg.eye.y);
  for (const dx of [-1, 1]) {
    const b = document.createElement('div');
    b.className = 'blush';
    b.style.left = (cx + dx * petActor.w * .26) + 'px';
    b.style.bottom = (cy - 6) + 'px';
    fxLayer.appendChild(b);
    anim(b, [
      { opacity: 0, transform: 'scale(.4)' },
      { opacity: .92, transform: 'scale(1)', offset: .3 },
      { opacity: .85, transform: 'scale(1.02)', offset: .7 },
      { opacity: 0, transform: 'scale(1.1)' },
    ], { duration: 1500, easing: 'ease-out' }).then(() => b.remove());
  }
}

let lastPat = 0;
function patHead() {
  const now = Date.now();
  if (now - lastPat < 700) return;
  lastPat = now;
  play('pop', .55);

  // 头慢慢摇：左右两个角度来回，由 PetView 内部缓动
  const v = petActor.view;
  if (v) {
    v.sway(6, 420);
    setTimeout(() => v.sway(-5, 400), 430);
    setTimeout(() => v.sway(3.5, 380), 820);
    setTimeout(() => v.sway(0, 300), 1150);
  }

  anim(pulseEl, [
    { transform: 'scale(1,1)' },
    { transform: 'scale(1.03,.96) translateY(2px)', offset: .38 },
    { transform: 'scale(.995,1.008)', offset: .7 },
    { transform: 'scale(1,1)' },
  ], { duration: 620, easing: 'ease-out' });

  blush();
  heartBurst(6);
  showBubble(['嘿嘿…舒服', '再摸一下嘛', '嗯～'][Math.floor(Math.random() * 3)], {
    x: petActor.x + petActor.w / 2, y: petActor.h + 18, small: true, hold: 1500,
  });
}

let lastPoke = 0;
function pokeBody() {
  const now = Date.now();
  if (now - lastPoke < 560) return;
  lastPoke = now;
  play('pop', .4);

  // 被戳：先往后一缩躲开，再左右甩两下表示不乐意，最后站好
  const v = petActor.view;
  if (v) {
    v.shove();
    setTimeout(() => v.sway(7, 320), 300);
    setTimeout(() => v.sway(-6, 320), 650);
    setTimeout(() => v.sway(0, 280), 1000);
  }

  anim(pulseEl, [
    { transform: 'scale(1,1)' },
    { transform: 'scale(1.04,.97) translateY(2px)', offset: .25 },
    { transform: 'scale(.985,1.012)', offset: .6 },
    { transform: 'scale(1,1)' },
  ], { duration: 640, easing: 'ease-out' });

  showBubble(['别戳我！', '诶呀！', '干嘛呀你', '哼'][Math.floor(Math.random() * 4)], {
    x: petActor.x + petActor.w / 2, y: petActor.h + 18, small: true, hold: 1300,
  });
}

function petReaction(e) {
  if (state.busy) return;
  wake();
  const b = petEl.getBoundingClientRect();
  const relY = b.height ? (e.clientY - b.top) / b.height : .5;
  if (relY < .42) patHead();
  else pokeBody();
}

/* ================= 缩放 ================= */

function maxScaleFor(base) {
  // 以浏览器视角的可用高度为准（CSS px），再留 30px 头顶余量
  const avail = (window.screen && window.screen.availHeight ? window.screen.availHeight : 900) - 40;
  const room = Math.min(avail, (state.maxStage || 1400)) - 96;
  return Math.max(0.55, Math.min(1.9, room / base.h));
}

function applyScale(k, save) {
  const base = PETS[state.pet] || PETS.dress;
  const s = clamp(k, 0.55, maxScaleFor(base));
  state.scale = s;

  petActor.canvas.style.height = Math.round(base.h * s) + 'px';
  petActor.h = Math.round(base.h * s);
  petActor.w = Math.round(petActor.h * (petActor.canvas.width / petActor.canvas.height));
  petEl.style.width = petActor.w + 'px';

  if (!state.dragging && !state.busy) {
    petActor.setX(petTargetX() - petActor.w / 2);
  }
  if (window.petAPI && window.petAPI.setStage) window.petAPI.setStage(petActor.h + 96);
  if (save) window.petAPI.cfg({ scale: s });
  anim(pulseEl, [{ transform: 'scale(1.06,.95)' }, { transform: 'scale(1,1)' }], { duration: 260, easing: 'ease-out' });
}

// 鼠标在角色上滚轮缩放
window.addEventListener('wheel', (e) => {
  if (state.busy) return;
  const el = document.elementFromPoint(e.clientX, e.clientY);
  if (!el || !el.closest('.hit')) return;
  e.preventDefault();
  applyScale(state.scale + (e.deltaY < 0 ? 0.08 : -0.08), true);
}, { passive: false });

/* ================= 右键菜单（页内绘制，避免原生菜单在透明窗上弹不出来） ================= */

const menuEl = document.getElementById('menu');

function syncMenuLabels() {
  const s = document.getElementById('mSound');
  const k = document.getElementById('mKeys');
  const p = document.getElementById('mPause');
  if (s) s.textContent = state.sound ? '开' : '关';
  if (k) k.textContent = state.keyLabels ? '开' : '关';
  if (p) p.textContent = state.paused ? '开' : '关';
  menuEl.querySelectorAll('[data-act="pet"]').forEach((it) => {
    it.style.color = it.dataset.val === state.pet ? '#ffb454' : '';
    it.style.fontWeight = it.dataset.val === state.pet ? '700' : '';
  });
}

function hideMenu() {
  menuEl.classList.remove('show');
}

function showMenu(cx, cy) {
  syncMenuLabels();
  menuEl.classList.add('show');
  const w = menuEl.offsetWidth;
  const h = menuEl.offsetHeight;
  const x = clamp(cx, 6, window.innerWidth - w - 6);
  const y = clamp(cy - h, 6, window.innerHeight - h - 6);
  menuEl.style.left = x + 'px';
  menuEl.style.top = y + 'px';
  menuEl.style.transformOrigin = '0 100%';
}

menuEl.addEventListener('pointerdown', (e) => {
  const item = e.target.closest('.menu-item');
  if (!item) return;
  e.stopPropagation();
  const act = item.dataset.act;
  const val = item.dataset.val;

  if (act === 'pet') {
    hideMenu();
    window.petAPI.pick(val);
    handover(val);
  } else if (act === 'random') {
    hideMenu();
    const ids = Object.keys(PETS).filter((k) => k !== state.pet);
    const pick = ids[Math.floor(Math.random() * ids.length)];
    window.petAPI.pick(pick);
    handover(pick);
  } else if (act === 'toggle') {
    if (val === 'sound') state.sound = !state.sound;
    if (val === 'keyLabels') { state.keyLabels = !state.keyLabels; if (!state.keyLabels) clearKeycaps(); }
    if (val === 'paused') state.paused = !state.paused;
    window.petAPI.cfg({ sound: state.sound, keyLabels: state.keyLabels, paused: state.paused });
    syncMenuLabels();
  } else if (act === 'lane') {
    hideMenu();
    state.lane = Number(val);
    window.petAPI.setLane(state.lane);
    relayout();
  } else if (act === 'scale') {
    hideMenu();
    const d = Number(val);
    applyScale(d === 0 ? 1 : state.scale + d, true);
  } else if (act === 'quit') {
    window.petAPI.quit();
  }
});

document.addEventListener('pointerdown', (e) => {
  if (menuEl.classList.contains('show') && !e.target.closest('#menu')) hideMenu();
}, true);

/* ================= 输入反馈 ================= */

let rateTimer = null;
function boostRate(rate) {
  if (!petActor.player) return;
  petActor.player.fps = rate;
  if (rateTimer) clearTimeout(rateTimer);
  rateTimer = setTimeout(() => {
    if (petActor.player) petActor.player.fps = (PETS[state.pet] && PETS[state.pet].fps) || 10;
  }, 1100);
}

let lastMouseX = window.innerWidth / 2;

function onKey(d) {
  if (state.paused || state.busy) return;
  wake();
  const now = Date.now();

  // 长按会连续触发，间隔太近就只做极轻的反应，避免一直晃
  const gap = now - state.lastKey;
  if (gap < 90) return;
  const repeat = d.label === state.lastKeyLabel && gap < 420;
  state.lastKey = now;
  state.lastKeyLabel = d.label;

  if (!repeat) {
    squash(gap < 220 ? 1.15 : .85);
    if (Math.random() < .3) {
      tiltEl.style.transform = `rotate(${rand(-2, 2)}deg)`;
      setTimeout(() => { if (!state.busy) leanTo(lastMouseX); }, 200);
    }
  }
  spawnKeycap(d.label);
  boostRate(repeat ? 14 : 18);
}

function onMouse(d) {
  if (state.paused || state.busy || state.dragging) return;
  state.lastInput = Date.now();
  // uiohook 给的是物理像素，换回 CSS 像素再减窗口偏移
  const dpr = window.devicePixelRatio || 1;
  const localX = d.x / dpr - window.screenX;
  lastMouseX = localX;
  leanTo(localX);
}

function onClick() {
  if (state.paused || state.busy) return;
  wake();
  squash(.7);
}

/* ================= 交互 ================= */

document.addEventListener('mousemove', (e) => {
  window.__dbgMoves = (window.__dbgMoves || 0) + 1;
  window.__dbgLast = e.clientX + ',' + e.clientY;
  const el = document.elementFromPoint(e.clientX, e.clientY);
  const over = !!(el && el.closest && el.closest('.hit'));
  window.__dbgHover = over;
  window.__dbgHitEl = el ? (el.id || el.className || el.tagName) : 'null';
  if (over !== hoverState) {
    hoverState = over;
    window.petAPI.hover(over);
  }
});

let drag = null;
petEl.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 || state.busy) return;
  drag = { sx: e.clientX, x0: petActor.x, moved: false, pid: e.pointerId };
  try { petEl.setPointerCapture(e.pointerId); } catch (_) {}
});

petEl.addEventListener('pointermove', (e) => {
  if (!drag) return;
  const dx = e.clientX - drag.sx;
  if (Math.abs(dx) > 5 && !drag.moved) {
    drag.moved = true;
    state.dragging = true;
    petEl.classList.add('dragging');
    wake();
  }
  if (drag.moved) petActor.setX(clamp(drag.x0 + dx, 4, window.innerWidth - petActor.w - 4));
});

petEl.addEventListener('pointerup', (e) => {
  if (!drag) return;
  const moved = drag.moved;
  try { petEl.releasePointerCapture(drag.pid); } catch (_) {}
  drag = null;
  state.dragging = false;
  petEl.classList.remove('dragging');
  if (moved) {
    const lane = clamp((petActor.x + petActor.w / 2) / window.innerWidth, .08, .92);
    state.lane = lane;
    window.petAPI.setLane(lane);
    anim(pulseEl, [{ transform: 'scale(1.04,.96)' }, { transform: 'scale(1,1)' }], { duration: 280, easing: 'ease-out' });
  } else {
    petReaction(e);
  }
});

let lastTap = 0;
petEl.addEventListener('dblclick', (e) => {
  // 双击不再换人，只当作连摸两下
  if (state.busy) return;
  e.preventDefault();
  const now = Date.now();
  if (now - lastTap < 600) return;
  lastTap = now;
  patHead();
});

petEl.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  e.stopPropagation();
  showMenu(e.clientX, e.clientY);
});

window.addEventListener('blur', hideMenu);

document.addEventListener('click', () => { if (!state.paused) wake(); });

/* 把角色在屏幕上的包围盒报给主进程，用于命中判定（右下 6px 余量） */
function sendRect() {
  if (!petActor.w || petEl.style.display === 'none') {
    window.petAPI.setRect({ x: 0, y: 0, w: 0, h: 0 });
    return;
  }
  const b = petEl.getBoundingClientRect();
  let left = b.left, top = b.top, right = b.right, bottom = b.bottom;

  // 菜单打开时把菜单也算进可交互区域，否则鼠标一移过去窗口就穿透了
  if (menuEl.classList.contains('show')) {
    const m = menuEl.getBoundingClientRect();
    left = Math.min(left, m.left);
    top = Math.min(top, m.top);
    right = Math.max(right, m.right);
    bottom = Math.max(bottom, m.bottom);
  }

  window.petAPI.setRect({
    x: Math.round(left + window.screenX),
    y: Math.round(top + window.screenY),
    w: Math.round(right - left),
    h: Math.round(bottom - top),
  });
}
setInterval(sendRect, 150);

window.addEventListener('resize', relayout);

window.petAPI.onKey(onKey);
window.petAPI.onMouse(onMouse);
window.petAPI.onClick(onClick);

window.petAPI.onCfgInit(async (cfg) => {
  Object.assign(state, {
    pet: cfg.pet || 'dress',
    sound: cfg.sound !== false,
    keyLabels: cfg.keyLabels !== false,
    paused: !!cfg.paused,
    lane: typeof cfg.lane === 'number' ? cfg.lane : .5,
    scale: typeof cfg.scale === 'number' ? cfg.scale : 1,
  });
  await petActor.use(PETS[state.pet] || PETS.dress);
  petEl.style.display = 'block';
  if (state.scale !== 1) applyScale(state.scale, false);
  petActor.setX(petTargetX() - petActor.w / 2);
  startIdle();
  // 空闲时把另一个角色和浣熊帧序列预热好，换班时不再现加载
  setTimeout(() => warmup(), 800);
});

window.petAPI.onStageMax((h) => {
  state.maxStage = h;
  if (state.scale) applyScale(state.scale, false);
});

window.petAPI.onCfgUpdate((cfg) => {
  state.sound = cfg.sound !== false;
  state.keyLabels = cfg.keyLabels !== false;
  state.paused = !!cfg.paused;
});

window.petAPI.onHandover((d) => { if (d && d.pet) handover(d.pet); });

window.petAPI.onLane((lane) => {
  state.lane = lane;
  if (!state.busy && !state.dragging) relayout();
});

window.addEventListener('error', (e) => {
  console.error('window error: ' + (e && e.message));
});

/* 调试入口 */
window.__pat = () => patHead();
window.__poke = () => pokeBody();
window.__swap = (id) => handover(id);
window.__scale = (k) => applyScale(k, true);
