/* Saving: localStorage at once, private cloud copy when the page runs on claude.ai. */
(function () {
  'use strict';
  const KEY = 'cyberquiz.state';
  const E = window.CQ;
  const S = window.CQStore = { state: null, local: true, cloud: 'none', onchange: null };
  let bank, col = null, live = {}, dirty = new Set(), busy = false, timer = 0, ready = false;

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
    if (!(window.claude && window.claude.use)) return;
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
  function schedule(ms) { if (!col || !ready) return; clearTimeout(timer); timer = setTimeout(flush, ms); }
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
  document.addEventListener('visibilitychange', () => { if (document.hidden && dirty.size && ready) { clearTimeout(timer); flush(); } });
})();
