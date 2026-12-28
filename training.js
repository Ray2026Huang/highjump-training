'use strict';
// Training tracker page: morning check-in, today's plan adjusted by readiness, session log,
// weekly plan and periodisation, exercise teaching, load and recovery charts, fitness tests.
// Logic is in training-core.js (TR); content and thresholds in training-kb.js (TKB).

const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
// a line icon from the sprite in index.html
const icon = (name) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('class', 'i'); s.setAttribute('aria-hidden', 'true'); const u = document.createElementNS('http://www.w3.org/2000/svg', 'use'); u.setAttribute('href', '#i-' + name); s.appendChild(u); return s; };
const svgEl = (tag, attrs) => { const n = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const k in attrs) n.setAttribute(k, attrs[k]); return n; };
const num = TR.num;
const COLOR = { line: '#3987e5', band: 'rgba(57, 135, 229, 0.13)', p1: '#b9d4f5', p2: '#7fb0ec', p3: '#3987e5', p4: '#1c4f99', warn: '#e8833a', grid: '#262b31', zero: '#4a515a' };
const READY = { none: ['尚未判定', ''], building: ['基準建立中：照課表、保守', 'b'], green: ['照課表練', 'g'], yellow: ['減量、不衝最大', 'y'], red: ['紅燈', 'r'] };

const S = { profile: null, teamPlan: null, days: {}, date: TR.today(), tab: 'today', timers: {}, pending: new Set(), trials: [], libCat: '', libSel: null, guide: '' };

// The profile the plan logic uses: the team plan (phase, week, team competitions) merged into
// the athlete's own settings, unless the athlete chose to run their own plan.
const TEAM_KEYS = ['phase', 'phaseStart', 'week'];
function usingTeamPlan() { return !!(Store.team && S.teamPlan && !S.profile.ownPlan); }
function PE() {
  if (!Store.team || !S.teamPlan) return S.profile;
  const out = Object.assign({}, S.profile);
  if (usingTeamPlan()) for (const k of TEAM_KEYS) out[k] = S.teamPlan[k];
  // team competitions count for everyone, also for athletes on their own plan
  out.competitions = [...S.teamPlan.competitions.map((c) => Object.assign({ team: true }, c)), ...S.profile.competitions];
  return out;
}
function loadTeamPlan() {
  const t = Store.team;
  if (!t) { S.teamPlan = null; return; }
  const n = TR.normalizeProfile(t.plan && t.plan.phase ? t.plan : Object.assign({}, S.profile, t.plan || {}));
  S.teamPlan = { phase: n.phase, phaseStart: n.phaseStart, week: n.week, competitions: (t.plan && t.plan.competitions) || [] };
}

// ---------- storage ----------
function day(date = S.date) {
  if (!S.days[date]) S.days[date] = TR.blankDay(date);
  const d = S.days[date];
  d.checkin = d.checkin || {}; d.checkin.pain = d.checkin.pain || {}; d.routine = d.routine || {}; d.tests = d.tests || {};
  return d;
}
function setSave(text) { $('tSave').textContent = text; }
const FAIL = { local: '儲存失敗，伺服器有在跑嗎？', cloud: '儲存失敗，連上網路後會自動重試', demo: '' };
function saveDay(date = S.date) {
  S.pending.add(date);
  setSave(Store.mode === 'demo' ? '' : '尚未儲存…');
  clearTimeout(S.timers[date]);
  S.timers[date] = setTimeout(() => flushDay(date), 600);
  if (S.tab === 'today' || S.tab === 'train') { cancelAnimationFrame(S.heroRaf); S.heroRaf = requestAnimationFrame(renderHero); }
}
// The coach's programme: the site never holds its content (匯出規則.md 7.5), only whether it was done.
// profile.coachPlan = this person usually follows it; day.coach = true/false overrides it for one day.
function useCoach(date = S.date) { const d = S.days[date]; return d && typeof d.coach === 'boolean' ? d.coach : !!(S.profile && S.profile.coachPlan); }
// Days the site does not plan, only ticks: team practice (day type 'team') and the coach's programme.
const isTeamDay = (date = S.date) => TR.dayTypeFor(PE(), S.days, date).id === 'team';
function guided(date = S.date) { return isTeamDay(date) ? 'team' : useCoach(date) ? 'coach' : ''; }
const GUIDED = {
  team: { name: '全隊共練', tick: '共練做完了', start: '共練做完了', tickNote: '只記有沒有去練，隊友也只看得到這個。共練外自己多做的項目可以在下面加。' },
  coach: { name: '教練課表', tick: '教練課表做完了', start: '教練課表做完了', tickNote: '只記有沒有做完，隊友也只看得到這個。課表外多做的項目可以在下面加。' },
};
const guidedDone = (s) => !!(s && s.done && (s.coach || s.team));
// What teammates see for one day: the light colour, whether a session was logged, what was done.
function shareOf(date) {
  const d = S.days[date];
  const a = TR.assess(PE(), S.days, date);
  const s = d.session;
  const items = [];
  if (s) for (const [k, v] of Object.entries(s.items || {})) { const ex = TKB.exercises[k.split('#')[0]]; if (v && v.done && ex && !items.includes(ex.name)) items.push(ex.name); }
  if (guidedDone(s)) items.unshift(s.team ? '全隊共練' : '教練課表');
  const trained = !!s && (items.length > 0 || num(s.minutes) > 0);
  const g = guided(date);
  const planned = g ||  TR.planFor(PE(), S.days, date, a.color === 'none' ? null : a).typeId;
  return { light: a.color, trained, dayType: (s && s.dayType) || d.dayType || planned, done: { items, routine: TKB.routine.filter((r) => d.routine && d.routine[r.id]).length, of: TKB.routine.length } };
}
async function flushDay(date) {
  if (!S.pending.has(date)) return;
  S.pending.delete(date);
  try {
    await Store.saveDay(date, S.days[date], Store.hasTeams ? shareOf(date) : null);
    if (Store.mode !== 'demo') setSave('已儲存 ' + new Date().toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit' }));
  } catch (e) {
    S.pending.add(date); setSave(FAIL[Store.mode] || '儲存失敗');
    clearTimeout(S.timers.retry); S.timers.retry = setTimeout(() => { for (const x of [...S.pending]) flushDay(x); }, 20000);
  }
}
function saveProfile() {
  setSave('尚未儲存…');
  clearTimeout(S.timers.profile);
  S.timers.profile = setTimeout(async () => {
    try { await Store.saveProfile(S.profile); setSave(Store.mode === 'demo' ? '' : '已儲存'); }
    catch { setSave(FAIL[Store.mode] || '儲存失敗'); }
  }, 400);
}
function saveTeamPlan() {
  setSave('尚未儲存…');
  clearTimeout(S.timers.team);
  S.timers.team = setTimeout(async () => {
    try { await Store.saveTeamPlan(S.teamPlan); setSave(Store.mode === 'demo' ? '' : '隊課表已儲存'); if (S.tab === 'plan' && !document.activeElement.matches('input, select')) renderPlanTab(); }
    catch (e) { setSave('隊課表儲存失敗：' + Store.errorText(e)); }
  }, 600);
}
function flushAll() { for (const date of [...S.pending]) { clearTimeout(S.timers[date]); flushDay(date); } }
window.addEventListener('beforeunload', flushAll);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushAll(); });

// ---------- navigation ----------
function show(tab) {
  if (S.tab !== tab) window.scrollTo(0, 0);
  S.tab = tab;
  // phones split 今天 into 狀態 (tab 'today') and 訓練 (tab 'train'); wide screens show both as 今天
  const phone = isPhone();
  if (tab === 'train' && !phone) tab = S.tab = 'today';
  for (const b of $('tabs').children) b.classList.toggle('on', b.dataset.tab === tab);
  const view = tab === 'train' ? 'today' : tab;
  for (const v of document.querySelectorAll('.tr-view')) v.hidden = v.id !== 'v-' + view;
  $('v-today').dataset.part = tab === 'train' ? 'train' : 'status';
  $('dPick').value = S.date;
  const q = new URLSearchParams({ tab, date: S.date });
  if (tab === 'library' && S.libSel) q.set('ex', S.libSel);
  if (tab === 'guide' && S.guide) q.set('c', S.guide);
  if (Store.mode === 'demo') q.set('demo', '');
  history.replaceState(null, '', '?' + q);
  ({ today: renderToday, train: renderToday, plan: renderPlanTab, team: renderTeam, library: renderLibrary, trends: renderTrends, tests: renderTests, guide: renderGuide })[tab]();
  const n = Object.values(S.days).filter((d) => d.checkin && TR.wellnessScore(d.checkin) !== null).length;
  $('tStatus').textContent = `${TR.label(S.date)}${S.date === TR.today() ? '・今天' : ''}　已有 ${n} 天的早上狀態`;
}
function isPhone() { return matchMedia('(max-width: 760px)').matches; }
function goDate(date) { if (!date) return; S.date = date; show(S.tab); }

// ---------- today ----------
function renderToday() {
  // a finished morning check-in folds into one line when you come back to the day
  if (S.amFor !== S.date) { S.amFor = S.date; S.amOpen = TR.wellnessScore(day().checkin) === null; S.planOpen = undefined; }
  renderCheckin();
  renderReadyAndPlan();
  renderSession();
  renderRoutine();
  renderVideos();
  renderTeamToday();
}

function renderCheckin() {
  const c = day().checkin;
  $('amBody').hidden = !S.amOpen;
  $('amSum').hidden = !!S.amOpen;
  $('amDone').onclick = () => { S.amOpen = false; renderCheckin(); if (matchMedia('(max-width: 760px)').matches) $('readyCard').scrollIntoView({ behavior: 'smooth', block: 'start' }); };
  if (!S.amOpen) { renderAmSummary(c); return; }
  const box = $('wellness'); box.textContent = '';
  for (const w of TKB.wellness) {
    const row = el('div', 'wl-item');
    const head = el('div', 'wl-h'); head.append(el('span', 'wl-n', w.label), el('span', 'wl-a', num(c[w.id]) ? w.anchors[num(c[w.id]) - 1] : w.ask));
    const btns = el('div', 'seg');
    for (let v = 1; v <= 5; v++) {
      const b = el('button', num(c[w.id]) === v ? 'on' : '', String(v));
      b.title = w.anchors[v - 1];
      b.setAttribute('aria-label', `${w.label} ${v}：${w.anchors[v - 1]}`);
      b.onclick = () => { c[w.id] = num(c[w.id]) === v ? null : v; saveDay(); renderCheckin(); renderReadyAndPlan(); };
      btns.appendChild(b);
    }
    row.append(head, btns);
    box.appendChild(row);
  }
  const score = TR.wellnessScore(c);
  const sc = el('div', 'wl-score', score === null ? '五項都填完會算出狀態分數（5 到 25，越高越好）' : `狀態分數 ${score}／25`);
  box.appendChild(sc);
  sleepPick(c);
  for (const [id, key] of [['ill', 'ill'], ['cmj', 'cmj'], ['hrv', 'hrv'], ['rhr', 'rhr'], ['mass', 'mass'], ['amNote', 'note']]) {
    const inp = $(id); inp.value = c[key] ?? '';
    inp.oninput = inp.onchange = () => { c[key] = inp.value; saveDay(); renderReadyAndPlan(); };
  }
  painGrid($('painAm'), c.pain, () => { saveDay(); renderReadyAndPlan(); });
  for (const k of ['feelOff']) { const cb = $(k); cb.checked = !!c[k]; cb.onchange = () => { c[k] = cb.checked || undefined; saveDay(); renderReadyAndPlan(); }; }
  $('optNote').textContent = TKB.optionalNote;
}

function renderAmSummary(c) {
  const box = $('amSum'); box.textContent = '';
  const score = TR.wellnessScore(c), sh = num(c.sleepH);
  const parts = [score === null ? '狀態還沒填完' : `狀態 ${score}／25`];
  if (sh !== null) { const h = Math.floor(sh), m = Math.round((sh - h) * 6) * 10; parts.push(`睡 ${h} 小時${m ? ` ${m} 分` : ''}`); }
  const pains = TKB.painSites.filter((p) => num(c.pain[p.id])).map((p) => `${p.short}${TR.painWord(num(c.pain[p.id]))}`);
  const sore = TKB.painSites.filter((p) => num(c.pain[p.id])).sort((a, b) => num(c.pain[b.id]) - num(c.pain[a.id]));
  parts.push(!pains.length ? '沒有痛' : pains.length <= 3 ? pains.join('、') : `${pains.length} 個部位會痛，最痛：${sore[0].short}`);
  if (c.ill) parts.push(c.ill === 'mild' ? '輕微感冒' : '生病');
  if (c.feelOff) parts.push('覺得不對');
  box.appendChild(el('span', 'am-sum-t', parts.join('・')));
  const b = el('button', 'ghost', '修改'); b.onclick = () => { S.amOpen = true; renderCheckin(); }; box.appendChild(b);
}

