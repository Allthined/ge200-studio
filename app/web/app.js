'use strict';

const blocks = [
  { id: 1, slot: 0, key: 'FX',  label: '前置效果', glyph: '◇', color: '#e5bc71' },
  { id: 2, slot: 1, key: 'DS',  label: '过载 / 失真', glyph: 'ϟ', color: '#ee9874', names: ['VOLUME', 'TONE', 'GAIN'] },
  { id: 3, slot: 3, key: 'AMP', label: '音箱模拟', glyph: '▤', color: '#ffa56e', names: ['GAIN', 'BASS', 'MID', 'TREBLE', 'PRES', 'MST'] },
  { id: 4, slot: 4, key: 'CAB', label: '箱体模拟', glyph: '▦', color: '#e8b88b' },
  { id: 5, slot: 5, key: 'NS',  label: '降噪', glyph: '⊣', color: '#b3b1c1' },
  { id: 6, slot: 6, key: 'EQ',  label: '均衡', glyph: '≋', color: '#81ccab' },
  { id: 7, slot: 7, key: 'MOD', label: '调制', glyph: '∿', color: '#b9a6eb' },
  { id: 8, slot: 8, key: 'DLY', label: '延迟', glyph: '»', color: '#8dbfe6', names: ['LEVEL', 'F.BACK', 'TIME', 'TIME A', 'THRE', 'TIME B'] },
  { id: 9, slot: 9, key: 'RV',  label: '混响', glyph: '◌', color: '#9fc8d4', names: ['PRE DELAY', 'LEVEL', 'DECAY', 'TONE'] },
];
const blockById = new Map(blocks.map(block => [block.id, block]));
const defaultChain = blocks.map(block => block.id);
const $ = id => document.getElementById(id);
const encode = value => JSON.stringify(value);
const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]);
const number = (n, digits = 2) => String(n).padStart(digits, '0');
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const copy = value => JSON.parse(encode(value));

let bridge;
let catalog = new Map();
let live = false;
let busy = false;
let dirty = false;
let stale = false;
let selected = 3;
let loadedSlot = 0;
let dragged = null;
let state;

// First snapshot uses the SWEETY blocks from the project's HID capture.
// The additional demo sounds are editable examples and live only in memory.
const demoBase = [
  [0, 7, 0, 0, 100, 35], [1, 15, 8, 30, 38],
  [1, 2, 100, 60, 64, 41, 49, 98], [1, 2, 2, 27, 84, 3],
  [1, 1, 2, 20, 20], [0, 1, 12, 12, 12, 12, 12, 12, 100, 600, 1250],
  [0, 12, 28, 76, 71, 100, 200], [0, 3, 31, 20, 234, 1, 0, 1],
  [1, 2, 12, 17, 29, 35],
];
const demo = [
  ['SWEETY', 100, {}],
  ['GLASS CLEAN', 92, { DS: [0, 2, 50, 50, 20], AMP: [1, 1, 34, 58, 55, 68, 52, 80], RV: [1, 4, 20, 32, 42, 58] }],
  ['CRUNCHER', 88, { DS: [1, 1, 58, 45, 40], AMP: [1, 8, 62, 49, 70, 62, 51, 74] }],
  ['AMBIENT', 83, { DS: [0, 1, 50, 50, 15], DLY: [1, 2, 45, 42, 520, 1, 0, 1], RV: [1, 3, 24, 50, 63, 40] }],
  ['E650 LEAD', 90, { AMP: [1, 10, 75, 61, 53, 64, 46, 70], DLY: [1, 1, 24, 30, 360, 1, 0, 1] }],
  ['TAPE DREAM', 86, { MOD: [1, 12, 34, 46, 56, 62, 30], DLY: [1, 2, 39, 36, 440, 1, 0, 1] }],
  ['STUDIO DI', 98, { DS: [0, 1, 50, 50, 15], RV: [0, 1, 12, 20, 23, 48] }],
  ['EMPTY', 100, Object.fromEntries(blocks.map((block, i) => [block.key, [0, 1, ...demoBase[i].slice(2)]]))],
].map(([name, vol, overrides], slot) => ({
  slot, name, vol, chain: [...defaultChain, 0],
  slots: blocks.map((block, i) => {
    const [enabled, module, ...values] = overrides[block.key] || demoBase[i];
    return { slot: block.slot, enabled, module, values };
  }),
}));

