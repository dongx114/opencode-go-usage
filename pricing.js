import fs from 'node:fs'
import path from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { MODEL_BY_ID, ratesFor, colorFor } from './prices.js'
import { PLANS, monthlyPoolFor } from './allowance.js'

export const CATALOG_URL = 'https://opencode.ai/inference/go/v1/models'
export const REFRESH_MS = 6 * 60 * 60 * 1000
const RETRY_MS = 60_000
const BODY_LIMIT = 2 * 1024 * 1024
const CACHE_LIMIT = 32 * 1024 * 1024
const finitePrice = value => typeof value === 'number' && Number.isFinite(value) && value >= 0
const validRates = value => value && ['cacheHit', 'cacheMiss', 'output'].every(key => finitePrice(value[key]))
const days = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']

function normalizeModels(payload) {
  if (!Array.isArray(payload?.data) || payload.data.length === 0 || payload.data.length > 5000) throw new Error('invalid')
  const result = [], seen = new Set()
  for (const item of payload.data) {
    if (typeof item?.id !== 'string' || item.id.length === 0 || item.id.length > 250 || seen.has(item.id)) throw new Error('invalid')
    seen.add(item.id)
    const input = item.cost?.text?.input, output = item.cost?.text?.output
    // A public metadata outage can return ID-only entries. Never turn them into
    // free models or overwrite a previously cached model's usable information.
    if (input === undefined || output === undefined) continue
    if (!finitePrice(input.price) || !finitePrice(output.price) || (input.cache?.read !== undefined && !finitePrice(input.cache.read))) throw new Error('invalid')
    if (input.unit !== undefined || output.unit !== undefined) continue
    const pools = item.go?.monthly_usage
    if (pools !== undefined && pools !== null && (!pools || PLANS.some(plan => !finitePrice(pools[plan]) || pools[plan] === 0))) throw new Error('invalid')
    result.push({
      id: item.id,
      name: typeof item.name === 'string' && item.name.length <= 250 ? item.name : item.id,
      cost: item.cost,
      go: { monthly_usage: pools ?? null },
    })
  }
  if (result.length === 0) throw new Error('invalid')
  return result.sort((a, b) => a.id.localeCompare(b.id))
}

const digest = models => createHash('sha256').update(JSON.stringify(models)).digest('hex')

function compare(value, rules, transform = value => value) {
  if (!rules || typeof rules !== 'object' || Array.isArray(rules)) return undefined
  let result = true
  for (const [operator, raw] of Object.entries(rules)) {
    if (operator === 'in') {
      if (!Array.isArray(raw)) return undefined
      result &&= raw.map(transform).includes(value)
      continue
    }
    const bound = transform(raw)
    if (bound === undefined || (typeof bound === 'number' && !Number.isFinite(bound))) return undefined
    if (operator === 'gt') result &&= value > bound
    else if (operator === 'gte') result &&= value >= bound
    else if (operator === 'lt') result &&= value < bound
    else if (operator === 'lte') result &&= value <= bound
    else if (operator === 'eq') result &&= value === bound
    else return undefined
  }
  return result
}

const minute = value => typeof value === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)
  ? Number(value.slice(0, 2)) * 60 + Number(value.slice(3)) : undefined

/** Interpret data conditions; unknown syntax is never silently treated as false. */
export function matchesCondition(when, at, context = 0, depth = 0) {
  if (depth > 20 || !when || typeof when !== 'object' || Array.isArray(when)) return undefined
  const date = new Date(at)
  if (!Number.isFinite(date.getTime())) return undefined
  const tests = []
  for (const [key, rule] of Object.entries(when)) {
    if (key === 'all' || key === 'any') {
      if (!Array.isArray(rule) || rule.length === 0) return undefined
      const values = rule.map(entry => matchesCondition(entry, at, context, depth + 1))
      tests.push(values.includes(undefined) ? undefined : key === 'all' ? values.every(Boolean) : values.some(Boolean))
    } else if (key === 'not') {
      const result = matchesCondition(rule, at, context, depth + 1)
      tests.push(result === undefined ? undefined : !result)
    } else if (key === 'utc_days') tests.push(compare(days[date.getUTCDay()], rule))
    else if (key === 'utc_hours') tests.push(compare(date.getUTCHours() * 60 + date.getUTCMinutes() + date.getUTCSeconds() / 60, rule, minute))
    else if (key === 'context') tests.push(compare(context, rule, value => finitePrice(value) ? value : undefined))
    else if (key === 'date' || key === 'timestamp') tests.push(compare(at, rule, value => typeof value === 'string' ? Date.parse(value) : undefined))
    else return undefined
  }
  return tests.includes(undefined) ? undefined : tests.every(Boolean)
}

