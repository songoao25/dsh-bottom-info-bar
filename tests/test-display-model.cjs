// Bottom Info Bar — 显示模型渲染级验证（唯一一套逻辑：字段属于谁 + 它自己的开关）
// 用法：node tests/test-display-model.cjs
//
// 为什么需要这个文件：源码正则能防住"又写了 if (full)"，却防不住"说了两种模式都有、实际渲染时没出来"。
// 用户 2026-09-25 报的正是后者（自定义文字开关开着，简洁模式下看不到）。所以这里把 lib/client.js
// 真的跑起来：同一份快照分别在简洁与完整两种密度下渲染，再逐个字段比对主行里到底出现了什么。
//
// 核心断言只有一句：两种密度下主行的字段集合必须完全相同 —— 模式只决定原生统计行显示与否。
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.dirname(__dirname);
const clientSrc = fs.readFileSync(path.join(ROOT, 'src', 'client-bundle.js'), 'utf8');
const fixture = require('./locale-fixture.cjs');

let pass = 0;
let fail = 0;
function check(label, actual, expected) {
  const ok = actual === expected;
  if (ok) { pass++; console.log('PASS  ' + label); }
  else { fail++; console.log('FAIL  ' + label + ' → 期望 ' + JSON.stringify(expected) + '，实际 ' + JSON.stringify(actual)); }
}

const NOW = 1758800000000;
const MINUTE = 60000;
const DAY = 24 * 60 * MINUTE;