function demoSnapshot(slot) {
  const { slots, ...current } = copy(demo[slot]);
  return { current, slots, presets: demo.map(({ slots, ...preset }) => preset), version: null };
}

function setCatalog(data) {
  catalog = new Map(blocks.map(block => [
    block.key, (data.effects || []).filter(effect => effect.module === block.key),
  ]));
}

async function boot() {
  render();
  if (typeof qt === 'undefined' || !qt.webChannelTransport) {
    const response = await fetch('effects.json');
    if (!response.ok) throw new Error('无法读取效果图鉴数据');
    setCatalog(await response.json());
    render();
    return;
  }
  new QWebChannel(qt.webChannelTransport, channel => {
    bridge = channel.objects.bridge;
    initialize().catch(showError);
  });
}

async function initialize() {
  const data = JSON.parse(await bridge.effects());
  if (data.error) showError(new Error(data.error));
  else setCatalog(data);
  render();
  const device = await getDeviceStatus();
  if (device.open && !dirty && !busy) await reload();
}

async function getDeviceStatus() {
  return JSON.parse(await bridge.status());
}

function report(message, error = false) {
  $('status').textContent = message;
  $('status').classList.toggle('error', error);
}

function showError(error) {
  report(error.message || String(error), true);
}

function updateControls() {
  $('btnReload').disabled = busy;
  $('btnSave').disabled = busy || stale || !state.current;
  $('btnReload').textContent = live ? '重新读取' : '连接设备';
  $('devText').textContent = stale ? '等待同步' : live ? '设备已连接' : '离线演示';
  $('devChip').classList.toggle('on', live && !stale);
  $('workspace').inert = busy;
  $('dirty').hidden = !dirty;
}

async function run(action, message) {
  if (busy) return;
  busy = true;
  updateControls();
  if (message) {
    $('ovMsg').textContent = message;
    $('ovSub').textContent = '正在与 GE200 通信';
    $('overlay').hidden = false;
  }
  try {
    await action();
  } catch (error) {
    showError(error);
  } finally {
    busy = false;
    $('overlay').hidden = true;
    updateControls();
  }
}

async function job(method, ...args) {
  const ticket = JSON.parse(await bridge[method](...args));
  if (!ticket.job) throw new Error(ticket.error || '设备任务启动失败');
  for (;;) {
    const result = JSON.parse(await bridge.poll(ticket.job));
    if (result.error) throw new Error(result.error);
    if (result.done) return result.result;
    await wait(160);
  }
}

function replaceState(snapshot, slot) {
  if (!snapshot?.current || !Array.isArray(snapshot.slots) || !snapshot.slots.length) {
    throw new Error('设备没有完整返回当前音色，请重新读取');
  }
  state = snapshot;
  loadedSlot = slot;
  stale = false;
  render();
}

function confirmDiscard() {
  if (!dirty) return Promise.resolve(true);
  const dialog = $('discardDialog');
  dialog.returnValue = '';
  dialog.showModal();
  return new Promise(resolve => dialog.addEventListener('close', () => {
    resolve(dialog.returnValue === 'discard');
  }, { once: true }));
}

