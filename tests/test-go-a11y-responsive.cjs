// DSH Go 设置页无障碍 / 响应式 P2 回归（2026-12-26 布局审计收尾）
// 覆盖：
//   ① Go 分段控件从 tablist/tab 改为 radiogroup/radio：aria-checked、roving tabindex、
//      方向键 / Home / End 移动焦点并选中、跳过 disabled、点击 / 禁用 / 非法 value 边界；
//   ② goNarrow 视口响应：matchMedia('(max-width: 360px)') 订阅与清理、旧环境 resize 回退、SSR 无 window；
//   ③ forced-colors：Go 分段选中态与开关选中态使用 Highlight / HighlightText / CanvasText；
//   ④ 触控命中区：不改变 30px 分段 / 32px 开关视觉高度，伪元素补到 ≥44px；
//   ⑤ 旧宿主显示货币兜底 <select> 补齐 .bib-set-display-currency 外观与焦点环。
// 用法：node tests/test-go-a11y-responsive.cjs（需先 node scripts/build.mjs，run-all 会自己 build）
'use strict';
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const clientSrc = fs.readFileSync(path.join(root, 'src', 'client-bundle.js'), 'utf8');
const builtClient = fs.readFileSync(path.join(root, 'lib', 'client.js'), 'utf8');

let pass = 0, fail = 0;
function check(label, actual, expected) {
  const ok = actual === expected;
  if (ok) { pass++; console.log('PASS  ' + label); }
  else { fail++; console.log('FAIL  ' + label + ' → 期望 ' + JSON.stringify(expected) + '，实际 ' + JSON.stringify(actual)); }
}

function extractFunctionFrom(source, name) {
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
}

// ---------- 测试用 React 桩（不依赖 node_modules；与 test-quota-display-mode.cjs 同思路） ----------
function makeReactStub() {
  const hooks = { refs: [], states: [], effects: [] };
  function createElement(type, props) {
    const copy = Object.assign({}, props || {});
    const children = Array.prototype.slice.call(arguments, 2);
    copy.children = children.length === 1 ? children[0] : children;
    return { type: type, props: copy };
  }
  const React = {
    createElement: createElement,
    useRef: function (initial) { const ref = { current: initial }; hooks.refs.push(ref); return ref; },
    useState: function (initial) {
      const state = { value: typeof initial === 'function' ? initial() : initial };
      hooks.states.push(state);
      return [state.value, function (next) { state.value = typeof next === 'function' ? next(state.value) : next; }];
    },
    useEffect: function (fn) { hooks.effects.push(fn()); },
  };
  return { React: React, hooks: hooks };
}

// ---------- ① Go 分段控件：radiogroup/radio + 键盘 ----------
const segSrc = extractFunctionFrom(clientSrc, 'bibSetGoSegKeyboardTarget') + '\n'
  + extractFunctionFrom(clientSrc, 'BibSetGoSegmented');
function makeSegmented() {
  const stub = makeReactStub();
  const api = new Function('React', segSrc + '\nreturn { target: bibSetGoSegKeyboardTarget, Segmented: BibSetGoSegmented };')(stub.React);
  return api;
}
function fakeNodes() {
  const map = {};
  const log = [];
  return {
    register: function (button, value) {
      const node = { value: value, focused: 0, focus: function () { this.focused++; log.push(value); } };
      map[value] = node;
      button.props.ref(node);
      return node;
    },
    map: map,
    log: log,
  };
}
const segApi = makeSegmented();

