/* CyberQuiz engine: pure logic, no DOM. Runs in the browser (window.CQ) and in node (tests). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CQ = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const DAY = 864e5, HIST = 12, MAX_REPEATS = 2;
  const rnd = { f: Math.random };
  const R = () => rnd.f();
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  function shuffle(a) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
  function weighted(list, w) {
    let sum = 0; const ws = list.map(x => { const v = Math.max(0, w(x)); sum += v; return v; });
    if (!list.length) return null;
    if (sum <= 0) return list[Math.floor(R() * list.length)];
    let r = R() * sum;
    for (let i = 0; i < list.length; i++) { r -= ws[i]; if (r < 0) return list[i]; }
    return list[list.length - 1];
  }
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  function dayKey(ts) { const d = new Date(ts); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function dayStart(ts, plus) { const d = new Date(ts); d.setHours(0, 0, 0, 0); if (plus) d.setDate(d.getDate() + plus); return d.getTime(); }

  /* ---------- bank ---------- */
  function makeBank(raw) {
    const b = { subjects: raw.meta.subjects.map(s => ({ id: s[0], name: s[1] })), subs: raw.meta.subs, pairs: raw.meta.pairs, questions: raw.questions, concepts: raw.concepts };
    b.q = new Map(b.questions.map(q => [q.id, q]));
    b.c = new Map(b.concepts.map(c => [c.id, c]));
    b.subjectName = Object.fromEntries(b.subjects.map(s => [s.id, s.name]));
    b.subName = (s, sub) => (b.subs[s] && b.subs[s][sub]) || sub;
    b.pairOf = new Map(); // concept -> similar concepts
    const add = (x, y) => { if (!b.pairOf.has(x)) b.pairOf.set(x, []); if (!b.pairOf.get(x).includes(y)) b.pairOf.get(x).push(y); };
    b.pairs = b.pairs.filter(([x, y]) => b.c.has(x) && b.c.has(y));
    b.pairs.forEach(([x, y]) => { add(x, y); add(y, x); });
    b.qByConcept = new Map();
    b.questions.forEach(q => q.c.forEach(c => { if (!b.qByConcept.has(c)) b.qByConcept.set(c, []); b.qByConcept.get(c).push(q.id); }));
    b.he = raw.meta.he || {}; b.heRe = glossary(b.he); b.late = new Set(raw.meta.late || []);
    return b;
  }

  /* ---------- state ---------- */
  function newState(device, epoch) {
    return { v: 1, epoch: epoch || 0, device: device || uid(), items: {}, concepts: {}, days: {}, skill: {}, exams: {}, active: null, settings: { theme: 'auto', auto: false } };
  }
  function normalize(s, device) {
    const n = newState((s && s.device) || device);
    if (!s || typeof s !== 'object') return n;
    ['items', 'concepts', 'days', 'skill', 'exams'].forEach(k => { if (s[k] && typeof s[k] === 'object' && !Array.isArray(s[k])) n[k] = s[k]; });
    n.epoch = +s.epoch || 0; n.active = s.active || null;
    n.settings = Object.assign(n.settings, s.settings || {});
    return n;
  }

  /* ---------- spaced repetition ---------- */
  function review(it, ok, now) {
    if (it.ef == null) { it.ef = 2.3; it.s = 0; it.iv = 0; it.due = 0; }
    if (!ok) {
      it.s = 0; it.iv = 0; it.wr = 1; it.ef = Math.max(1.3, +(it.ef - 0.2).toFixed(2));
      it.due = now + 10 * 60e3;
    } else if (it.s === 0 || it.due <= now) {
      it.s++;
      it.iv = it.s === 1 ? 1 : it.s === 2 ? 3 : Math.min(180, Math.round(it.iv * it.ef));
      it.ef = Math.min(2.8, +(it.ef + 0.05).toFixed(2));
      it.due = dayStart(now, it.iv);
      if (it.s >= 2) it.wr = 0;
    } // correct before it was due: no interval growth, so cramming does not look like mastery
    it.l = now;
  }
  const blank = () => ({ n: 0, c: 0, s: 0, iv: 0, ef: 2.3, due: 0, l: 0 });
  function pushHist(it, e) { it.h = (it.h || []).concat([e]).slice(-HIST); }
  function day(st, now) {
    const d = st.days[st.device] || (st.days[st.device] = {});
    const k = dayKey(now); return d[k] || (d[k] = { q: 0, qc: 0, c: 0, cc: 0, s: {}, cs: {}, l: now });
  }
  function bump(map, k, ok) { const v = map[k] || (map[k] = [0, 0]); v[0]++; if (ok) v[1]++; }
  function conceptRec(st, id) { return st.concepts[id] || (st.concepts[id] = Object.assign(blank(), { sc: 0, qn: 0, qc: 0, dd: 0 })); }
  function markDay(rec, now) { const k = dayKey(now); if (rec.ld !== k) { rec.ld = k; rec.dd = (rec.dd || 0) + 1; } }

  /* choice: 0 = the correct option, 1..3 = a wrong option, -1 = "don't know" */
  function recordQuestion(st, bank, qid, choice, now) {
    const q = bank.q.get(qid), ok = choice === 0;
    const it = st.items[qid] || (st.items[qid] = blank());
    it.n++; if (ok) it.c++;
    review(it, ok, now); pushHist(it, [now, choice]);
    const d = day(st, now); d.q++; if (ok) d.qc++; d.l = now; bump(d.s, q.s, ok);
    const sk = st.skill[q.s] || (st.skill[q.s] = { r: 1.5, l: 0 });
    sk.r = clamp(+(sk.r + (ok ? 0.06 * (q.d >= sk.r - 0.5 ? 1 : 0.3) : -0.08 * (q.d <= sk.r + 0.5 ? 1 : 0.4))).toFixed(3), 1, 3); sk.l = now;
    q.c.forEach(cid => {
      const c = conceptRec(st, cid); c.qn++; c.l = now;
      if (ok) { c.qc++; c.sc = +(c.sc + (1 - c.sc) * 0.12).toFixed(4); markDay(c, now); }
      else { c.sc = +(c.sc * 0.75).toFixed(4); c.due = c.due ? Math.min(c.due, now) : now; c.lw = now; }
    });
    return ok;
  }
  function recordConcept(st, bank, cid, type, choice, now) {
    const con = bank.c.get(cid), ok = choice === 0;
    const c = conceptRec(st, cid);
    c.n++; if (ok) { c.c++; c.sc = +(c.sc + (1 - c.sc) * 0.3).toFixed(4); markDay(c, now); } else { c.sc = +(c.sc * 0.5).toFixed(4); c.lw = now; }
    review(c, ok, now); pushHist(c, [now, choice, type]);
    c.ty = Object.assign({}, c.ty, { [type]: now });
    const d = day(st, now); d.c++; if (ok) d.cc++; d.l = now; bump(d.cs, con.s[0], ok);
    return ok;
  }
  function toggleFlag(st, kind, id, now) {
    const map = kind === 'q' ? st.items : st.concepts;
    const it = map[id] || (kind === 'q' ? (map[id] = blank()) : conceptRec(st, id));
    it.f = it.f ? 0 : 1; it.ft = now; return !!it.f;
  }

  /* ---------- mastery ----------  0 grey, 1 red, 2 yellow, 3 green */
  function itemLevel(it) { return !it || !it.n ? 0 : it.s === 0 ? 1 : it.s === 1 ? 2 : 3; }
  function conceptLevel(c) {
    if (!c || !(c.n + c.qn)) return 0;
    const wrong = (c.n - c.c) + (c.qn - c.qc);
    if (c.sc >= 0.75 && c.c + c.qc >= 3 && (c.dd || 0) >= 2) return 3;
    return wrong > 0 && c.sc < 0.4 ? 1 : 2;
  }
  function groupLevel(st, qs) {
    let n = 0, sum = 0; const by = [0, 0, 0, 0];
    qs.forEach(q => { const l = itemLevel(st.items[q.id]); by[l]++; if (l) { n++; sum += [0, 0, 0.5, 1][l]; } });
    const avg = n ? sum / n : 0;
    const need = Math.max(Math.min(5, qs.length), Math.ceil(qs.length * 0.4));
    const level = !n ? 0 : avg < 0.3 ? 1 : avg >= 0.75 && n >= need ? 3 : 2;
    /* the way to green: new questions to answer right (they turn yellow), then yellow ones to answer right on another day,
       and only when those are not enough, red ones to bring all the way to green */
    const fresh = Math.max(0, need - n), steps = Math.max(0, Math.ceil(1.5 * (n + fresh) - 2 * sum - fresh - 1e-9));
    const again = Math.min(steps, by[2] + fresh), red = Math.ceil((steps - again) / 2);
    return { level, practiced: n, total: qs.length, avg, by, fresh, again, red };
  }
  const inMistakes = (it, what) => !!(it && (what === 'wr' ? it.wr : what === 'f' ? it.f : it.wr || it.f)); // wr: answered wrong, f: flagged by hand
  const isDue = (it, now) => !!(it && it.due && it.due <= now && (it.n || it.qn));

  /* ---------- concept questions, generated from the concept bank ---------- */
  const TYPES = ['m', 'd', 'u', 'r', 'v'];
  function distractors(bank, con, n, bad, len) {
    const ex = new Set([con.id].concat(con.x || []));
    const names = new Set([con.n.toLowerCase()]);
    const near = bank.pairOf.get(con.id) || [];
    const pool = bank.concepts.filter(c => !ex.has(c.id) && !(c.x || []).includes(con.id) && !bad(c) && c.s.some(s => con.s.includes(s)));
    const score = c => (near.includes(c.id) ? 3 : 0) + (c.sub === con.sub && c.s[0] === con.s[0] ? 2 : 0) + (len ? -Math.min(1.5, Math.abs(len(c) - len(con)) / 40) : 0) + R() * 1.6;
    const sorted = pool.map(c => [score(c), c]).sort((a, b) => b[0] - a[0]);
    const out = [];
    for (const [, c] of sorted) {
      const k = c.n.toLowerCase(); if (names.has(k)) continue;
      if (out.some(o => (o.x || []).includes(c.id) || (c.x || []).includes(o.id))) continue;
      names.add(k); out.push(c); if (out.length === n) break;
    }
    return out;
  }
  const mentions = (text, name) => text.toLowerCase().includes(name.toLowerCase());
  function conceptTypes(bank, id) { return bank.pairOf.has(id) ? TYPES : TYPES.slice(0, 4); }
  /* returns {type, o:[ids]} with the correct option first; for 'v' each option is [defOfA, defOfB] */
  function genConcept(bank, id, type) {
    const con = bank.c.get(id);
    if (type === 'v') {
      const ex = (con.x || []);
      const mates = (bank.pairOf.get(id) || []).filter(x => !ex.includes(x));
      if (!mates.length) return genConcept(bank, id, 'm');
      const other = bank.c.get(mates[Math.floor(R() * mates.length)]);
      const third = distractors(bank, con, 6, c => c.id === other.id || (other.x || []).includes(c.id) || mentions(c.t, con.n) || mentions(c.t, other.n), c => c.t.length)[0];
      if (!third) return genConcept(bank, id, 'm');
      return { type, b: other.id, o: [[id, other.id], [other.id, id], [id, third.id], [third.id, other.id]] };
    }
    const bad = type === 'm' ? c => mentions(c.t, con.n) : type === 'r' ? c => mentions(c.u, con.n) : () => false;
    const len = type === 'm' ? c => c.t.length : type === 'r' ? c => c.u.length : null;
    return { type, o: [id].concat(distractors(bank, con, 3, bad, len).map(c => c.id)) };
  }
  function nextConceptType(st, bank, id) {
    const ty = (st.concepts[id] && st.concepts[id].ty) || {};
    const ts = shuffle(conceptTypes(bank, id)); // least recently seen wording first
    return ts.sort((a, b) => (ty[a] || 0) - (ty[b] || 0))[0];
  }
  /* turn a stored step into something to display */
  /* ---------- Hebrew words beside English terms ---------- */
  // "Ransomware" becomes "Ransomware (כופרה)", once per question. Before the answer is given, a word that could point to
  // the right answer is held back; after it, everything is shown.
  const HSTOP = new Set('של את על עם או לא כל זה מה לפי בין ללא'.split(' '));
  const skel = w => { const s = w.replace(/^[ובלהמשכ]{1,2}(?=[א-ת]{3})/, '').replace(/(ים|ות|ה|ת)$/, '').replace(/(?!^)[וי]/g, ''); return s.length > 1 ? s.slice(0, 3) : ''; };
  const roots = t => new Set((String(t).match(/[א-ת]{3,}/g) || []).filter(w => !HSTOP.has(w)).map(skel).filter(Boolean));
  const hits = (words, text) => { const r = roots(text); return [...roots(words)].some(x => r.has(x)); };
  function glossary(he) {
    const names = Object.keys(he || {}).sort((a, b) => b.length - a.length).map(k => k.replace(/[^\w ]/g, '\\$&'));
    return names.length ? new RegExp('(`[^`]*`)|(^|[^A-Za-z0-9_])(' + names.join('|') + ')(?![A-Za-z0-9_])', 'g') : null;
  }
  // terms inside a longer English phrase, a path or brackets are left alone
  function terms(bank, text) {
    const out = []; if (!bank.heRe || typeof text !== 'string') return out;
    for (const m of text.matchAll(bank.heRe)) {
      if (!m[3]) continue;
      const at = m.index + m[2].length, end = at + m[3].length, pre = text.slice(0, at), post = text.slice(end);
      if (/[A-Za-z0-9#+)][ ]$|[-/_.(\\@$<"'][ ]?$/.test(pre) && !/[.] $/.test(pre)) continue;
      if (/^ ?[A-Za-z0-9(&]|^[-/_:\\>"'][A-Za-z0-9]|^\.[A-Za-z0-9]|^</.test(post)) continue;
      out.push({ k: m[3], he: bank.he[m[3]], end });
    }
    return out;
  }
  function gloss(bank, v, reveal) {
    if (!v || !bank.heRe || (v.kind !== 'q' && !reveal)) return v;
    const seen = new Set(), opts = v.a.every(a => typeof a === 'string'), all = [v.q, ...(opts ? v.a : [])].join(' ');
    const fresh = t => { const l = new Set(); return terms(bank, t).filter(x => !seen.has(x.he) && !l.has(x.he) && !all.includes(x.he) && l.add(x.he)); };
    const put = (t, l) => { let o = t; for (const x of l.slice().reverse()) o = o.slice(0, x.end) + ' (' + x.he + ')' + o.slice(x.end); return o; };
    const held = new Set(), r = Object.assign({}, v);
    let l = fresh(v.q);
    if (!reveal) l = l.filter(x => { // held back when the right answer shares its root and some wrong answer does not
      const h = bank.late.has(v.id) || (opts && hits(x.he, v.a[0]) && v.a.slice(1).some(a => !hits(x.he, a))); if (h) held.add(x.he); return !h;
    });
    r.q = put(v.q, l); l.forEach(x => seen.add(x.he));
    if (opts) { // the same word is added in every option that has the term, so that no option stands out
      const o = v.a.map(a => fresh(a).filter(x => !held.has(x.he)));
      if (reveal || (!bank.late.has(v.id) && o[0].length && o.slice(1).some(x => x.length) && !o.flat().some(x => hits(x.he, v.q)))) {
        r.a = v.a.map((a, i) => put(a, o[i])); o.flat().forEach(x => seen.add(x.he));
      }
    }
    if (reveal) r.e = put(v.e, fresh(v.e));
    return r;
  }

  function view(bank, step) {
    if (step.k === 'q') {
      const q = bank.q.get(step.id); if (!q) return null;
      return { kind: 'q', id: q.id, s: q.s, sub: q.sub, d: q.d, q: q.q, code: q.code, lang: q.lang, a: q.a, e: q.e, concepts: q.c };
    }
    const c = bank.c.get(step.id); if (!c) return null;
    const get = x => bank.c.get(x);
    const base = { kind: 'c', id: c.id, s: c.s[0], sub: c.sub, d: c.d, concepts: [c.id] };
    const t = step.g.type;
    if (step.g.o.flat().some(x => !get(x))) return null;
    if (t === 'v') {
      const b = get(step.g.b);
      return Object.assign(base, { q: `מה ההבדל בין ${c.n} לבין ${b.n}?`, pair: [c.n, b.n], a: step.g.o.map(([x, y]) => [get(x).t, get(y).t]), e: `${c.n}: ${c.t}\n${b.n}: ${b.t}` });
    }
    const opts = step.g.o.map(get);
    if (t === 'm') return Object.assign(base, { q: `מה המשמעות או התפקיד של ${c.n}?`, a: opts.map(o => o.t), names: opts.map(o => o.n), e: `${c.n}: ${c.t}` });
    if (t === 'd') return Object.assign(base, { q: 'איזה מושג מתאים להגדרה הבאה?', quote: c.t, a: opts.map(o => o.n), defs: opts.map(o => o.t), e: `${c.n}: ${c.t}` });
    if (t === 'u') return Object.assign(base, { q: 'איזה מושג בא לידי ביטוי במצב הבא?', quote: c.u, a: opts.map(o => o.n), defs: opts.map(o => o.t), e: `${c.n}: ${c.t}` });
    return Object.assign(base, { q: `באיזה מצב משתמשים ב־${c.n} או פוגשים אותו בפועל?`, a: opts.map(o => o.u), names: opts.map(o => o.n), e: `${c.n}: ${c.t}` });
  }

  /* ---------- choosing what to ask ---------- */
  function filterQ(bank, o) {
    return bank.questions.filter(q => (!o.subjects || !o.subjects.length || o.subjects.includes(q.s)) && (!o.subs || !o.subs.length || o.subs.includes(q.s + '/' + q.sub)) &&
      (!o.diff || q.d === o.diff) && (o.code === 'no' ? !q.code : o.code === 'only' ? !!q.code : true) && (!o.concepts || q.c.some(c => o.concepts.includes(c))));
  }
  function filterC(bank, o) {
    const own = o.mode === 'mistakes'; // counted once, under its main subject, so that the subjects add up to the total
    return bank.concepts.filter(c => (!o.subjects || !o.subjects.length || (own ? o.subjects.includes(c.s[0]) : c.s.some(s => o.subjects.includes(s)))) && (!o.subs || !o.subs.length || c.s.some(s => o.subs.includes(s + '/' + c.sub))) &&
      (!o.diff || c.d === o.diff) && (!o.concepts || o.concepts.includes(c.id)));
  }
  function mistakes(st, bank, o) { // what the mistakes mode has to offer; o.what: 'wr', 'f' or both
    o = Object.assign({}, o, { mode: 'mistakes' });
    return filterQ(bank, o).filter(q => inMistakes(st.items[q.id], o.what)).map(q => ({ k: 'q', id: q.id, s: q.s, due: st.items[q.id].due || 0 }))
      .concat(filterC(bank, o).filter(c => inMistakes(st.concepts[c.id], o.what)).map(c => ({ k: 'c', id: c.id, s: c.s[0], due: st.concepts[c.id].due || 0 })));
  }
  const evidence = c => c ? c.n + c.qn : 0;
  function priorityBoost(st, bank, cid) { const c = bank.c.get(cid); if (!c || !c.p) return 1; const e = evidence(st.concepts[cid]); return e < 5 ? 5 : conceptLevel(st.concepts[cid]) < 3 ? 2 : 1; }
  function failing(st, cid, now) { const c = st.concepts[cid]; return !!(c && c.lw && now - c.lw < 10 * DAY && conceptLevel(c) < 3); }
  function questionWeight(st, bank, q, now, cache, adaptive) {
    const it = st.items[q.id];
    const key = q.s + '/' + q.sub;
    if (cache[key] == null) { const g = groupLevel(st, bank.questions.filter(x => x.s === q.s && x.sub === q.sub)); cache[key] = [1.2, 2, 1.3, 0.7][g.level]; }
    let w = cache[key];
    if (adaptive) { const r = (st.skill[q.s] || { r: 1.5 }).r; w *= Math.exp(-((q.d - r) ** 2) / 0.6) + 0.04; }
    w *= Math.max(1, ...q.c.map(c => priorityBoost(st, bank, c)));
    if (q.c.some(c => failing(st, c, now))) w *= 4;
    if (it && it.n) w *= isDue(it, now) ? 3 : 0.08 + 0.1 * Math.min(1, (now - it.l) / (14 * DAY));
    return w;
  }
  function conceptWeight(st, bank, c, now, adaptive) {
    const r = st.concepts[c.id]; let w = 1;
    if (r && evidence(r)) w = isDue(r, now) ? 5 : r.n ? 0.1 : 1.2;
    if (failing(st, c.id, now)) w *= 2.5;
    w *= priorityBoost(st, bank, c.id);
    if (adaptive) { const s = (st.skill[c.s[0]] || { r: 1.5 }).r; w *= Math.exp(-((c.d - s) ** 2) / 1.2) + 0.1; }
    return w;
  }

  /* ---------- practice session ----------
     opt: {mode, n, diff:0|1|2|3, code:'yes'|'no'|'only', subjects, subs, concepts} */
  function newSession(st, bank, opt, now) {
    const s = { id: uid(), kind: 'practice', opt, main: 0, seq: [], rep: [], pos: -1, t: now };
    if (opt.mode === 'mistakes') {
      s.pool = shuffle(mistakes(st, bank, opt)).sort((a, b) => a.due - b.due).slice(0, opt.n).map(x => ({ k: x.k, id: x.id }));
      s.pool = shuffle(s.pool); s.total = s.pool.length;
    } else {
      const avail = opt.mode === 'concepts' ? filterC(bank, opt).length : filterQ(bank, opt).length + (opt.mode === 'smart' ? 1000 : 0);
      s.total = Math.min(opt.n, avail);
    }
    advance(st, bank, s, now); return s;
  }
  function makeStep(st, bank, k, id, rep) {
    const step = { k, id }; if (rep) step.rep = 1;
    if (k === 'c') step.g = genConcept(bank, id, nextConceptType(st, bank, id));
    step.o = shuffle([0, 1, 2, 3]); return step;
  }
  function pickMain(st, bank, s, now) {
    const o = s.opt, used = new Set(s.seq.map(x => x.k + x.id)), cache = {}, adaptive = !o.diff;
    if (s.pool) { while (s.pool.length) { const x = s.pool.shift(); if ((x.k === 'q' ? bank.q : bank.c).has(x.id)) return makeStep(st, bank, x.k, x.id); } return null; }
    const last = s.seq.slice(-2).map(x => x.k === 'q' ? (bank.q.get(x.id) || {}).s : null);
    const pickC = () => {
      const pool = filterC(bank, o).filter(c => !used.has('c' + c.id));
      const c = weighted(pool, c => conceptWeight(st, bank, c, now, adaptive)); return c && makeStep(st, bank, 'c', c.id);
    };
    if (o.mode === 'concepts') return pickC();
    if (o.mode === 'smart' && s.main % 4 === 3) { const c = pickC(); if (c) return c; } // every fourth item drills a concept
    const pool = filterQ(bank, o).filter(q => !used.has('q' + q.id));
    if (!pool.length) return o.mode === 'smart' ? pickC() : null;
    if (o.mode === 'smart') {
      const due = pool.filter(q => isDue(st.items[q.id], now));
      if (due.length && R() < Math.min(0.8, 0.45 + due.length / 100)) { const q = weighted(due, q => (st.items[q.id].wr ? 3 : 1) * (last.includes(q.s) ? 0.5 : 1)); return makeStep(st, bank, 'q', q.id); }
    }
    let q;
    if (o.mode === 'mixed') { // even mix: draw a subject first, then a question
      const subj = [...new Set(pool.map(q => q.s))]; const cnt = {}; s.seq.forEach(x => { const y = x.k === 'q' && bank.q.get(x.id); if (y) cnt[y.s] = (cnt[y.s] || 0) + 1; });
      const min = Math.min(...subj.map(x => cnt[x] || 0)); const c = shuffle(subj.filter(x => (cnt[x] || 0) === min))[0];
      q = weighted(pool.filter(q => q.s === c), q => questionWeight(st, bank, q, now, cache, adaptive));
    } else q = weighted(pool, q => questionWeight(st, bank, q, now, cache, adaptive) * (o.mode === 'smart' && last.includes(q.s) ? 0.35 : 1));
    return makeStep(st, bank, 'q', q.id);
  }
  /* move to the next question. false when the session is over */
  function advance(st, bank, s, now) {
    const i = s.seq.length; let step = null;
    s.rep.sort((a, b) => a.at - b.at);
    const mainLeft = s.main < s.total;
    if (s.rep.length && (s.rep[0].at <= i || !mainLeft)) { const r = s.rep.shift(); if ((r.k === 'q' ? bank.q : bank.c).has(r.id)) step = makeStep(st, bank, r.k, r.id, true); }
    if (!step && mainLeft) { step = pickMain(st, bank, s, now); if (step) s.main++; else s.total = s.main; }
    if (!step && s.rep.length) return advance(st, bank, s, now);
    if (!step) { s.done = now; return false; }
    s.seq.push(step); s.pos = i; return true;
  }
  function answer(st, bank, s, choice, now) {
    const step = s.seq[s.pos]; if (!step || step.ans != null) return null;
    const ok = step.k === 'q' ? recordQuestion(st, bank, step.id, choice, now) : recordConcept(st, bank, step.id, step.g.type, choice, now);
    step.ans = choice;
    if (!ok) {
      const times = s.seq.filter(x => x.k === step.k && x.id === step.id && x.rep).length;
      if (times < MAX_REPEATS) s.rep.push({ k: step.k, id: step.id, at: s.pos + 5 + Math.floor(R() * 3) }); // 4 to 6 other questions in between
    }
    return ok;
  }
  const remaining = s => Math.max(0, s.total - s.main) + s.rep.length;

  /* ---------- exam ---------- */
  function newExam(st, bank, opt, now) {
    const pool = filterQ(bank, opt), bySub = {};
    pool.forEach(q => (bySub[q.s] = bySub[q.s] || []).push(q));
    const share = { 1: 0.3, 2: 0.45, 3: 0.25 }, tot = {}; pool.forEach(q => tot[q.d] = (tot[q.d] || 0) + 1);
    const seenAt = q => { const it = st.items[q.id]; return it && it.l ? it.l : 0; };
    Object.values(bySub).forEach(list => { // not seen recently first, mixing levels
      const key = new Map(list.map(q => [q, R() * (tot[q.d] / share[q.d]) / pool.length + (seenAt(q) ? 1 + seenAt(q) / now : 0)]));
      list.sort((a, b) => key.get(a) - key.get(b));
    });
    const ids = [], subj = shuffle(Object.keys(bySub)), n = Math.min(opt.n, pool.length);
    for (let i = 0; ids.length < n; i++) { const l = bySub[subj[i % subj.length]]; if (l.length) ids.push(l.shift().id); }
    const seq = shuffle(ids).map(id => ({ k: 'q', id, o: shuffle([0, 1, 2, 3]) }));
    return { id: uid(), kind: 'exam', opt, seq, pos: 0, t: now, end: opt.minutes ? now + opt.minutes * 60e3 : 0 };
  }
  function submitExam(st, bank, ex, now) {
    const s = {}, r = []; let ok = 0, n = 0;
    ex.seq.forEach(step => {
      const q = bank.q.get(step.id); if (!q) return; n++;
      const a = step.ans == null ? null : step.ans; // unanswered lowers the score but is not logged as a mistake
      if (a != null) recordQuestion(st, bank, step.id, a, now);
      if (a === 0) ok++; bump(s, q.s, a === 0); r.push([step.id, a]);
    });
    const res = { id: ex.id, t: now, ms: Math.min(now, ex.end || now) - ex.t, n, ok, s, r, lim: ex.opt.minutes || 0, d: ex.opt.diff || 0 };
    st.exams[ex.id] = res; return res;
  }

  /* ---------- statistics ---------- */
  function totals(st) {
    const t = { q: 0, qc: 0, c: 0, cc: 0, s: {}, cs: {}, byDay: {} };
    Object.values(st.days).forEach(dev => Object.entries(dev).forEach(([k, d]) => {
      const b = t.byDay[k] || (t.byDay[k] = { q: 0, qc: 0, c: 0, cc: 0 });
      ['q', 'qc', 'c', 'cc'].forEach(f => { t[f] += d[f] || 0; b[f] += d[f] || 0; });
      ['s', 'cs'].forEach(f => Object.entries(d[f] || {}).forEach(([s, v]) => { const x = t[f][s] || (t[f][s] = [0, 0]); x[0] += v[0]; x[1] += v[1]; }));
    }));
    return t;
  }
  function overview(st, bank, now) {
    const t = totals(st), o = { t, unique: 0, dueQ: 0, dueC: 0, mistakes: 0, cLevels: [0, 0, 0, 0], cUnique: 0, mistakesC: 0 };
    bank.questions.forEach(q => { const it = st.items[q.id]; if (!it) return; if (it.n) o.unique++; if (isDue(it, now)) o.dueQ++; if (inMistakes(it, 'wr')) o.mistakes++; });
    bank.concepts.forEach(c => { const it = st.concepts[c.id]; o.cLevels[conceptLevel(it)]++; if (!it) return; if (it.n) o.cUnique++; if (isDue(it, now)) o.dueC++; if (inMistakes(it, 'wr')) o.mistakesC++; });
    return o;
  }
  function subjectStats(st, bank) {
    const t = totals(st);
    return bank.subjects.map(s => {
      const qs = bank.questions.filter(q => q.s === s.id);
      const subs = Object.keys(bank.subs[s.id]).map(k => Object.assign({ id: k, name: bank.subName(s.id, k), concepts: bank.concepts.filter(c => c.s[0] === s.id && c.sub === k) }, groupLevel(st, qs.filter(q => q.sub === k)))).filter(x => x.total);
      return Object.assign({ id: s.id, name: s.name, subs, acc: t.s[s.id] || [0, 0] }, groupLevel(st, qs));
    });
  }
  function weaknesses(st, bank) {
    const subs = [];
    subjectStats(st, bank).forEach(s => s.subs.forEach(x => { if (x.practiced >= 2 && x.level === 1) subs.push({ s: s.id, sub: x.id, name: x.name, sname: s.name, avg: x.avg, wrong: x.by[1], practiced: x.practiced }); }));
    subs.sort((a, b) => a.avg - b.avg || b.wrong - a.wrong);
    const concepts = bank.concepts.filter(c => conceptLevel(st.concepts[c.id]) === 1)
      .sort((a, b) => st.concepts[a.id].sc - st.concepts[b.id].sc || (b.p || 0) - (a.p || 0));
    return { subs, concepts };
  }

  /* ---------- merge (devices, backups) ---------- */
  function stable(v) { return v && typeof v === 'object' ? Array.isArray(v) ? '[' + v.map(stable).join(',') + ']' : '{' + Object.keys(v).sort().filter(k => v[k] !== undefined).map(k => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}' : JSON.stringify(v); }
  function newer(a, b) { const d = (a.l || 0) - (b.l || 0) || (a.n || 0) - (b.n || 0); return d ? d > 0 : stable(a) >= stable(b); }
  function mergeRec(a, b) {
    if (!a) return b; if (!b) return a;
    const [x, y] = newer(a, b) ? [a, b] : [b, a], out = Object.assign({}, x);
    if ((y.n || 0) > (x.n || 0)) { out.n = y.n; out.c = y.c; }
    if ((y.qn || 0) > (x.qn || 0)) { out.qn = y.qn; out.qc = y.qc; }
    const h = new Map((x.h || []).concat(y.h || []).map(e => [stable(e), e]));
    if (h.size) out.h = [...h.values()].sort((p, q) => p[0] - q[0]).slice(-HIST);
    if ((y.ft || 0) > (x.ft || 0)) { out.f = y.f; out.ft = y.ft; }
    return out;
  }
  function mergeMap(a, b, f) { const o = Object.assign({}, a); Object.keys(b || {}).forEach(k => { o[k] = o[k] ? f(o[k], b[k]) : b[k]; }); return o; }
  const pick = (a, b) => newer(a, b) ? a : b;
  /* adds the content of `b` to `st`; device, epoch, session and settings of `st` stay */
  function mergeInto(st, b) {
    st.items = mergeMap(st.items, b.items, mergeRec);
    st.concepts = mergeMap(st.concepts, b.concepts, mergeRec);
    st.skill = mergeMap(st.skill, b.skill, pick);
    st.exams = mergeMap(st.exams, b.exams, (x) => x);
    st.days = mergeMap(st.days, b.days, (x, y) => mergeMap(x, y, pick));
    return st;
  }
  function parseBackup(text) {
    let o; try { o = JSON.parse(text); } catch (e) { throw new Error('הקובץ אינו קובץ גיבוי תקין.'); }
    if (!o || o.app !== 'CyberQuiz' || !o.state || typeof o.state !== 'object') throw new Error('זה לא קובץ גיבוי של CyberQuiz.');
    const s = normalize(o.state), num = x => typeof x === 'number' && isFinite(x);
    const clean = m => Object.fromEntries(Object.entries(m).filter(([k, r]) => /^[\w.\-]+$/.test(k) && r && typeof r === 'object' && num(r.n) && num(r.c) && num(r.l)));
    s.items = clean(s.items); s.concepts = clean(s.concepts);
    s.exams = Object.fromEntries(Object.entries(s.exams).filter(([, e]) => e && num(e.t) && num(e.n) && num(e.ok) && e.s && typeof e.s === 'object' && Array.isArray(e.r)));
    s.skill = Object.fromEntries(Object.entries(s.skill).filter(([, e]) => e && num(e.r)));
    s.days = Object.fromEntries(Object.entries(s.days).filter(([, e]) => e && typeof e === 'object').map(([k, e]) => [k, Object.fromEntries(Object.entries(e).filter(([d, x]) => /^\d{4}-\d\d-\d\d$/.test(d) && x && num(x.q)))]));
    return s;
  }
  const backup = (st, now) => JSON.stringify({ app: 'CyberQuiz', format: 1, saved: new Date(now).toISOString(), state: Object.assign({}, st, { active: null }) });

  /* cloud documents: small pieces, so one answer rewrites little */
  const subjOf = id => id.match(/^[a-z]+/)[0];
  function toDocs(st, keys) {
    const out = {};
    keys.forEach(k => {
      const m = k.match(/^(q|c)-(.+)$/);
      if (m) { const src = m[1] === 'q' ? st.items : st.concepts; out[k] = { epoch: st.epoch, items: Object.fromEntries(Object.entries(src).filter(([id]) => subjOf(id) === m[2])) }; }
      else if (k === 'main') out[k] = { epoch: st.epoch, days: st.days, skill: st.skill };
      else if (k === 'exams') out[k] = { epoch: st.epoch, exams: Object.fromEntries(Object.values(st.exams).sort((a, b) => b.t - a.t).slice(0, 400).map((e, i) => [e.id, i < 60 ? e : Object.assign({}, e, { r: [] })])) };
    });
    return out;
  }
  function docKeys(bank) { return ['main', 'exams'].concat(bank.subjects.flatMap(s => ['q-' + s.id, 'c-' + s.id])); }
  function fromDocs(docs) {
    const s = newState('x'); s.epoch = Math.max(0, ...Object.values(docs).map(d => +d.epoch || 0));
    Object.entries(docs).forEach(([k, d]) => {
      if ((+d.epoch || 0) !== s.epoch) return;
      if (k[0] === 'q') Object.assign(s.items, d.items); else if (k.startsWith('c-')) Object.assign(s.concepts, d.items);
      else if (k === 'main') { s.days = d.days || {}; s.skill = d.skill || {}; } else if (k === 'exams') s.exams = d.exams || {};
    });
    return s;
  }
  return { rnd, DAY, shuffle, uid, dayKey, dayStart, makeBank, newState, normalize, review, recordQuestion, recordConcept, toggleFlag, itemLevel, conceptLevel, groupLevel, inMistakes, mistakes, isDue, TYPES, conceptTypes, genConcept, view, gloss, filterQ, filterC, newSession, advance, answer, remaining, newExam, submitExam, totals, overview, subjectStats, weaknesses, mergeInto, mergeRec, parseBackup, backup, stable, toDocs, docKeys, fromDocs, subjOf };
});
