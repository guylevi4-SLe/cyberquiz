/* CyberQuiz screens. Every text from the bank goes through esc() or rich(). */
(function () {
  'use strict';
  const E = window.CQ, Store = window.CQStore;
  const $ = (s, r) => (r || document).querySelector(s);
  const main = $('#main'), dlg = $('#dlg');
  let bank;
  const st = () => Store.state;
  const LV = ['לא תורגל', 'שליטה נמוכה', 'שליטה חלקית', 'שליטה גבוהה'];
  const DIFF = ['מותאם אליי', 'קל', 'בינוני', 'קשה'];
  const pct = (a, b) => b ? Math.round(a / b * 100) : 0;

  /* ---------- text ---------- */
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const HEB = /[\u0590-\u05ff]/;
  // Text between Hebrew words (names, commands, expressions) keeps its own left-to-right order, so "C#", "p + 1" and "x > 3" read correctly
  const OPEN = { '(': ')', '[': ']', '{': '}' };
  function ltrRun(seg) {
    let a = 0, b = seg.length;
    const lead = /^(?:[\s,;:?!]|\.(?![\w\/.])|-\s)+/.exec(seg); if (lead) a = lead[0].length;
    const trail = /(?:[\s,;:?!.]|\s-)+$/.exec(seg.slice(a)); if (trail) b = a + trail.index;
    for (let again = true; again && b > a;) { // a bracket or quote that closes in the Hebrew part stays outside
      again = false; const s = seg.slice(a, b), n = c => s.split(c).length - 1, f = s[0], l = s[s.length - 1];
      if (OPEN[l]) { b--; again = true; } else if (OPEN[f] && n(f) > n(OPEN[f])) { a++; again = true; } else if (')]}'.includes(l) && n(l) > n(Object.keys(OPEN).find(k => OPEN[k] === l))) { b--; again = true; }
      else if (n('"') % 2 && f === '"') { a++; again = true; } else if (n('"') % 2 && l === '"') { b--; again = true; }
      if (again) { while (a < b && /[\s,;:]/.test(seg[a])) a++; while (b > a && /[\s,;:?!.]/.test(seg[b - 1])) b--; }
    }
    const s = seg.slice(a, b);
    return /[^\s"'()\u05be-]/.test(s) ? esc(seg.slice(0, a)) + `<bdi dir="ltr">${esc(s)}</bdi>` + esc(seg.slice(b)) : esc(seg);
  }
  // Every item between two commas (or other sentence marks) is a run of its own, so in "FTP בפורט 22, SFTP בפורט 21" the comma and the
  // order follow the Hebrew. Inside brackets nothing is split, "f(2, 3)" and "[1, 2]" stay whole, except a list of names: "(TCP, UDP)".
  // Code with a bare comma, semicolon or colon in it is written in the bank between backticks.
  const NAMES = /^[A-Z][^()[\]{},;=]*(?:, [A-Z][^()[\]{},;=]*)+$/;
  function splitRun(seg) {
    const out = [], open = [], pair = new Map(); let from = 0;
    for (let i = 0; i < seg.length; i++) { // brackets that close in the Hebrew part do not count
      if (OPEN[seg[i]]) open.push(i); else if (')]}'.includes(seg[i])) { const k = open.map(j => OPEN[seg[j]]).lastIndexOf(seg[i]); if (k >= 0) { pair.set(open[k], i); open.length = k; } }
    }
    const cut = i => { if (i > from) out.push(seg.slice(from, i)); from = i; };
    for (let i = 0; i < seg.length; i++) {
      if (pair.has(i)) {
        const end = pair.get(i);
        if (seg[i] === '(' && (!i || /\s/.test(seg[i - 1])) && NAMES.test(seg.slice(i + 1, end))) { cut(i); cut(i + 1); out.push(...splitRun(seg.slice(i + 1, end))); from = end; cut(end + 1); }
        i = end;
      } else if (/[.,?!:;]/.test(seg[i]) && /\s/.test(seg[i + 1] || '')) cut(i + 1);
    }
    cut(seg.length); return out;
  }
  function rich(s) {
    return String(s).split(/(`[^`]+`)/).map(p => p.length > 2 && p[0] === '`' && p.endsWith('`') ? `<code dir="ltr">${esc(p.slice(1, -1))}</code>`
      : p.split(/(\([\u0590-\u05ff -]+(?: [A-Z]+)?\))/).map((h, k) => k % 2 ? h : hebrewRuns(h)).join('')).join(''); // a Hebrew word in brackets stands between two English runs
  }
  function hebrewRuns(p) {
    return p.split(/([\u0590-\u05ff]+)/).map((x, i) => i % 2 ? x : splitRun(x).map(ltrRun).join('')).join('');
  }
  const KW = {
    python: 'def|return|for|in|if|else|elif|while|class|import|from|as|with|try|except|finally|raise|lambda|yield|not|and|or|is|None|True|False|global|nonlocal|pass|break|continue|assert|del|async|await|match|case',
    c: 'int|char|void|return|for|if|else|while|do|struct|sizeof|const|static|unsigned|long|short|float|double|switch|case|break|continue|typedef|enum|union|extern|NULL|volatile|goto|default|signed|uint8_t|uint32_t|size_t',
    csharp: 'using|var|int|string|bool|void|class|struct|interface|record|public|private|protected|internal|static|readonly|const|new|return|for|foreach|in|if|else|while|do|switch|case|break|continue|try|catch|finally|throw|async|await|null|true|false|this|base|override|virtual|abstract|sealed|out|ref|params|is|as|get|set|init|yield|lock|delegate|event|where|decimal|double|long|object|namespace|when|default|byte|char|enum|checked|unchecked',
    js: 'const|let|var|function|return|for|of|in|if|else|while|class|new|this|async|await|try|catch|finally|throw|null|undefined|true|false|typeof|import|export|from|default|extends',
    bash: 'if|then|else|fi|for|do|done|while|in|case|esac|function|echo|export|local|return|exit|sudo'
  };
  KW.javascript = KW.js; KW.cs = KW.csharp; KW.py = KW.python; KW.sh = KW.bash;
  function code(src, lang) {
    const hash = /py|bash|sh|conf|yaml|ini|text|cron/.test(lang || ''), kw = KW[lang] ? new RegExp('^(?:' + KW[lang] + ')$') : null;
    const re = new RegExp(`(${hash ? '(?:^|(?<=\\s))#[^\\n]*' : '//[^\\n]*|/\\*[\\s\\S]*?\\*/'})|("(?:\\\\.|[^"\\\\\\n])*"|'(?:\\\\.|[^'\\\\\\n])*')|(\\b\\d[\\w.]*)|([A-Za-z_]\\w*)`, 'gm');
    let out = '', i = 0, m;
    while ((m = re.exec(src))) { out += esc(src.slice(i, m.index)); const c = m[1] ? 'c' : m[2] ? 's' : m[3] ? 'n' : kw && kw.test(m[4]) ? 'k' : ''; out += c ? `<span class="${c}">${esc(m[0])}</span>` : esc(m[0]); i = m.index + m[0].length; }
    return `<pre tabindex="0" aria-label="קטע קוד">${out + esc(src.slice(i))}</pre>`;
  }
  const P = {
    home: '<path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z"/>', play: '<path d="M7 4.5v15l12-7.5z"/>', book: '<path d="M5 4h10a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3zM5 17a3 3 0 0 1 3-3h10M9 8h5"/>', chart: '<path d="M4 20h16M7 16v-5M12 16V6M17 16v-8"/>', gear: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
    flag: '<path d="M6 21V4h11l-2 4 2 4H6"/>', x: '<path d="M6 6l12 12M18 6L6 18"/>', ok: '<path d="M5 12.5l4.5 4.5L19 7.5"/>', back: '<path d="M9 5l7 7-7 7"/>', target: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/>', layers: '<path d="M12 4l8 4-8 4-8-4zM4 12l8 4 8-4M4 16l8 4 8-4"/>', redo: '<path d="M5 12a7 7 0 1 1 2 5M5 19v-4h4"/>', clock: '<circle cx="12" cy="13" r="7"/><path d="M12 9v4l3 2M10 3h4"/>', idea: '<path d="M9 18h6M10 21h4M8 14a6 6 0 1 1 8 0l-1 2H9z"/>', list: '<path d="M9 6h11M9 12h11M9 18h11M4 6h.5M4 12h.5M4 18h.5"/>',
    l0: '<circle cx="12" cy="12" r="8" stroke-dasharray="3 4"/>', l1: '<path d="M12 4l9 16H3zM12 10v4M12 17v.2"/>', l2: '<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5v17a8.5 8.5 0 0 0 0-17z" fill="currentColor"/>', l3: '<circle cx="12" cy="12" r="8.5"/><path d="M8 12.5l3 3 5-6"/>'
  };
  const ic = n => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${P[n]}</svg>`;
  const lv = (l, t) => `<span class="lv l${l}">${ic('l' + l)}${t || LV[l]}</span>`;
  const bar = by => { const n = by.reduce((a, b) => a + b, 0) || 1; return `<div class="bar" role="img" aria-label="${[3, 2, 1, 0].map(i => by[i] + ' ' + LV[i]).join(', ')}">${[3, 2, 1, 0].filter(i => by[i]).map(i => `<i class="b${i}" style="flex:${by[i] / n}"></i>`).join('')}</div>`; };
  /* what each colour says about one question (q) or one concept (c), next to the percentage people compare it with */
  const KEY = {
    q: ['עוד לא ענית על השאלה', 'טעית בפעם האחרונה שענית', 'ענית נכון, וצריך לענות נכון שוב ביום אחר', 'ענית נכון שוב ביום אחר, אז זה נשמר בזיכרון'],
    c: ['עוד לא תרגלת את המושג', 'היו טעויות, ועוד אין מספיק תשובות נכונות', 'יש תשובות נכונות, וצריך עוד, גם ביום אחר', 'לפחות שלוש תשובות נכונות, בשני ימים שונים']
  };
  const COLOR = ['אפור', 'אדום', 'צהוב', 'ירוק'];
  const legend = () => `<div class="legend">${[0, 1, 2, 3].map(i => lv(i)).join('')}</div>`;
  const key = k => `<div class="key"><p>אחוז ההצלחה אומר כמה מהתשובות היו נכונות. הצבע אומר אם זה גם נשמר בזיכרון, ולכן אפשר להצליח הרבה ועדיין להיות בצהוב.</p><ul>${[3, 2, 1, 0].map(i => `<li>${lv(i, COLOR[i])}<span><b>${LV[i]}:</b> ${KEY[k][i]}</span></li>`).join('')}</ul></div>`;
  const ONE = ['', 'אחת אדומה', 'אחת צהובה', 'אחת ירוקה'], MANY = ['', 'אדומות', 'צהובות', 'ירוקות'];
  const counts = by => by[1] + by[2] + by[3] === 0 ? '' : `<span class="cnt">${[3, 2, 1].filter(i => by[i]).map(i => lv(i, `<span>${nq(by[i], ONE[i], MANY[i])}</span>`)).join('')}</span>`;
  function toGreen(g) {
    if (!g.practiced) return '';
    if (g.level === 3) return '<span class="mut sm">הנושא בירוק. חזרה מדי פעם תשמור עליו.</span>';
    const steps = [
      g.fresh && `לענות נכון על ${nq(g.fresh, 'שאלה חדשה אחת', 'שאלות חדשות')}`,
      g.again && `לענות נכון שוב, ביום אחר, על ${nq(g.again, 'שאלה צהובה אחת', 'שאלות צהובות')}`,
      g.red && `להעביר לירוק גם ${nq(g.red, 'שאלה אדומה אחת', 'שאלות אדומות')}`
    ].filter(Boolean);
    return `<span class="sm"><b>כדי להגיע לירוק:</b> ${steps.join(', ואז ')}.</span>`;
  }
  const fdate = t => new Date(t).toLocaleDateString('he-IL', { day: 'numeric', month: 'numeric', year: '2-digit' }) + ' ' + new Date(t).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' });
  const dur = ms => { const s = Math.max(0, Math.round(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60); return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s % 60).padStart(2, '0'); };
  const nq = (n, one, many) => n === 1 ? one : `<span class="num">${n}</span> ${many}`;
  let tt; function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), 2600); }
  function dialog(html) { dlg.innerHTML = html; if (!dlg.open) dlg.showModal(); }
  dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });

  /* ---------- routes ---------- */
  const NAV = [['home', 'בית', 'home'], ['practice', 'תרגול', 'play'], ['dict', 'מילון', 'book'], ['progress', 'התקדמות', 'chart'], ['prefs', 'הגדרות', 'gear']];
  let route = '', shown = '';
  const go = r => { if (location.hash === '#' + r) render(); else location.hash = r; };
  window.addEventListener('hashchange', () => { if (!bank) return; /* still loading: start() renders the current address */ if (dlg.open) dlg.close(); render(); checkUpdate(); });
  function render() {
    const h = decodeURIComponent(location.hash.slice(1)) || 'home', [name, arg] = h.split('-'); route = h; if (name !== 'quiz') look = null;
    const f = VIEWS[name] || VIEWS.home, focus = name === 'quiz' || name === 'exam';
    document.body.classList.toggle('focus', focus);
    $('nav.main').innerHTML = '<div class="brand"><b>Cyber</b>Quiz</div>' + NAV.map(([id, t, i]) => `<a href="#${id}"${name === id || (id === 'practice' && ['setup', 'quiz', 'exam', 'done', 'result'].includes(name)) ? ' aria-current="page"' : ''}>${ic(i)}<span>${t}</span></a>`).join('');
    clearInterval(tick);
    main.innerHTML = f(arg) || '';
    if (after) { const a = after; after = null; a(); }
    if (shown !== h) { if (shown) { window.scrollTo(0, 0); main.focus({ preventScroll: true }); } shown = h; }
  }
  let after = null, tick = 0;

  /* ---------- home ---------- */
  const MODES = {
    smart: ['תרגול חכם', 'טעויות קודמות, נקודות חולשה ושאלות חדשות, לפי מה שהכי נחוץ לך עכשיו.', 'target'],
    topic: ['תרגול לפי נושא', 'בחירת נושא אחד או יותר, ואפשר להתמקד בתתי נושאים.', 'layers'],
    mixed: ['תרגול מעורב', 'שאלות מכל הנושאים במידה שווה.', 'play'],
    concepts: ['תרגול מושגים', 'משמעות, תפקיד, זיהוי במצב אמיתי והבדלים בין מושגים דומים.', 'idea'],
    mistakes: ['חזרה על טעויות', 'שאלות ומושגים שטעית בהם, לפי נושא, ומה שסימנת בעצמך.', 'redo'],
    exam: ['סימולציית מיון', 'תשובות והסברים רק בסוף, עם הגבלת זמן לבחירתך.', 'clock']
  };
  function modeList() {
    return `<div class="modes">${Object.entries(MODES).map(([k, [t, d, i]]) => `<a href="#setup-${k}">${ic(i)}<span><b>${t}</b><span class="mut sm">${d}</span></span></a>`).join('')}
    </div>`;
  }
  function resumeCard() {
    const a = st().active; if (!a || a.done) return '';
    if (a.kind === 'exam') return `<section class="card row sb"><div><h2>יש סימולציה פתוחה</h2><p class="mut">${a.seq.filter(x => x.ans != null).length} מתוך ${a.seq.length} שאלות נענו.${a.end ? ' השעון ממשיך לרוץ.' : ''}</p></div><a class="btn p" href="#exam">חזרה לסימולציה</a></section>`;
    return `<section class="card row sb"><div><h2>יש תרגול שלא הסתיים</h2><p class="mut">${MODES[a.opt.mode][0]}, נשארו ${E.remaining(a) + (a.seq[a.pos].ans == null ? 1 : 0)} שאלות.</p></div><a class="btn p" href="#quiz">המשך תרגול</a></section>`;
  }
  const waiting = o => 'ממתינים לחזרה: ' + [o.dueQ && nq(o.dueQ, 'שאלה אחת', 'שאלות'), o.dueC && nq(o.dueC, 'מושג אחד', 'מושגים')].filter(Boolean).join(', ');
  function recs(o, w) {
    const r = [], now = Date.now();
    if (o.dueQ + o.dueC && o.t.q + o.t.c) r.push(['חזרה על מה שהגיע זמנו', `${waiting(o)}. עדיף להתחיל בהם.`, 'start:smart']);
    w.subs.slice(0, 2).forEach(x => r.push([`לחזק את ${rich(x.name)}`, `${rich(x.sname)}: טעויות ב־${x.wrong} מתוך ${x.practiced} שאלות שתרגלת.`, `sub:${x.s}/${x.sub}`]));
    if (w.concepts.length) r.push(['לחזק מושגים חלשים', w.concepts.slice(0, 4).map(c => `<bdi dir="ltr">${esc(c.n)}</bdi>`).join(', ') + (w.concepts.length > 4 ? ' ועוד.' : '.'), 'weakc']);
    const pr = bank.concepts.filter(c => c.p), left = pr.filter(c => { const x = st().concepts[c.id]; return !x || x.n + x.qn < 5; });
    if (left.length) r.push(['מומלצים לחיזוק', `${left.length} מתוך ${pr.length} המושגים שסומנו מראש עוד לא תורגלו מספיק. הם יופיעו לעיתים קרובות בתרגול החכם.`, 'prio']);
    const s = E.subjectStats(st(), bank).filter(x => !x.practiced);
    if (s.length && s.length < 8) r.push([`להתחיל את ${rich(s[0].name)}`, 'עדיין לא ענית על אף שאלה בנושא הזה.', `subj:${s[0].id}`]);
    const ex = Object.values(st().exams).sort((a, b) => b.t - a.t)[0];
    if (o.t.q >= 60 && (!ex || now - ex.t > 7 * E.DAY)) r.push(['לעשות סימולציה', ex ? 'עבר יותר משבוע מאז הסימולציה האחרונה.' : 'תרגלת מספיק כדי לבדוק את עצמך בתנאי מבחן.', 'go:setup-exam']);
    return r;
  }
  const recList = r => `<ul class="list">${r.map(([t, d, a]) => `<li><div class="g"><b>${t}</b><p class="mut sm">${d}</p></div><button class="btn" data-a="rec" data-v="${esc(a)}">תרגול</button></li>`).join('')}</ul>`;
  const VIEWS = {
    home() {
      const now = Date.now(), o = E.overview(st(), bank, now), w = E.weaknesses(st(), bank), fresh = !(o.t.q + o.t.c), today = o.t.byDay[E.dayKey(now)];
      const wait = o.dueQ + o.dueC;
      return `<div class="wrap"><h1 class="sr">CyberQuiz</h1>${resumeCard()}
      <section class="hero"><div class="stack"><h2 style="font-size:24px">${fresh ? 'מתחילים בתרגול חכם' : wait ? 'הגיע הזמן לחזרה' : 'ממשיכים לתרגל'}</h2>
      <p>${fresh ? 'הנושאים שסומנו מראש לחיזוק יופיעו לעיתים קרובות. הרמה תשתנה לפי התשובות שלך.' : wait ? `${waiting(o)}.` : 'אין כרגע חזרות שממתינות. התרגול יתמקד בחומר חדש ובנקודות החולשה.'}</p></div>
      <div class="row"><button class="btn p" data-a="rec" data-v="start:smart">20 שאלות עכשיו</button><a class="btn q" href="#setup-smart">שינוי ההגדרות</a></div>
      ${today ? `<p class="mut sm">היום: ${nq(today.q, 'שאלה אחת', 'שאלות')}, ${nq(today.c, 'תרגול מושג אחד', 'תרגולי מושגים')}, ${pct(today.qc + today.cc, today.q + today.c)}% הצלחה.</p>` : ''}</section>
      <section class="stack"><h2>מצבי תרגול</h2>${modeList()}</section>
      ${fresh ? '' : `<section class="stack"><h2>המלצות בשבילך</h2>${recList(recs(o, w).slice(0, 4))}</section>`}
      <section class="stack"><div class="row sb"><h2>שליטה לפי נושא</h2><a class="btn q" href="#progress">פירוט מלא</a></div>${subjects(false)}${legend()}</section></div>`;
    },
    practice() { return `<div class="wrap"><h1>במה מתרגלים?</h1>${resumeCard()}${modeList()}<a class="btn" href="#dict">${ic('book')} מילון המושגים</a></div>`; },
    setup(mode) { return setup(MODES[mode] ? mode : 'smart'); },
    quiz: quizView, exam: examView, done: doneView, result: resultView, dict: dictView, progress: progressView, prefs: prefsView
  };

  /* ---------- setup ---------- */
  let form = null;
  function setup(mode, keep) {
    if (!keep || !form || form.mode !== mode) { const p = (st().settings.last || {})[mode] || {}; form = Object.assign({ mode, n: mode === 'exam' ? 40 : 20, diff: 0, code: 'yes', subjects: [], subs: [], time: 'q60', minutes: 40 }, p, { mode }); }
    const f = form, chip = (k, v, t) => { const on = Array.isArray(f[k]) ? f[k].includes(v) : f[k] === v; return `<button type="button" class="chip" data-a="set" data-k="${k}" data-v="${esc(v)}" aria-pressed="${on}">${t}</button>`; };
    const o = E.overview(st(), bank, Date.now()), isC = mode === 'concepts';
    let avail, miss = mode === 'mistakes', missUi = '';
    if (miss) {
      const list = (what, all) => E.mistakes(st(), bank, all ? { what } : { what, diff: f.diff, code: f.code }), tot = { wr: list('wr', 1).length, f: list('f', 1).length };
      if (!['wr', 'f', 'all'].includes(f.what) || (f.what !== 'all' && !tot[f.what]) || !tot.f) f.what = tot.wr || !tot.f ? 'wr' : 'f';
      const by = {}; list(f.what).forEach(x => { by[x.s] = (by[x.s] || 0) + 1; }); const sum = Object.values(by).reduce((a, b) => a + b, 0);
      if (!keep) f.subjects = f.subjects.filter(s => by[s]); // a subject chosen last time that has nothing left
      const c = n => ` <b class="num">${n}</b>`;
      missUi = (tot.f ? `<fieldset><legend>על מה לחזור</legend><div class="chips">${tot.wr ? chip('what', 'wr', 'טעויות' + c(tot.wr)) : ''}${chip('what', 'f', 'מה שסימנתי בדגל' + c(tot.f))}${tot.wr ? chip('what', 'all', 'שניהם' + c(list('all', 1).length)) : ''}</div></fieldset>` : '') +
        `<fieldset><legend>נושאים</legend><div class="chips"><button type="button" class="chip" data-a="set" data-k="subjects" data-v="" aria-pressed="${!f.subjects.length}">כל הנושאים${c(sum)}</button>${bank.subjects.map(s => chip('subjects', s.id, rich(s.name) + c(by[s.id] || 0)).replace('<button', by[s.id] || f.subjects.includes(s.id) ? '<button' : '<button disabled')).join('')}</div><p class="mut sm" style="margin-top:10px">המספר ליד כל נושא הוא כמה ${f.what === 'wr' ? 'טעויות מחכות' : 'פריטים מחכים'} בו לחזרה, שאלות ומושגים יחד. אפשר לבחור כמה נושאים.</p></fieldset>`;
    }
    const opt = toOpt(f); if (miss) avail = E.mistakes(st(), bank, opt).length;
    else avail = (isC ? E.filterC : E.filterQ)(bank, opt).length;
    if (miss && !E.mistakes(st(), bank, {}).length) return `<div class="wrap nar"><h1>${MODES[mode][0]}</h1><div class="card empty"><h2>אין כרגע טעויות לחזרה</h2><p class="mut">שאלות ומושגים שתטעה בהם, או שתסמן בדגל בזמן התרגול, יחכו לך כאן.</p><a class="btn p" href="#setup-smart">לתרגול חכם</a></div></div>`;
    const need = mode === 'topic' && !f.subjects.length;
    const subsUi = mode === 'topic' && f.subjects.length ? `<fieldset><legend>תתי נושאים <span class="mut sm">(ללא בחירה: הכול)</span></legend>${f.subjects.map(s => `<div class="stack" style="margin-bottom:14px"><span class="mut sm">${rich(bank.subjectName[s])}</span><div class="chips">${Object.keys(bank.subs[s]).filter(k => bank.questions.some(q => q.s === s && q.sub === k)).map(k => chip('subs', s + '/' + k, rich(bank.subName(s, k)))).join('')}</div></div>`).join('')}</fieldset>` : '';
    return `<div class="wrap nar"><div class="stack"><h1>${MODES[mode][0]}</h1><p class="mut">${MODES[mode][1]}</p></div>
    <div class="stack l">${missUi}
    ${['topic', 'concepts', 'exam'].includes(mode) ? `<fieldset><legend>נושאים${mode === 'topic' ? '' : ' <span class="mut sm">(ללא בחירה: הכול)</span>'}</legend><div class="chips">${bank.subjects.map(s => chip('subjects', s.id, rich(s.name))).join('')}</div></fieldset>${subsUi}` : ''}
    <fieldset><legend>כמה שאלות</legend><div class="chips">${(mode === 'exam' ? [20, 40, 60, 80] : [10, 20, 30, 50]).map(n => chip('n', n, n)).join('')}</div></fieldset>
    <fieldset><legend>רמת קושי</legend><div class="chips">${DIFF.map((d, i) => chip('diff', i, i === 0 && ['exam', 'mistakes'].includes(mode) ? 'כל הרמות' : d)).join('')}</div></fieldset>
    ${isC ? '' : `<fieldset><legend>שאלות עם קוד</legend><div class="chips">${chip('code', 'yes', 'לכלול')}${chip('code', 'no', 'בלי קוד')}${chip('code', 'only', 'רק קוד')}</div></fieldset>`}
    ${mode === 'exam' ? `<fieldset><legend>הגבלת זמן</legend><div class="chips">${chip('time', 'none', 'ללא')}${chip('time', 'q60', 'דקה לשאלה')}${chip('time', 'q90', 'דקה וחצי לשאלה')}${chip('time', 'own', 'זמן אחר')}</div>${f.time === 'own' ? `<label class="f" style="max-width:180px;margin-top:12px">דקות לכל המבחן<input type="number" inputmode="numeric" min="1" max="300" value="${f.minutes}" data-in="minutes"></label>` : ''}</fieldset>` : ''}
    </div>
    <div class="stack"><button class="btn p" data-a="start" ${need || !avail ? 'disabled' : ''}>${mode === 'exam' ? 'התחלת הסימולציה' : 'התחלת התרגול'}</button>
    <p class="mut sm" style="text-align:center">${need ? 'צריך לבחור לפחות נושא אחד.' : !avail ? 'אין שאלות שמתאימות לבחירה הזאת.' : avail < f.n && mode !== 'smart' ? `יש ${avail} ${isC ? 'מושגים שמתאימים' : miss ? 'פריטים שמתאימים' : 'שאלות שמתאימות'} לבחירה, וזה מה שיופיע בתרגול.` : mode === 'exam' && opt.minutes ? `${Math.min(f.n, avail)} שאלות ב־${opt.minutes} דקות.` : 'שאלה שטועים בה חוזרת בהמשך התרגול, בנוסף למספר שבחרת.'}</p></div></div>`;
  }
  function toOpt(f) {
    const o = { mode: f.mode, n: f.n, diff: f.diff, code: f.code };
    if (['topic', 'concepts', 'exam', 'mistakes'].includes(f.mode)) o.subjects = f.subjects;
    if (f.mode === 'mistakes') o.what = f.what;
    if (f.mode === 'topic') { o.subs = f.subs.filter(x => f.subjects.includes(x.split('/')[0])); const c = new Set(o.subs.map(x => x.split('/')[0])); if (o.subs.length) f.subjects.filter(s => !c.has(s)).forEach(s => Object.keys(bank.subs[s]).forEach(k => o.subs.push(s + '/' + k))); }
    if (f.concepts) o.concepts = f.concepts;
    if (f.mode === 'exam') { const m = Math.min(300, Math.max(1, Math.round(+f.minutes) || 40)); o.minutes = f.time === 'none' ? 0 : f.time === 'own' ? m : Math.round(Math.min(f.n, E.filterQ(bank, o).length) * (f.time === 'q90' ? 1.5 : 1)); }
    return o;
  }
  function begin(opt) {
    const run = () => {
      const now = Date.now(), s = opt.mode === 'exam' ? E.newExam(st(), bank, opt, now) : E.newSession(st(), bank, opt, now);
      if (!s.seq.length) return toast('אין שאלות שמתאימות לבחירה הזאת.');
      st().active = s; Store.save(); go(opt.mode === 'exam' ? 'exam' : 'quiz');
    };
    const a = st().active;
    if (a && !a.done && a.seq.some(x => x.ans != null)) { pending = run; dialog(`<div class="stack l"><h2>${a.kind === 'exam' ? 'יש סימולציה פתוחה' : 'יש תרגול שלא הסתיים'}</h2><p>${a.kind === 'exam' ? 'אם תתחיל משהו חדש, הסימולציה הפתוחה תימחק בלי ציון.' : 'אם תתחיל משהו חדש, התרגול הקודם ייסגר. התשובות שכבר נתת נשמרו.'}</p><div class="row"><button class="btn p" data-a="pend">להתחיל חדש</button><a class="btn" href="#${a.kind === 'exam' ? 'exam' : 'quiz'}">לחזור לקודם</a></div></div>`); } else run();
  }
  let pending = null;
  function recommend(v) {
    const [k, x] = v.split(':'), base = { n: 20, diff: 0, code: 'yes' };
    if (k === 'start') begin(Object.assign(base, { mode: x }));
    else if (k === 'go') go(x);
    else if (k === 'sub') begin(Object.assign(base, { mode: 'topic', n: 10, subjects: [x.split('/')[0]], subs: [x] }));
    else if (k === 'subj') begin(Object.assign(base, { mode: 'topic', subjects: [x] }));
    else if (k === 'weakc') begin(Object.assign(base, { mode: 'concepts', concepts: E.weaknesses(st(), bank).concepts.slice(0, 20).map(c => c.id) }));
    else if (k === 'prio') begin(Object.assign(base, { mode: 'concepts', concepts: bank.concepts.filter(c => c.p).map(c => c.id) }));
    else if (k === 'con') begin(Object.assign(base, { mode: 'topic', n: 10, concepts: [x] }));
    else if (k === 'conq') begin(Object.assign(base, { mode: 'concepts', concepts: [x] }));
    else if (k === 'mist') begin({ mode: 'mistakes', what: 'wr', n: 20, diff: 0, code: 'yes' });
  }

  /* ---------- a question ---------- */
  const heName = c => bank.he[c.n] || bank.he[c.n.replace(/ \(.*\)$/, '')] || ''; // common Hebrew word for a concept's name
  const heTag = c => heName(c) ? ` <span class="mut he">(${esc(heName(c))})</span>` : '';
  function optText(v, i, reveal) {
    const a = v.a[i];
    if (Array.isArray(a)) return a.map((t, j) => `<span class="p"><b><bdi dir="ltr">${esc(v.pair[j])}</bdi>:</b> ${rich(t)}</span>`).join('');
    const extra = reveal && v.names ? `<span class="p mut sm">${rich('זה ' + v.names[i])}</span>` : '';
    const g = /^([^\u0590-\u05ff]+) \(([^()]*[\u0590-\u05ff][^()]*)\)$/.exec(a); // an English option with its Hebrew word
    if (g && !/[(,]/.test(g[1])) return `<span class="p"><bdi dir="ltr">${esc(g[1].replace(/`/g, ''))}</bdi> <span class="mut he">(${esc(g[2])})</span></span>` + extra;
    if (!HEB.test(a)) return `<span class="ltr"${v.kind === 'c' || v.a.some(x => /[A-Za-z] \([\u0590-\u05ff]/.test(x)) ? ' style="font-family:inherit;font-size:inherit"' : ''}>${esc(a.replace(/`/g, ''))}</span>` + extra;
    return `<span class="p">${rich(a)}</span>` + extra;
  }
  function question(step, v, o) {
    v = E.gloss(bank, v, o.reveal);
    const it = (v.kind === 'q' ? st().items : st().concepts)[v.id], done = o.reveal;
    const cls = i => !done ? step.ans === i ? ' sel' : '' : i === 0 ? ' ok' : step.ans === i ? ' no1' : ' dim';
    const order = step.o.concat([-1]);
    return `<div class="stack l"><div class="row sb" style="flex-wrap:nowrap;align-items:flex-start"><div class="meta" style="padding-top:10px"><span>${rich(bank.subjectName[v.s])}</span><span>${rich(bank.subName(v.s, v.sub))}</span><span>${DIFF[v.d]}</span>${v.kind === 'c' ? '<span>תרגול מושג</span>' : ''}${step.rep ? '<span class="tag">חזרה על טעות</span>' : ''}</div>
    <button class="ib" data-a="flag" data-k="${v.kind}" data-v="${esc(v.id)}" aria-pressed="${!!(it && it.f)}" aria-label="סימון לחזרה" title="סימון לחזרה">${ic('flag')}</button></div>
    <h2 class="qtext" id="qt" tabindex="-1">${rich(v.q)}</h2>${v.quote ? `<blockquote>${rich(v.quote)}</blockquote>` : ''}${v.code ? code(v.code, v.lang) : ''}
    <div class="opts" role="group" aria-labelledby="qt">${order.map((i, n) => `<button class="opt${i === -1 ? ' dk' : ''}${i === -1 && done && step.ans === -1 ? ' no1' : cls(i)}" data-a="ans" data-v="${i}" ${done ? 'disabled' : ''}${o.exam ? ` aria-pressed="${step.ans === i}"` : ''}><span class="no">${done && i === 0 ? ic('ok') : done && step.ans === i ? ic('x') : n + 1}</span><span class="tx">${i === -1 ? 'לא יודע' : optText(v, i, done)}${done && i === 0 ? '<span class="sr"> (התשובה הנכונה)</span>' : ''}</span></button>`).join('')}</div></div>`;
  }
  const linked = v => v.kind === 'q' && v.concepts.length ? `<div class="chips">${v.concepts.map(c => `<button class="btn q sm" data-a="con" data-v="${esc(c)}"><bdi dir="ltr">${esc(bank.c.get(c).n)}</bdi></button>`).join('')}</div>` : '';
  function feedback(step, v, open) {
    const ok = step.ans === 0, i = step.ans;
    let why = `<p>${rich(E.gloss(bank, v, true).e)}</p>`;
    if (!ok && i > 0 && v.defs) why += `<p class="sm">${rich('בחרת ' + v.a[i] + ': ' + v.defs[i])}</p>`;
    if (ok) return `<div class="fb g" role="status"><div class="t">${ic('ok')}נכון</div><details class="acc"${open ? ' open' : ''}><summary>הצגת הסבר</summary><div class="stack">${why}${linked(v)}</div></details></div>`;
    return `<div class="fb b" role="status"><div class="t">${ic('x')}${i === -1 ? 'לא נורא, זו הדרך ללמוד' : 'לא נכון'}</div><p><b>התשובה הנכונה:</b> ${Array.isArray(v.a[0]) ? 'מסומנת למעלה.' : HEB.test(v.a[0]) ? rich(v.a[0]) : `<bdi dir="ltr">${esc(v.a[0].replace(/`/g, ''))}</bdi>`}</p>${why}${linked(v)}</div>`;
  }

  /* ---------- practice ---------- */
  function current() { const s = st().active; if (!s) return null; const step = s.seq[s.pos]; const v = step && E.view(bank, step); return { s, step, v }; }
  // Looking back at answered questions. View only: it is never saved and never touches the session's position.
  let look = null; // { s: session, i: index in s.seq }
  const lookBack = s => { let i = (look ? look.i : s.pos) - 1; while (i >= 0 && !E.view(bank, s.seq[i])) i--; return i; };
  function turn(d) {
    const s = st().active; if (!s || s.kind !== 'practice') return;
    clearTimeout(auto); let i = lookBack(s);
    if (d > 0) { i = look ? look.i + 1 : s.pos; while (i < s.pos && !E.view(bank, s.seq[i])) i++; }
    if (i < 0) return;
    look = i < s.pos ? { s, i } : null; render(); window.scrollTo(0, 0); const q = $('#qt'); q && q.focus({ preventScroll: true });
  }
  function lookView(s) {
    const step = s.seq[look.i], v = E.view(bank, step);
    return `<div class="wrap nar"><h1 class="sr">צפייה בשאלה קודמת</h1><div class="qtop"><button class="ib" data-a="leave" aria-label="יציאה מהתרגול" title="יציאה. התרגול נשמר">${ic('x')}</button><div class="pg row sb sm mut num"><span>צפייה בשאלה ${look.i + 1}</span><button class="btn q sm" data-a="now">חזרה לשאלה ${s.pos + 1}</button></div></div>
    ${question(step, v, { reveal: true })}${feedback(step, v, true)}<div class="next"><button class="btn" data-a="back" ${lookBack(s) < 0 ? 'disabled' : ''}>הקודמת</button><button class="btn p" data-a="fwd" id="nx">הבאה</button></div></div>`;
  }
  function quizView() {
    const c = current();
    if (!c || c.s.kind !== 'practice') { after = () => go('practice'); return ''; }
    if (c.s.done) { after = () => go('done'); return ''; }
    if (look && (look.s !== c.s || look.i >= c.s.pos)) look = null;
    if (look) return lookView(c.s);
    if (!c.v) { after = () => next(); return ''; } // the item left the bank in an update
    const { s, step, v } = c, answered = s.seq.filter(x => x.ans != null).length, left = E.remaining(s), tot = s.seq.length + left, done = step.ans != null;
    const right = s.seq.filter(x => x.ans === 0).length;
    return `<div class="wrap nar"><h1 class="sr">${MODES[s.opt.mode][0]}</h1><div class="qtop"><button class="ib" data-a="leave" aria-label="יציאה מהתרגול" title="יציאה. התרגול נשמר">${ic('x')}</button><div class="pg stack" style="gap:6px"><div class="row sb sm mut num"><span>שאלה ${s.pos + 1} מתוך ${tot}</span><span>${right} נכונות${s.rep.length ? `, ${s.rep.length} יחזרו` : ''}</span></div><div class="track"><i style="width:${pct(answered, tot)}%"></i></div></div></div>
    ${question(step, v, { reveal: done })}${done ? feedback(step, v) : ''}${done || lookBack(s) >= 0 ? `<div class="next">${lookBack(s) >= 0 ? '<button class="btn" data-a="back">הקודמת</button>' : ''}${done ? `<button class="btn p" data-a="next" id="nx">${left ? 'לשאלה הבאה' : 'לסיכום'}</button>` : ''}</div>` : ''}</div>`;
  }
  let auto = 0;
  function choose(i) {
    const c = current(); if (!c || !c.v) return;
    if (c.s.kind === 'exam') {
      if (!route.startsWith('exam')) return;
      c.step.ans = c.step.ans === i ? null : i; Store.save(); render(); const b = $(`.opt[data-v="${i}"]`); b && b.focus({ preventScroll: true }); return;
    }
    if (look || c.step.ans != null) return;
    const ok = E.answer(st(), bank, c.s, i, Date.now()); Store.save(Store.touched(c.step.k, c.step.id)); render();
    const nx = $('#nx'); if (nx) nx.focus({ preventScroll: true });
    if (ok && st().settings.auto) { clearTimeout(auto); const p = c.s.pos; auto = setTimeout(() => { const d = current(); if (d && d.s === c.s && d.s.pos === p && !look && route === 'quiz') next(); }, 700); }
    else { const f = $('.fb'), r = f.getBoundingClientRect(), room = innerHeight - 90; if (r.bottom > room) window.scrollBy({ top: Math.min(r.bottom - room, r.top - 80), behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' }); }
  }
  function next() {
    clearTimeout(auto); const s = st().active; if (!s) return go('practice');
    const more = E.advance(st(), bank, s, Date.now()); Store.save();
    if (!more) return go('done');
    render(); window.scrollTo(0, 0); const q = $('#qt'); q && q.focus({ preventScroll: true });
  }
  function doneView() {
    const s = st().active; if (!s || s.kind !== 'practice') { after = () => go('home'); return ''; }
    if (!s.done) { after = () => go('quiz'); return ''; }
    const firsts = s.seq.filter(x => !x.rep && x.ans != null), ok = firsts.filter(x => x.ans === 0).length, by = {};
    firsts.forEach(x => { const v = E.view(bank, x); if (!v) return; const b = by[v.s] || (by[v.s] = [0, 0]); b[0]++; if (x.ans === 0) b[1]++; });
    const wrong = firsts.filter(x => x.ans !== 0), fixed = wrong.filter(w => { const l = s.seq.filter(x => x.k === w.k && x.id === w.id); return l[l.length - 1].ans === 0; }).length;
    return `<div class="wrap nar"><h1>סיכום התרגול</h1><div class="row" style="align-items:end;gap:20px"><div class="score">${pct(ok, firsts.length)}%</div><p class="mut" style="padding-bottom:8px">${ok} מתוך ${firsts.length} נכונות בפעם הראשונה.${wrong.length ? ` ${fixed} מתוך ${wrong.length} הטעויות תוקנו בחזרה באותו תרגול.` : ''}</p></div>
    ${Object.keys(by).length > 1 ? scoreTable(by) : ''}
    ${wrong.length ? `<section class="stack"><h2>כדאי לחזור על</h2><p class="mut sm">הפריטים האלה יופיעו שוב בתרגול החכם בימים הקרובים.</p>${reviewList(wrong.map(x => [x, E.view(bank, x)]))}</section>` : ''}
    <div class="row"><button class="btn p" data-a="again">תרגול נוסף באותן הגדרות</button><a class="btn" href="#home">לדף הבית</a></div></div>`;
  }
  const scoreTable = by => `<div class="tw"><table><thead><tr><th>נושא</th><th>נכונות</th><th>הצלחה</th></tr></thead><tbody>${bank.subjects.filter(s => by[s.id]).map(s => `<tr><td>${rich(s.name)}</td><td>${+by[s.id][1]} מתוך ${+by[s.id][0]}</td><td>${pct(by[s.id][1], by[s.id][0])}%</td></tr>`).join('')}</tbody></table></div>`;
  function reviewList(pairs) {
    return `<div>${pairs.filter(p => p[1]).map(([x, w]) => [x, E.gloss(bank, w, true)]).map(([x, v]) => `<details class="dict"><summary><span class="row" style="flex-wrap:nowrap;align-items:flex-start"><span class="lv l${x.ans === 0 ? 3 : x.ans == null ? 0 : 1}" style="padding-top:5px">${ic(x.ans === 0 ? 'l3' : x.ans == null ? 'l0' : 'l1')}<span class="sr">${x.ans === 0 ? 'נכון' : x.ans == null ? 'לא נענתה' : 'שגוי'}</span></span><span>${rich(v.q)}${v.quote ? `<span class="mut sm" style="display:block">${rich(v.quote)}</span>` : ''}<span class="mut sm" style="display:block">${rich(bank.subjectName[v.s])}, ${rich(bank.subName(v.s, v.sub))}</span></span></span></summary>
      <div class="in">${v.code ? code(v.code, v.lang) : ''}<div class="opts">${x.ans === 0 ? '' : `<div class="opt no1"><span class="no">${ic('x')}</span><span class="tx">${x.ans == null ? 'לא נענתה' : x.ans === -1 ? 'לא יודע' : optText(v, x.ans, true)}</span></div>`}<div class="opt ok"><span class="no">${ic('ok')}</span><span class="tx">${optText(v, 0, true)}</span></div></div><p style="white-space:pre-line">${rich(v.e)}</p>${linked(v)}</div></details>`).join('')}</div>`;
  }

  /* ---------- exam ---------- */
  function examView() {
    const s = st().active; if (!s || s.kind !== 'exam') { after = () => go('practice'); return ''; }
    if (s.end && Date.now() >= s.end) { after = () => finish(true); return ''; }
    const step = s.seq[s.pos], v = E.view(bank, step), n = s.seq.filter(x => x.ans != null).length, last = s.pos === s.seq.length - 1;
    if (s.end) after = () => { tick = setInterval(() => { const r = s.end - Date.now(), t = $('#tm'); if (r <= 0) return finish(true); if (t) { t.textContent = dur(r); t.classList.toggle('low', r < 60e3); } }, 500); };
    return `<div class="wrap nar"><h1 class="sr">סימולציית מיון</h1><div class="qtop"><button class="ib" data-a="leave" aria-label="יציאה מהסימולציה" title="יציאה. התשובות נשמרות">${ic('x')}</button><div class="pg stack" style="gap:6px"><div class="row sb sm mut num"><span>שאלה ${s.pos + 1} מתוך ${s.seq.length}</span><span>${n} נענו</span></div><div class="track"><i style="width:${pct(n, s.seq.length)}%"></i></div></div>${s.end ? `<span class="time" id="tm" role="timer">${dur(s.end - Date.now())}</span>` : ''}<button class="ib" data-a="grid" aria-label="כל השאלות" title="כל השאלות">${ic('list')}</button></div>
    ${v ? question(step, v, { exam: 1 }) : '<p class="card">השאלה הזאת הוסרה מהמאגר בעדכון, והיא לא תיכלל בציון.</p>'}
    <div class="next"><button class="btn" data-a="mv" data-v="-1" ${s.pos ? '' : 'disabled'}>הקודמת</button>${last ? '<button class="btn p" data-a="submit">סיום והגשה</button>' : '<button class="btn p" data-a="mv" data-v="1">הבאה</button>'}</div></div>`;
  }
  function gridDialog() {
    const s = st().active; dialog(`<div class="stack l"><h2>כל השאלות</h2><p class="mut sm">שאלה צבועה כבר נענתה.</p><div class="grid">${s.seq.map((x, i) => `<button data-a="jump" data-v="${i}" class="${x.ans != null ? 'a' : ''}" ${i === s.pos ? 'aria-current="true"' : ''} aria-label="שאלה ${i + 1}${x.ans != null ? ', נענתה' : ''}">${i + 1}</button>`).join('')}</div><div class="row"><button class="btn p" data-a="submit">סיום והגשה</button><button class="btn" data-a="close">חזרה לשאלה</button></div></div>`);
  }
  function submitDialog() {
    const s = st().active, e = s.seq.filter(x => x.ans == null).length;
    dialog(`<div class="stack l"><h2>להגיש את הסימולציה?</h2><p>${e ? `נשארו ${nq(e, 'שאלה אחת', 'שאלות')} בלי תשובה. בציון הן ייחשבו כשגויות.` : 'ענית על כל השאלות.'}</p><div class="row"><button class="btn p" data-a="finish">הגשה</button><button class="btn" data-a="close">חזרה לשאלות</button></div></div>`);
  }
  function finish(timeout) {
    clearInterval(tick); const s = st().active; if (!s || s.kind !== 'exam') return;
    if (dlg.open) dlg.close();
    const r = E.submitExam(st(), bank, s, Date.now()); st().active = null; Store.save('all'); if (timeout) toast('הזמן נגמר והסימולציה הוגשה.');
    go('result-' + r.id);
  }
  function resultView(id) {
    const x = st().exams[id]; if (!x) { after = () => go('progress'); return ''; }
    const rows = x.r.map(([q, a]) => [{ k: 'q', id: q, ans: a }, E.view(bank, { k: 'q', id: q })]), bad = rows.filter(r => r[0].ans !== 0);
    const skip = x.r.filter(r => r[1] == null).length, weak = Object.entries(x.s).filter(([, v]) => v[1] / v[0] < 0.6).sort((a, b) => a[1][1] / a[1][0] - b[1][1] / b[1][0]).filter(([k]) => bank.subjectName[k]);
    return `<div class="wrap nar"><h1>תוצאות הסימולציה</h1><div class="row" style="align-items:end;gap:20px"><div class="score">${pct(x.ok, x.n)}</div><p class="mut" style="padding-bottom:8px">${+x.ok} מתוך ${+x.n} נכונות${skip ? `, ${skip} ללא תשובה` : ''}.<br>${fdate(x.t)}, משך <bdi dir="ltr">${dur(x.ms)}</bdi>${x.lim ? ` מתוך ${+x.lim} דקות` : ', ללא הגבלת זמן'}.</p></div>
    ${scoreTable(x.s)}${weak.length ? `<section class="stack"><h2>איפה להתמקד עכשיו</h2>${recList(weak.slice(0, 3).map(([k, v]) => [rich(bank.subjectName[k]), `${v[1]} מתוך ${v[0]} נכונות בסימולציה הזאת.`, 'subj:' + k]))}</section>` : ''}
    ${rows.length ? `<section class="stack"><h2>טעויות והסברים (${bad.length})</h2>${bad.length ? reviewList(bad) : '<p class="mut">לא היו טעויות.</p>'}<details class="acc"><summary>התשובות הנכונות (${rows.length - bad.length})</summary>${reviewList(rows.filter(r => r[0].ans === 0))}</details></section>` : '<p class="mut">פירוט השאלות נשמר רק ל־60 הסימולציות האחרונות.</p>'}
    <div class="row">${bad.length ? '<button class="btn p" data-a="rec" data-v="mist:">חזרה על הטעויות</button>' : ''}<a class="btn" href="#setup-exam">סימולציה חדשה</a><a class="btn" href="#progress">להתקדמות</a></div></div>`;
  }

  /* ---------- dictionary ---------- */
  const df = { q: '', s: '', d: '', l: '', sub: '', lim: 40, open: '' };
  function dictItems() {
    const q = df.q.trim().toLowerCase();
    const l = bank.concepts.filter(c => (!df.s || c.s.includes(df.s)) && (!df.sub || (c.s.includes(df.s) && c.sub === df.sub)) && (!df.d || c.d === +df.d) &&
      (df.l === '' || (df.l === 'p' ? c.p : df.l === 'f' ? E.inMistakes(st().concepts[c.id]) : df.l === 'due' ? E.isDue(st().concepts[c.id], Date.now()) : E.conceptLevel(st().concepts[c.id]) === +df.l)) &&
      (!q || c.n.toLowerCase().includes(q) || (c.al || []).some(a => a.toLowerCase().includes(q)) || c.t.toLowerCase().includes(q) || heName(c).includes(q)));
    const rank = c => { const n = c.n.toLowerCase(), al = (c.al || []).concat(heName(c) || []).map(a => a.toLowerCase()); return n === q || al.includes(q) ? 0 : n.startsWith(q) ? 1 : n.includes(q) || al.some(a => a.includes(q)) ? 2 : 3; };
    return l.sort((a, b) => (q ? rank(a) - rank(b) : 0) || a.n.localeCompare(b.n, 'en'));
  }
  function conceptBody(c) {
    const r = st().concepts[c.id] || { n: 0, c: 0, qn: 0, qc: 0 }, qs = (bank.qByConcept.get(c.id) || []).length, like = bank.pairOf.get(c.id) || [];
    return `<p><b>בפועל:</b> ${rich(c.u)}</p>${c.al && c.al.length ? `<p class="mut sm">מופיע גם בשם: ${c.al.map(x => `<bdi dir="ltr">${esc(x)}</bdi>`).join(', ')}</p>` : ''}
    <p class="mut sm">${c.s.map(s => rich(bank.subjectName[s])).join(', ')}, ${rich(bank.subName(c.s[0], c.sub))}. רמה: ${DIFF[c.d]}.${c.p ? ' מומלץ לחיזוק.' : ''}</p>
    <p class="mut sm">${r.n || r.qn ? `תרגול ישיר: ${+r.c} מתוך ${+r.n} נכונות. בשאלות רגילות שקשורות למושג: ${+r.qc} מתוך ${+r.qn}.${r.due ? ` חזרה הבאה: ${r.due <= Date.now() ? 'עכשיו' : new Date(r.due).toLocaleDateString('he-IL', { day: 'numeric', month: 'numeric' })}.` : ''}` : 'עוד לא תורגל.'}</p>
    ${like.length ? `<div class="stack" style="gap:4px"><p class="sm"><b>להשוות עם מושגים דומים</b></p>${like.map(x => bank.c.get(x)).map(x => `<p class="sm"><button class="btn q sm" data-a="con" data-v="${esc(x.id)}"><bdi dir="ltr">${esc(x.n)}</bdi></button> ${rich(x.t)}</p>`).join('')}</div>` : ''}
    <div class="row"><button class="btn" data-a="rec" data-v="conq:${esc(c.id)}">תרגול המושג</button>${qs ? `<button class="btn" data-a="rec" data-v="con:${esc(c.id)}">${qs === 1 ? 'השאלה' : qs + ' השאלות'} על המושג</button>` : ''}<button class="ib" data-a="flag" data-k="c" data-v="${esc(c.id)}" aria-pressed="${!!r.f}" aria-label="סימון לחזרה" title="סימון לחזרה">${ic('flag')}</button></div>`;
  }
  function dictList() {
    const l = dictItems();
    if (!l.length) return '<div class="empty"><h2>לא נמצאו מושגים</h2><p class="mut">אפשר לנסות מילה אחרת או להסיר חלק מהסינון.</p><button class="btn" data-a="dclear">ניקוי הסינון</button></div>';
    return `<div class="row sb" style="padding-bottom:10px"><p class="mut num">${nq(l.length, 'מושג אחד', 'מושגים')}</p><button class="btn q" data-a="dprac">תרגול המושגים האלה</button></div>` + l.slice(0, df.lim).map(c => `<details class="dict" data-id="${esc(c.id)}"${df.open === c.id ? ' open' : ''}><summary><span class="row sb" style="flex-wrap:nowrap"><span><bdi class="nm" dir="ltr">${esc(c.n)}</bdi>${heTag(c)}</span>${lv(E.conceptLevel(st().concepts[c.id]))}</span><span>${rich(c.t)}</span></summary><div class="in">${df.open === c.id ? conceptBody(c) : ''}</div></details>`).join('') + (l.length > df.lim ? '<button class="btn" data-a="dmore" style="width:100%;margin-top:14px">הצגת מושגים נוספים</button>' : '');
  }
  function dictView() {
    const sel = (k, t, o) => `<label class="f">${t}<select data-df="${k}">${o.map(([v, n]) => `<option value="${esc(v)}"${String(df[k]) === String(v) ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select></label>`;
    return `<div class="wrap"><h1>מילון מושגים</h1><div class="filters"><label class="f w">חיפוש<input type="search" id="ds" value="${esc(df.q)}" placeholder="שם המושג או מילה מההגדרה" autocomplete="off"></label>
    ${sel('s', 'נושא', [['', 'הכול']].concat(bank.subjects.map(s => [s.id, s.name])))}${sel('sub', 'תת נושא', df.s ? [['', 'הכול']].concat(Object.keys(bank.subs[df.s]).filter(k => bank.concepts.some(c => c.s[0] === df.s && c.sub === k)).map(k => [k, bank.subName(df.s, k)])) : [['', 'קודם בוחרים נושא']])}${sel('d', 'רמת קושי', [['', 'הכול'], [1, 'קל'], [2, 'בינוני'], [3, 'קשה']])}${sel('l', 'שליטה', [['', 'הכול'], ['p', 'מומלצים לחיזוק'], ['due', 'ממתינים לחזרה'], ['f', 'טעויות ומסומנים']].concat(LV.map((t, i) => [i, t])))}</div><div id="dl">${dictList()}</div></div>`;
  }
  const redrawDict = () => { const d = $('#dl'); if (d) d.innerHTML = dictList(); };

  /* ---------- progress ---------- */
  let tab = 'q', range = 30;
  function subjects(open) {
    return `<div>${E.subjectStats(st(), bank).map(s => {
      const brief = `<span class="row sb"><b>${rich(s.name)}</b><span class="row" style="gap:14px"><span class="mut sm num">${s.acc[0] ? `${pct(s.acc[1], s.acc[0])}% הצלחה, ` : ''}${s.practiced} מתוך ${s.total} תורגלו</span>${lv(s.level)}</span></span>${bar(s.by)}`;
      if (!open) return `<div class="subj" style="display:grid;gap:8px">${brief}</div>`;
      const head = `<span class="row sb"><b>${rich(s.name)}</b>${lv(s.level)}</span>${bar(s.by)}${counts(s.by)}<span class="mut sm num">${s.acc[0] ? `${pct(s.acc[1], s.acc[0])}% מהתשובות היו נכונות. ` : ''}תרגלת ${s.practiced} מתוך ${s.total} שאלות.</span>${toGreen(s)}`;
      return `<details class="subj"><summary>${head}</summary><div class="subs">${s.subs.map(x => `<div class="sub"><span>${rich(x.name)} <span class="mut sm num">${x.practiced}/${x.total}</span></span>${bar(x.by)}${lv(x.level)}</div>`).join('')}<div><button class="btn" data-a="rec" data-v="subj:${s.id}">תרגול ${rich(s.name)}</button></div></div></details>`;
    }).join('')}</div>`;
  }
  function conceptSubjects() {
    return `<div>${bank.subjects.map(s => {
      const cs = bank.concepts.filter(c => c.s[0] === s.id), by = [0, 0, 0, 0]; cs.forEach(c => by[E.conceptLevel(st().concepts[c.id])]++);
      const subs = Object.keys(bank.subs[s.id]).map(k => { const l = cs.filter(c => c.sub === k), b = [0, 0, 0, 0]; l.forEach(c => b[E.conceptLevel(st().concepts[c.id])]++); return [k, l.length, b]; }).filter(x => x[1]);
      return `<details class="subj"><summary><span class="row sb"><b>${rich(s.name)}</b><span class="mut sm num">${by[3]} מתוך ${cs.length} בשליטה גבוהה</span></span>${bar(by)}</summary><div class="subs">${subs.map(([k, n, b]) => `<div class="sub"><span>${rich(bank.subName(s.id, k))}</span>${bar(b)}<span class="mut sm num">${b[3]}/${n}</span></div>`).join('')}</div></details>`;
    }).join('')}</div>`;
  }
  /* one measure per chart: activity bars and success line share the same days */
  function series(kind) {
    const t = E.totals(st()).byDay, out = [], step = range > 31 ? 7 : 1, n = Math.ceil(range / step), today = E.dayStart(Date.now());
    for (let i = n - 1; i >= 0; i--) {
      let a = 0, b = 0; const from = E.dayStart(today, -(i + 1) * step + 1);
      for (let j = 0; j < step; j++) { const d = t[E.dayKey(E.dayStart(from, j))]; if (d) { a += kind === 'q' ? d.q : d.c; b += kind === 'q' ? d.qc : d.cc; } }
      const f = x => new Date(x).toLocaleDateString('he-IL', { day: 'numeric', month: 'numeric' });
      out.push({ n: a, c: b, label: step === 1 ? f(from) : f(from) + ' עד ' + f(E.dayStart(from, 6)), short: f(from) });
    }
    return out;
  }
  function chart(data, type) {
    const W = Math.min(860, Math.max(300, main.clientWidth - (innerWidth > 760 ? 64 : 32))), H = 170, L = 40, B = 24, T = 10, w = (W - L - 6) / data.length;
    const peak = Math.max(1, ...data.map(d => d.n)), nice = [5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000].find(x => x >= peak) || peak, mx = type === 'n' ? nice : 100;
    const y = v => T + (H - T - B) * (1 - v / mx), x = i => L + w * (i + 0.5);
    let g = [0, 0.5, 1].map(k => `<line class="gl" x1="${L}" x2="${W}" y1="${y(mx * k)}" y2="${y(mx * k)}"/><text x="${L - 8}" y="${y(mx * k) + 4}" text-anchor="end">${mx * k}${type === 'p' ? '%' : ''}</text>`).join('');
    const every = Math.ceil(data.length / (W < 500 ? 4 : 7)); data.forEach((d, i) => { if ((data.length - 1 - i) % every === 0) g += `<text x="${x(i)}" y="${H - 4}" text-anchor="middle">${esc(d.short)}</text>`; });
    if (type === 'n') data.forEach((d, i) => { if (!d.n) return; const bw = Math.min(24, Math.max(3, w - 2)), h = y(0) - y(d.n), r = Math.min(4, h, bw / 2), a = x(i) - bw / 2, t = y(d.n); g += `<path class="br" d="M${a} ${y(0)}V${t + r}Q${a} ${t} ${a + r} ${t}H${a + bw - r}Q${a + bw} ${t} ${a + bw} ${t + r}V${y(0)}z"/>`; });
    else { const p = data.map((d, i) => d.n ? [x(i), y(d.c / d.n * 100)] : null).filter(Boolean); g += `<path class="ln" d="${p.map((q, i) => (i ? 'L' : 'M') + q[0].toFixed(1) + ' ' + q[1].toFixed(1)).join('')}"/>` + p.map(q => `<circle class="dot" cx="${q[0]}" cy="${q[1]}" r="4.5"/>`).join(''); }
    g += data.map((d, i) => `<rect class="hit" x="${L + w * i}" y="${T}" width="${w}" height="${H - T - B}" data-tip="${esc(d.label)}: ${d.n ? `${d.n} תשובות, ${pct(d.c, d.n)}% הצלחה` : 'ללא תרגול'}" data-x="${x(i) / W * 100}"/>`).join('');
    return `<div class="chart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${type === 'n' ? 'מספר תשובות לאורך זמן' : 'אחוז הצלחה לאורך זמן'}">${g}</svg></div>`;
  }
  function charts(kind) {
    const d = series(kind), any = d.some(x => x.n);
    return `<section class="stack l"><div class="row sb"><h2>התקדמות לאורך זמן</h2><div class="seg" role="tablist" aria-label="טווח">${[14, 30, 90].map(n => `<button role="tab" style="padding:0 12px;white-space:nowrap" data-a="range" data-v="${n}" aria-selected="${range === n}">${n} ימים</button>`).join('')}</div></div>
    ${any ? `<div class="stack"><h3>אחוז הצלחה</h3>${chart(d, 'p')}</div><div class="stack"><h3>כמות תשובות${range > 31 ? ' לשבוע' : ' ליום'}</h3>${chart(d, 'n')}</div><details class="acc"><summary>הצגה כטבלה</summary><div class="tw"><table><thead><tr><th>תאריך</th><th>תשובות</th><th>נכונות</th><th>הצלחה</th></tr></thead><tbody>${d.filter(x => x.n).reverse().map(x => `<tr><td>${esc(x.label)}</td><td>${x.n}</td><td>${x.c}</td><td>${pct(x.c, x.n)}%</td></tr>`).join('')}</tbody></table></div></details>` : '<p class="mut">הגרפים יתמלאו אחרי התרגול הראשון בטווח הזה.</p>'}</section>`;
  }
  function historyList(kind) {
    const all = []; Object.entries(kind === 'q' ? st().items : st().concepts).forEach(([id, r]) => { if ((kind === 'q' ? bank.q : bank.c).has(id)) (r.h || []).forEach(h => all.push([h[0], id, h[1]])); });
    all.sort((a, b) => b[0] - a[0]); if (!all.length) return '';
    return `<details class="acc"><summary>היסטוריית תשובות אחרונות</summary><ul class="list">${all.slice(0, 60).map(([t, id, a]) => { const q = kind === 'q' ? bank.q.get(id) : bank.c.get(id); return `<li><div class="g">${kind === 'q' ? rich(q.q) : `<bdi dir="ltr">${esc(q.n)}</bdi>`}<p class="mut sm">${fdate(t)}, ${rich(bank.subjectName[kind === 'q' ? q.s : q.s[0]])}${kind === 'q' && a > 0 && q.a[a] ? '. בחרת: ' + rich(q.a[a]) : ''}</p></div>${lv(a === 0 ? 3 : 1, a === 0 ? 'נכון' : a === -1 ? 'לא יודע' : 'שגוי')}</li>`; }).join('')}</ul></details>`;
  }
  const kp = (t, v, s) => `<div><dt>${t}</dt><dd class="num">${v}${s ? `<small>${s}</small>` : ''}</dd></div>`;
  const explain = `<details class="acc"><summary>איך מחושבת השליטה</summary><div class="stack mut"><p>שאלה נהיית ירוקה אחרי שתי תשובות נכונות, כשהשנייה לפחות יום אחרי הראשונה. חזרה באותו יום לא נספרת. טעות מחזירה את השאלה לאדום.</p><p>הצבע של נושא הוא ממוצע של השאלות שתרגלת בו. הוא אדום כשרובן אדומות, וצהוב באמצע. הוא נהיה ירוק אחרי שתרגלת לפחות 40% מהשאלות שלו, ורובן ירוקות.</p><p>מושג מגיע לשליטה גבוהה אחרי לפחות שלוש תשובות נכונות בשני ימים שונים, בלי טעויות טריות. טעות בשאלה רגילה מורידה את השליטה גם במושגים שקשורים אליה.</p><p>המרווח בין חזרות גדל עם כל הצלחה: יום, שלושה ימים, כשבוע, וכן הלאה. טעות מחזירה להתחלה.</p></div></details>`;
  function progressView() {
    const o = E.overview(st(), bank, Date.now()), w = E.weaknesses(st(), bank), t = o.t, ex = Object.values(st().exams).sort((a, b) => b.t - a.t);
    const seg = `<div class="seg" role="tablist">${[['q', 'שאלות'], ['c', 'מושגים'], ['e', 'סימולציות']].map(([k, n]) => `<button role="tab" data-a="tab" data-v="${k}" aria-selected="${tab === k}">${n}</button>`).join('')}</div>`;
    let b;
    if (tab === 'q') b = `<dl class="kpis">${kp('תשובות', t.q)}${kp('שאלות שונות', o.unique, `מתוך ${bank.questions.length}`)}${kp('הצלחה כללית', t.q ? pct(t.qc, t.q) + '%' : '–')}${kp('ממתינות לחזרה', o.dueQ, o.mistakes ? `${o.mistakes} ברשימת הטעויות` : '')}</dl>
      ${charts('q')}<section class="stack"><h2>שליטה לפי נושא ותת נושא</h2>${key('q')}${subjects(true)}${explain}</section>
      <section class="stack"><h2>החולשות המרכזיות</h2>${w.subs.length ? recList(w.subs.slice(0, 6).map(x => [rich(x.name), `${rich(x.sname)}: טעויות ב־${x.wrong} מתוך ${x.practiced} שאלות שתורגלו.`, `sub:${x.s}/${x.sub}`])) : `<p class="mut">${t.q ? 'אין כרגע תת נושא עם שליטה נמוכה.' : 'החולשות יופיעו כאן אחרי שתתחיל לענות.'}</p>`}</section>
      <section class="stack"><h2>המלצות בשבילך</h2>${recList(recs(o, w))}</section>${historyList('q')}`;
    else if (tab === 'c') b = `<dl class="kpis">${kp('תשובות', t.c)}${kp('מושגים שנלמדו', o.cLevels[3], `מתוך ${bank.concepts.length}`)}${kp('הצלחה', t.c ? pct(t.cc, t.c) + '%' : '–', `${o.cUnique} תורגלו ישירות`)}${kp('ממתינים לחזרה', o.dueC)}</dl>
      ${charts('c')}<section class="stack"><h2>שליטה במושגים</h2>${key('c')}${conceptSubjects()}${explain}</section>
      <section class="stack"><h2>מושגים לחיזוק</h2>${w.concepts.length ? `<ul class="list">${w.concepts.slice(0, 10).map(c => `<li><button class="btn q" data-a="con" data-v="${esc(c.id)}"><bdi dir="ltr">${esc(c.n)}</bdi></button>${lv(1)}</li>`).join('')}</ul><button class="btn" data-a="rec" data-v="weakc">תרגול המושגים החלשים</button>` : '<p class="mut">אין כרגע מושגים בשליטה נמוכה.</p>'}</section>${historyList('c')}`;
    else b = ex.length ? `<dl class="kpis">${kp('סימולציות', ex.length)}${kp('ציון אחרון', pct(ex[0].ok, ex[0].n))}${kp('ציון גבוה', Math.max(...ex.map(e => pct(e.ok, e.n))))}${kp('ממוצע', Math.round(ex.reduce((a, e) => a + pct(e.ok, e.n), 0) / ex.length))}</dl><ul class="list">${ex.map(e => `<li><div class="g"><b class="num">ציון ${pct(e.ok, e.n)}</b><p class="mut sm">${fdate(e.t)}, ${+e.ok} מתוך ${+e.n} נכונות, משך <bdi dir="ltr">${dur(e.ms)}</bdi></p></div><a class="btn" href="#result-${esc(encodeURIComponent(e.id))}">פירוט</a></li>`).join('')}</ul>` : '<div class="empty card"><h2>עוד לא עשית סימולציה</h2><p class="mut">הציונים, הזמנים והטעויות של כל סימולציה יישמרו כאן.</p><a class="btn p" href="#setup-exam">לסימולציה ראשונה</a></div>';
    return `<div class="wrap"><h1>ההתקדמות שלך</h1>${seg}${b}</div>`;
  }

  /* ---------- preferences ---------- */
  const CLOUD = { none: 'ההתקדמות נשמרת בדפדפן הזה בלבד. כדי לעבור למכשיר אחר משתמשים בגיבוי.', wait: 'ההתקדמות נשמרת במכשיר. מתחבר לסנכרון…', ok: 'ההתקדמות נשמרת במכשיר ומסונכרנת לחשבון שלך, כך שתמצא אותה גם במכשירים אחרים.', late: 'ההתקדמות נשמרת במכשיר. הסנכרון לחשבון מתעכב וינסה שוב.', off: 'ההתקדמות נשמרת במכשיר. הסנכרון לחשבון אינו זמין כרגע.' };
  const LINKED = { wait: 'מתחבר…', ok: 'ההתקדמות מעודכנת בכל המכשירים שמחוברים לקוד הזה.', late: 'אין חיבור כרגע. ההתקדמות נשמרת כאן, ותעבור למכשירים האחרים כשהחיבור יחזור.' };
  const linkBox = () => !Store.canLink ? '' : `<section class="stack" id="lk"><h2>אותה התקדמות בטלפון ובמחשב</h2>${Store.code ? `
    <p>הקוד שלך: <b class="num" dir="ltr" style="font-size:1.5rem;letter-spacing:.15em">${Store.code}</b></p><p class="mut" id="ls">${LINKED[Store.cloud] || ''}</p>
    <p class="mut sm">כדי לחבר עוד מכשיר, פותחים בו את האתר, נכנסים להגדרות ומקלידים את הקוד. כדאי לרשום אותו, כי הוא הדרך היחידה לחבר מכשיר חדש.</p>
    <div><button class="btn" data-a="unlink">ניתוק המכשיר הזה</button></div>` : `
    <p class="mut">${Store.cloud === 'gone' ? 'המכשיר הזה התנתק. צריך להקליד את הקוד שוב.' : 'מקבלים קוד של 5 ספרות במכשיר אחד, ומקלידים אותו במכשיר השני. ההתקדמות משני המכשירים מתאחדת, ושום דבר לא נמחק.'}</p>
    <div class="row"><button class="btn p" data-a="newcode">קבלת קוד חדש</button><button class="btn" data-a="havecode">כבר יש לי קוד</button></div>
    <p class="mut sm">נשמרת רק ההתקדמות בתרגול, בלי שם ובלי פרטים אישיים.</p>`}</section>`;
  const linkErr = e => e.status === 403 ? 'הקוד לא נכון. כדאי לבדוק אותו במכשיר השני.' : e.status === 429 ? `היו יותר מדי ניסיונות. אפשר לנסות שוב בעוד ${e.minutes > 90 ? 'כמה שעות' : e.minutes > 1 ? e.minutes + ' דקות' : 'דקה'}.` : e.status === 503 ? 'אי אפשר ליצור קוד חדש כרגע.' : 'אין חיבור לשירות. אפשר לנסות שוב בעוד רגע.';
  const cloudText = () => Store.canLink && Store.local ? 'ההתקדמות נשמרת במכשיר הזה. אפשר גם לשמור אותה בקובץ.' : !Store.local ? (Store.cloud === 'ok' ? 'הדפדפן חוסם שמירה במכשיר, אבל ההתקדמות נשמרת בחשבון שלך.' : 'הדפדפן חוסם שמירה במכשיר. כדי לא לאבד התקדמות, שמור גיבוי לפני סגירת הדף.') : CLOUD[Store.cloud];
  function prefsView() {
    const s = st().settings;
    return `<div class="wrap nar"><h1>הגדרות</h1>
    <fieldset><legend>תצוגה</legend><div class="chips">${[['auto', 'לפי המכשיר'], ['light', 'בהיר'], ['dark', 'כהה']].map(([k, t]) => `<button class="chip" data-a="theme" data-v="${k}" aria-pressed="${s.theme === k}">${t}</button>`).join('')}</div></fieldset>
    <fieldset><legend>אחרי תשובה נכונה</legend><div class="chips"><button class="chip" data-a="auto" data-v="" aria-pressed="${!s.auto}">להמתין ללחיצה</button><button class="chip" data-a="auto" data-v="1" aria-pressed="${!!s.auto}">לעבור לבד לשאלה הבאה</button></div></fieldset>
    ${linkBox()}
    <section class="stack"><h2>שמירה וגיבוי</h2><p class="mut" id="cl">${cloudText()}</p>
    <div class="row"><button class="btn" data-a="export">שמירת קובץ גיבוי</button><button class="btn" data-a="copy">העתקת הגיבוי</button></div>
    <div class="row"><button class="btn" data-a="pickfile">שחזור מקובץ</button><button class="btn" data-a="paste">שחזור מטקסט</button><input type="file" id="fi" accept=".json,application/json,text/plain" hidden></div>
    <p class="mut sm">שחזור מוסיף את הגיבוי להתקדמות הקיימת ולא מוחק אותה.</p></section>
    <section class="stack"><h2>איפוס</h2><p class="mut">מוחק את כל התשובות, הטעויות, הסימולציות ורמות השליטה. מאגר השאלות נשאר.</p><div><button class="btn d" data-a="reset">איפוס כל ההתקדמות</button></div></section>
    <section class="stack"><h2>על המאגר</h2><p class="mut">${bank.questions.length} שאלות ו־${bank.concepts.length} מושגים בשמונה נושאים. השאלות נכתבו במיוחד לתרגול, והן אינן שאלות רשמיות של מיון כלשהו.</p><p class="mut sm">במחשב אפשר לענות עם המקשים 1 עד 5 ולהמשיך עם Enter.</p></section></div>`;
  }
  const applyTheme = () => { const t = st().settings.theme, r = document.documentElement; if (t === 'light' || t === 'dark') r.dataset.cq = t; else delete r.dataset.cq; };
  let downloads = null;
  async function exportFile() {
    const data = E.backup(st(), Date.now()), filename = `cyberquiz-backup-${E.dayKey(Date.now())}.json`;
    if (window.claude && window.claude.use) {
      if (!downloads) return copyDialog('בתצוגה הזאת אי אפשר לשמור קובץ. אפשר להעתיק את הטקסט ולשמור אותו.');
      try { await downloads.save({ filename, data }); toast('קובץ הגיבוי נשמר.'); } catch (e) { copyDialog('הקובץ לא נשמר. אפשר להעתיק את הטקסט במקום.'); }
      return;
    }
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data], { type: 'application/json' })); a.download = filename; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); toast('קובץ הגיבוי ירד.');
  }
  function copyDialog(msg) { dialog(`<div class="stack l"><h2>העתקת הגיבוי</h2><p>${msg}</p><textarea id="bt" readonly aria-label="טקסט הגיבוי"></textarea><div class="row"><button class="btn p" data-a="copy2">העתקה</button><button class="btn" data-a="close">סגירה</button></div></div>`); $('#bt').value = E.backup(st(), Date.now()); $('#bt').select(); }
  async function copyText(t) { try { await navigator.clipboard.writeText(t); return true; } catch (e) { const b = $('#bt'); if (b) { b.select(); try { return document.execCommand('copy'); } catch (x) { } } return false; } }
  function restore(text) {
    let s; try { s = E.parseBackup(text); } catch (e) { return toast(e.message); }
    const n = Object.values(s.items).filter(i => i.n).length, c = Object.values(s.concepts).filter(i => i.n).length;
    pending = () => { Store.restore(s); toast('הגיבוי שוחזר.'); render(); };
    dialog(`<div class="stack l"><h2>לשחזר את הגיבוי?</h2><p>בקובץ יש התקדמות ב־${n} שאלות וב־${c} מושגים, ו־${Object.keys(s.exams).length} סימולציות. היא תתווסף למה שכבר שמור כאן.</p><div class="row"><button class="btn p" data-a="pend">שחזור</button><button class="btn" data-a="close">ביטול</button></div></div>`);
  }

  function conceptDialog(id) { const c = bank.c.get(id); if (!c) return; dialog(`<div class="stack"><div class="row sb" style="flex-wrap:nowrap"><h2><bdi dir="ltr">${esc(c.n)}</bdi>${heTag(c)}</h2><button class="ib" data-a="close" aria-label="סגירה">${ic('x')}</button></div>${lv(E.conceptLevel(st().concepts[id]))}<p>${rich(c.t)}</p>${conceptBody(c)}</div>`); dlg.scrollTop = 0; }

  /* ---------- events ---------- */
  const ACT = {
    set(b) { const k = b.dataset.k; let v = b.dataset.v; if (['n', 'diff'].includes(k)) v = +v; if (Array.isArray(form[k])) form[k] = !v ? [] : form[k].includes(v) ? form[k].filter(x => x !== v) : form[k].concat([v]); else form[k] = v; const y = scrollY; main.innerHTML = setup(form.mode, true); window.scrollTo(0, y); const n = [...main.querySelectorAll('[data-a=set]')].find(x => x.dataset.k === k && x.dataset.v === b.dataset.v); n && n.focus({ preventScroll: true }); },
    start() { const f = form, s = st().settings; s.last = Object.assign({}, s.last, { [f.mode]: { n: f.n, diff: f.diff, code: f.code, what: f.what, subjects: f.subjects, subs: f.subs, time: f.time, minutes: f.minutes } }); begin(toOpt(f)); },
    rec(b) { if (dlg.open) dlg.close(); recommend(b.dataset.v); }, pend() { dlg.close(); const p = pending; pending = null; p && p(); }, close() { dlg.close(); },
    ans(b) { choose(+b.dataset.v); }, next, back() { turn(-1); }, fwd() { turn(1); }, now() { look = null; render(); window.scrollTo(0, 0); }, leave() { look = null; go('home'); toast('נשמר. אפשר להמשיך מדף הבית.'); }, again() { begin(Object.assign({}, st().active.opt)); },
    flag(b) { const on = E.toggleFlag(st(), b.dataset.k, b.dataset.v, Date.now()); Store.save([b.dataset.k + '-' + E.subjOf(b.dataset.v)]); b.setAttribute('aria-pressed', on); toast(on ? 'סומן לחזרה.' : 'הסימון הוסר.'); },
    mv(b) { const s = st().active; s.pos = Math.max(0, Math.min(s.seq.length - 1, s.pos + +b.dataset.v)); Store.save(); render(); window.scrollTo(0, 0); const q = $('#qt'); q && q.focus({ preventScroll: true }); }, jump(b) { st().active.pos = +b.dataset.v; dlg.close(); Store.save(); render(); window.scrollTo(0, 0); }, grid: gridDialog, submit: submitDialog, finish() { finish(false); },
    con(b) { conceptDialog(b.dataset.v); }, dmore() { df.lim += 60; redrawDict(); }, dclear() { Object.assign(df, { q: '', s: '', d: '', l: '', sub: '', lim: 40 }); render(); },
    dprac() { begin({ mode: 'concepts', n: 20, diff: 0, code: 'yes', concepts: dictItems().map(c => c.id) }); },
    tab(b) { tab = b.dataset.v; render(); $(`[data-a=tab][data-v=${tab}]`).focus({ preventScroll: true }); }, range(b) { range = +b.dataset.v; const y = scrollY; render(); window.scrollTo(0, y); $(`[data-a=range][data-v="${range}"]`).focus({ preventScroll: true }); },
    theme(b) { st().settings.theme = b.dataset.v; Store.save(); applyTheme(); render(); }, auto(b) { st().settings.auto = !!b.dataset.v; Store.save(); render(); },
    async newcode(b) { b.disabled = true; try { await Store.newCode(); render(); } catch (e) { b.disabled = false; toast(linkErr(e)); } },
    havecode() { dialog('<form class="stack l" id="cf"><h2>חיבור עם קוד</h2><label for="ci">הקוד שמופיע בהגדרות במכשיר השני</label><input id="ci" type="text" inputmode="numeric" autocomplete="off" maxlength="5" dir="ltr" placeholder="5 ספרות"><p class="mut" id="ce" role="alert"></p><p class="mut sm">ההתקדמות שכבר יש במכשיר הזה תתווסף להתקדמות של הקוד.</p><div class="row"><button class="btn p" type="submit">חיבור</button><button class="btn" type="button" data-a="close">ביטול</button></div></form>'); $('#ci').focus(); },
    unlink() { dialog(`<div class="stack l"><h2>לנתק את המכשיר הזה?</h2><p>ההתקדמות תישאר כאן, אבל לא תתעדכן יותר במכשירים האחרים. כדי להתחבר שוב צריך את הקוד <b class="num" dir="ltr">${Store.code}</b>.</p><div class="row"><button class="btn p" data-a="unlink2">ניתוק</button><button class="btn" data-a="close">ביטול</button></div></div>`); }, unlink2() { dlg.close(); Store.unlink(); render(); },
    export: exportFile, async copy() { if (await copyText(E.backup(st(), Date.now()))) toast('הגיבוי הועתק.'); else copyDialog('סמן את הטקסט והעתק אותו.'); }, async copy2() { toast(await copyText($('#bt').value) ? 'הגיבוי הועתק.' : 'סמן את הטקסט והעתק אותו ידנית.'); }, pickfile() { $('#fi').click(); },
    paste() { dialog('<div class="stack l"><h2>שחזור מטקסט</h2><textarea id="pt" aria-label="הדבקת טקסט הגיבוי" placeholder="{&quot;app&quot;:&quot;CyberQuiz&quot;…"></textarea><div class="row"><button class="btn p" data-a="paste2">המשך</button><button class="btn" data-a="close">ביטול</button></div></div>'); }, paste2() { restore($('#pt').value); },
    reset() { dialog('<div class="stack l"><h2>למחוק את כל ההתקדמות?</h2><p>אי אפשר לבטל את הפעולה. אם יש ספק, כדאי לשמור קודם קובץ גיבוי.</p>' + (Store.code ? '<p>המחיקה תחול גם על שאר המכשירים שמחוברים לקוד.</p>' : '') + '<div class="row"><button class="btn d" data-a="reset2">כן, למחוק הכול</button><button class="btn" data-a="export">שמירת גיבוי קודם</button><button class="btn" data-a="close">ביטול</button></div></div>'); }, reset2() { dlg.close(); Store.reset(Date.now()); toast('ההתקדמות אופסה.'); go('home'); }
  };
  document.addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (b && !b.disabled && ACT[b.dataset.a]) ACT[b.dataset.a](b); });
  document.addEventListener('submit', async e => {
    if (e.target.id !== 'cf') return; e.preventDefault();
    const code = $('#ci').value.trim(), msg = t => { const n = $('#ce'); if (n) n.textContent = t; }, b = $('#cf button[type=submit]');
    if (!/^\d{5}$/.test(code)) return msg('הקוד הוא 5 ספרות.');
    b.disabled = true; msg('מתחבר…');
    try { await Store.useCode(code); dlg.close(); toast('המכשיר מחובר.'); render(); } catch (x) { b.disabled = false; msg(linkErr(x)); }
  });
  document.addEventListener('input', e => { const t = e.target; if (t.id === 'ds') { df.q = t.value; df.lim = 40; redrawDict(); } else if (t.dataset.in) form[t.dataset.in] = t.value; });
  document.addEventListener('change', e => {
    const t = e.target;
    if (t.dataset.df) { df[t.dataset.df] = t.value; if (t.dataset.df === 's') df.sub = ''; df.lim = 40; const k = t.dataset.df; render(); $(`[data-df=${k}]`).focus({ preventScroll: true }); }
    if (t.id === 'fi' && t.files[0]) { t.files[0].text().then(restore, () => toast('לא ניתן לקרוא את הקובץ.')); t.value = ''; }
  });
  document.addEventListener('toggle', e => { const d = e.target; if (d.classList && d.classList.contains('dict') && d.dataset.id) { if (d.open) { df.open = d.dataset.id; const i = $('.in', d); if (!i.innerHTML) i.innerHTML = conceptBody(bank.c.get(d.dataset.id)); } else if (df.open === d.dataset.id) df.open = ''; } }, true);
  document.addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey || dlg.open || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
    if (route !== 'quiz' && route !== 'exam') return;
    if (/^[1-5]$/.test(e.key)) { const c = current(); if (c && c.v && !e.repeat) { e.preventDefault(); choose(e.key === '5' ? -1 : c.step.o[+e.key - 1]); } }
    else if (e.key === 'Enter' && !e.repeat && !e.target.closest('button,a,summary')) { const n = $('#nx') || $('[data-a=mv][data-v="1"]'); if (n) { e.preventDefault(); n.click(); } }
  });
  const tipOn = e => { const h = e.target.closest && e.target.closest('.hit'), old = $('.tip'); if (old) old.remove(); if (!h) return; const t = document.createElement('div'); t.className = 'tip'; t.textContent = h.dataset.tip; const c = h.closest('.chart'); c.append(t); const half = t.offsetWidth / 2, x = Math.max(half, Math.min(c.clientWidth - half, c.clientWidth * h.dataset.x / 100)); t.style.left = x + 'px'; };
  document.addEventListener('pointerover', tipOn); document.addEventListener('pointerdown', tipOn);
  let rw = innerWidth; window.addEventListener('resize', () => { if (route === 'progress' && Math.abs(innerWidth - rw) > 20) { rw = innerWidth; render(); } });

  /* ---------- new versions ---------- */
  // The published site carries its version in the page. When the site is opened, returned to or moved around in, and a newer
  // version is out, the page reloads itself, but only on a screen where nothing is in progress. Otherwise it waits for one.
  const VER = ($('meta[name="cq-version"]') || { content: '' }).content, RELOAD = 'cyberquiz.reload';
  let newest = VER, checked = 0;
  const idle = () => !dlg.open && !/INPUT|TEXTAREA|SELECT/.test((document.activeElement || {}).tagName || '') &&
    (['home', 'practice', 'progress', 'prefs', 'done', 'result'].includes(route.split('-')[0]) || (route === 'dict' && !df.q && !df.open));
  function update() {
    if (newest === VER || !idle()) return;
    try { // at most one reload a minute for the same version, in case the server still sends the old page
      const [v, at] = (sessionStorage.getItem(RELOAD) || '').split(' ');
      if (v === newest && Date.now() - at < 60e3) return;
      sessionStorage.setItem(RELOAD, newest + ' ' + Date.now());
    } catch (e) { return; }
    location.reload();
  }
  async function checkUpdate(now) {
    if (!VER || !bank) return;
    if (newest === VER && (now || Date.now() - checked > 60e3)) {
      checked = Date.now();
      try { const r = await fetch('version.json?t=' + checked, { cache: 'no-store' }); if (r.ok) newest = (await r.json()).v || VER; } catch (e) { return; } // offline
    }
    update();
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) checkUpdate(true); });
  window.addEventListener('pageshow', e => { if (e.persisted) checkUpdate(true); });
  window.addEventListener('online', () => checkUpdate(true));

  /* ---------- start ---------- */
  async function loadBank() {
    if (window.CQ_DATA) return window.CQ_DATA; // single-file edition
    const j = async p => { const r = await fetch('data/' + p + (VER ? '?v=' + VER : '')); if (!r.ok) throw new Error(p); return r.json(); };
    const meta = await j('meta.json'), ids = meta.subjects.map(s => s[0]);
    const [q, c] = await Promise.all(['q-', 'c-'].map(k => Promise.all(ids.map(s => j(k + s + '.json')))));
    return { meta, questions: q.flat(), concepts: c.flat() };
  }
  async function start() {
    try { bank = E.makeBank(await loadBank()); }
    catch (e) { main.innerHTML = '<div class="empty"><h1>מאגר השאלות לא נטען</h1><p class="mut">כדאי לבדוק את החיבור לאינטרנט ולנסות שוב.</p><button class="btn p" id="rt">ניסיון נוסף</button></div>'; $('#rt').onclick = start; return; }
    Store.onchange = kind => {
      if (kind === 'status') { const c = $('#cl'); if (c) c.textContent = cloudText(); const l = $('#lk'); if (l) l.outerHTML = linkBox(); return; }
      applyTheme(); // progress arrived from another device: refresh quiet screens only
      if (['home', 'progress', 'practice'].includes(route.split('-')[0]) && !dlg.open) { const y = scrollY; render(); window.scrollTo(0, y); }
    };
    Store.init(bank); applyTheme(); render(); checkUpdate(true);
    if (!window.claude && !window.CQ_DATA && 'serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => { });
    if (window.claude && window.claude.use) window.claude.use('downloads').then(d => { downloads = d; }, () => { });
  }
  start();
})();
