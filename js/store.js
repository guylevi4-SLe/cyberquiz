/* Saving: localStorage at once. Then a copy for other devices: the private store when the page runs on claude.ai,
   or, on the public site, the sync service, for whoever connected this device with a 5-digit code. */
(function () {
  'use strict';
  const KEY = 'cyberquiz.state', LINK = 'cyberquiz.link';
  const URL_ = window.CQ_SYNC || (document.querySelector('meta[name="cq-sync"]') || { content: '' }).content; // empty: no sync service, codes are not offered
  const E = window.CQ;
  const S = window.CQStore = { state: null, local: true, cloud: 'none', onchange: null };
  let bank, link = null, col = null, live = {}, dirty = new Set(), busy = false, timer = 0, ready = false;

  function readLocal() { try { return JSON.parse(localStorage.getItem(KEY)); } catch (e) { return null; } }
  function writeLocal() { try { localStorage.setItem(KEY, JSON.stringify(S.state)); S.local = true; } catch (e) { S.local = false; } }
  function setCloud(v) { if (S.cloud !== v) { S.cloud = v; S.onchange && S.onchange('status'); } }

  S.init = function (b) {
    bank = b; S.state = E.normalize(readLocal(), E.uid()); writeLocal();
    // another tab of the same browser
    window.addEventListener('storage', e => {
      if (e.key !== KEY || !e.newValue) return;
      let o; try { o = E.normalize(JSON.parse(e.newValue)); } catch (x) { return; }
      if (o.epoch < S.state.epoch) return;
      if (o.epoch > S.state.epoch) replaceProgress(o); else E.mergeInto(S.state, o);
      S.onchange && S.onchange('remote');
    });
    connect();
  };
  function replaceProgress(o) { ['items', 'concepts', 'days', 'skill', 'exams', 'epoch'].forEach(k => { S.state[k] = o[k]; }); }

  /* keys: cloud documents touched by this change ('all' for everything) */
  S.save = function (keys) {
    writeLocal();
    (keys === 'all' ? E.docKeys(bank) : keys || []).forEach(k => dirty.add(k));
    schedule(1500);
  };
  S.touched = (kind, id) => { // documents that one answer changes
    const k = new Set(['main', kind + '-' + E.subjOf(id)]);
    if (kind === 'q') bank.q.get(id).c.forEach(c => k.add('c-' + E.subjOf(c))); return [...k];
  };
  S.reset = function (now) {
    const old = S.state; S.state = E.newState(old.device, now); S.state.settings = old.settings; S.save('all');
  };
  S.restore = function (o) { E.mergeInto(S.state, o); S.save('all'); };

  async function connect() {
    if (!(window.claude && window.claude.use)) return linkInit();
    setCloud('wait');
    try {
      const [db, user] = await Promise.all([window.claude.use('db'), window.claude.use('user')]);
      const id = db && user && await user.id();
      if (!id) return setCloud('none');
      col = db.collection('data/users/' + id);
      const late = setTimeout(() => { if (!ready) setCloud('late'); }, 10000);
      col.onSnapshot(snap => {
        if (snap.metadata.fromCache) return; // may be old: nothing is saved before a confirmed read
        live = {}; snap.docs.forEach(d => { live[d.id] = d.data(); });
        absorb(); 
        if (!ready) { ready = true; clearTimeout(late); setCloud('ok'); reconcile(); }
        else if (S.cloud === 'late') setCloud('ok');
      }, () => { clearTimeout(late); col = null; setCloud('off'); });
    } catch (e) { col = null; setCloud('none'); }
  }
  function absorb() {
    if (!Object.keys(live).length) return;
    const r = E.fromDocs(JSON.parse(JSON.stringify(live))), st = S.state;
    if (r.epoch < st.epoch) return;
    const before = E.stable([st.items, st.concepts, st.days, st.exams, st.skill]);
    if (r.epoch > st.epoch) { replaceProgress(r); st.active = null; } // progress was reset on another device
    else E.mergeInto(st, r);
    if (E.stable([st.items, st.concepts, st.days, st.exams, st.skill]) !== before) { writeLocal(); S.onchange && S.onchange('remote'); }
  }
  function reconcile() { E.docKeys(bank).forEach(k => dirty.add(k)); schedule(0); }
  function schedule(ms) { if (link) return linkSoon(ms); if (!col || !ready) return; clearTimeout(timer); timer = setTimeout(flush, ms); }
  async function flush() {
    if (busy || !col || !dirty.size) return;
    busy = true; let failed = false;
    const keys = [...dirty]; dirty.clear();
    for (const k of keys) {
      const doc = E.toDocs(S.state, [k])[k];
      const empty = !Object.values(doc).some(v => v && typeof v === 'object' && Object.keys(v).length);
      if (live[k] ? E.stable(live[k]) === E.stable(doc) : empty && !S.state.epoch) continue;
      try { await col.doc(k).set(JSON.parse(JSON.stringify(doc))); live[k] = doc; }
      catch (e) {
        failed = true; dirty.add(k);
        if (!['unavailable', 'resource_exhausted'].includes(e && e.code)) { col = null; setCloud('off'); break; }
      }
    }
    busy = false;
    if (col) { setCloud(failed ? 'late' : 'ok'); if (dirty.size) schedule(failed ? 20000 + Math.random() * 10000 : 1500); }
  }

  /* ---------- 5-digit code ---------- */
  // `revs` are the versions this device holds. The service refuses a document that another device changed meanwhile and
  // returns the newer one; it is merged here and sent again, so neither side is lost.
  let revs = {}, linkTimer = 0, linkBusy = false, again = false, first = false, pulled = false, wait = 0;
  Object.defineProperty(S, 'code', { get: () => link ? link.code : '' });
  Object.defineProperty(S, 'canLink', { get: () => !!URL_ && !(window.claude && window.claude.use) });
  function readLink() { try { const l = JSON.parse(localStorage.getItem(LINK)); return l && /^\d{5}$/.test(l.code) && l.token ? l : null; } catch (e) { return null; } }
  async function post(path, body, keep) {
    const r = await fetch(URL_ + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), keepalive: !!keep, signal: AbortSignal.timeout ? AbortSignal.timeout(20000) : undefined });
    const o = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(o.error || 'server'), { status: r.status, minutes: o.minutes || 0 });
    return o;
  }
  function linkInit() {
    if (!S.canLink) return;
    link = readLink(); if (link) linkStart();
    window.addEventListener('storage', e => { // connected or disconnected in another tab
      if (e.key !== LINK) return;
      const l = readLink(); if ((l && l.token) === (link && link.token)) return;
      link = l; if (link) linkStart(); else { clearTimeout(linkTimer); setCloud('none'); } S.onchange && S.onchange('status');
    });
    window.addEventListener('online', () => linkSoon(0));
    document.addEventListener('visibilitychange', () => { if (link) document.hidden ? dirty.size && linkSync(true) : linkSoon(0); });
    setInterval(() => { if (!document.hidden) linkSoon(0); }, 120000);
  }
  function linkStart() { live = {}; revs = {}; wait = 0; pulled = false; first = !link.joined; setCloud('wait'); E.docKeys(bank).forEach(k => dirty.add(k)); linkSoon(0); }
  function linkSoon(ms) { if (!link) return; clearTimeout(linkTimer); linkTimer = setTimeout(linkSync, Math.max(ms, wait)); }
  async function linkSync(keep) {
    if (!link) return;
    if (linkBusy) { again = true; return; }
    linkBusy = true; again = false; clearTimeout(linkTimer);
    const me = link, keys = pulled ? [...dirty] : [], put = {}; let next = -1;
    try {
      keys.forEach(k => {
        const doc = E.toDocs(S.state, [k])[k], empty = !Object.values(doc).some(v => v && typeof v === 'object' && Object.keys(v).length);
        if (live[k] ? E.stable(live[k]) !== E.stable(doc) : !(empty && !S.state.epoch)) put[k] = { rev: revs[k] || 0, doc: JSON.parse(JSON.stringify(doc)) };
      });
      keys.forEach(k => dirty.delete(k));
      const small = keep === true && JSON.stringify(put).length < 60000;
      const r = await post('/sync', { token: me.token, have: revs, put }, small);
      if (link !== me) return;
      pulled = true;
      Object.keys(r.saved || {}).forEach(k => { revs[k] = r.saved[k]; live[k] = put[k].doc; });
      const got = Object.keys(r.docs || {}); got.forEach(k => { revs[k] = r.docs[k].rev; live[k] = r.docs[k].doc; });
      if (first) { // first meeting: both sides are kept, also when one of them was reset in the past
        first = false;
        if (got.length) { const c = E.fromDocs(JSON.parse(JSON.stringify(live))); E.mergeInto(S.state, c); S.state.epoch = c.epoch; writeLocal(); S.onchange && S.onchange('remote'); }
        link.joined = 1; saveLink(); E.docKeys(bank).forEach(k => dirty.add(k));
      } else if (got.length) { absorb(); got.forEach(k => dirty.add(k)); }
      (r.conflicts || []).forEach(k => dirty.add(k));
      wait = 0; setCloud('ok'); if (dirty.size) next = 300;
    } catch (e) {
      if (link !== me) return;
      keys.forEach(k => dirty.add(k));
      if (e.status === 401) { link = null; saveLink(); setCloud('gone'); return; }
      wait = Math.min(300000, (wait || 5000) * 2); setCloud('late'); next = wait; // offline or busy: progress stays here and is sent later
    } finally { linkBusy = false; if (link && (next >= 0 || again)) linkSoon(Math.max(next, 0)); }
  }
  function saveLink() { try { link ? localStorage.setItem(LINK, JSON.stringify(link)) : localStorage.removeItem(LINK); } catch (e) { } }
  async function join(path, body) {
    const r = await post(path, body); link = { code: r.code, token: r.token, joined: 0 }; saveLink(); linkStart(); return link.code;
  }
  S.newCode = () => join('/new', {});
  S.useCode = code => join('/login', { code });
  S.unlink = () => { const l = link; link = null; saveLink(); clearTimeout(linkTimer); setCloud('none'); if (l) post('/logout', { token: l.token }).catch(() => {}); };

  document.addEventListener('visibilitychange', () => { if (document.hidden && dirty.size && ready && col) { clearTimeout(timer); flush(); } });
})();