async function reload() {
  if (busy || (!live && !(await confirmDiscard()))) return;
  await run(async () => {
    if (!bridge) throw new Error('请从桌面窗口连接 USB 设备');
    const device = await getDeviceStatus();
    if (!device.open) {
      if (live) {
        stale = true;
        render();
      }
      const reason = device.error?.includes("No module named 'hid'") ? '缺少 hidapi，请安装后重新连接' : '未检测到 GE200，请检查 USB 并关闭官方编辑器';
      throw new Error(reason);
    }
    let snapshot;
    const previousSlot = loadedSlot;
    try {
      snapshot = await job('startDump');
      replaceState(snapshot, snapshot.activeSlot ?? null);
    } catch (error) {
      if (live) stale = true;
      throw error;
    }
    dirty = live && dirty && (loadedSlot === previousSlot || loadedSlot === null || previousSlot === null);
    live = true;
    render();
    if (snapshot.presets.length < 200) {
      report('已读取 ' + snapshot.presets.length + ' 条预设，设备列表可能不完整', true);
    } else report('已同步 200 条设备预设');
  }, '正在读取设备预设');
}

async function loadPreset(slot) {
  if (busy || (slot === loadedSlot && !stale) || !(await confirmDiscard())) return;
  await run(async () => {
    try {
      const snapshot = live ? await job('startLoad', String(slot)) : demoSnapshot(slot);
      if (snapshot.activeSlot != null && snapshot.activeSlot !== slot) {
        throw new Error('设备回读的预设槽位与所选槽位不同');
      }
      replaceState(snapshot, slot);
    } catch (error) {
      if (live) stale = true;
      throw error;
    }
    dirty = false;
    render();
    report((live ? '已载入设备预设 ' : '已载入演示预设 ') + number(slot + 1, 3));
  }, live ? '正在载入音色' : '');
}

function effectData(block) {
  return state.slots.find(slot => slot.slot === block.slot);
}

function currentOrder() {
  const ids = state.current?.chain?.slice(0, 9);
  return ids?.length === 9 && new Set(ids).size === 9 && ids.every(id => blockById.has(id)) ? ids : null;
}

function enabledOrder(order) {
  return order.filter(id => effectData(blockById.get(id))?.enabled === 1);
}

function displayModel(block, data) {
  if (!data) return '无回读';
  return catalog.get(block.key)?.[data.module - 1]?.name || '型号 #' + data.module;
}

function render() {
  const current = state.current;
  $('pname').textContent = current?.name || '未命名音色';
  $('pno').textContent = loadedSlot === null ? '设备编辑缓冲' : number(loadedSlot + 1, 3);
  $('pvol').textContent = current?.vol ?? '—';
  $('verChip').textContent = state.version ? 'GE200 · FW ' + state.version : 'GE200';
  renderPresets();
  renderRack();
  renderInspector();
  renderModels(true);
  updateControls();
}

function renderPresets() {
  const query = $('search').value.trim().toLowerCase();
  const presets = [...state.presets].sort((a, b) => a.slot - b.slot);
  const filtered = presets.filter(preset => (preset.name || '').toLowerCase().includes(query)
    || (/^\d+$/.test(query) && +query === preset.slot + 1));
  $('count').textContent = query ? filtered.length + '/' + presets.length : presets.length;
  $('plist').innerHTML = filtered.map(preset => {
    const active = preset.slot === loadedSlot;
    return '<button type="button" class="pitem ' + (active ? 'sel' : '') + '" data-slot="' + preset.slot
      + '" aria-current="' + active + '"><span class="no">' + number(preset.slot + 1, 3)
      + '</span><span class="nm" title="' + escapeHTML(preset.name) + '">' + escapeHTML(preset.name || '未命名')
      + '</span><span class="vv" title="预设音量">' + (preset.vol ?? '—') + '</span></button>';
  }).join('') || '<p class="empty">没有匹配的预设</p>';
}