// 字段开关全部打开 —— 正是用户报问题时的形态（他把所有开关都开着，仍然看不到自定义文字）。
function allFieldsOn(overrides) {
  const ids = [...clientSrc.matchAll(/\{ id: '([A-Za-z0-9]+)'/g)].map((m) => m[1]);
  const fields = {};
  for (const id of ids) fields[id] = true;
  return Object.assign(fields, overrides || {});
}

function jsonOk(payload) {
  return Promise.resolve({
    ok: true,
    status: 200,
    text: function () { return Promise.resolve(JSON.stringify(payload)); },
  });
}

function flush() {
  return new Promise(function (resolve) { setImmediate(resolve); });
}

// ---------- 装置 ----------
// 与 tests/test-quota-display-mode.cjs 同一套 React 桩：hooks 按调用序号落在 slots 上，
// 因此 index 归零重渲染即可模拟"状态更新后重渲染"。
async function createBarHarness(options) {
  const opts = options || {};
  const density = opts.density === 'compact' ? 'compact' : 'full';
  const hooks = { index: 0, slots: [], effects: [] };
  const React = {
    createElement: function (type, props) {
      return { type: type, props: Object.assign({}, props, { children: Array.prototype.slice.call(arguments, 2) }) };
    },
    useState: function (initial) {
      const i = hooks.index++;
      if (!(i in hooks.slots)) hooks.slots[i] = typeof initial === 'function' ? initial() : initial;
      return [hooks.slots[i], function (value) { hooks.slots[i] = typeof value === 'function' ? value(hooks.slots[i]) : value; }];
    },
    useRef: function (initial) { hooks.index++; return { current: initial }; },
    useEffect: function (fn) { hooks.index++; hooks.effects.push(fn); },
    useLayoutEffect: function (fn) { hooks.index++; hooks.effects.push(fn); },
    useCallback: function (fn) { hooks.index++; return fn; },
    cloneElement: function (node, props) { return Object.assign({}, node, { props: Object.assign({}, node.props, props) }); },
  };

  let dockComponent = null;
  let nativeEntries = opts.nativeEntries || [];
  let nativeListener = null;
  const nativeDisposers = [];
  const slots = {
    entries: function () { return nativeEntries.map(function (id) { return { options: { id: id } }; }); },
    subscribe: function (name, callback) { nativeListener = callback; return function () { nativeListener = null; }; },
    inject: function (name, cb) { cb(); return function () {}; },
    register: function (slotOptions, component) {
      if (slotOptions && slotOptions.name === 'conversation.composer.dock') dockComponent = component;
      return function () {};
    },
  };

  // 会话模型：信息栏在拿到当前会话的服务商/模型前故意不渲染任何内容，
  // 所以装置必须提供 modelDirectories 这一路，否则测到的永远是空行（会假绿）。
  const provider = opts.provider || 'codex';
  const model = opts.model || 'gpt-5-codex';
  const modelSnapshot = {
    current: { provider: provider, model: model },
    groups: [{ id: provider, name: opts.providerName || provider, models: [{ id: model, name: opts.modelName || model, inputModalities: ['text', 'image'] }] }],
  };
  const services = {
    sessions: { list: { getSnapshot: function () { return { current: 'sess-1' }; } } },
    modelDirectories: { directoryFor: function () { return { store: { getSnapshot: function () { return modelSnapshot; }, subscribe: function () { return function () {}; } } }; } },
  };

  const fetchStub = function (url, init) {
    const method = String(url).split('/').pop();
    let args = null;
    try { args = JSON.parse(init.body); } catch (err) { args = null; }
    const handler = opts.handle ? opts.handle(method, args) : null;
    return handler === null || handler === undefined ? jsonOk({}) : handler;
  };

  const noop = function () {};
  // documentElement 是原生按钮开关的落点：插件把字段开关写成 data-bi-native-hidden 属性。
  const documentElement = {
    attributes: {},
    setAttribute: function (name, value) { this.attributes[name] = String(value); },
    removeAttribute: function (name) { delete this.attributes[name]; },
    getAttribute: function (name) { return Object.hasOwn(this.attributes, name) ? this.attributes[name] : null; },
  };
  let plugin = null;
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'lib', 'client.js'), 'utf8'), {
    console: console,
    AbortController: AbortController,
    fetch: fetchStub,
    document: { addEventListener: noop, removeEventListener: noop, visibilityState: 'visible', documentElement: documentElement },
    window: {
      setTimeout: function () { return 0; }, clearTimeout: noop,
      setInterval: function () { return 0; }, clearInterval: noop,
      addEventListener: noop, removeEventListener: noop,
      __ModuleLoader__: { load: function (mod) { plugin = mod.factory(function () { return React; }); } },
    },
  });
  await plugin.apply({
    slots: slots,
    locale: fixture.createLocale('zh'),
    get: function (name) { return services[name] || null; },
    effect: function (fn, label) {
      if (typeof label === 'string' && label.indexOf(': dictionaries') !== -1) fn();
      if (label === 'dsh-bottom-info-bar: native statistics contract') nativeDisposers.push(fn());
    },
  });

  const expand = function (tree) {
    if (Array.isArray(tree)) return tree.map(expand);
    if (!tree || typeof tree !== 'object') return tree;
    if (typeof tree.type === 'function') return expand(tree.type(tree.props));
    return Object.assign({}, tree, { props: Object.assign({}, tree.props, { children: expand(tree.props.children) }) });
  };
  const projections = {
    sessionStats: opts.sessionStats,
    tokenUsage: opts.tokenUsage,
    contextPressure: opts.contextPressure,
    contextBreakdown: opts.contextBreakdown,
  };
  const render = function () {
    hooks.index = 0;
    if (!dockComponent) return null;
    return expand(dockComponent({
      density: density,
      onToggleDensity: function () {},
      sessionId: 'sess-1',
      useProjection: function (key) { return projections[key]; },
    }));
  };
  const runEffects = function () {
    const pending = hooks.effects.slice();
    hooks.effects.length = 0;
    pending.forEach(function (fn) { try { fn(); } catch (err) { /* 装置不关心清理函数与可选服务缺席 */ } });
  };
  const nodes = function (tree) {
    if (Array.isArray(tree)) return tree.reduce(function (acc, item) { return acc.concat(nodes(item)); }, []);
    if (!tree || typeof tree !== 'object') return [];
    return [tree].concat(nodes(tree.props.children));
  };
  // 渲染泵：首渲 → 跑副作用（挂订阅 / 发 RPC）→ 让 Promise 落地 → 再渲，直到数据到位。
  const pump = async function () {
    let tree = null;
    for (let i = 0; i < 6; i++) {
      tree = render();
      runEffects();
      await flush();
    }
    return tree;
  };
  // 节点树 → 可见文字（不含 title 等属性：只有真正显示出来的字才算数）
  const textOf = function (node) {
    if (node === null || node === undefined || typeof node === 'boolean') return '';
    if (typeof node === 'string' || typeof node === 'number') return String(node);
    if (Array.isArray(node)) return node.map(textOf).join('');
    return textOf(node.props.children);
  };
  return {
    pump: pump,
    setNativeEntries: function (ids) { nativeEntries = ids; if (nativeListener) nativeListener(); },
    disposeNative: function () { nativeDisposers.forEach(function (dispose) { dispose(); }); },
    nativeSubscribed: function () { return nativeListener !== null; },
    titlesIn: function (tree, rowId) {
      const host = nodes(tree).find(function (n) { return n.props && n.props.id === rowId; });
      return host ? nodes(host).map(function (n) { return n.props && n.props.title || ''; }).join('\n') : '';
    },
    densityOf: function (tree) {
      const root = nodes(tree).filter(function (n) { return n.props && n.props.className === 'bi-root'; })[0];
      return root ? root.props['data-density'] : null;
    },
    rootOf: function (tree) {
      return nodes(tree).filter(function (n) { return n.props && n.props.className === 'bi-root'; })[0] || null;
    },
    // 原生按钮的字段开关写入 documentElement 的属性
    nativeHidden: function () { return documentElement.getAttribute('data-bi-native-hidden'); },
    // 某一行（主行 / 原生行）真正显示出来的文字
    textIn: function (tree, rowId) {
      const host = nodes(tree).filter(function (n) { return n.props && n.props.id === rowId; })[0];
      return host ? textOf(host) : '';
    },
    // 某一行（主行 / 原生行）里实际出现的字段 id，按渲染顺序
    fieldsIn: function (tree, rowId) {
      const host = nodes(tree).filter(function (n) { return n.props && n.props.id === rowId; })[0];
      if (!host) return [];
      return nodes(host).map(function (n) { return n.props && n.props['data-field']; })
        .filter(function (value) { return typeof value === 'string'; });
    },
  };
}