function resolveBucket(bucket, at, context) {
  let result = { price: bucket.price, cache: bucket.cache }
  if (bucket.overrides !== undefined && !Array.isArray(bucket.overrides)) return undefined
  for (const override of bucket.overrides ?? []) {
    if (!override || typeof override !== 'object') return undefined
    const applies = matchesCondition(override.when, at, context)
    if (applies === undefined) return undefined
    if (applies) result = { ...result, ...override, cache: override.cache === undefined ? result.cache : override.cache }
  }
  return result
}

export function quoteModel(model, at, tokens = {}, version = 'official') {
  const context = (tokens.cacheHit ?? 0) + (tokens.cacheMiss ?? 0)
  const input = resolveBucket(model.cost.text.input, at, context), output = resolveBucket(model.cost.text.output, at, context)
  if (!input || !output) return undefined
  let factor = 1
  if (model.cost.multipliers !== undefined && !Array.isArray(model.cost.multipliers)) return undefined
  for (const rule of model.cost.multipliers ?? []) {
    if (!rule || typeof rule !== 'object') return undefined
    const applies = matchesCondition(rule.when, at, context)
    if (applies === undefined || !finitePrice(rule.factor)) return undefined
    if (applies) factor *= rule.factor
  }
  const rates = { cacheHit: (input.cache?.read ?? 0) * factor, cacheMiss: input.price * factor, output: output.price * factor, currency: 'USD', unit: 'USD per 1M tokens' }
  if (!validRates(rates)) return undefined
  const free = rates.cacheHit === 0 && rates.cacheMiss === 0 && rates.output === 0
  const pools = Object.fromEntries(PLANS.map(plan => [plan, model.go.monthly_usage?.[plan] ?? (free ? 0 : null)]))
  return { name: model.name, rates, pools, source: version }
}

function builtinQuote(id, at) {
  const entry = MODEL_BY_ID.get(id)
  return entry ? { name: entry.name, rates: ratesFor(id, at), pools: Object.fromEntries(PLANS.map(plan => [plan, monthlyPoolFor(id, plan)])), source: 'builtin-0.2.10' } : undefined
}

