import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { apply } from './index.js'

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ocg-sidebar-quota-'))
const originalNow = Date.now, originalFetch = globalThis.fetch
let now = Date.parse('2026-12-22T12:00:00Z'), calls = 0, writes = 0, nextError = 0, gate
let percentages = [25, 50, 80], resetAt = now + 3600_000
const keyId = 'dsh-opencode-go-usage/quota', testKey = 'test-quota-key-not-real'
const records = new Map(), cleanups = []
let route
const storage = {
  async readRecord(id) { return records.get(id) },
  async modifyRecord(id, mutate) { writes++; records.set(id, await mutate(records.get(id))) },
  async deleteRecord(id) { writes++; records.delete(id) },
}
process.env.DSH_HOME = home
Date.now = () => now
globalThis.fetch = async (url, options) => {
  assert.equal(url, 'https://opencode.ai/inference/go/v1/usage')
  assert.ok(options.headers.authorization.startsWith('Bearer ')); calls++
  if (gate) await gate
  if (nextError) return new Response('{}', { status: nextError })
  return new Response(JSON.stringify({ usage: Object.fromEntries(['rolling', 'weekly', 'monthly'].map((id, index) => [id, { percent: percentages[index], resetsAt: new Date(resetAt).toISOString() }])) }))
}
apply({ credentials: storage, on() {}, effect: callback => { const cleanup = callback(); if (cleanup) cleanups.push(cleanup) },
  webServer: { register: definition => { route = definition.handler; return () => {} } },
}, { priceAutoUpdate: false })
async function api(suffix = 'quota-status', method = 'GET', body, headers = {}) {
  let status, result, responseHeaders
  await route({ method, url: '/api/opencode-go-usage/' + suffix, headers: { host: '127.0.0.1:3080', ...headers },
    async *[Symbol.asyncIterator]() { if (body !== undefined) yield Buffer.from(JSON.stringify(body)) },
  }, { writeHead: (value, values) => { status = value; responseHeaders = values }, end: text => { result = JSON.parse(text) } })
  assert.ok(!JSON.stringify(result).includes(testKey), 'quota status must never reveal a credential')
  return { status, body: result, headers: responseHeaders }
}
try {
  assert.equal((await api()).body.configured, false); assert.equal(calls, 0)
  await api('quota-key', 'POST', { key: testKey })
  let release; gate = new Promise(resolve => { release = resolve })
  const requests = [api(), api(), api()]
  await new Promise(setImmediate); assert.equal(calls, 1)
  release(); gate = undefined
  const first = await Promise.all(requests)
  assert.ok(first.every(result => result.status === 200))
  assert.deepEqual(first[0].body.windows.map(entry => entry.percent), [25, 50, 80])
  assert.equal(first[0].headers['cache-control'], 'no-store')
  assert.equal((await api()).body.configured, true); assert.equal(calls, 1)
  assert.equal(writes, 1, 'reading quota must never modify credentials')
  percentages = [30, 60, 90]
  await api('quota', 'POST', {})
  assert.deepEqual((await api()).body.windows.map(entry => entry.percent), percentages)
  assert.equal(calls, 2, 'Settings refresh should feed the shared cache')

  now += 61_000; nextError = 502
  const offline = await api()
  assert.equal(offline.status, 200); assert.equal(offline.body.stale, true)
  assert.deepEqual(offline.body.windows.map(entry => entry.percent), percentages)
  const failedCalls = calls; await api(); assert.equal(calls, failedCalls, 'failed updates also respect the retry interval')
  now += 61_000; nextError = 401
  assert.equal((await api()).status, 401, 'authentication failures cannot display old account data as current')

  // A clearing or replacement key invalidates a pending old-account result.
  now += 61_000; nextError = 0
  gate = new Promise(resolve => { release = resolve })
  const pending = api(); await new Promise(setImmediate)
  await api('quota-key', 'DELETE')
  release(); gate = undefined
  assert.equal((await pending).body.configured, false)
  assert.equal((await api()).body.windows.length, 0)
  await api('quota-key', 'POST', { key: testKey })
  resetAt = now + 5000
  await api()
  const beforeReset = calls
  now += 6000; resetAt = now + 3600_000; percentages = [0, 0, 0]
  assert.deepEqual((await api()).body.windows.map(entry => entry.percent), [0, 0, 0])
  assert.equal(calls, beforeReset + 1, 'a window reset invalidates fresh cache')
  now += 61_000; resetAt = now + 1000
  await api(); now += 2000; nextError = 502
  assert.equal((await api()).body.windows.length, 0, 'expired windows stay unknown during an outage')
  assert.equal((await api('', 'POST')).status, 404)
  assert.equal((await api('quota-status', 'POST')).status, 405)
  for (const headers of [{ origin: 'https://other.example' }, { host: 'other.example' }, { 'sec-fetch-site': 'cross-site' }]) assert.equal((await api('quota-status', 'GET', undefined, headers)).status, 403)
  assert.equal(fs.existsSync(path.join(home, 'storages/opencode-go-usage/usage.jsonl')), false, 'quota polling is not a model call or a ledger write')
  assert.equal(writes, 3)
  console.log('sidebar quota ok: read-only saved key, cache/coalescing, Settings synchronization, failures, resets, key changes and request guards')
} finally {
  cleanups.reverse().forEach(cleanup => cleanup()); Date.now = originalNow; globalThis.fetch = originalFetch
  fs.rmSync(home, { recursive: true, force: true })
}
