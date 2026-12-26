/* ============================================================
   GE200 全效果图鉴 · 交互层
   ============================================================ */
const DATA = __DATA_JSON__;

const MODMAP = {};
DATA.modules.forEach(m => MODMAP[m.id] = m);
const INDEX = {};
DATA.effects.forEach((e, i) => { e._i = i; INDEX[e.module + ':' + e.name] = i; });
const TOTAL_VID = DATA.effects.reduce((a, e) => a + (e.videos || []).length, 0);

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ---------- 搜索词与链接 ---------- */
const biliSearch = q => 'https://search.bilibili.com/all?keyword=' + encodeURIComponent(q);
const ytSearch = q => 'https://www.youtube.com/results?search_query=' + encodeURIComponent(q);
function queries(e) {
  const o = (e.origin || '').replace(/^基于\s*/, '').replace(/^(MOOER|Mooer)\s+/, '');
  return {
    bili: [o + ' 测评', e.name + ' 效果器'],
    yt: [o + ' review', e.name + ' mooer ge200']
  };
}

/* ---------- 概览：模块条形 ---------- */
function renderModBars() {
  const max = Math.max(...DATA.modules.map(m => m.count));
  $('#modBars').innerHTML = DATA.modules.map(m => `
    <button class="modbar" data-jump="${m.id}" style="--c:${m.color};display:grid;grid-template-columns:96px 1fr 34px;gap:12px;align-items:center;text-align:left">
      <span style="font-family:var(--mono);font-size:11.5px;letter-spacing:.08em;color:var(--ink-2)">${esc(m.name)}</span>
      <span style="height:5px;border-radius:4px;background:rgba(255,255,255,.07);overflow:hidden"><i style="display:block;height:100%;width:${(m.count / max * 100).toFixed(1)}%;background:linear-gradient(90deg,${m.color},${m.color}88);box-shadow:0 0 10px ${m.color}66"></i></span>
      <span style="font-family:var(--mono);font-size:11px;color:${m.color};text-align:right">${m.count}</span>
    </button>`).join('');
  $$('#modBars .modbar').forEach(b => b.onclick = () => { selectModule(b.dataset.jump); document.getElementById('library').scrollIntoView({ behavior: 'smooth' }); });
}

function renderModGrid() {
  $('#modGrid').innerHTML = DATA.modules.map(m => {
    const names = DATA.effects.filter(e => e.module === m.id).slice(0, 5).map(e => e.name);
    return `<button class="mod-card" data-jump="${m.id}" style="--c:${m.color}">
      <span class="mc-bar"></span>
      <div class="mc-top"><h3>${esc(m.name)}</h3><span class="mc-count">${m.count}</span></div>
      <p class="mc-sub">${esc(m.sub)}</p>
      <div class="mc-list">${names.map(n => `<span>${esc(n)}</span>`).join('')}<span>…</span></div>
      <svg class="mc-arrow" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 12h14M13 6l6 6-6 6"/></svg>
    </button>`;
  }).join('');
  $$('#modGrid .mod-card').forEach(b => b.onclick = () => { selectModule(b.dataset.jump); document.getElementById('library').scrollIntoView({ behavior: 'smooth' }); });
}