// sleep as hours + minutes; stored as decimal hours in checkin.sleepH
function sleepPick(c) {
  const hr = $('sleepHr'), mi = $('sleepMin');
  hr.textContent = ''; mi.textContent = '';
  hr.appendChild(new Option('—', ''));
  for (let h = 3; h <= 12; h++) hr.appendChild(new Option(String(h), String(h)));
  for (let m = 0; m < 60; m += 10) mi.appendChild(new Option(String(m).padStart(2, '0'), String(m)));
  const v = num(c.sleepH);
  if (v !== null) { let h = Math.floor(v), m = Math.round((v - h) * 6) * 10; if (m === 60) { h++; m = 0; } if (h < 3) hr.appendChild(new Option(String(h), String(h))); hr.value = String(h); mi.value = String(m); } else { hr.value = ''; mi.value = '0'; }
  mi.disabled = hr.value === '';
  hr.onchange = mi.onchange = () => { c.sleepH = hr.value === '' ? '' : Math.round((Number(hr.value) + Number(mi.value) / 60) * 100) / 100; mi.disabled = hr.value === ''; saveDay(); renderReadyAndPlan(); };
}

// pain: tap the parts that hurt, then pick how much. Three levels map onto the 0-10 rules
// (below yellow / yellow / red), so old records with any number still read correctly.
const PAIN_LEVELS = [[2, '有一點'], [4, '會影響動作'], [7, '很痛']];
const painLevel = (v) => (v >= TKB.rules.painRed ? 7 : v >= TKB.rules.painYellow ? 4 : 2);
function painGrid(box, pain, onChange) {
  box.textContent = '';
  const chips = el('div', 'pain-chips');
  for (const site of TKB.painSites) {
    const v = num(pain[site.id]) || 0;
    const b = el('button', 'chip' + (v ? ' on lv' + painLevel(v) : ''), site.id === 'other' ? '其他（寫在備註）' : site.short);
    b.title = site.label;
    b.onclick = () => { if (v) delete pain[site.id]; else pain[site.id] = 2; onChange(); painGrid(box, pain, onChange); };
    chips.appendChild(b);
  }
  box.appendChild(chips);
  for (const site of TKB.painSites) {
    const v = num(pain[site.id]) || 0;
    if (!v) continue;
    const row = el('div', 'pain-row lv' + painLevel(v));
    const seg = el('div', 'seg');
    for (const [lv, label] of PAIN_LEVELS) {
      const b = el('button', painLevel(v) === lv ? 'on' : '', label);
      b.onclick = () => { pain[site.id] = lv; onChange(); painGrid(box, pain, onChange); };
      seg.appendChild(b);
    }
    row.append(el('span', 'pain-n', site.label), seg);
    box.appendChild(row);
  }
}

// ---------- overview band at the top of 今天 ----------
const HERO_LIGHT = { green: ['g', '綠燈・照課表'], yellow: ['y', '黃燈・減量'], red: ['r', '紅燈・不練高強度'], building: ['b', '基準建立中'], none: ['n', '早上狀態還沒填'] };
function heroDay(date) {
  const d = S.days[date];
  if (!d) return { light: 'none', trained: false };
  const a = TR.assess(PE(), S.days, date);
  const s = d.session;
  const done = s ? guidedDone(s) || Object.values(s.items || {}).some((v) => v && v.done) || num(s.minutes) > 0 : false;
  return { light: a.color, trained: done };
}
function renderHero() {
  const box = $('hero'); if (!box || !S.plan) return;
  box.textContent = '';
  const dt = TR.parse(S.date), isToday = S.date === TR.today();
  const dtype = TKB.dayTypes.find((t) => t.id === S.plan.typeId) || { name: S.plan.typeId };
  const left = el('div', 'hero-l');
  const date = el('div', 'hero-date');
  date.append(el('span', 'hero-md', `${dt.getMonth() + 1}/${dt.getDate()}`), el('span', 'hero-wd', `星期${TR.WD[dt.getDay()]}${isToday ? '・今天' : ''}`));
  left.appendChild(date);
  const meta = el('div', 'hero-meta');
  const g = guided();
  meta.appendChild(el('span', 'hero-type', g ? GUIDED[g].name : `${S.plan.phase.name}・${isGymDay() ? TKB.gym.sessions[S.plan.gym.which].name : dtype.name}`));
  const a = currentAssess(), L = HERO_LIGHT[a.color] || HERO_LIGHT.none;
  const pill = el('span', 'hero-pill ' + L[0]); pill.append(el('i', 'ready-dot ' + L[0]), document.createTextNode(L[1]));
  meta.appendChild(pill);
  left.appendChild(meta);
  // progress: planned items done + daily routine
  const d = S.days[S.date] || {}, s = d.session;
  const planned = planItemsFlat().filter((it) => !it.dropped);
  const doneN = s ? planned.filter((it) => s.items && s.items[it.key] && s.items[it.key].done).length : 0;
  const rDone = TKB.routine.filter((r) => d.routine && d.routine[r.id]).length;
  const prog = el('div', 'hero-prog');
  const bar = (label, n, of) => {
    const r = el('div', 'hp-row');
    const track = el('div', 'hp-track'); const fill = el('i', 'hp-fill'); fill.style.width = of ? Math.round(100 * Math.min(n, of) / of) + '%' : '0%'; track.appendChild(fill);
    r.append(el('span', 'hp-n', label), track, el('span', 'hp-v', of ? `${n}／${of}` : '—'));
    return r;
  };
  prog.append(g ? bar(GUIDED[g].name, guidedDone(s) ? 1 : 0, 1) : bar('課表', doneN, planned.length), bar('每天都做', rDone, TKB.routine.length));
  left.appendChild(prog);
  // this week
  const wk = el('div', 'hero-week');
  const mon = TR.weekStart(S.date);
  let trainedN = 0;
  for (let i = 0; i < 7; i++) {
    const ds = TR.addDays(mon, i), x = heroDay(ds), p = TR.parse(ds);
    if (x.trained) trainedN++;
    const b = el('button', 'hw' + (ds === S.date ? ' sel' : '') + (ds === TR.today() ? ' now' : '') + (ds > TR.today() ? ' future' : ''));
    b.title = `${TR.label(ds)}・${(HERO_LIGHT[x.light] || HERO_LIGHT.none)[1]}${x.trained ? '・有練' : ''}`;
    const gd = guided(ds), tid = gd === 'coach' ? 'coach' : TR.dayTypeFor(PE(), S.days, ds).id;
    b.append(el('span', 'hw-wd', TR.WD[p.getDay()]), el('span', 'hw-d', String(p.getDate())), el('span', 'hw-t', SHORT[tid] || ''), el('i', 'hw-mark ' + (HERO_LIGHT[x.light] || HERO_LIGHT.none)[0] + (x.trained ? ' done' : '')));
    b.onclick = () => goDate(ds);
    wk.appendChild(b);
  }
  const right = el('div', 'hero-r');
  const wh = el('div', 'hero-wh'); wh.append(el('span', '', '這一週'), el('span', 'hero-wn', `練了 ${trainedN} 天`));
  right.append(wh, wk);
  box.append(left, right);
}

function currentAssess(date = S.date) { return TR.assess(PE(), S.days, date); }

function renderReadyAndPlan() {
  const a = currentAssess();
  const card = $('readyCard'); card.className = 'card ready-card ' + (READY[a.color][1] || '');
  $('readySub').textContent = TR.label(S.date);
  const box = $('ready'); box.textContent = '';
  const badge = el('div', 'ready-badge'); badge.append(el('span', 'ready-dot'), el('span', 'ready-t', READY[a.color][0]));
  box.appendChild(badge);
  if (a.reasons.length) { const ul = el('ul', 'ready-list'); for (const r of a.reasons.sort((x, y) => y.level - x.level)) ul.appendChild(el('li', r.level === 2 ? 'r' : 'y', r.text)); box.appendChild(ul); }
  else if (a.color === 'green') box.appendChild(el('div', 'ready-p', '沒有需要調整的訊號。'));
  if (a.changes.length) { box.appendChild(el('div', 'sub-h', '今天怎麼調整')); const ul = el('ul', 'ready-list plain'); for (const t of a.changes) ul.appendChild(el('li', '', t)); box.appendChild(ul); }
  // background and the long note go behind one line, so the card shows what to do first
  const more = el('details', 'more'); more.appendChild(el('summary', '', a.info.length ? `更多說明（${a.info.length}）` : '燈號怎麼判斷'));
  for (const t of a.info) more.appendChild(el('div', 'ready-i', t));
  box.appendChild(more);
  const rn = el('div', 'coach-note', TKB.readyNote + ' '); const ra = el('a', 'lnk', '燈號與每日流程的說明'); ra.href = '?tab=guide&c=daily'; ra.onclick = (e) => { e.preventDefault(); S.guide = 'daily'; show('guide'); }; rn.appendChild(ra); more.appendChild(rn);
  renderPlan(a);
  renderHero();
}

function planItemDose(it) {
  const p = [];
  if (it.sets && it.reps) p.push(`${it.sets} × ${it.reps}`);
  else if (it.reps) p.push(String(it.reps));
  if (it.rir !== undefined) p.push(`保留 ${it.rir} 下`);
  if (it.contacts) p.push(`共 ${it.contacts} 次著地`);
  if (it.meters) p.push(`九成五以上共 ${it.meters} 公尺`);
  if (it.fullJumps !== undefined) p.push(`全程跳最多 ${it.fullJumps} 次`);
  if (it.time) p.push(it.time);
  if (it.rest) p.push(`休息 ${it.rest}`);
  return p.join('・');
}

function renderPlan(a) {
  const plan = TR.planFor(PE(), S.days, S.date, a);
  S.plan = plan;
  const dtype = TKB.dayTypes.find((t) => t.id === plan.typeId) || { name: plan.typeId };
  $('planSub').textContent = `${plan.phase.name}・${dtype.name}`;
  const box = $('plan'); box.textContent = '';
  const g = guided();
  if (g !== 'team') box.appendChild(sourceSeg());
  if (g === 'coach') return renderGuidedPlan('coach', a, box);
  const head = el('div', 'plan-head');
  const sel = el('select'); sel.setAttribute('aria-label', '這天的日子類型');
  sel.appendChild(new Option(`依安排（${(TKB.dayTypes.find((t) => t.id === TR.dayTypeFor(PE(), Object.assign({}, S.days, { [S.date]: Object.assign({}, day(), { dayType: '' }) }), S.date).id) || {}).name || ''}）`, ''));
  for (const t of TKB.dayTypes) sel.appendChild(new Option(t.name, t.id));
  sel.value = day().dayType || '';
  sel.onchange = () => { day().dayType = sel.value; saveDay(); renderReadyAndPlan(); renderSession(); };
  head.append(el('span', 'plan-why', plan.dayType.why === '這天手動指定' ? '這天手動指定為' : '今天是'), sel);
  box.appendChild(head);
  if (g === 'team') return renderGuidedPlan('team', a, box);
  if (isGymDay()) return Gym.planCard(plan, a, box);
  if (dtype.desc) box.appendChild(el('div', 'plan-desc', dtype.desc));
  for (const n of plan.notes) box.appendChild(el('div', 'plan-note', n));
  Gym.offer(box);
  if (!plan.blocks.length) box.appendChild(el('div', 'plan-desc', '這天沒有排訓練。'));
  // on a phone the full plan folds away once logging starts: the log below lists the same items
  const nItems = plan.blocks.reduce((n, b) => n + b.items.filter((x) => !x.dropped).length, 0);
  const wrap = el('details', 'plan-blocks');
  wrap.open = S.planOpen ?? !(isPhone() && day().session);
  const sm = el('summary', '', `完整課表與說明（${nItems} 項）`);
  sm.onclick = () => { S.planOpen = !wrap.open; }; // only a tap counts as a choice, not the default
  wrap.appendChild(sm);
  if (plan.blocks.length) box.appendChild(wrap);
  for (const b of plan.blocks) {
    const sec = el('div', 'blk');
    const h = el('div', 'blk-h'); h.append(el('span', 'blk-n', b.name), el('span', 'blk-m', b.minutes ? `約 ${b.minutes} 分鐘` : ''));
    sec.appendChild(h);
    if (b.note) sec.appendChild(el('div', 'blk-note', b.note));
    for (const it of b.items) {
      const r = el('div', 'pi' + (it.dropped ? ' dropped' : ''));
      const nm = el('button', 'pi-n', it.name); nm.onclick = () => openExercise(it.ex);
      r.append(nm, el('span', 'pi-d', planItemDose(it)));
      if (it.note) r.appendChild(el('div', 'pi-note', it.note));
      if (it.changed) r.appendChild(el('div', 'pi-ch', it.changed));
      sec.appendChild(r);
    }
    wrap.appendChild(sec);
  }
}