// ---------- 三种计费形态各自的宿主应答 ----------
const FIELD_CONFIG = function (fields) {
  return {
    fields: fields,
    colors: {},
    timeZones: { main: 'Asia/Shanghai', world: 'UTC' },
    customText: 'SONGOAO25',
    quotaDisplayMode: 'remaining',
    configVersion: 1,
  };
};
const USAGE = { currentSession: { costs: { CNY: 0.123 } }, todaySpend: 1.5, monthSpend: 20.5, last30dSpend: 40.5, totalSpend: 300.5, persistence: { state: 'ok' } };
const UPDATE_INFO = { current: '1.19.3', latest: '1.19.3', updateStatus: { lastError: null } };

// 每个场景 = 一个 provider 形态 + 该形态下最容易被"模式"误伤的字段清单（expect）。
const SCENARIOS = [
  {
    name: '订阅制（Codex 形态）',
    provider: 'codex', model: 'gpt-5-codex', modelName: 'GPT 5 Codex',
    // 这四条曾经都是"只有完整模式才显示"：到期日 / 两个额度窗口 / 重置倒计时
    expect: ['customText', 'mainTime', 'worldTime', 'subServiceGroup', 'expiry', 'subWindow5h', 'subWindowWeek', 'resetCountdown', 'contextUsage'],
    reply: function (method) {
      if (method === 'getPricing') return jsonOk({ provider: 'codex', model: 'gpt-5-codex', modelDisplay: 'GPT 5 Codex', mode: 'flat', period: 'offpeak', prices: {}, nextSwitch: null });
      if (method === 'getBillingMode') return jsonOk({ provider: 'codex', model: 'gpt-5-codex', mode: 'subscription' });
      if (method === 'getSubscriptionSnapshot') {
        return jsonOk({
          windows: [{ key: 'five_hour', usedPercent: 20, resetsAt: NOW + 3 * 60 * MINUTE }, { key: 'seven_day', usedPercent: 70, resetsAt: NOW + 5 * DAY }],
          planType: 'plus', expiryAt: NOW + 30 * DAY, plan: 'Plus', source: 'codex', error: null,
        });
      }
      return null;
    },
  },
  {
    name: '余额制峰谷（DeepSeek 形态）',
    provider: 'deepseek', model: 'deepseek-chat', modelName: 'DeepSeek Chat',
    // 这四条曾经都是"只有完整模式才显示"：余额 / 高峰时段 / 距高峰倒计时 / 本会话花费
    // issue #341：今天花费补到桌面主行、紧跟本会话花费之后，两种密度都要出现。
    expect: ['customText', 'mainTime', 'anchorGroup', 'balance', 'period', 'countdown', 'sessionCost', 'todaySpend', 'contextUsage'],
    reply: function (method) {
      if (method === 'getPricing') return jsonOk({ provider: 'deepseek', model: 'deepseek-chat', modelDisplay: 'DeepSeek Chat', mode: 'peak-valley', period: 'peak', prices: { inputCacheMiss: 2, inputCacheHit: 0.5, output: 8 }, nextSwitch: { at: NOW + 90 * MINUTE, atLabel: '23:30' } });
      if (method === 'getBillingMode') return jsonOk({ provider: 'deepseek', model: 'deepseek-chat', mode: 'balance' });
      if (method === 'getBalanceSnapshot') return jsonOk({ currency: 'CNY', data: { total: 12.34 } });
      return null;
    },
  },
  {
    name: '账单制（Fireworks 形态）',
    provider: 'fireworks', model: 'llama-v3', modelName: 'Llama 3',
    // 这两条曾经都是"只有完整模式才显示"：预算比例 / 免费额度
    expect: ['billingServiceGroup', 'billingSpend', 'budget', 'freeQuota', 'contextUsage'],
    reply: function (method) {
      if (method === 'getPricing') return jsonOk({ provider: 'fireworks', model: 'llama-v3', modelDisplay: 'Llama 3', mode: 'flat', period: 'offpeak', prices: {}, nextSwitch: null });
      if (method === 'getBillingMode') return jsonOk({ provider: 'fireworks', model: 'llama-v3', mode: 'billing' });
      if (method === 'getBillingStatus') return jsonOk({ type: 'fireworks', data: { currentPeriodSpend: 8.5, currency: 'USD', budgetPercent: 42, freeRemaining: 1000, resetsAt: NOW + DAY } });
      return null;
    },
  },
];

