// Екран, дотики, камера й ігровий цикл. Правила лежать у duelist.js, малювання у fx.js.
import { Duelist, Bot, SPELLS, RULES, VERSION, cleanState } from './duelist.js';
import { readRune } from './runes.js';
import { connect } from './net.js';
import { Vision, Phantom } from './vision.js';
import { FX } from './fx.js';
import { play, unlock } from './audio.js';
import qrcode from '../vendor/qrcode.mjs';

const $ = (s) => document.querySelector(s);
const fx = new FX($('#view')), video = $('#cam');
const store = {
  get(k) { try { return localStorage.getItem('duel-run.' + k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem('duel-run.' + k, v); } catch { /* приватний режим */ } },
};
let netReady = connect();
const phantom = new Phantom();
const inClaude = !!window.claude?.use;
const HOME = inClaude ? 'https://dimnight-d.github.io/duel-run/' : location.href.split('#')[0];
const inviteLink = (code) => (inClaude ? HOME : `${HOME}#${code}`);
const CODE = /^[A-Z0-9]{6}$/;
let eyeText = '';
const vision = new Vision(video, (status, p) => {
  eyeText = { loading: `Око мага прокидається: ${Math.round((p ?? 0) * 100)}%`, ready: 'Око мага бачить людей у кадрі',
    error: 'Не вдалося завантажити розпізнавання. Перевір інтернет і перезавантаж сторінку.' }[status] ?? '';
  if (game) panel();
});

let game = null;      // { mode, code, net, bot, foeId, lostAt }
let me = null;
let rune = null;      // { id, points }
let lockedAt = -1e9, hurtA = 0, phantomHurt = 0, casting = null, foeBox = null, sent = '';

// ---------- меню ----------
const makeCode = () => Array.from({ length: 6 }, () => 'ABCDEFGHJKLMNPRSTUVWXYZ23456789'[Math.floor(Math.random() * 31)]).join('');
$('#name').value = store.get('name') ?? '';
$('#code').value = store.get('join') ?? '';
$('#name').oninput = (e) => store.set('name', e.target.value);
$('#code').oninput = (e) => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); store.set('join', e.target.value); };
$('#code').onkeydown = (e) => { if (e.key === 'Enter') $('#join').click(); };
let invited = '';
/** Посилання-запрошення має вигляд …/#КОД: гість бачить лише одну кнопку. */
function readInvite() {
  const code = location.hash.slice(1).toUpperCase();
  invited = CODE.test(code) ? code : '';
  $('#menu').classList.toggle('invited', !!invited);
}
readInvite();
addEventListener('hashchange', () => { if (!game) readInvite(); });
const note = (t) => { $('#note').textContent = t; };

/** Повертає '' або назву помилки. */
async function openCamera() {
  if (video.srcObject?.active) return '';
  if (!navigator.mediaDevices?.getUserMedia) return 'NoCameraAPI';
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: false,
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } } });
    if (!game) { stream.getTracks().forEach((t) => t.stop()); return 'closed'; }
    video.srcObject = stream;
    video.play().catch((e) => console.warn('video', e.name));   // не чекаємо: Safari може не відповісти
    document.body.classList.add('camera');
    return '';
  } catch (e) { console.warn('camera', e.name); return e.name || 'Error'; }
}
const within = (promise, ms) => Promise.race([promise, new Promise((ok) => setTimeout(ok, ms, null))]);

