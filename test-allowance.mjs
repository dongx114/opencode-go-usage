import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { allowanceFor, monthlyPoolFor } from './allowance.js'
import { apply as applyPlugin } from './index.js'
const apply = (ctx, config = {}) => applyPlugin(ctx, { ...config, priceAutoUpdate: false })

const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-10, `${actual} != ${expected}`)
const mixed = [{ id: 'deepseek-v4.1-flash', amount: 1 }, { id: 'gpt-6-luna', amount: 1 }]
const original = structuredClone(mixed)
near(allowanceFor(mixed).percent, (1 / 100 + 1 / 15) * 100)
near(allowanceFor(mixed, 'go-plus').percent, (1 / 200 + 1 / 60) * 100)
near(allowanceFor(mixed, 'go-teams').percent, (1 / 105 + 1 / 20) * 100)
assert.deepEqual(mixed, original, 'pool conversion must not mutate dollar amounts')
assert.equal(monthlyPoolFor('glm-5.3'), 200)
assert.equal(monthlyPoolFor('kimi-k3.1-pro'), 60)
assert.equal(allowanceFor([]).percent, 0)
assert.equal(allowanceFor([{ id: 'beam-free', amount: 0 }]).percent, 0)
assert.equal(allowanceFor([{ id: 'deepseek-v4.1-flash', amount: 150 }]).percent, 150, 'cumulative allowance is not capped at 100%')
assert.equal(allowanceFor(mixed, 'invalid-plan').percent, null)
for (const row of [
  { id: 'unknown-model', amount: 1 },
  { id: 'unknown-model', amount: 0 },
  { id: 'beam-free', amount: 1 },
  { id: 'deepseek-v4.1-flash', amount: NaN },
  { id: 'deepseek-v4.1-flash', amount: -1 },
]) {
  const result = allowanceFor([...mixed, row])
  assert.equal(result.percent, null, 'missing pool or invalid amount must not look like a complete estimate')
  assert.deepEqual(result.unavailableModels, [row.id])
}

const testHome = fs.mkdtempSync(path.join(os.tmpdir(), 'ocg-allowance-'))
const previousHome = process.env.DSH_HOME
const originalNow = Date.now
const at = Date.parse('2026-11-30T09:30:00+08:00')
const ledger = path.join(testHome, 'storages/opencode-go-usage/usage.jsonl')
const rows = [
  { id: 'saved:1', model: 'deepseek-v4.1-flash', tokens: { cacheMiss: 1_000_000 }, rates: { cacheMiss: 0.15 } },
  { id: 'saved:2', model: 'gpt-6-luna', tokens: { output: 1_000_000 } },
].map(row => ({ v: 1, at, provider: 'opencode-go', session: 'saved', ...row }))

async function summary(config, end = '2026-11-30') {
  let route, result
  apply({
    logger: { warn: message => { throw new Error(message) } },
    on: () => {}, effect: callback => callback(), sessions: { list: () => [] },
    sessionPersistence: { list: async () => [] },
    webServer: { register: definition => { route = definition.handler; return () => {} } },
  }, config)
  await route({ method: 'GET', url: `/api/opencode-go-usage/summary?end=${end}`, headers: { host: '127.0.0.1:3080' } }, {
    writeHead: status => assert.equal(status, 200), end: text => { result = JSON.parse(text) },
  })
  return result
}

try {
  process.env.DSH_HOME = testHome
  Date.now = () => at + 1000
  fs.mkdirSync(path.dirname(ledger), { recursive: true })
  const saved = rows.map(row => JSON.stringify(row) + '\n').join('')
  fs.writeFileSync(ledger, saved)
  const go = await summary()
  near(go.total.amount, 0.8) // Flash peak input $0.30 + Luna output $0.50.
  near(go.total.allowance.percent, (0.30 / 100 + 0.50 / 15) * 100)
  assert.equal(go.total.allowance.plan, 'go')
  near(go.days[6].amount, 0.8)
  const plus = await summary({ plan: 'go-plus' })
  near(plus.total.allowance.percent, (0.30 / 200 + 0.50 / 60) * 100)
  assert.deepEqual(plus.total.models, go.total.models)
  assert.deepEqual(plus.days, go.days, 'plan changes must not affect daily dollar charts')
  assert.equal(plus.total.amount, go.total.amount)
  const pastWindow = await summary({}, '2026-11-23')
  near(pastWindow.total.allowance.percent, go.total.allowance.percent)
  assert.ok(pastWindow.days.every(day => day.amount === 0))
  assert.equal(fs.readFileSync(ledger, 'utf8'), saved, 'computing allowance must not rewrite the ledger')
  console.log('allowance ok: per-model pools, plans, peak-priced costs, missing pools, unchanged dollars and ledger')
} finally {
  Date.now = originalNow
  if (previousHome === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = previousHome
  fs.rmSync(testHome, { recursive: true, force: true })
}
