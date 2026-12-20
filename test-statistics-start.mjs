import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { apply as applyPlugin, normalizeStartAt, START_AT } from './index.js'
const apply = (ctx, config = {}) => applyPlugin(ctx, { ...config, priceAutoUpdate: false })

const now = Date.parse('2026-12-20T21:12:00+08:00')
const iso = value => new Date(value).toISOString()
const oldAt = Date.parse('2026-11-10T12:00:00+08:00')
const middleAt = Date.parse('2026-12-01T12:00:00+08:00')
const latestAt = Date.parse('2026-12-20T12:00:00+08:00')
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} != ${expected}`)
for (const invalid of [null, 0, '', '2026-12-01T00:00', '2026-02-30T00:00:00.000Z', '2026-12-21T00:00:00.000Z', '1969-12-31T23:59:59.999Z']) {
  assert.equal(normalizeStartAt(invalid, now), undefined)
}
assert.equal(normalizeStartAt('1970-01-01T00:00:00.000Z', now), 0)
assert.equal(normalizeStartAt(iso(middleAt), now), middleAt)

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ocg-statistics-start-'))
const previousHome = process.env.DSH_HOME, originalNow = Date.now
const dir = path.join(root, 'storages/opencode-go-usage')
const ledger = path.join(dir, 'usage.jsonl'), settings = path.join(dir, 'settings.json')
const header = at => ({ type: 'request/header', seq: 0, time: at, data: { header: { config: { provider: 'opencode-go', model: 'deepseek-v4.1-flash' } } } })
const answer = at => ({ type: 'assistant/message', seq: 1, time: at, data: { usage: { inputTokens: 1_000_000 } } })
function host(snapshots = []) {
  let route, reads = 0
  const listeners = new Map(), warnings = []
  apply({
    logger: { warn: text => warnings.push(text) }, on: (name, callback) => listeners.set(name, callback),
    effect: callback => callback(), sessions: { list: () => [] },
    sessionPersistence: {
      list: async () => snapshots.map(entry => ({ header: { id: entry.id, createdAt: entry.at }, location: entry.location, revision: '1' })),
      open: async id => {
        reads++
        const entry = snapshots.find(item => item.id === id)
        return { inheritedEventCount: 0, read: async (offset = 0, length = 400) => ({ events: [header(entry.at), answer(entry.at)].slice(offset, offset + length) }), close: async () => {} }
      },
    },
    webServer: { register: definition => { route = definition.handler; return () => {} } },
  })
  const call = async (method, url, body, headers = {}, raw) => {
    const encoded = raw ?? (body === undefined ? '' : JSON.stringify(body))
    let status, result
    await route({ method, url, headers: { host: '127.0.0.1:3080', ...headers }, async *[Symbol.asyncIterator]() { yield Buffer.from(encoded) } }, {
      writeHead: value => { status = value }, end: text => { result = JSON.parse(text) },
    })
    return { status, body: result }
  }
  return {
    call, get reads() { return reads }, warnings,
    summary: async () => { const result = await call('GET', '/api/opencode-go-usage/summary?end=2026-12-20'); assert.equal(result.status, 200); return result.body },
    set: value => call('PUT', '/api/opencode-go-usage/settings', { startAt: iso(value) }),
    emit: (id, event) => listeners.get('session/event')({ id }, event),
  }
}

try {
  process.env.DSH_HOME = root; Date.now = () => now
  fs.mkdirSync(dir, { recursive: true })
  const oldFile = path.join(root, 'old-session.jsonl')
  fs.writeFileSync(oldFile, '')
  fs.utimesSync(oldFile, new Date(oldAt), new Date(oldAt))
  fs.writeFileSync(path.join(root, '.credentials.yaml'), 'unchanged-credentials-fixture\n')
  const tracker = host([
    { id: 'old', at: oldAt, location: { kind: 'jsonl', path: oldFile } },
    { id: 'middle', at: middleAt }, { id: 'latest', at: latestAt },
  ])
  let summary = await tracker.summary()
  assert.equal(summary.startAt, iso(START_AT)); near(summary.total.amount, 0.30)
  assert.equal(summary.recordCount, 2)
  const savedLedger = fs.readFileSync(ledger, 'utf8')
  assert.equal(savedLedger.trim().split('\n').length, 3, 'pre-Nov-23 history must be backfilled even while hidden')
  assert.equal((await tracker.set(oldAt)).status, 200)
  summary = await tracker.summary(); near(summary.total.amount, 0.45)
  assert.equal(summary.recordCount, 3, 'the selected boundary is inclusive')
  assert.equal((await tracker.set(latestAt)).status, 200)
  summary = await tracker.summary(); near(summary.total.amount, 0.15)
  near(summary.total.allowance.percent, 0.15)
  near(summary.days[6].amount, 0.15)
  assert.ok(summary.days.slice(0, 6).every(day => day.amount === 0))
  assert.equal(fs.readFileSync(ledger, 'utf8'), savedLedger, 'changing range must not rewrite the ledger')
  assert.equal(tracker.reads, 3, 'changing range does not rescan unchanged sessions')
  const outsideAt = Date.parse('2026-12-19T12:00:00+08:00')
  tracker.emit('outside', header(outsideAt)); tracker.emit('outside', answer(outsideAt))
  near((await tracker.summary()).total.amount, 0.15, 'calls outside the view remain hidden')
  const start = Date.parse('2026-12-18T00:00:00+08:00')
  assert.equal((await tracker.set(start)).status, 200)
  summary = await tracker.summary(); near(summary.total.amount, 0.30)
  assert.equal(summary.recordCount, 2, 'outside-range calls become visible when moved back')
  const reloaded = host()
  assert.deepEqual((await reloaded.summary()).total, summary.total)
  assert.equal((await reloaded.summary()).startAt, iso(start), 'start survives restart')
  const stableSettings = fs.readFileSync(settings, 'utf8')
  for (const body of [{}, { startAt: '2026-02-30T00:00:00.000Z' }, { startAt: iso(now + 1) }]) {
    assert.equal((await tracker.call('PUT', '/api/opencode-go-usage/settings', body)).status, 400)
  }
  assert.equal((await tracker.call('PUT', '/api/opencode-go-usage/settings', undefined, {}, '{')).status, 400)
  assert.equal((await tracker.call('PUT', '/api/opencode-go-usage/settings', undefined, {}, 'x'.repeat(17000))).status, 413)
  assert.equal((await tracker.call('DELETE', '/api/opencode-go-usage/settings')).status, 405)
  assert.equal((await tracker.call('PUT', '/api/opencode-go-usage/settings', { startAt: iso(oldAt) }, { origin: 'https://example.com' })).status, 403)
  const rename = fs.renameSync
  try {
    fs.renameSync = () => { throw new Error('simulated storage failure') }
    assert.equal((await tracker.set(oldAt)).status, 503)
  } finally { fs.renameSync = rename }
  assert.equal(fs.readFileSync(settings, 'utf8'), stableSettings)
  assert.equal((await tracker.summary()).startAt, iso(start))
  assert.ok(fs.readdirSync(dir).every(name => !name.endsWith('.tmp')), 'failed saves clean up their temporary file')
  assert.equal(fs.readFileSync(path.join(root, '.credentials.yaml'), 'utf8'), 'unchanged-credentials-fixture\n')
  assert.deepEqual(tracker.warnings, [])
  fs.writeFileSync(settings, '{')
  const corrupted = host()
  assert.equal((await corrupted.summary()).startAt, iso(START_AT))
  assert.equal(corrupted.warnings.length, 1)
  console.log('statistics start ok: persistence, earlier backfill, inclusive ranges, live calls, restart, guards and failed-save integrity')
} finally {
  Date.now = originalNow
  if (previousHome === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = previousHome
  fs.rmSync(root, { recursive: true, force: true })
}
