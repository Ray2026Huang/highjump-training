'use strict';
// Sign-in, team setup, the teammates board and the training handbook tab.
// Storage is in store.js (Store); the tracker itself is training.js (startTracker, S, show).

const SHORT = { team: '共練', coach: '教練', gym: '重訓', strA: '肌力A', strB: '肌力B', tech: '技術', runC: '速度', light: '輕日', rest: '休息', recover: '恢復', precomp: '賽前', comp: '比賽' };
const LIGHT = { green: ['g', '照課表'], yellow: ['y', '減量'], red: ['r', '紅燈'], building: ['b', '基準建立中'], none: ['n', '沒填'] };

// ---------- sign-in screen ----------
function authView(kind, note) {
  const box = $('authBox'); box.textContent = '';
  $('auth').hidden = false; $('app').hidden = true;
  const card = el('section', 'card auth-card');
  const mark = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); mark.setAttribute('class', 'auth-mark'); mark.setAttribute('viewBox', '0 0 24 24'); mark.setAttribute('aria-hidden', 'true');
  mark.innerHTML = '<path d="M3 20V6M21 20V6M3 9h18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M7 17c2-7 8-7 10 0" fill="none" stroke="var(--ok)" stroke-width="1.8" stroke-linecap="round"/>';
  card.append(mark, el('h1', 'auth-h', '跳高訓練'));
  const err = el('div', 'auth-err'); err.hidden = true;
  const showErr = (e) => { err.textContent = typeof e === 'string' ? e : Store.errorText(e); err.hidden = false; };
  const busy = async (btn, fn) => { btn.disabled = true; err.hidden = true; try { await fn(); } catch (e) { showErr(e); } finally { btn.disabled = false; } };
  const field = (label, type, attrs = {}) => { const l = el('label', 'fld', label); const i = el('input'); i.type = type; Object.assign(i, attrs); l.appendChild(i); card.appendChild(l); return i; };

  if (kind === 'setup') {
    card.appendChild(el('p', 'hb-lead', Store.isPanel
      ? '這是本機板的檔案，不能直接放上網。請在本機用 node training-app/export.mjs 匯出一版，再上傳匯出的資料夾。'
      : '這個網站還沒有接上資料庫。管理者要把 Supabase 的網址與金鑰寫進 training-app/setup/雲端設定.json，重新匯出再上傳。'));
    const a = el('a', 'lnk', '先看示範（假資料，不會儲存）'); a.href = '?demo'; card.appendChild(a);
  } else if (kind === 'login') {
    card.appendChild(el('p', 'auth-sub', '早上記錄身體狀態，系統依燈號安排當天的訓練；練完打勾記錄，也看得到隊友這週的進度。'));
    const email = field('Email', 'email', { autocomplete: 'email', required: true });
    const pw = field('密碼（至少 6 個字元）', 'password', { autocomplete: 'current-password', required: true });
    const row = el('div', 'auth-btns');
    const login = el('button', 'on', '登入'); const signup = el('button', '', '第一次使用：註冊');
    row.append(login, signup); card.appendChild(row);
    const go = (fn) => () => {
      if (!email.value.trim() || !pw.value) return showErr('請填 email 和密碼。');
      return busy(fn === 'in' ? login : signup, async () => {
        if (fn === 'in') { await Store.signIn(email.value.trim(), pw.value); return afterLogin(); }
        const r = await Store.signUp(email.value.trim(), pw.value);
        if (r.confirm) return authView('login', '註冊好了。請到信箱點確認信，再回來登入。');
        return afterLogin();
      });
    };
    login.onclick = go('in'); signup.onclick = go('up');
    pw.onkeydown = (e) => { if (e.key === 'Enter') login.click(); };
  } else if (kind === 'name') {
    card.appendChild(el('p', 'auth-sub', '隊友會看到這個名字。之後可以在「隊友」分頁改。'));
    const name = field('你的名字或暱稱', 'text', { maxLength: 20, autocomplete: 'nickname' });
    const b = el('button', 'on', '下一步'); card.appendChild(b);
    b.onclick = () => { if (!name.value.trim()) return showErr('請填名字。'); return busy(b, async () => { await Store.setName(name.value.trim()); S.firstRun = true; await afterLogin(); }); };
    name.onkeydown = (e) => { if (e.key === 'Enter') b.click(); };
    setTimeout(() => name.focus(), 0);
  }
  if (note) { const n = el('div', 'auth-note', note); card.insertBefore(n, card.children[1]); }
  card.appendChild(err);
  box.appendChild(card);
}