/* ---------- 功能卡 ---------- */
const ICON = {
  exp: '<path d="M3 17l5-6 4 3 4-7 5 4"/><path d="M3 21h18"/>',
  tap: '<circle cx="12" cy="12" r="8"/><path d="M12 7v5l3 2"/>',
  loop: '<path d="M4 9h12l-2.5-2.5M20 15H8l2.5 2.5"/><path d="M4 9a4 4 0 004 4h8a4 4 0 004-4"/>',
  tuner: '<path d="M12 3v10"/><circle cx="12" cy="16" r="5"/><path d="M9.5 16h5"/>',
  drum: '<ellipse cx="12" cy="8" rx="8" ry="3.4"/><path d="M4 8v8c0 1.9 3.6 3.4 8 3.4s8-1.5 8-3.4V8"/><path d="M9 11v7M15 11v7"/>',
  trail: '<path d="M3 12h6l2-6 3 12 2-6h5"/>',
  cab: '<rect x="4" y="4" width="16" height="16" rx="2"/><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r="1"/>',
  usb: '<rect x="6" y="3" width="12" height="8" rx="1.5"/><path d="M12 11v6"/><path d="M8 17h8v4H8z"/>',
  chain: '<circle cx="6" cy="7" r="2.5"/><circle cx="18" cy="17" r="2.5"/><path d="M8.5 7h5a3.5 3.5 0 010 7h-3a3 3 0 000 6h4"/>'
};
const FEATURES = [
  { ic: 'exp', t: '双踏板：内置 EXP + 外接 EXP2', d: '内置踏板可直接选音量、哇音联动开关或任意单个参数；外接 EXP2 需用 6.35 立体声线，并先做一次校准。最狠的是 <code>MERGE</code>：抬起踏板一套参数、踩到底另一套参数——一段清音到一段失真，一个踏板完成。' },
  { ic: 'tap', t: 'CTRL/TAP 踩钉：一组模块的总开关', d: '可以把 DS、DELAY、MOD 任意几个模块绑到同一个踩钉上，一键全开或全关；也能切成 TAP，给延迟打点（记得先开 DELAY 的 <code>SUB-D</code> 选分拍），鼓机开启时它自动转为控制 SPEED。长按 1 秒在两种模式间切换。' },
  { ic: 'loop', t: '52 秒 LOOPER，可放在链首或链尾', d: '同时踩 ▲ + CTRL/TAP 进入。REC / PLAY / DUB / STOP / CLEAR 全在一个踩钉上，▼ 是反向播放、▲ 是半速。SYSTEM 里可选 <code>PRE</code>（录干声，回放时随效果变化）或 <code>POST</code>（录处理后的声音）。' },
  { ic: 'tuner', t: '校音表，430–450Hz 可调', d: '同时踩 ▼ + ▲ 进入，1/4 音分精度显示，可设 MUTE 静音调弦。基准频率从 430Hz 到 450Hz（V2.0 起），跟管乐或老录音合奏时用得上。' },
  { ic: 'drum', t: '40 组鼓机 + 10 组节拍器', d: '按 RHYTHM 键开启，可选节奏型、BPM 与音量；CTRL/TAP 的外圈会变成蓝色，可用踩钉打点设速。排练没鼓手时，比手机 App 靠谱得多。' },
  { ic: 'trail', t: 'TRAIL 尾音保持', d: 'V2.0 加入。开启后，用 CTRL 关掉 DELAY/REVERB 时尾音自然衰减而不是被切断；两个预置之间如果用的是同一种延迟/混响类型，切换时也能续上尾巴。' },
  { ic: 'cab', t: 'CAB SIM THRU：左右声道分别开关箱模', d: '一个设置对左右输出、USB、耳机全部生效。典型用法：左声道进吉他音箱 RETURN（关箱模），右声道进调音台（开箱模），一块板同时喂两套系统。' },
  { ic: 'usb', t: 'USB 声卡与 MOOER STUDIO', d: 'USB-B 直接当声卡录音，左右输出可分别选 DRY / EFFECT，方便后期 Re-amp。MOOER STUDIO 负责预设备份、导入 AMP 模型和第三方 IR（WAV / 44.1kHz / 24bit / 512 点）。' },
  { ic: 'chain', t: 'CHAIN 任意排序 + 两种换音色逻辑', d: '九个模块可拖动换序，执行 SAVE 后写进预置；FS MODE 有 MODE 1（直接踩踩钉换音色）和 MODE 2（先选编号、再用 CTRL/TAP 确认），后者适合演出时避免踩错。' }
];
function renderFeat() {
  $('#featGrid').innerHTML = FEATURES.map(f => `
    <div class="feat-card">
      <div class="fc-ico"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${ICON[f.ic]}</svg></div>
      <h3>${f.t}</h3><p>${f.d}</p>
    </div>`).join('');
}

