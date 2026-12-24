/* CyberQuiz sync: keeps practice progress under a 5-digit code, so a phone and a computer share it.
   Only practice progress is stored: no names, no addresses, no passwords.

   POST /new                      -> { code, token }   a free code, chosen here
   POST /login { code }           -> { code, token }   connects another device
   POST /sync  { token, have, put } -> { docs, conflicts }
        have: { key: rev } what the device already holds; put: { key: { rev, doc } } what it changed
        docs: { key: { rev, doc } } everything newer than `have`; conflicts: keys changed elsewhere, to merge and send again
   POST /logout { token }
   POST /forget { token }         deletes the code and everything kept under it

   The code is only needed once per device. After that the device uses its own long random token,
   so the limit on wrong codes can be strict without disturbing devices that are already connected. */

const MIN = 60e3, HOUR = 60 * MIN, DAY = 24 * HOUR;
const LIMIT = { ipWrong: 5, allWrong: 200, ipNew: 5, codes: 1000, devices: 10, doc: 400e3, body: 3e6, syncPerMinute: 60 };
const KEY = /^(main|exams|[qc]-[a-z]{1,8})$/;

export default {
  fetch(request, env) {
    if (request.method === 'OPTIONS') return reply(204);
    if (request.method !== 'POST') return reply(405, { error: 'method' });
    return env.HUB.get(env.HUB.idFromName('hub')).fetch(request);
  },
};

function reply(status, data) {
  return new Response(data ? JSON.stringify(data) : null, {
    status,
    headers: {
      'content-type': 'application/json', 'cache-control': 'no-store',
      'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type',
      'access-control-allow-methods': 'POST', 'access-control-max-age': '86400',
    },
  });
}
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
const sha = async text => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
const random = bytes => hex(crypto.getRandomValues(new Uint8Array(bytes)));
/* one home network counts as one sender: a whole address in IPv4, the first four groups in IPv6 */
function network(ip) {
  if (!ip.includes(':')) return ip;
  const [head, tail] = ip.split('::'), a = head.split(':').filter(Boolean), b = (tail || '').split(':').filter(Boolean);
  const full = tail === undefined ? a : a.concat(Array(Math.max(0, 8 - a.length - b.length)).fill('0'), b);
  return full.slice(0, 4).join(':');
}
/* five digits, without the ones people try first (11111, 12345, 98765) */
function newCode() {
  for (;;) {
    const n = crypto.getRandomValues(new Uint32Array(1))[0];
    if (n >= 4294967295 - (4294967295 % 90000)) continue;
    const c = String(10000 + n % 90000), steps = new Set([...c].slice(1).map((d, i) => d - c[i]));
    if (steps.size > 1) return c;
  }
}

