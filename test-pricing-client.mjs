import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
const source = fs.readFileSync(new URL('./client.js', import.meta.url), 'utf8')
const response = body => ({ ok: true, json: async () => body })
class FixedDate extends Date { static now() { return Date.parse('2026-12-20T21:12:00+08:00') } }
let calls = 0, fail = false, gate, release
let summary = {
  startAt: '2026-11-22T16:01:00.000Z', today: '2026-12-20', endDate: '2026-12-20', days: [], legend: [],
  total: { amount: 0, models: [{ id: 'new', name: 'NEW', amount: 0, unpricedRecords: 1 }], unpricedRecords: 1, historicalEstimates: 1, allowance: { plan: 'go', percent: null } },
  pricing: { source: 'official-cache', modelCount: 40, checkedAt: FixedDate.now(), loading: false, error: null },
}
function client() {
  let component, root, cursor = 0
  const hooks = [], effects = [], dictionaries = new Map()
  const React = {
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }),
    useState(initial) {
      const index = cursor++
      if (!(index in hooks)) hooks[index] = typeof initial === 'function' ? initial() : initial
      return [hooks[index], next => { hooks[index] = typeof next === 'function' ? next(hooks[index]) : next }]
    },
    useRef(value) { const index = cursor++; return hooks[index] ??= { current: value } },
    useCallback: callback => callback,
    useSyncExternalStore: (_subscribe, snapshot) => snapshot(),
    useEffect(callback, deps) {
      const index = cursor++, old = hooks[index]
      if (!old || deps.some((value, i) => !Object.is(value, old.deps[i]))) effects.push(() => { old?.cleanup?.(); hooks[index] = { deps, cleanup: callback() } })
    },
  }
  let plugin
  vm.runInNewContext(source, {
    Date: FixedDate,
    window: { __ModuleLoader__: { load: ({ factory }) => { plugin = factory(() => React) } } },
    document: { getElementById: () => null, createElement: () => ({}), head: { appendChild() {} } },
    setInterval: () => 0, clearInterval() {},
    fetch: async (url, options = {}) => {
      if (url.endsWith('/quota-key')) return response({ ok: true, configured: false })
      if (url.startsWith('/api/opencode-go-usage/summary')) return response(summary)
      assert.equal(url, '/api/opencode-go-usage/pricing/refresh')
      assert.equal(options.method, 'POST'); calls++
      if (gate) await gate
      if (fail) return response({ ok: false, pricing: { error: 'network' } })
      summary = { ...summary, pricing: { ...summary.pricing, modelCount: 41, checkedAt: FixedDate.now() } }
      return response({ ok: true, pricing: summary.pricing })
    },
  })
  plugin.apply({
    effect: callback => callback(),
    locale: {
      register: (_ns, language, dict) => { dictionaries.set(language, dict); return () => {} },
      bind: () => key => dictionaries.get('zh')[key] ?? key,
      getLocale: () => ({ active: 'zh' }), subscribe: () => () => {},
    },
    slots: { inject: (_name, callback) => callback(), register: (options, value) => { if (options.name === 'settings.section') component = value; return () => {} } },
  })
  const render = () => { cursor = 0; root = component(); effects.splice(0).forEach(effect => effect()) }
  const nodes = (node = root) => !node || typeof node !== 'object' ? [] : Array.isArray(node) ? node.flatMap(item => nodes(item)) : [node, ...nodes(node.children)]
  const find = predicate => nodes().find(predicate)
  const text = (node = root) => node == null || typeof node === 'boolean' ? '' : typeof node !== 'object' ? String(node) : (Array.isArray(node) ? node : node.children ?? []).map(item => text(item)).join(' ')
  const settle = async () => { for (let i = 0; i < 5; i++) { await new Promise(setImmediate); render() } }
  render()
  return { settle, find, text, input: () => find(node => node.props.id === 'ocg-start-input'), submit: () => find(node => node.props.id === 'ocg-start-form').props.onSubmit({ preventDefault() {} }), edit: () => find(node => node.props.className === 'ocg-start-edit').props.onClick() }
}

const page = client(); await page.settle()
assert.equal(calls, 0, 'mounting must not cause extra price requests')
assert.ok(page.text().includes('40 个模型'))
assert.ok(page.text().includes('价格待补全'))
assert.ok(page.text().includes('首次获取的价格'))
assert.ok(!page.find(node => node.type === 'details').props.open, 'price status stays inside collapsed details')
const button = () => page.find(node => node.type === 'button' && page.text(node).includes('更新'))
gate = new Promise(resolve => { release = resolve })
button().props.onClick(); await page.settle()
assert.equal(button().props.disabled, true)
release(); gate = undefined; await page.settle()
assert.equal(calls, 1); assert.ok(page.text().includes('41 个模型'))
assert.equal(button().props.disabled, false)
fail = true; button().props.onClick(); await page.settle()
assert.equal(calls, 2)
assert.ok(page.text().includes('继续使用已有价格'))
assert.ok(page.text().includes('41 个模型'))
console.log('pricing client ok: compact details, pending prices, status, manual update, loading and offline fallback')
