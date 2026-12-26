// Правила дуелі без жодного DOM: цей самий клас керує і гравцем, і тренувальним привидом.
// Влучання вирішується двічі: під час кидка (ціль у прицілі) і коли закляття долітає (ціль досі видно, не сховалася).
// Кожен телефон публікує свій стан `s`, а суперник його читає. Шкоду завжди рахує той, у кого влучили.

export const SPELLS = {
  spark:     { name: 'Іскра', short: 'Іскра',     rune: 'дотик',  dmg: 7,  mana: 9,  flight: 380, color: '#ffd9a0' },
  lightning: { name: 'Громовиця', short: 'Грім',  rune: 'зигзаг', dmg: 21, mana: 34, flight: 300, color: '#a9e4ff' },
  fire:      { name: 'Вогнекрут', short: 'Вогонь',  rune: 'коло',   dmg: 30, mana: 45, flight: 950, color: '#ff7a3c' },
  frost:     { name: 'Крижаниця', short: 'Лід',  rune: 'кут',    dmg: 11, mana: 30, flight: 620, color: '#8ff0e0', freeze: 1800 },
};
export const VERSION = 2;
export const RULES = {
  hp: 100, mana: 100, regen: 15, wins: 2,
  shieldMs: 1500, shieldCooldown: 4000, shieldMana: 18, reflectMs: 420,
  confirmMs: 700,          // скільки чекаємо, чи нападник ще бачить ціль
  countMs: 3000, pauseMs: 2600,
};

const num = (v, lo, hi) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : lo);

/** Стан суперника приходить мережею, тому беремо з нього лише те, що очікуємо. */
export function cleanState(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const list = (a) => (Array.isArray(a) ? a.slice(-8).filter((x) => x && typeof x.i === 'string' && x.i.length < 24) : []);
  return {
    name: String(raw.name ?? '').slice(0, 14) || 'Суперник',
    v: num(raw.v, 0, 99) | 0,
    m: num(raw.m, 0, 1e6) | 0,
    losses: num(raw.losses, 0, 9) | 0,
    hp: num(raw.hp, 0, RULES.hp),
    sh: !!raw.sh, fz: !!raw.fz, ch: !!raw.ch,
    casts: list(raw.casts).filter((c) => Object.hasOwn(SPELLS, c.t))
      .map((c) => ({ i: c.i, t: c.t, h: !!c.h, k: c.k === 1 || c.k === 0 ? c.k : undefined, r: num(c.r, 0, 99) | 0, m: num(c.m, 0, 1e6) | 0 })),
    res: list(raw.res).filter((r) => ['hit', 'block', 'reflect'].includes(r.o))
      .map((r) => ({ i: r.i, o: r.o })),
  };
}

export class Duelist {
  constructor(name, emit = () => {}) {
    this.emit = emit;
    this.s = { v: VERSION, name, m: 0, losses: 0, hp: RULES.hp, sh: false, fz: false, ch: false, casts: [], res: [] };
    this.idPrefix = Math.random().toString(36).slice(2, 7);
    this.n = 0;
    this.peer = null;
    this.sees = true;           // гра щокадру каже, чи видно суперника
    this.toIdle();
  }

  toIdle() {
    this.phase = 'idle';
    this.incoming = [];
    this.flying = [];
    this.mine = new Map();      // мої закляття, на які ще чекаємо відповідь
    this.mana = RULES.mana;
    this.shieldUntil = this.shieldAt = this.shieldReady = this.frozenUntil = 0;
    this.s.sh = this.s.fz = this.s.ch = false;
  }

  /** Новий суперник (або його немає): усе спочатку. */
  setPeer(state) {
    if (!state) {
      this.peer = null;
      if (this.phase !== 'idle') this.toIdle();
      this.s.m = 0;
      return;
    }
    if (!this.peer) this.seen = new Set([...state.casts, ...state.res].map((x) => x.i));
    this.peer = state;
  }

  ready() {
    this.toIdle();
    Object.assign(this.s, { m: Math.max(this.s.m + 1, this.peer?.m ?? 0), losses: 0, hp: RULES.hp });
  }

  get waiting() { return this.phase === 'idle' && this.s.m > 0; }

  startRound(now) {
    this.toIdle();
    this.s.hp = RULES.hp;
    this.round = this.s.losses + this.peer.losses;
    this.phase = 'count';
    this.until = now + RULES.countMs;
    this.emit('count', { round: this.round + 1 });
  }

  /** Повертає null, якщо все гаразд, або причину відмови. */
  cast(type, hit, now) {
    const sp = SPELLS[type];
    if (this.phase !== 'fight') return 'phase';
    if (now < this.frozenUntil) return 'frozen';
    if (this.mana < sp.mana) return 'mana';
    this.mana -= sp.mana;
    const c = { i: this.idPrefix + (this.n++).toString(36), t: type, h: !!hit, r: this.round, m: this.s.m };
    this.s.casts = [...this.s.casts, c].slice(-8);
    if (hit) { this.mine.set(c.i, type); this.flying.push({ i: c.i, t: type, at: now + sp.flight }); }
    this.emit('cast', c);
    return null;
  }

