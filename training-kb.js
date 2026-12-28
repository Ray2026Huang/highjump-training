'use strict';
// Training tracker knowledge base: thresholds, check-in items, day types, phases, templates,
// daily routine, tests and the year plan. Exercises are in training-ex.js (TKB.exercises);
// the gym sessions (day type 'gym') are in training-gym.js.
// Sources: references/筆記_恢復與狀態監測.md, 筆記_重訓與增強式課表設計.md,
// 筆記_速度熱身與每日例行.md, 筆記_肌力與彈跳訓練.md. Thresholds marked 我訂的 there are
// conservative defaults, not research values; change log in references/知識庫更新紀錄.md.

const TKB = {
  version: 2,
  updated: '2026-12-27',

  // ---------- thresholds ----------
  rules: {
    baselineWindow: 28, // days looked back for the personal baseline
    baselineMin: 14, // check-ins needed before comparing with yourself
    minSd: 1.5, // floor for the total-score SD so one quiet fortnight does not make every dip a flag
    minSdItem: 0.5,
    zYellow: -1.0, // general signal
    zRed: -2.0, // strong signal (red only when two strong signals coincide)
    zItem: -1.5, // single item (only stress and soreness: the items with the best signal-to-noise)
    painYellow: 3, // 0-10, morning or after training
    painRed: 6, // 6+ (or 3-5 that did not settle by morning, or higher than the same day last week) is red for that site
    painDuringMax: 5, // pain-monitoring model: during activity stay at or under this, settled by next morning
    sleepShort: 6, // hours: general signal (Craven 2022 grouped ≤ 6 h)
    sleepRed: 4, // 我訂的
    sleepDropH: 1.5,
    sleepTarget: 8,
    sleepNote: '睡眠不足時跳躍、衝刺和動作學習都會變差；考試期間先保睡眠，訓練量往下調。',
    cmjMin: 4, // CMJ tests needed before comparing (3-jump mean each)
    cmjDropPct: 5, // general: below baseline by 1 SD and at least 5%
    cmjStrongPct: 10,
    rhrRise: 7,
    hrvBand: 0.5, // normal range = 60-day mean ± 0.5 SD of ln rMSSD, judged on the 7-day mean (≥ 3 readings); never red alone
    yellowVolume: 0.67,
    examVolume: 0.6,
    deloadVolume: 0.5,
    taperVolume: 0.5,
    taperDays: 12,
    deloadEvery: 4, // every 4th week of a phase
    e1rmMaxReps: 10,
    weekJumpRatio: 1.3, // this week's load vs the mean of the 3 weeks before (display only, never changes the light)
    weekJumpNote: '一次加太多比總量本身更值得注意。這個門檻是保守的提醒（我訂的），不是研究值；急慢性負荷比的門檻沒有可靠的依據，這裡不用。',
    p4WeekPerLeg: { gpp: 0, spp: 50, comp: 25, trans: 0 },
    plyoGrowthPct: 15,
    sprintGapDays: 10,
    massDropPct: 2, // unintended loss over four weeks (我訂的)
    fullJumpNote: '全力的全程助跑跳是最貴的訓練：常見的是每週 1 到 2 次、每次個位數到十幾跳。',
    taperNote: '開始減量：組數與著地次數減一半，重量不降；比賽前 4 天內不做大重量下肢，前 2 天不做北歐式與重的提踵。',
  },

  // ---------- morning check-in (1-5, 5 = best) ----------
  wellness: [
    { id: 'sleepQ', label: '睡眠品質', ask: '昨晚睡得好嗎', anchors: ['很差：幾乎沒睡或一直醒', '不好：睡得淺、醒來好幾次', '普通', '好', '很好：一覺到天亮、醒來有精神'] },
    { id: 'energy', label: '精神與疲勞', ask: '現在累不累', anchors: ['非常累，什麼都不想做', '比平常累', '普通', '有精神', '精神很好、想練'] },
    { id: 'soreness', label: '肌肉痠痛', ask: '全身肌肉的痠痛', anchors: ['痠到影響走路、上下樓', '很痠，動作會受影響', '有一點，不影響動作', '幾乎不痠', '完全不痠'] },
    { id: 'stress', label: '壓力', ask: '課業與生活的壓力', anchors: ['大到睡不好、無法專心', '明顯偏高', '普通', '輕鬆', '非常輕鬆'] },
    { id: 'mood', label: '心情', ask: '今天的心情', anchors: ['很差、煩躁', '不太好', '普通', '不錯', '很好'] },
  ],
  painSites: [
    { id: 'knee', label: '起跳腿膝前（膝蓋骨下緣）', short: '起跳膝前', tendon: true },
    { id: 'achilles', label: '跟腱', short: '跟腱', tendon: true },
    { id: 'ankle', label: '起跳腳腳踝與足弓', short: '起跳腳踝足' },
    { id: 'shin', label: '小腿前側（脛骨）', short: '脛前' },
    { id: 'hamstring', label: '大腿後側', short: '腿後' },
    { id: 'groin', label: '鼠蹊與大腿內側', short: '鼠蹊' },
    { id: 'back', label: '下背', short: '下背' },
    { id: 'other', label: '其他部位（寫在備註）', short: '其他' },
  ],
  optionalNote: '客觀數字都是選填。下蹲跳：每週一兩次、同一時段、熱身後跳 3 下取平均（手機 240 fps 側拍、用騰空時間算）。心率變異：起床上完廁所後，用同一個手機 app、同一個姿勢量 1 分鐘；單日起伏很大，工具只看七天平均。體重：起床、上完廁所、吃東西前量。',
  readyNote: '判定是依你自己的紀錄給的建議，不是醫療判斷。紅燈只由疼痛、生病、嚴重睡眠不足這類安全條件觸發；分數再差最多是黃燈。你的感覺只能往下調（覺得不對可以按「我覺得今天不對」），不能把紅燈改綠。',
  rpe: ['完全不累', '非常非常輕鬆', '輕鬆', '普通', '有點吃力', '吃力', '吃力', '很吃力', '很吃力', '非常吃力', '這輩子最累的一次'],

  changes: {
    green: ['照課表練。綠燈不是加量的許可：加量照計畫、一次只加一樣。'],
    building: ['照課表練，但保守：基準還沒建立，工具還看不出你「比平常差」。', '動作走樣、著地變重就停。'],
    yellow: ['課的種類和強度保留，量減少：彈跳著地與重量組數約少三分之一，每組至少留 3 下。', '拿掉深跳、單腳連續跳這類最高衝擊的動作；最高速改成短加速。', '全程助跑試跳最多一半，或全部改短助跑；不試新高度，技術走樣一次就停。', '不做新動作、不測驗、不加重量。'],
    red: ['今天改成恢復日：散步或輕鬆騎車、不痛的上半身與軀幹、活動度，早點睡。', '生病的紅燈：症狀消失後，先用黃燈的量回來一到兩次課。'],
    redPain: ['只停會讓那個部位痛的那一類動作（跳躍、彈跳、會痛的重量），其他照黃燈的量做。', '同一個部位連續 3 天紅燈，或骨頭上的點狀痛、一跳就痛，就找物理治療師或運動醫學科。'],
  },

  // ---------- plyometric intensity classes (counted separately, never added) ----------
  plyoClass: {
    p1: { name: '第 1 級（低）', short: '1 低', examples: '跳繩、pogo、原地踝跳、踩線跳', dose: '60 到 120 次；跳繩每 2 下算 1 次' },
    p2: { name: '第 2 級（中低）', short: '2 中低', examples: '下蹲跳、上箱跳（走下來）、立定跳遠、藥球後拋、單腳跳一下停住', dose: '20 到 50 次' },
    p3: { name: '第 3 級（中高）', short: '3 中高', examples: '低欄雙腳連續跳、立定三級跳、短距離跨步跳、單腳原地小跳', dose: '20 到 40 次' },
    p4: { name: '第 4 級（高）', short: '4 高', examples: '單腳往前連續跳、深跳、全力長距離跨步、短助跑起跳（pop-up）', dose: '每腳 10 到 30 次；深跳 15 次以內' },
  },
  p4Gate: [
    '第 1 到 3 級已經規律做 4 週以上，這段時間起跳腿的膝、跟腱、脛骨沒有疼痛。',
    '10 秒收腿跳的正面影片：膝不內夾、著地聲音小、沒有明顯停頓，缺點不超過 2 項。',
    '單腳跳一下停住每腳 5 次：骨盆不往側邊掉、膝對準第二根腳趾、不用另一腳點地。',
    '力量的粗略基準（我訂的，只是「不要太弱」）：後腳抬高分腿蹲兩手合計約體重四成，每邊 6 下還能多做 2 下；或六角槓硬舉 1.25 倍體重 5 下還能多做 2 下。沒達到就把第 4 級的量和高度再降低。',
  ],

  categories: [
    { id: 'warm', name: '熱身' },
    { id: 'speed', name: '速度與助跑' },
    { id: 'tech', name: '技術' },
    { id: 'plyo', name: '彈跳' },
    { id: 'lift', name: '肌力主項' },
    { id: 'single', name: '單腳肌力' },
    { id: 'upper', name: '上半身' },
    { id: 'prevent', name: '預防與肌腱' },
    { id: 'core', name: '軀幹' },
    { id: 'mob', name: '活動度與恢復' },
  ],

  // ---------- day types ----------
  dayTypes: [
    { id: 'team', name: '全隊共練', short: '全隊共練', weekly: true, hard: true, desc: '和隊上一起練，照教練當天的安排。系統不另外排課，練完回來打勾，填時間、整體有多累和試跳次數。' },
    { id: 'gym', name: '重訓（健身房）', short: '重訓', weekly: true, hard: true, desc: '在健身房練的全身重訓，A 和 B 輪流，不用跑道。選好場地後，一個動作一個動作照著做。' },
    { id: 'strA', name: '肌力 A＋速度＋彈跳', short: '肌力 A', weekly: true, hard: true, desc: '一週最重的一天：熱身 → 衝刺 → 彈跳 → 雙腳主項與後側。前一天不排技術課。' },
    { id: 'tech', name: '技術日（墊子）', short: '技術日', weekly: true, hard: true, desc: '過竿與起跳技術，加幾趟短加速。和肌力 A 隔 48 小時以上；固定機位拍每一跳。' },
    { id: 'strB', name: '肌力 B＋單腳＋彈跳', short: '肌力 B', weekly: true, hard: true, desc: '單腳與後側的力量、單腳彈跳。和技術日隔 24 小時以上。' },
    { id: 'runC', name: '助跑、速度＋輔助', short: '速度＋輔助', weekly: true, hard: false, desc: '助跑不起跳、弧線跑、最高速，加上小腿、足部、平衡、軀幹的輔助。也可以改成第二個墊子日。' },
    { id: 'light', name: '輕日', short: '輕日', weekly: true, hard: false, desc: '節奏跑、背弓活動度與輔助循環。今天的目標是恢復，不是累。' },
    { id: 'rest', name: '休息日', short: '休息', weekly: true, hard: false, desc: '不訓練。正常走路上課、做每天例行；腿很痠就輕鬆騎車或散步 15 到 20 分鐘。' },
    { id: 'recover', name: '恢復日', weekly: false, hard: false, desc: '判定紅燈時用：輕鬆活動、活動度、早點睡。' },
    { id: 'precomp', name: '比賽前一天', weekly: false, hard: false, desc: '兩種版本都試過再選：A 短預熱課（30 到 35 分鐘），或 B 只做每天例行加 10 分鐘慢跑。記下隔天比賽的感覺。' },
    { id: 'comp', name: '比賽日', weekly: false, hard: true, desc: '照比賽日的時間表：正餐在 4 小時前、提早 2 小時到場量助跑、等待超過 15 分鐘做 2 分鐘再熱身。' },
  ],

  // ---------- phases ----------
  phases: [
    { id: 'gpp', name: '一般準備期', weeks: '6 到 8 週', maxWeeks: 8, weeksOut: [24, 15], goal: '學動作、讓肌腱和結締組織適應、累積低強度彈跳。所有重量都留 3 下以上，不做到力竭。', lift: '主項 3 × 8–10，留 3 下', plyo: '第 1、2 級；第 4 級只有走步進入的短助跑起跳', speed: '加速短距離、節奏跑', tech: '短助跑為主，背弓分級', deload: '每 4 週減量一週：組數與著地次數減半、重量不變。考試週也當減量週。' },
    { id: 'spp', name: '專項準備期', weeks: '6 到 8 週', maxWeeks: 8, weeksOut: [15, 8], goal: '把重量往上帶（主項 4 到 6 下）、加入爆發力動作、彈跳升到第 3 級，最後兩三週少量第 4 級。', lift: '主項 3–5 × 4–6，留 2–3 下；加六角槓跳、跳躍聳肩', plyo: '第 3 級為主，後段少量第 4 級（要過門檻）', speed: '加速與最高速隔週輪流', tech: '短助跑過竿、pop-up', deload: '每 4 週減量一週；農曆新年可以當減量週。' },
    { id: 'comp', name: '比賽期', weeks: '7 到 8 週', maxWeeks: 10, weeksOut: [8, -1], goal: '保住重量、把量砍掉，讓跳躍品質最好。肌力每週 1 到 2 次，彈跳每週約 40 到 60 次。', lift: '主項 2–3 × 2–4，留 2–3 下', plyo: '每週 40 到 60 次，第 4 級每腳 10 到 25', speed: '少量、高品質', tech: '全程助跑逐步加入、過竿細節', deload: '每 3 週減量一次；主要比賽前 10 到 14 天開始減量。' },
    { id: 'trans', name: '過渡期', weeks: '1 到 3 週', maxWeeks: 3, goal: '季後休息：不排正式訓練，做其他運動、每天例行，讓身體和心理都恢復。', lift: '不排或很輕', plyo: '不做', speed: '不做', tech: '不做' },
  ],

  // ---------- templates: TKB.templates[phase][dayType] = blocks ----------
  // item: { ex, sets, reps, rir, rest, contacts (total for the session), meters, fullJumps, time, int, alt, note, keep }
  templates: {},
  year: {},
  routine: [],
  tests: [],
};

