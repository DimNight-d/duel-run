// «Око мага»: бере кадри камери, шукає людину, згладжує рамку між розпізнаваннями.
const SIDE = 640;     // детектор зменшить кадр сам, а перевірка дальньої фігури потребує деталей

export class Vision {
  constructor(video, onStatus) {
    this.video = video;
    this.onStatus = onStatus;
    this.status = 'off';
    this.box = null;          // частки кадру 0..1
    this.seenAt = -1e9;
    this.canvas = document.createElement('canvas');
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });
  }

  set(status, p) { this.status = status; this.onStatus(status, p); }

  start() {
    if (this.status !== 'off') return;
    this.set('loading', 0);
    const fallback = async () => {
      if (this.fellBack) return;
      this.fellBack = true;
      this.worker?.terminate();
      this.worker = null;
      try {
        const { makeDetector } = await import('./detector.js');
        this.detect = await makeDetector((p) => this.set('loading', p));
        this.set('ready');
      } catch (e) {
        console.warn('vision', e);
        this.set('error');
      }
    };
    try {
      this.worker = new Worker(new URL('./vision-worker.js', import.meta.url), { type: 'module' });
      this.worker.onerror = fallback;
      this.worker.onmessage = ({ data }) => {
        if (data.error) { console.warn('vision worker', data.error); fallback(); }
        else if (data.ready) this.set('ready');
        else if ('progress' in data) this.set('loading', data.progress);
        else { this.busy = false; this.ms = data.ms; this.take(data.boxes); }
      };
    } catch { fallback(); }
  }

  /** Викликається щокадру. */
  update(now) {
    const v = this.video;
    if (this.status !== 'ready' || this.busy || v.readyState < 2 || !v.videoWidth || now - (this.sentAt ?? 0) < (this.worker ? 45 : 110)) return;
    this.sentAt = now;
    const k = SIDE / Math.max(v.videoWidth, v.videoHeight);
    const w = Math.round(v.videoWidth * k), h = Math.round(v.videoHeight * k);
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
    this.ctx.drawImage(v, 0, 0, w, h);
    const img = this.ctx.getImageData(0, 0, w, h);
    if (this.worker) { this.busy = true; this.worker.postMessage(img, [img.data.buffer]); }
    else { try { this.take(this.detect(img)); } catch (e) { console.warn(e); } }
  }

  take(boxes) {
    const now = performance.now(), old = now - this.seenAt < 900 ? this.box : null;
    let best = null, top = -1;
    for (const b of boxes) {
      let q = b.score + Math.sqrt(b.w * b.h) * 0.6 + (b.aim ? 1 : 0);
      if (old) q -= Math.hypot(b.x + b.w / 2 - old.x - old.w / 2, b.y + b.h / 2 - old.y - old.h / 2);
      if (q > top) { top = q; best = b; }
    }
    // Людина має підтвердитися у трьох кадрах поспіль; два порожні кадри поспіль – сховалася.
    this.streak = best ? Math.max(1, (this.streak ?? 0) + 1) : Math.min(-1, (this.streak ?? 0) - 1);
    this.aimed = !!best?.aim;
    if (!best) { if (this.streak <= -2) this.known = false; return; }
    if (this.streak >= 3) this.known = true;
    const k = old ? 0.65 : 1, mix = (f) => (old ? old[f] + (best[f] - old[f]) * k : best[f]);
    this.box = { x: mix('x'), y: mix('y'), w: mix('w'), h: mix('h') };
    this.seenAt = now;
  }

  /** Чи бачить камера суперника просто зараз. */
  get visible() { return !!this.known && performance.now() - this.seenAt < 400; }
  /** Чи центр екрана на самому тілі суперника, а не на стіні перед ним. */
  get locked() { return this.visible && this.aimed; }

  /** Рамка суперника в пікселях екрана (камеру показано на весь екран). */
  screenBox(W, H) {
    const v = this.video;
    if (!this.visible || !v.videoWidth) return null;
    const k = Math.max(W / v.videoWidth, H / v.videoHeight), dw = v.videoWidth * k, dh = v.videoHeight * k;
    const b = this.box;
    return { x: b.x * dw + (W - dw) / 2, y: b.y * dh + (H - dh) / 2, w: b.w * dw, h: b.h * dh };
  }
}

/** Привид для тренування: висить у кімнаті, якщо телефон віддає рух, інакше плаває екраном. */
export class Phantom {
  constructor() {
    addEventListener('deviceorientation', (e) => {
      if (e.alpha == null) return;
      const r = Math.PI / 180, a = e.alpha * r, b = e.beta * r, g = e.gamma * r;
      const [cA, sA, cB, sB, cG, sG] = [Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b), Math.cos(g), Math.sin(g)];
      // рядки матриці «пристрій → світ» (Z-X'-Y''), світ: x схід, y північ, z вгору
      this.R = [
        [cA * cG - sA * sB * sG, -sA * cB, cA * sG + sA * sB * cG],
        [sA * cG + cA * sB * sG, cA * cB, sA * sG - cA * sB * cG],
        [-cB * sG, sB, cB * cG],
      ];
    });
  }
  reset() { this.home = null; }
  box(W, H, now) {
    const t = now / 1000, S = Math.min(W, H);
    const swayX = Math.sin(t * 0.63) * 0.34 + Math.sin(t * 1.37) * 0.12, swayY = Math.sin(t * 1.1) * 0.05;
    let cx, cy;
    if (this.R) {
      const R = this.R;
      if (this.home == null) this.home = Math.atan2(-R[1][2], -R[0][2]);   // куди дивиться камера зараз
      const yaw = this.home - swayX * 1.1, d = [Math.cos(yaw), Math.sin(yaw), swayY - 0.05];
      const v = [0, 1, 2].map((j) => R[0][j] * d[0] + R[1][j] * d[1] + R[2][j] * d[2]);   // у систему телефона
      if (v[2] > -0.15) return null;                                       // за спиною
      const o = ((screen.orientation?.angle ?? window.orientation ?? 0) * Math.PI) / 180;
      const x = v[0] * Math.cos(o) - v[1] * Math.sin(o), y = v[0] * Math.sin(o) + v[1] * Math.cos(o);
      const f = Math.max(W, H) * 0.8;
      cx = W / 2 + (f * x) / -v[2];
      cy = H / 2 - (f * y) / -v[2];
    } else {
      cx = W / 2 + swayX * W * 0.8;
      cy = H * 0.48 + swayY * H;
    }
    const h = S * 0.62, w = h * 0.5;
    return { x: cx - w / 2, y: cy - h / 2, w, h };
  }
}