// 纯函数：方向、回绕、Home/End、跳过单项 disabled、非法当前值
const OPT2 = [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }];
const OPT3 = [{ value: 'a', label: 'A' }, { value: 'b', label: 'B', disabled: true }, { value: 'c', label: 'C' }];
check('① target: 不认识的键返回 null', segApi.target(OPT2, 'a', 'Tab'), null);
check('① target: 非数组 / 空数组返回 null', segApi.target(null, 'a', 'ArrowRight') === null && segApi.target([], 'a', 'ArrowRight') === null, true);
check('① target: ArrowRight 前进、ArrowLeft 后退', segApi.target(OPT2, 'a', 'ArrowRight').value === 'b' && segApi.target(OPT2, 'b', 'ArrowLeft').value === 'a', true);
check('① target: ArrowDown 等价 ArrowRight、ArrowUp 等价 ArrowLeft', segApi.target(OPT2, 'a', 'ArrowDown').value === 'b' && segApi.target(OPT2, 'b', 'ArrowUp').value === 'a', true);
check('① target: 两端回绕（b→a、a→b）', segApi.target(OPT2, 'b', 'ArrowRight').value === 'a' && segApi.target(OPT2, 'a', 'ArrowLeft').value === 'b', true);
check('① target: Home / End 取首尾', segApi.target(OPT3, 'c', 'Home').value === 'a' && segApi.target(OPT3, 'a', 'End').value === 'c', true);
check('① target: 跳过单项 disabled（A → ArrowRight 到 C；C → ArrowLeft 到 A）', segApi.target(OPT3, 'a', 'ArrowRight').value === 'c' && segApi.target(OPT3, 'c', 'ArrowLeft').value === 'a', true);
check('① target: 全部 disabled 返回 null', segApi.target([{ value: 'a', disabled: true }], 'a', 'ArrowRight'), null);
check('① target: 当前值不在可用项时右/下取首个可用、左/上取末个可用', segApi.target(OPT3, 'ghost', 'ArrowRight').value === 'a' && segApi.target(OPT3, 'ghost', 'ArrowLeft').value === 'c', true);

// 渲染语义：radiogroup / radio / aria-checked / roving tabindex / class 兼容
const calls = [];
const tree = segApi.Segmented({ options: OPT2, value: 'a', label: '方向', onChange: function (v) { calls.push(v); } });
const buttons = tree.props.children;
check('① 根节点 role=radiogroup，带 aria-label，仍是 .bib-go-seg', tree.props.role === 'radiogroup' && tree.props['aria-label'] === '方向' && tree.props.className === 'bib-go-seg', true);
check('① 不再输出 tablist / aria-selected / aria-controls', !JSON.stringify(tree).includes('tablist') && buttons.every(function (b) { return b.props['aria-selected'] === undefined && b.props['aria-controls'] === undefined; }), true);
check('① 每个选项 role=radio，aria-checked 只标选中项', buttons.length === 2 && buttons[0].props.role === 'radio' && buttons[0].props['aria-checked'] === true && buttons[1].props['aria-checked'] === false, true);
check('① roving tabindex：选中 0、未选中 -1', buttons[0].props.tabIndex === 0 && buttons[1].props.tabIndex === -1, true);
check('① 保留 .bib-go-seg-opt 与 .bib-go-seg-opt--active 类名', buttons[0].props.className === 'bib-go-seg-opt bib-go-seg-opt--active' && buttons[1].props.className === 'bib-go-seg-opt', true);
check('① type=button 且非禁用时 disabled=false', buttons.every(function (b) { return b.props.type === 'button' && b.props.disabled === false; }), true);
buttons[1].props.onClick();
buttons[0].props.onClick();
check('① 点击未选中项触发 onChange；点击当前项不重复触发', JSON.stringify(calls), '["b"]');

// 点击 / 键盘在禁用态不生效，焦点不移动
(function () {
  const c = [];
  const r = segApi.Segmented({ options: OPT2, value: 'a', label: '方向', disabled: true, onChange: function (v) { c.push(v); } });
  const bs = r.props.children;
  const fn = fakeNodes();
  fn.register(bs[0], 'a'); fn.register(bs[1], 'b');
  let prevented = 0;
  bs[0].props.onClick();
  bs[0].props.onKeyDown({ key: 'ArrowRight', preventDefault: function () { prevented++; } });
  check('① disabled=true：全部按钮 disabled、根 aria-disabled=true、无 onChange/焦点移动', bs.every(function (b) { return b.props.disabled === true; }) && r.props['aria-disabled'] === 'true' && c.length === 0 && fn.log.length === 0 && prevented === 0, true);
  check('① disabled=true 时 roving tabindex 仍按 active?0:-1 输出（不伪造额外 tab 停靠点）', bs[0].props.tabIndex === 0 && bs[1].props.tabIndex === -1, true);
})();