export class Hub {
  constructor(ctx) {
    this.sql = ctx.storage.sql; this.tx = f => ctx.storage.transactionSync(f); this.busy = new Map();
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS users (code TEXT PRIMARY KEY, made INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS tokens (hash TEXT PRIMARY KEY, code TEXT NOT NULL, used INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS tokens_code ON tokens (code);
      CREATE TABLE IF NOT EXISTS docs (code TEXT NOT NULL, key TEXT NOT NULL, rev INTEGER NOT NULL, doc TEXT NOT NULL, PRIMARY KEY (code, key));
      CREATE TABLE IF NOT EXISTS counts (key TEXT PRIMARY KEY, n INTEGER NOT NULL, until INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS conf (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      INSERT OR IGNORE INTO conf VALUES ('pepper', lower(hex(randomblob(16))));`);
    this.pepper = this.one("SELECT value FROM conf WHERE key = 'pepper'").value;
  }
  one(q, ...a) { return this.sql.exec(q, ...a).toArray()[0]; }

  async fetch(request) {
    try {
      const text = await request.text();
      if (text.length > LIMIT.body) return reply(413, { error: 'size' });
      let body; try { body = JSON.parse(text || '{}'); } catch (e) { return reply(400, { error: 'json' }); }
      if (!body || typeof body !== 'object') return reply(400, { error: 'json' });
      const path = new URL(request.url).pathname, now = Date.now();
      // addresses are never stored, only a keyed hash that is deleted when its limit expires
      const who = (await sha(this.pepper + network(request.headers.get('cf-connecting-ip') || 'none'))).slice(0, 24);
      if (path === '/new') return await this.create(who, now);
      if (path === '/login') return await this.login(who, body, now);
      if (path === '/sync') return await this.sync(body, now);
      if (path === '/logout') { this.sql.exec('DELETE FROM tokens WHERE hash = ?', await sha(String(body.token))); return reply(200, { ok: 1 }); }
      if (path === '/forget') return await this.forget(body);
      return reply(404, { error: 'path' });
    } catch (e) { console.error(e); return reply(500, { error: 'server' }); }
  }

  /* counters with an end time */
  left(key, max, now) { const r = this.one('SELECT n, until FROM counts WHERE key = ?', key); return r && r.until > now && r.n >= max ? r.until - now : 0; }
  count(key, ms, now) {
    this.sql.exec('DELETE FROM counts WHERE until <= ?', now);
    this.sql.exec('INSERT INTO counts VALUES (?, 1, ?) ON CONFLICT (key) DO UPDATE SET n = n + 1', key, now + ms);
  }
  addToken(code, hash, now) {
    this.sql.exec('INSERT INTO tokens VALUES (?, ?, ?)', hash, code, now);
    this.sql.exec('DELETE FROM tokens WHERE code = ?1 AND hash NOT IN (SELECT hash FROM tokens WHERE code = ?1 ORDER BY used DESC, rowid DESC LIMIT ?2)', code, LIMIT.devices);
  }

  async create(who, now) {
    const token = random(32), hash = await sha(token);
    return this.tx(() => {
      const wait = this.left('new:' + who, LIMIT.ipNew, now);
      if (wait) return reply(429, { error: 'wait', minutes: Math.ceil(wait / MIN) });
      // codes that were made and never used are freed after two days
      const old = this.sql.exec('SELECT code FROM users WHERE made < ? AND code NOT IN (SELECT code FROM docs)', now - 2 * DAY).toArray();
      old.forEach(r => { this.sql.exec('DELETE FROM users WHERE code = ?', r.code); this.sql.exec('DELETE FROM tokens WHERE code = ?', r.code); });
      if (this.one('SELECT COUNT(*) AS n FROM users').n >= LIMIT.codes) return reply(503, { error: 'full' });
      let code; do code = newCode(); while (this.one('SELECT 1 AS x FROM users WHERE code = ?', code));
      this.count('new:' + who, DAY, now);
      this.sql.exec('INSERT INTO users VALUES (?, ?)', code, now); this.addToken(code, hash, now);
      return reply(200, { code, token });
    });
  }

  async login(who, body, now) {
    const code = String(body.code), token = random(32), hash = await sha(token);
    if (!/^\d{5}$/.test(code)) return reply(400, { error: 'code' });
    return this.tx(() => { // checked and counted in one step, so parallel guesses cannot slip past the limit
      const wait = this.left('ip:' + who, LIMIT.ipWrong, now) || this.left('all', LIMIT.allWrong, now);
      if (wait) return reply(429, { error: 'wait', minutes: Math.ceil(wait / MIN) });
      if (!this.one('SELECT 1 AS x FROM users WHERE code = ?', code)) {
        this.count('ip:' + who, HOUR, now); this.count('all', DAY, now);
        return reply(403, { error: 'code' });
      }
      this.addToken(code, hash, now);
      return reply(200, { code, token });
    });
  }

  async forget(body) {
    const t = this.one('SELECT code FROM tokens WHERE hash = ?', await sha(String(body.token)));
    if (!t) return reply(401, { error: 'token' });
    this.tx(() => ['docs', 'tokens', 'users'].forEach(x => this.sql.exec(`DELETE FROM ${x} WHERE code = ?`, t.code)));
    return reply(200, { ok: 1 });
  }

  async sync(body, now) {
    const hash = await sha(String(body.token)), have = body.have || {}, put = body.put || {};
    const t = this.one('SELECT code, used FROM tokens WHERE hash = ?', hash);
    if (!t) return reply(401, { error: 'token' });
    const minute = Math.floor(now / MIN), b = this.busy.get(t.code);
    const n = b && b.minute === minute ? b.n + 1 : 1; this.busy.set(t.code, { minute, n });
    if (n > LIMIT.syncPerMinute) return reply(429, { error: 'wait', minutes: 1 });
    const rows = Object.entries(put).map(([k, v]) => [k, v && +v.rev || 0, v && v.doc && typeof v.doc === 'object' && !Array.isArray(v.doc) ? JSON.stringify(v.doc) : '']);
    if (rows.length > 40 || rows.some(([k, , d]) => !KEY.test(k) || !d || d.length > LIMIT.doc)) return reply(400, { error: 'doc' });
    return this.tx(() => {
      const revs = new Map(this.sql.exec('SELECT key, rev FROM docs WHERE code = ?', t.code).toArray().map(r => [r.key, r.rev]));
      if (new Set([...revs.keys(), ...rows.map(r => r[0])]).size > 40) return reply(400, { error: 'doc' });
      const conflicts = [], saved = {};
      rows.forEach(([k, rev, d]) => {
        const cur = revs.get(k) || 0;
        if (rev !== cur) return conflicts.push(k); // another device wrote first
        this.sql.exec('INSERT INTO docs VALUES (?, ?, ?, ?) ON CONFLICT (code, key) DO UPDATE SET rev = excluded.rev, doc = excluded.doc', t.code, k, cur + 1, d);
        saved[k] = cur + 1;
      });
      const docs = {};
      revs.forEach((rev, k) => { if (!saved[k] && rev !== have[k]) docs[k] = { rev, doc: JSON.parse(this.one('SELECT doc FROM docs WHERE code = ? AND key = ?', t.code, k).doc) }; });
      if (now - t.used > DAY) this.sql.exec('UPDATE tokens SET used = ? WHERE hash = ?', now, hash);
      return reply(200, { docs, saved, conflicts });
    });
  }
}
