import test from 'node:test';
import assert from 'node:assert/strict';
import { Duelist, Bot, RULES, SPELLS, cleanState } from '../public/js/duelist.js';
import { readRune } from '../public/js/runes.js';

/** Двоє гравців із затримкою мережі; час іде вручну. */
function arena(lag = 120) {
  const log = [[], []];
  const p = [0, 1].map((k) => new Duelist('P' + k, (t, e) => log[k].push([t, e])));
  let now = 1000;
  const wire = [[], []];
  const run = (ms) => {
    for (const end = now + ms; now < end;) {
      now += 16;
      p.forEach((d, k) => {
        wire[1 - k].push([now + lag, JSON.stringify(d.s)]);
        while (wire[k].length && wire[k][0][0] <= now) d.setPeer(cleanState(JSON.parse(wire[k].shift()[1])));
      });
      p.forEach((d) => d.tick(now));
    }
  };
  return { p, log, run, get now() { return now; } };
}
const begin = () => { const a = arena(); a.run(300); a.p[0].ready(); a.run(500); a.p[1].ready(); a.run(RULES.countMs + 400); return a; };

test('матч до двох перемог, рахунок однаковий на обох телефонах, реванш працює', () => {
  const a = begin();
  assert.deepEqual(a.p.map((d) => d.phase), ['fight', 'fight']);
  for (let i = 0; i < 2; i++) {
    for (let j = 0; j < 4; j++) { a.p[0].mana = 100; a.p[0].cast('fire', true, a.now); a.run(1400); }
    a.run(RULES.pauseMs + RULES.countMs);
  }
  assert.deepEqual(a.p.map((d) => d.phase), ['over', 'over']);
  assert.equal(a.p[0].final.mine, 2); assert.equal(a.p[1].final.theirs, 2);
  a.p[1].ready(); a.run(800);
  assert.equal(a.p[0].phase, 'over');
  a.p[0].ready(); a.run(RULES.countMs + 500);
  assert.deepEqual(a.p.map((d) => [d.phase, d.s.hp, d.s.losses]), [['fight', 100, 0], ['fight', 100, 0]]);
});
test('промах не ранить, влучання ранить один раз', () => {
  const a = begin();
  a.p[0].cast('spark', false, a.now); a.p[0].cast('spark', true, a.now); a.run(1500);
  assert.equal(a.p[1].s.hp, 100 - SPELLS.spark.dmg);
});
test('сховався, поки закляття летить: влучання немає', () => {
  const a = begin();
  a.p[0].cast('fire', true, a.now); a.run(500); a.p[0].sees = false; a.run(1500);
  assert.equal(a.p[1].s.hp, 100);
  assert.ok(a.log[0].some(([t]) => t === 'dodged')); assert.ok(a.log[1].some(([t]) => t === 'evaded'));
  a.p[0].sees = true; a.p[0].cast('fire', true, a.now); a.run(1500);
  assert.equal(a.p[1].s.hp, 70);
});
test('без підтвердження від нападника шкоди немає', () => {
  const a = begin();
  a.p[0].flying.push = () => 0;
  a.p[0].cast('spark', true, a.now); a.run(2000);
  assert.equal(a.p[1].s.hp, 100); assert.equal(a.p[1].incoming.length, 0);
});
test('щит блокує, вчасний щит відбиває половину шкоди', () => {
  const a = begin();
  a.p[0].cast('fire', true, a.now); a.run(400); a.p[1].shield(a.now); a.run(1500);
  assert.deepEqual([a.p[0].s.hp, a.p[1].s.hp], [100, 100]);
  a.run(3000);
  a.p[0].cast('fire', true, a.now); a.run(900); a.p[1].shield(a.now); a.run(1500);
  assert.deepEqual([a.p[0].s.hp, a.p[1].s.hp], [85, 100]);
});
test('крижаниця не дає чарувати', () => {
  const a = begin();
  a.p[0].cast('frost', true, a.now); a.run(900);
  assert.equal(a.p[1].cast('spark', true, a.now), 'frozen');
  a.run(2000);
  assert.equal(a.p[1].cast('spark', true, a.now), null);
});
test('одночасна загибель не ламає матч', () => {
  const a = begin();
  a.p[0].s.hp = a.p[1].s.hp = 5;
  a.p[0].cast('spark', true, a.now); a.p[1].cast('spark', true, a.now);
  a.run(RULES.pauseMs + RULES.countMs + 1200);
  assert.deepEqual(a.p.map((d) => [d.phase, d.s.losses, d.round]), [['fight', 1, 2], ['fight', 1, 2]]);
});
test('суперник зник і повернувся: можна почати знову', () => {
  const a = begin();
  a.p[0].setPeer(null);
  a.p[1] = Object.assign(a.p[1], new Duelist('P1'));
  a.run(600);
  a.p.forEach((d) => assert.notEqual(d.phase, 'fight'));
  a.p[1].ready(); a.run(400); a.p[0].waiting || a.p[0].ready(); a.run(RULES.countMs + 600);
  assert.deepEqual(a.p.map((d) => d.phase), ['fight', 'fight']);
});
test('привид доводить матч до кінця', () => {
  const me = new Duelist('Я'), bot = new Bot();
  let now = 0;
  const step = () => { now += 30; me.setPeer(cleanState(bot.step(me.s, now))); me.tick(now); };
  step(); me.ready();
  for (let i = 0; i < 20000 && me.phase !== 'over'; i++) step();
  assert.equal(me.phase, 'over'); assert.equal(me.final.theirs, 2);
});
test('сміття з мережі не проходить', () => {
  const s = cleanState({ hp: 'x', losses: 1e9, name: {}, casts: [{ i: 'a', t: 'constructor' }, null, { i: 'b', t: 'fire' }], res: 'no' });
  assert.equal(s.casts.length, 1); assert.equal(s.hp, 0); assert.equal(cleanState(null), null);
});

const path = (pts, n = 14, jit = 3) => pts.slice(1).flatMap((b, i) => Array.from({ length: n }, (_, k) => {
  const a = pts[i], t = k / (n - 1);
  return { x: a[0] + (b[0] - a[0]) * t + (Math.random() - 0.5) * jit * 2, y: a[1] + (b[1] - a[1]) * t + (Math.random() - 0.5) * jit * 2 };
}));
test('руни', () => {
  const circle = (from, turn) => Array.from({ length: 30 }, (_, i) => { const a = from + (turn * i) / 29; return { x: 100 + 60 * Math.cos(a), y: 100 + 50 * Math.sin(a) }; });
  for (let i = 0; i < 200; i++) {
    assert.equal(readRune(path([[0, 0], [100, 0], [0, 90], [100, 90]])), 'lightning');
    assert.equal(readRune(path([[60, 0], [10, 60], [70, 60], [20, 130]])), 'lightning');
    assert.equal(readRune(path([[0, 90], [50, 0], [100, 90]])), 'frost');
    assert.equal(readRune(path([[0, 0], [50, 90], [100, 0]])), 'frost');
    assert.equal(readRune(path([[0, 0], [100, 20]])), 'spark');
    assert.equal(readRune(circle(Math.random() * 6, (i % 2 ? 1 : -1) * (5.7 + Math.random() * 1.2))), 'fire');
  }
  assert.equal(readRune([{ x: 1, y: 1 }]), 'spark');
});