(() => {
  const W = (ex, extra) => Object.assign({ ex }, extra || {});
  const warmB = { name: '熱身', minutes: 25, items: [W('wuB'), W('prevSet', { time: '5 到 8 分鐘' })] };
  const warmA = { name: '熱身', minutes: 20, items: [W('wuA')] };
  const warmC = { name: '熱身', minutes: 15, items: [W('wuC')] };
  const cool = { name: '收操', minutes: 10, items: [W('cooldown')] };
  const lightDay = [
    warmC,
    { name: '節奏跑', minutes: 15, items: [W('tempo', { reps: '6–10 × 100 m', note: '或順時針弧線節奏跑 4 到 8 趟' })] },
    { name: '背弓與活動度', minutes: 15, items: [W('bridge', { time: '依目前的級別' }), W('tspine', { time: '6 個位置各 2 次' }), W('hipFlexor', { time: '每邊 30 秒 × 2' })] },
    { name: '輔助循環', minutes: 15, items: [W('balance', { sets: 2, reps: '30 秒／腳' }), W('tibRaise', { sets: 2, reps: '15' }), W('deadBug', { sets: 2, reps: '8／邊' })] },
  ];
  const recover = [
    { name: '輕鬆活動', minutes: 20, items: [W('easyCardio', { time: '15 到 20 分鐘' })] },
    { name: '活動度', minutes: 10, items: [W('hipFlexor', { time: '每邊 30 秒 × 2' }), W('tspine', { time: '6 個位置各 2 次' }), W('hip9090', { reps: '6 下' })] },
  ];
  const transDay = [
    { name: '自由活動', minutes: 30, note: '過渡期：打球、游泳、騎車都好，不排正式訓練。', items: [W('easyCardio', { time: '30 分鐘左右，想動就動' })] },
  ];

  TKB.templates = {
    gpp: {
      strA: [
        warmB,
        { name: '速度', minutes: 15, items: [W('acc', { sets: 4, reps: '20 m', rest: '2–3 分', meters: 80, int: 'high', note: '一般準備期用九成到九成五，最後一趟才全力' })] },
        { name: '彈跳', minutes: 12, items: [W('pogo', { sets: 3, reps: '15', contacts: 45, rest: '45 秒' }), W('ankleHop', { sets: 3, reps: '10', contacts: 30, rest: '45 秒' }), W('boxJump', { sets: 3, reps: '4', contacts: 12, rest: '90 秒', note: '低箱' })] },
        { name: '肌力', minutes: 35, items: [W('goblet', { sets: 3, reps: '8–10', rir: 3, rest: '2 分', note: '第 5 週起可換前蹲' }), W('rdl', { sets: 3, reps: '8', rir: 3, rest: '2 分', note: '啞鈴' }), W('calfStraight', { sets: 3, reps: '12–15', rir: 2, rest: '60 秒' }), W('copenhagen', { sets: 2, reps: '15–20 秒／邊', note: '短槓桿、等長' }), W('deadBug', { sets: 2, reps: '8／邊' })] },
        cool,
      ],
      tech: [
        warmA,
        { name: '短加速', minutes: 8, items: [W('acc', { sets: 3, reps: '20 m', meters: 60, rest: '2 分', int: 'high' }), W('runthru', { reps: '2–4 趟' })] },
        { name: '技術', minutes: 40, items: [W('popup', { sets: 1, reps: '0–6', contacts: 4, note: '走步進入為主' }), W('techSession', { fullJumps: 6, note: '短助跑為主；背弓還在分級的人，先在墊上和原地練姿勢', int: 'high' })] },
        cool,
      ],
      strB: [
        warmB,
        { name: '彈跳', minutes: 15, items: [W('rope', { sets: 3, reps: '30 秒', contacts: 60 }), W('slj', { sets: 4, reps: '3', contacts: 12, rest: '90 秒' }), W('hopStick', { sets: 2, reps: '4／腳', contacts: 16 }), W('mbThrow', { sets: 3, reps: '4', contacts: 12, rest: '90 秒' })] },
        { name: '肌力', minutes: 40, items: [W('rfess', { sets: 3, reps: '8–10／邊', rir: 3, rest: '90 秒' }), W('stepUp', { sets: 2, reps: '8／邊', rir: 3, rest: '90 秒' }), W('hipThrust', { sets: 3, reps: '10–12', rir: 3, rest: '90 秒' }), W('nordic', { sets: 2, reps: '5', note: '第 1、2 週只做 1 × 4', rest: '2 分' }), W('calfBent', { sets: 3, reps: '12–15', rir: 2, rest: '60 秒' }), W('pallof', { sets: 2, reps: '10／邊' })] },
        cool,
      ],
      runC: [
        warmB,
        { name: '助跑與速度', minutes: 20, items: [W('runthru', { reps: '6 趟' }), W('curve', { reps: '4 趟', note: '八五到九成，弧線上不加速' }), W('tempo', { reps: '4–6 × 100 m' })] },
        { name: '輔助 C', minutes: 25, items: [W('tibRaise', { sets: 2, reps: '15–20' }), W('shortFoot', { sets: 3, reps: '5 下 × 5 秒' }), W('balance', { sets: 3, reps: '30 秒／腳', note: '第 1 到 4 級' }), W('backExt', { sets: 2, reps: '12' }), W('hangKnee', { sets: 2, reps: '8' }), W('copenhagen', { sets: 2, reps: '6／邊', note: '動態' })] },
      ],
      light: lightDay,
    },
    spp: {
      strA: [
        warmB,
        { name: '速度', minutes: 20, items: [W('acc', { sets: 5, reps: '20–30 m', rest: '2–3 分', meters: 125, int: 'high', note: '單數週做這個；雙數週改飛行衝刺 3 × 15 m' })] },
        { name: '彈跳', minutes: 15, items: [W('pogo', { sets: 2, reps: '15', contacts: 30 }), W('hurdleHop', { sets: 4, reps: '5', contacts: 20, rest: '2 分', alt: 'boxJump' }), W('bound', { sets: 3, reps: '6', contacts: 18, rest: '2 分', alt: 'slj', note: '第 4 週起換立定三級跳 4 × 3' })] },
        { name: '肌力', minutes: 40, items: [W('trapJump', { sets: 3, reps: '3', rest: '2–3 分', note: '六角槓硬舉估計最大的 20 到 30%；任何一下變低就停' }), W('frontSquat', { sets: 4, reps: '4–6', rir: 2, rest: '3 分', note: '或六角槓硬舉，另一個放肌力 B' }), W('rdl', { sets: 3, reps: '6', rir: 2, rest: '2 分' }), W('calfStraight', { sets: 3, reps: '6–10', rir: 2, rest: '90 秒', note: '單腳持啞鈴' }), W('copenhagen', { sets: 2, reps: '8–10／邊' })] },
        cool,
      ],
      tech: [
        warmA,
        { name: '短加速', minutes: 8, items: [W('acc', { sets: 3, reps: '20 m', meters: 60, rest: '2 分', int: 'high' }), W('runthru', { reps: '2–4 趟' })] },
        { name: '技術', minutes: 45, items: [W('popup', { sets: 2, reps: '4', contacts: 8, rest: '90 秒', note: '只算起跳腳' }), W('techSession', { fullJumps: 10, note: '短助跑過竿為主，課末可加幾跳全程', int: 'high' })] },
        cool,
      ],
      strB: [
        warmB,
        { name: '彈跳', minutes: 15, items: [W('slHopPlace', { sets: 2, reps: '6／腳', contacts: 24, rest: '90 秒' }), W('slHop', { sets: 3, reps: '4／腳', contacts: 24, rest: '2 分', int: 'high', alt: 'slHopPlace', note: '第 4 週起、而且通過第 4 級門檻才做' }), W('mbThrow', { sets: 4, reps: '3', contacts: 12, rest: '90 秒', note: '4 到 5 公斤' })] },
        { name: '肌力', minutes: 40, items: [W('jumpShrug', { sets: 3, reps: '3', rest: '2 分', note: '硬舉估計最大的 30 到 40%' }), W('rfess', { sets: 3, reps: '5–6／邊', rir: 2, rest: '2 分' }), W('slRdl', { sets: 2, reps: '6／邊', rir: 2, rest: '90 秒' }), W('nordic', { sets: 2, reps: '5–6', rest: '2 分' }), W('calfBent', { sets: 3, reps: '8–12', rir: 2, rest: '60 秒' }), W('hangKnee', { sets: 2, reps: '8–10' })] },
        cool,
      ],
      runC: [
        warmB,
        { name: '助跑與速度', minutes: 25, items: [W('runthru', { reps: '6 趟' }), W('curve', { reps: '6 趟' }), W('fly', { sets: 3, reps: '15 m', meters: 45, rest: '4–6 分', int: 'high', note: '前面 20 到 25 m 漸加速' })] },
        { name: '輔助 C', minutes: 15, items: [W('tibRaise', { sets: 2, reps: '15' }), W('shortFoot', { sets: 3, reps: '5 下 × 5 秒' }), W('balance', { sets: 2, reps: '30 秒／腳', note: '第 5、6 級' }), W('isoCalf', { sets: 4, reps: '30–45 秒' }), W('pallof', { sets: 2, reps: '10／邊' })] },
      ],
      light: lightDay,
    },
    comp: {
      strA: [
        warmB,
        { name: '速度', minutes: 15, items: [W('fly', { sets: 2, reps: '15–20 m', meters: 35, rest: '4–6 分', int: 'high' })] },
        { name: '彈跳', minutes: 12, items: [W('pogo', { sets: 2, reps: '10', contacts: 20 }), W('hurdleHop', { sets: 3, reps: '4', contacts: 12, rest: '2 分' }), W('depthJump', { sets: 2, reps: '4', contacts: 8, rest: '2–3 分', int: 'high', alt: 'boxJump', note: '30 公分，通過第 4 級門檻才做；沒過改上箱跳 3 × 3' })] },
        { name: '肌力（維持）', minutes: 30, items: [W('trapJump', { sets: 3, reps: '2', rest: '2–3 分' }), W('frontSquat', { sets: 3, reps: '2–3', rir: 2, rest: '3 分', note: '重量不降，量少' }), W('rfess', { sets: 2, reps: '4／邊', rir: 3, rest: '2 分' }), W('calfStraight', { sets: 2, reps: '6–8', rir: 2 }), W('nordic', { sets: 1, reps: '4' }), W('copenhagen', { sets: 1, reps: '6–8／邊' })] },
        cool,
      ],
      tech: [
        warmA,
        { name: '短加速', minutes: 6, items: [W('acc', { sets: 2, reps: '20 m', meters: 40, rest: '2 分', int: 'high' }), W('runthru', { reps: '2–3 趟' })] },
        { name: '技術', minutes: 40, items: [W('popup', { sets: 1, reps: '4–6', contacts: 5 }), W('techSession', { fullJumps: 12, note: '短助跑與全程助跑的過竿；全程跳品質掉了就停', int: 'high' })] },
        cool,
      ],
      strB: [
        warmB,
        { name: '輕的肌力（沒有比賽的週才做）', minutes: 30, items: [W('mbThrow', { sets: 3, reps: '3', contacts: 9 }), W('jumpShrug', { sets: 3, reps: '2' }), W('slRdl', { sets: 2, reps: '5／邊', rir: 3 }), W('isoCalf', { sets: 3, reps: '30–45 秒' }), W('calfBent', { sets: 2, reps: '8–10', rir: 2 }), W('deadBug', { sets: 1, reps: '8／邊' }), W('pallof', { sets: 1, reps: '10／邊' })] },
        cool,
      ],
      runC: [
        warmB,
        { name: '助跑與速度', minutes: 20, items: [W('runthru', { reps: '4 趟' }), W('curve', { reps: '4 趟' }), W('fly', { sets: 2, reps: '15 m', meters: 30, rest: '5 分', int: 'high' })] },
        { name: '輔助 C', minutes: 12, items: [W('tibRaise', { sets: 1, reps: '15' }), W('shortFoot', { sets: 3, reps: '5 下 × 5 秒' }), W('balance', { sets: 1, reps: '30 秒／腳' })] },
      ],
      light: lightDay,
    },
    trans: { strA: transDay, tech: transDay, strB: transDay, runC: transDay, light: transDay },
    any: {
      rest: [],
      recover,
      light: lightDay,
      precomp: [
        { name: 'A 短預熱課（或改成 B：只做每天例行與 10 分鐘慢跑）', minutes: 35, items: [W('wuC'), W('acc', { sets: 2, reps: '20 m', meters: 40, note: '九成到九成五' }), W('runthru', { reps: '2 趟' }), W('popup', { sets: 1, reps: '2–3', contacts: 3, note: '短助跑上跳摸高' })] },
        { name: '準備', minutes: 10, note: '整理鞋、號碼布、捲尺、膠帶、外套、食物；查好檢錄時間與起跳高度；晚餐碳水多一點，照平常時間睡。', items: [] },
      ],
      comp: [
        { name: '比賽日時間表（T = 跳高開始）', items: [], note: 'T−4 小時正餐（熟悉的食物、以碳水為主）→ T−2 小時到場，看助跑區、量好標記 → T−1.5 小時小點心與水 → T−75 到 T−40 分熱身 A 的加長版 → 檢錄與練習試跳 → 試跳之間穿外套、每跳同一套準備動作；等超過 15 分鐘做 2 分鐘再熱身 → 賽後慢跑 5 分鐘、吃東西、記下每一跳。' },
        { name: '熱身', minutes: 35, items: [W('wuA', { note: '升溫多 3 分鐘、助跑不起跳 2 到 3 趟' }), W('rewarm', { note: '等待超過 15 分鐘時' })] },
      ],
    },
  };

  // ---------- every day, about 10 minutes ----------
  TKB.routine = [
    { id: 'foot', name: '足部：短足與單腳站', dose: '短足 10 下，每下 3 秒；單腳站每腳 30 秒（熟練後閉眼或站在摺起的毛巾上）', ex: 'shortFoot' },
    { id: 'calf', name: '小腿與跟腱', dose: '直膝提踵 12–15 下、屈膝提踵 12 下（3 秒上、3 秒下）。重訓或彈跳日改成靠牆等長 2 × 30 秒。', ex: 'calfStraight' },
    { id: 'hip', name: '髖：90/90 與髖屈肌伸展', dose: '90/90 左右轉換 6 下；半跪髖屈肌伸展每邊 30 秒 × 2（先夾臀讓骨盆往後捲）', ex: 'hipFlexor' },
    { id: 'arch', name: '背弓相關：胸椎、俯臥撐起、靠牆上舉', dose: '滾筒胸椎伸展 6 個位置各 2 次；俯臥撐起 8 下；靠牆上舉滑動 8 下。下背刺痛就停。', ex: 'tspine' },
    { id: 'sleep', name: '睡眠', dose: '目標 8 小時左右、上床時間固定；考試期間先保睡眠。', ex: null },
    { id: 'fuel', name: '吃夠', dose: '三餐都有蛋白質（每餐約一個手掌的份量），訓練前 1 到 4 小時吃一餐有飯麵的；練完一兩小時內吃正餐。', ex: null },
  ];
  TKB.routineNote = '高強度訓練的日子，例行放在練完或晚上，不要在跳之前做長時間伸展。訓練在傍晚的話，小腿與足部可以放早上。只有 3 分鐘時，做小腿和俯臥撐起。';

  // ---------- fitness tests ----------
  TKB.tests = [
    { id: 'cmj', name: '下蹲跳', unit: '公分', step: '0.1', better: 'higher', swc: 2, swcText: '2 公分以上（我訂的預設；累積 3 次同條件測驗後改用自己的典型誤差）', what: '雙腳的垂直爆發力', protocol: ['雙手叉腰，蹲到自己習慣的深度直接起跳。', '落地時腳尖先、膝在空中伸直（膝彎著落地會讓騰空時間變長、高度被高估）。', '手機 240 fps 從側面拍腳部；高度 = 9.81 × 騰空秒數² ÷ 8。', '跳 5 次、間隔 60 到 90 秒；記「最好 3 次的平均」。'] },
    { id: 'approachReach', name: '助跑摸高', unit: '公分', step: '1', better: 'higher', swc: 3, swcText: '3 公分以上（我訂的預設）', what: '把助跑速度轉成高度的能力，最接近專項', protocol: ['直線 5 步助跑，起跳腳起跳，摸牆上每 2 公分一格的膠帶（手指沾粉）。', '另外量站立摸高：腳跟貼地、手臂伸到底，拍照存證。', '跳 6 次、間隔 60 到 90 秒，記最好；同時看「摸高 − 站立摸高」。'] },
    { id: 'slj', name: '立定跳遠', unit: '公分', step: '1', better: 'higher', swc: 8, swcText: '8 公分以上（我訂的預設）', what: '水平的雙腳爆發力', protocol: ['腳尖對齊線，可以擺臂。', '先熟悉 2 次，再正式跳 3 次、間隔 60 秒。', '量到最近的腳跟；落地往後退或手撐地就重跳。記最好。'] },
    { id: 'stj', name: '立定三級跳', unit: '公尺', step: '0.01', better: 'higher', swc: 0.25, swcText: '25 公分以上（我訂的預設）', what: '連續單腳彈跳與協調', protocol: ['雙腳併攏起動 → 起跳腳單腳跳 → 另一腳跨步 → 雙腳落地。順序固定。', '跳 3 次、間隔 2 分鐘，記最好。'] },
    { id: 'rsi105', name: '10/5 連續跳反應肌力指數', unit: '', step: '0.01', better: 'higher', swc: 0.2, swcText: '0.2 以上（約 10%；我訂的預設）', what: '著地很短時還能跳多高', protocol: ['雙手叉腰，連續 10 次全力反彈跳：「著地越短越好、跳越高越好」。', '240 fps 拍腳；每一跳的指數 = 騰空算出的高度（公尺）÷ 著地時間（秒）。', '做 2 組、間隔 2 分鐘；取較好那組裡最好 5 跳的平均；著地超過 0.25 秒的不算。', '最累，放在最後或另一天。'] },
    { id: 'sprint30', name: '30 公尺衝刺', unit: '秒', step: '0.01', better: 'lower', swc: 0.07, swcText: '0.07 秒以上（我訂的預設；手機計時另有判讀誤差）', what: '加速能力', protocol: ['站立分腿起跑、自己起動；從後腳離地那一格起算。', '終點兩側放角錐當準星，以軀幹越線那一格停錶。', '跑 2 到 3 次、休息 4 分鐘，記最好。'] },
    { id: 'fly20', name: '飛行 20 公尺', unit: '秒', step: '0.01', better: 'lower', swc: 0.04, swcText: '0.04 秒以上（我訂的預設）', what: '最高速', protocol: ['前面 25 公尺漸加速，只計中間 20 公尺；以髖越線計。', '跑 2 到 3 次、休息 5 到 6 分鐘，記最好。速度 = 20 ÷ 秒數。'] },
  ];
  TKB.testNote = '整套每 4 到 6 週一次：同一時段（±2 小時）、同一場地與鞋、做熱身 B 的前 14 分鐘、前 48 小時不做重腿與大量彈跳。順序：下蹲跳 → 立定跳遠 → 立定三級跳 → 助跑摸高 → 30 公尺 → 飛行 20 公尺 → 10/5 連續跳。';

  // ---------- year plan (NTU calendar, as of 2026-12) ----------
  TKB.year = {
    cols: ['期間', '學業', '訓練', '比賽'],
    rows: [
      ['12/1–12/20', '上課', '一般準備（第 1 到 3 週）', '查 2027 臺北春季公開賽的報名（12 月中截止）'],
      ['12/21–12/25', '期末考', '考試週：減量週', ''],
      ['12/26–1/24', '寒假前段', '一般準備（量最大的一段）', '第 3 週末做一次測驗'],
      ['1/25–2/21', '寒假後段', '專項準備；春節前後排減量週', '2 月：臺北春季公開賽（有報名就當測驗賽，B）'],
      ['2/22–3/14', '開學', '專項準備', ''],
      ['3/15–4/11', '上課', '比賽期', '3 月下旬：大專田徑公開賽（2026 年是 3/27–28；B）'],
      ['4/12–4/16', '期中考', '考試週', ''],
      ['4/17–5 月上旬', '上課', '比賽期，主要比賽前 10 到 14 天減量', '全大運（4 到 5 月，2027 年日期未公布；A）'],
      ['5 月中–6/4', '上課', '維持、修正技術', ''],
      ['6/7–6/11', '期末考', '考試週', ''],
      ['6/12–6/30', '暑假', '過渡：1 到 2 週不練，只做每天例行', ''],
      ['7/1–9/6', '暑假', '一般準備（7 月）→ 專項準備（8 月）；練習放清晨或傍晚', ''],
      ['9/7–10/25', '上課', '專項準備', ''],
      ['10/26–10/30', '期中考', '考試週', ''],
      ['11 月', '上課', '短的賽前期', '臺大校運會（2026 年是 11/20–21；第二個小高峰）'],
    ],
    notes: [
      '日期來自臺大 2026–27 學年的校曆（外籍生頁面）與往年賽事；2027 全大運與各公開賽的日期、承辦單位都還沒有確認，公布後在「比賽」欄填上，課表會自動倒數。',
      '2025 年全大運一般男生組跳高的參賽標準是 1.65 公尺；2027 年的標準與資格認定方式請向學校田徑隊確認。',
      '期別不會自動切換：每一期開始時在上面選一次。依比賽日期建議的期別只是提示。',
    ],
  };

  TKB.libraryIntro = '課表上的每一個動作都在這裡：做什麼用、怎麼做、做的時候想著哪一句、拍下來看哪裡、太難或太簡單時怎麼調。內容整理自研究文獻與教練教材，但大部分教學要點是一般肌力教學的共識，不是針對你的動作；第一次做槓鈴動作，最好請人看一次。';
  TKB.teachingRules = [
    { h: '自己學動作的方法', items: [
      '一次只帶一句提示，而且是外在的目標（「把地板推開」），不是身體部位（「伸膝」）。',
      '新動作的頭幾次每組都拍：從側面看深度與背，從正面看膝和骨盆。拍片設定沿用訓練手冊的「自己拍影片」。',
      '先用輕重量把動作做到三次都一樣，再加重。動作走樣（膝內夾、腰捲、起身時髖先上）就是這組的上限。',
      '「還能做幾下」（RIR）是每組結束時誠實估計的：留 2 下＝再做 2 下就做不起來。新手常常低估，越接近力竭估得越準，所以頭幾週寧可多留。',
      '一次只加一樣東西：重量、組數、新動作、新的彈跳等級、助跑步數，一週只動其中一項。',
    ] },
    { h: '進度：雙重進度法', items: [
      '每個動作有一個次數範圍（例如 6 到 8 下）和要留的次數。',
      '每一組都做到範圍上限、而且還留得住目標次數，下次就加一級：下肢主項約 2.5 到 5 公斤、啞鈴換下一個重量、提踵等小肌群 2.5%。加重後次數回到範圍下限，再慢慢往上推。',
      '有組數掉到範圍下限以下、或留的次數比目標少 2 下以上：維持；連續兩次如此就減 5 到 10%。',
      '有疼痛、考試週、睡不夠、減量週、或動作走樣時都不加。',
      '課表上的「建議重量」就是依這個規則從你上一次的紀錄算出來的。',
    ] },
    { h: '彈跳：分級、計數、升級', items: [
      '四個等級的著地次數各自記、各自有上限，不加成一個總數。',
      '同一級每週最多加約 15%。升到下一級時，新一級從上限的一半開始，舊的那一級同時減少。',
      '著地聲音變大、腳跟重重落地、著地時間變長、膝往內夾：這組或這次就到此為止。',
      '全程助跑的過竿跳另外記，不算在這四級裡；短助跑起跳算第 4 級。',
    ] },
    { h: '進入第 4 級（高強度）之前', items: TKB.p4Gate },
  ];
  TKB.trendCaveat = '負荷是「分鐘 × 累的程度」的粗略指標，只適合和自己比。急慢性負荷比這類指標的門檻沒有可靠的研究支持，所以這裡只看週與週的變化。所有提醒的門檻都是保守的預設值。';
})();
