import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { apply as applyPlugin } from './index.js'
const apply = (ctx, config = {}) => applyPlugin(ctx, { ...config, priceAutoUpdate: false })
import { MODEL_BY_ID, MODELS, ratesFor, priceMultiplierFor } from './prices.js'
import { PLANS, monthlyPoolFor } from './allowance.js'

const snapshot = JSON.parse(fs.readFileSync(new URL('./test-fixtures/go-models-2026-12-14.json', import.meta.url), 'utf8').replace(/^\uFEFF/, ''))
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} != ${expected}`)
assert.equal(new Set(MODELS.map(row => row.id)).size, MODELS.length, 'model IDs must be unique')
assert.equal(snapshot.models.length, 37)
const peak = Date.parse('2026-12-14T09:30:00+08:00')
for (const row of snapshot.models) {
  assert.ok(MODEL_BY_ID.has(row.id), `missing official model: ${row.id}`)
  const rates = ratesFor(row.id)
  assert.equal(rates.cacheHit, row.cacheRead, `${row.id} cache-read price`)
  assert.equal(rates.cacheMiss, row.input, `${row.id} input price`)
  assert.equal(rates.output, row.output, `${row.id} output price`)
  for (const plan of PLANS) assert.equal(monthlyPoolFor(row.id, plan), row.pools?.[plan] ?? 0, `${row.id} ${plan} pool`)
  assert.equal(priceMultiplierFor(row.id, peak), row.multipliers[0]?.factor ?? 1, `${row.id} peak applicability`)
}
// Similar names are separate IDs with different entitlement, not aliases.
assert.equal(monthlyPoolFor('glm-5.3'), 200)
assert.equal(monthlyPoolFor('glm-5.4'), 15)
assert.equal(monthlyPoolFor('step-5-preview'), 15)
assert.equal(monthlyPoolFor('step-5'), 60)
assert.equal(monthlyPoolFor('hy4-flash-free'), 0)
assert.equal(monthlyPoolFor('hy4-flash'), 100)
assert.equal(ratesFor('hy4-flash-free').output, 0)
assert.equal(ratesFor('hy4-flash').output, 0.281)
assert.equal(monthlyPoolFor('unannounced-model'), null)

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ocg-catalog-'))
const previousHome = process.env.DSH_HOME
const originalNow = Date.now
const ledger = path.join(root, 'storages/opencode-go-usage/usage.jsonl')
const tokens = { cacheHit: 1_000_000, cacheMiss: 1_000_000, output: 1_000_000 }
const usage = { cacheReadTokens: 1_000_000, inputTokens: 1_000_000, outputTokens: 1_000_000 }
const legacy = { v: 1, id: 'legacy:1', session: 'legacy', seq: 1, kind: 'message', at: peak, provider: 'opencode-go', model: 'minimax-m4', tokens, rates: { cacheHit: 0, cacheMiss: 0, output: 0 } }
const header = model => ({ type: 'request/header', seq: 0, time: peak, data: { header: { config: { provider: 'opencode-go', model } } } })
const answer = (model, seq = 1) => ({ type: 'assistant/message', seq, time: peak, data: { usage, message: { source: { provider: 'opencode-go', model } } } })

function host(snapshots = []) {
  let route
  const listeners = new Map()
  const warnings = []
  apply({
    logger: { warn: message => warnings.push(message) },
    on: (name, callback) => listeners.set(name, callback), effect: callback => callback(), sessions: { list: () => [] },
    sessionPersistence: {
      list: async () => snapshots.map(entry => ({ header: { id: entry.id, createdAt: peak }, revision: '1' })),
      open: async id => ({ inheritedEventCount: 0, read: async (offset = 0, length = 400) => ({ events: snapshots.find(entry => entry.id === id).events.slice(offset, offset + length) }), close: async () => {} }),
    },
    webServer: { register: definition => { route = definition.handler; return () => {} } },
  })
  return {
    emit: (id, event) => listeners.get('session/event')({ id }, event),
    summary: async () => {
      let result
      await route({ method: 'GET', url: '/api/opencode-go-usage/summary?end=2026-12-14', headers: { host: '127.0.0.1:3080' } }, {
        writeHead: status => assert.equal(status, 200), end: text => { result = JSON.parse(text) },
      })
      assert.deepEqual(warnings, [])
      return result
    },
  }
}

try {
  process.env.DSH_HOME = root
  Date.now = () => peak + 60_000
  fs.mkdirSync(path.dirname(ledger), { recursive: true })
  const saved = JSON.stringify(legacy) + '\n'
  fs.writeFileSync(ledger, saved)
  const tracker = host([{ id: 'backfill', events: [header('deepseek-v4.1-flash'), answer('glm-5.4')] }])
  let summary = await tracker.summary()
  const m4 = summary.total.models.find(row => row.id === 'minimax-m4')
  assert.equal(m4.name, 'MiniMax M4')
  near(m4.amount, 3.95)
  near(summary.total.allowance.percent, (3.95 / 15 + 6.06 / 15) * 100)
  assert.deepEqual(summary.total.allowance.unavailableModels, [])
  assert.ok(fs.readFileSync(ledger, 'utf8').startsWith(saved), 'old zero-price M4 rows remain unchanged')
  for (const id of ['step-5', 'hy4-flash', 'beam-contributor']) {
    tracker.emit(id, header(id))
    tracker.emit(id, answer(id))
  }
  summary = await tracker.summary()
  near(summary.total.amount, 14.164)
  near(summary.total.allowance.percent, (3.95 / 15 + 6.06 / 15 + 3.8 / 60 + 0.354 / 100) * 100)
  near(summary.days[6].amount, 14.164)
  assert.equal(summary.recordCount, 5)
  assert.equal(summary.total.models.find(row => row.id === 'beam-contributor').amount, 0)
  const beforeReload = fs.readFileSync(ledger, 'utf8')
  const reloaded = await host().summary()
  assert.deepEqual(reloaded.total, summary.total)
  assert.equal(reloaded.recordCount, 5)
  assert.equal(fs.readFileSync(ledger, 'utf8'), beforeReload)
  console.log('catalog ok: 37 official models, all plan pools, legacy M4 repricing, backfill/live/reload and retired IDs')
} finally {
  Date.now = originalNow
  if (previousHome === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = previousHome
  fs.rmSync(root, { recursive: true, force: true })
}