/* ---------- 配方 ---------- */
const RECIPES = [
  {
    t: '全频直出的清音底子', tag: '流行 · 驻唱 · 教堂', note: '走声卡或调音台时，PRES 别推太高，否则耳机会刺。合唱放 MOD 里、混响收在 25% 以内，清音才「宽」而不「糊」。',
    steps: [
      { m: 'AMP', n: '65 US TW', p: 'G30 B52 M45 T60 P55 MST82' },
      { m: 'CAB', n: 'US TWN 212', p: 'DISTANCE 40' },
      { m: 'FX', n: 'BLUE COMP', p: 'SUS 30 · LEVEL 55' },
      { m: 'MOD', n: 'ANA-CHORUS', p: 'RATE 28 · DEPTH 40 · MIX 30' },
      { m: 'RV', n: 'SPRING', p: 'DECAY 35 · MIX 22' }
    ]
  },
  {
    t: '推子进 JCM800', tag: '硬摇滚 · 经典金属', note: '808 的 DRIVE 只开一点点，作用是收紧低频、把中频顶出来，真正的主力增益在 J800 上。这是最经典的「推子 + 箱头」结构。',
    steps: [
      { m: 'DS', n: '808', p: 'DRIVE 30 · TONE 55 · LEVEL 60' },
      { m: 'AMP', n: 'J800', p: 'G62 B55 M60 T55 P45 MST75' },
      { m: 'CAB', n: '1960 412', p: 'DISTANCE 30' },
      { m: 'NS', n: 'NOISE KILLER', p: 'THRESH 35' },
      { m: 'DLY', n: 'DIGITAL', p: 'TIME 380ms · FB 25 · MIX 18' }
    ]
  },
  {
    t: '现代高增益的「紧」与「干」', tag: '金属核 · Djent · 降弦', note: '每个模块同时只能用一种类型，所以这里只留一个降噪：把 NS 模块用 CHAIN 拖到 DS 之前，改用 INTEL REDUCER 掐掉琴本身与线材的噪声；放在 DS 之后则用 NOISE GATE 收尾。TIGHT 旋钮就是低频紧度的命门，降弦时先调它。',
    steps: [
      { m: 'DS', n: 'TIGHT DS', p: 'GAIN 40 · TIGHT 62 · LEVEL 55' },
      { m: 'AMP', n: 'HUGEN DS', p: 'G68 B58 M42 T62 P55 MST70' },
      { m: 'CAB', n: 'REC 412', p: 'DISTANCE 25' },
      { m: 'NS', n: 'NOISE GATE', p: 'THRESH 45 · DECAY 20' },
      { m: 'DLY', n: 'PINGPONG', p: 'TIME 320ms · FB 22 · MIX 14' }
    ]
  },
  {
    t: '氛围与后摇的空气感', tag: '后摇 · 氛围 · 影视配乐', note: 'TAPE 的抖动是氛围感的来源，别把 FB 开太大；CAVE 的尾巴长，MIX 反而要小。用 EXP 控制 RV 的 MIX，一段安静到爆炸全靠脚。',
    steps: [
      { m: 'MOD', n: 'TRI-CHORUS', p: 'RATE 18 · DEPTH 45 · MIX 35' },
      { m: 'DLY', n: 'TAPE', p: 'TIME 420ms · FB 45 · MIX 32' },
      { m: 'RV', n: 'CAVE', p: 'DECAY 75 · MIX 38' },
      { m: 'EXP', n: 'RV · MIX', p: 'MIX 0 → 60' }
    ]
  },
  {
    t: 'Funk 哇音与清音节奏', tag: 'Funk · 流行摇滚', note: '哇音放手边、压缩在前端，是 Funk 的标准姿势。六种哇音都占着 FX/COMP 这一个格子，所以压缩和哇音不能同时开——把哇音设成踏板控制，需要压缩时切到 BLUE COMP。把 EXP 的 FUNCTION 设成 FX/COMP-*POSITION*，踩下踏板时哇音自动开启。',
    steps: [
      { m: 'FX', n: 'CRY WAH', p: 'EXP 联动开关' },
      { m: 'AMP', n: '65 US DX', p: 'G45 B50 M55 T62 P50 MST78' },
      { m: 'CAB', n: 'US DLX 112', p: 'DISTANCE 35' },
      { m: 'MOD', n: 'TREMOLO', p: 'RATE 55 · DEPTH 35' },
      { m: 'RV', n: 'SPRING', p: 'DECAY 30 · MIX 18' }
    ]
  },
  {
    t: '指弹与木吉他的「电转木」', tag: '指弹 · 弹唱 · 录音', note: '三个 ACOUSTIC 前级差异在于低频厚度与高频亮度：1 最均衡、2 更暖、3 更亮。别叠混响弹簧，用 PLATE 更干净。',
    steps: [
      { m: 'AMP', n: 'ACOUSTIC 2', p: 'G40 B50 M48 T55 P45 MST85' },
      { m: 'CAB', n: 'ACOUSTIC 112', p: 'DISTANCE 45' },
      { m: 'EQ', n: 'CUSTOM EQ', p: 'LOW -2 · MID +1 · HIGH +2' },
      { m: 'FX', n: 'YELLOW COMP', p: 'SUS 25 · LEVEL 60' },
      { m: 'RV', n: 'PLATE', p: 'DECAY 28 · MIX 18' }
    ]
  }
];
function renderRecipes() {
  $('#recipeGrid').innerHTML = RECIPES.map((r, i) => `
    <article class="recipe reveal">
      <div class="r-top"><h3>${esc(r.t)}</h3><span class="r-idx">R${String(i + 1).padStart(2, '0')}</span></div>
      <p class="r-for">${esc(r.tag)}</p>
      <ol>${r.steps.map(s => `<li><span class="rm">${esc((MODMAP[s.m] || {}).name || s.m)}</span><span class="rn">${esc(s.n)}</span><span class="rp">${esc(s.p)}</span></li>`).join('')}</ol>
      <p class="r-note">${esc(r.note)}</p>
    </article>`).join('');
}

