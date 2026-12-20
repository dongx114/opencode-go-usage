import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'

const source = fs.readFileSync(new URL('./client.js', import.meta.url), 'utf8')
const originalStart = '2026-11-22T16:01:00.000Z'
let serverStart = originalStart, failSave = false
const writes = []
const response = (body, ok = true) => ({ ok, json: async () => body })
class FixedDate extends Date { static now() { return Date.parse('2026-12-20T21:12:00+08:00') } }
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
      if (url.startsWith('/api/opencode-go-usage/summary')) return response({
        startAt: serverStart, today: '2026-12-20', endDate: '2026-12-20', total: { amount: serverStart === originalStart ? 2 : 1, allowance: { plan: 'go', percent: 1 }, models: [] }, days: [], legend: [],
      })
      assert.equal(url, '/api/opencode-go-usage/settings')
      assert.equal(options.method, 'PUT')
      const body = JSON.parse(options.body)
      writes.push(body)
      if (failSave) return response({ error: 'settings-storage' }, false)
      serverStart = body.startAt
      return response({ ok: true, startAt: serverStart })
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

let page = client()
await page.settle()
assert.ok(page.text().includes('北京时间 2026-11-23 00:01 起累计'))
assert.equal(page.input(), undefined, 'editor is hidden by default to preserve the compact layout')
page.edit(); await page.settle()
assert.equal(page.input().props.type, 'datetime-local')
assert.equal(page.input().props.value, '2026-11-23T00:01')
assert.equal(page.input().props.max, '2026-12-20T21:12')
page.input().props.onChange({ target: { value: '2026-12-01T00:00' } }); await page.settle()
page.find(node => node.type === 'button' && node.props.key === 'cancel').props.onClick(); await page.settle()
assert.equal(page.input(), undefined); assert.equal(writes.length, 0)
page.edit(); await page.settle()
assert.equal(page.input().props.value, '2026-11-23T00:01', 'cancelled drafts are not saved')
for (const value of ['', '2026-02-30T12:00', '2026-12-21T00:00']) {
  page.input().props.onChange({ target: { value } }); await page.settle(); page.submit(); await page.settle()
  assert.ok(page.text().includes('请选择有效的过去时间'))
  assert.equal(writes.length, 0)
}
page.input().props.onChange({ target: { value: '2026-12-01T00:00' } }); await page.settle()
failSave = true; page.submit(); await page.settle()
assert.ok(page.text().includes('统计起点保存失败'))
assert.equal(page.input().props.value, '2026-12-01T00:00')
assert.equal(serverStart, originalStart)
failSave = false; page.submit(); await page.settle()
assert.equal(writes.at(-1).startAt, '2026-11-30T16:00:00.000Z', 'input must use explicit UTC+8, not the browser time zone')
assert.equal(page.input(), undefined)
assert.ok(page.text().includes('北京时间 2026-12-01 00:00 起累计'))
assert.ok(page.text().includes('1.00%'))
page = client(); await page.settle()
assert.ok(page.text().includes('北京时间 2026-12-01 00:00 起累计'), 'reopening uses the saved host setting')
console.log('start client ok: compact editor, cancel, validation, UTC+8 conversion, failed saves, refresh and reopen')
