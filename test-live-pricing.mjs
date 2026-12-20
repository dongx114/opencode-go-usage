import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createPricingCatalog, CATALOG_URL, REFRESH_MS, quoteModel, matchesCondition } from './pricing.js'
import { apply } from './index.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ocg-live-prices-'))
const realNow = Date.now, realFetch = globalThis.fetch
let now = Date.parse('2026-12-20T12:00:00Z'), calls = 0, fail = false
const model = (id, price = 1, pool = 10) => ({ id, name: id.toUpperCase(), cost: { text: { input: { price, cache: { read: price / 10 } }, output: { price: price * 2 } } }, go: { monthly_usage: { go: pool, 'go-plus': pool * 2, 'go-teams': pool * 3 } } })
let payload = { data: [model('new-model'), model('retired-model')] }
const fetcher = async (url, options) => {
  assert.equal(url, CATALOG_URL)
  assert.equal(options.headers.authorization, undefined, 'public price requests must never send a key')
  assert.equal(options.redirect, 'error')
  calls++
  if (fail) throw new Error('offline')
  return new Response(JSON.stringify(payload))
}
const catalogs = [], disposers = []
const make = directory => { fs.mkdirSync(directory, { recursive: true }); const value = createPricingCatalog({ directory, now: () => now, fetcher }); catalogs.push(value); return value }
try {
  const dir = path.join(root, 'cache'), catalog = make(dir)
  assert.equal(catalog.status().source, 'builtin')
  const requests = [catalog.refresh(), catalog.refresh(), catalog.refresh()]
  assert.equal(await requests[0], true); await Promise.all(requests)
  assert.equal(calls, 1, 'concurrent refreshes must coalesce')
  assert.equal(catalog.quote('new-model', now + 1).rates.cacheMiss, 1)
  await catalog.refresh(); assert.equal(calls, 1, 'fresh catalog must not refetch')
  const oldAt = now + 1
  now += REFRESH_MS
  payload = { data: [model('new-model', 3, 20), model('brand-new')] }
  await catalog.refresh()
  assert.equal(catalog.quote('new-model', oldAt).rates.cacheMiss, 1)
  assert.equal(catalog.quote('new-model', oldAt).pools.go, 10)
  assert.equal(catalog.quote('new-model', now + 1).rates.cacheMiss, 3)
  assert.equal(catalog.quote('new-model', now + 1).pools.go, 20)
  assert.equal(catalog.quote('retired-model', now + 1).rates.cacheMiss, 1, 'retired model history stays usable')
  assert.equal(catalog.quote('brand-new', oldAt).historicalEstimate, true)
  const reloaded = make(dir)
  assert.equal(reloaded.status().versionCount, 2)
  assert.equal(reloaded.quote('new-model', oldAt).rates.cacheMiss, 1)
  assert.equal(reloaded.quote('deepseek-v4.1-flash', oldAt - REFRESH_MS).source, 'builtin-0.2.10')
  now += 2000; fail = true
  const bytes = fs.readFileSync(path.join(dir, 'pricing-catalog.json'))
  assert.equal(await catalog.refresh({ force: true }), false)
  assert.deepEqual(fs.readFileSync(path.join(dir, 'pricing-catalog.json')), bytes, 'offline failure cannot replace good cache')
  assert.equal(catalog.quote('new-model', now).rates.cacheMiss, 3)
  fail = false
  for (const bad of [{ data: [{ id: 'new-model' }] }, { data: [model('x', -1)] }, { data: [model('x'), model('x')] }, {}]) {
    now += 2000; payload = bad
    assert.equal(await catalog.refresh({ force: true }), false)
    assert.deepEqual(fs.readFileSync(path.join(dir, 'pricing-catalog.json')), bytes)
  }
  now += 2000; payload = { data: [{ id: 'new-model' }, model('another-new')] }
  assert.equal(await catalog.refresh({ force: true }), true)
  assert.equal(catalog.quote('new-model', now).rates.cacheMiss, 3, 'partial metadata cannot erase a usable old entry')
  assert.equal(catalog.quote('another-new', now).rates.cacheMiss, 1)
  const before = calls; now += 2000
  await catalog.refresh({ missing: true }); assert.equal(calls, before, 'unknown-model retry obeys cooldown')
  now += 60_000; await catalog.refresh({ missing: true }); assert.equal(calls, before + 1)
  assert.equal(catalog.quote('never-seen', now), undefined)
  fs.writeFileSync(path.join(dir, 'pricing-catalog.json'), '{')
  const corrupt = make(dir); assert.equal(corrupt.status().error, 'invalid-cache')
  assert.ok(corrupt.quote('minimax-m4', now))

  const official = JSON.parse(fs.readFileSync(new URL('./test-fixtures/go-models-2026-12-20.json', import.meta.url)))
  for (const entry of official.data) assert.ok(quoteModel(entry, now, { cacheHit: 100, cacheMiss: 100, output: 100 }), entry.id)
  const fast = official.data.find(entry => entry.id === 'deepseek-v4.1-flash-fast')
  const at = text => Date.parse(`2026-12-${text}Z`)
  assert.equal(quoteModel(fast, at('21T01:00:00')).rates.cacheMiss, 0.6)
  assert.equal(quoteModel(fast, at('21T03:59:59')).rates.cacheMiss, 0.6)
  assert.equal(quoteModel(fast, at('21T04:00:00')).rates.cacheMiss, 0.3)
  assert.equal(quoteModel(fast, at('20T02:00:00')).rates.cacheMiss, 0.3)
  const luna = official.data.find(entry => entry.id === 'gpt-6-luna')
  assert.equal(quoteModel(luna, now, { cacheHit: 272000 }).rates.cacheMiss, 0.1)
  assert.equal(quoteModel(luna, now, { cacheHit: 272000, cacheMiss: 1 }).rates.cacheMiss, 0.2)
  assert.equal(matchesCondition({ future_rule: true }, now), undefined)
  const unsupported = model('unsupported'); unsupported.cost.multipliers = [{ when: { future_rule: true }, factor: 2 }]
  assert.equal(quoteModel(unsupported, now), undefined)
  unsupported.cost.multipliers = [null]; assert.equal(quoteModel(unsupported, now), undefined)

  // Exercise the actual event pipeline and HTTP handler, including restarts.
  Date.now = () => now; globalThis.fetch = fetcher
  const home = path.join(root, 'host'), storage = path.join(home, 'storages/opencode-go-usage')
  fs.mkdirSync(storage, { recursive: true }); process.env.DSH_HOME = home
  const legacy = { v: 1, id: 'legacy:1', at: now - 1000, model: 'deepseek-v4.1-flash', tokens: { cacheMiss: 1_000_000 } }
  fs.writeFileSync(path.join(storage, 'usage.jsonl'), JSON.stringify(legacy) + '\n')
  payload = { data: [model('dynamic-model', 1, 10)] }
  function host() {
    let route, listener
    apply({ on: (_event, fn) => { listener = fn }, effect: effect => { const dispose = effect(); if (dispose) disposers.push(dispose) },
      webServer: { register: spec => { route = spec.handler; return () => {} } }, sessionPersistence: { list: async () => [] } })
    return {
      emit(seq, id = 'dynamic-model', time = now) { listener({ id: 'live' }, { seq, time, type: 'assistant/message', data: { usage: { inputTokens: 1_000_000 }, message: { source: { provider: 'opencode-go', model: id } } } }) },
      async call(suffix = 'summary', method = 'GET', headers = {}) {
        let result, status
        await route({ url: '/api/opencode-go-usage/' + suffix, method, headers: { host: '127.0.0.1:3080', ...headers } }, { writeHead: value => { status = value }, end: text => { result = JSON.parse(text) } })
        return { status, body: result }
      },
    }
  }
  let tracker = host()
  assert.equal((await tracker.call('pricing/refresh', 'POST')).body.ok, true)
  now += 1000; tracker.emit(1)
  let summary = (await tracker.call()).body
  assert.equal(summary.total.amount, 1.15)
  assert.ok(Math.abs(summary.total.allowance.percent - 10.15) < 1e-10)
  now += REFRESH_MS; payload = { data: [model('dynamic-model', 4, 40)] }
  await tracker.call('pricing/refresh', 'POST')
  now += 1000; tracker.emit(2)
  summary = (await tracker.call()).body
  assert.equal(summary.total.amount, 5.15)
  assert.ok(Math.abs(summary.total.allowance.percent - 20.15) < 1e-10, 'each call uses its captured pool, not the latest pool')
  const lines = fs.readFileSync(path.join(storage, 'usage.jsonl'), 'utf8')
  tracker.emit(2); assert.equal(fs.readFileSync(path.join(storage, 'usage.jsonl'), 'utf8'), lines, 'rate changes cannot duplicate a call')
  tracker = host(); assert.deepEqual((await tracker.call()).body.total, summary.total)
  tracker.emit(3, 'unknown')
  summary = (await tracker.call()).body
  assert.equal(summary.total.allowance.percent, null)
  assert.equal(summary.total.unpricedRecords, 1)
  assert.equal(summary.total.models.find(entry => entry.id === 'unknown').unpricedRecords, 1)
  now += 2000; payload = { data: [model('unknown', 2, 20)] }
  await tracker.call('pricing/refresh', 'POST')
  summary = (await tracker.call()).body
  assert.equal(summary.total.unpricedRecords, 0)
  assert.equal(summary.total.historicalEstimates, 1)
  assert.ok(Math.abs(summary.total.allowance.percent - 30.15) < 1e-10)
  assert.equal((await tracker.call('pricing/refresh', 'GET')).status, 405)
  assert.equal((await tracker.call('pricing/refresh', 'POST', { origin: 'https://other.example' })).status, 403)
  now += 2000; fail = true
  assert.equal((await tracker.call('pricing/refresh', 'POST')).body.ok, false)
  assert.equal((await tracker.call()).body.total.amount, summary.total.amount)
  console.log('live pricing ok: official rules, new/retired models, cache/TTL, offline/invalid data, history, frozen rates/pools, events, reload, auth guards')
} finally {
  disposers.reverse().forEach(dispose => dispose()); catalogs.forEach(catalog => catalog.close())
  Date.now = realNow; globalThis.fetch = realFetch
  fs.rmSync(root, { recursive: true, force: true })
}