function sourceSeg() {
  const seg = el('div', 'seg src-seg');
  seg.setAttribute('aria-label', '今天照哪一份課表');
  for (const [v, label] of [[false, '系統課表'], [true, '教練課表']]) {
    const b = el('button', useCoach() === v ? 'on' : '', label);
    b.onclick = () => {
      if (useCoach() === v) return;
      const d = day();
      d.coach = v === !!S.profile.coachPlan ? undefined : v;
      if (d.session) { if (v) { d.session.coach = true; d.session.dayType = 'coach'; } else { delete d.session.coach; delete d.session.done; d.session.dayType = S.plan.typeId; } }
      saveDay(); renderReadyAndPlan(); renderSession();
    };
    seg.appendChild(b);
  }
  return seg;
}
const COACH_LIGHT = {
  none: '先填上面的早上狀態，看今天要不要調整。',
  building: '基準建立中：照教練的安排練，重量留一點餘力，先不衝最大。',
  green: '綠燈：照教練的安排練。',
  yellow: '黃燈：照教練的安排，但重量降約一成、每個動作少一組，不衝最大；彈跳和衝刺的次數也減少。跟教練說一聲。',
  red: '紅燈：今天不做高強度的重量、彈跳和衝刺，改做輕鬆的活動度或休息。跟教練說一聲。',
};
function renderGuidedPlan(kind, a, box) {
  $('planSub').textContent = GUIDED[kind].name;
  box.appendChild(el('div', 'plan-desc', kind === 'team'
    ? '今天是全隊共練：照教練當天的安排練，系統不另外排課。練完到下面的「訓練後紀錄」打勾。'
    : '照教練給的課表練。課表內容不會放在這裡，練完到下面的「訓練後紀錄」打勾。'));
  box.appendChild(el('div', a.color === 'yellow' || a.color === 'red' ? 'plan-note' : 'plan-desc coach-light ' + a.color, COACH_LIGHT[a.color] || COACH_LIGHT.none));
  box.appendChild(el('div', 'note', kind === 'team'
    ? '今天沒去共練、要自己練的話，在上面把今天改成別的日子。'
    : '想改回系統排的課表，按上面的「系統課表」。平常都跟教練的話，可以到「課表與週期」的基本資料打勾，就不用每天切換。'));
  Gym.offer(box);
}
// A gym day: the plan is one of the two gym sessions (training-gym.js), run from gym.js.
function isGymDay() { return !!(S.plan && S.plan.gym && S.plan.typeId === 'gym' && S.plan.phase.id !== 'trans') && !guided(); }

// ---------- session log ----------
function planItemsFlat() {
  if (guided()) return [];
  const out = [];
  const seen = {};
  for (const b of (S.plan && S.plan.blocks) || []) for (const it of b.items) {
    if (it.dropped) continue;
    const ex = TKB.exercises[it.ex];
    if (!ex || ex.kind === 'warmup' || ex.nolog) continue;
    seen[it.ex] = (seen[it.ex] || 0) + 1;
    out.push(Object.assign({}, it, { key: seen[it.ex] > 1 ? `${it.ex}#${seen[it.ex]}` : it.ex, exd: ex }));
  }
  return out;
}

function renderSession() {
  if (!S.plan) renderReadyAndPlan();
  const d = day();
  const box = $('sessionBox'); box.textContent = '';
  const s = d.session;
  const items = planItemsFlat();
  if (!s) {
    const p = el('div', 'sess-empty');
    const g = guided();
    p.appendChild(el('div', '', g ? '練完回來打勾，再填時間和整體有多累，「負荷與恢復」的圖才算得準。' : isGymDay() ? '按開始之後，一個動作一個動作照著做；做完的會自動記在這裡。' : items.length ? '練完再填。開始記錄時，課表上的項目會列在這裡。' : '今天沒有排訓練。有練的話也可以記。'));
    const b = el('button', 'on', g ? GUIDED[g].start : isGymDay() ? '開始重訓' : '開始記錄這次訓練');
    b.onclick = isGymDay() ? () => Gym.start() : () => { d.session = { ...(g ? { [g]: true, done: true } : {}), dayType: g || S.plan.typeId, minutes: '', rpe: null, items: {}, fullJumps: '', shortJumps: '', painAfter: {}, notes: '' }; saveDay(); renderSession(); renderPlan(currentAssess()); };
    p.appendChild(b);
    box.appendChild(p);
    return;
  }
  s.items = s.items || {}; s.painAfter = s.painAfter || {};
  const list = el('div', 'sess-items');
  const keys = new Set();
  const g = guided();
  if (g) {
    s[g] = true; delete s[g === 'team' ? 'coach' : 'team'];
    const r = el('label', 'rt coach-done'); const cb = el('input'); cb.type = 'checkbox'; cb.checked = !!s.done;
    cb.onchange = () => { s.done = cb.checked || undefined; saveDay(); };
    const tx = el('span', 'rt-t'); tx.append(el('span', 'rt-n', GUIDED[g].tick), el('span', 'rt-d', GUIDED[g].tickNote));
    r.append(cb, tx); list.appendChild(r);
  }
  if (isGymDay()) {
    const r = el('div', 'gy-logbar');
    const ob = el('button', 'on', s.gym ? '打開帶做畫面' : '開始重訓'); ob.onclick = () => (s.gym ? Gym.open() : Gym.start());
    r.append(el('span', '', '下面是同一份紀錄，可以直接改數字。'), ob); list.appendChild(r);
    // team practice and a gym session on the same day: keep the tick teammates see
    if (s.team || PE().week[TR.weekday(S.date)] === 'team') {
      const tl = el('label', 'rt coach-done'); const tc = el('input'); tc.type = 'checkbox'; tc.checked = !!(s.team && s.done);
      tc.onchange = () => { if (tc.checked) { s.team = true; s.done = true; } else { delete s.team; delete s.done; } saveDay(); };
      const tt = el('span', 'rt-t'); tt.append(el('span', 'rt-n', '今天也有去全隊共練'), el('span', 'rt-d', '打勾後隊友會看到共練和重訓都做了。'));
      tl.append(tc, tt); list.appendChild(tl);
    }
  }
  for (const it of items) { keys.add(it.key); list.appendChild(sessionItem(it, s)); }
  for (const k of Object.keys(s.items)) if (!keys.has(k)) { const ex = TKB.exercises[k.split('#')[0]]; if (ex) list.appendChild(sessionItem({ ex: k.split('#')[0], key: k, exd: ex, name: ex.name, sets: (s.items[k].sets || []).length || 1 }, s, true)); }
  box.appendChild(list);

  // add an exercise that was not planned
  const add = el('div', 'addrow');
  const pick = el('select'); pick.appendChild(new Option('加一個課表外的項目…', ''));
  for (const c of TKB.categories) { const g = document.createElement('optgroup'); g.label = c.name; for (const [id, ex] of Object.entries(TKB.exercises)) if (ex.cat === c.id && ex.kind !== 'warmup') g.appendChild(new Option(ex.name, id)); pick.appendChild(g); }
  pick.onchange = () => { if (!pick.value) return; let k = pick.value, i = 1; while (s.items[k]) k = `${pick.value}#${++i}`; s.items[k] = { done: true, sets: TKB.exercises[pick.value].kind === 'lift' ? [{}] : undefined }; saveDay(); renderSession(); };
  add.appendChild(pick); box.appendChild(add);

  // whole-session numbers
  const f = el('div', 'wl-row four');
  const field = (label, key, attrs = {}) => { const l = el('label', 'fld', label); const i = el('input'); Object.assign(i, { type: 'number', min: 0 }, attrs); i.value = s[key] ?? ''; i.oninput = () => { s[key] = i.value; saveDay(); loadLine(); }; l.appendChild(i); f.appendChild(l); return i; };
  field('總時間（分鐘）', 'minutes', { step: 5, inputMode: 'numeric' });
  field('全程助跑試跳', 'fullJumps', { step: 1, inputMode: 'numeric' });
  field('短助跑試跳', 'shortJumps', { step: 1, inputMode: 'numeric' });
  const dt = el('label', 'fld', '實際做的是'); const dsel = el('select'); dsel.appendChild(new Option('教練課表', 'coach')); for (const t of TKB.dayTypes) dsel.appendChild(new Option(t.name, t.id)); dsel.value = s.dayType || g || S.plan.typeId; dsel.onchange = () => { s.dayType = dsel.value; saveDay(); }; dt.appendChild(dsel); f.appendChild(dt);
  box.appendChild(f);
  const vid = trialsOn(S.date).filter((t) => t.full);
  if (vid.length && !num(s.fullJumps)) box.appendChild(el('div', 'note', `這天有 ${vid.length} 支標記過的全程助跑影片，可以拿來對全程跳的次數。`));

  box.appendChild(el('div', 'sub-h', '整體有多累（練完 15 到 30 分鐘後回想整堂課）'));
  const rpe = el('div', 'seg rpe');
  for (let v = 0; v <= 10; v++) { const b = el('button', num(s.rpe) === v ? 'on' : '', String(v)); b.title = TKB.rpe[v]; b.onclick = () => { s.rpe = num(s.rpe) === v ? null : v; saveDay(); renderSession(); }; rpe.appendChild(b); }
  box.appendChild(rpe);
  box.appendChild(el('div', 'wl-a', num(s.rpe) !== null ? `${s.rpe}：${TKB.rpe[s.rpe]}` : '0 = 完全不累，10 = 這輩子最累的一次'));
  const ll = el('div', 'load-line'); box.appendChild(ll);
  const loadLine = () => { const l = TR.sessionLoad(d); ll.textContent = l !== null ? `這次的訓練負荷：${s.minutes} 分鐘 × ${s.rpe} = ${l}` : '填了總時間和累的程度，就會算出這次的負荷（分鐘 × 累的程度）。'; };
  loadLine();

  box.appendChild(el('div', 'sub-h', '訓練中或訓練後哪裡痛'));
  const pg = el('div', 'pain'); box.appendChild(pg);
  painGrid(pg, s.painAfter, () => saveDay());
  if (TR.maxPain(s.painAfter) >= TKB.rules.painDuringMax + 1) box.appendChild(el('div', 'pi-ch', '很痛：明天早上看有沒有退回平常。沒退就減量。'));

  const nl = el('label', 'fld wide', '這次的心得（做得好的、明天要帶的一句話）'); const nt = el('textarea'); nt.rows = 2; nt.value = s.notes || ''; nt.oninput = () => { s.notes = nt.value; saveDay(); }; nl.appendChild(nt); box.appendChild(nl);
  const del = el('button', 'ghost', '刪除這次紀錄'); del.onclick = () => { if (confirm('刪除這天的訓練後紀錄？早上的狀態會保留。')) { d.session = null; saveDay(); renderSession(); } };
  box.appendChild(del);
}

