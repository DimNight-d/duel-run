// Усе, що намальовано поверх камери: зала меню, привид, паличка, закляття, щити, іскри.
import { SPELLS } from './duelist.js';

const TAU = Math.PI * 2;
const lerp = (a, b, t) => a + (b - a) * t;
const surface = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });

// М'яке сяйво малюємо один раз на колір, далі лише масштабуємо картинку.
const glows = new Map();
function glowOf(color) {
  if (!glows.has(color)) {
    const c = surface(128, 128), g = c.getContext('2d'), r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    r.addColorStop(0, '#ffffff'); r.addColorStop(0.16, color); r.addColorStop(0.42, color + '55'); r.addColorStop(1, color + '00');
    g.fillStyle = r; g.fillRect(0, 0, 128, 128);
    glows.set(color, c);
  }
  return glows.get(color);
}

export class FX {
  constructor(canvas) {
    this.c = canvas;
    this.g = canvas.getContext('2d');
    this.parts = [];
    this.texts = [];
    this.shots = [];
    this.tip = { x: 0, y: 0 };
    this.resize();
    addEventListener('resize', () => this.resize());
  }
  resize() {
    const d = Math.min(2, devicePixelRatio || 1);
    this.W = innerWidth; this.H = innerHeight; this.S = Math.min(this.W, this.H);
    this.c.width = this.W * d; this.c.height = this.H * d;
    this.d = d;
    this.hallArt = null;
    this.tip = { ...this.rest(0) };
  }
  begin(now) {
    this.dt = Math.min(0.05, (now - (this.t ?? now)) / 1000);
    this.t = now;
    this.g.setTransform(this.d, 0, 0, this.d, 0, 0);
    this.g.clearRect(0, 0, this.W, this.H);
  }
  glow(x, y, r, color, a = 1) {
    const g = this.g;
    g.globalAlpha = a;
    g.drawImage(glowOf(color), x - r, y - r, r * 2, r * 2);
    g.globalAlpha = 1;
  }
  spray(x, y, color, n, speed = 260, size = 9, life = 0.7) {
    for (let i = 0; i < n && this.parts.length < 260; i++) {
      const a = Math.random() * TAU, v = speed * (0.2 + Math.random());
      this.parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, color, size: size * (0.5 + Math.random()), life, age: 0 });
    }
  }
  say(text, x, y, color) { this.texts.push({ text, x, y, color, age: 0 }); }

  // ---------- зала: меню і тренування без камери ----------
  /**
   * Камеру малюємо самі: <video> у Safari на iPhone після повороту кадру лишається прямокутником посередині.
   * Повертає false, поки кадру немає.
   */
  camera(v) {
    if (v.readyState < 2 || !v.videoWidth) return false;
    const { W, H } = this, k = Math.max(W / v.videoWidth, H / v.videoHeight), w = v.videoWidth * k, h = v.videoHeight * k;
    this.g.drawImage(v, (W - w) / 2, (H - h) / 2, w, h);
    return true;
  }

  /** У меню на горизонтальному екрані вікно стоїть ліворуч, бо праворуч кнопки. */
  hall(now, menu) {
    const { W, H, g } = this;
    const side = !!menu && W > H && H <= 520;
    if (this.hallArt?.side !== side) this.hallArt = this.paintHall(side);
    g.drawImage(this.hallArt.c, 0, 0, W, H);
    g.globalCompositeOperation = 'lighter';
    this.hallArt.candles.forEach(([x, y, s], i) => {
      const f = 0.8 + 0.2 * Math.sin(now / 90 + i * 2.1) * Math.sin(now / 137 + i);
      this.glow(x, y, s * 5 * f, '#ff9a4a', 0.55);
      g.fillStyle = '#ffe7b0';
      g.beginPath(); g.ellipse(x, y, s * 0.28, s * 0.62 * f, 0, 0, TAU); g.fill();
    });
    g.globalCompositeOperation = 'source-over';
  }
  paintHall(side) {
    const { W, H, S, d } = this, X = side ? W * 0.27 : W / 2, c = surface(W * d, H * d), g = c.getContext('2d');
    g.scale(d, d);
    const sky = g.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#0b1a17'); sky.addColorStop(0.6, '#183630'); sky.addColorStop(1, '#0a1613');
    g.fillStyle = sky; g.fillRect(0, 0, W, H);
    const floor = H * 0.72, arch = (x, w, top, bottom) => {
      g.beginPath(); g.moveTo(x - w / 2, bottom); g.lineTo(x - w / 2, top + w * 0.75);
      g.quadraticCurveTo(x - w / 2, top + w * 0.2, x, top); g.quadraticCurveTo(x + w / 2, top + w * 0.2, x + w / 2, top + w * 0.75);
      g.lineTo(x + w / 2, bottom); g.closePath();
    };
    // велике вікно з місяцем
    const w = S * (side ? 0.4 : 0.62), top = H * (side ? 0.38 : 0.12);
    g.save(); arch(X, w, top, floor); g.clip();
    const dusk = g.createLinearGradient(0, top, 0, floor);
    dusk.addColorStop(0, '#21564c'); dusk.addColorStop(1, '#7fa68a');
    g.fillStyle = dusk; g.fillRect(0, 0, W, H);
    g.fillStyle = '#f3ecd0'; g.beginPath(); g.arc(X + w * 0.16, top + w * 0.52, w * 0.13, 0, TAU); g.fill();
    g.fillStyle = '#2b5a4d';
    g.beginPath(); g.moveTo(0, floor);
    for (let i = 0; i <= 24; i++) { const x = X - w / 2 + (w * i) / 24; g.lineTo(x, floor - w * (0.1 + 0.09 * Math.abs(Math.sin(i * 1.7)))); }
    g.lineTo(W, floor); g.fill();
    // вежа за вікном
    g.fillStyle = '#17362e';
    const tx = X - w * 0.2, tw = w * 0.13;
    g.fillRect(tx - tw / 2, floor - w * 0.62, tw, w); g.beginPath(); g.moveTo(tx - tw * 0.72, floor - w * 0.62); g.lineTo(tx, floor - w * 0.95); g.lineTo(tx + tw * 0.72, floor - w * 0.62); g.fill();
    g.fillStyle = '#ffc36b'; g.fillRect(tx - tw * 0.1, floor - w * 0.52, tw * 0.2, tw * 0.36);
    g.restore();
    g.strokeStyle = '#0c1c18'; g.lineWidth = S * 0.035; arch(X, w, top, floor); g.stroke();
    g.lineWidth = S * 0.012; g.beginPath(); g.moveTo(X, top); g.lineTo(X, floor);
    for (const k of [0.45, 0.7]) { g.moveTo(X - w / 2, lerp(top, floor, k)); g.lineTo(X + w / 2, lerp(top, floor, k)); }
    g.stroke();
    // колони
    const cw = S * 0.13;
    for (let k = 0; k < 6; k++) for (const s of [-1, 1]) {
      const x = X + s * (w * 0.72 + k * S * 0.42);
      const col = g.createLinearGradient(x - cw / 2, 0, x + cw / 2, 0);
      col.addColorStop(0, '#10241f'); col.addColorStop(0.45, '#2c5248'); col.addColorStop(1, '#0d1d19');
      g.fillStyle = col; g.fillRect(x - cw / 2, 0, cw, floor);
      g.fillStyle = '#29493f'; g.fillRect(x - cw * 0.7, floor - cw * 0.35, cw * 1.4, cw * 0.35); g.fillRect(x - cw * 0.7, H * 0.09, cw * 1.4, cw * 0.25);
    }
    // підлога
    const fl = g.createLinearGradient(0, floor, 0, H);
    fl.addColorStop(0, '#2a463c'); fl.addColorStop(1, '#0b1714');
    g.fillStyle = fl; g.fillRect(0, floor, W, H - floor);
    g.strokeStyle = '#0b1714aa'; g.lineWidth = 1.5; g.beginPath();
    for (let i = -14; i <= 14; i++) { g.moveTo(X + i * S * 0.1, floor); g.lineTo(X + i * S * 0.42, H); }
    for (let i = 1; i < 6; i++) { const y = floor + (H - floor) * (i / 6) ** 1.7; g.moveTo(0, y); g.lineTo(W, y); }
    g.stroke();
    // свічники: віск малюємо раз, полум'я живе в hall()
    const candles = [];
    for (const s of [-1, 1]) [[0.6, 0, 1.1], [0.51, 0.05, 0.85], [0.69, 0.045, 0.9]].forEach(([dx, dy, k]) => {
      const x = X + s * S * dx * 0.66, y = floor + S * (0.05 + dy), h = S * 0.11 * k, q = S * 0.022;
      g.fillStyle = '#e8d9b4'; g.fillRect(x - q / 2, y - h, q, h);
      g.fillStyle = '#0b1714'; g.beginPath(); g.ellipse(x, y, q * 1.5, q * 0.5, 0, 0, TAU); g.fill();
      candles.push([x, y - h - S * 0.016, S * 0.024]);
    });
    return { c, candles, side };
  }

  // ---------- привид ----------
  phantom(b, now, hurt) {
    const { g } = this, { w, h } = b, x = b.x + w / 2, y = b.y + Math.sin(now / 420) * h * 0.02, f = Math.sin(now / 300);
    this.glow(x, y + h * 0.45, h * 0.72, '#7fd8c0', 0.28);
    g.save(); g.translate(x, y); g.globalAlpha = 0.93;
    const robe = g.createLinearGradient(0, 0, 0, h);
    robe.addColorStop(0, hurt ? '#b8492f' : '#3f6f63'); robe.addColorStop(0.7, hurt ? '#6d2419' : '#17332d'); robe.addColorStop(1, '#17332d00');
    g.fillStyle = robe;
    // рука з паличкою
    g.beginPath(); g.moveTo(w * 0.18, h * 0.33); g.quadraticCurveTo(w * 0.5, h * 0.3, w * 0.6, h * (0.37 + f * 0.015)); g.lineTo(w * 0.5, h * 0.52); g.quadraticCurveTo(w * 0.32, h * 0.46, w * 0.14, h * 0.5); g.fill();
    // мантія з рваним краєм
    g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(w * 0.3, h * 0.02, w * 0.2, h * 0.24, w * 0.34, h * 0.34); g.lineTo(w * 0.5, h * 0.92);
    for (let i = 0; i <= 8; i++) g.lineTo(w * (0.5 - i / 8), h * (0.92 + (i % 2 ? 0.08 : 0) + 0.015 * Math.sin(now / 260 + i)));
    g.lineTo(-w * 0.34, h * 0.34); g.bezierCurveTo(-w * 0.2, h * 0.24, -w * 0.3, h * 0.02, 0, 0); g.fill();
    // складки
    g.strokeStyle = '#0d1f1b88'; g.lineWidth = w * 0.02; g.beginPath();
    for (const k of [-0.22, -0.07, 0.1, 0.25]) { g.moveTo(k * w * 0.7, h * 0.4); g.quadraticCurveTo(k * w, h * 0.62, k * w * 1.4, h * 0.88); }
    g.stroke();
    // каптур і очі
    g.fillStyle = '#07110f'; g.beginPath(); g.ellipse(0, h * 0.155, w * 0.155, h * 0.095, 0, 0, TAU); g.fill();
    // паличка
    g.strokeStyle = '#c9a878'; g.lineWidth = w * 0.028; g.lineCap = 'round';
    g.beginPath(); g.moveTo(w * 0.55, h * 0.43); g.lineTo(w * 0.72, h * (0.22 + f * 0.02)); g.stroke();
    g.restore();
    g.globalCompositeOperation = 'lighter';
    for (const s of [-1, 1]) this.glow(x + s * w * 0.06, y + h * 0.15, w * 0.075, '#b8ffe6');
    g.globalCompositeOperation = 'source-over';
    return { x: x + w * 0.72, y: y + h * (0.22 + f * 0.02) };
  }

  // ---------- суперник і приціл ----------
  foe(b, { sh, fz, ch }, now) {
    const { g } = this, x = b.x + b.w / 2, y = b.y + b.h / 2;
    g.globalCompositeOperation = 'lighter';
    if (ch) this.glow(x, y - b.h * 0.05, Math.max(b.w, b.h) * (0.5 + 0.05 * Math.sin(now / 60)), '#ff7a3c', 0.4);
    if (fz) this.glow(x, y, Math.max(b.w, b.h) * 0.75, '#8ff0e0', 0.55);
    if (sh) this.ring(x, y, Math.max(b.w * 0.75, this.S * 0.12), Math.max(b.h * 0.6, this.S * 0.14), now, '#8ff0e0', 0.9);
    g.globalCompositeOperation = 'source-over';
  }
  ring(x, y, rx, ry, now, color, a) {
    const { g } = this;
    g.save(); g.translate(x, y); g.scale(rx, ry); g.globalAlpha = a;
    const f = g.createRadialGradient(0, 0, 0.55, 0, 0, 1);
    f.addColorStop(0, color + '00'); f.addColorStop(1, color + '77');
    g.fillStyle = f; g.beginPath(); g.arc(0, 0, 1, 0, TAU); g.fill();
    g.strokeStyle = color; g.lineWidth = 0.018; g.stroke();
    g.beginPath(); g.arc(0, 0, 0.88, 0, TAU); g.lineWidth = 0.008; g.stroke();
    g.rotate(now / 1600); g.lineWidth = 0.014; g.beginPath();
    for (let i = 0; i < 12; i++) {       // руни по колу
      g.rotate(TAU / 12);
      g.moveTo(0.91, -0.025); g.lineTo(0.97, i % 3 ? 0.025 : -0.025); g.lineTo(0.91, 0.025); if (i % 2) { g.moveTo(0.94, -0.04); g.lineTo(0.94, 0.04); }
    }
    g.stroke(); g.restore();
  }
  aim(locked, now) {
    const { g, W, H, S } = this, r = S * (locked ? 0.045 : 0.058);
    g.save(); g.translate(W / 2, H / 2); g.rotate(locked ? now / 500 : Math.PI / 4);
    for (const [c, w] of [['#0d1f1b99', 5], [locked ? '#ff7a3c' : '#efe4c8', 2.4]]) {
      g.strokeStyle = c; g.lineWidth = w; g.beginPath();
      for (let i = 0; i < 4; i++) { const a = (i * TAU) / 4; g.moveTo(Math.cos(a + 0.3) * r, Math.sin(a + 0.3) * r); g.arc(0, 0, r, a + 0.3, a + TAU / 4 - 0.3); }
      g.stroke();
    }
    g.fillStyle = locked ? '#ff7a3c' : '#efe4c8'; g.beginPath(); g.arc(0, 0, 2.6, 0, TAU); g.fill();
    g.restore();
  }

  // ---------- паличка ----------
  rest(now) { return { x: this.W * 0.64 + Math.sin(now / 900) * 4, y: this.H * 0.7 + Math.cos(now / 700) * 4 }; }
  wand(finger, now, { frozen, color }) {
    const { g, W, H, S } = this, to = finger ?? this.rest(now), k = 1 - Math.exp(-this.dt * (finger ? 40 : 9));
    this.tip.x = lerp(this.tip.x, to.x, k); this.tip.y = lerp(this.tip.y, to.y, k);
    const { x, y } = this.tip, hand = { x: Math.max(W * 0.86, x + S * 0.12), y: H + S * 0.12 };
    const a = Math.atan2(hand.y - y, hand.x - x), L = Math.max(S * 0.72, Math.hypot(hand.x - x, hand.y - y));
    g.save(); g.translate(x, y); g.rotate(a);
    const wood = g.createLinearGradient(0, -S * 0.02, 0, S * 0.02);
    wood.addColorStop(0, '#a9794a'); wood.addColorStop(0.45, '#6b4426'); wood.addColorStop(1, '#2c190d');
    g.fillStyle = wood; g.strokeStyle = '#1a0f08'; g.lineWidth = 1.5;
    const T = S * 0.006, M = S * 0.017;
    g.beginPath(); g.moveTo(0, -T);
    g.bezierCurveTo(S * 0.12, -T * 2.4, S * 0.2, -M * 0.55, S * 0.36, -M); g.lineTo(L, -M * 1.25); g.lineTo(L, M * 1.25); g.lineTo(S * 0.36, M);
    g.bezierCurveTo(S * 0.2, M * 0.75, S * 0.12, T * 1.6, 0, T); g.closePath(); g.fill(); g.stroke();
    // руків'я: кільця й вузли
    for (const [p, r, c] of [[0.36, 1.55, '#c79b58'], [0.385, 1.25, '#6b4426'], [0.43, 1.7, '#8a5b34'], [0.5, 1.45, '#6b4426'], [0.57, 1.65, '#8a5b34'], [0.63, 1.3, '#c79b58']]) {
      g.fillStyle = c; g.beginPath(); g.ellipse(S * p, 0, S * 0.022, M * r, 0, 0, TAU); g.fill(); g.stroke();
    }
    g.strokeStyle = '#ffffff44'; g.lineWidth = S * 0.003; g.beginPath(); g.moveTo(S * 0.03, -T); g.lineTo(S * 0.33, -M * 0.55); g.stroke();
    g.restore();
    g.globalCompositeOperation = 'lighter';
    this.glow(x, y, S * (finger ? 0.13 : 0.075) * (1 + 0.1 * Math.sin(now / 80)), frozen ? '#8ff0e0' : color ?? '#ffd9a0', frozen ? 0.4 : 0.95);
    if (finger && Math.random() < 0.5) this.spray(x, y, '#ffd9a0', 1, 70, 6, 0.6);
    g.globalCompositeOperation = 'source-over';
  }
  trail(points) {
    if (points.length < 2) return;
    const { g } = this;
    g.save(); g.globalCompositeOperation = 'lighter'; g.lineCap = g.lineJoin = 'round';
    for (const [c, w] of [['#ff7a3c44', 22], ['#ffb066aa', 9], ['#fff3d6', 3.4]]) {
      g.strokeStyle = c; g.lineWidth = w; g.beginPath();
      points.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
      g.stroke();
    }
    g.restore();
  }

  // ---------- закляття в польоті ----------
  shoot(type, from, to, mine, hit) { this.shots.push({ type, from, to, mine, hit, t0: this.t, dur: SPELLS[type].flight }); }
  flights(target) {
    const { g, S } = this;
    g.globalCompositeOperation = 'lighter';
    this.shots = this.shots.filter((s) => {
      const k = (this.t - s.t0) / s.dur, color = SPELLS[s.type].color;
      if (s.mine && s.hit && target) s.to = target;
      if (k >= 1) { if (s.mine) this.spray(s.to.x, s.to.y, color, s.hit ? 20 : 7, s.hit ? 260 : 120); return false; }
      const e = s.mine ? 1 - (1 - k) ** 1.7 : k ** 1.8;
      const x = lerp(s.from.x, s.to.x, e), y = lerp(s.from.y, s.to.y, e) - Math.sin(k * Math.PI) * S * (s.type === 'fire' ? 0.08 : 0.02);
      const size = S * (s.mine ? lerp(0.13, 0.05, e) : lerp(0.05, 0.36, e)) * (s.type === 'fire' ? 1.5 : s.type === 'spark' ? 0.75 : 1);
      if (s.type === 'lightning') {
        g.globalAlpha = 0.95; g.lineCap = g.lineJoin = 'round';
        const a = s.from, n = 9, dx = x - a.x, dy = y - a.y, L = Math.hypot(dx, dy) || 1;
        const pts = Array.from({ length: n + 1 }, (_, i) => { const j = i && i < n ? (Math.random() - 0.5) * S * 0.09 : 0; return [a.x + (dx * i) / n - (dy / L) * j, a.y + (dy * i) / n + (dx / L) * j]; });
        for (const [c, w] of [['#4aa8ff55', 20], ['#a9e4ff', 7], ['#ffffff', 2.6]]) { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(...p) : g.moveTo(...p))); g.stroke(); }
        g.globalAlpha = 1;
      } else if (s.type === 'frost') {
        g.save(); g.translate(x, y); g.rotate(this.t / 180); g.strokeStyle = '#e4fffa'; g.lineWidth = Math.max(1.5, size * 0.07); g.beginPath();
        for (let i = 0; i < 6; i++) { g.rotate(TAU / 6); g.moveTo(0, 0); g.lineTo(size * 0.62, 0); g.moveTo(size * 0.36, 0); g.lineTo(size * 0.5, size * 0.14); g.moveTo(size * 0.36, 0); g.lineTo(size * 0.5, -size * 0.14); }
        g.stroke(); g.restore();
      }
      this.glow(x, y, size, color);
      if (s.type === 'fire') { this.glow(x, y, size * 0.6, '#ffd9a0'); this.spray(x, y, Math.random() < 0.5 ? '#ff7a3c' : '#ffd9a0', 2, 60, size * 0.22, 0.45); }
      else if (Math.random() < 0.6) this.spray(x, y, color, 1, 50, size * 0.16, 0.4);
      return true;
    });
    this.parts = this.parts.filter((p) => {
      p.age += this.dt;
      if (p.age >= p.life) return false;
      p.x += p.vx * this.dt; p.y += p.vy * this.dt; p.vx *= 0.97; p.vy = p.vy * 0.97 + 130 * this.dt;
      const k = 1 - p.age / p.life;
      this.glow(p.x, p.y, p.size * (0.5 + k), p.color, k);
      return true;
    });
    g.globalCompositeOperation = 'source-over';
    g.textAlign = 'center'; g.font = `700 ${Math.round(S * 0.075)}px Philosopher, Georgia, serif`;
    this.texts = this.texts.filter((t) => {
      t.age += this.dt;
      if (t.age > 1.1) return false;
      g.globalAlpha = Math.min(1, (1.1 - t.age) * 2.5);
      g.lineWidth = 6; g.lineJoin = 'round'; g.strokeStyle = '#0d1f1bcc'; g.fillStyle = t.color;
      const y = t.y - t.age * S * 0.13;
      g.strokeText(t.text, t.x, y); g.fillText(t.text, t.x, y);
      g.globalAlpha = 1;
      return true;
    });
  }
  clearFight() { this.shots = []; }
}
