import { makeDetector } from './detector.js';

let detect;
makeDetector((p) => postMessage({ progress: p }))
  .then((d) => { detect = d; postMessage({ ready: true }); })
  .catch((e) => postMessage({ error: String(e?.message ?? e) }));

onmessage = ({ data }) => {
  const t = performance.now();
  try { postMessage({ boxes: detect(data), ms: performance.now() - t }); }
  catch (e) { postMessage({ boxes: [], failed: String(e?.message ?? e) }); }
};