// 键盘：Right/Left/Up/Down/Home/End 移动焦点并选中；未识别键不拦截
(function () {
  const c = [];
  const OPT = [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }, { value: 'c', label: 'C' }];
  const r = segApi.Segmented({ options: OPT, value: 'b', label: '方向', onChange: function (v) { c.push(v); } });
  const bs = r.props.children;
  const fn = fakeNodes();
  fn.register(bs[0], 'a'); fn.register(bs[1], 'b'); fn.register(bs[2], 'c');
  let prevented = 0;
  const ev = function (key) { return { key: key, preventDefault: function () { prevented++; } }; };
  bs[1].props.onKeyDown(ev('ArrowRight'));
  bs[1].props.onKeyDown(ev('ArrowDown'));
  bs[1].props.onKeyDown(ev('ArrowLeft'));
  bs[1].props.onKeyDown(ev('ArrowUp'));
  bs[1].props.onKeyDown(ev('End'));
  bs[1].props.onKeyDown(ev('Home'));
  check('① 方向键 / Home / End 均 preventDefault 并交给 onChange', c.join(',') === 'c,c,a,a,c,a' && prevented === 6, true);
  check('① 每次移动先把焦点落到目标按钮（c/c/a/a/c/a）', fn.log.join(',') === 'c,c,a,a,c,a', true);
  const beforeLog = fn.log.length, beforeCalls = c.length, beforePrevented = prevented;
  bs[1].props.onKeyDown(ev('Tab'));
  bs[1].props.onKeyDown(ev('Enter'));
  bs[1].props.onKeyDown(null);
  check('① 未识别键 / 空事件不拦截、不选中、不挪焦点', fn.log.length === beforeLog && c.length === beforeCalls && prevented === beforePrevented, true);
})();

// 非法的 value 回退到首个可用项，保证总有一个 tab 停靠点（全组可 Tab 进入）
(function () {
  const r = segApi.Segmented({ options: OPT2, value: 'ghost', label: '方向', onChange: function () {} });
  const bs = r.props.children;
  check('① value 不在选项里：首项 aria-checked=true、tabIndex=0，其余 -1（滑块/键盘可达）', bs[0].props['aria-checked'] === true && bs[0].props.tabIndex === 0 && bs[1].props['aria-checked'] === false && bs[1].props.tabIndex === -1, true);
  check('① value 不在选项里时点击首项不重复触发（它已是视觉选中项）', (function () {
    let n = 0;
    const rr = segApi.Segmented({ options: OPT2, value: 'ghost', label: 'x', onChange: function () { n++; } });
    rr.props.children[0].props.onClick();
    return n;
  })(), 0);
})();

// 单项 disabled：不选中、不聚焦；点击被忽略；键盘从 A 跳到 C
(function () {
  const c = [];
  const r = segApi.Segmented({ options: OPT3, value: 'a', label: 'x', onChange: function (v) { c.push(v); } });
  const bs = r.props.children;
  check('① 单项 disabled：按钮 disabled=true、aria-checked=false、tabIndex=-1', bs[1].props.disabled === true && bs[1].props['aria-checked'] === false && bs[1].props.tabIndex === -1, true);
  const fn = fakeNodes();
  fn.register(bs[0], 'a'); fn.register(bs[2], 'c');
  bs[1].props.onClick();
  let prevented = 0;
  bs[0].props.onKeyDown({ key: 'ArrowRight', preventDefault: function () { prevented++; } });
  check('① 单项 disabled：点击无效；方向键跳过它选中 C 并聚焦 C', c.join(',') === 'c' && fn.log.join(',') === 'c' && prevented === 1, true);
})();

// ---------- ② goNarrow 视口响应 helper / hook ----------
const hookSrc = "const GO_NARROW_QUERY = '(max-width: 360px)';\n"
  + extractFunctionFrom(clientSrc, 'goNarrowViewport') + '\n'
  + extractFunctionFrom(clientSrc, 'subscribeGoNarrow') + '\n'
  + extractFunctionFrom(clientSrc, 'useGoNarrowViewport');