/* ---------- 效果库 ---------- */
let curMod = 'ALL';
let curQ = '';
let view = DATA.effects.slice();

const MODGUIDE = {
  ALL: { k: '怎么读', b: '使用说明', d: '按模块排列，共 <em>152</em> 条。每张卡片给出原型设备与一句话性格；点开是完整档案——声音特点、适合谁、在 GE200 上怎么调，以及可以看的测评视频。搜索框支持中文、英文与品牌名（试试 <em>Mesa</em>、<em>fuzz</em>、<em>移调</em>）。' },
  FX: { k: '最前端', b: '哇音与压缩', d: '放在信号链最前面。<em>六种哇音分两类</em>：CRY WAH / 535 WAH 需要踏板，TALK / AUTO / TOUCH 靠你的手和音量自动触发。压缩只有 YELLOW COMP 与 BLUE COMP 两块，作用是让后面所有增益级吃得稳——尤其是推子进箱头的时候。' },
  DS: { k: '20 块单块', b: '过载与失真', d: '分工其实很清楚：<em>推子</em>（808、PURE BOOST、FLEX BOOST、BeeBee PRE）、<em>轻中增益</em>（DDRIVE、JIMMY OD、FULL DRV、GOLD CLON）、<em>失真</em>（BLACKRAT、MTL ZONE、OBSESSIVE、SHRED、RIET、TIGHT DS、FULL DS、MTL MASTER）、<em>法兹</em>（GREY FAZE、MUFFY）。先想清楚你要的是「推箱头」还是「自己就是失真源」，再挑块。' },
  AMP: { k: '55 个前级', b: '箱头模拟', d: '按品牌分家族：Fender 6 个、Marshall 3 个、Mesa 6 个、Engl 6 个、Orange 3 个、Soldano 2 个、Dr.Z 2 个，另有 Jet City、Roland、Vox、Hiwatt、Peavey、Tone King、Two Rock、EVH、Blackstar、Diezel、Koch 与 3 个原声模拟。像 <em>MARKV CL / MARKV DS</em> 这种成对出现的，是同一台箱子的不同通道，不是两台箱子。' },
  CAB: { k: '26 个 IR', b: '箱体与喇叭', d: '箱体决定最后 30% 的音色，换 CAB 往往比换 AMP 更容易听出差别。<em>V30 中频顶、G12T-75 低频松、Alnico Blue 甜、Jensen 清亮</em>——每张卡片都写了喇叭型号与开口/密闭结构。箱体很少被单独做测评，公开检索里几乎没有可用直链，建议按「箱体对比 / cab shootout」搜（卡片里的搜索按钮已带上型号）。记住 CAB 只吃 IR，想改「离箱远近」用 DISTANCE。' },
  NS: { k: '位置决定效果', b: '降噪', d: '三个门的位置不一样：<em>INTEL REDUCER 放失真前</em>掐掉琴本身与线材的噪声，<em>NOISE KILLER / NOISE GATE 放失真后</em>收掉增益级放大的底噪。开太狠会吃掉音头，重失真下宁可少开一点、把 DECAY 调短。' },
  EQ: { k: '四把手术刀', b: '均衡', d: '<em>G / HM</em> 是 5 段图示（±12dB），<em>G-6</em> 是 6 段，<em>CUSTOM EQ</em> 是 3 段可调频点的参数均衡。修共振、切掉箱体轰鸣、给独奏抬 2kHz，用它比拧 AMP 的旋钮精准得多。' },
  MOD: { k: '20 种调制', b: '调制与移调', d: '按「要不要跟拍」分两类：PHASER / FLANGER / CHORUS / TREMOLO 看 RATE 与 DEPTH，PITCH / DETUNE / RING MOD 看音程与混合比。<em>移调类放 AMP 之前</em>更干净，合唱/镶边放失真之后更明显。MONO PITCH 是 V2.0 新增，单弦移调比 POLY PITCH 更稳。' },
  DLY: { k: '9 种延时', b: '延时', d: '差别在「重复怎么衰减」：<em>DIGITAL</em> 一清二楚、<em>ANALOG</em> 越重复越暗、<em>TAPE</em> 带抖动、<em>DYNAMIC</em> 只在你停手时出现。<em>PINGPONG 需要立体声输出</em>（左右都插）才成立，单声道下会退化成普通延时。' },
  RV: { k: '7 种空间', b: '混响', d: '差别是空间尺寸与频响：<em>ROOM</em> 贴身、<em>PLATE</em> 明亮、<em>SPRING</em> 复古、<em>CAVE</em> 最脏最有形。别把 DECAY 与 MIX 同时推高，riff 会糊；需要尾音不断时记得开 SYSTEM 里的 TRAIL。' }
};
function renderGuide() {
  const g = MODGUIDE[curMod] || MODGUIDE.ALL;
  const m = curMod === 'ALL' ? { name: '全部 152' } : MODMAP[curMod];
  const n = DATA.effects.filter(e => curMod === 'ALL' || e.module === curMod).length;
  $('#modGuide').innerHTML = `<div class="mg-k">${esc(g.k)}<b>${esc(m.name)} · ${n}</b></div><p>${g.d}</p>`;
}