function renderRack() {
  const order = currentOrder();
  const ids = order || defaultChain;
  const active = enabledOrder(ids);
  const bypassed = ids.filter(id => !active.includes(id));
  $('chainCount').textContent = order ? active.length + ' / ' + ids.length + ' 启用' : '链序未识别';
  $('routeHint').hidden = !order || stale || active.length < 2;
  $('rack').parentElement.style.setProperty('--used', active.length);
  $('rack').innerHTML = active.map(id => tileHTML(id, true, Boolean(order && !stale))).join('')
    || '<span class="direct">直通</span>';
  $('bypass').hidden = !bypassed.length;
  $('bypassList').innerHTML = bypassed.map(id => tileHTML(id, false, false)).join('');

  function tileHTML(id, enabled, draggable) {
    const block = blockById.get(id);
    const data = effectData(block);
    const name = displayModel(block, data);
    const status = enabled ? '启用' : data ? '旁通' : '状态未读取';
    const glyph = '<span class="tile-glyph" aria-hidden="true">' + block.glyph + '</span>';
    return '<button type="button" class="tile ' + (enabled ? '' : 'off ') + (id === selected ? 'sel' : '')
      + '" data-id="' + id + '" draggable="' + draggable + '" aria-pressed="' + (id === selected)
      + '" title="' + escapeHTML(block.label + ' · ' + name + ' · ' + status) + '"' + (enabled ? ' style="--mc:' + block.color + '"' : '') + '>'
      + (enabled ? '<span class="tile-top">' + glyph + '<i class="led" aria-hidden="true"></i></span>' : glyph)
      + '<span class="tmod">' + block.key + '</span><span class="teff">' + escapeHTML(name) + '</span></button>';
  }
}

function selectBlock(id) {
  if (!blockById.has(id) || selected === id) return;
  selected = id;
  $('modelSearch').value = '';
  renderRack();
  renderInspector();
  renderModels(true);
}

async function moveBlock(from, to) {
  const current = currentOrder();
  if (!current || stale || from === to) return;
  const active = enabledOrder(current);
  const activeIds = new Set(active);
  const a = active.indexOf(from);
  const b = active.indexOf(to);
  if (a < 0 || b < 0) return;
  active.splice(a, 1);
  active.splice(b, 0, from);
  const order = current.map(id => activeIds.has(id) ? active.shift() : id);
  await run(async () => {
    if (live) await writeJob('startChain', { order });
    state.current.chain = [...order, ...state.current.chain.slice(9)];
    dirty = true;
    renderRack();
    renderInspector();
    report('信号链顺序已更新');
  });
}

function dialHTML(value, name, i, max) {
  const angle = 270 * value / max;
  const label = escapeHTML(name);
  return '<div class="knob"><button type="button" class="dial" data-idx="' + i + '" style="--angle:' + angle + 'deg;--turn:'
    + (angle - 135) + 'deg" aria-label="' + label + ' · ' + value + '" ' + (stale ? 'disabled' : '') + '>'
    + '<span class="pointer"></span></button><input type="number" id="value-' + i + '" min="0" max="' + max
    + '" step="1" value="' + value + '" ' + (stale ? 'disabled' : '') + '><label for="value-' + i + '">' + label + '</label></div>';
}

function renderInspector() {
  const block = blockById.get(selected);
  const data = effectData(block);
  const order = currentOrder();
  const active = order ? enabledOrder(order) : [];
  const pos = active.indexOf(selected);
  const inspector = $('inspector');
  inspector.style.setProperty('--mc', block.color);
  const model = displayModel(block, data);
  const controls = (data?.values || []).map((value, i) => {
    const percent = ['AMP', 'DS'].includes(block.key);
    return dialHTML(value, block.names?.[i] || 'P' + (i + 1), i, percent ? Math.max(value, 100) : 65535);
  }).join('');
  inspector.innerHTML = '<div class="ihead"><span class="imod">' + block.key + '</span><div class="effect-heading"><p>'
    + block.label + '</p><h2>' + escapeHTML(model) + '</h2></div><label class="sw"><input type="checkbox" id="chkOn" role="switch"'
    + (data?.enabled === 1 ? ' checked' : '') + (!data || stale ? ' disabled' : '') + '>启用</label></div>'
    + '<div class="param-area"><h3>参数</h3>'
    + (controls ? '<div class="knobs">' + controls + '</div>' : '<p class="empty">设备未返回参数</p>') + '</div>'
    + '<div class="ifoot"><span>拖动旋钮或输入数值' + (data && (!block.names || data.values.length > block.names.length) ? ' · P 为原始参数' : '')
    + '</span><div class="chain-actions"><button type="button" class="step" data-offset="-1" aria-label="向左移动模块"'
    + (stale || pos <= 0 ? ' disabled' : '') + '>←</button><button type="button" class="step" data-offset="1" aria-label="向右移动模块"'
    + (stale || pos < 0 || pos >= active.length - 1 ? ' disabled' : '') + '>→</button></div></div>';
  if (!data) return;
  $('chkOn').onchange = event => editSlot(block, { enabled: Number(event.target.checked) });
  inspector.querySelectorAll('.dial').forEach(dial => bindDial(dial, block, data));
}