function makeMql(initial, legacy) {
  const mql = { matches: initial, listeners: [], removed: [], addEventListener: null, removeEventListener: null };
  if (legacy) {
    mql.addListener = function (cb) { mql.listeners.push(cb); };
    mql.removeListener = function (cb) { mql.removed.push(cb); mql.listeners = mql.listeners.filter(function (x) { return x !== cb; }); };
  } else {
    mql.addEventListener = function (type, cb) { if (type === 'change') mql.listeners.push(cb); };
    mql.removeEventListener = function (type, cb) { if (type === 'change') { mql.removed.push(cb); mql.listeners = mql.listeners.filter(function (x) { return x !== cb; }); } };
  }
  mql.set = function (next) { mql.matches = next; mql.listeners.slice().forEach(function (cb) { cb({ matches: next, media: '(max-width: 360px)' }); }); };
  return mql;
}
const hadWindow = Object.prototype.hasOwnProperty.call(globalThis, 'window');
const originalWindow = globalThis.window;
function withWindow(value, fn) {
  if (value === undefined) delete globalThis.window; else globalThis.window = value;
  try { return fn(); } finally {
    if (hadWindow) globalThis.window = originalWindow; else delete globalThis.window;
  }
}
function buildHook(React) {
  return new Function('React', hookSrc + '\nreturn { viewport: goNarrowViewport, subscribe: subscribeGoNarrow, hook: useGoNarrowViewport };')(React);
}
const pureHook = buildHook(makeReactStub().React);

check('② 无 window（SSR）→ false，订阅返回可安全调用的 noop', withWindow(undefined, function () {
  const cleanup = pureHook.subscribe(function () {});
  cleanup();
  return pureHook.viewport() === false && typeof cleanup === 'function';
}), true);
check('② matchMedia 优先：matches=true → true、false → false（不依赖 innerWidth）', withWindow({
  innerWidth: 900,
  matchMedia: function () { return { matches: true }; },
}, function () {
  const narrow = pureHook.viewport();
  globalThis.window.matchMedia = function () { return { matches: false }; };
  return narrow === true && pureHook.viewport() === false;
}), true);
check('② 旧环境无 matchMedia：按 innerWidth <= 360 判定，360 含入、361 排除', withWindow({ innerWidth: 360 }, function () { return pureHook.viewport(); }) === true
  && withWindow({ innerWidth: 361 }, function () { return pureHook.viewport(); }) === false
  && withWindow({ innerWidth: 320 }, function () { return pureHook.viewport(); }) === true, true);
check('② matchMedia 抛错 / 返回坏值时回退 innerWidth（不把页面判成永远宽屏）', (function () {
  const throwing = withWindow({ innerWidth: 320, matchMedia: function () { throw new Error('boom'); } }, function () { return pureHook.viewport(); });
  const broken = withWindow({ innerWidth: 320, matchMedia: function () { return {}; } }, function () { return pureHook.viewport(); });
  const wide = withWindow({ innerWidth: 800, matchMedia: function () { throw new Error('boom'); } }, function () { return pureHook.viewport(); });
  return throwing === true && broken === true && wide === false;
})(), true);

// subscribe 三条路径：现代 addEventListener / 旧 Safari addListener / 无 matchMedia 的 resize 回退
(function () {
  let mql = makeMql(false);
  let fired = 0;
  let cleanup;
  withWindow({ innerWidth: 900, matchMedia: function (q) { return q === '(max-width: 360px)' ? mql : null; } }, function () {
    cleanup = pureHook.subscribe(function () { fired++; });
    check('② 现代 matchMedia：注册 change 监听且只监听一次', mql.listeners.length === 1, true);
    mql.set(true);
    check('② 现代 matchMedia：change 事件触发 listener', fired === 1, true);
    cleanup();
    check('② 现代 matchMedia：卸载时 removeEventListener 同一 listener', mql.listeners.length === 0 && mql.removed.length === 1, true);
  });
  mql = makeMql(true, true);
  fired = 0;
  withWindow({ innerWidth: 320, matchMedia: function () { return mql; } }, function () {
    cleanup = pureHook.subscribe(function () { fired++; });
    check('② 旧 Safari：没有 addEventListener 时走 addListener', mql.listeners.length === 1, true);
    mql.set(false);
    check('② 旧 Safari：旧 change 事件触发 listener', fired === 1, true);
    cleanup();
    check('② 旧 Safari：卸载时 removeListener 同一 listener', mql.listeners.length === 0 && mql.removed.length === 1, true);
  });
  let resizeFired = 0, resizeAdded = 0, resizeRemoved = 0;
  const fakeWin = {
    innerWidth: 390,
    addEventListener: function (type, cb) { if (type === 'resize') { resizeAdded++; fakeWin.cb = cb; } },
    removeEventListener: function (type, cb) { if (type === 'resize' && cb === fakeWin.cb) { resizeRemoved++; } },
  };
  withWindow(fakeWin, function () {
    cleanup = pureHook.subscribe(function () { resizeFired++; });
    check('② 无 matchMedia：回退 window resize 监听', resizeAdded === 1 && typeof fakeWin.cb === 'function', true);
    fakeWin.innerWidth = 320;
    fakeWin.cb();
    check('② 无 matchMedia：resize 事件触发 listener', resizeFired === 1 && pureHook.viewport() === true, true);
    cleanup();
    check('② 无 matchMedia：卸载时 removeEventListener resize', resizeRemoved === 1, true);
  });
  let throwResizeAdded = 0, throwCleanup;
  const throwWin = {
    innerWidth: 320,
    matchMedia: function () { throw new Error('unsupported'); },
    addEventListener: function (type) { if (type === 'resize') throwResizeAdded++; },
    removeEventListener: function () {},
  };
  withWindow(throwWin, function () {
    throwCleanup = pureHook.subscribe(function () {});
    check('② matchMedia 抛错：订阅回退 resize，不抛错', throwResizeAdded === 1 && typeof throwCleanup === 'function', true);
    throwCleanup();
  });
})();