function sessionItem(it, s, extra) {
  const v = s.items[it.key] || (s.items[it.key] = { done: false });
  const ex = it.exd;
  const wrap = el('div', 'si' + (v.done ? ' done' : ''));
  const head = el('div', 'si-h');
  const cb = el('input'); cb.type = 'checkbox'; cb.checked = !!v.done; cb.setAttribute('aria-label', it.name + ' 完成');
  cb.onchange = () => { v.done = cb.checked; if (v.done && ex.plyo && (v.contacts === undefined || v.contacts === '')) v.contacts = it.contacts || 0; if (v.done && ex.fast && (v.meters === undefined || v.meters === '')) v.meters = it.meters || 0; saveDay(); renderSession(); };
  const nm = el('button', 'pi-n', it.name); nm.onclick = () => openExercise(it.ex);
  head.append(cb, nm, el('span', 'pi-d', extra ? '課表外' : planItemDose(it)));
  wrap.appendChild(head);
  if (ex.kind === 'lift') {
    const last = TR.lastLogged(S.days, it.key.split('#')[0], S.date);
    const prev = last ? TR.lastLogged(S.days, it.key.split('#')[0], last.date) : null;
    const ra = currentAssess();
    const hold = ['yellow', 'red'].includes(ra.color) ? '是黃燈或紅燈' : S.plan && S.plan.exam ? '在考試期間' : S.plan && S.plan.deload ? '是減量週' : S.plan && S.plan.taper ? '在賽前減量' : (ex.loads || []).some((k) => ra.bySite[k]) ? '相關部位有痛' : '';
    const sug = TR.suggestLoad(it, last, prev, hold);
    if (sug) wrap.appendChild(el('div', 'si-sug', sug.text));
    if (!v.sets || !v.sets.length) v.sets = Array.from({ length: it.sets || 1 }, () => ({}));
    const t = el('div', 'sets');
    t.append(el('span', 'sets-h', '組'), el('span', 'sets-h', ex.noKg ? '重量' : ex.kgLabel || (ex.bw ? '外加（公斤）' : '重量（公斤）')), el('span', 'sets-h', '次數'), el('span', 'sets-h', '還能做幾下'));
    v.sets.forEach((st, i) => {
      t.appendChild(el('span', 'sets-i', String(i + 1)));
      for (const [k, ph] of [['kg', sug ? String(sug.kg) : ''], ['reps', (String(it.reps || '').match(/\d+/g) || ['']).pop()], ['rir', it.rir !== undefined ? String(it.rir) : '']]) {
        const i2 = el('input'); i2.type = 'number'; i2.step = k === 'kg' ? '0.5' : '1'; i2.inputMode = 'decimal'; i2.placeholder = ph; i2.value = st[k] ?? '';
        i2.setAttribute('aria-label', `第 ${i + 1} 組 ${k}`);
        if (k === 'kg' && ex.noKg) { i2.disabled = true; i2.placeholder = '體重'; }
        i2.oninput = () => { st[k] = i2.value; if (!v.done) { v.done = true; cb.checked = true; wrap.classList.add('done'); } saveDay(); };
        t.appendChild(i2);
      }
    });
    wrap.appendChild(t);
    const btns = el('div', 'sets-btn');
    const plus = el('button', 'ghost', '+ 一組'); plus.onclick = () => { v.sets.push({}); saveDay(); renderSession(); };
    const minus = el('button', 'ghost', '− 一組'); minus.onclick = () => { if (v.sets.length > 1) { v.sets.pop(); saveDay(); renderSession(); } };
    btns.append(plus, minus);
    const best = TR.bestE1rm(day(), it.key);
    if (best) btns.appendChild(el('span', 'note', `估計最大 ${best.toFixed(1)} 公斤`));
    wrap.appendChild(btns);
  } else if (ex.plyo) {
    const l = el('label', 'si-c', `著地次數（${TKB.plyoClass[ex.plyo].name}）`);
    const i = el('input'); i.type = 'number'; i.min = 0; i.step = 1; i.value = v.contacts ?? ''; i.placeholder = String(it.contacts || 0);
    i.oninput = () => { v.contacts = i.value; if (!v.done) { v.done = true; cb.checked = true; wrap.classList.add('done'); } saveDay(); };
    l.appendChild(i); wrap.appendChild(l);
  } else if (ex.fast) {
    const l = el('label', 'si-c', '九成五以上跑了幾公尺');
    const i = el('input'); i.type = 'number'; i.min = 0; i.step = 5; i.value = v.meters ?? ''; i.placeholder = String(it.meters || 0);
    i.oninput = () => { v.meters = i.value; if (!v.done) { v.done = true; cb.checked = true; wrap.classList.add('done'); } saveDay(); };
    l.appendChild(i); wrap.appendChild(l);
  }
  if (extra) { const rm = el('button', 'ghost', '移除'); rm.onclick = () => { delete s.items[it.key]; saveDay(); renderSession(); }; head.appendChild(rm); }
  return wrap;
}

function renderRoutine() {
  const d = day();
  const box = $('routine'); box.textContent = '';
  for (const r of TKB.routine) {
    const l = el('label', 'rt' + (d.routine[r.id] ? ' done' : ''));
    const cb = el('input'); cb.type = 'checkbox'; cb.checked = !!d.routine[r.id];
    cb.onchange = () => { if (cb.checked) d.routine[r.id] = true; else delete d.routine[r.id]; saveDay(); renderRoutine(); };
    const t = el('span', 'rt-t');
    const nm = el('span', 'rt-n', r.name);
    t.append(nm, el('span', 'rt-d', r.dose));
    l.append(cb, t);
    if (r.ex) { const b = el('button', 'ghost', '怎麼做'); b.onclick = (e) => { e.preventDefault(); openExercise(r.ex); }; l.appendChild(b); }
    box.appendChild(l);
  }
  const done = TKB.routine.filter((r) => d.routine[r.id]).length;
  box.appendChild(el('div', 'note', `完成 ${done}／${TKB.routine.length}。${TKB.routineNote}`));
}

function trialsOn(date) {
  return S.trials.filter((t) => t.date === date).map((t) => Object.assign(t, { full: !(t.steps > 0 && t.steps < 7) && t.result !== 'none' }));
}
function renderVideos() {
  const list = trialsOn(S.date);
  $('vidCard').hidden = !list.length;
  const box = $('vids'); box.textContent = '';
  for (const t of list) {
    const r = el('div', 'row');
    const a = el('a', 'lnk', t.path.split('/').pop()); a.href = '/?v=' + encodeURIComponent(t.path);
    const k = el('span', 'k'); k.appendChild(a);
    r.append(k, el('span', 'v', [t.height ? t.height + ' m' : '', { success: '成功', fail: '失敗', none: '沒有起跳' }[t.result] || ''].filter(Boolean).join('・')));
    box.appendChild(r);
  }
}

// ---------- exercise teaching ----------
function exerciseView(id) {
  const ex = TKB.exercises[id];
  const box = el('div', 'exv');
  if (!ex) { box.appendChild(el('p', '', '找不到這個動作。')); return box; }
  const head = el('div', 'hb-head'); head.append(el('h1', '', ex.name), el('span', 'hb-tag', [(TKB.categories.find((c) => c.id === ex.cat) || {}).name, ex.plyo ? TKB.plyoClass[ex.plyo].name : '', ex.basis].filter(Boolean).join('・')));
  box.appendChild(head);
  if (ex.purpose) box.appendChild(el('p', 'hb-lead', ex.purpose));
  const fig = typeof FIG !== 'undefined' ? FIG.render(id) : null;
  if (fig) box.appendChild(fig);
  const sec = (title, content, type = 'p') => {
    if (!content || (Array.isArray(content) && !content.length)) return;
    const b = el('div', 'hb-block'); b.appendChild(el('h3', '', title));
    if (Array.isArray(content)) { const l = el(type === 'ol' ? 'ol' : 'ul'); for (const x of content) l.appendChild(el('li', '', x)); b.appendChild(l); }
    else b.appendChild(el('p', '', content));
    box.appendChild(b);
  };
  sec('要找的器材', ex.gear);
  sec('第一次拿多重', ex.start);
  sec('準備姿勢', ex.setup);
  sec('怎麼做', ex.steps, 'ol');
  sec('做的時候想著（一次只帶一句）', ex.cues);
  sec('常見錯誤：從側面或正面拍下來看', ex.errors);
  if (ex.regress || ex.progress) {
    const b = el('div', 'hb-block'); b.appendChild(el('h3', '', '太難或太簡單時'));
    const t = el('table', 'hb-table'); const add = (k, v) => { if (!v) return; const tr = el('tr'); tr.append(el('td', '', k), el('td', '', v)); t.appendChild(tr); };
    add('退一級', ex.regress); add('進一級', ex.progress); b.appendChild(t); box.appendChild(b);
  }
  sec('劑量', ex.dose);
  sec('安全與前提', ex.safety);
  // where it is used
  const used = [];
  for (const ph of TKB.phases) for (const [tid, blocks] of Object.entries(TKB.templates[ph.id] || {})) for (const b of blocks) for (const it of b.items) if (it.ex === id) used.push(`${ph.name}・${(TKB.dayTypes.find((t) => t.id === tid) || {}).name}：${planItemDose(it)}`);
  for (const [tid, blocks] of Object.entries(TKB.templates.any || {})) for (const b of blocks) for (const it of b.items) if (it.ex === id) used.push(`各期・${(TKB.dayTypes.find((t) => t.id === tid) || {}).name}：${planItemDose(it)}`);
  for (const ses of Object.values((TKB.gym || {}).sessions || {})) if (ses.slots.some((sl) => sl.cands.some((c) => (c.ex || c) === id))) used.push(`${ses.name}（${ses.focus}）`);
  if (TKB.routine.some((r) => r.ex === id)) used.push('每天都做的例行項目');
  sec('出現在哪些課表', [...new Set(used)]);
  // personal history for lifts
  if (ex.kind === 'lift') {
    const hist = Object.keys(S.days).sort().map((d) => ({ d, v: TR.bestE1rm(S.days[d], id) })).filter((x) => x.v);
    if (hist.length) sec('你的紀錄（估計最大重量）', hist.slice(-8).map((x) => `${TR.label(x.d)}：${x.v.toFixed(1)} 公斤`));
  }
  return box;
}
function openExercise(id) { const b = $('exBody'); b.textContent = ''; b.appendChild(exerciseView(id)); $('exDlg').showModal(); }

function renderLibrary() {
  const cats = $('libCats'); cats.textContent = '';
  const all = el('button', S.libCat ? '' : 'on', '全部'); all.onclick = () => { S.libCat = ''; renderLibrary(); }; cats.appendChild(all);
  for (const c of TKB.categories) { const b = el('button', S.libCat === c.id ? 'on' : '', c.name); b.onclick = () => { S.libCat = c.id; renderLibrary(); }; cats.appendChild(b); }
  const q = $('libQ').value.trim();
  const list = $('libList'); list.textContent = '';
  for (const c of TKB.categories) {
    if (S.libCat && S.libCat !== c.id) continue;
    const ids = Object.keys(TKB.exercises).filter((id) => TKB.exercises[id].cat === c.id && (!q || (TKB.exercises[id].name + (TKB.exercises[id].aka || '')).includes(q)));
    if (!ids.length) continue;
    list.appendChild(el('div', 'vfolder', c.name));
    for (const id of ids) { const b = el('button', 'lib-i' + (S.libSel === id ? ' sel' : ''), TKB.exercises[id].name); b.onclick = () => { S.libSel = id; renderLibrary(); show('library'); if (isPhone()) window.scrollTo(0, 0); }; list.appendChild(b); }
  }
  const main = $('libMain'); main.textContent = '';
  // phones show the list or one exercise, never both
  document.querySelector('.lib').classList.toggle('has-sel', !!(S.libSel && TKB.exercises[S.libSel]));
  if (S.libSel && TKB.exercises[S.libSel]) {
    const back = el('button', 'ghost lib-back', '‹ 所有動作'); back.onclick = () => { S.libSel = null; renderLibrary(); show('library'); };
    main.append(back, exerciseView(S.libSel));
  }
  else {
    main.append(el('h1', 'lib-title', '動作教學'), el('p', 'hb-lead', TKB.libraryIntro));
    for (const g of TKB.teachingRules) { const b = el('div', 'hb-block'); b.appendChild(el('h3', '', g.h)); const l = el('ul'); for (const x of g.items) l.appendChild(el('li', '', x)); b.appendChild(l); main.appendChild(b); }
    const b = el('div', 'hb-block'); b.appendChild(el('h3', '', '彈跳的強度分級：著地次數分開算'));
    const t = el('table', 'hb-table'); const hr = el('tr'); for (const h of ['等級', '例子', '每次課的量']) hr.appendChild(el('th', '', h)); t.appendChild(hr);
    for (const [, c] of Object.entries(TKB.plyoClass)) { const tr = el('tr'); tr.append(el('td', '', c.name), el('td', '', c.examples), el('td', '', c.dose)); t.appendChild(tr); }
    b.appendChild(t); main.appendChild(b);
  }
}

