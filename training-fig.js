'use strict';
// Flat figures for the exercise teaching: one or two poses per exercise (start, end), seen from the side.
// A pose is a few numbers: where the ankles and hands are, and how far the trunk leans. Knees and
// elbows are worked out from those (two-link limbs), so a new figure is a couple of lines in FIGS.
//
// Pose fields
//   t      trunk lean in degrees from upright, positive toward the way the figure faces (right)
//   hd     head tilt on top of t
//   l, r   near and far leg: [ankle x, ankle y, foot angle] measured from the hip (y is down);
//          foot angle 90 = flat, pointing forward; smaller = heel raised. r defaults to l.
//   a, b   near and far arm: [hand x, hand y, bend] from the shoulder; bend 1 puts the elbow on the
//          forward side (default -1). ['@l.knee', dx, dy] aims at a joint instead. b defaults to a.
//   x      where the near ankle stands (default 62); lift = height of the feet above the ground;
//          on: 'toe' stands on the near toe; hip: [x, y] places the hip directly (seated, lying).
//   pr     props drawn with this pose; the figure's own pr are drawn with both poses.
// Look at them all: /training/setup/圖示檢查.html on the local server.

const FIG = (() => {
  const L = { thigh: 25, shin: 24, foot: 11, heel: 3.5, torso: 29, neck: 4.5, head: 7.5, upper: 17, fore: 16 };
  const W = 150, H = 134, G = 122, SOLE = 2.5, GAP = 16;
  const rad = (d) => d * Math.PI / 180;
  const dir = (deg) => [Math.sin(rad(deg)), Math.cos(rad(deg))]; // 0 = down, 90 = forward
  const add = (p, v, k = 1) => [p[0] + v[0] * k, p[1] + v[1] * k];

  function limb(p, target, l1, l2, bend) {
    let dx = target[0], dy = target[1], D = Math.hypot(dx, dy);
    const max = l1 + l2 - 0.02, min = Math.abs(l1 - l2) + 0.5;
    if (D < 1e-6) { dx = 0; dy = min; D = min; }
    const k = D > max ? max / D : D < min ? min / D : 1;
    dx *= k; dy *= k; D *= k;
    const phi = Math.atan2(dx, dy);
    const alpha = Math.acos(Math.max(-1, Math.min(1, (l1 * l1 + D * D - l2 * l2) / (2 * l1 * D))));
    const a1 = phi + bend * alpha;
    return { mid: [p[0] + Math.sin(a1) * l1, p[1] + Math.cos(a1) * l1], end: [p[0] + dx, p[1] + dy] };
  }

  const at = (J, name) => ({ a: J.a.hand, b: J.b.hand, sh: J.sh, hip: J.hip, head: J.head, 'a.el': J.a.el, 'b.el': J.b.el, 'l.knee': J.l.knee, 'l.ank': J.l.ank, 'l.toe': J.l.toe, 'r.knee': J.r.knee, 'r.ank': J.r.ank, 'r.toe': J.r.toe })[name];

  // Joint positions of a pose inside one panel.
  function solve(p) {
    const t = p.t || 0;
    const J = { hip: [0, 0] };
    J.sh = [Math.sin(rad(t)) * L.torso, -Math.cos(rad(t)) * L.torso];
    const hd = t + (p.hd || 0);
    J.head = [J.sh[0] + Math.sin(rad(hd)) * (L.neck + L.head), J.sh[1] - Math.cos(rad(hd)) * (L.neck + L.head)];
    const leg = (s) => { const k = limb(J.hip, s, L.thigh, L.shin, s[3] || 1); const fa = s[2] === undefined ? 90 : s[2]; return { knee: k.mid, ank: k.end, toe: add(k.end, dir(fa), L.foot), heel: add(k.end, dir(fa + 180), L.heel) }; };
    J.l = leg(p.l || [0, 48]); J.r = leg(p.r || p.l || [0, 48]);
    const arm = (s) => {
      let tg = s, bend = s[2] || -1;
      if (typeof s[0] === 'string') { const q = at(J, s[0].slice(1)); tg = [q[0] - J.sh[0] + (s[1] || 0), q[1] - J.sh[1] + (s[2] || 0)]; bend = s[3] || -1; }
      const k = limb(J.sh, tg, L.upper, L.fore, bend); return { el: k.mid, hand: k.end };
    };
    J.a = { el: J.sh, hand: J.sh }; J.b = J.a; // so an arm can aim at a leg joint
    J.a = arm(p.a || [2, 32]); J.b = arm(p.b || p.a || [2, 32]);
    let ox, oy;
    if (p.hip) { ox = p.hip[0]; oy = p.hip[1]; }
    else {
      const pts = p.on === 'toe' ? [J.l.toe] : [J.l.toe, J.l.heel, J.r.toe, J.r.heel];
      oy = G - SOLE - (p.lift || 0) - Math.max(...pts.map((q) => q[1]));
      ox = (p.x === undefined ? 62 : p.x) - J.l.ank[0];
    }
    const mv = (q) => [q[0] + ox, q[1] + oy];
    const out = { hip: mv(J.hip), sh: mv(J.sh), head: mv(J.head) };
    for (const k of ['l', 'r']) out[k] = { knee: mv(J[k].knee), ank: mv(J[k].ank), toe: mv(J[k].toe), heel: mv(J[k].heel) };
    for (const k of ['a', 'b']) out[k] = { el: mv(J[k].el), hand: mv(J[k].hand) };
    return out;
  }

  // ---------- drawing ----------
  const NS = 'http://www.w3.org/2000/svg';
  const n2 = (v) => Math.round(v * 10) / 10;
  const mk = (tag, attrs) => { const n = document.createElementNS(NS, tag); for (const k in attrs) n.setAttribute(k, attrs[k]); return n; };
  const seg = (g, cls, p, q, w) => g.appendChild(mk('line', { class: cls, x1: n2(p[0]), y1: n2(p[1]), x2: n2(q[0]), y2: n2(q[1]), 'stroke-width': w, 'stroke-linecap': 'round' }));

  function body(g, J) {
    const far = (p, q, w) => seg(g, 'fg-far', p, q, w);
    far(J.sh, J.b.el, 6); far(J.b.el, J.b.hand, 5.2);
    far(J.hip, J.r.knee, 8.5); far(J.r.knee, J.r.ank, 7); far(J.r.heel, J.r.toe, 5);
    seg(g, 'fg-near', J.hip, J.sh, 12.5);
    seg(g, 'fg-near', J.sh, J.head, 5.5);
    g.appendChild(mk('circle', { class: 'fg-head', cx: n2(J.head[0]), cy: n2(J.head[1]), r: L.head }));
    const near = (p, q, w) => { seg(g, 'fg-cut', p, q, w + 3); seg(g, 'fg-near', p, q, w); };
    near(J.hip, J.l.knee, 9); near(J.l.knee, J.l.ank, 7.5); near(J.l.heel, J.l.toe, 5.2);
    near(J.sh, J.a.el, 6.5); near(J.a.el, J.a.hand, 5.6);
  }

  // props behind the figure
  const BACK = {
    box: (g, J, x, w, h) => g.appendChild(mk('rect', { class: 'fg-fill', x, y: G - h, width: w, height: h, rx: 1.5 })),
    bench: (g, J, x, w, h) => { g.appendChild(mk('rect', { class: 'fg-fill', x, y: G - h, width: w, height: 5, rx: 2.5 })); seg(g, 'fg-prop', [x + 7, G - h + 5], [x + 7, G], 2); seg(g, 'fg-prop', [x + w - 7, G - h + 5], [x + w - 7, G], 2); },
    hurdle: (g, J, x, h) => { seg(g, 'fg-prop', [x, G], [x, G - h], 2.2); seg(g, 'fg-prop', [x - 5, G], [x + 5, G], 2.2); },
    mark: (g, J, x) => seg(g, 'fg-mark', [x, G - 1], [x, G + 4], 3),
    wall: (g, J, x) => seg(g, 'fg-prop', [x, 12], [x, G], 3),
    line: (g, J, x1, y1, x2, y2, w) => seg(g, 'fg-prop', [x1, y1], [x2, y2], w || 2),
    rect: (g, J, x, y, w, h, r) => g.appendChild(mk('rect', { class: 'fg-fill', x, y, width: w, height: h, rx: r || 1.5 })),
    circle: (g, J, x, y, r) => g.appendChild(mk('circle', { class: 'fg-fill', cx: x, cy: y, r })),
    cable: (g, J, name, x, y) => { const p = at(J, name); seg(g, 'fg-prop', p, [x, y], 1.3); },
    link: (g, J, name, x, y) => { const p = at(J, name); seg(g, 'fg-prop', p, [x, y], 2.4); g.appendChild(mk('circle', { class: 'fg-fill', cx: x, cy: y, r: 2.5 })); },
    vbar: (g, J, name, dx, y1, y2) => { const p = at(J, name); seg(g, 'fg-prop', [p[0] + dx, p[1] + y1], [p[0] + dx, p[1] + y2], 3.5); },
  };
  // props in front (in the hands, on the legs) and the motion arrow
  const FRONT = {
    db: (g, J, name, o, dx, dy) => {
      const p = add(at(J, name), [dx || 0, dy || 0]), v = o === 'v' ? [0, 1] : [1, 0], u = [v[1], v[0]];
      seg(g, 'fg-prop', add(p, v, -6), add(p, v, 6), 2.6);
      for (const s of [-1, 1]) { const c = add(p, v, s * 6); g.appendChild(mk('line', { class: 'fg-prop', x1: n2(c[0] - u[0] * 4.2), y1: n2(c[1] - u[1] * 4.2), x2: n2(c[0] + u[0] * 4.2), y2: n2(c[1] + u[1] * 4.2), 'stroke-width': 4, 'stroke-linecap': 'round' })); }
    },
    plate: (g, J, name, r, dx, dy) => { const p = add(at(J, name), [dx || 0, dy || 0]); g.appendChild(mk('circle', { class: 'fg-fill', cx: n2(p[0]), cy: n2(p[1]), r })); g.appendChild(mk('circle', { class: 'fg-dot', cx: n2(p[0]), cy: n2(p[1]), r: 2 })); },
    pad: (g, J, name, dx, dy, r) => { const p = add(at(J, name), [dx || 0, dy || 0]); g.appendChild(mk('circle', { class: 'fg-solid', cx: n2(p[0]), cy: n2(p[1]), r: r || 4 })); },
    handle: (g, J, name, o) => { const p = at(J, name), v = o === 'v' ? [0, 1] : [1, 0]; seg(g, 'fg-prop', add(p, v, -5), add(p, v, 5), 3); },
    arrow: (g, J, x1, y1, x2, y2, bend) => {
      const mx = (x1 + x2) / 2, my = (y1 + y2) / 2, len = Math.hypot(x2 - x1, y2 - y1) || 1;
      const nx = -(y2 - y1) / len, ny = (x2 - x1) / len, b = bend || 0;
      const cx = mx + nx * b * 2, cy = my + ny * b * 2;
      g.appendChild(mk('path', { class: 'fg-arrow', d: `M${x1},${y1}Q${n2(cx)},${n2(cy)} ${x2},${y2}`, 'stroke-width': 2.2, 'stroke-linecap': 'round' }));
      const ang = Math.atan2(y2 - cy, x2 - cx), hx = Math.cos(ang), hy = Math.sin(ang);
      const tip = [x2 + hx * 3.5, y2 + hy * 3.5], lft = [x2 - hy * 4, y2 + hx * 4], rgt = [x2 + hy * 4, y2 - hx * 4];
      g.appendChild(mk('path', { class: 'fg-arrow-h', d: `M${n2(tip[0])},${n2(tip[1])}L${n2(lft[0])},${n2(lft[1])}L${n2(rgt[0])},${n2(rgt[1])}Z` }));
    },
  };

  function panel(svg, x0, fig, pose) {
    const g = mk('g', { transform: `translate(${x0},0)` });
    seg(g, 'fg-ground', [4, G], [W - 4, G], 1.5);
    const s = fig.s || 1;
    const inner = s === 1 ? g : g.appendChild(mk('g', { transform: `translate(${W / 2},${G}) scale(${s}) translate(${-W / 2},${-G})` }));
    const J = solve(pose);
    const props = [...(fig.pr || []), ...(pose.pr || [])];
    for (const p of props) if (BACK[p[0]]) BACK[p[0]](inner, J, ...p.slice(1));
    body(inner, J);
    for (const p of props) if (FRONT[p[0]]) FRONT[p[0]](inner, J, ...p.slice(1));
    svg.appendChild(g);
  }

  // The figure of an exercise as an element, or null when it has none.
  function render(id) {
    const fig = FIGS[id];
    if (!fig) return null;
    const two = !!fig.b;
    const box = document.createElement('div'); box.className = 'fig' + (two ? '' : ' one');
    const svg = mk('svg', { viewBox: `0 0 ${two ? W * 2 + GAP : W} ${H}`, role: 'img', 'aria-label': (fig.cap || []).join('，') });
    panel(svg, 0, fig, fig.a);
    if (two) panel(svg, W + GAP, fig, fig.b);
    box.appendChild(svg);
    const caps = document.createElement('div'); caps.className = 'fig-cap';
    (fig.cap || []).slice(0, two ? 2 : 1).forEach((t, i) => { const c = document.createElement('div'); if (two) { const k = document.createElement('b'); k.textContent = String(i + 1); c.appendChild(k); } c.appendChild(document.createTextNode(t)); caps.appendChild(c); });
    box.appendChild(caps);
    return box;
  }

  // ---------- the figures ----------
  const crouch = { t: 38, l: [9, 34], a: [-16, 22] }; // quarter squat, arms swung back
  const sit = [24, 29.5]; // lower leg of someone sitting on a machine seat
  const FIGS = {
    pogo: {
      a: { x: 72, l: [0, 47, 70], a: [5, 18] },
      b: { x: 72, l: [0, 48, 35], a: [5, 16], lift: 13, pr: [['arrow', 100, 110, 100, 88]] },
      cap: ['前腳掌碰地，膝幾乎不彎', '馬上彈起來'],
    },
    lineHop: {
      pr: [['mark', 75]],
      a: { x: 50, l: [0, 47, 70], a: [5, 18] },
      b: { x: 92, l: [0, 48, 35], a: [5, 16], lift: 8, pr: [['arrow', 58, 106, 84, 106, -5]] },
      cap: ['站在線的一邊', '小跳過線，碰地就跳回來'],
    },
    boxJump: {
      pr: [['box', 92, 50, 30]],
      a: Object.assign({ x: 40 }, crouch),
      b: { x: 110, t: 22, l: [9, 34], a: [15, 16], lift: 30, pr: [['arrow', 56, 66, 92, 54, -7]] },
      cap: ['下蹲，手往後擺', '輕輕落在箱上，再走下來'],
    },
    cmj: {
      s: 0.82,
      a: Object.assign({ x: 72 }, crouch),
      b: { x: 72, l: [0, 48, 35], a: [4, -32], lift: 24, pr: [['arrow', 104, 108, 104, 80]] },
      cap: ['快速下蹲', '全力往上跳，身體伸直'],
    },
    hurdleHop: {
      a: { x: 66, t: 4, l: [12, 30], a: [9, 14], lift: 24, pr: [['hurdle', 76, 17], ['hurdle', 130, 17]] },
      b: { x: 92, t: 2, l: [0, 47, 68], a: [-4, 22], pr: [['hurdle', 52, 17], ['hurdle', 126, 17], ['arrow', 104, 94, 122, 86, -4]] },
      cap: ['雙腳一起過欄', '碰地立刻跳下一個'],
    },
    hopStick: {
      a: { x: 46, t: 6, l: [2, 46], r: [-9, 30, 30], a: [6, 18] },
      b: { x: 100, t: 16, l: [9, 39], r: [-10, 26, 30], a: [12, 14], pr: [['arrow', 40, 100, 76, 100, -6]] },
      cap: ['單腳站，往前小跳一下', '同一腳落地，停 3 秒不動'],
    },
    jumpSquat: {
      s: 0.84,
      a: { x: 72, t: 30, l: [9, 36], a: [-6, 32], pr: [['db', 'a', 'h']] },
      b: { x: 72, l: [0, 48, 35], a: [2, 32], lift: 20, pr: [['db', 'a', 'h'], ['arrow', 106, 108, 106, 82]] },
      cap: ['啞鈴垂在兩側，蹲到四分之一', '全力往上跳，落地輕輕接住'],
    },
    trapJump: {
      s: 0.84,
      a: { x: 72, t: 34, hd: -20, l: [8, 37], a: [-5, 33], pr: [['plate', 'a', 10, 0, 1]] },
      b: { x: 72, l: [0, 48, 35], a: [2, 32], lift: 16, pr: [['plate', 'a', 10, 0, 1], ['arrow', 108, 108, 108, 82]] },
      cap: ['握把手，蹲到四分之一', '全力往上跳，落地屈膝接住'],
    },
    dbCurl: {
      a: { x: 70, l: [0, 48], a: [3, 32], pr: [['db', 'a', 'h']] },
      b: { x: 70, l: [0, 48], a: [11, 3], pr: [['db', 'a', 'h'], ['arrow', 104, 78, 104, 56, 6]] },
      cap: ['手臂垂直，手肘貼著身體', '只彎手肘，把啞鈴舉到肩膀前'],
    },
    dbTriExt: {
      a: { x: 70, l: [0, 48], a: [-4, -6], pr: [['db', 'a', 'v']] },
      b: { x: 70, l: [0, 48], a: [1, -32.5], pr: [['db', 'a', 'v'], ['arrow', 102, 44, 102, 22]] },
      cap: ['手肘朝天花板，啞鈴放到頭後', '只伸直手肘，把啞鈴推回頭頂'],
    },
    hangKnee: {
      pr: [['line', 48, 4, 96, 4, 3]],
      a: { hip: [72, 66], l: [0, 48, 60], a: [0, -33] },
      b: { hip: [72, 66], t: -6, l: [20, 2, 60], a: [3, -33], pr: [['arrow', 112, 84, 112, 62]] },
      cap: ['吊在單槓上，肩膀往下壓', '膝蓋往胸口抬，停 1 秒，慢慢放'],
    },
    slj: {
      a: Object.assign({ x: 44, pr: [['mark', 58]] }, crouch),
      b: { x: 96, t: 18, l: [20, 34, 60], a: [22, -14], lift: 20, pr: [['mark', 18], ['arrow', 28, 96, 70, 84, -8]] },
      cap: ['腳尖對齊線，下蹲、手往後擺', '全力往前跳，落地停住'],
    },
    goblet: {
      a: { x: 70, t: 2, l: [0, 48], a: [12, 5], pr: [['db', 'a', 'v']] },
      b: { x: 70, t: 30, l: [13, 25], a: [10, 8], pr: [['db', 'a', 'v'], ['arrow', 118, 76, 118, 100]] },
      cap: ['啞鈴捧在胸前，站直', '蹲到大腿水平，再推地站起'],
    },
    backSquat: {
      a: { x: 70, t: 4, l: [0, 48], a: [-3, 2, 1], pr: [['plate', 'sh', 9, -4, -1]] },
      b: { x: 70, t: 32, l: [13, 25], a: [-3, 2, 1], pr: [['plate', 'sh', 9, -4, -1], ['arrow', 118, 76, 118, 100]] },
      cap: ['槓在上背，站直', '蹲到大腿水平，再站起'],
    },
    legPress: {
      pr: [['line', 34, 100, 60, 100, 5], ['line', 30, 97, 9, 70, 5], ['line', 40, 103, 40, G, 3]],
      a: { hip: [44, 93], t: -38, hd: 22, l: [26, -6, 180], a: [10, 24], pr: [['vbar', 'l.ank', 5, -20, 10]] },
      b: { hip: [44, 93], t: -38, hd: 22, l: [44, -8, 180], a: [10, 24], pr: [['vbar', 'l.ank', 5, -20, 10], ['arrow', 104, 60, 126, 60]] },
      cap: ['膝蓋彎到約 90 度', '整個腳掌把踏板推走，膝不鎖死'],
    },
    rdl: {
      a: { x: 70, t: 3, l: [0, 48], a: [3, 32], pr: [['db', 'a', 'h']] },
      b: { x: 76, t: 70, hd: -28, l: [10, 45], a: [-9, 32], pr: [['db', 'a', 'h'], ['arrow', 52, 62, 34, 62]] },
      cap: ['站直，啞鈴貼著大腿', '屁股往後推，背打平，啞鈴滑到膝下'],
    },
    legCurl: {
      pr: [['line', 42, 97, 76, 97, 5], ['line', 39, 94, 30, 58, 5], ['rect', 64, 78, 13, 4, 2], ['line', 56, 100, 56, G, 3]],
      a: { hip: [50, 88], t: -14, hd: 8, l: [47, 8, 100], a: [9, 25], pr: [['pad', 'l.ank', -1, 7.5, 4]] },
      b: { hip: [50, 88], t: -14, hd: 8, l: [20, 23, 60], a: [9, 25], pr: [['pad', 'l.ank', -7.5, 2, 4], ['arrow', 100, 106, 82, 116, 5]] },
      cap: ['腿伸直，滾筒在腳踝後面', '腳跟往屁股勾到底，再慢慢放回'],
    },
    splitSquat: {
      a: { x: 86, t: 3, l: [16, 47], r: [-20, 40.5, 55], a: [2, 32], pr: [['db', 'a', 'h']] },
      b: { x: 86, t: 5, l: [16, 30], r: [-20, 21.6, 40], a: [2, 32], pr: [['db', 'a', 'h'], ['arrow', 124, 76, 124, 100]] },
      cap: ['一腳前一腳後，上身直立', '直直往下，後膝離地一個拳頭'],
    },
    stepUp: {
      s: 0.8,
      pr: [['box', 72, 42, 26]],
      a: { x: 84, t: 12, l: [16, 22], r: [-4, 48], a: [2, 32] },
      b: { x: 84, t: 2, l: [0, 48], r: [14, 26, 60], a: [2, 32], lift: 26, pr: [['arrow', 124, 70, 124, 46]] },
      cap: ['整個腳掌踩上箱', '箱上的腳推起站直，地上的腳不蹬'],
    },
    rfess: {
      pr: [['bench', 20, 40, 25]],
      a: { x: 92, t: 3, l: [14, 47.5], r: [-30, 22.5, -70], a: [2, 32], pr: [['db', 'a', 'h']] },
      b: { x: 92, t: 6, l: [14, 30], r: [-30, 5, -70], a: [2, 32], pr: [['db', 'a', 'h'], ['arrow', 126, 76, 126, 100]] },
      cap: ['後腳腳背放椅子上，前腳站遠一點', '直直往下，後膝接近地面'],
    },
    gluteBridge: {
      a: { hip: [78, 114], t: -90, l: [22, 5.5], a: [33, 2, 1] },
      b: { hip: [80, 98], t: -123.5, hd: 33.5, l: [24, 21.5], a: [32.5, 4, 1], pr: [['arrow', 118, 108, 118, 88]] },
      cap: ['仰躺，腳掌踩地', '腳跟推地，把髖抬到身體一條直線'],
    },
    trapDl: {
      a: { x: 72, t: 50, hd: -32, l: [9, 24], a: [-5, 33], pr: [['plate', 'a', 12, 0, 1]] },
      b: { x: 66, l: [0, 48], a: [2, 32], pr: [['plate', 'a', 12, 0, 1], ['arrow', 104, 100, 104, 74]] },
      cap: ['蹲下握把手，背打平', '把地板推開，站直'],
    },
    backExt: {
      pr: [['line', 58, 96, 76, 78, 6], ['line', 70, 90, 88, G, 2.5], ['line', 34, 114, 46, 104, 3]],
      a: { hip: [72, 74], t: 132, hd: -30, l: [-33.2, 36.2, 100], a: [5, 10], pr: [['pad', 'l.ank', -5, -5, 3.5]] },
      b: { hip: [72, 74], t: 42, l: [-33.2, 36.2, 100], a: [5, 10], pr: [['pad', 'l.ank', -5, -5, 3.5], ['arrow', 124, 76, 112, 48, 4]] },
      cap: ['上身從髖往下彎', '用屁股把身體拉成一直線'],
    },
    hipThrust: {
      pr: [['bench', 14, 40, 25]],
      a: { hip: [72, 110], t: -62, hd: 40, l: [25, 9.5], a: ['@hip', 4, -8], pr: [['db', 'hip', 'h', 4, -9]] },
      b: { hip: [74, 97], t: -86, hd: 50, l: [24, 22.5], a: ['@hip', 4, -8], pr: [['db', 'hip', 'h', 4, -9], ['arrow', 118, 104, 118, 84]] },
      cap: ['上背靠椅子，屁股放低', '腳跟推地，把髖抬到身體一直線'],
    },
    dbBench: {
      pr: [['bench', 26, 76, 25]],
      a: { hip: [86, 92], t: -90, l: [22, 27.5], a: [6, 0], pr: [['db', 'a', 'h']] },
      b: { hip: [86, 92], t: -90, l: [22, 27.5], a: [0, -33], pr: [['db', 'a', 'h'], ['arrow', 78, 78, 78, 56]] },
      cap: ['手肘在身體兩側，略低於椅面', '推到手臂伸直，在胸口正上方'],
    },
    chestPress: {
      pr: [['line', 38, 97, 62, 97, 5], ['line', 35, 95, 32, 56, 5], ['line', 50, 100, 50, G, 3]],
      a: { hip: [46, 90], t: -6, l: sit, a: [2, 8], pr: [['handle', 'a', 'v'], ['link', 'a', 84, 26]] },
      b: { hip: [46, 90], t: -6, l: sit, a: [32, 5], pr: [['handle', 'a', 'v'], ['link', 'a', 84, 26], ['arrow', 92, 78, 114, 78]] },
      cap: ['把手在胸口兩側', '往前推到手臂快直，再慢慢收回'],
    },
    pushUp: {
      a: { hip: [69, 96.3], t: 74.4, l: [-47.2, 13.2, 20], a: [0, 31] },
      b: { hip: [71, 108.2], t: 88.5, l: [-49, 1.3, 20], a: [-3, 12.1], pr: [['arrow', 126, 96, 126, 112]] },
      cap: ['手撐在胸口兩側，身體一直線', '胸口離地一個拳頭，再推起來'],
    },
    dbRow: {
      pr: [['bench', 44, 64, 25]],
      a: { hip: [64, 73.5], t: 85, hd: -25, l: [-3, 46], r: [-16, 20, -90], a: [0, 32.5], b: [0, 25], pr: [['db', 'a', 'h']] },
      b: { hip: [64, 73.5], t: 85, hd: -25, l: [-3, 46], r: [-16, 20, -90], a: [-8.5, 1.3], b: [0, 25], pr: [['db', 'a', 'h'], ['arrow', 122, 104, 122, 84]] },
      cap: ['背打平，手臂垂直', '手肘往後上方拉，啞鈴到腰旁'],
    },
    seatedRow: {
      pr: [['line', 34, 97, 58, 97, 5], ['line', 46, 100, 46, G, 3], ['line', 82, 118, 90, 98, 3], ['rect', 132, 48, 11, 74, 2]],
      a: { hip: [42, 90], t: 6, l: [34, 20, 150], a: [30, 8], pr: [['handle', 'a', 'v'], ['cable', 'a', 132, 69]] },
      b: { hip: [42, 90], t: -4, l: [34, 20, 150], a: [3, 12], pr: [['handle', 'a', 'v'], ['cable', 'a', 132, 69], ['arrow', 92, 56, 68, 56]] },
      cap: ['手臂伸直握把手，坐直', '手肘貼著身體往後拉到肚子兩側'],
    },
    invRow: {
      pr: [['line', 102, 16, 102, G, 3], ['circle', 96, 64, 3.2]],
      a: { hip: [72.3, 103.3], t: 75, hd: -15, l: [-47.3, 12.7, 150], a: [-4.3, -31.8] },
      b: { hip: [63.6, 85.8], t: 52, hd: -15, l: [-38.6, 30.2, 150], a: [9.5, -3.9], pr: [['arrow', 128, 100, 128, 78]] },
      cap: ['掛在槓下，身體一直線', '把胸口拉向槓'],
    },
    dbPress: {
      a: { x: 70, l: [0, 48], a: [6, -4], pr: [['db', 'a', 'h']] },
      b: { x: 70, l: [0, 48], a: [1, -32.5], pr: [['db', 'a', 'h'], ['arrow', 102, 50, 102, 24]] },
      cap: ['啞鈴在肩膀兩側', '直直推到頭頂正上方'],
    },
    shoulderPress: {
      pr: [['line', 48, 97, 72, 97, 5], ['line', 45, 95, 43, 52, 5], ['line', 60, 100, 60, G, 3]],
      a: { hip: [56, 90], t: -3, l: sit, a: [6, -4], pr: [['handle', 'a', 'h']] },
      b: { hip: [56, 90], t: -3, l: sit, a: [2, -32], pr: [['handle', 'a', 'h'], ['arrow', 100, 50, 100, 24]] },
      cap: ['把手在肩膀的高度', '往上推到手臂快直'],
    },
    latPull: {
      pr: [['line', 52, 97, 76, 97, 5], ['line', 64, 100, 64, G, 3], ['rect', 70, 81, 14, 4, 2], ['line', 50, 5, 82, 5, 3]],
      a: { hip: [60, 90], t: -4, l: sit, a: [5, -32], pr: [['cable', 'a', 63, 5], ['pad', 'a', 0, 0, 2.8]] },
      b: { hip: [60, 90], t: -12, l: sit, a: [9, -1], pr: [['cable', 'a', 63, 5], ['pad', 'a', 0, 0, 2.8], ['arrow', 100, 30, 100, 56]] },
      cap: ['握槓比肩寬，手臂伸直', '把槓拉到鎖骨下方，手肘往地板'],
    },
    calfStraight: {
      pr: [['box', 64, 24, 6], ['wall', 101]],
      a: { x: 66, on: 'toe', lift: 6, t: 2, l: [0, 48, 108], r: [-9, 30, 30], a: [31, -4] },
      b: { x: 66, on: 'toe', lift: 6, t: 2, l: [0, 48, 55], r: [-9, 30, 30], a: [31, -4], pr: [['arrow', 36, 84, 36, 62]] },
      cap: ['腳跟往下放到小腿拉緊', '踮到最高停 1 秒，再慢慢放下'],
    },
    calfBent: {
      pr: [['bench', 26, 46, 25], ['box', 86, 16, 4]],
      a: { hip: [58, 92], t: 4, l: [26, 26, 105], a: ['@l.knee', 0, -15], pr: [['db', 'l.knee', 'v', 0, -10]] },
      b: { hip: [58, 92], t: 4, l: [25, 17.5, 55], a: ['@l.knee', 0, -15], pr: [['db', 'l.knee', 'v', 0, -10], ['arrow', 118, 104, 118, 86]] },
      cap: ['坐著，啞鈴壓在膝上，腳跟放低', '腳跟抬到最高停 1 秒，再慢慢放下'],
    },
    deadBug: {
      a: { hip: [80, 115], t: -90, l: [24, -25, 180], a: [0, -33] },
      b: { hip: [80, 115], t: -90, l: [47, -5, 150], r: [24, -25, 180], a: [0, -33], b: [-32, -6] },
      cap: ['仰躺，手指天花板，髖膝各 90 度', '對側的手和腳慢慢伸出去，腰不離地'],
    },
    proneRow: {
      a: { hip: [66, 116.5], t: 84, hd: -8, l: [-48.9, 1, -90], a: [32, -1, 1] },
      b: { hip: [66, 116.5], t: 82, hd: -8, l: [-48.9, 1, -90], a: [2, -4, 1], pr: [['arrow', 136, 100, 116, 100]] },
      cap: ['趴著，手臂往前伸、離地', '手肘往後拉到身體兩側，夾緊肩胛'],
    },
    plank: {
      a: { hip: [70.6, 105.5], t: 82.6, l: [-48.6, 6.3, 20], a: [16, 17] },
      cap: ['手肘在肩膀正下方，頭到腳跟一條直線'],
    },
    sidePlank: {
      a: { hip: [72, 108.2], t: 78.5, l: [-48, 9.8, 100], a: [14, 17], b: [-2, -33] },
      cap: ['手肘在肩膀正下方，髖抬高成一條直線'],
    },
  };
  FIGS.rope = FIGS.pogo;

  return { render, solve, FIGS, W, H, G };
})();
if (typeof module !== 'undefined') module.exports = FIG;