/** Одразу відкриваємо залу: кожен крок підключення видно на панелі. */
function enter(mode, code, host = false, stage = 'camera') {
  unlock();
  note('');
  game = { mode, code, host, net: null, foeId: null, lostAt: 0, bot: mode === 'train' ? new Bot() : null, stage };
  me = new Duelist($('#name').value.trim() || 'Чарівник', onEvent);
  sent = '';
  phantom.reset();
  document.body.dataset.screen = 'game';
  if (stage === 'camera') begin(); else panel();
}
async function begin() {
  const g = game, setStage = (s, err = '') => { if (game === g) { g.stage = s; g.err = err; g.since = performance.now(); panel(); } };
  setStage('camera');
  // claude.ai після дозволу на камеру перезавантажує сторінку, тому запам'ятовуємо, куди йшли.
  store.set('pending', JSON.stringify({ mode: g.mode, code: g.code, host: g.host, t: Date.now() }));
  // Safari питає про рух лише одразу після дотику, тому запит іде до камери.
  if (g.mode === 'train') window.DeviceOrientationEvent?.requestPermission?.().catch(() => {});
  const bad = await openCamera();
  if (game !== g) return;
  if (!bad) store.set('pending', '');
  if (g.mode === 'train') { if (g.stage === 'camera') setStage('on'); return; }
  if (bad) { setStage('cameraFail', bad); return; }
  navigator.wakeLock?.request('screen').catch(() => {});
  vision.start();
  setStage('net');
  const net = await within(netReady, 20000);
  if (game !== g) return;
  if (!net) { netReady = connect(); setStage('netFail'); return; }
  g.net = net;
  sent = '';
  net.join(g.code, onPeers, (e) => {
    if (net.kind !== 'server') { net.leave(); g.net = null; netReady = connect(); setStage('netFail', e?.code); }
    else tip("Зв'язок втрачено. Перевір Wi-Fi.", 6000);
  }, g.host);
  setStage('on');
}
function exit() {
  game?.net?.leave();
  store.set('pending', '');
  game = me = rune = null;
  fx.clearFight();
  $('#frost').style.opacity = 0;
  video.srcObject?.getTracks().forEach((t) => t.stop());
  video.srcObject = null;
  document.body.classList.remove('camera');
  document.body.dataset.screen = 'menu';
}
$('#create').onclick = () => {
  const code = store.get('host') || makeCode();
  store.set('host', code);
  enter('duel', code, true);
};
$('#accept').onclick = () => enter('duel', invited);
$('#havecode').onclick = () => { $('#menu').classList.add('typing'); $('#code').focus(); };
$('#join').onclick = () => {
  const code = $('#code').value;
  if (!CODE.test(code)) { note('Введи код із 6 символів, який бачить суперник.'); $('#code').focus(); return; }
  enter('duel', code);
};
$('#train').onclick = () => enter('train');
$('#exit').onclick = exit;
$('#go').onclick = () => {
  unlock();
  if (game.stage === 'on') me.ready();
  else if (game.stage === 'camera') game.stage = 'on';      // тренування без камери
  else { begin(); return; }
  panel();
};
$('#copy').onclick = async () => {
  const link = game.stage === 'on' ? inviteLink(game.code) : game.mode === 'duel' && !game.host ? inviteLink(game.code) : HOME;
  try { await navigator.clipboard.writeText(link); $('#copy').textContent = game.stage === 'on' ? 'Скопійовано' : 'Скопійовано. Встав у Safari'; }
  catch { $('#copy').textContent = link; }
};
$('#send').onclick = async () => {
  try { await navigator.share({ title: 'Дуель рун', text: 'Викликаю тебе на дуель рун!', url: inviteLink(game.code) }); }
  catch (e) { if (e.name !== 'AbortError') $('#copy').click(); }
};
function drawQR(text) {
  const el = $('#qr');
  if (el.dataset.text === text) return;
  const q = qrcode(0, 'M');
  q.addData(text); q.make();
  const n = q.getModuleCount();
  let d = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`;
  el.innerHTML = `<svg viewBox="-3 -3 ${n + 6} ${n + 6}" shape-rendering="crispEdges"><path fill="#1c1a12" stroke="none" d="${d}"/></svg>`;
  el.dataset.text = text;
}

// ---------- суперник ----------
function onPeers(peers) {
  if (!game?.net) return;
  const free = peers.filter((p) => !p.state?.op || p.state.op === game.net.id);
  const foe = peers.find((p) => p.id === game.foeId) ?? free[0];
  game.full = !foe && peers.length > 0;
  if (!foe) { if (game.foeId && !game.lostAt) game.lostAt = performance.now(); panel(); return; }
  if (foe.id !== game.foeId) {
    me.setPeer(null);
    game.foeId = foe.id;
    tip(`${cleanState(foe.state).name} у залі`, 2500);
  }
  game.lostAt = 0;
  me.setPeer(cleanState(foe.state));
  panel();
}

// ---------- панель очікування та результату ----------
function panel() {
  const el = $('#panel'), idle = me.phase === 'idle', over = me.phase === 'over', foe = me.peer;
  el.classList.toggle('show', idle || over);
  if (!idle && !over) return;
  const set = (s, t) => { const n = el.querySelector(s); if (n.textContent !== t) n.textContent = t; };
  const go = $('#go');
  if (over) {
    const { mine, theirs, name } = me.final;
    set('h2', mine === theirs ? 'Нічия' : mine > theirs ? 'Перемога!' : 'Поразка');
    set('.score', `${mine} : ${theirs}`); set('.code', '');
    set('.text', foe && foe.m > me.s.m ? `${foe.name} хоче реванш` : mine > theirs ? `${name} складає паличку` : mine < theirs ? `${name} святкує` : '');
    set('#go', 'Реванш'); go.disabled = false; go.hidden = false;
    return;
  }
  const train = game.mode === 'train', ready = train || vision.status === 'ready';
  const calling = game.stage === 'on' && !train && !foe && !over && game.host && game.net?.online?.() !== false;
  $('#qr').hidden = $('#send').hidden = !calling || inClaude;
  $('#copy').hidden = !(calling && !inClaude) && game.stage !== 'cameraFail';
  if (calling && !inClaude) drawQR(inviteLink(game.code));
  if (game.stage !== 'on') {
    const slow = performance.now() - (game.since ?? 0) > 7000;
    const [h, t, b] = {
      camera: ['Камера', slow ? 'Телефон досі не відповів. Якщо запиту на камеру немає, відкрий посилання прямо в Safari.' : 'Дозволь доступ до камери, щоб побачити кімнату.', train ? 'Грати без камери' : ''],
      resume: ['Майже готово', "Торкнися, щоб увімкнути камеру й продовжити.", 'Продовжити'],
      cameraFail: ['Камера закрита', inClaude
        ? 'У застосунку Claude камера не працює. Відкрий посилання в Safari й натисни «Дозволити», коли він спитає про камеру.'
        : 'Дозволь камеру й спробуй ще раз. Якщо гра відкрилася всередині месенджера, скопіюй посилання та встав його в Safari.', 'Спробувати ще раз'],
      net: ["Зв'язок", "Шукаю зв'язок для двох гравців…", ''],
      netFail: ["Немає зв'язку", inClaude ? 'Увійди в claude.ai у цьому ж браузері та спробуй ще раз. Гість має бути запрошений через Share.'
        : "Перевір, що телефон у Wi-Fi та має інтернет, і спробуй ще раз.", 'Спробувати ще раз'],
    }[game.stage];
    set('.score', ''); set('.code', ''); set('h2', h); set('.text', t); set('#go', b);
    go.hidden = !b; go.disabled = false;
    $('#eye').hidden = !game.err; if (game.err) set('#eye', `Код помилки: ${game.err}`);
    return;
  }
  set('.score', '');
  set('h2', train ? 'Тренування' : 'Дуель');
  set('.code', train || foe || !game.host ? '' : game.code);
  set('.text', train ? 'Привид ширяє кімнатою. Наведи на нього центр екрана, малюй руни й закривайся щитом.'
    : game.full ? 'У цій дуелі вже двоє. Створи свою.'
    : !foe && game.net?.online?.() === false ? "З'єднуюся із залою…"
    : !foe && !game.host ? 'Чекаю на того, хто тебе викликав. Його гра має бути відкрита, а телефони в одному Wi-Fi.'
    : !foe && inClaude ? 'Скажи цей код суперникові. Він відкриває те саме посилання й вводить код.'
    : !foe ? 'Хай суперник наведе камеру на QR або відкриє посилання. Обидва телефони мають бути в одному Wi-Fi.'
    : foe.v !== VERSION ? 'У вас різні версії гри. Оновіть сторінку на обох телефонах.'
    : me.waiting ? `Чекаємо, поки ${foe.name} натисне «Готовий»` : foe.m > me.s.m ? `${foe.name} чекає на тебе` : `Навпроти тебе ${foe.name}. Розійдіться на 2–4 метри.`);
  go.hidden = !train && !foe;
  go.disabled = me.waiting || !ready || (!!foe && foe.v !== VERSION);
  set('#go', me.waiting ? 'Чекаємо…' : ready ? 'Готовий' : 'Завантаження…');
  $('#eye').hidden = train;
  set('#eye', eyeText);
}

// ---------- повідомлення ----------
function big(t) { const b = $('#big'); b.textContent = t; b.classList.remove('show'); void b.offsetWidth; b.classList.add('show'); }
let tipTimer;
function tip(t, ms = 1300) { const e = $('#tip'); e.textContent = t; e.classList.add('show'); clearTimeout(tipTimer); tipTimer = setTimeout(() => e.classList.remove('show'), ms); }

const center = () => ({ x: fx.W / 2, y: fx.H / 2 });
const mid = (b) => ({ x: b.x + b.w / 2, y: b.y + b.h * 0.42 });

function onEvent(type, e) {
  if (type === 'count') { fx.clearFight(); game.shown = 0; big(`Раунд ${e.round}`); }
  else if (type === 'fight') { big('Чаруй!'); play('go'); }
  else if (type === 'incoming') {
    fx.shoot(e.t, game.wandAt ?? (foeBox ? mid(foeBox) : { x: fx.W * (0.2 + Math.random() * 0.6), y: fx.H * 0.1 }),
      e.h ? { x: fx.W / 2, y: fx.H * 0.62 } : { x: Math.random() < 0.5 ? -60 : fx.W + 60, y: fx.H * 0.3 }, false, e.h);
    play(e.t);
  } else if (type === 'landed') {
    const c = center();
    if (e.o === 'hit') {
      hurtA = Math.min(1, 0.45 + SPELLS[e.t].dmg / 45);
      play('hurt');
      fx.spray(c.x, fx.H * 0.62, SPELLS[e.t].color, 26, 420, 14);
      if (e.t === 'frost') tip('Паличка замерзла', 1700);
    } else {
      play('block');
      fx.spray(c.x, c.y, '#8ff0e0', 34, 480, 11);
      tip(e.o === 'reflect' ? 'Відбито назад!' : 'Щит витримав');
    }
  } else if (type === 'dodged') {
    const c = center();
    fx.say('Сховався', c.x, c.y - fx.S * 0.08, '#efe4c8'); play('fizzle');
  } else if (type === 'evaded') tip('Стіна врятувала');
  else if (type === 'result') {
    const p = foeBox ? mid(foeBox) : center();
    if (e.o === 'hit') { fx.say('−' + SPELLS[e.t].dmg, p.x, p.y, SPELLS[e.t].color); play('good'); phantomHurt = 1; }
    else {
      fx.say(e.o === 'reflect' ? 'Відбито!' : 'Щит!', p.x, p.y, '#8ff0e0'); play('block');
      if (e.o === 'reflect' && me.phase !== 'over') hurtA = 0.6;
    }
  } else if (type === 'shield') play('shield');
  else if (type === 'roundEnd') {
    rune = null; me.s.ch = false;
    const mine = e.lost, both = mine && me.peer.losses + me.s.losses > me.round + 1;
    big(both ? 'Обоє впали' : mine ? 'Тебе збито' : 'Раунд твій');
    play(mine ? 'lose' : 'win');
  } else if (type === 'over') play(e.mine > e.theirs ? 'win' : 'lose');
  else if (type === 'interrupted') tip('Дуель перервано', 2500);
  panel();
}

// ---------- руни та щит ----------
const canvas = $('#view');
canvas.addEventListener('pointerdown', (e) => {
  if (!me || me.phase !== 'fight' || rune) return;
  unlock();
  try { canvas.setPointerCapture(e.pointerId); } catch { /* штучна подія */ }
  rune = { id: e.pointerId, points: [{ x: e.clientX, y: e.clientY }] };
  me.s.ch = true;
});
canvas.addEventListener('pointermove', (e) => {
  if (rune?.id !== e.pointerId) return;
  const l = rune.points.at(-1);
  if (Math.hypot(e.clientX - l.x, e.clientY - l.y) > 3 && rune.points.length < 400) rune.points.push({ x: e.clientX, y: e.clientY });
});
canvas.addEventListener('pointerup', (e) => {
  if (rune?.id !== e.pointerId) return;
  const type = readRune(rune.points), from = rune.points.at(-1), now = performance.now();
  rune = null; me.s.ch = false;
  const hit = now - lockedAt < 200;
  const no = me.cast(type, hit, now);
  if (no === 'phase') return;
  if (no) { play('fizzle'); tip(no === 'mana' ? `${SPELLS[type].name}: бракує мани` : 'Паличка замерзла'); return; }
  casting = { color: SPELLS[type].color, until: now + 350 };
  const c = center();
  fx.shoot(type, from, hit && foeBox ? mid(foeBox) : c, true, hit);
  play(type);
  if (type !== 'spark') tip(SPELLS[type].name + (hit ? '' : ': повз'));
});
canvas.addEventListener('pointercancel', (e) => { if (rune?.id === e.pointerId) { rune = null; me.s.ch = false; } });
$('#shield').addEventListener('pointerdown', (e) => {
  e.preventDefault(); unlock();
  if (me?.shield(performance.now()) === 'mana') { play('fizzle'); tip('Щит: бракує мани'); }
});
addEventListener('keydown', (e) => { if (e.code === 'Space' && me && e.target.tagName !== 'BUTTON') me.shield(performance.now()); });
for (const t of ['gesturestart', 'contextmenu', 'dblclick']) document.addEventListener(t, (e) => e.preventDefault());
document.addEventListener('touchmove', (e) => { if (game && !e.target.closest?.('#panel')) e.preventDefault(); }, { passive: false });
document.addEventListener('visibilitychange', () => {
  if (document.hidden || !game) return;
  video.play().catch(() => {});
  navigator.wakeLock?.request('screen').catch(() => {});
});
addEventListener('pagehide', () => game?.net?.leave());

// ---------- HUD ----------
const GLYPH = { spark: '<circle cx="17" cy="15" r="3" fill="currentColor"/>', lightning: '<path d="M8 6h18L8 24h18"/>', fire: '<circle cx="17" cy="15" r="10"/>', frost: '<path d="M7 24L17 6l10 18"/>' };
$('#book').innerHTML = Object.entries(SPELLS).map(([k, s]) => `<span data-k="${k}" style="color:${s.color}"><svg viewBox="0 0 34 30">${GLYPH[k]}</svg>${s.short}</span>`).join('');
const spans = [...document.querySelectorAll('#book span')];
const mages = [$('#me'), $('#foe')].map((el) => {
  const pips = el.querySelector('.pips');
  for (let i = 0; i < RULES.wins; i++) pips.append(document.createElement('i'));
  return { el, name: el.querySelector('b'), bar: el.querySelector('u'), pips: [...pips.children] };
});
const cool = $('.cool');
function hud(now) {
  const { s, peer } = me;
  [[s, peer?.losses ?? 0], [peer, s.losses]].forEach(([d, wins], i) => {
    const m = mages[i], name = d?.name ?? '';
    m.el.style.visibility = d ? '' : 'hidden';
    if (!d) return;
    if (m.name.textContent !== name) m.name.textContent = name;
    m.bar.style.transform = `scaleX(${d.hp / RULES.hp})`;
    m.pips.forEach((p, k) => p.classList.toggle('on', k < wins));
  });
  $('#mana u').style.transform = `scaleX(${me.mana / RULES.mana})`;
  spans.forEach((e) => e.classList.toggle('poor', me.mana < SPELLS[e.dataset.k].mana || s.fz));
  const left = Math.max(0, me.shieldReady - now) / RULES.shieldCooldown;
  cool.style.strokeDashoffset = left * 100;
  $('#shield').classList.toggle('off', left > 0 || me.mana < RULES.shieldMana);
  $('#frost').style.opacity = s.fz ? 1 : 0;
  document.body.classList.toggle('calm', me.phase === 'idle' || me.phase === 'over');
  hurtA = Math.max(0, hurtA - fx.dt * 1.5);
  $('#hurt').style.opacity = me.phase === 'pause' && s.hp === 0 ? 0.85 : hurtA;
}

// ---------- цикл ----------
function step(now) {
  fx.begin(now);
  if (!game) { fx.hall(now, true); return; }
  const train = game.mode === 'train', { W, H, S } = fx;
  if (game.bot) me.setPeer(cleanState(game.bot.step(me.s, now)));
  if (game.lostAt && now - game.lostAt > 3000) {
    game.lostAt = 0; game.foeId = null;
    if (me.phase !== 'over') { me.setPeer(null); tip('Суперник вийшов із зали', 3000); } else me.peer = null;
    panel();
  }
  me.sees = train ? !!foeBox : vision.visible;
  me.tick(now);
  if (game.net) {
    const out = JSON.stringify({ ...me.s, op: game.foeId });
    if (out !== sent) { sent = out; game.net.publish(JSON.parse(out)); }
  }
  if (me.phase === 'count') {
    const n = Math.ceil((me.until - now) / 1000);
    if (n !== game.shown && me.until - now < 2000) { big(n); play('tick'); }
    game.shown = n;
  }

  if (!train) vision.update(now);
  if (!document.body.classList.contains('camera') || !fx.camera(video)) fx.hall(now);
  foeBox = train ? (me.phase === 'idle' || me.phase === 'over' ? null : phantom.box(W, H, now)) : vision.screenBox(W, H);
  game.wandAt = null;
  let locked = false;
  if (foeBox) {
    phantomHurt = Math.max(0, phantomHurt - fx.dt * 3);
    if (train) game.wandAt = fx.phantom(foeBox, now, phantomHurt > 0.3);
    if (me.peer) fx.foe(foeBox, me.peer, now);
    const pad = S * 0.03;
    locked = !train ? vision.locked : Math.abs(W / 2 - foeBox.x - foeBox.w / 2) < foeBox.w * 0.42 + pad && Math.abs(H / 2 - foeBox.y - foeBox.h / 2) < foeBox.h * 0.5 + pad;
    if (locked) lockedAt = now;
  }
  const live = me.phase === 'fight' || me.phase === 'count';
  if (live) fx.aim(locked, now);
  if (rune) fx.trail(rune.points);
  if (me.phase !== 'idle' && me.phase !== 'over') fx.wand(rune?.points.at(-1), now, { frozen: me.s.fz, color: casting && now < casting.until ? casting.color : null });
  fx.flights(foeBox && mid(foeBox));
  if (me.s.sh) { fx.g.globalCompositeOperation = 'lighter'; fx.ring(W / 2, H / 2, W * 0.47, H * 0.46, now, '#8ff0e0', 0.85); fx.g.globalCompositeOperation = 'source-over'; }
  hud(now);
}
setInterval(() => { if (game) panel(); }, 1000);
try {
  const p = JSON.parse(store.get('pending') || 'null');
  if (p && Date.now() - p.t < 180000 && ['duel', 'train'].includes(p.mode) && (!invited || p.code === invited)) enter(p.mode, p.code, !!p.host, 'resume');
} catch { /* нема чого продовжувати */ }
let failed = 0;
(function loop(now) {
  try { step(now); } catch (e) { if (failed++ < 5) console.error(e); }
  requestAnimationFrame(loop);
})(performance.now());

window.duelRun = { get me() { return me; }, get game() { return game; }, get box() { return foeBox; }, vision, phantom };   // для тестів і консолі