// ---------- plan tab ----------
function renderPlanTab() {
  const ME = S.profile;
  const team = usingTeamPlan();
  // phase and weekly layout come from the team plan unless this athlete runs their own
  const P = team ? S.teamPlan : ME;
  const save = team ? saveTeamPlan : saveProfile;
  const src = $('planSource'); src.textContent = '';
  if (Store.team && S.teamPlan) {
    const t = Store.team;
    src.appendChild(el('span', '', team
      ? `期別和每週安排是全隊共用的（${t.name}）：改了隊友也會一起變。燈號、考試、疼痛的調整只看你自己。${t.plan_updated_by ? `上次由 ${t.plan_updated_by} 在 ${new Date(t.plan_updated_at).toLocaleDateString('zh-TW')} 修改。` : ''}`
      : '你用自己的期別和每週安排，改了不影響隊友。隊上的比賽仍然會列進來。'));
    const b = el('button', 'ghost', team ? '改成只用我自己的' : '改回跟全隊一樣');
    b.onclick = () => { const v = team; ME.ownPlan = v || undefined; if (v && !ME.ownPlanSet) { for (const k of TEAM_KEYS) ME[k] = JSON.parse(JSON.stringify(S.teamPlan[k])); ME.ownPlanSet = true; } saveProfile(); renderPlanTab(); };
    src.appendChild(b);
  }
  $('weekTitle').textContent = team ? '這一週（全隊）' : '這一週';
  const ph = $('phase'); ph.textContent = '';
  for (const p of TKB.phases) ph.appendChild(new Option(p.name, p.id));
  ph.value = P.phase; ph.onchange = () => { P.phase = ph.value; P.phaseStart = TR.today(); save(); renderPlanTab(); };
  $('phaseStart').value = P.phaseStart || ''; $('phaseStart').onchange = () => { P.phaseStart = $('phaseStart').value; save(); renderPlanTab(); };
  const info = $('phaseInfo'); info.textContent = '';
  const cur = TKB.phases.find((p) => p.id === P.phase);
  const E = PE();
  if (cur) {
    const wk = P.phaseStart ? Math.floor(TR.diffDays(P.phaseStart, S.date) / 7) + 1 : null;
    info.appendChild(el('div', 'plan-desc', `${cur.goal}${wk && wk > 0 ? `　目前是這一期的第 ${wk} 週（建議 ${cur.weeks}）${TR.isDeload(E, S.date) ? '，這週是減量週' : ''}。` : ''}`));
    if (wk && cur.maxWeeks && wk > cur.maxWeeks) info.appendChild(el('div', 'plan-note', `已經超過這一期建議的長度，可以考慮換到下一期。`));
    if (cur.deload) info.appendChild(el('div', 'note', cur.deload));
  }
  const sug = TR.suggestPhase(E, S.date);
  if (sug && sug.phase !== P.phase) info.appendChild(el('div', 'plan-note', `依「${sug.comp.name || '主要比賽'}」（${sug.weeks} 週後），現在通常是「${TKB.phases.find((p) => p.id === sug.phase).name}」。`));

  const fix = $('weekFix'); fix.textContent = '';
  if (!Object.values(P.week).includes('team')) {
    const n = el('div', 'plan-note week-fix'); n.appendChild(el('span', '', '每週安排裡沒有全隊共練。'));
    const b = el('button', 'on', '套用：週一、週四全隊共練');
    b.onclick = () => { P.week = Object.assign({}, TR.defaultProfile().week); save(); renderPlanTab(); };
    n.appendChild(b); fix.appendChild(n);
  }
  // the older strength days need a track for their sprints; the gym sessions do not
  if (Object.values(P.week).some((t) => t === 'strA' || t === 'strB')) {
    const n = el('div', 'plan-note week-fix'); n.appendChild(el('span', '', `每週安排裡的肌力 A、B 要在跑道邊做（有衝刺）。平常在健身房練的話，可以換成重訓${team ? '；這是全隊的安排，隊友也會一起變' : ''}。`));
    const b = el('button', 'on', '肌力 A、B 換成重訓');
    b.onclick = () => { for (const k of Object.keys(P.week)) if (P.week[k] === 'strA' || P.week[k] === 'strB') P.week[k] = 'gym'; save(); renderPlanTab(); };
    n.appendChild(b); fix.appendChild(n);
  }
  $('weekCheck').textContent = weekCheck(P.week).join(' ');

  const lists = (boxId, arr, fmt) => { const box = $(boxId); box.textContent = ''; arr.forEach((x) => { const r = el('div', 'row'); r.append(el('span', 'k', fmt(x))); const b = el('button', 'ghost', '刪除'); b.onclick = () => { if (x.team && !confirm('這是全隊的比賽，刪掉後隊友的課表也會一起變。確定嗎？')) return; x.del(); renderPlanTab(); }; r.appendChild(b); box.appendChild(r); }); if (!arr.length) box.appendChild(el('div', 'note', '還沒有。')); };
  const teamComps = Store.team && S.teamPlan ? S.teamPlan.competitions : [];
  const comps = [
    ...teamComps.map((c) => Object.assign({}, c, { team: true, del: () => { teamComps.splice(teamComps.indexOf(c), 1); saveTeamPlan(); } })),
    ...ME.competitions.map((c) => Object.assign({}, c, { del: () => { ME.competitions.splice(ME.competitions.indexOf(c), 1); saveProfile(); } })),
  ].sort((a, b) => a.date.localeCompare(b.date));
  ME.exams.sort((a, b) => a.from.localeCompare(b.from));
  lists('comps', comps, (c) => `${c.date}　${c.level}　${c.name || ''}${c.team ? '（全隊）' : Store.team ? '（只有我）' : ''}${c.date >= TR.today() ? `　${TR.diffDays(TR.today(), c.date)} 天後` : ''}`);
  lists('exams', ME.exams.map((x) => Object.assign({}, x, { del: () => { ME.exams.splice(ME.exams.indexOf(x), 1); saveProfile(); } })), (x) => `${x.from} 到 ${x.to}　${x.name || ''}`);
  $('cWho').hidden = !(Store.team && S.teamPlan);
  $('cAdd').onclick = () => {
    if (!$('cDate').value) return;
    const c = { date: $('cDate').value, name: $('cName').value.trim(), level: $('cLevel').value };
    if (Store.team && S.teamPlan && $('cWho').value === 'team') { teamComps.push(c); saveTeamPlan(); } else { ME.competitions.push(c); saveProfile(); }
    $('cName').value = ''; renderPlanTab();
  };
  $('xAdd').onclick = () => { if (!$('xFrom').value || !$('xTo').value) return; const [a, b] = [$('xFrom').value, $('xTo').value].sort(); ME.exams.push({ from: a, to: b, name: $('xName').value.trim() }); $('xName').value = ''; saveProfile(); renderPlanTab(); };
  const gate = $('gate'); gate.textContent = '';
  const gl = el('ol', 'test-steps'); for (const g of TKB.p4Gate) gl.appendChild(el('li', '', g)); gate.appendChild(gl);
  const gcl = el('label', 'rt'); const gcb = el('input'); gcb.type = 'checkbox'; gcb.checked = !!ME.p4ok;
  gcb.onchange = () => { ME.p4ok = gcb.checked; ME.p4okDate = gcb.checked ? TR.today() : ''; saveProfile(); renderPlanTab(); };
  const gt = el('span', 'rt-t'); gt.append(el('span', 'rt-n', '我已經做到以上四項'), el('span', 'rt-d', ME.p4ok ? `${ME.p4okDate || ''} 打勾。之後起跳腿的膝、跟腱或脛骨開始痛，就把勾拿掉。` : '單腳往前連續跳、深跳這類動作會先換成低一級。短助跑起跳是技術練習，不受這個限制。'));
  gcl.append(gcb, gt); gate.appendChild(gcl);
  $('pMass').value = ME.bodyMass || ''; $('pMass').oninput = () => { ME.bodyMass = $('pMass').value; saveProfile(); };
  $('pCoach').checked = !!ME.coachPlan; $('pCoach').onchange = () => { ME.coachPlan = $('pCoach').checked || undefined; saveProfile(); };
  $('pTakeoff').value = ME.takeoff; $('pTakeoff').onchange = () => { ME.takeoff = $('pTakeoff').value; saveProfile(); };

  // this week
  const mon = TR.weekStart(S.date);
  $('weekSub').textContent = `${TR.label(mon)} 到 ${TR.label(TR.addDays(mon, 6))}`;
  const grid = $('weekGrid'); grid.textContent = '';
  for (let i = 0; i < 7; i++) {
    const date = TR.addDays(mon, i), w = TR.weekday(date);
    const a = TR.assess(E, S.days, date);
    const plan = TR.planFor(E, S.days, date, a.color === 'none' ? null : a);
    const g = guided(date);
    const c = el('div', 'wd' + (date === S.date ? ' sel' : '') + (date === TR.today() ? ' today' : ''));
    const h = el('div', 'wd-h'); h.append(el('span', '', TR.label(date)), el('i', 'ready-dot ' + (READY[a.color][1] || 'n')));
    const s = el('select'); s.setAttribute('aria-label', `每週${TR.WD[w]}是哪一種日子`);
    for (const t of TKB.dayTypes.filter((t) => t.weekly)) { const o = new Option(t.short || t.name, t.id); o.title = t.name; s.appendChild(o); }
    s.value = P.week[w];
    s.title = (TKB.dayTypes.find((t) => t.id === P.week[w]) || {}).name || '';
    s.onclick = (e) => e.stopPropagation();
    s.onchange = () => { P.week[w] = s.value; save(); renderPlanTab(); };
    c.append(h, s);
    // this date differs from the weekly pattern (competition, a manual choice, red light)
    if (plan.typeId !== P.week[w]) c.appendChild(el('div', 'wd-x', `這天：${(TKB.dayTypes.find((x) => x.id === plan.typeId) || {}).name || plan.typeId}`));
    const main = g ? [] : plan.blocks.flatMap((b) => b.items.filter((x) => !x.dropped && (TKB.exercises[x.ex] || {}).kind !== 'warmup').map((x) => x.name));
    c.appendChild(el('div', 'wd-s', g === 'team' ? '照教練當天的安排' : g === 'coach' ? '教練課表' : main.length ? main.slice(0, 4).join('、') + (main.length > 4 ? ` 等 ${main.length} 項` : '') : '不訓練'));
    const l = TR.sessionLoad(S.days[date]);
    if (l) c.appendChild(el('div', 'wd-l', `負荷 ${l}`));
    if (TR.inExam(E, date)) c.appendChild(el('div', 'wd-x', '考試期間'));
    c.onclick = () => { S.date = date; show('today'); };
    c.tabIndex = 0; c.onkeydown = (e) => { if (e.key === 'Enter' && e.target === c) c.onclick(); };
    grid.appendChild(c);
  }
  const yb = $('yearBox'); yb.textContent = '';
  const t = el('table', 'hb-table'); const hr = el('tr'); for (const h of TKB.year.cols) hr.appendChild(el('th', '', h)); t.appendChild(hr);
  for (const r of TKB.year.rows) { const tr = el('tr'); for (const x of r) tr.appendChild(el('td', '', x)); t.appendChild(tr); }
  const w = el('div', 'hb-tw'); w.appendChild(t); yb.appendChild(w);
  for (const n of TKB.year.notes) yb.appendChild(el('p', 'note', n));
  const pt = el('table', 'hb-table'); const ph2 = el('tr'); for (const h of ['期別', '長度', '目標', '重量', '彈跳', '速度', '技術']) ph2.appendChild(el('th', '', h)); pt.appendChild(ph2);
  for (const p of TKB.phases) { const tr = el('tr'); for (const x of [p.name, p.weeks, p.goal, p.lift, p.plyo, p.speed, p.tech]) tr.appendChild(el('td', '', x || '')); pt.appendChild(tr); }
  const w2 = el('div', 'hb-tw'); w2.appendChild(pt); yb.appendChild(el('div', 'sub-h', '各期的重點')); yb.appendChild(w2);
}
function weekCheck(week) {
  const out = [];
  const seq = [1, 2, 3, 4, 5, 6, 0].map((w) => week[w]);
  // team practice is set by the coach, so only the days you plan yourself are checked against each other
  const hard = (id) => id !== 'team' && (TKB.dayTypes.find((t) => t.id === id) || {}).hard;
  const nHard = seq.filter(hard).length;
  for (let i = 0; i < 7; i++) if (hard(seq[i]) && hard(seq[(i + 1) % 7])) { out.push('有兩個自己練的重日子連在一起：彈跳和全程跳之間最好隔 48 小時以上。'); break; }
  for (let i = 0; i < 7; i++) if (seq[i] === 'team' && hard(seq[(i + 1) % 7])) { out.push('共練的隔天排了重的日子：前一天共練跳得多的話，隔天的彈跳減量。'); break; }
  if (!seq.includes('rest')) out.push('一週沒有完全休息的一天。');
  if (nHard > 3) out.push(`除了共練，一週還有 ${nHard} 個重的日子，對大學生偏多。`);
  if (!seq.includes('tech') && !seq.includes('team')) out.push('沒有技術日：過竿與起跳的技術一週至少一次。');
  return out.length ? out : ['這樣的排法符合「重的日子之間隔開、每週有休息」的原則。'];
}