async function afterLogin() {
  if (Store.hasTeams && !Store.me.name) return authView('name');
  $('auth').hidden = true; $('app').hidden = false;
  renderHeader();
  S.lastToday = TR.today();
  await startTracker();
  if (S.firstRun && Store.hasTeams && !Store.me.teamId) { S.firstRun = false; show('team'); }
}

// which world this is: 本機板 (local panel, yellow) or the exported version for teammates
function verTag() {
  const V = window.TRAINING_VERSION || { v: '' };
  const tag = $('verTag');
  tag.textContent = /^\d/.test(V.v) ? 'v' + V.v : V.v;
  tag.title = V.date ? `${V.date}：${V.notes}` : '本機板：在這裡用、在這裡改；隊友用的網站要從這裡匯出';
  tag.classList.toggle('local', !/^\d/.test(V.v));
}
function renderHeader() {
  const b = $('acct');
  b.hidden = Store.mode === 'local';
  b.textContent = Store.me ? Store.me.name + (Store.team ? `・${Store.team.name}` : '') : '';
  b.onclick = () => show('team');
  verTag();
  $('demoBar').hidden = Store.mode !== 'demo';
  $('localLink').hidden = Store.mode !== 'local';
}

async function boot() {
  verTag();
  if (Store.mode === 'unset') return authView('setup');
  try { if (!(await Store.init())) return authView('login'); }
  catch (e) { return authView('login', '連線失敗：' + Store.errorText(e)); }
  return afterLogin();
}

// ---------- teammates ----------
const teamCache = {};
async function teamData(from, to, maxAge = 60000) {
  const key = from + to + (Store.me && Store.me.teamId);
  const c = teamCache[key];
  if (c && Date.now() - c.t < maxAge) return c;
  const [members, shares] = await Promise.all([Store.members(), Store.shares(from, to)]);
  return (teamCache[key] = { t: Date.now(), members, shares });
}
// my own cells come from what is on screen, so they are current even before saving
function cellFor(data, uid, date) {
  if (uid === Store.me.id && S.days[date]) { const x = shareOf(date); return { light: x.light, trained: x.trained, day_type: x.dayType, done: x.done }; }
  return data.shares.find((s) => s.user_id === uid && s.date === date) || null;
}
function dot(light) { const L = LIGHT[light] || LIGHT.none; const i = el('i', 'ready-dot ' + L[0]); i.title = L[1]; return i; }

