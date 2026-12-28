'use strict';
// The gym session on the page: the card that says what today's session is and where, and the
// full-screen guide that takes the athlete through it one exercise at a time (figure, steps,
// sets, rest timer). Content is in training-gym.js (TKB.gym), the plan in training-core.js (TR.gym*),
// figures in training-fig.js (FIG). Everything it records goes into the same day.session the
// 訓練後紀錄 card uses, so loads, contacts and what teammates see work as before.
//
// day.session.gym = { which: 'A'|'B', venue, start (ms), picks: { slot: exercise }, skip: { slot: true }, warm: true }
// day.gymWhich / day.venue = choices made before the session starts
// profile.gym = { venue (last used), has: { venue: [gear] }, prefer: { venue: { 'A.squat': exercise } } }

const Gym = (() => {
  const G = TKB.gym;
  const U = { open: false, idx: 0, view: 'step', rest: null, timer: null, lock: null, kg: null, reps: null };
  const root = () => $('gym');
  const info = () => (S.plan && S.plan.gym) || null;
  const venueOf = (id) => G.venues.find((v) => v.id === id) || G.venues[0];
  const prof = () => (S.profile.gym = S.profile.gym || {});
  const fmtTime = (sec) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;

  // ---------- today's steps and their state ----------
  function steps(all) {
    const out = [];
    for (const b of (S.plan && S.plan.blocks) || []) for (const it of b.items) {
      const ex = TKB.exercises[it.ex];
      if (!ex || (it.dropped && !all)) continue;
      out.push(Object.assign({}, it, { key: it.ex, exd: ex, block: b }));
    }
    return out;
  }
  const sesGym = () => { const s = day().session; return (s && s.gym) || null; };
  function entry(it) { const s = day().session; s.items = s.items || {}; return s.items[it.key] || (s.items[it.key] = { done: false }); }
  function state(it) {
    const g = sesGym() || {}, of = it.sets || 1;
    if (g.skip && g.skip[it.slot]) return { skipped: true, done: false, n: 0, of };
    if (it.exd.kind === 'warmup') return { done: !!g.warm, n: g.warm ? 1 : 0, of: 1 };
    const s = day().session, v = (s && s.items && s.items[it.key]) || {};
    const n = it.exd.kind === 'lift' ? (v.sets || []).filter((x) => num(x.reps) !== null).length : v.done ? Math.max(of, num(v.n) || 0) : num(v.n) || 0;
    return { done: n >= of || (it.exd.kind !== 'lift' && !!v.done), n, of };
  }
  const closed = (it) => { const x = state(it); return x.done || x.skipped; };
  const firstOpen = (list) => { const i = list.findIndex((it) => !closed(it)); return i < 0 ? list.length : i; };
  const started = () => !!sesGym();
  const anyDone = () => steps().some((it) => state(it).n > 0);

  // ---------- choices before and during a session ----------
  // Turn this date into a gym day (it was a rest day, team practice, the old strength day...).
  function makeToday() {
    const d = day();
    d.dayType = 'gym';
    if (useCoach()) d.coach = false;
    if (d.session) { d.session.dayType = 'gym'; delete d.session.coach; }
    saveDay(); renderReadyAndPlan(); renderSession();
  }
  // Back to what the weekly arrangement says; only offered while nothing has been logged.
  function unmake() {
    const d = day();
    if (d.dayType === 'gym') d.dayType = '';
    delete d.gymWhich; delete d.venue;
    if (d.session && d.session.gym) { delete d.session.gym; if (!Object.keys(d.session.items || {}).length && !num(d.session.minutes) && !d.session.done) d.session = null; }
    saveDay(); renderReadyAndPlan(); renderSession();
  }
  function setVenue(id) {
    const d = day();
    d.venue = id;
    if (d.session && d.session.gym) { d.session.gym.venue = id; d.session.gym.picks = {}; }
    prof().venue = id; saveProfile();
    saveDay(); renderReadyAndPlan(); renderSession();
    freezePicks();
  }
  function setWhich(w) {
    const d = day();
    d.gymWhich = w;
    if (d.session && d.session.gym) { d.session.gym.which = w; d.session.gym.picks = {}; d.session.gym.skip = {}; }
    saveDay(); renderReadyAndPlan(); renderSession();
    freezePicks();
  }
  // Remember which exercise each slot had today, so the day reads the same later even if the
  // venue's equipment list or the athlete's preferences change.
  function freezePicks() {
    const g = sesGym(); if (!g) return;
    g.picks = g.picks || {};
    for (const it of steps(true)) if (it.slot) g.picks[it.slot] = it.ex;
    saveDay();
  }
  function start() {
    const gi = info(); if (!gi) return;
    const d = day();
    if (!d.session) d.session = { dayType: 'gym', minutes: '', rpe: null, items: {}, fullJumps: '', shortJumps: '', painAfter: {}, notes: '' };
    const s = d.session;
    s.dayType = 'gym';
    if (!s.gym) s.gym = { which: gi.which, venue: gi.venue, start: Date.now(), picks: {}, skip: {} };
    prof().venue = gi.venue; saveProfile();
    freezePicks();
    renderReadyAndPlan(); renderSession();
    open();
  }
  function swapTo(it, exId) {
    const g = sesGym(), gi = info(); if (!g || !gi) return;
    g.picks = g.picks || {}; g.picks[it.slot] = exId;
    const p = prof(); p.prefer = p.prefer || {}; p.prefer[gi.venue] = p.prefer[gi.venue] || {};
    p.prefer[gi.venue][gi.which + '.' + it.slot] = exId;
    saveProfile(); saveDay();
    renderReadyAndPlan(); renderSession();
    U.view = 'step'; U.kg = U.reps = null; render();
  }
  function setGear(venueId, gearId, on) {
    const p = prof(); p.has = p.has || {};
    const cur = new Set(TR.gymHas(S.profile, venueId));
    if (on) cur.add(gearId); else cur.delete(gearId);
    p.has[venueId] = G.gear.map((x) => x.id).filter((x) => cur.has(x));
    const g = sesGym(); if (g && !anyDone()) g.picks = {};
    saveProfile(); renderReadyAndPlan(); renderSession(); freezePicks();
  }

  // ---------- the card in 今天的課表 ----------
  function weekLine(gi) {
    const n = gi.weekBefore + (started() ? 1 : 0);
    const parts = [started() ? `這週第 ${n} 次` : `這週練了 ${gi.weekBefore} 次`, `目標 ${G.goalPerWeek} 次`];
    if (gi.last) parts.push(`上次 ${TR.label(gi.last.date)} ${(G.sessions[gi.last.which] || { short: '重訓' }).short}・${venueOf(gi.last.venue).name}`);
    return parts.join('・');
  }
  function planCard(plan, a, box) {
    const gi = plan.gym, ses = G.sessions[gi.which], list = steps(true);
    $('planSub').textContent = `${plan.phase.name}・${ses.name}`;
    const head = el('div', 'gy-head');
    const t = el('div', 'gy-title'); t.append(el('span', 'gy-name', ses.name), el('span', 'gy-focus', ses.focus));
    head.appendChild(t);
    box.appendChild(head);
    // what to train today: the two full-body sessions take turns; the others are picked by hand
    if (!anyDone()) {
      box.appendChild(el('div', 'gy-lab', '今天練什麼'));
      const ks = el('div', 'seg gy-kinds'); ks.setAttribute('aria-label', '今天練什麼');
      for (const k of G.order) { const b = el('button', gi.which === k ? 'on' : '', G.sessions[k].short); b.title = G.sessions[k].focus; b.onclick = () => { if (gi.which !== k) setWhich(k); }; ks.appendChild(b); }
      box.appendChild(ks);
      if (gi.suggested && gi.suggested !== gi.which) box.appendChild(el('div', 'gy-week', `照順序今天輪到${G.sessions[gi.suggested].short}。`));
    }
    if (ses.tip) box.appendChild(el('div', 'plan-desc gy-tip', ses.tip));

    box.appendChild(el('div', 'gy-lab', '在哪裡練'));
    const vs = el('div', 'seg gy-venues'); vs.setAttribute('aria-label', '今天在哪裡練');
    for (const v of G.venues) { const b = el('button', gi.venue === v.id ? 'on' : '', v.name); b.title = v.desc; b.onclick = () => { if (gi.venue !== v.id) setVenue(v.id); }; vs.appendChild(b); }
    box.appendChild(vs);
    box.appendChild(el('div', 'gy-week', weekLine(gi)));
    for (const n of plan.notes) box.appendChild(el('div', 'plan-note', n));

    const live = list.filter((it) => !it.dropped);
    const nDone = live.filter(closed).length, all = live.length && nDone === live.length;
    const mins = plan.blocks.reduce((m, b) => m + (b.items.some((x) => !x.dropped) ? b.minutes || 0 : 0), 0);
    const go = el('button', 'on gy-go', !started() ? '開始，一個一個帶我做' : all ? '看這次的紀錄' : `繼續（做到第 ${Math.min(firstOpen(live) + 1, live.length)} 個）`);
    go.onclick = () => (started() ? open() : start());
    box.appendChild(go);
    box.appendChild(el('div', 'gy-meta', `${live.length} 個動作・約 ${mins} 分鐘${started() ? `・完成 ${nDone}／${live.length}` : ''}`));

    const ol = el('div', 'gy-list');
    let last = '';
    list.forEach((it) => {
      if (it.block.name !== last) { last = it.block.name; ol.appendChild(el('div', 'gy-blk', last)); }
      const x = it.dropped ? { dropped: true } : state(it);
      const r = el('button', 'gy-row' + (x.done ? ' done' : '') + (x.skipped ? ' skip' : '') + (x.dropped ? ' dropped' : ''));
      r.append(el('i', 'gy-mark', x.done ? '✓' : ''), el('span', 'gy-rn', it.name), el('span', 'gy-rd', x.dropped ? '今天不做' : x.skipped ? '跳過' : shortDose(it)));
      r.onclick = () => openExercise(it.ex);
      ol.appendChild(r);
      if (it.changed) ol.appendChild(el('div', 'pi-ch gy-ch', it.changed));
    });
    box.appendChild(ol);

    const foot = el('div', 'gy-foot');
    const gb = el('button', 'ghost', `${venueOf(gi.venue).name}有哪些器材`); gb.onclick = () => { U.view = 'gear'; open(true); };
    foot.appendChild(gb);
    if (!anyDone()) { const un = el('button', 'ghost', '今天不練重訓'); un.onclick = unmake; if (day().dayType === 'gym' || started()) foot.appendChild(un); }
    box.appendChild(foot);
  }
  // On a day that is not a gym day: one line that turns it into one.
  function offer(box) {
    if (!G) return;
    const gi = TR.gymInfo(PE(), S.days, S.date);
    const w = el('div', 'gy-offer');
    const tx = el('div', 'gy-offer-t');
    const old = S.plan && (S.plan.typeId === 'strA' || S.plan.typeId === 'strB');
    tx.append(el('b', '', old ? '在健身房練？' : '要去重訓？'), el('span', '', `${old ? '下面的課表要有跑道。健身房用重訓課表：' : ''}這週練了 ${gi.weekBefore}／${G.goalPerWeek} 次，照順序是${G.sessions[gi.which].short}；按了以後也可以改成只練下半身、上半身、爆發力或肌肉。`));
    const b = el('button', 'on', '今天練重訓'); b.onclick = makeToday;
    w.append(tx, b); box.appendChild(w);
  }
  function shortDose(it) {
    if (it.sets && it.reps) return `${it.sets} × ${it.reps}`;
    return it.reps ? String(it.reps) : it.time || '';
  }

  // ---------- the guide ----------
  function open(keepView) {
    if (!keepView) { U.view = 'step'; U.idx = Math.min(firstOpen(steps()), Math.max(steps().length - 1, 0)); if (steps().length && steps().every(closed)) U.view = 'finish'; }
    U.kg = U.reps = null;
    if (!U.open) { U.open = true; history.pushState({ gym: true }, ''); document.documentElement.classList.add('gym-open'); awake(true); }
    root().hidden = false;
    render();
  }
  function hide() {
    U.open = false; stopRest();
    root().hidden = true; root().textContent = '';
    document.documentElement.classList.remove('gym-open');
    awake(false);
    renderReadyAndPlan(); renderSession();
  }
  function close() { if (history.state && history.state.gym) history.back(); else hide(); }
  window.addEventListener('popstate', () => { if (U.open) hide(); });
  async function awake(on) {
    try {
      if (on && 'wakeLock' in navigator && !U.lock) { U.lock = await navigator.wakeLock.request('screen'); U.lock.addEventListener('release', () => { U.lock = null; }); }
      else if (!on && U.lock) { const l = U.lock; U.lock = null; await l.release(); }
    } catch { /* the screen may dim; nothing else depends on it */ }
  }
  document.addEventListener('visibilitychange', () => { if (U.open && document.visibilityState === 'visible') awake(true); });

  function go(i) { stopRest(); U.idx = i; U.view = 'step'; U.kg = U.reps = null; render(); root().querySelector('.gm-body').scrollTop = 0; }
  function next() {
    const list = steps();
    for (let i = U.idx + 1; i < list.length; i++) if (!closed(list[i])) return go(i);
    const i = firstOpen(list);
    if (i < list.length) return go(i);
    stopRest(); U.view = 'finish'; render();
  }

  function render() {
    const box = root(); box.textContent = '';
    const gi = info();
    if (!gi) { hide(); return; }
    const list = steps();
    if (U.idx >= list.length) U.idx = Math.max(0, list.length - 1);
    const ses = G.sessions[gi.which];
    // top bar
    const top = el('div', 'gm-top');
    const x = el('button', 'gm-x', '✕'); x.setAttribute('aria-label', '先離開，紀錄會留著'); x.onclick = close;
    const ttl = el('div', 'gm-ttl'); ttl.append(el('b', '', ses.name), el('span', '', venueOf(gi.venue).name));
    const cnt = el('button', 'gm-cnt', U.view === 'list' ? '回到動作' : `${Math.min(U.idx + 1, list.length)}／${list.length}　全部`);
    cnt.onclick = () => { U.view = U.view === 'list' ? 'step' : 'list'; render(); };
    top.append(x, ttl, U.view === 'gear' && !started() ? el('span') : cnt);
    box.appendChild(top);
    const bar = el('div', 'gm-bar');
    list.forEach((it, i) => { const s = state(it); bar.appendChild(el('i', (s.done ? 'done' : s.skipped ? 'skip' : '') + (i === U.idx && U.view === 'step' ? ' cur' : ''))); });
    box.appendChild(bar);
    const bodyEl = el('div', 'gm-body'), foot = el('div', 'gm-foot');
    box.append(bodyEl, foot);
    if (U.view === 'gear') return viewGear(bodyEl, foot, gi);
    if (!list.length) { bodyEl.appendChild(el('p', 'plan-desc', '今天的項目都被拿掉了（疼痛或紅燈）。改天再練。')); return; }
    if (U.view === 'list') return viewList(bodyEl, foot, list);
    if (U.view === 'finish') return viewFinish(bodyEl, foot, list);
    if (U.view === 'swap') return viewSwap(bodyEl, foot, list[U.idx], gi);
    viewStep(bodyEl, foot, list[U.idx], list);
  }

  // one exercise: what, how, and the set being done
  function viewStep(bodyEl, foot, it, list) {
    const ex = it.exd, st = state(it);
    const first = it.block.items.filter((x) => !x.dropped)[0];
    const hd = el('div', 'gm-hd');
    hd.append(el('div', 'gm-blk', it.block.name), el('h1', 'gm-name', it.name), el('div', 'gm-dose', doseLine(it)));
    bodyEl.appendChild(hd);
    if (first && first.ex === it.ex && it.block.why) bodyEl.appendChild(el('div', 'gm-why', it.block.why));
    if (it.changed) bodyEl.appendChild(el('div', 'plan-note', it.changed));
    const fig = typeof FIG !== 'undefined' ? FIG.render(it.ex) : null;
    if (fig) bodyEl.appendChild(fig);
    const facts = el('div', 'gm-facts');
    const fact = (k, v) => { if (!v) return; const r = el('div', 'gm-fact'); r.append(el('span', 'gm-k', k), el('span', 'gm-v', v)); facts.appendChild(r); };
    fact('器材', ex.gear);
    const lastLog = ex.kind === 'lift' ? TR.lastLogged(S.days, it.key, S.date) : null;
    if (ex.kind === 'lift' && !lastLog) fact('第一次', ex.start);
    fact('準備', ex.setup);
    if (it.note) fact('今天', it.note);
    if (facts.children.length) bodyEl.appendChild(facts);
    const ol = el('ol', 'gm-steps'); for (const s of ex.steps || []) ol.appendChild(el('li', '', s)); bodyEl.appendChild(ol);
    if (ex.cues && ex.cues.length) { const c = el('div', 'gm-cue'); c.append(el('span', 'gm-k', '想著'), el('span', '', ex.cues[0])); bodyEl.appendChild(c); }
    const more = (title, items) => { if (!items || !items.length) return; const d = el('details', 'gm-more'); d.appendChild(el('summary', '', title)); const ul = el('ul'); for (const s of items) ul.appendChild(el('li', '', s)); d.appendChild(ul); bodyEl.appendChild(d); };
    more('容易做錯的地方', ex.errors);
    more('太難或太簡單', [ex.regress ? `太難：${ex.regress}` : '', ex.progress ? `太簡單：${ex.progress}` : '', ex.safety ? `注意：${ex.safety}` : ''].filter(Boolean));
    if (ex.kind !== 'warmup') {
      const a = el('a', 'lnk gm-yt', '看別人怎麼做（YouTube 搜尋）↗');
      a.href = 'https://www.youtube.com/results?search_query=' + encodeURIComponent(`${ex.name} ${ex.aka || ''} 教學`.replace(/\s+/g, ' '));
      a.target = '_blank'; a.rel = 'noopener';
      bodyEl.appendChild(a);
    }

    // bottom: the set in progress
    const act = el('div', 'gm-act');
    if (U.rest && U.rest.key === it.key) restPanel(act, it);
    else if (st.skipped) { act.appendChild(el('div', 'gm-setn', '這個動作今天跳過了')); const b = el('button', 'on gm-main', '還是要做'); b.onclick = () => { delete sesGym().skip[it.slot]; saveDay(); render(); }; act.appendChild(b); }
    else if (st.done) donePanel(act, it, st);
    else if (ex.kind === 'warmup') { const b = el('button', 'on gm-main', '熱身做完了'); b.onclick = () => { sesGym().warm = true; saveDay(); next(); }; act.appendChild(b); }
    else if (ex.kind === 'lift') liftPanel(act, it, st, lastLog);
    else { act.appendChild(el('div', 'gm-setn', `第 ${st.n + 1} 組／共 ${st.of} 組`)); const b = el('button', 'on gm-main', '這組做完'); b.onclick = () => logSet(it, st); act.appendChild(b); }
    foot.appendChild(act);
    const nav = el('div', 'gm-nav');
    const pv = el('button', 'ghost', '‹ 上一個'); pv.disabled = U.idx === 0; pv.onclick = () => go(U.idx - 1);
    const sw = el('button', 'ghost', '換動作'); sw.hidden = !it.slot || ex.kind === 'warmup' || st.n > 0; sw.onclick = () => { U.view = 'swap'; render(); };
    const sk = el('button', 'ghost', st.done || st.skipped ? '下一個 ›' : '跳過 ›');
    sk.onclick = () => { if (!st.done && !st.skipped) { const g = sesGym(); g.skip = g.skip || {}; g.skip[it.slot] = true; saveDay(); } next(); };
    nav.append(pv, sw, sk);
    foot.appendChild(nav);
  }
  // '8／邊' -> 每邊 8 下; '20–30 秒／邊' -> 每邊 20–30 秒; '15' -> 15 下
  function repsText(reps) {
    const m = String(reps).match(/^(.+?)／(邊|腳)$/);
    if (m) return `每${m[2]} ${m[1]}${/秒/.test(m[1]) ? '' : ' 下'}`;
    return /[下秒欄]/.test(String(reps)) ? String(reps) : `${reps} 下`;
  }
  function doseLine(it) {
    const p = [];
    if (it.sets && it.reps) p.push(`${it.sets} 組 × ${repsText(it.reps)}`);
    else if (it.reps) p.push(repsText(it.reps));
    if (it.rir !== undefined) p.push(`每組停在還能再做 ${it.rir} 下的地方`);
    if (it.rest) p.push(`組間休息 ${it.rest}`);
    return p.join('・');
  }

  // weight and reps for the next set of a lift, then one tap on how it felt
  function liftPanel(act, it, st, lastLog) {
    const ex = it.exd, v = entry(it);
    const [lo, hi] = TR.repRange(it.reps);
    const done = (v.sets || []).filter((x) => num(x.reps) !== null);
    const prevSet = done[done.length - 1];
    const step = ex.step || 2.5, target = it.rir !== undefined ? it.rir : 2;
    const fastOnly = it.rir === undefined; // light and fast: no reps-in-reserve target
    const prevDay = lastLog ? TR.lastLogged(S.days, it.key, lastLog.date) : null;
    const sug = ex.noKg ? null : TR.suggestLoad(it, lastLog, prevDay, holdReason(ex));
    let hint = '';
    if (U.kg === null) {
      if (prevSet) {
        let kg = num(prevSet.kg) || 0;
        const rir = num(prevSet.rir);
        if (rir !== null && rir > target && num(prevSet.reps) >= hi) { kg += step; hint = `上一組太輕：這組加到 ${kg} 公斤。`; }
        else if (rir !== null && rir > target) hint = `上一組太輕：重量不變，這組多做幾下（做到 ${hi} 下）。`;
        else if (rir !== null && rir < target - 1 && num(prevSet.reps) < lo) { kg = Math.max(0, kg - step); hint = `上一組太重：這組降到 ${kg} 公斤。`; }
        else if (fastOnly && rir !== null && rir <= 1) { const was = kg; kg = Math.max(0, kg - step); hint = was > 0 ? `上一組變慢了：這組降到 ${kg} 公斤，還是慢就做到這裡。` : '上一組變慢了：這組還是慢，就做到這裡。'; }
        U.kg = kg;
      } else U.kg = sug ? sug.kg : ex.kg0 || 0;
      const sameSet = lastLog && lastLog.log.sets[st.n];
      U.reps = prevSet ? num(prevSet.reps) : (sameSet && num(sameSet.reps)) || lo || 8;
    }
    act.appendChild(el('div', 'gm-setn', `第 ${st.n + 1} 組／共 ${st.of} 組${prevSet ? `　上一組 ${ex.noKg ? '' : `${prevSet.kg || 0} 公斤 × `}${prevSet.reps} 下` : ''}`));
    const tip = hint || (st.n === 0 ? (sug ? sug.text : lastLog ? '' : '第一次做：先用下面的重量試，太輕下一組再加。') : '');
    if (tip) act.appendChild(el('div', 'gm-tip', tip));
    const row = el('div', 'gm-inputs');
    const stepper = (label, key, inc, min) => {
      const w = el('div', 'gm-in'); w.appendChild(el('span', 'gm-inl', label));
      const c = el('div', 'gm-stp');
      const inp = el('input'); inp.type = 'number'; inp.inputMode = 'decimal'; inp.value = U[key]; inp.setAttribute('aria-label', label);
      inp.oninput = () => { U[key] = num(inp.value) === null ? 0 : num(inp.value); };
      const mk = (txt, d) => { const b = el('button', '', txt); b.setAttribute('aria-label', `${label}${d > 0 ? '加' : '減'}`); b.onclick = () => { U[key] = Math.max(min, Math.round(((num(U[key]) || 0) + d) * 100) / 100); inp.value = U[key]; }; return b; };
      c.append(mk('−', -inc), inp, mk('+', inc)); w.appendChild(c); return w;
    };
    if (!ex.noKg) row.appendChild(stepper(ex.kgLabel || '重量（公斤）', 'kg', step, 0));
    row.appendChild(stepper(/[邊腳]/.test(String(it.reps)) ? '每邊做了幾下' : '做了幾下', 'reps', 1, 1));
    act.appendChild(row);
    act.appendChild(el('div', 'gm-ask', '做完這組，按感覺：'));
    const feel = el('div', 'gm-feel');
    const feels = fastOnly
      ? [['很輕鬆', '每一下都很高', 5], ['剛好', '快，而且一樣高', 3], ['變慢了', '跳不高、起不來', 1]]
      : [['太輕', `還能再做 ${target + 2} 下以上`, target + 2], ['剛好', `還能再做 ${target} 下左右`, target], ['很吃力', '最多再 1 下', Math.max(0, Math.min(1, target - 2))]];
    for (const [label, sub, rir] of feels) {
      const b = el('button', label === '剛好' ? 'on' : ''); b.append(el('b', '', label), el('span', '', sub));
      b.onclick = () => logSet(it, st, { kg: ex.noKg ? '' : U.kg, reps: U.reps, rir });
      feel.appendChild(b);
    }
    act.appendChild(feel);
  }
  function holdReason(ex) {
    const ra = currentAssess();
    return ['yellow', 'red'].includes(ra.color) ? '是黃燈或紅燈' : S.plan && S.plan.exam ? '在考試期間' : S.plan && S.plan.deload ? '是減量週' : S.plan && S.plan.taper ? '在賽前減量' : (ex.loads || []).some((k) => ra.bySite[k]) ? '相關部位有痛' : '';
  }
  function logSet(it, st, set) {
    const ex = it.exd, v = entry(it);
    if (ex.kind === 'lift') {
      v.sets = (v.sets || []).filter((x) => num(x.reps) !== null || num(x.kg) !== null);
      v.sets.push({ kg: set.kg, reps: set.reps, rir: set.rir });
      v.done = true;
    } else {
      v.n = (num(v.n) || 0) + 1;
      if (ex.plyo && it.contacts) v.contacts = Math.round(it.contacts * Math.min(v.n, st.of) / st.of);
      if (v.n >= st.of) v.done = true;
    }
    saveDay();
    U.kg = U.reps = null;
    const now = state(it);
    if (now.done) { stopRest(); if (navigator.vibrate) navigator.vibrate(40); return next(); }
    const sec = TR.restSeconds(it.rest);
    if (sec) startRest(it, sec); else render();
  }
  function donePanel(act, it, st) {
    const v = entry(it);
    const sum = it.exd.kind === 'lift' ? (v.sets || []).filter((x) => num(x.reps) !== null).map((x) => (it.exd.noKg ? `${x.reps} 下` : `${x.kg || 0} × ${x.reps}`)).join('、') : `${st.n} 組`;
    act.appendChild(el('div', 'gm-setn ok', `✓ 做完了　${sum}`));
    const b = el('button', 'on gm-main', '下一個動作 ›'); b.onclick = next; act.appendChild(b);
    const u = el('button', 'ghost gm-undo', '多做一組，或改最後一組');
    u.onclick = () => {
      if (it.exd.kind === 'lift') { const last = v.sets.pop(); if (last) { U.kg = num(last.kg) || 0; U.reps = num(last.reps); } v.done = v.sets.length > 0; }
      else { v.n = Math.max(0, st.of - 1); v.done = false; if (it.exd.plyo && it.contacts) v.contacts = Math.round(it.contacts * v.n / st.of); }
      saveDay(); render();
    };
    act.appendChild(u);
  }

  // rest between sets: counts down from a timestamp, so a locked screen does not stop it
  function startRest(it, sec) {
    stopRest();
    U.rest = { key: it.key, end: Date.now() + sec * 1000, total: sec, rung: false };
    render();
    U.timer = setInterval(tick, 250);
  }
  function stopRest() { clearInterval(U.timer); U.timer = null; U.rest = null; }
  function tick() {
    if (!U.rest) return;
    const left = Math.max(0, (U.rest.end - Date.now()) / 1000);
    const t = root().querySelector('.gm-clock'), f = root().querySelector('.gm-restbar i');
    if (t) t.textContent = fmtTime(Math.ceil(left));
    if (f) f.style.width = `${100 - Math.min(100, 100 * left / U.rest.total)}%`;
    if (left <= 0 && !U.rest.rung) {
      U.rest.rung = true;
      if (navigator.vibrate) navigator.vibrate([180, 90, 180]);
      const p = root().querySelector('.gm-rest'); if (p) p.classList.add('up');
      const l = root().querySelector('.gm-restl'); if (l) l.textContent = '時間到，做下一組';
    }
  }
  function restPanel(act, it) {
    const st = state(it);
    const p = el('div', 'gm-rest');
    p.append(el('div', 'gm-restl', `休息一下，接著第 ${st.n + 1} 組／共 ${st.of} 組`), el('div', 'gm-clock', fmtTime(Math.ceil(Math.max(0, (U.rest.end - Date.now()) / 1000)))));
    const bar = el('div', 'gm-restbar'); bar.appendChild(el('i')); p.appendChild(bar);
    act.appendChild(p);
    const row = el('div', 'gm-restbtn');
    const more = el('button', '', '+30 秒'); more.onclick = () => { U.rest.end = Math.max(U.rest.end, Date.now()) + 30000; U.rest.total += 30; U.rest.rung = false; p.classList.remove('up'); tick(); };
    const goNow = el('button', 'on', '開始下一組'); goNow.onclick = () => { stopRest(); render(); };
    row.append(more, goNow); act.appendChild(row);
    tick();
  }

  // the whole session at a glance
  function viewList(bodyEl, foot, list) {
    let last = '';
    list.forEach((it, i) => {
      if (it.block.name !== last) { last = it.block.name; bodyEl.appendChild(el('div', 'gy-blk', last)); }
      const s = state(it);
      const r = el('button', 'gy-row big' + (s.done ? ' done' : '') + (s.skipped ? ' skip' : '') + (i === U.idx ? ' cur' : ''));
      r.append(el('i', 'gy-mark', s.done ? '✓' : ''), el('span', 'gy-rn', it.name), el('span', 'gy-rd', s.skipped ? '跳過' : s.n && !s.done ? `${s.n}／${s.of} 組` : shortDose(it)));
      r.onclick = () => go(i);
      bodyEl.appendChild(r);
    });
    const b = el('button', 'on gm-main', list.every(closed) ? '填寫這次的紀錄' : '今天做到這裡，結束訓練');
    b.onclick = () => { stopRest(); U.view = 'finish'; render(); };
    foot.appendChild(b);
  }

  // another exercise for the same slot
  function viewSwap(bodyEl, foot, it, gi) {
    const slot = G.sessions[gi.which].slots.find((x) => x.id === it.slot);
    const cands = slot ? TR.gymCands(S.profile, gi.venue, slot) : [];
    bodyEl.appendChild(el('h1', 'gm-name', '換一個動作'));
    bodyEl.appendChild(el('div', 'gm-dose', `器材被佔用、或這個不會做時用。換了以後，下次在${venueOf(gi.venue).name}也會排這個。`));
    for (const c of cands) {
      const ex = TKB.exercises[c.ex];
      const r = el('button', 'gm-cand' + (c.ex === it.ex ? ' cur' : ''));
      const tx = el('div'); tx.append(el('b', '', ex.name + (c.ex === it.ex ? '（現在的）' : '')), el('span', '', ex.gear || ex.purpose || ''));
      r.appendChild(tx);
      r.onclick = () => (c.ex === it.ex ? (U.view = 'step', render()) : swapTo(it, c.ex));
      bodyEl.appendChild(r);
    }
    if (cands.length <= 1) bodyEl.appendChild(el('div', 'plan-desc', '這個場地目前沒有別的替代動作。'));
    const gb = el('button', 'ghost', `${venueOf(gi.venue).name}的器材和這裡列的不一樣？`); gb.onclick = () => { U.view = 'gear'; render(); };
    bodyEl.appendChild(gb);
    const b = el('button', 'gm-main', '不換了'); b.onclick = () => { U.view = 'step'; render(); }; foot.appendChild(b);
  }

  // what this venue has
  function viewGear(bodyEl, foot, gi) {
    const v = venueOf(gi.venue), has = TR.gymHas(S.profile, v.id);
    bodyEl.appendChild(el('h1', 'gm-name', `${v.name}有哪些器材`));
    bodyEl.appendChild(el('div', 'gm-dose', '有的打勾。課表只會排這裡做得到的動作；改一次就會記住。'));
    const list = el('div', 'gm-gear');
    for (const g of G.gear) {
      const l = el('label', 'rt'); const cb = el('input'); cb.type = 'checkbox'; cb.checked = has.includes(g.id);
      cb.onchange = () => setGear(v.id, g.id, cb.checked);
      l.append(cb, el('span', 'rt-n', g.name)); list.appendChild(l);
    }
    bodyEl.appendChild(list);
    const b = el('button', 'on gm-main', '好了'); b.onclick = () => { if (started()) { U.view = 'step'; render(); } else close(); };
    foot.appendChild(b);
  }

  // after the last exercise: how long, how hard, anything that hurts
  function viewFinish(bodyEl, foot, list) {
    const d = day(), s = d.session, g = s.gym;
    const nDone = list.filter((it) => state(it).n > 0 || state(it).done).length;
    if (!num(s.minutes) && g && g.start && S.date === TR.today()) s.minutes = String(Math.max(5, Math.min(180, Math.round((Date.now() - g.start) / 60000))));
    bodyEl.appendChild(el('h1', 'gm-name', nDone === list.length ? '做完了' : `今天做了 ${nDone}／${list.length} 個動作`));
    const ml = el('label', 'fld gm-min', '這次練了幾分鐘'); const mi = el('input'); mi.type = 'number'; mi.inputMode = 'numeric'; mi.step = 5; mi.min = 0; mi.value = s.minutes ?? ''; mi.oninput = () => { s.minutes = mi.value; saveDay(); }; ml.appendChild(mi); bodyEl.appendChild(ml);
    bodyEl.appendChild(el('div', 'sub-h', '整體有多累'));
    const rpe = el('div', 'seg rpe');
    const lab = el('div', 'wl-a', num(s.rpe) !== null ? `${s.rpe}：${TKB.rpe[s.rpe]}` : '0 = 完全不累，10 = 這輩子最累的一次');
    for (let v = 0; v <= 10; v++) { const b = el('button', num(s.rpe) === v ? 'on' : '', String(v)); b.onclick = () => { s.rpe = v; saveDay(); for (const c of rpe.children) c.classList.toggle('on', c === b); lab.textContent = `${v}：${TKB.rpe[v]}`; }; rpe.appendChild(b); }
    bodyEl.append(rpe, lab);
    bodyEl.appendChild(el('div', 'sub-h', '有沒有哪裡痛？沒有就不用點'));
    const pg = el('div', 'pain'); bodyEl.appendChild(pg);
    s.painAfter = s.painAfter || {};
    painGrid(pg, s.painAfter, () => saveDay());
    const nl = el('label', 'fld wide', '想記下來的（哪個動作不順、下次要注意的）'); const nt = el('textarea'); nt.rows = 2; nt.value = s.notes || ''; nt.oninput = () => { s.notes = nt.value; saveDay(); }; nl.appendChild(nt); bodyEl.appendChild(nl);
    if (list.some((it) => !closed(it))) { const back = el('button', 'ghost', '‹ 回去繼續做'); back.onclick = () => go(firstOpen(list)); bodyEl.appendChild(back); }
    const b = el('button', 'on gm-main', '完成，回到今天');
    b.onclick = () => { for (const it of list) { const st = state(it); if (st.n > 0 && it.exd.kind !== 'warmup') entry(it).done = true; } saveDay(); close(); };
    foot.appendChild(b);
  }

  return { planCard, offer, start, open, close, steps, state, makeToday };
})();