function bindDial(dial, block, data) {
  const index = +dial.dataset.idx;
  const input = $('value-' + index);
  const name = input.labels[0].textContent;
  const original = data.values[index];
  const max = Number(input.max);
  // Use an observed display range for raw parameters, while keeping the complete wire range in the numeric field.
  const range = max === 65535 ? Math.min(max, Math.max(100, original * 2)) : max;
  const draw = value => {
    const angle = Math.min(value / range, 1) * 270;
    input.value = value;
    dial.style.setProperty('--angle', angle + 'deg');
    dial.style.setProperty('--turn', (angle - 135) + 'deg');
    dial.setAttribute('aria-label', name + ' · ' + value);
  };
  const commit = value => {
    if (busy || stale || !Number.isInteger(value) || value < 0 || value > max || value === original) {
      draw(original);
      return;
    }
    const values = [...data.values];
    values[index] = value;
    editSlot(block, { values });
  };
  draw(original);
  input.oninput = () => {
    if (input.validity.valid && input.value !== '') {
      const angle = Math.min(+input.value / range, 1) * 270;
      dial.style.setProperty('--angle', angle + 'deg');
      dial.style.setProperty('--turn', (angle - 135) + 'deg');
    }
  };
  input.onchange = () => commit(input.valueAsNumber);
  input.onkeydown = event => { if (event.key === 'Enter') input.blur(); };

  let origin;
  dial.onpointerdown = event => {
    if (event.button !== 0) return;
    dial.setPointerCapture(event.pointerId);
    origin = event.clientY;
  };
  dial.onpointermove = event => {
    if (!dial.hasPointerCapture(event.pointerId)) return;
    const dx = (origin - event.clientY) * Math.max(1, range / 100) / (event.shiftKey ? 10 : 2);
    draw(Math.min(max, Math.max(0, Math.round(original + dx))));
  };
  dial.onpointerup = event => {
    if (dial.hasPointerCapture(event.pointerId)) commit(input.valueAsNumber);
  };
  dial.onpointercancel = () => draw(original);
  dial.onkeydown = event => {
    if (!['ArrowUp', 'ArrowDown'].includes(event.key)) return;
    event.preventDefault();
    const delta = (event.key === 'ArrowUp' ? 1 : -1) * (event.shiftKey ? 10 : 1);
    commit(Math.min(max, Math.max(0, original + delta)));
  };
}

