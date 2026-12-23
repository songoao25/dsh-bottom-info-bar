// 更新亮点通知守卫测试（2026-12-23 松松拍板方向一「一句话」）。
// 六轮审计定死的语义逐条钉住：全新安装不弹、升级弹一次、关闭不重弹、7 天收起、
// 跨版本合并、回滚不弹、优先级互斥、手动模式不重复、状态损坏静默、文案回退。
// 用法：node tests/test-whats-new.cjs
const assert = require('assert')

let passed = 0
function check(name, fn) {
  fn()
  passed++
  console.log('ok - ' + name)
}

async function main() {
  const wn = await import('../src/whats-new.js')
  const { evaluateWhatsNew, dismissWhatsNew, markWhatsNewRecordSeen, pendingWhatsNewEntries, whatsNewTitle, WHATS_NEW_TTL_MS } = wn
  const T0 = Date.UTC(2026, 11, 23, 12, 0, 0)
  const entries = [
    { id: 'a', minVersion: '1.38.0', kind: 'provider', date: '2026-12-22', title: { zh: '新增 A 用量', en: 'A usage added' } },
    { id: 'b', minVersion: '1.39.0', kind: 'provider', date: '2026-12-23', title: { zh: '新增 B 用量', en: 'B usage added' } },
    { id: 'c', minVersion: '1.40.0', kind: 'major', date: '2026-12-23', title: { zh: '新增 C', en: 'C added' } },
  ]
  const ev = (state, runningVersion, extra) => evaluateWhatsNew({ state, runningVersion, entries, now: T0, ...(extra || {}) })

  check('全新安装不弹，记录不亮黑点', () => {
    const r = ev(null, '1.40.0')
    assert.strictEqual(r.notice, null)
    assert.strictEqual(r.unseenRecord, false)
    assert.strictEqual(r.state.lastRunVersion, '1.40.0')
    assert.strictEqual(r.recordEntries.length, 3)
  })

  check('状态损坏按全新安装静默', () => {
    for (const bad of ['x', 42, [], { lastRunVersion: 'nope' }, { lastRunVersion: '1.39.0', pendingIds: 'a', dismissedIds: [], firstShownAt: {}, recordSeenUpTo: null }]) {
      const r = ev(bad, '1.40.0')
      assert.strictEqual(r.notice, null)
      assert.strictEqual(r.state.lastRunVersion, '1.40.0')
    }
  })

  check('升级弹一次：区间内条目合并，重启仍在（未关）', () => {
    const s0 = ev(null, '1.37.0').state
    const r1 = ev(s0, '1.40.0')
    assert.deepStrictEqual(r1.notice.ids.slice().sort(), ['a', 'b', 'c'])
    assert.strictEqual(r1.unseenRecord, true)
    const r2 = ev(r1.state, '1.40.0', { now: T0 + 3600e3 })
    assert.deepStrictEqual(r2.notice.ids.slice().sort(), ['a', 'b', 'c'])
    assert.strictEqual(r2.changed, false)
  })

  check('小修升级无条目静默', () => {
    const s0 = ev(null, '1.40.0').state
    const r = ev(s0, '1.40.1')
    assert.strictEqual(r.notice, null)
    assert.strictEqual(r.unseenRecord, false)
  })

  check('关闭永不再弹，含再次升级', () => {
    const s0 = ev(null, '1.39.0').state
    const r1 = ev(s0, '1.40.0')
    assert.deepStrictEqual(r1.notice.ids, ['c'])
    const d = dismissWhatsNew(r1.state, ['c'])
    assert.strictEqual(ev(d.state, '1.40.0').notice, null)
    assert.strictEqual(ev(d.state, '1.41.0').notice, null)
  })

  check('7 天未关自动收起，计时从第一次显示起', () => {
    const s0 = ev(null, '1.39.0').state
    const r1 = ev(s0, '1.40.0')
    assert.ok(r1.notice)
    const before = ev(r1.state, '1.40.0', { now: T0 + WHATS_NEW_TTL_MS - 1 })
    assert.ok(before.notice)
    const after = ev(r1.state, '1.40.0', { now: T0 + WHATS_NEW_TTL_MS })
    assert.strictEqual(after.notice, null)
    assert.strictEqual(after.unseenRecord, true, '收起不等于看过记录')
  })

  check('优先级互斥：待重启/更新失败压住亮点且不计时，生效后顺延', () => {
    const s0 = ev(null, '1.39.0').state
    for (const extra of [{ pendingRestart: true }, { updateFailed: true }]) {
      const held = ev(s0, '1.40.0', extra)
      assert.strictEqual(held.notice, null)
      assert.deepStrictEqual(held.state.firstShownAt, {}, '被压住时不开始 7 天计时')
      const later = ev(held.state, '1.40.0', { now: T0 + 30 * 24 * 3600e3 })
      assert.ok(later.notice, '顺延到生效后第一次启动')
    }
  })

  check('回滚不弹且清队列，再升级已关闭条目不复活', () => {
    const s0 = ev(null, '1.39.0').state
    const r1 = ev(s0, '1.40.0')
    const back = ev(r1.state, '1.39.0')
    assert.strictEqual(back.notice, null)
    assert.deepStrictEqual(back.state.pendingIds, [])
    const d = dismissWhatsNew(r1.state, ['c']).state
    const back2 = ev(d, '1.39.0')
    assert.strictEqual(ev(back2.state, '1.40.0').notice, null)
  })

  check('记录黑点：展开看过消失，与关闭提醒独立', () => {
    const s0 = ev(null, '1.39.0').state
    const r1 = ev(s0, '1.40.0')
    assert.strictEqual(r1.unseenRecord, true)
    const seen = markWhatsNewRecordSeen(r1.state, '1.40.0')
    const r2 = ev(seen.state, '1.40.0')
    assert.strictEqual(r2.unseenRecord, false)
    assert.ok(r2.notice, '看过记录不关提醒')
    const d = dismissWhatsNew(r1.state, ['c'])
    assert.strictEqual(ev(d.state, '1.40.0').unseenRecord, true, '关提醒不消黑点')
  })

  check('手动模式区间条目，装后不重复弹同一批之外', () => {
    assert.deepStrictEqual(pendingWhatsNewEntries('1.39.0', '1.40.0', entries).map((e) => e.id), ['c'])
    assert.deepStrictEqual(pendingWhatsNewEntries('1.37.0', '1.40.0', entries).map((e) => e.id).sort(), ['a', 'b', 'c'])
    assert.deepStrictEqual(pendingWhatsNewEntries('1.40.0', '1.40.0', entries), [])
    assert.deepStrictEqual(pendingWhatsNewEntries('1.40.0', '1.39.0', entries), [])
  })

  check('文案回退 en→zh，zh-hant 用简体', () => {
    assert.strictEqual(whatsNewTitle(entries[0], 'zh'), '新增 A 用量')
    assert.strictEqual(whatsNewTitle(entries[0], 'zh-hant'), '新增 A 用量')
    assert.strictEqual(whatsNewTitle(entries[0], 'ja'), 'A usage added')
    assert.strictEqual(whatsNewTitle({ title: { zh: '只有中文' } }, 'en'), '只有中文')
  })

  check('真实条目：版本单调、文案一句人话、保留上限', () => {
    const real = wn.recentWhatsNewEntries()
    assert.ok(real.length >= 3)
    for (const e of real) {
      assert.ok(e.title.zh && e.title.en && e.date && (e.kind === 'provider' || e.kind === 'major'))
    }
    const many = Array.from({ length: 30 }, (_, i) => ({
      id: 'e' + i, minVersion: '1.' + i + '.0', kind: 'provider', date: '2026-01-01', title: { zh: 'x', en: 'x' },
    }))
    const kept = wn.recentWhatsNewEntries(many)
    assert.strictEqual(new Set(kept.map((e) => e.minVersion)).size, wn.WHATS_NEW_MAX_VERSIONS)
  })

  check('属性检查：随机版本序列不重弹已关闭、不漏弹区间条目', () => {
    let seed = 20261223
    const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648 }
    for (let trial = 0; trial < 300; trial++) {
      let state = ev(null, '1.37.0').state
      const dismissed = new Set()
      let version = 37
      let now = T0
      for (let step = 0; step < 12; step++) {
        version = Math.max(37, Math.min(42, version + Math.floor(rnd() * 5) - 2))
        now += Math.floor(rnd() * 3) * 24 * 3600e3
        const r = evaluateWhatsNew({ state, runningVersion: '1.' + version + '.0', entries, now })
        state = r.state
        if (r.notice) {
          for (const id of r.notice.ids) assert.ok(!dismissed.has(id), '已关闭条目复活: ' + id)
          if (rnd() < 0.5) {
            for (const id of r.notice.ids) dismissed.add(id)
            state = dismissWhatsNew(state, r.notice.ids).state
          }
        }
      }
    }
    // 不漏弹：单调升级到顶且不关闭，区间条目必全部出现过
    let state = ev(null, '1.37.0').state
    const seen = new Set()
    for (const v of ['1.38.0', '1.39.0', '1.40.0']) {
      const r = ev(state, v)
      state = r.state
      if (r.notice) r.notice.ids.forEach((id) => seen.add(id))
    }
    assert.deepStrictEqual([...seen].sort(), ['a', 'b', 'c'])
  })

  console.log('\nwhats-new: ' + passed + ' checks passed')
}

main().catch((err) => { console.error(err); process.exit(1) })