function renderTabs() {
  const all = DATA.modules.reduce((a, m) => a + m.count, 0);
  const tabs = [{ id: 'ALL', name: '全部', count: all, color: '#ff7a1a' }].concat(DATA.modules.map(m => ({ id: m.id, name: m.name, count: m.count, color: m.color })));
  $('#tabs').innerHTML = tabs.map(t => `
    <button class="tab ${t.id === curMod ? 'on' : ''}" data-mod="${t.id}" style="--c:${t.color}">
      <span class="t-dot"></span>${esc(t.name)}<span class="t-n">${t.count}</span>
    </button>`).join('');
  $$('#tabs .tab').forEach(b => b.onclick = () => selectModule(b.dataset.mod));
}

function selectModule(id) {
  curMod = id;
  $$('#tabs .tab').forEach(b => b.classList.toggle('on', b.dataset.mod === id));
  renderGuide();
  renderGrid();
}

function hl(text, q) {
  const s = esc(text);
  if (!q) return s;
  try {
    return s.replace(new RegExp('(' + q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'gi'), '<mark>$1</mark>');
  } catch (e) { return s; }
}

function renderGrid() {
  const q = curQ.trim().toLowerCase();
  view = DATA.effects.filter(e => {
    if (curMod !== 'ALL' && e.module !== curMod) return false;
    if (!q) return true;
    const hay = [e.name, e.origin, e.tagline, e.zh, e.character, e.bestFor, e.module].join(' ').toLowerCase();
    return hay.includes(q);
  });
  const mod = MODMAP;
  $('#grid').innerHTML = view.map(e => {
    const m = mod[e.module];
    const nv = (e.videos || []).length;
    return `<button class="fx-card" data-i="${e._i}" style="--c:${m.color}">
      <div class="f-top"><span class="f-idx">${String(e.idx).padStart(2, '0')} / ${m.name}</span><span class="f-mod">${m.name}</span></div>
      <h3>${hl(e.name, q)}</h3>
      <p class="f-tag">${hl(e.tagline || e.zh, q)}</p>
      <p class="f-src"><b>原型</b>　${hl(e.origin || '—', q)}</p>
      ${nv ? `<span class="f-vid"><svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>${nv} VIDEO</span>` : ''}
    </button>`;
  }).join('');
  $('#stat').innerHTML = `<b>${view.length}</b> / 152 EFFECTS · <b>${TOTAL_VID}</b> 视频`;
  $('#empty').hidden = view.length > 0;
  $$('#grid .fx-card').forEach(c => c.onclick = () => openModal(+c.dataset.i));
}