function renderModels(scrollToSelected = false) {
  const block = blockById.get(selected);
  const data = effectData(block);
  const models = catalog.get(block.key) || [];
  const query = $('modelSearch').value.trim().toLowerCase();
  $('modelCount').textContent = models.length;
  const ranked = models.map((effect, index) => ({ effect, id: index + 1 })).filter(({ effect, id }) =>
    (effect.name + ' ' + (effect.zh || '')).toLowerCase().includes(query) || (/^\d+$/.test(query) && +query === id));
  $('modelList').innerHTML = ranked.map(({ effect, id }) => {
    const active = id === data?.module;
    return '<button class="model-item ' + (active ? 'sel' : '') + '" type="button" data-model="' + id
      + '" aria-pressed="' + active + '" ' + (!data || stale ? 'disabled' : '') + '><span class="no">' + number(id)
      + '</span><span class="nm" title="' + escapeHTML(effect.name) + '">' + escapeHTML(effect.name) + '</span>'
      + (active ? '<span class="check" aria-hidden="true">✓</span>' : '') + '</button>';
  }).join('') || '<p class="empty">' + (query ? '没有匹配的型号' : '暂无型号资料') + '</p>';
  const list = $('modelList');
  if (scrollToSelected) {
    const row = list.querySelector('.sel');
    list.scrollTop = row ? Math.max(0, row.getBoundingClientRect().top - list.getBoundingClientRect().top + list.scrollTop - 31) : 0;
  }
  const profile = models[data?.module - 1];
  const intro = profile?.origin || profile?.tagline || profile?.zh;
  $('profile').innerHTML = intro ? '<strong>' + escapeHTML(profile.name) + '</strong><p title="'
    + escapeHTML(intro) + '">' + escapeHTML(intro) + '</p>' : '<p>' + (data ? '当前型号暂无图鉴资料' : '当前模块无回读') + '</p>';
}

async function writeJob(method, payload) {
  try {
    const result = await job(method, encode(payload));
    if (!result?.ok) throw new Error(result?.error || '设备写入失败');
  } catch (error) {
    stale = true;
    render();
    throw error;
  }
}

async function editSlot(block, patch) {
  const data = effectData(block);
  if (!data || busy || stale) return;
  const changingModel = Object.hasOwn(patch, 'module');
  const focus = document.activeElement;
  const knobIndex = focus?.classList.contains('dial') ? focus.dataset.idx : null;
  const focusSwitch = focus?.id === 'chkOn';
  const update = { ...data, ...patch };
  await run(async () => {
    if (live) await writeJob('startSlot', update);
    dirty = true;
    if (live && changingModel) {
      try {
        const snapshot = await job('startDump');
        replaceState(snapshot, loadedSlot);
        if (effectData(block)?.module !== patch.module) throw new Error('设备回读的型号与所选型号不同');
      } catch (error) {
        stale = true;
        throw error;
      }
    } else Object.assign(data, update);
    if (changingModel) report('已切换为 ' + displayModel(block, effectData(block)));
    else if (Object.hasOwn(patch, 'enabled')) report(block.key + (patch.enabled ? ' 已启用' : ' 已旁通'));
    else report('参数已更新');
  }, live && changingModel ? '正在切换型号并回读参数' : '');
  renderRack();
  renderInspector();
  renderModels(changingModel);
  if (knobIndex !== null) $('inspector').querySelector('.dial[data-idx="' + knobIndex + '"]')?.focus();
  if (focusSwitch) $('chkOn').focus();
}

function showSave() {
  if (busy || stale || !state.current) return;
  const presets = new Map(state.presets.map(preset => [preset.slot, preset]));
  const choices = live ? Array.from({ length: 200 }, (_, i) => i) : demo.map(preset => preset.slot);
  $('saveSlot').innerHTML = '<option value="">选择目标槽位</option>' + choices.map(slot =>
    '<option value="' + slot + '">' + number(slot + 1, 3) + ' · ' + escapeHTML(presets.get(slot)?.name || '名称未读取') + '</option>').join('');
  $('saveSlot').required = true;
  $('saveSlot').value = loadedSlot ?? '';
  $('saveName').setCustomValidity('');
  $('saveName').value = state.current.name || '';
  $('saveNote').textContent = live ? '确认后将覆盖目标槽位里的预设。' : '保存到当前会话的演示预设。';
  $('saveDialog').showModal();
}

