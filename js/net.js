// Зв'язок двох телефонів. Усі варіанти роблять одне: показують суперникові мій останній стан.
//   ClaudeNet  – гра відкрита як артефакт claude.ai (можливість `room`)
//   PeerNet    – гра відкрита за звичайним посиланням: телефони з'єднуються напряму (WebRTC), без акаунтів
//   ServerNet  – гра відкрита з твого MacBook (server.mjs)

class ClaudeNet {
  constructor(room) { this.room = room; this.kind = 'claude'; }
  online() { return this.room.connected(); }
  join(code, onPeers, onError) {
    this.code = code;
    this.off = this.room.onPeers(({ peers }) => {
      this.id = peers.find((p) => p.sameTab)?.peer;
      onPeers(peers.filter((p) => !p.sameTab && p.kind === 'viewer' && p.presence.g?.code === code)
        .map((p) => ({ id: p.peer, state: p.presence.g })));
    }, onError);
  }
  publish(state) { this.room.presence({ g: { ...state, code: this.code } }).catch(() => {}); }
  leave() { this.off?.(); this.room.presence({ g: null }).catch(() => {}); }
}

class ServerNet {
  constructor() { this.kind = 'server'; this.id = Math.random().toString(36).slice(2, 12); }
  join(code, onPeers, onError) {
    const me = this.me = { code, live: true };
    this.pending = null;
    (async () => {
      let v = -1, fails = 0;
      while (me.live) {
        try {
          const r = await fetch(`api/wait?room=${code}&id=${this.id}&v=${v}`, { cache: 'no-store' });
          if (!r.ok) throw new Error(r.status);
          const d = await r.json();
          if (!me.live) return;
          v = d.v; fails = 0;
          onPeers(d.peers);
        } catch {
          if (++fails === 4) onError?.();
          await new Promise((ok) => setTimeout(ok, Math.min(3000, 300 * fails)));
        }
      }
    })();
  }
  async publish(state) {
    this.pending = state;
    if (this.sending) return;
    this.sending = true;
    while (this.pending && this.me.live) {
      const body = JSON.stringify({ room: this.me.code, id: this.id, state: this.pending });
      this.pending = null;
      try { await fetch('api/state', { method: 'POST', headers: { 'content-type': 'application/json' }, body }); }
      catch { this.pending ??= state; await new Promise((ok) => setTimeout(ok, 400)); }
    }
    this.sending = false;
  }
  leave() {
    if (!this.me) return;
    this.me.live = false;
    fetch('api/state', { method: 'POST', headers: { 'content-type': 'application/json' }, keepalive: true,
      body: JSON.stringify({ room: this.me.code, id: this.id, state: null }) }).catch(() => {});
  }
}

/**
 * Той, хто кличе, займає на сервері знайомств PeerJS ім'я з коду дуелі; гість стукає на це ім'я.
 * Сервер лише знайомить телефони, далі стан гри йде між ними напряму.
 */
class PeerNet {
  constructor(Peer) { this.Peer = Peer; this.kind = 'peer'; this.links = new Map(); }
  join(code, onPeers, onError, host) {
    this.live = true;
    this.onPeers = onPeers;
    this.onError = onError;
    this.host = host;
    this.address = 'dueling-runes-' + code.toLowerCase();
    this.lastOk = performance.now();
    this.open();
    this.timer = setInterval(() => this.watch(), 1000);
  }
  open() {
    this.peer?.destroy();
    this.guestId ??= 'g' + Math.random().toString(36).slice(2, 12);
    const peer = this.peer = new this.Peer(this.host ? this.address : `${this.address}-${this.guestId}`, { debug: 0, ...window.duelPeerOptions });
    this.id = peer.id ?? (this.host ? this.address : `${this.address}-${this.guestId}`);
    this.openedAt = performance.now();
    peer.on('open', () => { this.ok = true; this.lastOk = performance.now(); if (!this.host) this.call(); });
    peer.on('connection', (c) => this.link(c));
    peer.on('disconnected', () => { this.ok = false; });
    peer.on('error', (e) => {
      if (peer !== this.peer) return;
      this.error = e.type;
      if (e.type === 'browser-incompatible') this.fail();
      if (e.type === 'peer-unavailable') { this.calling?.close(); this.calling = null; }   // той, хто кличе, ще не відкрив гру
    });
  }
  call() {
    this.calling?.close();
    this.calledAt = performance.now();
    this.calling = this.peer.connect(this.address, { reliable: true, serialization: 'json' });
    if (this.calling) this.link(this.calling);
  }
  link(c) {
    c.on('open', () => {
      this.links.get(c.peer)?.c.close();
      this.links.set(c.peer, { c, state: null, seen: performance.now() });
      if (this.last) c.send(this.last);
    });
    c.on('data', (d) => {
      const l = this.links.get(c.peer);
      if (l?.c !== c) return;
      l.seen = performance.now();
      if (d && typeof d === 'object') { l.state = d; this.tell(); }
    });
    c.on('close', () => this.drop(c));
    c.on('error', () => this.drop(c));
  }
  drop(c) { if (this.links.get(c.peer)?.c === c) { this.links.delete(c.peer); this.tell(); } }
  tell() { if (this.live) this.onPeers([...this.links].filter(([, l]) => l.state).map(([id, l]) => ({ id, state: l.state }))); }
  watch() {
    const now = performance.now(), slept = now - (this.watched ?? now) > 4000;
    this.watched = now;
    if (slept) {                     // телефон був у фоні, наприклад надсилав запрошення: з'єднання могло тихо зникнути
      this.lastOk = now;
      for (const l of this.links.values()) l.seen = now;
      if (!this.links.size) { this.ok = false; this.open(); return; }
    }
    for (const l of [...this.links.values()]) {
      if (now - l.seen > 6000) { l.c.close(); this.drop(l.c); }
      else if (this.last && l.c.open) l.c.send(this.last);      // пульс, щоб помітити зниклого
    }
    if (this.links.size || this.ok) this.lastOk = now;
    if (!this.ok && !this.links.size && now - this.openedAt > 3500) this.open();    // сервер не відповів або телефон засинав
    else if (this.ok && !this.host && !this.links.size && now - this.calledAt > 5000) this.call();
    if (now - this.lastOk > 25000) this.fail();
  }
  fail() { const { onError, error } = this; this.leave(); onError?.({ code: error ?? 'timeout' }); }
  online() { return !!this.ok || this.links.size > 0; }
  publish(state) { this.last = state; for (const l of this.links.values()) if (l.c.open) l.c.send(state); }
  leave() {
    this.live = this.ok = false;
    clearInterval(this.timer);
    this.links.clear();
    this.peer?.destroy();
    this.peer = null;
  }
}

function loadScript(src) {
  return new Promise((ok, no) => document.head.append(Object.assign(document.createElement('script'), { src, onload: ok, onerror: no })));
}

export async function connect() {
  if (window.claude?.use) {
    const room = await window.claude.use('room').catch(() => null);
    return room ? new ClaudeNet(room) : null;
  }
  try {
    const r = await fetch('api/hello', { cache: 'no-store' });
    if (r.ok && (await r.json()).game === 'duel-run') return new ServerNet();
  } catch { /* звичайний хостинг */ }
  try {
    if (!window.Peer) await loadScript(new URL('../vendor/peerjs.min.js', import.meta.url).href);
    return new PeerNet(window.Peer);
  } catch { return null; }
}