/* ---------- 模态 ---------- */
let lastFocus = null;
function moduleOf(e) { return MODMAP[e.module]; }
function vidsOf(e) {
  const q = queries(e);
  const out = (e.videos || []).map(v => ({ ...v, kind: /bilibili|b23\.tv/.test(v.url) ? 'bili' : 'yt' }));
  return out;
}
function openModal(i, push = true) {
  const e = DATA.effects[i];
  if (!e) return;
  lastFocus = document.activeElement;
  const m = moduleOf(e), total = DATA.effects.filter(x => x.module === e.module).length;
  const vs = vidsOf(e), qs = queries(e);
  $('#modalCard').style.setProperty('--c', m.color);
  $('#modalCard').innerHTML = `
    <div class="m-head">
      <button class="m-close" data-close aria-label="关闭"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
      <div class="m-crumb"><span class="c">${esc(m.name)}</span><span>${String(e.idx).padStart(2, '0')} / ${String(total).padStart(2, '0')}</span><span>${esc(m.sub)}</span></div>
      <h2 class="m-title" id="mTitle">${esc(e.name)}</h2>
      <p class="m-tag">${esc(e.tagline || '')}</p>
    </div>
    <div class="m-body">
      <blockquote class="m-quote"><span class="ql">官方说明</span><p>${esc(e.zh)}</p></blockquote>
      <div class="m-block"><h4>原型 / 档案</h4><p><strong style="color:#fff">${esc(e.origin || '—')}</strong>${e.character ? '<br>' + esc(e.character) : ''}</p></div>
      <div class="m-two">
        <div class="m-block"><h4>适合谁</h4><p>${esc(e.bestFor || '—')}</p></div>
        <div class="m-block"><h4>GE200 上怎么调</h4><p>${esc(e.tips || '—')}</p></div>
      </div>
      ${(e.knobs || []).length ? `<div class="m-block"><h4>原型主要旋钮</h4><div class="m-knobs">${e.knobs.map(k => `<span>${esc(k)}</span>`).join('')}</div><p style="font-size:12px;color:var(--dim-2);margin:9px 0 0">原型单块的面板旋钮，GE200 上对应的参数名可能不同（AMP 为 GAIN/BASS/MID/TREBLE/PRES/MST，CAB 为 DISTANCE）。</p></div>` : ''}
      <div class="m-block">
        <h4>测评与试听</h4>
        ${vs.length ? `<div class="m-vids">${vs.map(v => `<a class="vid" href="${esc(v.url)}" target="_blank" rel="noopener">
            <span class="vi ${v.kind}">${v.kind === 'bili' ? 'BILI' : 'YT'}</span>
            <span class="vt">${esc(v.title)}</span><span class="vs">${v.dur ? esc(v.dur) + ' ↗' : 'OPEN ↗'}</span></a>`).join('')}</div>`
      : `<p style="color:var(--dim-2);font-size:13.5px;margin-bottom:10px">这条效果暂时没有找到可确认的单一视频，用下面的搜索直达最快：</p>`}
        <div class="m-searches" style="margin-top:10px">
          <a href="${esc(biliSearch(qs.bili[0]))}" target="_blank" rel="noopener">B站搜「${esc(qs.bili[0])}」↗</a>
          <a href="${esc(ytSearch(qs.yt[0]))}" target="_blank" rel="noopener">YouTube 搜「${esc(qs.yt[0])}」↗</a>
          <a href="${esc(biliSearch(e.name + ' MOOER GE200'))}" target="_blank" rel="noopener">GE200 · ${esc(e.name)} ↗</a>
        </div>
        <p style="font-size:11.5px;color:var(--dim-2);margin:12px 0 0;line-height:1.7">视频来自公开检索，标题沿用平台原标题；B 站链接已通过官方接口核对，YouTube 链接以原视频页为准。</p>
      </div>
    </div>
    <div class="m-foot">
      <span class="m-hint">← → 切换 · ESC 关闭</span>
      <div class="m-nav">
        <button data-prev ${i <= 0 ? 'disabled' : ''}>← 上一个</button>
        <button data-next ${i >= DATA.effects.length - 1 ? 'disabled' : ''}>下一个 →</button>
      </div>
    </div>`;
  $('#modal').classList.add('open');
  document.body.classList.add('lock');
  $('#modalCard').scrollTop = 0;
  $$('[data-close]', $('#modal')).forEach(b => b.onclick = closeModal);
  $$('[data-prev]', $('#modal')).forEach(b => b.onclick = () => openModal(i - 1));
  $$('[data-next]', $('#modal')).forEach(b => b.onclick = () => openModal(i + 1));
  $('.m-close').focus({ preventScroll: true });
  if (push) history.replaceState(null, '', '#' + encodeURIComponent(e.module + ':' + e.name));
}
function closeModal() {
  $('#modal').classList.remove('open');
  document.body.classList.remove('lock');
  history.replaceState(null, '', location.pathname + location.search);
  if (lastFocus && lastFocus.focus) lastFocus.focus({ preventScroll: true });
}