// ---------- trends ----------
function rangeDates() { const n = Number($('range').value); const end = S.date; return Array.from({ length: n }, (_, i) => TR.addDays(end, i - n + 1)); }

function renderTrends() {
  $('range').onchange = renderTrends;
  $('exportMd').onclick = exportMarkdown;
  const dates = rangeDates();
  const D = (d) => S.days[d];
  const has = dates.filter((d) => D(d));
  $('rangeNote').textContent = `${TR.label(dates[0])} 到 ${TR.label(dates[dates.length - 1])}，有紀錄的 ${has.length} 天`;
  const weeks = []; for (let m = TR.weekStart(dates[0]); m <= dates[dates.length - 1]; m = TR.addDays(m, 7)) weeks.push(TR.weekSummary(S.days, m));
  const thisW = TR.weekSummary(S.days, TR.weekStart(S.date)), lastW = TR.weekSummary(S.days, TR.addDays(TR.weekStart(S.date), -7));

  // tiles
  const tiles = $('tTiles'); tiles.textContent = '';
  const tile = (l, v, s) => { const t = el('div', 'tile'); t.append(el('div', 'tile-l', l), el('div', 'tile-v', v), el('div', 'tile-s', s || '')); tiles.appendChild(t); };
  const ch = lastW.load ? Math.round((thisW.load / lastW.load - 1) * 100) : null;
  tile('這週的訓練負荷', thisW.load ? String(thisW.load) : '—', ch !== null ? `上週 ${lastW.load}，${ch >= 0 ? '多' : '少'} ${Math.abs(ch)}%` : '分鐘 × 累的程度，每週加總');
  const ws = has.map((d) => TR.wellnessScore(D(d).checkin)).filter((x) => x !== null);
  const last7 = dates.slice(-7).map((d) => D(d) && TR.wellnessScore(D(d).checkin)).filter((x) => x);
  tile('最近 7 天的狀態分數', last7.length ? TR.mean(last7).toFixed(1) : '—', ws.length ? `這段期間平均 ${TR.mean(ws).toFixed(1)}（5 到 25）` : '還沒有早上的狀態');
  const CT = thisW.contacts;
  tile('這週第 4 級（高強度）著地', String(CT.p4), TR.CLASSES.slice(0, 3).map((c) => `${TKB.plyoClass[c].short} ${CT[c]}`).join('・'));
  const sl = dates.slice(-7).map((d) => D(d) && num(D(d).checkin && D(d).checkin.sleepH)).filter((x) => x !== null && x !== undefined);
  tile('最近 7 天平均睡眠', sl.length ? `${TR.mean(sl).toFixed(1)} 小時` : '—', `${sl.length} 天有填`);

  renderInsights(dates, weeks, thisW, lastW);

  const charts = $('tCharts'); charts.textContent = '';
  const daily = (f) => dates.map((d) => (D(d) ? f(D(d)) : null));
  const wb = (() => { const v = ws; return v.length >= 5 ? { lo: TR.mean(v) - TR.sd(v), hi: TR.mean(v) + TR.sd(v), label: '平均 ± 1 標準差' } : null; })();
  charts.appendChild(chart({ title: '狀態分數', unit: '分', sub: '五項加總，越高越好。帶狀是這段期間的平均 ± 1 個標準差，掉到帶狀以下就是比平常差。', x: dates, kind: 'line', values: daily((d) => TR.wellnessScore(d.checkin)), band: wb, fmt: (v) => String(v) }));
  charts.appendChild(chart({ title: '睡眠', unit: '小時', sub: `虛線是 ${TKB.rules.sleepShort} 小時：少於這個就是一個訊號。目標是 ${TKB.rules.sleepTarget} 小時左右。`, x: dates, kind: 'bar', values: daily((d) => num(d.checkin && d.checkin.sleepH)), ref: TKB.rules.sleepShort, fmt: (v) => v + ' 小時' }));
  charts.appendChild(readyStrip(dates));
  charts.appendChild(painHeat(dates));
  charts.appendChild(chart({ title: '每週訓練負荷', unit: '', sub: '每週的（分鐘 × 累的程度）加總。看的是週與週之間的變化，一次不要跳太多。', x: weeks.map((w) => w.monday), xLabel: (m) => TR.label(m).replace(/（.）/, ''), kind: 'bar', values: weeks.map((w) => w.load || null), fmt: (v, i) => { const p = weeks[i - 1] && weeks[i - 1].load; return `${v}${p ? `（比前一週 ${v >= p ? '+' : '−'}${Math.abs(Math.round((v / p - 1) * 100))}%）` : ''}`; } }));
  charts.appendChild(chart({ title: '每週彈跳著地次數', unit: '次', sub: `四個等級並排、各自看，不加總。同一級每週最多加約 ${TKB.rules.plyoGrowthPct}%。`, x: weeks.map((w) => w.monday), xLabel: (m) => TR.label(m).replace(/（.）/, ''), kind: 'group', stacks: TR.CLASSES.map((c) => [TKB.plyoClass[c].name, COLOR[c], weeks.map((w) => w.contacts[c])]) }));
  charts.appendChild(chart({ title: '每週九成五以上的衝刺', unit: '公尺', sub: '加速與飛行衝刺打勾的距離。每週都留一點，考試週也不要歸零。', x: weeks.map((w) => w.monday), xLabel: (m) => TR.label(m).replace(/（.）/, ''), kind: 'bar', values: weeks.map((w) => w.metres || null), fmt: (v) => v + ' 公尺' }));
  charts.appendChild(chart({ title: '每週全程助跑試跳', unit: '跳', sub: TKB.rules.fullJumpNote, x: weeks.map((w) => w.monday), xLabel: (m) => TR.label(m).replace(/（.）/, ''), kind: 'bar', values: weeks.map((w) => w.fullJumps || null), fmt: (v) => v + ' 跳' }));
  const cm = has.map((d) => num(D(d).checkin && D(d).checkin.cmj)).filter((x) => x !== null);
  if (cm.length) charts.appendChild(chart({ title: '下蹲跳', unit: '公分', sub: `帶狀是平均 ± ${TKB.rules.cmjDropPct}%：一般的日間起伏。`, x: dates, kind: 'line', values: daily((d) => num(d.checkin && d.checkin.cmj)), band: cm.length >= 3 ? { lo: TR.mean(cm) * (1 - TKB.rules.cmjDropPct / 100), hi: TR.mean(cm) * (1 + TKB.rules.cmjDropPct / 100) } : null, fmt: (v) => v + ' 公分' }));
  const hv = has.map((d) => num(D(d).checkin && D(d).checkin.hrv)).filter((x) => x);
  if (hv.length) charts.appendChild(chart({ title: '心率變異（七天平均）', unit: 'ln rMSSD', sub: '單日的起伏很大，只看七天平均；帶狀是這段期間的平常範圍。', x: dates, kind: 'line', values: dates.map((d) => (D(d) && num(D(d).checkin.hrv) ? TR.rolling(S.days, d, (x) => { const v = num(x.checkin && x.checkin.hrv); return v ? Math.log(v) : null; }, 7, 10) : null)), band: hv.length >= 7 ? (() => { const l = hv.map(Math.log); return { lo: TR.mean(l) - TKB.rules.hrvBand * TR.sd(l), hi: TR.mean(l) + TKB.rules.hrvBand * TR.sd(l) }; })() : null, fmt: (v) => v.toFixed(2) }));
  const ms = has.map((d) => num(D(d).checkin && D(d).checkin.mass)).filter((x) => x);
  if (ms.length) charts.appendChild(chart({ title: '體重', unit: '公斤', sub: '起床、上完廁所、吃東西前量。', x: dates, kind: 'line', values: daily((d) => num(d.checkin && d.checkin.mass)), fmt: (v) => v + ' 公斤' }));
  for (const id of Object.keys(TKB.exercises).filter((id) => TKB.exercises[id].main)) {
    const v = dates.map((d) => (D(d) ? TR.bestE1rm(D(d), id) : null));
    if (v.some((x) => x)) charts.appendChild(chart({ title: `${TKB.exercises[id].name}：估計最大重量`, unit: '公斤', sub: '由「重量 × 次數 × 還能做幾下」推算，只適合看自己的變化。', x: dates, kind: 'line', values: v, fmt: (x) => x.toFixed(1) + ' 公斤' }));
  }

  // weekly table
  const tb = $('tWeeks'); tb.textContent = '';
  const hr = el('tr'); for (const h of ['週', '練習次數', '負荷', '比前一週', '著地 1／2／3／4 級', '九成五以上衝刺', '全程跳', '平均狀態分數', '平均睡眠', '最痛']) hr.appendChild(el('th', '', h)); tb.appendChild(hr);
  weeks.forEach((w, i) => {
    const wd = Array.from({ length: 7 }, (_, k) => S.days[TR.addDays(w.monday, k)]).filter(Boolean);
    const sc = wd.map((d) => TR.wellnessScore(d.checkin)).filter((x) => x !== null), sp = wd.map((d) => num(d.checkin && d.checkin.sleepH)).filter((x) => x !== null);
    const pain = Math.max(0, ...wd.map((d) => Math.max(TR.maxPain(d.checkin && d.checkin.pain), TR.maxPain(d.session && d.session.painAfter))));
    const prev = weeks[i - 1];
    const tr = el('tr');
    const cells = [TR.label(w.monday).replace(/（.）/, '') + ' 起', String(w.sessions), w.load ? String(w.load) : '—', prev && prev.load && w.load ? `${w.load >= prev.load ? '+' : '−'}${Math.abs(Math.round((w.load / prev.load - 1) * 100))}%` : '—', TR.CLASSES.map((c) => w.contacts[c]).join('／'), w.metres ? w.metres + ' m' : '—', String(w.fullJumps || 0), sc.length ? TR.mean(sc).toFixed(1) : '—', sp.length ? TR.mean(sp).toFixed(1) : '—', pain ? TR.painWord(pain) : '—'];
    cells.forEach((c, k) => tr.appendChild(el('td', k ? 'num' : '', c)));
    tb.appendChild(tr);
  });
  $('tCaveat').textContent = TKB.trendCaveat;
}

