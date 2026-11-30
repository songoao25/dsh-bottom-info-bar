// Synthetic fixture inspection only. Production exports never materialize all rows.
import { DatabaseSync } from 'node:sqlite'
import { rmSync } from 'node:fs'
import { join } from 'node:path'
export function readLedgerRecords(dir) {
  // 只读连接也须设 busy_timeout：写端冲刷/checkpoint 的瞬间会短暂持独占锁，
  // 默认超时为 0 会立刻报 database is locked（CI 与本地均已复现抖动）。
  const db = new DatabaseSync(join(dir, 'usage-ledger.sqlite'), { readOnly: true })
  db.exec('PRAGMA busy_timeout=5000')
  try { return db.prepare('SELECT payload FROM records ORDER BY ts,seq').all().map(r => JSON.parse(r.payload)) } finally { db.close() }
}
export function resetSyntheticDatabase(dir) {
  for (const suffix of ['', '-wal', '-shm']) rmSync(join(dir, 'usage-ledger.sqlite' + suffix), { force: true })
}
