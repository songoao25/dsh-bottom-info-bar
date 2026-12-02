// Bottom Info Bar — issue #341：桌面信息栏直接显示「今天花费」
// 用法：先 npm run build（装置跑的是 lib/client.js），再 node tests/test-desktop-today-spend.cjs
// （全量入口 tests/run-all.mjs 会先构建，不用手工跑。）
//
// 锁四件事：① 桌面主行渲染今天花费，且紧跟「会话」花费之后；② 数值取 usage.todaySpend
// （与悬停「今天」行同源同值）；③ 关掉开关后不渲染；④ 两种密度都显示。
// 另锁两件：⑤ todaySpend 为 null 不渲染、不占位，为 0 显示 ¥0.000（与新会话同口径）；
// ⑥ 订阅·充值余额形态同样受益（与 sessionCost 共用 pushSessionCost）；
// ⑦ 桌面设置页列出今天花费（计入「已启用 N 项」），近 30 天仍只留 DSH Go。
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

// ---------- 装置（与 tests/test-display-model.cjs 同一套 React 桩） ----------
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
  const pump = async function () {
    let tree = null;
    for (let i = 0; i < 6; i++) {
      tree = render();
      runEffects();
      await flush();
    }
    return tree;
  };
  const textOf = function (node) {
    if (node === null || node === undefined || typeof node === 'boolean') return '';
    if (typeof node === 'string' || typeof node === 'number') return String(node);
    if (Array.isArray(node)) return node.map(textOf).join('');
    return textOf(node.props.children);
  };
  return {
    pump: pump,
    titlesIn: function (tree, rowId) {
      const host = nodes(tree).find(function (n) { return n.props && n.props.id === rowId; });
      return host ? nodes(host).map(function (n) { return n.props && n.props.title || ''; }).join('\n') : '';
    },
    textIn: function (tree, rowId) {
      const host = nodes(tree).filter(function (n) { return n.props && n.props.id === rowId; })[0];
      return host ? textOf(host) : '';
    },
    fieldsIn: function (tree, rowId) {
      const host = nodes(tree).filter(function (n) { return n.props && n.props.id === rowId; })[0];
      if (!host) return [];
      return nodes(host).map(function (n) { return n.props && n.props['data-field']; })
        .filter(function (value) { return typeof value === 'string'; });
    },
  };
}

// ---------- 场景 ----------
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
const UPDATE_INFO = { current: '1.19.3', latest: '1.19.3', updateStatus: { lastError: null } };
const STATS = { turns: 3, steps: 7, llmMs: 1200, toolMs: 400, ttftMs: 300, ttftSteps: 3, decodeMs: 2000, decodeTokens: 500 };
const TOKENS = { inputTokens: 10000, outputTokens: 2000, cacheReadTokens: 6000 };
const PRESSURE = { projectedTokens: 45000, contextWindow: 200000 };
const ROW_MAIN = 'dsh-bottom-info-bar-primary';

const usageWith = function (todaySpend) {
  return { currentSession: { costs: { CNY: 0.123 } }, todaySpend: todaySpend, monthSpend: 20.5, last30dSpend: 40.5, totalSpend: 300.5, persistence: { state: 'ok' } };
};

const BALANCE = {
  name: '余额制（DeepSeek 形态）',
  provider: 'deepseek', model: 'deepseek-chat', modelName: 'DeepSeek Chat',
  reply: function (method) {
    if (method === 'getPricing') return jsonOk({ provider: 'deepseek', model: 'deepseek-chat', modelDisplay: 'DeepSeek Chat', mode: 'peak-valley', period: 'peak', prices: { inputCacheMiss: 2, inputCacheHit: 0.5, output: 8 }, nextSwitch: { at: NOW + 90 * MINUTE, atLabel: '23:30' } });
    if (method === 'getBillingMode') return jsonOk({ provider: 'deepseek', model: 'deepseek-chat', mode: 'balance' });
    if (method === 'getBalanceSnapshot') return jsonOk({ currency: 'CNY', data: { total: 12.34 } });
    return null;
  },
};

