// Пошук людини у кадрі. Працює і у воркері, і (якщо воркер недоступний) в основному потоці.
//
// Два кроки, бо самого детектора замало: крісло чи купу речей він інколи впевнено називає людиною.
//   1. Детектор показує, де в кадрі може бути людина.
//   2. Модель пози дивиться на цей шматок зблизька. Немає плечей – це не людина.
// Вона ж дає маску: які саме пікселі належать людині. Стіна чи диван перед суперником у маску не входять.
import { ObjectDetector, PoseLandmarker } from '../vendor/vision_bundle.mjs';

const at = (f) => new URL('../vendor/' + f, import.meta.url).href;
const FILES = { wasm: ['vision_wasm_module_internal.wasm', 14.9e6], person: ['person-model.json', 6.2e6], pose: ['pose-model.json', 7.7e6] };
const CROP = 256;
const PADS = [1.25, 1, 3];
const AIM = 0.045;        // допуск прицілу, частка короткої сторони кадру

async function bytesOf(blob) {
  return Uint8Array.from(atob(JSON.parse(await blob.text()).base64), (c) => c.charCodeAt(0));
}

export async function makeDetector(onProgress) {
  const got = {};
  const total = Object.values(FILES).reduce((s, f) => s + f[1], 0);
  const load = async (key) => {
    const r = await fetch(at(FILES[key][0]));
    if (!r.ok) throw new Error(`${FILES[key][0]}: ${r.status}`);
    const parts = [], reader = r.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value);
      got[key] = (got[key] ?? 0) + value.length;
      onProgress(Math.min(0.99, Object.values(got).reduce((a, b) => a + b, 0) / total));
    }
    return new Blob(parts, { type: key === 'wasm' ? 'application/wasm' : 'application/json' });
  };
  // Моделі зберігаються в JSON як base64: так їх віддає будь-який хостинг.
  const [factory, wasm, person, pose] = await Promise.all([
    import('../vendor/vision_wasm_module_internal.js'), load('wasm'), load('person').then(bytesOf), load('pose').then(bytesOf)]);
  const files = { wasmLoaderPath: '', wasmBinaryPath: URL.createObjectURL(wasm) };
  self.ModuleFactory = factory.default;                 // MediaPipe забирає її при кожному створенні
  const finder = await ObjectDetector.createFromOptions(files, {
    baseOptions: { modelAssetBuffer: person, delegate: 'CPU' },
    runningMode: 'IMAGE', maxResults: 3, scoreThreshold: 0.3, categoryAllowlist: ['person'],
  });
  self.ModuleFactory = factory.default;
  const checker = await PoseLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetBuffer: pose, delegate: 'CPU' },
    runningMode: 'IMAGE', numPoses: 1, minPoseDetectionConfidence: 0.5, minPosePresenceConfidence: 0.5, outputSegmentationMasks: true,
  });

  const canvas = (w, h) => (self.OffscreenCanvas ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h }));
  const full = canvas(8, 8), fg = full.getContext('2d', { willReadFrequently: true });
  const crop = canvas(CROP, CROP), cg = crop.getContext('2d', { willReadFrequently: true });
  const small = canvas(8, 8), sg = small.getContext('2d', { willReadFrequently: true });

  let lastPad = PADS[0];
  /** Чи справді це людина, і чи дивиться центр кадру саме на неї. */
  function verify(b, W, H, pad) {
    const cx = b.originX + b.width / 2, cy = b.originY + b.height / 2, side = Math.max(b.width, b.height) * pad;
    const x0 = cx - side / 2, y0 = cy - side / 2;
    cg.fillStyle = '#000'; cg.fillRect(0, 0, CROP, CROP);
    cg.drawImage(full, x0, y0, side, side, 0, 0, CROP, CROP);
    let found = null;
    checker.detect(cg.getImageData(0, 0, CROP, CROP), (r) => {
      const p = r.landmarks[0], mask = r.segmentationMasks?.[0];
      if (!p || !mask || Math.min(p[11].visibility, p[12].visibility) < 0.6) return;
      const sx = x0 + ((p[11].x + p[12].x) / 2) * side, sy = y0 + ((p[11].y + p[12].y) / 2) * side;   // плечі мають бути там, де детектор бачив людину
      if (Math.abs(sx - cx) > b.width * 0.65 || Math.abs(sy - cy) > b.height * 0.65) return;
      const m = mask.getAsFloat32Array(), k = mask.width / side;
      const ax = (W / 2 - x0) * k, ay = (H / 2 - y0) * k, rad = Math.max(1, Math.min(W, H) * AIM * k);
      let aim = false;
      for (let y = Math.max(0, Math.floor(ay - rad)); y <= Math.min(mask.height - 1, ay + rad) && !aim; y++) {
        for (let x = Math.max(0, Math.floor(ax - rad)); x <= Math.min(mask.width - 1, ax + rad); x++) {
          if ((x - ax) ** 2 + (y - ay) ** 2 <= rad * rad && m[y * mask.width + x] > 0.5) { aim = true; break; }
        }
      }
      found = { aim };
    });
    return found;
  }

  /** Повертає підтверджених людей; координати – частки кадру. */
  return (image) => {
    const W = image.width, H = image.height;
    if (full.width !== W || full.height !== H) {
      full.width = W; full.height = H;
      const k = 384 / Math.max(W, H);
      small.width = Math.round(W * k); small.height = Math.round(H * k);
    }
    fg.putImageData(image, 0, 0);
    sg.drawImage(full, 0, 0, small.width, small.height);
    const k = W / small.width, out = [];
    const seen = finder.detect(sg.getImageData(0, 0, small.width, small.height)).detections;
    for (const { boundingBox: s, categories } of seen.slice(0, 2)) {
      const b = { originX: s.originX * k, originY: s.originY * k, width: s.width * k, height: s.height * k };
      // Різний масштаб потрібен, коли людину видно частково, наприклад над спинкою дивана. Починаємо з того, що спрацював минулого разу.
      let ok = null;
      for (const pad of [lastPad, ...PADS.filter((x) => x !== lastPad)]) {
        ok = verify(b, W, H, pad);
        if (ok) { lastPad = pad; break; }
      }
      if (ok) out.push({ x: b.originX / W, y: b.originY / H, w: b.width / W, h: b.height / H, score: categories[0].score, aim: ok.aim });
    }
    return out;
  };
}
