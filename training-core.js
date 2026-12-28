'use strict';
// Training tracker core: dates, readiness, plan of the day, load metrics, progression.
// No DOM here, so it can be tested in node (see app/check_training.cjs).
// Content (exercises, templates, thresholds and their sources) lives in training-kb.js (TKB).

const TR = (() => {
  // ---------- dates (local calendar days as YYYY-MM-DD) ----------
  const pad = (n) => String(n).padStart(2, '0');
  const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parse = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d, 12); };
  const today = () => iso(new Date());
  const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return iso(d); };
  const weekday = (s) => parse(s).getDay(); // 0 = Sunday
  const weekStart = (s) => addDays(s, -((weekday(s) + 6) % 7)); // Monday
  const diffDays = (a, b) => Math.round((parse(b) - parse(a)) / 86400000); // b - a
  const WD = ['日', '一', '二', '三', '四', '五', '六'];
  const label = (s) => { const d = parse(s); return `${d.getMonth() + 1}/${d.getDate()}（${WD[d.getDay()]}）`; };

  // ---------- small stats ----------
  const num = (v) => (v === '' || v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Number(v));
  const mean = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);
  const sd = (a) => { if (a.length < 2) return null; const m = mean(a); return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1)); };

  // ---------- profile ----------
  function defaultProfile() {
    return {
      version: 1,
      bodyMass: '',
      takeoff: 'right',
      phase: 'gpp',
      phaseStart: today(),
      // weekday (0 = Sunday) -> day type id in TKB.dayTypes
      // Monday and Thursday are team practice; the system plans the extra sessions around them
      week: { 1: 'team', 2: 'gym', 3: 'light', 4: 'team', 5: 'gym', 6: 'runC', 0: 'rest' },
      competitions: [], // { date, name, level: 'A' | 'B' }
      exams: [], // { from, to, name }
      routineDone: true,
    };
  }
  function normalizeProfile(p) {
    const d = defaultProfile();
    const out = Object.assign(d, p || {});
    out.week = Object.assign(defaultProfile().week, (p && p.week) || {});
    for (const k of Object.keys(out.week)) if (!TKB.dayTypes.some((t) => t.id === out.week[k] && t.weekly)) out.week[k] = defaultProfile().week[k];
    if (!TKB.phases.some((x) => x.id === out.phase)) out.phase = 'gpp';
    out.competitions = Array.isArray(out.competitions) ? out.competitions : [];
    out.exams = Array.isArray(out.exams) ? out.exams : [];
    return out;
  }
  const blankDay = (date) => ({ date, checkin: { pain: {} }, session: null, routine: {}, tests: {} });

  // ---------- wellness ----------
  // Items are scored 1-5 with 5 = best (TKB.wellness). The score is their sum (5-25).
  function wellnessScore(c) {
    if (!c) return null;
    const v = TKB.wellness.map((w) => num(c[w.id]));
    return v.some((x) => x === null) ? null : v.reduce((s, x) => s + x, 0);
  }
  const maxPain = (pain) => Math.max(0, ...Object.values(pain || {}).map((x) => num(x) || 0));

  // Values of f(day) over the window before `date` (the day itself is excluded).
  function history(days, date, f, windowDays) {
    const out = [];
    for (let i = 1; i <= windowDays; i++) { const d = days[addDays(date, -i)]; if (!d) continue; const v = f(d); if (v !== null && v !== undefined) out.push(v); }
    return out;
  }
  function baseline(days, date, f) {
    const R = TKB.rules;
    const vals = history(days, date, f, R.baselineWindow);
    const m = mean(vals), s = sd(vals);
    return { n: vals.length, mean: m, sd: s, ready: vals.length >= R.baselineMin && s !== null };
  }
  // A rolling mean over the last `n` days that have a value, including `date`.
  function rolling(days, date, f, n, windowDays) {
    const vals = [];
    for (let i = 0; i < windowDays && vals.length < n; i++) { const d = days[addDays(date, -i)]; if (!d) continue; const v = f(d); if (v !== null && v !== undefined) vals.push(v); }
    return vals.length ? mean(vals) : null;
  }

  // ---------- readiness ----------
  // Decision table from references/筆記_恢復與狀態監測.md (實用部分 E):
  // red only from safety conditions (pain, illness, < 4 h sleep, two strong signals at once);
  // yellow from any one signal; no green during the first 14 check-ins or when the check-in is missing.
  // Returns { color: 'none'|'building'|'green'|'yellow'|'red', redCause, reasons, changes, info, bySite }.
  function assess(profile, days, date, opts = {}) {
    const R = TKB.rules;
    const day = days[date];
    const c = day && day.checkin;
    const out = { color: 'none', redCause: '', reasons: [], changes: [], info: [], bySite: {} };
    const score = wellnessScore(c);
    if (!c || (score === null && !Object.keys(c.pain || {}).length && !c.ill && num(c.sleepH) === null)) {
      let miss = 0; for (let i = 1; i <= 3; i++) { const d = days[addDays(date, -i)]; if (!d || wellnessScore(d.checkin) === null) miss++; }
      out.info.push(miss === 3 && Object.keys(days).length ? '已經連續幾天沒填早上的狀態：先填再練。沒有填的日子不會顯示綠燈。' : '還沒填今天早上的狀態。填完五個項目、睡眠和疼痛，這裡才會給判定。');
      return out;
    }
    let red = false, redGeneral = false;
    const general = [], strong = [];
    const yel = (text) => out.reasons.push({ level: 1, text });
    const rd = (text, isGeneral) => { red = true; if (isGeneral) redGeneral = true; out.reasons.push({ level: 2, text }); };

    // --- safety: illness
    if (c.ill === 'systemic') rd('發燒、全身痠痛或腸胃症狀：今天不訓練。症狀消失後，先用黃燈的量回來一到兩次課。', true);
    else if (c.ill === 'mild') yel('只有鼻塞、喉嚨這類頸部以上的輕微症狀：可以練，但減量、不做高強度。');

    // --- safety: pain, site by site (pain-monitoring model)
    const yesterday = days[addDays(date, -1)];
    const lastWeek = days[addDays(date, -7)];
    const pv = (d, k, s) => num((((d && (k === 'after' ? d.session && d.session.painAfter : d.checkin && d.checkin.pain)) || {})[s])) || 0;
    if (c.swollen) rd('走路會跛或明顯腫：今天不跳。骨頭上的點狀痛、足背中段一跳就痛，一週內就醫。', false);
    for (const site of TKB.painSites) {
      const v = pv(day, 'am', site.id);
      if (!v) continue;
      const prevAm = pv(yesterday, 'am', site.id), prevAfter = pv(yesterday, 'after', site.id), wk = pv(lastWeek, 'am', site.id);
      if (v >= R.painRed) { rd(`${site.label}早上${painWord(v)}：停掉會壓到這個部位的跳躍、衝刺與重量。`); out.bySite[site.id] = 2; }
      else if (v >= R.painYellow) {
        const notSettled = prevAfter >= R.painYellow || (prevAm >= R.painYellow && v >= prevAm);
        const rising = wk >= R.painYellow && v > wk;
        if (notSettled || rising) { rd(`${site.label}早上${painWord(v)}，${rising ? '比上週同一天高' : '昨天的痛到今天早上還沒退'}：停掉讓這裡痛的跳躍與彈跳，改做不痛的訓練。連續 3 天沒改善就找物理治療師。`); out.bySite[site.id] = 2; }
        else { yel(`${site.label}早上${painWord(v)}：可以練，但避開最痛的動作；練的時候不要變得更痛，明天早上再看有沒有退。`); out.bySite[site.id] = 1; }
      }
      if (site.tendon) out.info.push(`${site.label}：肌腱痛在熱開之後會暫時減輕，這不代表沒事；看的是隔天早上有沒有回到平常。`);
    }
    for (const site of TKB.painSites) {
      let run = 0;
      for (let i = 0; i < 3; i++) if (pv(days[addDays(date, -i)], 'am', site.id) >= R.painYellow) run++;
      if (run === 3) out.info.push(`${site.label}已經連續三天早上痛到會影響動作：請找物理治療師或運動醫學科。`);
    }
    if (c.painkiller) out.info.push('今天吃了止痛藥：疼痛分數不可靠，工具照最近沒吃藥時的狀況保守處理。');

    // --- sleep
    const sleep = num(c.sleepH);
    if (sleep !== null) {
      const sb = baseline(days, date, (d) => num(d.checkin && d.checkin.sleepH));
      const prevSleep = num(yesterday && yesterday.checkin && yesterday.checkin.sleepH);
      if (sleep < R.sleepRed) rd(`昨晚只睡 ${sleep} 小時：今天不做跳躍、彈跳與重量，早點睡。`, true);
      else if (sleep < R.sleepShort && prevSleep !== null && prevSleep < R.sleepShort) strong.push(`連續兩晚睡不到 ${R.sleepShort} 小時`);
      else if (sleep < R.sleepShort) general.push(`昨晚睡 ${sleep} 小時（少於 ${R.sleepShort}）`);
      else if (sb.n >= 7 && sleep <= sb.mean - R.sleepDropH) general.push(`睡眠比你平常少 ${(sb.mean - sleep).toFixed(1)} 小時`);
    }

    // --- wellness questionnaire against the personal baseline
    const items = TKB.wellness.filter((w) => num(c[w.id]) === 1);
    if (items.length) general.push(`${items.map((w) => w.label).join('、')}填了最差的 1 分`);
    const b = baseline(days, date, (d) => wellnessScore(d.checkin));
    const calibrating = !b.ready;
    if (score !== null && !calibrating) {
      const z = (score - b.mean) / Math.max(b.sd, R.minSd);
      out.info.push(`狀態分數 ${score}／25；你過去 ${b.n} 天平均 ${b.mean.toFixed(1)}（差 ${z >= 0 ? '+' : '−'}${Math.abs(z).toFixed(1)} 個標準差）。`);
      if (z <= R.zRed) strong.push(`狀態分數比平常低很多（${z.toFixed(1)}）`);
      else if (z <= R.zYellow) general.push(`狀態分數比平常低（${z.toFixed(1)}）`);
      else {
        for (const w of TKB.wellness) {
          const ib = baseline(days, date, (d) => num(d.checkin && d.checkin[w.id]));
          if (!ib.ready || num(c[w.id]) === null) continue;
          const iz = (num(c[w.id]) - ib.mean) / Math.max(ib.sd, R.minSdItem);
          if (iz <= R.zItem && (w.id === 'stress' || w.id === 'soreness')) general.push(`「${w.label}」比平常差（${iz.toFixed(1)}）`);
        }
      }
      // 3-day trend
      const last3 = [0, 1, 2].map((i) => wellnessScore(days[addDays(date, -i)] && days[addDays(date, -i)].checkin)).filter((x) => x !== null);
      if (last3.length === 3 && z > R.zYellow && (mean(last3) - b.mean) / Math.max(b.sd, R.minSd) <= R.zYellow) general.push('最近三天的狀態分數一直偏低');
    } else if (calibrating) out.info.push(`個人基準還在建立：已有 ${b.n} 天，滿 ${R.baselineMin} 天後才會和你自己的平常比。這段期間只用疼痛、生病、睡眠的規則，不顯示綠燈。`);
    const sore = num(c.soreness);
    if (sore !== null && sore <= 2) out.info.push('肌肉痠痛明顯：熱身拉長，痠的部位今天不做離心為主的重訓。');

    // --- countermovement jump (3-jump mean) against recent tests
    const cmj = num(c.cmj);
    if (cmj !== null) {
      const cb = baseline(days, date, (d) => num(d.checkin && d.checkin.cmj));
      if (cb.n >= R.cmjMin && cb.sd !== null) {
        const drop = (cb.mean - cmj) / cb.mean * 100, zc = (cmj - cb.mean) / Math.max(cb.sd, 0.1);
        out.info.push(`下蹲跳 ${cmj} 公分，最近 ${cb.n} 次平均 ${cb.mean.toFixed(1)}（${drop >= 0 ? '低' : '高'} ${Math.abs(drop).toFixed(1)}%）。`);
        if (zc <= -2 || drop >= R.cmjStrongPct) strong.push(`下蹲跳比平常低 ${drop.toFixed(0)}%`);
        else if (zc <= -1 && drop >= R.cmjDropPct) general.push(`下蹲跳比平常低 ${drop.toFixed(0)}%`);
      } else out.info.push(`下蹲跳累積 ${R.cmjMin} 次以上才會判讀（目前 ${cb.n} 次）。`);
    }

    // --- HRV: 7-day mean (at least 3 readings) against the 60-day range; never red on its own
    if (num(c.hrv)) {
      const ln = (d) => { const v = num(d.checkin && d.checkin.hrv); return v && v > 0 ? Math.log(v) : null; };
      const wk7 = history(days, addDays(date, 1), ln, 7);
      const hb = (() => { const v = history(days, date, ln, 60); return { n: v.length, mean: mean(v), sd: sd(v) }; })();
      if (wk7.length >= 3 && hb.n >= 14 && hb.sd) {
        if (mean(wk7) < hb.mean - R.hrvBand * hb.sd) general.push('心率變異度的七天平均低於你平常的範圍');
        else out.info.push('心率變異度的七天平均在你平常的範圍內。');
      }
    }
    // --- resting heart rate: two days running 7 beats above the 28-day mean
    const rhr = num(c.rhr);
    if (rhr) {
      const rb = baseline(days, date, (d) => num(d.checkin && d.checkin.rhr));
      const prev = num(yesterday && yesterday.checkin && yesterday.checkin.rhr);
      if (rb.n >= 7 && prev && rhr >= rb.mean + R.rhrRise && prev >= rb.mean + R.rhrRise) general.push(`安靜心率連續兩天比平常高 ${R.rhrRise} 下以上`);
    }
    if (c.feelOff) general.push('你自己覺得今天不對');
    if ([0, 1, 2].every((i) => { const d = days[addDays(date, -i)]; const v = num(d && d.checkin && d.checkin.stress); return v !== null && v <= 2; })) out.info.push('壓力連續三天在 2 分以下：這週當成高負荷週，不要再加量。');

    // --- combine
    if (strong.length >= 2) rd(`同時有兩個強訊號（${strong.join('、')}）：今天改成恢復日。`, true);
    for (const s of strong) if (strong.length < 2) yel(`${s}：照課表的種類練，但減量。`);
    for (const g of general) yel(`${g}。`);
    if (inExam(profile, date)) out.info.push('考試期間：課表已自動減量（保留強度、量減少）。考試週的受傷與生病比平常多。');

    const any = out.reasons.some((r) => r.level === 1);
    out.color = red ? 'red' : any ? 'yellow' : calibrating ? 'building' : 'green';
    out.redCause = red ? (redGeneral ? 'general' : 'pain') : '';
    out.changes = (red && !redGeneral ? TKB.changes.redPain : TKB.changes[out.color]) || [];

    // a run of yellow days moves the deload week earlier
    if (!opts.noExt) {
      let ys = 0;
      for (let i = 1; i <= 6; i++) { const a = assess(profile, days, addDays(date, -i), { noExt: true }); if (a.color === 'yellow' || a.color === 'red') ys++; }
      if (out.color === 'yellow' || out.color === 'red') ys++;
      if (ys >= 3) out.info.push(`最近 7 天有 ${ys} 天是黃燈或紅燈：把下週排成減量週（在「課表與週期」把這一期的開始日往前調，或自己把組數減半），並看看睡眠、課業、飲食有沒有變化。`);
    }
    return out;
  }

  // ---------- calendar flags ----------
  // pain is entered as three words; the numbers behind them are 2 / 4 / 7 (older records may hold any 0-10)
  function painWord(v) { const R = TKB.rules; return v >= R.painRed ? '很痛' : v >= R.painYellow ? '會影響動作' : v > 0 ? '有一點痛' : '不痛'; }
  function inExam(profile, date) { return (profile.exams || []).some((e) => e.from && e.to && date >= e.from && date <= e.to); }
  function nextCompetition(profile, date) {
    return (profile.competitions || []).filter((c) => c.date && c.date >= date).sort((a, b) => a.date.localeCompare(b.date))[0] || null;
  }

  // Day type for a date: competition days and the day before win over the weekly pattern;
  // a manual choice on the day wins over everything.
  function dayTypeFor(profile, days, date) {
    const d = days[date];
    if (d && d.dayType) return { id: d.dayType, why: '這天手動指定' };
    const comps = profile.competitions || [];
    if (comps.some((c) => c.date === date)) return { id: 'comp', why: '比賽日' };
    if (comps.some((c) => c.date === addDays(date, 1))) return { id: 'precomp', why: '比賽前一天' };
    return { id: profile.week[weekday(date)] || 'rest', why: '每週安排' };
  }

  // Phase suggested by the next A competition (weeks out). The user's own choice is what the plan uses.
  function suggestPhase(profile, date) {
    const c = (profile.competitions || []).filter((x) => x.date >= date && x.level !== 'B').sort((a, b) => a.date.localeCompare(b.date))[0];
    if (!c) return null;
    const w = diffDays(date, c.date) / 7;
    const ph = TKB.phases.find((p) => p.weeksOut && w <= p.weeksOut[0] && w > p.weeksOut[1]) || null;
    return ph ? { phase: ph.id, comp: c, weeks: Math.floor(w) } : null;
  }

  // ---------- the plan for a day ----------
  // Takes the template for (phase, day type) and adjusts it for readiness, pain sites and exams.
  // Every adjustment is written into the item so the page can show what changed and why.
  // Week number inside the current phase (1-based), and whether it is a deload week.
  function phaseWeek(profile, date) {
    if (!profile.phaseStart || date < profile.phaseStart) return null;
    return Math.floor(diffDays(profile.phaseStart, date) / 7) + 1;
  }
  function isDeload(profile, date) {
    const w = phaseWeek(profile, date);
    const every = profile.phase === 'comp' ? 3 : TKB.rules.deloadEvery;
    return !!(w && profile.phase !== 'trans' && w % every === 0);
  }

  function planFor(profile, days, date, readiness) {
    const R = TKB.rules;
    const dt = dayTypeFor(profile, days, date);
    const phase = TKB.phases.find((p) => p.id === profile.phase) || TKB.phases[0];
    const exam = inExam(profile, date);
    let typeId = dt.id;
    const notes = [];
    if (readiness && readiness.color === 'red' && readiness.redCause !== 'pain' && !['rest', 'comp'].includes(typeId)) { notes.push('今天的判定是紅燈：原本的課表換成恢復日。'); typeId = 'recover'; }
    if (readiness && readiness.redCause === 'pain') notes.push('紅燈的原因是疼痛：只停會讓那個部位痛的動作，其他照黃燈的量做。');
    const gym = typeId === 'gym' && TKB.gym ? gymInfo(profile, days, date) : null;
    const tpl = gym ? (phase.id === 'trans' ? TKB.templates.trans.light : gymTemplate(profile, days, date, phase.id, gym)) : (TKB.templates[phase.id] && TKB.templates[phase.id][typeId]) || TKB.templates.any[typeId] || [];
    const yellow = readiness && (readiness.color === 'yellow' || readiness.color === 'red');
    const hurt = (readiness && readiness.bySite) || {};
    const hurtLevel = (ex) => Math.max(0, ...(ex.loads || []).map((s) => hurt[s] || 0));
    // the next competition decides the taper and what must not be done close to it
    const nc = nextCompetition(profile, date);
    const toComp = nc ? diffDays(date, nc.date) : null;
    const taper = !!(nc && nc.level !== 'B' && toComp > 1 && toComp <= R.taperDays);
    const deload = !taper && isDeload(profile, date);
    // volume factor: the strongest single reason wins (they are not multiplied)
    const reasons = [];
    if (yellow) reasons.push([R.yellowVolume, '黃燈']);
    if (exam) reasons.push([R.examVolume, '考試期間']);
    if (deload) reasons.push([R.deloadVolume, '減量週']);
    if (taper) reasons.push([R.taperVolume, '賽前減量']);
    if (gym && gym.backToBack) { reasons.push([R.yellowVolume, '昨天才重訓']); notes.push(TKB.gym.notes.backToBack); }
    if (gym && gym.weekBefore >= TKB.gym.goalPerWeek) notes.push(TKB.gym.notes.third);
    const vol = reasons.sort((a, b) => a[0] - b[0])[0] || null;
    const p4ok = !!profile.p4ok;

    const blocks = tpl.map((b) => ({
      name: b.name, minutes: b.minutes, note: b.note || '', id: b.id || '', why: b.why || '',
      items: b.items.map((it) => {
        let ex = TKB.exercises[it.ex] || { name: it.ex };
        const item = Object.assign({}, it, { name: ex.name, changed: '' });
        const say = (t) => { item.changed = item.changed ? item.changed + '；' + t : t; };
        const swap = (to, why) => { ex = TKB.exercises[to]; item.ex = to; item.name = ex.name; item.int = 'med'; say(`${why}：改成「${ex.name}」`); };
        const high = it.int === 'high' || ex.plyo === 'p4';
        const lvl = hurtLevel(ex);
        if (lvl && (ex.plyo || ex.kind === 'sprint' || ex.kind === 'tech' || high || lvl >= 2)) { item.dropped = true; say('會壓到今天有痛的部位，先拿掉'); return item; }
        if (lvl && ex.kind === 'lift') say('壓到有痛的部位：減輕重量、只做不痛的範圍，練的時候不要變得更痛');
        // class 4 needs the gate (short-approach take-offs are technique and exempt)
        if (ex.plyo === 'p4' && it.ex !== 'popup' && !p4ok) {
          if (it.alt && TKB.exercises[it.alt]) swap(it.alt, '還沒通過第 4 級門檻'); else { item.dropped = true; say('還沒通過第 4 級門檻'); return item; }
        }
        if (yellow && high && item.ex === it.ex) {
          if (it.alt && TKB.exercises[it.alt]) swap(it.alt, '黃燈');
          else if (!it.fullJumps) { item.dropped = true; say('黃燈：今天不做高強度'); return item; }
        }
        // close to a competition
        if (toComp !== null && toComp >= 0 && toComp <= 4 && ex.heavy) { item.dropped = true; say(`比賽前 ${toComp} 天：不做大重量下肢`); return item; }
        if (toComp !== null && toComp >= 0 && toComp <= 2 && ex.preCompDrop) { item.dropped = true; say(`比賽前 ${toComp} 天：不做`); return item; }
        // volume
        if (vol && item.sets > 1 && !it.keep) {
          item.sets = Math.max(1, Math.round(item.sets * vol[0]));
          if (item.sets !== it.sets) say(`${vol[1]}：組數 ${it.sets} → ${item.sets}`);
        }
        if (it.contacts && item.sets !== it.sets && it.sets) item.contacts = Math.max(1, Math.round(it.contacts * item.sets / it.sets));
        if (it.meters && item.sets !== it.sets && it.sets) item.meters = Math.round(it.meters * item.sets / it.sets);
        if (yellow && item.rir !== undefined) { item.rir = Math.max(item.rir + 1, 3); say(`每組多留：${it.rir} → ${item.rir} 下`); }
        if (it.fullJumps && vol) { item.fullJumps = Math.max(0, Math.round(it.fullJumps * 0.5)); say(`全程跳上限 ${it.fullJumps} → ${item.fullJumps}`); }
        return item;
      }),
    }));
    if (exam) notes.push('考試期間：保留少量九成五以上的衝刺和主項的重量，其他量減少；不做新動作、測驗與全程助跑過竿。睡眠比訓練重要。');
    if (deload) notes.push(`這一期的第 ${phaseWeek(profile, date)} 週是減量週：組數與著地次數減半，重量不降。`);
    if (taper) notes.push(`距離「${nc.name || '主要比賽'}」${toComp} 天：${R.taperNote}`);
    else if (nc && toComp > 1 && toComp <= 6) notes.push(`距離「${nc.name || '比賽'}」${toComp} 天：比賽前 4 天內不做大重量下肢，前 2 天不做北歐式與重的提踵。`);
    return { dayType: dt, typeId, phase, exam, deload, taper, week: phaseWeek(profile, date), blocks, notes, gym };
  }

  // ---------- gym sessions (TKB.gym) ----------
  // Two sessions, A and B, taken in turn whatever the weekday. A date gets the session logged on it,
  // else the one chosen by hand for that day, else the one that was not done last.
  const gymDone = (d) => !!(d && d.session && d.session.gym);
  function gymLast(days, date) {
    const ds = Object.keys(days).filter((d) => d < date && gymDone(days[d])).sort();
    const d = ds[ds.length - 1];
    return d ? { date: d, which: days[d].session.gym.which, venue: days[d].session.gym.venue } : null;
  }
  function gymVenue(profile, days, date) {
    const d = days[date], g = profile.gym || {};
    const id = (d && d.session && d.session.gym && d.session.gym.venue) || (d && d.venue) || g.venue;
    return TKB.gym.venues.find((v) => v.id === id) || TKB.gym.venues[0];
  }
  const gymHas = (profile, venueId) => ((profile.gym || {}).has || {})[venueId] || (TKB.gym.venues.find((v) => v.id === venueId) || { has: [] }).has;
  function gymInfo(profile, days, date) {
    const d = days[date], last = gymLast(days, date);
    const which = (gymDone(d) && d.session.gym.which) || (d && d.gymWhich) || gymSuggest(days, date, last);
    const mon = weekStart(date);
    let weekBefore = 0;
    for (let i = 0; i < 7; i++) { const x = addDays(mon, i); if (x < date && gymDone(days[x])) weekBefore++; }
    const w = TKB.gym.sessions[which] ? which : 'A';
    // fewer sets only when yesterday trained the same part of the body again
    const areas = (k) => (TKB.gym.sessions[k] || {}).areas || ['legs', 'upper'];
    const close = !!(last && diffDays(last.date, date) <= 1);
    return { which: w, venue: gymVenue(profile, days, date).id, last, weekBefore, suggested: gymSuggest(days, date, last), backToBack: close && areas(last.which).some((a) => areas(w).includes(a)) };
  }
  // What to do next when nothing was chosen: the full-body session that was not done last; the day
  // after a legs-only session the upper body, and the other way round.
  function gymSuggest(days, date, last) {
    if (last && diffDays(last.date, date) <= 1) {
      const a = (TKB.gym.sessions[last.which] || {}).areas || [];
      if (a.length === 1 && a[0] === 'legs' && TKB.gym.sessions.upper) return 'upper';
      if (a.length === 1 && a[0] === 'upper' && TKB.gym.sessions.lower) return 'lower';
    }
    const ds = Object.keys(days).filter((x) => x < date && gymDone(days[x]) && ['A', 'B'].includes(days[x].session.gym.which)).sort();
    const ab = ds.length ? days[ds[ds.length - 1]].session.gym.which : null;
    return ab === 'A' ? 'B' : 'A';
  }
  // Candidates of a slot that the venue can do, in order of preference.
  function gymCands(profile, venueId, slot) {
    const has = gymHas(profile, venueId);
    return slot.cands.map((c) => (typeof c === 'string' ? { ex: c } : c)).filter((c) => TKB.exercises[c.ex] && (TKB.exercises[c.ex].needs || []).every((n) => has.includes(n)));
  }
  // The exercise a slot gets: today's swap, else what this athlete chose at this venue before, else the first candidate.
  const def0 = (blockId) => TKB.gym.blocks.find((x) => x.id === blockId) || {};
  function gymPick(profile, days, date, info, slot, used) {
    const cands = gymCands(profile, info.venue, slot).filter((c) => !(used || []).includes(c.ex));
    const d = days[date];
    const today = d && d.session && d.session.gym && d.session.gym.picks && d.session.gym.picks[slot.id];
    const kept = (((profile.gym || {}).prefer || {})[info.venue] || {})[info.which + '.' + slot.id];
    return cands.find((c) => c.ex === today) || cands.find((c) => c.ex === kept) || cands[0] || null;
  }
  function gymTemplate(profile, days, date, phaseId, info) {
    const G = TKB.gym, ses = G.sessions[info.which];
    const ph = G.dose.main[phaseId] ? phaseId : 'gpp';
    const blocks = [], used = [];
    for (const slot of ses.slots) {
      const c = gymPick(profile, days, date, info, slot, used);
      if (!c) continue;
      used.push(c.ex);
      const item = Object.assign({ ex: c.ex, slot: slot.id }, (G.dose[c.dose || slot.dose] || {})[ph] || {});
      if (slot.note) item.note = slot.note;
      for (const k of ['sets', 'reps', 'rir', 'rest', 'note']) if (c[k] !== undefined) item[k] = c[k];
      Object.assign(item, c[ph] || {});
      if (c.per && item.sets) item.contacts = c.per * item.sets;
      let b = blocks[blocks.length - 1];
      if (!b || b.id !== slot.block) { const def = G.blocks.find((x) => x.id === slot.block) || { name: slot.block }; b = { id: slot.block, name: def.name, minutes: 0, why: def.why || '', items: [] }; blocks.push(b); }
      b.items.push(item);
      b.minutes += def0(slot.block).each || 5;
    }
    return blocks;
  }
  // '8–10' -> [8, 10]; '8／邊' -> [8, 8]
  function repRange(reps) { const n = (String(reps || '').match(/\d+/g) || []).map(Number); return n.length ? [n[0], n.length > 1 ? n[1] : n[0]] : [null, null]; }
  // '2 分' -> 120, '90 秒' -> 90, '2–3 分' -> 120
  function restSeconds(rest) { const m = String(rest || '').match(/(\d+)(?:\D+\d+)?\s*(分|秒)/); return m ? Number(m[1]) * (m[2] === '分' ? 60 : 1) : 0; }

  // ---------- load ----------
  const sessionLoad = (day) => { const s = day && day.session; const m = num(s && s.minutes), r = num(s && s.rpe); return m !== null && r !== null ? m * r : null; };
  const CLASSES = ['p1', 'p2', 'p3', 'p4'];
  function contactsOf(day) {
    const out = { p1: 0, p2: 0, p3: 0, p4: 0 };
    const items = (day && day.session && day.session.items) || {};
    for (const [key, v] of Object.entries(items)) {
      const ex = TKB.exercises[key.split('#')[0]];
      if (!ex || !ex.plyo || !v.done) continue;
      out[ex.plyo] += num(v.contacts) || 0;
    }
    return out;
  }
  // Metres run at 95% or faster (acceleration and flying sprints that were ticked off).
  function sprintMetres(day) {
    let m = 0;
    const items = (day && day.session && day.session.items) || {};
    for (const [key, v] of Object.entries(items)) {
      const ex = TKB.exercises[key.split('#')[0]];
      if (ex && ex.fast && v.done) m += num(v.meters) || 0;
    }
    return m;
  }
  function weekSummary(days, monday) {
    const loads = [], c = { p1: 0, p2: 0, p3: 0, p4: 0 };
    let full = 0, sessions = 0, metres = 0;
    for (let i = 0; i < 7; i++) {
      const d = days[addDays(monday, i)];
      const l = sessionLoad(d);
      loads.push(l || 0);
      if (l) sessions++;
      const k = contactsOf(d); for (const x of CLASSES) c[x] += k[x];
      full += num(d && d.session && d.session.fullJumps) || 0;
      metres += sprintMetres(d);
    }
    const total = loads.reduce((s, x) => s + x, 0);
    const s = sd(loads), m = mean(loads);
    const monotony = s && s > 0 ? m / s : null;
    return { monday, load: total, sessions, monotony, strain: monotony ? total * monotony : null, contacts: c, fullJumps: full, metres };
  }
  function lastFastSprint(days, date) {
    const ds = Object.keys(days).filter((d) => d <= date).sort().reverse();
    for (const d of ds) if (sprintMetres(days[d]) > 0) return d;
    return null;
  }

  // ---------- lifting ----------
  // Estimated 1RM from a set, counting reps in reserve as reps that could have been done (Epley).
  // Only trusted up to about 10 possible reps.
  function e1rm(kg, reps, rir) {
    const k = num(kg), r = num(reps), q = num(rir) || 0;
    if (!k || !r) return null;
    const total = r + q;
    if (total > TKB.rules.e1rmMaxReps) return null;
    return total <= 1 ? k : k * (1 + total / 30);
  }
  function bestE1rm(day, exId) {
    const v = day && day.session && day.session.items && day.session.items[exId];
    if (!v || !v.sets) return null;
    const list = v.sets.map((s) => e1rm(s.kg, s.reps, s.rir)).filter((x) => x);
    return list.length ? Math.max(...list) : null;
  }
  function lastLogged(days, exId, beforeDate) {
    const dates = Object.keys(days).filter((d) => d < beforeDate).sort().reverse();
    for (const d of dates) { const v = days[d].session && days[d].session.items && days[d].session.items[exId]; if (v && v.sets && v.sets.some((s) => num(s.kg) !== null || num(s.reps) !== null)) return { date: d, log: v }; }
    return null;
  }
  // Double progression on a rep range: when every set reached the top of the range with at least the
  // planned reps in reserve, add load next time; when sets fell below the range, keep or reduce.
  // Two sessions in a row at the top of the range are needed before adding (ACSM's 2-for-2 idea).
  // `hold` is a reason not to add today (yellow light, exam, deload, taper); the weight then stays.
  function suggestLoad(item, last, prev, hold) {
    if (!last) return null;
    const [lo, hi] = repRange(item.reps);
    const sets = last.log.sets.filter((s) => num(s.kg) !== null && num(s.reps) !== null);
    if (!sets.length || lo === null) return null;
    const kg = Math.max(...sets.map((s) => num(s.kg)));
    const target = item.rir !== undefined ? item.rir : 2;
    const allTop = sets.every((s) => num(s.reps) >= hi && (num(s.rir) === null || num(s.rir) >= target));
    const under = sets.some((s) => num(s.reps) < lo || (num(s.rir) !== null && num(s.rir) < target - 1));
    const ex = TKB.exercises[item.ex] || {};
    const step = ex.step || 2.5;
    const topOf = (lg) => { const ss = lg.log.sets.filter((x) => num(x.kg) !== null && num(x.reps) !== null); return ss.length && Math.max(...ss.map((x) => num(x.kg))) >= kg && ss.every((x) => num(x.reps) >= hi && (num(x.rir) === null || num(x.rir) >= target)); };
    if (allTop && hold) return { kg, text: `上次（${label(last.date)}）每組都做到上限，不過今天${hold}，維持 ${kg} 公斤。` };
    if (allTop && prev && topOf(prev)) return { kg: kg + step, text: `連續兩次（${label(prev.date)}、${label(last.date)}）每組都做到 ${hi} 下、還留 ${target} 下以上：這次試 ${kg + step} 公斤，次數回到 ${lo} 下。` };
    if (allTop) return { kg, text: `上次（${label(last.date)}）每組都做到 ${hi} 下：這次同樣 ${kg} 公斤再做到一次，就可以加重。` };
    if (under) return { kg, text: `上次（${label(last.date)}）有組數低於 ${lo} 下或太接近力竭：維持 ${kg} 公斤，先把每組做滿。` };
    return { kg, text: `上次（${label(last.date)}）${kg} 公斤：維持重量，把次數往 ${hi} 下推。` };
  }

  return { painWord, iso, parse, today, addDays, weekday, weekStart, diffDays, label, WD, num, mean, sd, defaultProfile, normalizeProfile, blankDay, wellnessScore, maxPain, baseline, rolling, assess, inExam, nextCompetition, dayTypeFor, suggestPhase, planFor, phaseWeek, isDeload, CLASSES, sessionLoad, contactsOf, sprintMetres, lastFastSprint, weekSummary, e1rm, bestE1rm, lastLogged, suggestLoad, gymInfo, gymLast, gymHas, gymCands, gymTemplate, repRange, restSeconds };
})();
if (typeof module !== 'undefined') module.exports = TR;