async function save(event) {
  event.preventDefault();
  const slot = +$('saveSlot').value;
  const name = $('saveName').value.trim();
  if (!name) {
    $('saveName').setCustomValidity('请输入音色名称');
    $('saveName').reportValidity();
    return;
  }
  $('saveDialog').close();
  await run(async () => {
    let result;
    if (live) {
      result = await job('startSave', encode({ slot, name }));
      if (!result.ok || result.slot !== slot || result.name !== name) {
        throw new Error('保存回读与目标槽位或名称不一致，请检查设备');
      }
    } else {
      demo[slot] = { ...copy(state.current), name, slot, slots: copy(state.slots) };
      result = demo[slot];
    }
    const { vol, chain } = result;
    const saved = { slot, name, vol, chain };
    const index = state.presets.findIndex(preset => preset.slot === slot);
    if (index >= 0) state.presets[index] = saved;
    else state.presets.push(saved);
    state.current = { ...state.current, ...saved };
    loadedSlot = slot;
    dirty = false;
    render();
    report((live ? '设备已回读确认保存至 ' : '演示预设已保存至 ') + number(slot + 1, 3));
  }, live ? '正在保存并校验' : '');
}

$('plist').onclick = event => {
  const row = event.target.closest('[data-slot]');
  if (row) loadPreset(+row.dataset.slot);
};
const route = $('rack').closest('.route');
route.onclick = event => {
  const row = event.target.closest('.tile');
  if (row) {
    selectBlock(+row.dataset.id);
    route.querySelector('.tile[aria-pressed="true"]')?.focus({ preventScroll: true });
  }
};
$('rack').ondragstart = event => {
  const row = event.target.closest('[data-id]');
  if (!row || stale || busy) { event.preventDefault(); return; }
  dragged = +row.dataset.id;
  event.dataTransfer.setData('text/plain', row.dataset.id);
  event.dataTransfer.effectAllowed = 'move';
};
$('rack').ondragover = event => {
  const row = event.target.closest('[data-id]');
  if (!row || dragged === null) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = 'move';
  $('rack').querySelector('.drop')?.classList.remove('drop');
  row.classList.add('drop');
};
$('rack').ondragleave = event => event.target.closest('[data-id]')?.classList.remove('drop');
$('rack').ondragend = () => {
  dragged = null;
  $('rack').querySelector('.drop')?.classList.remove('drop');
};
$('rack').ondrop = event => {
  event.preventDefault();
  const row = event.target.closest('[data-id]');
  const from = dragged;
  $('rack').ondragend();
  if (row && from !== null) moveBlock(from, +row.dataset.id);
};
$('inspector').onclick = event => {
  const step = event.target.closest('[data-offset]');
  if (!step) return;
  const order = currentOrder();
  const active = order ? enabledOrder(order) : [];
  moveBlock(selected, active[active.indexOf(selected) + +step.dataset.offset]);
};
$('modelList').onclick = event => {
  const row = event.target.closest('[data-model]');
  const block = blockById.get(selected);
  if (row && effectData(block)?.module !== +row.dataset.model) editSlot(block, { module: +row.dataset.model });
};
$('search').oninput = renderPresets;
$('modelSearch').oninput = () => renderModels();
$('btnReload').onclick = reload;
$('btnSave').onclick = showSave;
$('saveForm').onsubmit = save;
$('saveCancel').onclick = () => $('saveDialog').close();
$('saveName').oninput = () => $('saveName').setCustomValidity('');
$('btnAtlas').onclick = () => {
  if (bridge) bridge.openAtlas();
  else window.open('../../GE200_全效果图鉴.html', '_blank', 'noopener');
};
document.addEventListener('keydown', event => {
  if (busy || document.querySelector('dialog[open]') || event.target.matches('input,select,textarea')) return;
  if (event.key === '/') {
    event.preventDefault();
    $('search').focus();
  }
  const row = event.target.closest('.route .tile');
  if (row && ['ArrowLeft', 'ArrowRight'].includes(event.key)) {
    const next = event.key === 'ArrowLeft' ? row.previousElementSibling : row.nextElementSibling;
    event.preventDefault();
    if (next?.dataset.id) {
      selectBlock(+next.dataset.id);
      route.querySelector('.tile[aria-pressed="true"]')?.focus();
    }
  }
});
state = demoSnapshot(0);
boot().catch(showError);