function handleFor(scenario, fields, density) {
  return function (method) {
    if (method === 'getConfig') return jsonOk({ infoDensity: density, displayMode: 'auto', alertThreshold: 20 });
    if (method === 'getFieldConfig') return jsonOk(FIELD_CONFIG(fields));
    if (method === 'getUsageSummary') return jsonOk(USAGE);
    if (method === 'getUpdateInfo') return jsonOk(scenario.updateInfo || UPDATE_INFO);
    return scenario.reply(method) || jsonOk(null);
  };
}

// 原生统计行投影：包括首 token 耗时与输出速率，均须在原生行里
const STATS = { turns: 3, steps: 7, llmMs: 1200, toolMs: 400, ttftMs: 300, ttftSteps: 3, decodeMs: 2000, decodeTokens: 500 };
const TOKENS = { inputTokens: 10000, outputTokens: 2000, cacheReadTokens: 6000 };
// 上下文投影：两个字段（contextWindow / projectedTokens）就够圆环出数
const PRESSURE = { projectedTokens: 45000, contextWindow: 200000 };
const ROW_MAIN = 'dsh-bottom-info-bar-primary';
const ROW_NATIVE = 'dsh-bottom-info-bar-native';

const renderOnce = async function (scenario, fields, density) {
  const harness = await createBarHarness({
    density: density,
    provider: scenario.provider, model: scenario.model, modelName: scenario.modelName,
    handle: handleFor(scenario, fields, density),
    sessionStats: STATS, tokenUsage: TOKENS, contextPressure: PRESSURE,
  });
  const tree = await harness.pump();
  return { harness: harness, tree: tree };
};