async function renderTeam() {
  const box = $('teamBox'); box.textContent = '';
  if (!Store.hasTeams) {
    const c = el('section', 'card'); c.append(el('h2', '', '隊友'), el('p', 'hb-lead', '這是本機板：只有你自己，紀錄存在這台電腦。隊友用的是從這裡匯出的網站（node training-app/export.mjs），兩邊的資料不互通。想先看隊友頁長什麼樣子，網址加 ?demo。'));
    box.appendChild(c); return;
  }
  if (!Store.me.teamId) { box.appendChild(teamSetup()); box.appendChild(accountCard()); return; }
  const t = Store.team;
  const head = el('section', 'card team-head');
  const h = el('div', 'card-head'); h.append(icon('ticket'), el('h2', '', '邀請隊友'), el('span', 'card-sub', `「${t.name}」的邀請碼。隊友註冊後，在「隊友」分頁輸入就會加入。`));
  const code = el('div', 'team-code'); code.append(el('span', 'k', '邀請碼'), el('b', 'code', t.code));
  const copy = el('button', 'ghost', '複製邀請訊息');
  copy.onclick = async () => { const txt = `加入「${t.name}」的跳高訓練：${location.origin}${location.pathname}\n註冊後到「隊友」分頁輸入邀請碼 ${t.code}`; try { await navigator.clipboard.writeText(txt); copy.textContent = '已複製'; } catch { prompt('複製這段文字', txt); } };
  code.appendChild(copy);
  head.append(h, code);

  const mon = TR.weekStart(S.date), dates = Array.from({ length: 7 }, (_, i) => TR.addDays(mon, i));
  const board = el('section', 'card');
  const bh = el('div', 'card-head'); bh.append(icon('team'), el('h2', '', `這一週・${t.name}`), el('span', 'card-sub', `${TR.label(mon)} 到 ${TR.label(dates[6])}。用上面的日期切換週。點一格看完成了哪些項目。`));
  board.appendChild(bh);
  const wrap = el('div', 'tbl-wrap'); board.appendChild(wrap);
  const detail = el('div', 'team-detail'); board.appendChild(detail);
  box.appendChild(board);
  const priv = el('p', 'note', '隊友看得到：每天有沒有練、完成了哪些項目、每天例行做了幾項、燈號顏色。看不到：分數、疼痛、睡眠、生病、體重、重量、累的程度、心得與備註。');
  box.appendChild(priv);
  box.appendChild(head); // invite code at the bottom: it is used once, the board every day
  box.appendChild(accountCard());

  wrap.appendChild(el('div', 'note', '讀取中…'));
  let data;
  try { data = await teamData(dates[0], dates[6], 20000); } catch (e) { wrap.textContent = ''; wrap.appendChild(el('div', 'auth-err', '讀不到隊友資料：' + Store.errorText(e))); return; }
  if (S.tab !== 'team') return;
  wrap.textContent = '';
  const tbl = el('table', 'tbl team-tbl');
  const hr = el('tr'); hr.appendChild(el('th', '', ''));
  for (const d of dates) {
    const th = el('th', d === TR.today() ? 'today' : '', String(Number(d.slice(8))));
    th.appendChild(el('span', 'tm-wd', TR.WD[TR.weekday(d)]));
    hr.appendChild(th);
  }
  hr.appendChild(el('th', '', '練了'));
  tbl.appendChild(hr);
  const members = [...data.members].sort((a, b) => (b.user_id === Store.me.id) - (a.user_id === Store.me.id));
  for (const m of members) {
    const tr = el('tr'); tr.appendChild(el('td', 'tm-name', m.user_id === Store.me.id ? `${m.name}（我）` : m.name));
    let n = 0;
    for (const d of dates) {
      const c = cellFor(data, m.user_id, d);
      const td = el('td', 'tm-cell' + (d > TR.today() ? ' future' : ''));
      if (c) {
        if (c.trained) n++;
        const b = el('button', 'tm-b' + (c.trained ? ' done' : ''));
        b.append(dot(c.light), el('span', 'tm-t', SHORT[c.day_type] || ''), el('span', 'tm-ok', c.trained ? '✓' : ''));
        b.title = `${m.name} ${TR.label(d)}：${(LIGHT[c.light] || LIGHT.none)[1]}${c.trained ? '，有練' : ''}`;
        b.onclick = () => showCell(detail, m, d, c);
        td.appendChild(b);
      } else td.appendChild(el('span', 'tm-none', d > TR.today() ? '' : '—'));
      tr.appendChild(td);
    }
    tr.appendChild(el('td', 'num strong', String(n)));
    tbl.appendChild(tr);
  }
  wrap.appendChild(tbl);
  const legend = el('div', 'tm-legend');
  for (const k of ['green', 'yellow', 'red', 'building', 'none']) { const s = el('span'); s.append(dot(k), document.createTextNode(LIGHT[k][1])); legend.appendChild(s); }
  legend.appendChild(el('span', '', '✓ 有記錄訓練'));
  wrap.appendChild(legend);
}