/* ---------- 附录 ---------- */
function renderAppendix() {
  $('#appBody').innerHTML = DATA.effects.map(e => {
    const m = MODMAP[e.module];
    return `<tr data-i="${e._i}"><td class="c">${String(e.idx).padStart(2, '0')}</td><td class="c" style="color:${m.color}">${esc(m.name)}</td><td class="n">${esc(e.name)}</td><td class="o">${esc(e.origin || e.zh)}</td></tr>`;
  }).join('');
  $$('#appBody tr').forEach(tr => tr.onclick = () => openModal(+tr.dataset.i));
}

/* ---------- 通用交互 ---------- */
function initReveal() {
  if (!('IntersectionObserver' in window)) { $$('.reveal').forEach(e => e.classList.add('in')); return; }
  const io = new IntersectionObserver((es) => es.forEach(x => { if (x.isIntersecting) { x.target.classList.add('in'); io.unobserve(x.target); } }), { rootMargin: '0px 0px -8% 0px', threshold: .06 });
  $$('.reveal').forEach(e => io.observe(e));
}
function initCounters() {
  const els = $$('[data-count]');
  if (!('IntersectionObserver' in window)) { els.forEach(e => e.textContent = e.dataset.count); return; }
  const run = el => {
    const to = +el.dataset.count, t0 = performance.now(), dur = 1100;
    const step = t => {
      const p = Math.min(1, (t - t0) / dur), k = 1 - Math.pow(1 - p, 3);
      el.textContent = Math.round(to * k);
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  };
  const io = new IntersectionObserver(es => es.forEach(x => { if (x.isIntersecting) { run(x.target); io.unobserve(x.target); } }), { threshold: .4 });
  els.forEach(e => io.observe(e));
}
function initNav() {
  const nav = $('#nav'), pr = $('#progress'), top = $('#toTop'), burger = $('#burger');
  const onScroll = () => {
    const y = scrollY;
    nav.classList.toggle('solid', y > 40);
    const h = document.documentElement.scrollHeight - innerHeight;
    pr.style.width = Math.min(100, (y / Math.max(1, h)) * 100) + '%';
    if (top) top.classList.toggle('show', y > 900);
  };
  addEventListener('scroll', onScroll, { passive: true }); onScroll();
  if (top) top.onclick = () => scrollTo({ top: 0, behavior: 'smooth' });
  if (burger) burger.onclick = () => {
    const open = nav.classList.toggle('open');
    burger.setAttribute('aria-expanded', open ? 'true' : 'false');
  };
  $$('.nav-links a').forEach(a => a.onclick = () => {
    nav.classList.remove('open');
    if (burger) burger.setAttribute('aria-expanded', 'false');
  });
  if (top) top.onclick = () => { nav.classList.remove('open'); scrollTo({ top: 0, behavior: 'smooth' }); };
}
function initFocusTrap() {
  addEventListener('keydown', ev => {
    if (ev.key !== 'Tab' || !$('#modal').classList.contains('open')) return;
    const f = $$('#modalCard a[href], #modalCard button:not([disabled])').filter(el => el.offsetParent !== null);
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (ev.shiftKey && document.activeElement === first) { ev.preventDefault(); last.focus(); }
    else if (!ev.shiftKey && document.activeElement === last) { ev.preventDefault(); first.focus(); }
  });
}
function initSearch() {
  const inp = $('#q');
  let t;
  inp.addEventListener('input', () => {
    clearTimeout(t);
    t = setTimeout(() => { curQ = inp.value; renderGrid(); }, 90);
  });
  addEventListener('keydown', ev => {
    const tag = (document.activeElement || {}).tagName;
    if (ev.key === '/' && tag !== 'INPUT' && tag !== 'TEXTAREA') { ev.preventDefault(); document.getElementById('library').scrollIntoView({ behavior: 'smooth' }); setTimeout(() => inp.focus(), 340); }
    if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 'k') { ev.preventDefault(); document.getElementById('library').scrollIntoView({ behavior: 'smooth' }); setTimeout(() => inp.focus(), 340); }
    if (ev.key === 'Escape' && $('#modal').classList.contains('open')) closeModal();
    if ($('#modal').classList.contains('open') && ev.key === 'ArrowLeft') { const b = $('[data-prev]'); if (b && !b.disabled) b.click(); }
    if ($('#modal').classList.contains('open') && ev.key === 'ArrowRight') { const b = $('[data-next]'); if (b && !b.disabled) b.click(); }
  });
}
function initHash() {
  const h = decodeURIComponent(location.hash.slice(1));
  if (h && INDEX[h] != null) setTimeout(() => openModal(INDEX[h], false), 420);
}

/* ---------- 启动 ---------- */
renderModBars(); renderModGrid(); renderFeat(); renderTabs(); renderGuide(); renderRecipes();
renderGrid(); renderAppendix();
initReveal(); initCounters(); initNav(); initSearch(); initFocusTrap(); initHash();