// hook 行为：状态初始读视口、change→setState、卸载清理；无 matchMedia 走 resize；SSR 安全
(function () {
  let mql = makeMql(false);
  const stub = makeReactStub();
  const win = { innerWidth: 900, matchMedia: function () { return mql; } };
  const value = withWindow(win, function () {
    const api = buildHook(stub.React);
    const initial = api.hook();
    const state = stub.hooks.states[0];
    check('② hook：初始值来自 goNarrowViewport（宽屏 false）', initial === false && state.value === false, true);
    check('② hook：effect 已订阅 change 且建立清理函数', mql.listeners.length === 1 && typeof stub.hooks.effects[0] === 'function', true);
    mql.set(true);
    check('② hook：视口跨 360 变窄（change）→ state 变 true，触发金额格式重算', state.value === true, true);
    stub.hooks.effects[0]();
    check('② hook：卸载清理后不再监听 change', mql.listeners.length === 0, true);
    return initial;
  });
  // 无 matchMedia 的 resize 回退：初始 390 宽，收到 resize 后 innerWidth=320 → 状态翻转
  const stub2 = makeReactStub();
  const fakeWin = {
    innerWidth: 390,
    addEventListener: function (type, cb) { if (type === 'resize') fakeWin.cb = cb; },
    removeEventListener: function () {},
  };
  withWindow(fakeWin, function () {
    const api = buildHook(stub2.React);
    const initial = api.hook();
    const state = stub2.hooks.states[0];
    fakeWin.innerWidth = 320;
    fakeWin.cb();
    check('② hook（旧环境回退 resize）：初始宽屏 false，resize 到 320 后变 true', initial === false && state.value === true, true);
    stub2.hooks.effects[0]();
  });
  // SSR：无 window 时 hook 返回 false 且不抛错，清理安全
  const stub3 = makeReactStub();
  withWindow(undefined, function () {
    const api = buildHook(stub3.React);
    const result = api.hook();
    check('② hook（SSR / 无 window）：返回 false、不抛错、清理安全', result === false && stub3.hooks.states[0].value === false && typeof stub3.hooks.effects[0] === 'function', true);
    stub3.hooks.effects[0]();
  });
})();

// 源码接线守卫：组件用响应式 hook，不再保留旧的一次性 innerWidth 快照；金额仍消费该状态
check('② 组件接线：BottomInfoBar 使用 useGoNarrowViewport()', (clientSrc.match(/const goNarrow = useGoNarrowViewport\(\);/g) || []).length === 1
  && !clientSrc.includes('const goNarrow = (function () { try { return typeof window !== \'undefined\''), true);