function showCell(box, m, date, c) {
  box.textContent = '';
  const h = el('div', 'tm-dh'); h.append(dot(c.light), el('b', '', `${m.name}・${TR.label(date)}`), el('span', 'card-sub', `${(LIGHT[c.light] || LIGHT.none)[1]}・${c.day_type === 'coach' ? '教練課表' : (TKB.dayTypes.find((t) => t.id === c.day_type) || {}).name || ''}`));
  box.appendChild(h);
  const d = c.done || {};
  box.appendChild(el('div', '', c.trained ? `完成：${(d.items || []).join('、') || '（有記錄時間，沒有勾項目）'}` : '這天沒有記錄訓練。'));
  if (d.of) box.appendChild(el('div', 'note', `每天例行 ${d.routine || 0}／${d.of}`));
}

function teamSetup() {
  const sec = el('div', 'team-setup');
  const mk = (title, sub, label, btnText, fn, attrs = {}, ic = 'team') => {
    const c = el('section', 'card');
    const h = el('div', 'card-head'); h.append(icon(ic), el('h2', '', title), el('span', 'card-sub', sub)); c.appendChild(h);
    const l = el('label', 'fld', label); const i = el('input'); i.type = 'text'; Object.assign(i, attrs); l.appendChild(i); c.appendChild(l);
    const b = el('button', 'on', btnText); c.appendChild(b);
    const err = el('div', 'auth-err'); err.hidden = true; c.appendChild(err);
    b.onclick = async () => {
      if (!i.value.trim()) return;
      b.disabled = true; err.hidden = true;
      try { await fn(i.value.trim()); loadTeamPlan(); renderHeader(); show('team'); }
      catch (e) { err.textContent = Store.errorText(e); err.hidden = false; }
      finally { b.disabled = false; }
    };
    return c;
  };
  sec.appendChild(mk('加入隊伍', '向隊友要 6 個字的邀請碼。', '邀請碼', '加入', (v) => Store.joinTeam(v), { maxLength: 6, autocapitalize: 'characters', placeholder: '例如 K7MQ2X' }, 'ticket'));
  sec.appendChild(mk('建立新隊伍', '你現在的期別、每週安排和比賽會變成隊課表的起點。', '隊名', '建立', async (v) => {
    await Store.createTeam(v, { phase: S.profile.phase, phaseStart: S.profile.phaseStart, week: S.profile.week, competitions: S.profile.competitions });
    S.profile.competitions = []; saveProfile(); // they now live in the team plan
  },{ maxLength: 40, placeholder: '例如 臺大田徑跳部' }));
  return sec;
}

function accountCard() {
  const c = el('section', 'card');
  const h = el('div', 'card-head'); h.append(icon('user'), el('h2', '', '帳號'), el('span', 'card-sub', Store.me.email || '')); c.appendChild(h);
  const row = el('div', 'addrow');
  const name = el('input'); name.type = 'text'; name.maxLength = 20; name.value = Store.me.name; name.setAttribute('aria-label', '名字');
  const save = el('button', '', '改名字');
  save.onclick = async () => { if (!name.value.trim()) return; save.disabled = true; try { await Store.setName(name.value.trim()); renderHeader(); save.textContent = '已更新'; } catch (e) { alert(Store.errorText(e)); } finally { save.disabled = false; } };
  row.append(name, save); c.appendChild(row);
  const btns = el('div', 'auth-btns');
  if (Store.me.teamId) {
    const leave = el('button', 'ghost', '離開隊伍');
    leave.onclick = async () => { if (!confirm(`離開「${Store.team.name}」？你的紀錄會保留，隊友就看不到了。之後可以用邀請碼再加入。`)) return; await Store.leaveTeam(); loadTeamPlan(); renderHeader(); show('team'); };
    btns.appendChild(leave);
  }
  const out = el('button', 'ghost', '登出');
  out.onclick = async () => { flushAll(); await Store.signOut(); location.reload(); };
  btns.appendChild(out);
  c.appendChild(btns);
  return c;
}