// 订阅·充值余额形态（智谱按量账户）：无额度窗口、有 sub.balance → 走 pushSessionCost。
const SUB_RECHARGE = {
  name: '订阅制 · 充值余额（智谱按量形态）',
  provider: 'zai', model: 'glm-4-plus', modelName: 'GLM-4 Plus',
  reply: function (method) {
    if (method === 'getPricing') return jsonOk({ provider: 'zai', model: 'glm-4-plus', modelDisplay: 'GLM-4 Plus', mode: 'flat', period: 'offpeak', prices: {}, nextSwitch: null });
    if (method === 'getBillingMode') return jsonOk({ provider: 'zai', model: 'glm-4-plus', mode: 'subscription' });
    if (method === 'getSubscriptionSnapshot') return jsonOk({ balance: 88.8, plan: '按量计费', source: 'zai', error: null });
    return null;
  },
};

function handleFor(scenario, fields, density, usage) {
  return function (method) {
    if (method === 'getConfig') return jsonOk({ infoDensity: density, displayMode: 'auto', alertThreshold: 20 });
    if (method === 'getFieldConfig') return jsonOk(FIELD_CONFIG(fields));
    if (method === 'getUsageSummary') return jsonOk(usage);
    if (method === 'getUpdateInfo') return jsonOk(UPDATE_INFO);
    return scenario.reply(method) || jsonOk(null);
  };
}

const renderOnce = async function (scenario, fields, density, usage) {
  const harness = await createBarHarness({
    density: density,
    provider: scenario.provider, model: scenario.model, modelName: scenario.modelName,
    handle: handleFor(scenario, fields, density, usage),
    sessionStats: STATS, tokenUsage: TOKENS, contextPressure: PRESSURE,
  });
  const tree = await harness.pump();
  return { harness: harness, tree: tree };
};

const rightAfterSession = function (fields) {
  return fields.indexOf('todaySpend') === fields.indexOf('sessionCost') + 1;
};