const goNarrowIdx = clientSrc.indexOf('const goNarrow = useGoNarrowViewport();');
const earlyReturnIdx = clientSrc.indexOf('if (infoBarShouldRemoveAll(removalRegistry, fieldVisible)');
check('② 组件接线：hook 在首个条件早退之前调用（hooks 顺序稳定）', goNarrowIdx > 0 && earlyReturnIdx > goNarrowIdx, true);
check('② 金额格式仍消费 goNarrow 状态（窄屏 compact+shrink、宽屏 full+shrink）',
  clientSrc.includes("if (goNarrow) { const compact = goMoneyCompact(currency, value); return { text: compact, shrink: compact.length > 8 }; }")
  && clientSrc.includes("const full = goMoneyFull(currency, value);") && clientSrc.includes("return { text: full, shrink: full.length > 10 };"), true);

// ---------- ③ / ④ / ⑤ CSS 静态守卫 ----------
function extractCss() {
  const start = clientSrc.indexOf('function bibSetInstallStyles');
  const tpl = clientSrc.indexOf('style.textContent = `', start);
  const end = clientSrc.indexOf('`;', tpl);
  if (start < 0 || tpl < 0 || end < 0) throw new Error('未能定位设置页样式表');
  return clientSrc.slice(tpl + 'style.textContent = `'.length, end);
}
const rawCss = extractCss();
const cssOnly = rawCss.replace(/\/\*[\s\S]*?\*\//g, '');
function cssBlock(selector) {
  const i = cssOnly.indexOf(selector + ' {');
  if (i < 0) return '';
  const open = cssOnly.indexOf('{', i);
  const close = cssOnly.indexOf('}', open);
  return cssOnly.slice(open + 1, close);
}
const goSegBase = cssBlock(':root[data-dsh-go-island] .bib-go-seg');
const goSegOpt = cssBlock(':root[data-dsh-go-island] .bib-go-seg-opt');
const goSwitch = cssBlock(':root[data-dsh-go-island] .bib-go-switch');

// ③ forced-colors
check('③ Go 分段选中态：forced-colors 走 Highlight / HighlightText + forced-color-adjust:none',
  cssOnly.includes(':root[data-dsh-app-layout] .bib-go-seg-opt--active, :root[data-dsh-go-island] .bib-go-seg-opt--active { forced-color-adjust: none; background: Highlight; color: HighlightText; }'), true);
check('③ Go 开关选中态：forced-colors 背景 Highlight + CanvasText 内描边',
  cssOnly.includes(':root[data-dsh-app-layout] .bib-go-switch--on, :root[data-dsh-go-island] .bib-go-switch--on { forced-color-adjust: none; background: Highlight; box-shadow: inset 0 0 0 1px CanvasText; }'), true);
check('③ Go 开关滑块：forced-colors 反转色 HighlightText / Highlight',
  cssOnly.includes(':root[data-dsh-app-layout] .bib-go-switch--on .bib-go-switch-thumb, :root[data-dsh-go-island] .bib-go-switch--on .bib-go-switch-thumb { forced-color-adjust: none; background: HighlightText; color: Highlight; }'), true);
check('③ Go 分段键盘焦点环：正常主题 accent、forced-colors 用 CanvasText',
  cssOnly.includes(':root[data-dsh-app-layout] .bib-go-seg-opt:focus-visible, :root[data-dsh-go-island] .bib-go-seg-opt:focus-visible { outline: 2px solid var(--dshgo-accent); outline-offset: 1px; }')
  && cssOnly.includes(':root[data-dsh-app-layout] .bib-go-seg-opt:focus-visible, :root[data-dsh-go-island] .bib-go-seg-opt:focus-visible { outline-color: CanvasText; }'), true);
check('③ forced-colors 规则排在基础 Go 视觉规则之后（同特异性下真正覆盖）', (function () {
  const baseActive = cssOnly.indexOf(':root[data-dsh-go-island] .bib-go-seg-opt--active');
  const fcActive = cssOnly.indexOf(':root[data-dsh-go-island] .bib-go-seg-opt--active { forced-color-adjust: none;');
  const baseSwitch = cssOnly.indexOf(':root[data-dsh-go-island] .bib-go-switch--on { background: var(--dshgo-accent);');
  const fcSwitch = cssOnly.indexOf(':root[data-dsh-go-island] .bib-go-switch--on { forced-color-adjust: none;');
  return baseActive >= 0 && fcActive > baseActive && baseSwitch >= 0 && fcSwitch > baseSwitch;
})(), true);
check('③ 原有桌面兜底分段 forced-colors 规则保持原样',
  cssOnly.includes('@media (forced-colors: active) { .bib-set-quota-mode-opt[aria-checked="true"] { forced-color-adjust: none; background: Highlight; color: HighlightText; } }'), true);

// ④ 触控命中区：只加伪元素/定位，不改视觉高度
check('④ 分段选项保留 30px 视觉高度且新增 position:relative（供 ::after 定位）', goSegOpt.includes('position: relative;') && goSegOpt.includes('min-height: var(--dshgo-seg-thumb, 30px);') && !goSegOpt.includes('min-height: 44px'), true);
check('④ 分段槽仍为 36px 最小高度（未把轨道/min-height 撑到 44px）', goSegBase.includes('min-height: var(--dshgo-seg-h, 36px);') && !goSegBase.includes('min-height: 44px'), true);
check('④ 分段命中区：::after 垂直补到 max(100%, 44px)、不改变宽度/布局',
  cssOnly.includes(':root[data-dsh-app-layout] .bib-go-seg-opt::after, :root[data-dsh-go-island] .bib-go-seg-opt::after { content: ""; position: absolute; left: 0; right: 0; top: 50%; height: 44px; height: max(100%, 44px); transform: translateY(-50%); }'), true);
check('④ 开关仍为 52×32 视觉几何（未改高度/宽度）', goSwitch.includes('width: var(--dshgo-switch-w, 52px);') && goSwitch.includes('height: var(--dshgo-switch-h, 32px);') && !goSwitch.includes('min-height: 44px'), true);
check('④ 开关命中区：::after 扩到宽 ≥44、高 44，不占布局',
  cssOnly.includes(':root[data-dsh-app-layout] .bib-go-switch::after, :root[data-dsh-go-island] .bib-go-switch::after { content: ""; position: absolute; left: 50%; top: 50%; width: 44px; width: max(100%, 44px); height: 44px; transform: translate(-50%, -50%); }'), true);

// ⑤ 旧宿主显示货币兜底 <select>
const tzDecls = cssBlock('.bib-set-time-zone').split(';').map(function (d) { return d.trim(); }).filter(Boolean);
const langDecls = cssBlock('.bib-set-language').split(';').map(function (d) { return d.trim(); }).filter(Boolean);
const currencyDecls = cssBlock('.bib-set-display-currency').split(';').map(function (d) { return d.trim(); }).filter(Boolean);
check('⑤ .bib-set-display-currency 补齐独立样式块，几何与 .bib-set-language 完全一致', currencyDecls.length > 0 && JSON.stringify(currencyDecls) === JSON.stringify(langDecls), true);
check('⑤ .bib-set-display-currency 与 .bib-set-time-zone 声明一致（32px 高 / --bib-input-radius / 0.5px border-l4 / layer-1 底）', JSON.stringify(currencyDecls) === JSON.stringify(tzDecls), true);
check('⑤ 兜底货币下拉进入 :focus-visible 焦点轮廓组', cssOnly.includes('.bib-set-language:focus-visible, .bib-set-display-currency:focus-visible { outline: 2px solid var(--bib-set-brand); outline-offset: 1px; }'), true);
check('⑤ 只是兜底外观类：原生 Menu 分支不挂 .bib-set-display-currency（fallbackClassName 仍为 2 处，全在 bibSetDshGoPage/桌面区调用点）',
  (clientSrc.match(/fallbackClassName: 'bib-set-display-currency'/g) || []).length === 2
  && (clientSrc.match(/\.bib-set-display-currency\s*\{/g) || []).length === 1
  && extractFunctionFrom(clientSrc, 'bibSetSelect').indexOf('if (!BIB_SET_NATIVE_MENU)') !== -1, true);

// 构建产物同步（防止只改 src 没 build）
check('构建产物 lib/client.js 含全部新逻辑与样式（src → lib 同步）',
  builtClient.includes('function useGoNarrowViewport()')
  && builtClient.includes("role: 'radiogroup'")
  && builtClient.includes('.bib-go-switch::after')
  && builtClient.includes('.bib-set-display-currency { box-sizing: border-box;')
  && builtClient.includes('background: HighlightText; color: Highlight;'), true);

console.log('\n结果：' + pass + ' PASS / ' + fail + ' FAIL');
process.exit(fail > 0 ? 1 : 0);