async function boundedJson(response) {
  if (Number(response.headers?.get?.('content-length') ?? 0) > BODY_LIMIT) throw new Error('invalid')
  if (!response.body?.[Symbol.asyncIterator]) {
    const text = await response.text()
    if (Buffer.byteLength(text) > BODY_LIMIT) throw new Error('invalid')
    return JSON.parse(text)
  }
  const chunks = []; let bytes = 0
  for await (const chunk of response.body) {
    bytes += chunk.length
    if (bytes > BODY_LIMIT) throw new Error('invalid')
    chunks.push(Buffer.from(chunk))
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

export function createPricingCatalog({ directory, enabled = true, fetcher = (...args) => fetch(...args), now = () => Date.now() }) {
  const file = path.join(directory, 'pricing-catalog.json')
  let versions = [], checkedAt = 0, lastAttempt = -Infinity, error = '', inFlight, controller, disposed = false
  const indexVersion = value => ({ ...value, byId: new Map(value.models.map(model => [model.id, model])) })
  try {
    if (fs.statSync(file).size > CACHE_LIMIT) throw new Error('invalid')
    const stored = JSON.parse(fs.readFileSync(file, 'utf8'))
    if (stored.v !== 1 || !Array.isArray(stored.versions) || !finitePrice(stored.checkedAt)) throw new Error('invalid')
    const loaded = stored.versions.map(value => {
      if (!finitePrice(value.observedAt)) throw new Error('invalid')
      const models = normalizeModels({ data: value.models })
      if (digest(models) !== value.id) throw new Error('invalid')
      return indexVersion({ id: value.id, observedAt: value.observedAt, models })
    })
    if (loaded.some((value, index) => index > 0 && value.observedAt < loaded[index - 1].observedAt)) throw new Error('invalid')
    versions = loaded; checkedAt = stored.checkedAt
  } catch (reason) { if (reason.code !== 'ENOENT') error = 'invalid-cache' }

  const quote = (id, at, tokens) => {
    // A later catalogue must never reprice an earlier, already recorded call.
    for (let i = versions.length - 1; i >= 0; i--) {
      if (versions[i].observedAt <= at && versions[i].byId.has(id)) return quoteModel(versions[i].byId.get(id), at, tokens, versions[i].id)
    }
    const old = builtinQuote(id, at)
    if (old) return old
    // The public API has no price-history endpoint. Previously unknown old
    // calls can only be estimated from their first observed catalogue entry.
    const first = versions.find(version => version.byId.has(id))
    const value = first && quoteModel(first.byId.get(id), at, tokens, first.id)
    return value ? { ...value, historicalEstimate: true } : undefined
  }

  const refresh = ({ force = false, missing = false } = {}) => {
    if (!enabled || disposed) return Promise.resolve(false)
    if (inFlight) return inFlight
    const time = now()
    if (time - lastAttempt < (force ? 1000 : RETRY_MS)) return Promise.resolve(false)
    if (!force && !missing && checkedAt > 0 && time - checkedAt < REFRESH_MS) return Promise.resolve(false)
    lastAttempt = time; controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 8000); timer.unref?.()
    inFlight = Promise.resolve().then(async () => {
      let temporary
      try {
        const response = await fetcher(CATALOG_URL, { headers: { accept: 'application/json', 'user-agent': 'dsh-opencode-go-usage/0.2.11' }, signal: controller.signal, redirect: 'error', cache: 'no-store' })
        if (!response.ok) throw new Error('network')
        const models = normalizeModels(await boundedJson(response)), id = digest(models), observedAt = now()
        if (disposed) return false
        const next = versions.at(-1)?.id === id ? versions : [...versions, indexVersion({ id, observedAt, models })]
        const contents = JSON.stringify({ v: 1, checkedAt: observedAt, versions: next.map(({ id, observedAt, models }) => ({ id, observedAt, models })) }) + '\n'
        if (Buffer.byteLength(contents) > CACHE_LIMIT) throw new Error('cache-limit')
        temporary = `${file}.${randomUUID()}.tmp`
        fs.writeFileSync(temporary, contents, { flag: 'wx', mode: 0o600 }); fs.renameSync(temporary, file)
        versions = next; checkedAt = observedAt; error = ''; return true
      } catch (reason) {
        if (!disposed) error = ['invalid', 'cache-limit'].includes(reason.message) ? reason.message : reason.code ? 'storage-or-network' : 'network'
        return false
      } finally {
        clearTimeout(timer)
        if (temporary) try { fs.unlinkSync(temporary) } catch {}
        inFlight = undefined; controller = undefined
      }
    })
    return inFlight
  }

  return {
    quote, refresh,
    resolve(row) {
      if (row.v >= 2 && row.pricing && validRates(row.rates) && row.pricing.source !== 'unavailable') {
        return { name: row.name ?? row.model, rates: row.rates, pools: row.pricing.pools ?? {}, source: row.pricing.source }
      }
      const value = quote(row.model, row.at, row.tokens)
      if (value) return value
      if (validRates(row.rates) && Object.values(row.rates).some(value => typeof value === 'number' && value > 0)) return { name: row.name ?? row.model, rates: row.rates, pools: {}, source: 'saved-rates' }
      return undefined
    },
    name(id) { return versions.at(-1)?.byId.get(id)?.name ?? MODEL_BY_ID.get(id)?.name ?? id },
    color(id) {
      if (MODEL_BY_ID.has(id)) return colorFor(id)
      let hash = 0; for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) >>> 0
      return `hsl(${hash % 360} 60% 52%)`
    },
    status() { return { enabled, source: versions.length ? 'official-cache' : 'builtin', checkedAt: checkedAt || null, modelCount: versions.at(-1)?.models.length ?? MODEL_BY_ID.size, versionCount: versions.length, loading: Boolean(inFlight), error: error || null, refreshHours: 6 } },
    close() { disposed = true; controller?.abort() },
  }
}