  shield(now) {
    if (this.phase !== 'fight') return 'phase';
    if (now < this.shieldReady) return 'cooldown';
    if (this.mana < RULES.shieldMana) return 'mana';
    this.mana -= RULES.shieldMana;
    this.shieldAt = now;
    this.shieldUntil = now + RULES.shieldMs;
    this.shieldReady = now + RULES.shieldCooldown;
    this.emit('shield');
    return null;
  }

  hurt(dmg) {
    this.s.hp = Math.max(0, this.s.hp - dmg);
    if (this.s.hp === 0 && this.phase === 'fight') {
      this.s.losses++;
      this.lost = true;
    }
  }

  land(c, now) {
    const sp = SPELLS[c.t];
    let o = 'hit';
    if (now < this.shieldUntil) o = now - this.shieldAt < RULES.reflectMs ? 'reflect' : 'block';
    this.s.res = [...this.s.res, { i: c.i, o }].slice(-6);
    if (o === 'hit') {
      if (sp.freeze) this.frozenUntil = now + sp.freeze;
      this.hurt(sp.dmg);
    }
    this.emit('landed', { o, t: c.t });
  }

  tick(now) {
    const dt = Math.min(0.25, (now - (this.last ?? now)) / 1000);
    this.last = now;
    const { s, peer } = this;
    if (!peer) return;

    // Обидва на різних матчах: хтось перезайшов або вже натиснув реванш.
    if (['count', 'fight', 'pause'].includes(this.phase) && peer.m !== s.m) {
      this.toIdle();
      this.emit('interrupted');
      if (peer.m > s.m) s.m = 0;
    }
    if (this.waiting && peer.m === s.m) {
      this.lost = false;
      this.startRound(now);
    }

    for (const c of peer.casts) {
      if (this.seen.has(c.i)) continue;
      this.seen.add(c.i);
      if (c.m !== s.m || c.r !== this.round || !['count', 'fight'].includes(this.phase)) continue;
      const item = { ...c, at: now, landAt: now + SPELLS[c.t].flight };
      if (c.h) this.incoming.push(item);
      this.emit('incoming', item);
    }
    for (const r of peer.res) {
      if (this.seen.has(r.i)) continue;
      this.seen.add(r.i);
      const t = this.mine.get(r.i);
      if (!t) continue;
      this.mine.delete(r.i);
      if (r.o === 'reflect' && this.phase === 'fight') this.hurt(Math.ceil(SPELLS[t].dmg / 2));
      this.emit('result', { o: r.o, t });
    }

    // Мої закляття долетіли: чи ціль досі видно?
    for (const f of this.flying.filter((x) => now >= x.at)) {
      const k = this.sees ? 1 : 0;
      s.casts = s.casts.map((c) => (c.i === f.i ? { ...c, k } : c));
      if (!k) { this.mine.delete(f.i); this.emit('dodged', { t: f.t }); }
    }
    this.flying = this.flying.filter((x) => now < x.at);

    if (this.phase === 'count' && now >= this.until) {
      this.phase = 'fight';
      this.emit('fight');
    }
    if (this.phase === 'fight') {
      this.mana = Math.min(RULES.mana, this.mana + RULES.regen * dt);
      this.incoming = this.incoming.filter((x) => {
        const k = peer.casts.find((c) => c.i === x.i)?.k;
        if (k === 1 && now >= x.landAt - 80) { if (s.hp > 0) this.land(x, now); return false; }
        if (k === 0 || now > x.landAt + RULES.confirmMs) { this.emit('evaded', { t: x.t }); return false; }
        return true;
      });
      if (s.losses + peer.losses > this.round) {
        this.phase = 'pause';
        this.until = now + RULES.pauseMs;
        this.incoming = [];
        s.ch = false;
        this.emit('roundEnd', { lost: !!this.lost });
        this.lost = false;
      }
    }
    if (this.phase === 'pause' && now >= this.until) {
      if (Math.max(s.losses, peer.losses) >= RULES.wins) {
        this.phase = 'over';
        this.final = { mine: peer.losses, theirs: s.losses, name: peer.name };
        this.emit('over', this.final);
      } else this.startRound(now);
    }
    s.sh = this.phase === 'fight' && now < this.shieldUntil;
    s.fz = this.phase === 'fight' && now < this.frozenUntil;
  }
}

/** Тренувальний привид: той самий Duelist, але рішення приймає простий випадок. */
export class Bot {
  constructor() {
    this.d = new Duelist('Привид', (type, e) => {
      if (type === 'fight') this.next = this.now + 1400;
      if (type === 'incoming' && e.h && Math.random() < 0.33) {
        this.shieldAt = e.landAt - (Math.random() < 0.3 ? 200 : 600);
      }
    });
  }
  step(playerState, now) {
    const d = this.d;
    this.now = now;
    d.setPeer(cleanState(playerState));
    if (d.peer.m > d.s.m) d.ready();
    d.tick(now);
    if (d.phase === 'fight') {
      if (this.shieldAt && now >= this.shieldAt) { this.shieldAt = 0; d.shield(now); }
      d.s.ch = this.next - now < 700;
      if (now >= this.next) {
        const t = ['spark', 'spark', 'lightning', 'fire', 'fire', 'frost'][Math.floor(Math.random() * 6)];
        d.cast(t, Math.random() < 0.7, now);
        this.next = now + 1700 + Math.random() * 1700;
      }
    }
    return structuredClone(d.s);
  }
}