(async function () {
try {
  const modern = await createBarHarness({
    nativeEntries: ['activity', 'usage'],
    handle: handleFor(SCENARIOS[1], allFieldsOn(), 'compact'),
    sessionStats: STATS, tokenUsage: TOKENS, contextPressure: PRESSURE,
    provider: SCENARIOS[1].provider, model: SCENARIOS[1].model,
  });
  let modernTree = await modern.pump();
  check('新版只渲染插件行，旧原生字段完全移除', modern.fieldsIn(modernTree, ROW_NATIVE).length === 0
    && modern.fieldsIn(modernTree, ROW_MAIN).includes('balance'), true);
  check('新版插件行恢复整栏切换：role / 键盘 / 提示 / 密度与无障碍状态齐全',
    modernTree.props['data-native-pills'] === 'true' && modernTree.props.role === 'button'
    && typeof modernTree.props.onClick === 'function' && typeof modernTree.props.onKeyDown === 'function'
    && typeof modernTree.props.title === 'string'
    && modernTree.props['data-density'] === 'compact' && modernTree.props['aria-pressed'] === false
    && modernTree.props['aria-labelledby'] === ROW_MAIN
    && modernTree.props['aria-describedby'] === 'dsh-bottom-info-bar-action', true);
  check('新版插件行的整栏点击切换带可关闭的键盘语义（Enter / 空格）',
    modernTree.props.onKeyDown({ key: 'Enter', preventDefault: function () {} }) === undefined, true);
  modern.setNativeEntries([]);
  modernTree = await modern.pump();
  check('原生入口卸载后恢复旧宿主统计和密度行为', modern.fieldsIn(modernTree, ROW_NATIVE).length > 0
    && modernTree.props.role === 'button', true);
  modern.setNativeEntries(['activity']);
  modernTree = await modern.pump();
  check('晚注册或只启用一个新版按钮也会移除重复行', modern.fieldsIn(modernTree, ROW_NATIVE).length === 0
    && modernTree.props['data-native-pills'] === 'true', true);
  modern.disposeNative();
  check('插件卸载时取消原生注册订阅', modern.nativeSubscribed(), false);

  // 两个原生按钮各自的开关：字段关闭 → documentElement 属性 → 样式只隐藏对应入口。
  const pillSwitches = await createBarHarness({
    nativeEntries: ['activity', 'usage'],
    handle: handleFor(SCENARIOS[1], allFieldsOn({ nativeActivity: false }), 'full'),
    sessionStats: STATS, tokenUsage: TOKENS, contextPressure: PRESSURE,
    provider: SCENARIOS[1].provider, model: SCENARIOS[1].model,
  });
  await pillSwitches.pump();
  check('关闭「会话统计」开关只隐藏 activity 原生入口', pillSwitches.nativeHidden() === 'activity', true);
  const bothPillsOff = await createBarHarness({
    nativeEntries: ['activity', 'usage'],
    handle: handleFor(SCENARIOS[1], allFieldsOn({ nativeActivity: false, nativeUsage: false }), 'full'),
    sessionStats: STATS, tokenUsage: TOKENS, contextPressure: PRESSURE,
    provider: SCENARIOS[1].provider, model: SCENARIOS[1].model,
  });
  await bothPillsOff.pump();
  check('两个原生按钮都关闭时隐藏属性同时列出 activity 与 usage', bothPillsOff.nativeHidden() === 'activity usage', true);
  const pillSwitchesOn = await createBarHarness({
    nativeEntries: ['activity', 'usage'],
    handle: handleFor(SCENARIOS[1], allFieldsOn(), 'full'),
    sessionStats: STATS, tokenUsage: TOKENS, contextPressure: PRESSURE,
    provider: SCENARIOS[1].provider, model: SCENARIOS[1].model,
  });
  await pillSwitchesOn.pump();
  check('默认（两个开关都开）不写隐藏属性，宿主按钮原样显示', pillSwitchesOn.nativeHidden() === null, true);

  const rolling = await renderOnce(SCENARIOS[1], allFieldsOn(), 'full');
  const rollingText = rolling.harness.titlesIn(rolling.tree, ROW_MAIN);
  check('近 30 天显示滚动累计而不是本月累计', rollingText.includes('40.500') && !rollingText.includes('20.500'), true);
  for (const scenario of SCENARIOS) {
    const fields = allFieldsOn();
    const full = await renderOnce(scenario, fields, 'full');
    const compact = await renderOnce(scenario, fields, 'compact');
    const fullMain = full.harness.fieldsIn(full.tree, ROW_MAIN);
    const compactMain = compact.harness.fieldsIn(compact.tree, ROW_MAIN);
    const compactNative = compact.harness.fieldsIn(compact.tree, ROW_NATIVE);
    console.log('      · ' + scenario.name + ' 简洁主行：' + compactMain.join(', '));

    // 装置自检：数据真的到位了、两种密度真的渲染成了不同模式（否则"两边都空"会假绿）
    check('[' + scenario.name + '] 装置自检：数据到位且两种密度不同',
      fullMain.length >= 4 && full.harness.densityOf(full.tree) === 'full' && compact.harness.densityOf(compact.tree) === 'compact', true);

    // ★ 本文件存在的理由
    check('[' + scenario.name + '] 主行字段集合两种密度完全相同（模式不参与字段显隐）', compactMain.join(',') === fullMain.join(','), true);
    // 该形态下"以前只有完整模式才显示"的那批字段，简洁模式必须真的出现
    check('[' + scenario.name + '] 简洁模式下这批字段全部渲染出来：' + scenario.expect.join(' / '),
      scenario.expect.every(function (id) { return compactMain.indexOf(id) !== -1; }), true);
    // 原生字段只进原生行，绝不混进主行
    check('[' + scenario.name + '] 原生统计字段只进原生行',
      ['turnsSteps', 'llmTime', 'toolTime', 'avgTTFT', 'outputSpeed', 'cacheHit', 'tokensIO'].every(function (id) {
        return compactNative.indexOf(id) !== -1 && full.harness.fieldsIn(full.tree, ROW_NATIVE).indexOf(id) !== -1
          && compactMain.indexOf(id) === -1;
      }), true);
    check('[' + scenario.name + '] 输出速率实际显示 250 tok/s',
      full.harness.textIn(full.tree, ROW_NATIVE).includes('250 tok/s'), true);
  }

  // 提醒字段属于主行，两种密度都在（用「更新失败」这条一次性提醒验证；失败原因走结构化 kind）
  const noticeScenario = {
    name: '提醒（更新失败）',
    provider: 'codex', model: 'gpt-5-codex', modelName: 'GPT 5 Codex',
    updateInfo: { current: '1.19.3', latest: '1.19.4', updateStatus: { lastError: 'integrity-mismatch' } },
    reply: SCENARIOS[0].reply,
  };
  const noticeSeen = [];
  for (const density of ['full', 'compact']) {
    const rendered = await renderOnce(noticeScenario, allFieldsOn(), density);
    noticeSeen.push(rendered.harness.fieldsIn(rendered.tree, ROW_MAIN).indexOf('updateFailure') !== -1);
  }
  check('提醒字段两种密度都出现（更新失败短标记）', noticeSeen.join(',') === 'true,true', true);

  // 订阅制模型位：用户报「选了 5.6 sol，信息栏还是老样子」—— 根因是只要 id_token 里有已识别的
  // 套餐档位，模型位就被档位顶掉（ChatGPT · Plus）。模型位现在只放模型，档位留在 hover 里。
  {
    const sub = await renderOnce(SCENARIOS[0], allFieldsOn(), 'compact');
    const mainText = sub.harness.textIn(sub.tree, ROW_MAIN);
    check('订阅制：模型位显示模型本身（GPT 5 Codex）而不是套餐档位 Plus；实渲染 → ' + mainText,
      mainText.indexOf('GPT 5 Codex') !== -1 && mainText.indexOf('Plus') === -1, true);
  }

  // 订阅额度耗尽：三个窗口都必须是 0%，不能因为「没有剩余额度」而整组消失。
  // 2026-10-25 用户报「周额度用完后信息栏就不显示了」；根因在 host 解析（status:'rate-limited' 被
  // 当成错误跳过），这里锁客户端侧：即便窗口值是 100% 已用，也照常渲染 0% 与「低」告警。
  {
    const exhaustedScenario = {
      name: '订阅制 · 额度全部耗尽',
      provider: 'opencode-go', model: 'deepseek-v4.1-flash', modelName: 'DeepSeek V4.1 Flash',
      reply: function (method) {
        if (method === 'getPricing') return jsonOk({ provider: 'opencode-go', model: 'deepseek-v4.1-flash', modelDisplay: 'DeepSeek V4.1 Flash', mode: 'flat', period: 'offpeak', prices: {}, nextSwitch: null });
        if (method === 'getBillingMode') return jsonOk({ provider: 'opencode-go', model: 'deepseek-v4.1-flash', mode: 'subscription' });
        if (method === 'getSubscriptionSnapshot') {
          return jsonOk({
            provider: 'opencode-go', source: 'opencode-go', plan: 'OpenCode Go', error: null,
            windows: [
              { key: 'five_hour', label: '5 小时', usedPercent: 100, resetsAt: NOW + 3 * 60 * MINUTE },
              { key: 'seven_day', label: '周', usedPercent: 100, resetsAt: NOW + 5 * DAY },
              { key: 'monthly', label: '月', usedPercent: 100, resetsAt: NOW + 20 * DAY },
            ],
          });
        }
        return null;
      },
    };
    const rendered = await renderOnce(exhaustedScenario, allFieldsOn(), 'compact');
    const fields = rendered.harness.fieldsIn(rendered.tree, ROW_MAIN);
    const text = rendered.harness.textIn(rendered.tree, ROW_MAIN);
    check('额度耗尽：三个窗口字段都仍渲染（整组不消失）',
      ['subWindow5h', 'subWindowWeek', 'subWindowMonth'].every(function (id) { return fields.indexOf(id) !== -1; }), true);
    check('额度耗尽：三个窗口都显示 0%（不是隐藏）', (text.match(/0%/g) || []).length === 3, true);
    check('额度耗尽：三个窗口都带「低」告警', (text.match(/低/g) || []).length === 3, true);
    check('额度耗尽：仍显示订阅服务名与模型；渲染文本 → ' + text,
      text.indexOf('OpenCode Go') !== -1 && text.indexOf('DeepSeek V4.1 Flash') !== -1, true);
  }

  // 内置账号未登录：走「账号未登录」引导，而不是套用 API Key 的「未配置 DEEPSEEK_API_KEY」
  {
    const accountScenario = {
      name: '余额制 · 内置账号未登录',
      provider: 'deepseek-account', model: 'deepseek-flash', modelName: 'DeepSeek V4 Flash',
      reply: function (method) {
        if (method === 'getPricing') return jsonOk({ provider: 'deepseek-account', model: 'deepseek-flash', providerDisplay: 'DeepSeek', modelDisplay: 'DeepSeek V4 Flash', mode: 'flat', period: 'offpeak', prices: {}, nextSwitch: null });
        if (method === 'getBillingMode') return jsonOk({ provider: 'deepseek-account', model: 'deepseek-flash', mode: 'balance' });
        if (method === 'getBalanceSnapshot') {
          return jsonOk({ provider: 'deepseek-account', displayName: 'DeepSeek', currency: 'CNY', data: null, error: { kind: 'no-key', code: 'balance.account-signed-out', message: '内置账号未登录' } });
        }
        return null;
      },
    };
    const rendered = await renderOnce(accountScenario, allFieldsOn(), 'compact');
    const text = rendered.harness.textIn(rendered.tree, ROW_MAIN);
    check('内置账号未登录：出现「账号未登录」，不套用 API Key 的未配置文案；实渲染 → ' + text,
      text.indexOf('账号未登录') !== -1 && text.indexOf('API_KEY') === -1, true);
  }

  // 反向锁：开关仍是唯一裁判 —— 关掉的字段两种密度都不许出现
  const offFields = allFieldsOn({ customText: false, mainTime: false, worldTime: false, expiry: false, subWindowWeek: false });
  const offFull = await renderOnce(SCENARIOS[0], offFields, 'full');
  const offCompact = await renderOnce(SCENARIOS[0], offFields, 'compact');
  const offFullMain = offFull.harness.fieldsIn(offFull.tree, ROW_MAIN);
  const offCompactMain = offCompact.harness.fieldsIn(offCompact.tree, ROW_MAIN);
  check('关掉的字段两种密度都不出现（开关仍是唯一裁判）',
    [offFullMain, offCompactMain].every(function (fields) {
      return ['customText', 'mainTime', 'worldTime', 'expiry', 'subWindowWeek'].every(function (id) { return fields.indexOf(id) === -1; });
    }), true);
  check('关掉部分字段后，两种密度的主行仍逐字相同', offCompactMain.join(',') === offFullMain.join(','), true);
  const ttftOff = await renderOnce(SCENARIOS[0], allFieldsOn({ avgTTFT: false }), 'full');
  const speedOff = await renderOnce(SCENARIOS[0], allFieldsOn({ outputSpeed: false }), 'full');
  check('首 token 时间和输出速率可分别通过原生字段开关隐藏',
    !ttftOff.harness.fieldsIn(ttftOff.tree, ROW_NATIVE).includes('avgTTFT')
      && ttftOff.harness.fieldsIn(ttftOff.tree, ROW_NATIVE).includes('outputSpeed')
      && !speedOff.harness.fieldsIn(speedOff.tree, ROW_NATIVE).includes('outputSpeed')
      && speedOff.harness.fieldsIn(speedOff.tree, ROW_NATIVE).includes('avgTTFT')
      && !speedOff.harness.textIn(speedOff.tree, ROW_NATIVE).includes('tok/s'), true);
} catch (error) {
  fail++;
  console.log('FAIL  装置抛错 → ' + (error && error.stack ? error.stack.split('\n').slice(0, 4).join(' | ') : String(error)));
}

// ---------- FIELD_MODES 双向锁（P1-19）：表与渲染分支互相 deputize ----------
// 正向：表里每个 id 必须在渲染层有门控（直接 fieldVisible 字面量 / 锚点参数 / WINDOW_META 间接三者之一）。
// 反向：渲染层每个 fieldVisible 字面量必须在表里（防手滑写错 id 导致开关管不住的字段）。
// 顺序不管——实际输出顺序由上面的渲染级断言覆盖，表只管归属。
try {
  const { FIELD_REGISTRY, FIELD_MODES } = require('../src/constants.js');
  const registryIds = FIELD_REGISTRY.map((f) => f.id);
  const modeUnion = [];
  for (const mode of ['native', 'balance', 'subscription', 'billing', 'trailing']) {
    for (const id of FIELD_MODES[mode]) if (modeUnion.indexOf(id) === -1) modeUnion.push(id);
  }
  // 提醒字段（2026-11-12 起无开关）：不在注册表，但仍在信息栏渲染 —— 只受数据条件触发。
  const NOTICE_RENDER_ONLY = ['refreshFailure', 'persistWarning', 'updateNotice', 'updateFailure', 'balanceError', 'usageError', 'noKeyHint', 'unmapped'];
  check('FIELD_MODES 并集 = 注册表 ∪ 提醒渲染位（提醒无开关不在注册表，其余不多不少）',
    registryIds.every((id) => modeUnion.indexOf(id) !== -1)
    && modeUnion.every((id) => registryIds.indexOf(id) !== -1 || NOTICE_RENDER_ONLY.indexOf(id) !== -1), true);
  const gateLiterals = [...clientSrc.matchAll(/fieldVisible\('([A-Za-z0-9]+)'\)/g)].map((m) => m[1]);
  const indirect = ['anchorGroup', 'subServiceGroup', 'billingServiceGroup', 'subWindow5h', 'subWindowDay', 'subWindowWeek', 'subWindowMonth'];
  check('渲染层门控字面量全部落在表里（防开关管不住的字段）',
    [...new Set(gateLiterals)].every((id) => modeUnion.indexOf(id) !== -1), true);
  check('锚点三字段走 anchorId 参数门控（非字面量，显式登记）',
    ['anchorGroup', 'subServiceGroup', 'billingServiceGroup'].every((id) => clientSrc.includes("pushIdentityGroups(groups, '" + id + "'")), true);
  check('订阅窗口四字段走 WINDOW_META 间接门控（非字面量，显式登记）',
    ['subWindow5h', 'subWindowDay', 'subWindowWeek', 'subWindowMonth'].every((id) => clientSrc.includes("'" + id + "'") && clientSrc.includes('windowMeta(')), true);
  const directGated = modeUnion.filter((id) => indirect.indexOf(id) === -1 && NOTICE_RENDER_ONLY.indexOf(id) === -1);
  check('表里其余每个 id 都在渲染层有直接门控',
    directGated.every((id) => gateLiterals.indexOf(id) !== -1), true);
  check('提醒字段无开关：渲染层不得出现它们的 fieldVisible 门控',
    NOTICE_RENDER_ONLY.every((id) => gateLiterals.indexOf(id) === -1), true);
} catch (error) {
  fail++;
  console.log('FAIL  FIELD_MODES 锁 → ' + (error && error.message ? error.message : String(error)));
}

console.log('\n结果：' + pass + ' PASS / ' + fail + ' FAIL');
process.exit(fail > 0 ? 1 : 0);
})();
