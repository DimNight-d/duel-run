// Розпізнавання руни, намальованої пальцем. Точки у пікселях екрана.
// дотик або коротка риска → Іскра; один кут → Крижаниця; два і більше → Громовиця; замкнена петля → Вогнекрут.

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/** Спрощення Дугласа–Пекера: лишає тільки справжні кути. */
function simplify(p, eps) {
  if (p.length < 3) return p;
  const a = p[0], b = p[p.length - 1], len = dist(a, b) || 1;
  let far = 0, k = 0;
  for (let i = 1; i < p.length - 1; i++) {
    const d = dist(a, b) < 1 ? dist(p[i], a)
      : Math.abs((b.x - a.x) * (a.y - p[i].y) - (a.x - p[i].x) * (b.y - a.y)) / len;
    if (d > far) { far = d; k = i; }
  }
  if (far <= eps) return [a, b];
  return [...simplify(p.slice(0, k + 1), eps).slice(0, -1), ...simplify(p.slice(k), eps)];
}

export function readRune(points) {
  if (points.length < 2) return 'spark';
  const xs = points.map((p) => p.x), ys = points.map((p) => p.y);
  const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys);
  const diag = Math.hypot(w, h);
  if (diag < 46) return 'spark';
  let len = 0;
  for (let i = 1; i < points.length; i++) len += dist(points[i - 1], points[i]);

  const gap = dist(points[0], points[points.length - 1]);
  if (gap < diag * 0.42 && len > diag * 1.9 && Math.min(w, h) > diag * 0.3) return 'fire';

  const s = simplify(points, diag * 0.13);
  let corners = 0;
  for (let i = 1; i < s.length - 1; i++) {
    const a = Math.atan2(s[i].y - s[i - 1].y, s[i].x - s[i - 1].x);
    const b = Math.atan2(s[i + 1].y - s[i].y, s[i + 1].x - s[i].x);
    let turn = Math.abs(b - a);
    if (turn > Math.PI) turn = 2 * Math.PI - turn;
    if (turn > 0.85) corners++;
  }
  return corners >= 2 ? 'lightning' : corners === 1 ? 'frost' : 'spark';
}