function renderInsights(dates, weeks, thisW, lastW) {
  const box = $('tInsight'); box.textContent = '';
  const R = TKB.rules;
  const items = [];
  const prev3 = [1, 2, 3].map((k) => TR.weekSummary(S.days, TR.addDays(TR.weekStart(S.date), -7 * k)).load).filter((x) => x > 0);
  if (prev3.length === 3 && thisW.load > TR.mean(prev3) * R.weekJumpRatio) items.push(['這週的負荷加得比較多', `這週到目前 ${thisW.load}，前三週平均 ${Math.round(TR.mean(prev3))}（${R.weekJumpRatio} 倍以上）。${R.weekJumpNote}`]);
  const recent = dates.slice(-7).map((d) => S.days[d] && TR.wellnessScore(S.days[d].checkin)).filter((x) => x);
  const before = dates.slice(-35, -7).map((d) => S.days[d] && TR.wellnessScore(S.days[d].checkin)).filter((x) => x);
  if (recent.length >= 4 && before.length >= 10) { const diff = TR.mean(recent) - TR.mean(before); const s = TR.sd(before) || 1; if (diff / s <= -0.5) items.push(['最近一週狀態往下走', `最近 7 天平均 ${TR.mean(recent).toFixed(1)}，之前 ${TR.mean(before).toFixed(1)}。如果同時負荷在加，下週先持平或減量。`]); }
  const sites = {};
  for (const d of dates.slice(-14)) { const x = S.days[d]; if (!x) continue; for (const [k, v] of Object.entries((x.checkin && x.checkin.pain) || {})) if (v >= R.painYellow) sites[k] = (sites[k] || 0) + 1; }
  for (const [k, n] of Object.entries(sites)) if (n >= 3) items.push([`${(TKB.painSites.find((s) => s.id === k) || {}).label || k}反覆有感覺`, `最近兩週有 ${n} 天早上痛到會影響動作。同一個部位反覆出現時，減少會壓到它的跳躍，並請物理治療師看。`]);
  const sl = dates.slice(-14).map((d) => S.days[d] && num(S.days[d].checkin && S.days[d].checkin.sleepH)).filter((x) => x !== null && x !== undefined);
  if (sl.length >= 5 && TR.mean(sl) < R.sleepTarget - 0.5) items.push(['睡得偏少', `最近兩週平均 ${TR.mean(sl).toFixed(1)} 小時。${R.sleepNote}`]);
  const cap = (R.p4WeekPerLeg[PE().phase] || 0) * 2;
  if (thisW.contacts.p4 > cap) items.push(['第 4 級（高強度）超過這一期的上限', `這週第 4 級著地 ${thisW.contacts.p4} 次；${(TKB.phases.find((p) => p.id === PE().phase) || {}).name}的建議是每腳 ${R.p4WeekPerLeg[PE().phase] || 0} 次以內。`]);
  for (const c of TR.CLASSES) { const a = thisW.contacts[c], b = lastW.contacts[c]; if (b >= 10 && a > b * (1 + R.plyoGrowthPct / 100) + 5) items.push([`${TKB.plyoClass[c].name}加得比較快`, `這週 ${a} 次，上週 ${b} 次（+${Math.round((a / b - 1) * 100)}%）。同一級每週最多加約 ${R.plyoGrowthPct}%。`]); }
  const lf = TR.lastFastSprint(S.days, S.date);
  if (lf && TR.diffDays(lf, S.date) > R.sprintGapDays) items.push(['很久沒有全速衝刺', `上次九成五以上的衝刺是 ${TR.label(lf)}，已經 ${TR.diffDays(lf, S.date)} 天。重新開始時先用九成、短距離，兩三週內再回到全速，腿後比較安全。`]);
  const massAt = (from, to) => { const v = []; for (let i = from; i <= to; i++) { const x = S.days[TR.addDays(S.date, -i)]; const m = x && num(x.checkin && x.checkin.mass); if (m) v.push(m); } return v; };
  const mNow = massAt(0, 7), mThen = massAt(28, 35);
  if (mNow.length && mThen.length && TR.mean(mNow) < TR.mean(mThen) * (1 - R.massDropPct / 100)) items.push(['體重往下掉', `最近一週 ${TR.mean(mNow).toFixed(1)} 公斤，四週前 ${TR.mean(mThen).toFixed(1)} 公斤。沒有刻意減重的話，先檢查吃的量夠不夠；同時長期疲勞或反覆生病，請找醫師或運動營養師。`]);
  const filled = dates.slice(-14).filter((d) => S.days[d] && TR.wellnessScore(S.days[d].checkin) !== null).length;
  if (filled < 7) items.push(['紀錄還不夠', `最近 14 天只有 ${filled} 天填了早上的狀態。每天填，個人基準才建得起來（約兩週）。`]);
  if (!items.length) items.push(['沒有警訊', '負荷、狀態、睡眠與疼痛都在你自己平常的範圍內。']);
  for (const [t, p] of items) { const d = el('div', 'coach-item'); d.append(el('div', 'coach-ih', t), el('div', 'coach-p', p)); box.appendChild(d); }
}