(async function () {
try {
  // ① 桌面主行渲染且紧跟「会话」之后；④ 两种密度都显示
  for (const density of ['full', 'compact']) {
    const rendered = await renderOnce(BALANCE, allFieldsOn(), density, usageWith(1.5));
    const fields = rendered.harness.fieldsIn(rendered.tree, ROW_MAIN);
    check('[余额制 · ' + density + '] 主行渲染今天花费，紧跟本会话花费之后：' + fields.join(','),
      fields.includes('sessionCost') && rightAfterSession(fields), true);
  }

  // ② 数值取 usage.todaySpend（¥1.500），与悬停「今天」行同源同值
  {
    const rendered = await renderOnce(BALANCE, allFieldsOn(), 'full', usageWith(1.5));
    const text = rendered.harness.textIn(rendered.tree, ROW_MAIN);
    check('[余额制] 主行可见「今天¥1.500」（数值取 usage.todaySpend）：' + text,
      text.includes('今天¥1.500'), true);
    const titles = rendered.harness.titlesIn(rendered.tree, ROW_MAIN);
    check('[余额制] 悬停「今天」行也是 ¥1.500（主行与悬停同源同值）',
      titles.includes('今天 ¥1.500'), true);
  }

  // ③ 关掉开关后不渲染（两种密度）
  for (const density of ['full', 'compact']) {
    const rendered = await renderOnce(BALANCE, allFieldsOn({ todaySpend: false }), density, usageWith(1.5));
    const fields = rendered.harness.fieldsIn(rendered.tree, ROW_MAIN);
    const text = rendered.harness.textIn(rendered.tree, ROW_MAIN);
    check('[余额制 · ' + density + '] 关掉「今天花费」开关后不渲染',
      !fields.includes('todaySpend') && !text.includes('¥1.500'), true);
  }

  // ⑤ todaySpend 为 null 时不渲染、不占位；为 0 时显示 ¥0.000
  {
    const rendered = await renderOnce(BALANCE, allFieldsOn(), 'full', usageWith(null));
    const fields = rendered.harness.fieldsIn(rendered.tree, ROW_MAIN);
    check('[余额制] todaySpend 为 null 时不渲染、不占位（本会话仍在）',
      !fields.includes('todaySpend') && fields.includes('sessionCost'), true);
    const zero = await renderOnce(BALANCE, allFieldsOn(), 'full', usageWith(0));
    const zeroText = zero.harness.textIn(zero.tree, ROW_MAIN);
    check('[余额制] todaySpend 为 0 时显示「今天¥0.000」（与新会话 ¥0.000 同口径）：' + zeroText,
      zeroText.includes('今天¥0.000'), true);
  }

  // ⑥ 订阅·充值余额形态同样受益（共用 pushSessionCost）
  {
    const rendered = await renderOnce(SUB_RECHARGE, allFieldsOn(), 'full', usageWith(1.5));
    const fields = rendered.harness.fieldsIn(rendered.tree, ROW_MAIN);
    check('[订阅·充值余额] 主行同样出现本会话花费与今天花费（紧跟）：' + fields.join(','),
      fields.includes('sessionCost') && rightAfterSession(fields), true);
  }
} catch (error) {
  fail++;
  console.log('FAIL  装置抛错 → ' + (error && error.stack ? error.stack.split('\n').slice(0, 4).join(' | ') : String(error)));
}

// ---------- ⑦ 注册表与设置页清单（静态） ----------
try {
  const { FIELD_REGISTRY } = require('../src/constants.js');
  const today = FIELD_REGISTRY.find((f) => f.id === 'todaySpend');
  const month = FIELD_REGISTRY.find((f) => f.id === 'last30dSpend');
  check('注册表：todaySpend 不再 goOnly（桌面有渲染分支）', today && today.goOnly !== true, true);
  check('注册表：last30dSpend 仍 goOnly（只留 DSH Go 宽屏）', month && month.goOnly === true, true);
  check('注册表：todaySpend 仍在通用小节（桌面设置页「通用显示项」）', today && today.section === 'common', true);

  // 从源码抽出设置页清单函数：桌面页含今天花费、不含近 30 天；Go 页两者都有。
  const extractFunctionFrom = function (source, name) {
    const start = source.indexOf('function ' + name);
    if (start < 0) throw new Error('未找到 function ' + name);
    let depth = 0, i = start, inStr = null;
    while (i < source.length) {
      const c = source[i];
      if (inStr) {
        if (c === '\\') { i += 2; continue; }
        if (c === inStr) inStr = null;
      } else if (c === '"' || c === "'" || c === '`') {
        inStr = c;
      } else if (c === '{') depth++;
      else if (c === '}') { depth--; if (depth === 0) break; }
      i++;
    }
    return source.slice(start, i + 1);
  };
  const nativePillFields = new Function('return (' + /const NATIVE_PILL_FIELDS = (\[[\s\S]*?\]);/.exec(clientSrc)[1] + ');')();
  const settingsFieldsForHost = new Function('FIELD_REGISTRY', 'NATIVE_PILL_FIELDS', 'return (' + extractFunctionFrom(clientSrc, 'settingsFieldsForHost') + ');')(FIELD_REGISTRY, nativePillFields);
  const settingsFieldsForPage = new Function('settingsFieldsForHost',
    'return (' + extractFunctionFrom(clientSrc, 'settingsFieldsForPage') + ');')(settingsFieldsForHost);
  check('桌面设置页清单含今天花费（计入「已启用 N 项」）',
    settingsFieldsForPage(true).some((f) => f.id === 'todaySpend')
    && settingsFieldsForPage(false).some((f) => f.id === 'todaySpend'), true);
  check('桌面设置页清单仍不含近 30 天花费',
    !settingsFieldsForPage(true).some((f) => f.id === 'last30dSpend')
    && !settingsFieldsForPage(false).some((f) => f.id === 'last30dSpend'), true);
  check('Go 配置页清单仍含今天花费与近 30 天花费',
    settingsFieldsForHost(true).some((f) => f.id === 'todaySpend')
    && settingsFieldsForHost(true).some((f) => f.id === 'last30dSpend'), true);
} catch (error) {
  fail++;
  console.log('FAIL  注册表 / 设置页清单 → ' + (error && error.message ? error.message : String(error)));
}

console.log('\n结果：' + pass + ' PASS / ' + fail + ' FAIL');
process.exit(fail > 0 ? 1 : 0);
})();
