// Пошук людей у кадрі. Працює і у воркері, і (якщо воркер недоступний) в основному потоці.
import { FilesetResolver, ObjectDetector } from '../vendor/vision_bundle.mjs';

const at = (f) => new URL('../vendor/' + f, import.meta.url).href;
// Модель лежить у JSON як base64: так її віддає будь-який хостинг, і claude.ai теж.
const FILES = { wasm: ['vision_wasm_module_internal.wasm', 14.9e6], model: ['person-model.json', 6.2e6] };

export async function makeDetector(onProgress) {
  const got = { wasm: 0, model: 0 };
  const total = FILES.wasm[1] + FILES.model[1];
  const load = async (key) => {
    const r = await fetch(at(FILES[key][0]));
    if (!r.ok) throw new Error(`${FILES[key][0]}: ${r.status}`);
    const parts = [], reader = r.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value);
      got[key] += value.length;
      onProgress(Math.min(0.99, (got.wasm + got.model) / total));
    }
    return new Blob(parts, { type: key === 'wasm' ? 'application/wasm' : 'application/octet-stream' });
  };
  const [wasm, model] = await Promise.all([load('wasm'), load('model')]);
  const bytes = Uint8Array.from(atob(JSON.parse(await model.text()).base64), (c) => c.charCodeAt(0));
  const files = {
    ...(await FilesetResolver.forVisionTasks(at('').slice(0, -1), true)),
    wasmLoaderPath: at('vision_wasm_module_internal.js'),
    wasmBinaryPath: URL.createObjectURL(wasm),
  };
  const det = await ObjectDetector.createFromOptions(files, {
    baseOptions: { modelAssetBuffer: bytes, delegate: 'CPU' },
    runningMode: 'VIDEO', maxResults: 4, scoreThreshold: 0.35, categoryAllowlist: ['person'],
  });
  let last = 0;
  return (image) => {
    last = Math.max(last + 1, Math.round(performance.now()));
    return det.detectForVideo(image, last).detections.map(({ boundingBox: b, categories }) => ({
      x: b.originX / image.width, y: b.originY / image.height,
      w: b.width / image.width, h: b.height / image.height, score: categories[0].score,
    }));
  };
}
