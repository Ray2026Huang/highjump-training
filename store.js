'use strict';
// Where the tracker keeps its data. One interface, three back ends:
//   cloud  Supabase (config.js filled in): each athlete logs in; teammates share a team plan and
//          see each other's light, whether they trained and what they finished (table day_shares).
//   local  the project's own Node server (app/server.mjs), single user, no team.
//   demo   ?demo in the address: made-up teammates kept in memory, nothing is saved.
// The rest of the app only calls Store.*; see setup/schema.sql for the tables and who can read what.

const Store = (() => {
  const cfg = window.TRAINING_CONFIG || {};
  const isLocalHost = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
  // Two worlds (匯出規則.md): the local panel (version.js says 本機板) only ever uses the local server,
  // even if someone put keys in its config.js; an exported copy (numbered version) only ever uses the cloud.
  const isPanel = !/^\d/.test(String((window.TRAINING_VERSION || {}).v || ''));
  const mode = new URLSearchParams(location.search).has('demo') ? 'demo'
    : isPanel ? (isLocalHost ? 'local' : 'unset')
    : cfg.supabaseUrl && cfg.supabaseKey ? 'cloud' : 'unset';
  const S = { user: null, me: null, team: null };
  let sb = null;

  const fail = (error) => { if (error) throw new Error(error.message || String(error)); };
  const msg = (e) => {
    const m = String((e && e.message) || e || '');
    if (/Invalid login credentials/i.test(m)) return 'email 或密碼不對。';
    if (/already registered|already exists/i.test(m)) return '這個 email 已經註冊過，請直接登入。';
    if (/Password should be/i.test(m)) return '密碼至少要 6 個字元。';
    if (/Email not confirmed/i.test(m)) return '還沒有到信箱點確認信。';
    if (/rate limit/i.test(m)) return '嘗試太多次，請過幾分鐘再試。';
    if (/Failed to fetch|NetworkError/i.test(m)) return '連不上伺服器，請檢查網路。';
    return m || '發生錯誤';
  };

  // ---------- cloud ----------
  const cloud = {
    async init() {
      sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseKey, { auth: { persistSession: true, autoRefreshToken: true } });
      const { data } = await sb.auth.getSession();
      S.user = data.session ? data.session.user : null;
      // the saved login can outlive the account (e.g. deleted in Supabase): ask the server, and drop a login it no longer knows.
      // Offline or a network error keeps the login, so nobody is signed out on a bad connection.
      if (S.user) {
        const u = await sb.auth.getUser();
        if (u.error && [401, 403, 404].includes(u.error.status)) { await sb.auth.signOut({ scope: 'local' }); S.user = null; }
      }
      if (S.user) await cloud.refreshMe();
      return !!S.user;
    },
    async refreshMe() {
      const { data, error } = await sb.from('members').select('user_id, team_id, name').eq('user_id', S.user.id).maybeSingle();
      fail(error);
      S.me = data ? { id: data.user_id, name: data.name, teamId: data.team_id, email: S.user.email } : { id: S.user.id, name: '', teamId: null, email: S.user.email };
      S.team = null;
      if (S.me.teamId) {
        const t = await sb.from('teams').select('*').eq('id', S.me.teamId).maybeSingle();
        fail(t.error);
        S.team = t.data;
      }
    },
    async signIn(email, password) { const { data, error } = await sb.auth.signInWithPassword({ email, password }); fail(error); S.user = data.user; await cloud.refreshMe(); },
    async signUp(email, password) {
      const { data, error } = await sb.auth.signUp({ email, password });
      fail(error);
      if (!data.session) return { confirm: true }; // email confirmation is on in Supabase
      S.user = data.user; await cloud.refreshMe(); return { confirm: false };
    },
    async signOut() { await sb.auth.signOut(); S.user = S.me = S.team = null; },
    async setName(name) { fail((await sb.rpc('set_name', { p_name: name })).error); await cloud.refreshMe(); },
    async createTeam(name, plan) { fail((await sb.rpc('create_team', { p_name: name, p_plan: plan })).error); await cloud.refreshMe(); },
    async joinTeam(code) { fail((await sb.rpc('join_team', { p_code: code })).error); await cloud.refreshMe(); },
    async leaveTeam() { fail((await sb.rpc('leave_team')).error); await cloud.refreshMe(); },
    async loadMine() {
      const p = await sb.from('profiles').select('data').eq('user_id', S.me.id).maybeSingle();
      fail(p.error);
      const days = [];
      for (let from = 0; ; from += 1000) {
        const r = await sb.from('days').select('date, data').eq('user_id', S.me.id).order('date').range(from, from + 999);
        fail(r.error);
        for (const x of r.data) days.push(Object.assign({}, x.data, { date: x.date }));
        if (r.data.length < 1000) break;
      }
      return { profile: p.data ? p.data.data : null, days };
    },
    async saveProfile(profile) {
      const { error } = await sb.from('profiles').upsert({ user_id: S.me.id, data: profile, updated_at: new Date().toISOString() });
      fail(error);
    },
    async saveDay(date, day, share) {
      const now = new Date().toISOString();
      const a = await sb.from('days').upsert({ user_id: S.me.id, date, data: day, updated_at: now });
      fail(a.error);
      if (share) {
        const b = await sb.from('day_shares').upsert({ user_id: S.me.id, date, team_id: S.me.teamId, light: share.light, trained: share.trained, day_type: share.dayType, done: share.done, updated_at: now });
        fail(b.error);
      }
    },
    async saveTeamPlan(plan) {
      const { data, error } = await sb.from('teams').update({ plan, plan_updated_by: S.me.name, plan_updated_at: new Date().toISOString() }).eq('id', S.team.id).select().maybeSingle();
      fail(error);
      if (data) S.team = data;
    },
    async reloadTeam() { if (S.me && S.me.teamId) await cloud.refreshMe(); },
    async members() {
      if (!S.me.teamId) return [{ user_id: S.me.id, name: S.me.name }];
      const { data, error } = await sb.from('members').select('user_id, name, joined_at').eq('team_id', S.me.teamId).order('joined_at');
      fail(error);
      return data;
    },
    async shares(from, to) {
      if (!S.me.teamId) return [];
      const { data, error } = await sb.from('day_shares').select('user_id, date, light, trained, day_type, done').eq('team_id', S.me.teamId).gte('date', from).lte('date', to);
      fail(error);
      return data;
    },
  };

  // ---------- local Node server ----------
  const local = {
    async init() { S.user = { id: 'local' }; S.me = { id: 'local', name: '我', teamId: null, email: '' }; return true; },
    async loadMine() { const r = await fetch('/api/training'); if (!r.ok) throw new Error(r.status); return r.json(); },
    async saveProfile(profile) { const r = await fetch('/api/training/profile', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(profile) }); if (!r.ok) throw new Error(r.status); },
    async saveDay(date, day) { const r = await fetch('/api/training/day?date=' + date, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(day) }); if (!r.ok) throw new Error(r.status); },
    async members() { return [{ user_id: 'local', name: '我' }]; },
    async shares() { return []; },
  };

  // ---------- demo: made-up teammates, nothing saved ----------
  const demo = (() => {
    const TEAM = { id: 't-demo', name: '示範隊', code: 'DEMO42', plan: {}, plan_updated_by: '小林', plan_updated_at: new Date(Date.now() - 2 * 864e5).toISOString() };
    const PEOPLE = [['u-me', '我'], ['u-a', '小林'], ['u-b', '阿哲'], ['u-c', 'Mina'], ['u-d', '宇恩']];
    const shares = [];
    const mineDays = {};
    let seeded = false;
    function seed() {
      if (seeded) return; seeded = true;
      const iso = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
      const types = ['team', 'strA', 'light', 'team', 'strB', 'runC', 'rest']; // Monday first
      let r = 7;
      const rnd = () => (r = (r * 9301 + 49297) % 233280) / 233280;
      const names = { team: ['全隊共練'], strA: ['後蹲舉', '羅馬尼亞硬舉', '單腳跳箱'], strB: ['臥推', '保加利亞分腿蹲', '跨步跳'], tech: ['弧線助跑', '短助跑起跳', '剪式過竿'], runC: ['加速跑', '飛行衝刺'], light: ['活動度', '核心'] };
      for (const [id] of PEOPLE.slice(1)) for (let i = -20; i <= 0; i++) {
        const d = new Date(); d.setDate(d.getDate() + i);
        if (rnd() < 0.15) continue;
        const t = types[(d.getDay() + 6) % 7];
        const trained = t !== 'rest' && rnd() < 0.85;
        const x = rnd();
        shares.push({ user_id: id, date: iso(d), light: i > -14 && x < 0.1 ? 'red' : x < 0.3 ? 'yellow' : 'green', trained, day_type: t, done: { items: trained ? names[t] || [] : [], routine: Math.floor(rnd() * 6), of: 5 } });
      }
    }
    return {
      async init() { seed(); S.user = { id: 'u-me' }; S.me = { id: 'u-me', name: '我', teamId: TEAM.id, email: 'demo@example.com' }; S.team = TEAM; return true; },
      async loadMine() { return { profile: null, days: Object.values(mineDays) }; },
      async saveProfile() {},
      async saveDay(date, day, share) {
        mineDays[date] = JSON.parse(JSON.stringify(day));
        const i = shares.findIndex((s) => s.user_id === 'u-me' && s.date === date);
        if (share) { const row = { user_id: 'u-me', date, light: share.light, trained: share.trained, day_type: share.dayType, done: share.done }; if (i >= 0) shares[i] = row; else shares.push(row); }
      },
      async saveTeamPlan(plan) { TEAM.plan = plan; TEAM.plan_updated_by = S.me.name; TEAM.plan_updated_at = new Date().toISOString(); },
      async reloadTeam() {},
      async setName(name) { S.me.name = name; PEOPLE[0][1] = name; },
      async createTeam(name, plan) { TEAM.name = name; TEAM.plan = plan; S.me.teamId = TEAM.id; S.team = TEAM; },
      async joinTeam() { S.me.teamId = TEAM.id; S.team = TEAM; },
      async leaveTeam() { S.me.teamId = null; S.team = null; },
      async signOut() { location.search = '?demo'; },
      async members() { return S.me.teamId ? PEOPLE.map(([user_id, name]) => ({ user_id, name })) : [{ user_id: 'u-me', name: S.me.name }]; },
      async shares(from, to) { return S.me.teamId ? shares.filter((s) => s.date >= from && s.date <= to) : []; },
    };
  })();

  const impl = { cloud, local, demo }[mode] || null;
  const call = (name) => async (...args) => { if (!impl || !impl[name]) throw new Error('這個模式不支援'); return impl[name](...args); };
  return {
    mode,
    isPanel,
    get me() { return S.me; },
    get team() { return S.team; },
    hasTeams: mode === 'cloud' || mode === 'demo',
    errorText: msg,
    init: call('init'), signIn: call('signIn'), signUp: call('signUp'), signOut: call('signOut'),
    setName: call('setName'), createTeam: call('createTeam'), joinTeam: call('joinTeam'), leaveTeam: call('leaveTeam'),
    loadMine: call('loadMine'), saveProfile: call('saveProfile'), saveDay: call('saveDay'), saveTeamPlan: call('saveTeamPlan'), reloadTeam: call('reloadTeam'),
    members: call('members'), shares: call('shares'),
  };
})();