// small card on the today tab: who has trained on this day
async function renderTeamToday() {
  const card = $('teamTodayCard');
  if (!Store.hasTeams || !Store.me || !Store.me.teamId) { card.hidden = true; return; }
  card.hidden = false;
  const box = $('teamToday');
  const date = S.date;
  let data;
  try { data = await teamData(date, date); } catch { box.textContent = '讀不到隊友資料。'; return; }
  if ((S.tab !== 'today' && S.tab !== 'train') || S.date !== date) return;
  box.textContent = '';
  for (const m of data.members) {
    if (m.user_id === Store.me.id) continue;
    const c = cellFor(data, m.user_id, date);
    const r = el('div', 'row');
    const k = el('span', 'k tm-k'); k.append(dot(c ? c.light : 'none'), document.createTextNode(m.name));
    r.append(k, el('span', 'v', !c ? '還沒記錄' : c.trained ? `✓ ${((c.done && c.done.items) || []).slice(0, 3).join('、')}${((c.done && c.done.items) || []).length > 3 ? '…' : ''}` : (SHORT[c.day_type] === '休息' ? '休息日' : '還沒記錄訓練')));
    box.appendChild(r);
  }
  if (box.children.length === 0) box.appendChild(el('div', 'note', '隊上還沒有其他人。到「隊友」分頁複製邀請訊息給他們。'));
}

// ---------- training handbook ----------
function guideBlock(b) {
  const box = el('div', 'hb-block');
  if (b.h) box.appendChild(el('h3', '', b.h));
  if (b.type === 'p') box.appendChild(el('p', '', b.text));
  else if (b.type === 'note') box.appendChild(el('p', 'hb-note', b.text));
  else if (b.type === 'steps' || b.type === 'list') { const l = el(b.type === 'steps' ? 'ol' : 'ul'); for (const x of b.items) l.appendChild(el('li', '', x)); box.appendChild(l); }
  else if (b.type === 'table') {
    const wrap = el('div', 'hb-tw'), t = el('table', 'hb-table'), hr = el('tr');
    for (const c of b.cols) hr.appendChild(el('th', '', c));
    t.appendChild(hr);
    for (const r of b.rows) { const tr = el('tr'); for (const c of r) tr.appendChild(el('td', '', c)); t.appendChild(tr); }
    wrap.appendChild(t); box.appendChild(wrap);
  }
  return box;
}
function renderGuide() {
  const ch = GUIDES_TRAINING.find((c) => c.id === S.guide) || GUIDES_TRAINING[0];
  S.guide = ch.id;
  const nav = $('gNav'); nav.textContent = '';
  for (const c of GUIDES_TRAINING) { const a = el('a', c.id === ch.id ? 'on' : '', c.title); a.href = '?tab=guide&c=' + c.id; a.onclick = (e) => { e.preventDefault(); S.guide = c.id; show('guide'); window.scrollTo(0, 0); }; nav.appendChild(a); }
  const main = $('gMain'); main.textContent = '';
  const head = el('div', 'hb-head'); head.append(el('h1', '', ch.title), el('span', 'hb-tag', ch.tag));
  main.append(head, el('p', 'hb-lead', ch.lead));
  for (const b of ch.blocks) main.appendChild(guideBlock(b));
}

// A phone app stays open for days: when it comes back, pick up teammates' changes to the team
// plan and move to the new day if the date rolled over.
let lastRefresh = Date.now();
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState !== 'visible' || !started || Date.now() - lastRefresh < 5 * 60000) return;
  const wasToday = S.lastToday || TR.today();
  lastRefresh = Date.now();
  try { if (Store.mode === 'cloud') { await Store.reloadTeam(); loadTeamPlan(); renderHeader(); } } catch { /* keep what we have */ }
  if (S.date === wasToday) S.date = TR.today();
  S.lastToday = TR.today();
  show(S.tab);
});

boot();