// Generic small chart: kind 'line' | 'bar' | 'stack'. One y-axis, hover tooltip on every mark.
function chart(o) {
  const card = el('div', 'chart');
  const h = el('div', 'chart-h'); h.append(el('span', 'chart-t', o.title + (o.unit ? `（${o.unit}）` : '')));
  card.append(h, el('div', 'chart-n', o.sub || ''));
  const vals = o.kind === 'stack' ? o.x.map((_, i) => o.stacks.reduce((s, st) => s + (st[2][i] || 0), 0)) : o.kind === 'group' ? o.x.map((_, i) => Math.max(0, ...o.stacks.map((st) => st[2][i] || 0))) : o.values;
  const real = vals.filter((v) => v !== null && v !== undefined && !((o.kind === 'stack' || o.kind === 'group') && v === 0));
  if (o.kind === 'stack' || o.kind === 'group') { const lg = el('div', 'legend'); for (const st of o.stacks) { const s = el('span'); const i = el('i', 'lg'); i.style.background = st[1]; i.style.borderRadius = '2px'; s.append(i, st[0]); lg.appendChild(s); } card.appendChild(lg); }
  if (!real.length) { card.appendChild(el('div', 'chart-empty', '這段期間沒有資料')); return card; }
  const W = 520, H = 190, L = 40, R = 10, T = 10, B = 26;
  let lo = o.kind === 'line' ? Math.min(...real) : 0, hi = Math.max(...real);
  if (o.band) { lo = Math.min(lo, o.band.lo); hi = Math.max(hi, o.band.hi); }
  if (o.ref) hi = Math.max(hi, o.ref);
  if (lo === hi) { lo -= 1; hi += 1; }
  if (o.kind === 'line') { const p = (hi - lo) * 0.12; lo -= p; hi += p; } else hi *= 1.08;
  const n = o.x.length;
  const slot = (W - L - R) / n;
  const X = (i) => L + slot * (i + 0.5);
  const Y = (v) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': o.title });
  const raw = (hi - lo) / 4, p10 = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / p10, step = (f < 1.5 ? 1 : f < 3.5 ? 2 : f < 7.5 ? 5 : 10) * p10;
  for (let g = Math.ceil(lo / step) * step; g <= hi + 1e-9; g += step) {
    svg.appendChild(svgEl('line', { x1: L, x2: W - R, y1: Y(g), y2: Y(g), stroke: Math.abs(g) < 1e-9 ? COLOR.zero : COLOR.grid, 'stroke-width': 1 }));
    const t = svgEl('text', { x: L - 6, y: Y(g) + 3.5, 'text-anchor': 'end', class: 'ax' }); t.textContent = String(Math.round(g * 100) / 100); svg.appendChild(t);
  }
  const every = Math.max(1, Math.ceil(n / 7));
  o.x.forEach((d, i) => { if (i % every) return; const t = svgEl('text', { x: X(i), y: H - 8, 'text-anchor': 'middle', class: 'ax' }); t.textContent = o.xLabel ? o.xLabel(d) : TR.label(d).replace(/（.）/, ''); svg.appendChild(t); });
  if (o.band) svg.appendChild(svgEl('rect', { x: L, width: W - L - R, y: Y(o.band.hi), height: Math.max(0, Y(o.band.lo) - Y(o.band.hi)), fill: COLOR.band }));
  if (o.ref) svg.appendChild(svgEl('line', { x1: L, x2: W - R, y1: Y(o.ref), y2: Y(o.ref), stroke: '#a4a9b0', 'stroke-width': 1, 'stroke-dasharray': '4 4' }));
  const bw = Math.max(3, Math.min(26, slot - 4));
  const hit = (i, lines) => { const r = svgEl('rect', { x: X(i) - slot / 2, y: T, width: slot, height: H - T - B, fill: 'transparent', class: 'hit', tabindex: 0 }); const sh = (e) => tip(e, lines); r.addEventListener('mousemove', sh); r.addEventListener('focus', sh); r.addEventListener('mouseleave', hideTip); r.addEventListener('blur', hideTip); return r; };
  const xl = (i) => (o.xLabel ? o.xLabel(o.x[i]) + ' 那週' : TR.label(o.x[i]));
  if (o.kind === 'line') {
    let path = '', open = false;
    vals.forEach((v, i) => { if (v === null || v === undefined) { open = false; return; } path += `${open ? 'L' : 'M'}${X(i).toFixed(1)},${Y(v).toFixed(1)}`; open = true; });
    svg.appendChild(svgEl('path', { d: path, fill: 'none', stroke: COLOR.line, 'stroke-width': 2, 'stroke-linejoin': 'round' }));
    vals.forEach((v, i) => { if (v === null || v === undefined) return; svg.appendChild(svgEl('circle', { cx: X(i), cy: Y(v), r: 4, fill: COLOR.line, stroke: '#15181b', 'stroke-width': 2 })); svg.appendChild(hit(i, [xl(i), (o.fmt || String)(v, i)])); });
  } else if (o.kind === 'bar') {
    vals.forEach((v, i) => { if (!v && v !== 0) return; const y = Y(v), y0 = Y(0); svg.appendChild(svgEl('path', { d: roundTop(X(i) - bw / 2, y, bw, y0 - y), fill: COLOR.line })); svg.appendChild(hit(i, [xl(i), (o.fmt || String)(v, i)])); });
  } else if (o.kind === 'group') {
    const k = o.stacks.length, gw = Math.max(2, Math.min(10, (slot - 6) / k - 2));
    o.x.forEach((_, i) => {
      if (!vals[i]) return;
      o.stacks.forEach((st, j) => { const v = st[2][i] || 0; if (!v) return; const x = X(i) - (k * (gw + 2) - 2) / 2 + j * (gw + 2); svg.appendChild(svgEl('path', { d: roundTop(x, Y(v), gw, Y(0) - Y(v)), fill: st[1] })); });
      svg.appendChild(hit(i, [xl(i), o.stacks.map((st) => `${st[0]}：${st[2][i] || 0}`).join('　')]));
    });
  } else {
    o.x.forEach((_, i) => {
      let acc = 0; const total = vals[i];
      if (!total) return;
      o.stacks.forEach((st, k) => { const v = st[2][i] || 0; if (!v) return; const y1 = Y(acc + v), y0 = Y(acc); const top = o.stacks.slice(k + 1).every((s2) => !(s2[2][i] || 0)); svg.appendChild(top ? svgEl('path', { d: roundTop(X(i) - bw / 2, y1, bw, Math.max(0, y0 - y1 - 2)), fill: st[1] }) : svgEl('rect', { x: X(i) - bw / 2, y: y1, width: bw, height: Math.max(0, y0 - y1 - 2), fill: st[1] })); acc += v; });
      svg.appendChild(hit(i, [xl(i), `共 ${total} 次`, o.stacks.map((st) => `${st[0]} ${st[2][i] || 0}`).join('・')]));
    });
  }
  card.appendChild(svg);
  return card;
}
function roundTop(x, y, w, h) { const r = Math.min(4, w / 2, h); return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`; }

// Readiness calendar: one cell per day, weeks as rows.
function readyStrip(dates) {
  const card = el('div', 'chart');
  const h = el('div', 'chart-h'); h.append(el('span', 'chart-t', '每天的燈號'));
  card.append(h, el('div', 'chart-n', '一列是一週（週一到週日）。7 天內有 3 天以上黃燈或紅燈，就把下週排成減量週。'));
  const lg = el('div', 'legend');
  for (const [k, c] of [['green', '#3ecf8e'], ['building', '#4c9aff'], ['yellow', '#f0b44c'], ['red', '#ff7a6b'], ['none', '#2a2f35']]) { const sp = el('span'); const i = el('i', 'lg'); i.style.background = c; i.style.borderRadius = '2px'; sp.append(i, k === 'none' ? '沒填' : READY[k][0].split('：')[0]); lg.appendChild(sp); }
  card.appendChild(lg);
  const COL = { green: '#3ecf8e', building: '#4c9aff', yellow: '#f0b44c', red: '#ff7a6b', none: '#22272c' };
  const first = TR.weekStart(dates[0]), weeks = Math.ceil((TR.diffDays(first, dates[dates.length - 1]) + 1) / 7);
  const W = 520, L = 56, cw = (W - L - 4) / 7, rh = 20, H = weeks * rh + 22;
  const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': '每天的燈號' });
  ['一', '二', '三', '四', '五', '六', '日'].forEach((d, i) => { const t = svgEl('text', { x: L + (i + 0.5) * cw, y: 12, 'text-anchor': 'middle', class: 'ax' }); t.textContent = d; svg.appendChild(t); });
  for (let w = 0; w < weeks; w++) {
    const mon = TR.addDays(first, w * 7);
    const t = svgEl('text', { x: L - 6, y: 18 + w * rh + 13, 'text-anchor': 'end', class: 'ax' }); t.textContent = TR.label(mon).replace(/（.）/, ''); svg.appendChild(t);
    for (let i = 0; i < 7; i++) {
      const d = TR.addDays(mon, i);
      if (d < dates[0] || d > dates[dates.length - 1]) continue;
      const a = TR.assess(PE(), S.days, d, { noExt: true });
      const cell = svgEl('rect', { x: L + i * cw + 1, y: 18 + w * rh + 1, width: cw - 2, height: rh - 2, rx: 3, fill: COL[a.color], class: 'hit', tabindex: 0 });
      const sh = (e) => tip(e, [TR.label(d), READY[a.color][0], a.reasons.slice(0, 2).map((r) => r.text.split('：')[0]).join('；')]);
      cell.addEventListener('mousemove', sh); cell.addEventListener('focus', sh); cell.addEventListener('mouseleave', hideTip); cell.addEventListener('blur', hideTip);
      cell.addEventListener('click', () => { S.date = d; show('today'); });
      svg.appendChild(cell);
    }
  }
  card.appendChild(svg);
  return card;
}

// Pain: a site-by-day grid; darker = more pain. Morning value, or after-training value if higher.
function painHeat(dates) {
  const card = el('div', 'chart');
  const h = el('div', 'chart-h'); h.append(el('span', 'chart-t', '疼痛（0 到 10）'));
  card.append(h, el('div', 'chart-n', '每格是一天：早上和訓練後取比較高的那個。顏色越深越痛；同一列反覆出現就要處理。'));
  const val = (d, s) => { const x = S.days[d]; if (!x) return 0; return Math.max(num(((x.checkin && x.checkin.pain) || {})[s]) || 0, num(((x.session && x.session.painAfter) || {})[s]) || 0); };
  const sites = TKB.painSites.filter((s) => dates.some((d) => val(d, s.id) > 0));
  if (!sites.length) { card.appendChild(el('div', 'chart-empty', '這段期間沒有記錄到疼痛')); return card; }
  const W = 520, L = 118, R = 6, rowH = 18, T = 4, H = T + sites.length * rowH + 22;
  const cw = (W - L - R) / dates.length;
  const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': '疼痛' });
  sites.forEach((s, r) => {
    const t = svgEl('text', { x: L - 6, y: T + r * rowH + 12.5, 'text-anchor': 'end', class: 'ax' }); t.textContent = s.short || s.label; svg.appendChild(t);
    dates.forEach((d, i) => {
      const v = val(d, s.id);
      const cell = svgEl('rect', { x: L + i * cw + 0.5, y: T + r * rowH + 1, width: Math.max(1, cw - 1), height: rowH - 2, rx: 2, fill: v ? `rgba(232, 131, 58, ${0.18 + 0.82 * v / 10})` : '#1b1f23', class: 'hit', tabindex: v ? 0 : -1 });
      if (v) { const sh = (e) => tip(e, [TR.label(d), `${s.label}：${TR.painWord(v)}`]); cell.addEventListener('mousemove', sh); cell.addEventListener('focus', sh); cell.addEventListener('mouseleave', hideTip); cell.addEventListener('blur', hideTip); }
      svg.appendChild(cell);
    });
  });
  const every = Math.max(1, Math.ceil(dates.length / 7));
  dates.forEach((d, i) => { if (i % every) return; const t = svgEl('text', { x: L + (i + 0.5) * cw, y: H - 6, 'text-anchor': 'middle', class: 'ax' }); t.textContent = TR.label(d).replace(/（.）/, ''); svg.appendChild(t); });
  card.appendChild(svg);
  return card;
}

function tip(e, lines) {
  const t = $('tip'); t.textContent = '';
  lines.forEach((l, i) => t.appendChild(el('div', i === 1 ? 'tip-v' : i === 0 ? 'tip-h' : 'tip-s', l)));
  t.hidden = false;
  const r = e.target.getBoundingClientRect();
  const x = Math.min(window.innerWidth - t.offsetWidth - 8, Math.max(8, r.left + r.width / 2 - t.offsetWidth / 2));
  t.style.left = x + 'px'; t.style.top = Math.max(8, r.top - t.offsetHeight - 6) + window.scrollY + 'px';
}
function hideTip() { $('tip').hidden = true; }

// ---------- tests ----------
function testHistory(id) { return Object.keys(S.days).sort().map((d) => ({ d, v: num(S.days[d].tests && S.days[d].tests[id]) })).filter((x) => x.v !== null); }
function renderTests() {
  $('testSub').textContent = `記在 ${TR.label(S.date)}。${TKB.testNote}`;
  const f = $('testForm'); f.textContent = '';
  const t = day().tests;
  for (const ts of TKB.tests) {
    const l = el('label', 'fld', `${ts.name}（${ts.unit}）`);
    const i = el('input'); i.type = 'number'; i.step = ts.step || '0.01'; i.inputMode = 'decimal'; i.value = t[ts.id] ?? '';
    i.oninput = () => { if (i.value === '') delete t[ts.id]; else t[ts.id] = i.value; saveDay(); renderTestList(); };
    l.appendChild(i); f.appendChild(l);
  }
  renderTestList();
}
function renderTestList() {
  const box = $('testList'); box.textContent = '';
  for (const ts of TKB.tests) {
    const c = el('section', 'card test');
    const h = el('div', 'card-head'); h.append(icon('tests'), el('h2', '', ts.name), el('span', 'card-sub', ts.what));
    c.appendChild(h);
    const cols = el('div', 'test-cols');
    const left = el('div');
    left.appendChild(el('div', 'sub-h', '怎麼測'));
    const ol = el('ol', 'test-steps'); for (const s of ts.protocol) ol.appendChild(el('li', '', s)); left.appendChild(ol);
    left.appendChild(el('div', 'note', `有意義的變化：${ts.swcText}`));
    const right = el('div');
    const hist = testHistory(ts.id);
    if (!hist.length) right.appendChild(el('div', 'note', '還沒有紀錄。'));
    else {
      const tb = el('table', 'tbl'); const hr = el('tr'); for (const x of ['日期', '結果', '和上次比']) hr.appendChild(el('th', '', x)); tb.appendChild(hr);
      hist.slice(-8).forEach((x, i, arr) => {
        const prev = i ? arr[i - 1].v : (hist.length > arr.length ? hist[hist.length - arr.length - 1].v : null);
        let cmp = '—';
        if (prev !== null) {
          const diff = x.v - prev, better = ts.better === 'lower' ? -diff : diff;
          const swc = ts.swcPct ? Math.abs(prev) * ts.swcPct / 100 : ts.swc;
          cmp = `${diff >= 0 ? '+' : '−'}${Math.abs(diff).toFixed(2).replace(/\.?0+$/, '')}　${Math.abs(diff) < swc ? '在誤差內' : better > 0 ? '進步' : '退步'}`;
        }
        const tr = el('tr'); tr.append(el('td', '', TR.label(x.d)), el('td', 'num strong', String(x.v)), el('td', '', cmp)); tb.appendChild(tr);
      });
      right.appendChild(tb);
    }
    cols.append(left, right); c.appendChild(cols);
    box.appendChild(c);
  }
}

// ---------- export ----------
function exportMarkdown() {
  const dates = rangeDates();
  const lines = [`# 訓練紀錄 ${dates[0]} 到 ${dates[dates.length - 1]}`, '', `期別：${(TKB.phases.find((p) => p.id === PE().phase) || {}).name}（${PE().phaseStart} 起）　起跳腳：${S.profile.takeoff === 'left' ? '左' : '右'}`, '', '## 每天', '', '| 日期 | 判定 | 狀態分數 | 睡眠 | 疼痛 | 日子 | 時間 | 累 | 負荷 | 著地 1/2/3/4 級 | 全程跳 | 心得 |', '|---|---|---|---|---|---|---|---|---|---|---|---|'];
  for (const d of dates) {
    const x = S.days[d]; if (!x) continue;
    const a = TR.assess(PE(), S.days, d); const s = x.session || {};
    const pain = Object.entries((x.checkin && x.checkin.pain) || {}).map(([k, v]) => `${(TKB.painSites.find((p) => p.id === k) || {}).short || k} ${v}`).join('、');
    const k = TR.contactsOf(x);
    lines.push(`| ${d} | ${READY[a.color][0]} | ${TR.wellnessScore(x.checkin) ?? ''} | ${(x.checkin && x.checkin.sleepH) || ''} | ${pain} | ${(TKB.dayTypes.find((t) => t.id === s.dayType) || {}).name || ''} | ${s.minutes || ''} | ${s.rpe ?? ''} | ${TR.sessionLoad(x) ?? ''} | ${x.session ? TR.CLASSES.map((c) => k[c]).join('/') : ''} | ${s.fullJumps || ''} | ${(s.notes || '').replace(/\|/g, '/').replace(/\n/g, ' ')} |`);
  }
  lines.push('', '## 重量紀錄', '');
  for (const d of dates) { const x = S.days[d]; if (!x || !x.session) continue; for (const [key, v] of Object.entries(x.session.items || {})) { const ex = TKB.exercises[key.split('#')[0]]; if (!ex || ex.kind !== 'lift' || !v.sets) continue; const sets = v.sets.filter((s) => s.kg || s.reps).map((s) => `${s.kg || 0}kg×${s.reps || '?'}${s.rir !== undefined && s.rir !== '' ? `(留${s.rir})` : ''}`); if (sets.length) lines.push(`- ${d} ${ex.name}：${sets.join('，')}`); } }
  lines.push('', '## 測驗', '');
  for (const ts of TKB.tests) { const h = testHistory(ts.id); if (h.length) lines.push(`- ${ts.name}（${ts.unit}）：${h.map((x) => `${x.d} ${x.v}`).join('；')}`); }
  lines.push('', '讀法：狀態分數 5 到 25 越高越好；負荷 = 分鐘 × 累的程度（0 到 10）；疼痛 0 到 10。判定是工具依個人基準給的建議，不是醫療判斷。');
  const blob = new Blob([lines.join('\n')], { type: 'text/markdown' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `訓練紀錄_${dates[dates.length - 1]}.md`; a.click(); URL.revokeObjectURL(a.href);
}

// ---------- start ----------
// Called by team.js once the athlete is signed in (or straight away on the local server).
let started = false;
async function startTracker() {
  const q = new URLSearchParams(location.search);
  if (/^\d{4}-\d{2}-\d{2}$/.test(q.get('date') || '')) S.date = q.get('date');
  if (q.get('ex') && TKB.exercises[q.get('ex')]) S.libSel = q.get('ex');
  if (q.get('c')) S.guide = q.get('c');
  S.days = {};
  try {
    const r = await Store.loadMine();
    S.profile = TR.normalizeProfile(r.profile);
    for (const d of r.days || []) S.days[d.date] = d;
  } catch (e) { S.profile = TR.normalizeProfile(null); setSave('讀不到訓練資料：' + Store.errorText(e)); }
  loadTeamPlan();
  if (Store.mode === 'local') {
    try {
      const t = await (await fetch('/api/trials')).json();
      S.trials = t.map((x) => ({ path: x.path, date: (x.trial.info && x.trial.info.date) || x.video.date || '', height: x.trial.info && x.trial.info.barHeight, result: x.trial.info && x.trial.info.result, steps: Number(x.trial.info && x.trial.info.steps) || 0 }));
    } catch { /* the tracker works without videos */ }
  }
  if (!started) {
    started = true;
    for (const b of $('tabs').children) b.onclick = () => show(b.dataset.tab);
    $('dPick').onchange = () => goDate($('dPick').value);
    $('dPrev').onclick = () => goDate(TR.addDays(S.date, -1));
    $('dNext').onclick = () => goDate(TR.addDays(S.date, 1));
    $('dToday').onclick = () => goDate(TR.today());
    $('libQ').oninput = renderLibrary;
    $('exDlg').addEventListener('click', (e) => { if (e.target === $('exDlg')) $('exDlg').close(); });
  }
  show(['today', 'train', 'plan', 'team', 'library', 'trends', 'tests', 'guide'].includes(q.get('tab')) ? q.get('tab') : 'today');
}
