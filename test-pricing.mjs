import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { apply as applyPlugin } from './index.js'
const apply = (ctx, config = {}) => applyPlugin(ctx, { ...config, priceAutoUpdate: false })
import { priceMultiplierFor, ratesFor } from './prices.js'

const flash = 'deepseek-v4.1-flash'
const pro = 'deepseek-v4-pro'
const instant = value => Date.parse(value)
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} != ${expected}`)

// Every official UTC transition is checked to the millisecond, on all seven days.
const times = [
  ['00:59:59.999', 1], ['01:00:00.000', 2], ['03:59:59.999', 2], ['04:00:00.000', 1],
  ['05:59:59.999', 1], ['06:00:00.000', 2], ['09:59:59.999', 2], ['10:00:00.000', 1],
  ['23:59:59.999', 1],
]
for (const id of [flash, pro]) {
  for (let day = 23; day <= 29; day += 1) {
    for (const [clock, weekdayRate] of times) {
      const at = instant(`2026-11-${day}T${clock}Z`)
      assert.equal(priceMultiplierFor(id, at), day <= 27 ? weekdayRate : 1, `${id} ${day} ${clock}`)
    }
  }
}

const peak = instant('2026-11-23T09:30:00+08:00')
const offPeak = instant('2026-11-23T12:00:00+08:00')
const weekend = instant('2026-11-28T09:30:00+08:00')
const flashPeak = ratesFor(flash, peak)
assert.equal(flashPeak.cacheHit, 0.006)
assert.equal(flashPeak.cacheMiss, 0.30)
assert.equal(flashPeak.output, 1.20)
assert.equal(ratesFor(pro, peak).cacheHit, 0.044)
assert.equal(ratesFor(pro, peak).cacheMiss, 1.32)
assert.equal(ratesFor(pro, peak).output, 3.96)
assert.deepEqual(ratesFor(flash, offPeak), ratesFor(flash, weekend))
assert.deepEqual(ratesFor(flash), ratesFor(flash, offPeak), 'one-argument callers retain base prices')
for (const invalid of [undefined, null, NaN, Infinity, -Infinity, '2026-11-23T01:30:00Z', 9e15]) {
  assert.equal(priceMultiplierFor(flash, invalid), 1)
}
for (const id of ['gpt-6-luna', 'claude-haiku-5-5', 'beam-free', 'unknown', `${flash}-other`]) {
  assert.equal(priceMultiplierFor(id, peak), 1)
  assert.deepEqual(ratesFor(id, peak), ratesFor(id, offPeak))
}

// The host machine's time zone must not move either pricing boundary.
const moduleUrl = new URL('./prices.js', import.meta.url).href
for (const tz of ['UTC', 'Asia/Shanghai', 'America/Los_Angeles']) {
  const child = spawnSync(process.execPath, ['--input-type=module', '-e',
    `import {priceMultiplierFor} from ${JSON.stringify(moduleUrl)}; console.log(JSON.stringify([${peak},${offPeak},${weekend}].map(at=>priceMultiplierFor(${JSON.stringify(flash)},at))))`,
  ], { env: { ...process.env, TZ: tz }, encoding: 'utf8' })
  assert.equal(child.status, 0, child.stderr)
  assert.deepEqual(JSON.parse(child.stdout), [2, 1, 1], tz)
}

const testHome = fs.mkdtempSync(path.join(os.tmpdir(), 'ocg-peak-pricing-'))
const previousHome = process.env.DSH_HOME
const originalNow = Date.now
const now = instant('2026-11-30T12:00:00+08:00')
const tokens = { cacheHit: 1_000_000, cacheMiss: 1_000_000, output: 1_000_000 }
const usage = { cacheReadTokens: 1_000_000, inputTokens: 1_000_000, outputTokens: 1_000_000 }
const ledger = path.join(testHome, 'storages/opencode-go-usage/usage.jsonl')
const legacy = [peak, offPeak, weekend].map((at, index) => ({
  v: 1, id: `old:${index}`, at, session: 'old', seq: index, kind: 'message',
  provider: 'opencode-go', model: flash, tokens, rates: ratesFor(flash),
}))

function host(snapshots = []) {
  let route
  const listeners = new Map()
  const warnings = []
  apply({
    logger: { warn: message => warnings.push(message) },
    on: (name, callback) => listeners.set(name, callback),
    effect: callback => callback(),
    sessions: { list: () => [] },
    sessionPersistence: {
      list: async () => snapshots.map(entry => ({ header: { id: entry.id, createdAt: entry.events[0].time }, revision: '1' })),
      open: async id => ({
        inheritedEventCount: 0,
        read: async (offset = 0, length = 400) => ({ events: snapshots.find(entry => entry.id === id).events.slice(offset, offset + length) }),
        close: async () => {},
      }),
    },
    webServer: { register: definition => { route = definition.handler; return () => {} } },
  })
  return {
    emit: event => listeners.get('session/event')({ id: 'live' }, event),
    summary: async () => {
      let result
      await route({ method: 'GET', url: '/api/opencode-go-usage/summary?end=2026-11-30', headers: { host: '127.0.0.1:3080' } }, {
        writeHead: status => assert.equal(status, 200), end: text => { result = JSON.parse(text) },
      })
      assert.deepEqual(warnings, [])
      return result
    },
  }
}

try {
  process.env.DSH_HOME = testHome
  Date.now = () => now
  fs.mkdirSync(path.dirname(ledger), { recursive: true })
  const originalLedger = legacy.map(row => JSON.stringify(row) + '\n').join('')
  fs.writeFileSync(ledger, originalLedger)
  const backfillAt = instant('2026-11-24T09:30:00+08:00')
  const tracker = host([{ id: 'backfill', events: [
    { type: 'request/header', seq: 0, time: backfillAt, data: { header: { config: { provider: 'opencode-go', model: flash } } } },
    { type: 'assistant/message', seq: 1, time: backfillAt, data: { usage } },
  ] }])
  let summary = await tracker.summary()
  near(summary.total.amount, 4.518)
  assert.equal(summary.recordCount, 4)
  assert.ok(fs.readFileSync(ledger, 'utf8').startsWith(originalLedger), 'old rows are retained unchanged')

  const liveAt = instant('2026-11-30T09:30:00+08:00')
  tracker.emit({ type: 'request/header', seq: 0, time: liveAt, data: { header: { config: { provider: 'opencode-go', model: pro } } } })
  tracker.emit({ type: 'assistant/message', seq: 1, time: liveAt, data: { usage } })
  tracker.emit({ type: 'assistant/attempt', seq: 2, time: liveAt, data: {
    stream: [{ type: 'chunk', chunk: { type: 'usage', usage: { inputTokens: 0, outputTokens: 1_000_000 } } }],
  } })
  summary = await tracker.summary()
  near(summary.total.amount, 13.802)
  near(summary.days.find(day => day.date === '2026-11-30').amount, 9.284)
  near(summary.days.find(day => day.date === '2026-11-28').amount, 0.753)
  const saved = fs.readFileSync(ledger, 'utf8')
  const recorded = saved.trim().split('\n').map(JSON.parse)
  assert.equal(recorded.find(row => row.session === 'backfill').rates.cacheMiss, 0.30)
  assert.equal(recorded.find(row => row.id === 'live:1').rates.output, 3.96)
  assert.equal(recorded.length, 6)

  // Already-multiplied snapshots are not multiplied again after reload.
  // Viewing on a weekend must not reprice weekday history as off-peak.
  Date.now = () => instant('2026-12-05T12:00:00+08:00')
  const reloaded = await host().summary()
  near(reloaded.total.amount, 13.802)
  assert.equal(reloaded.recordCount, 6)
  assert.equal(fs.readFileSync(ledger, 'utf8'), saved)
  console.log('pricing ok: UTC boundaries, weekends, TZ independence, live/backfill, legacy repricing and reload')
} finally {
  Date.now = originalNow
  if (previousHome === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = previousHome
  fs.rmSync(testHome, { recursive: true, force: true })
}
