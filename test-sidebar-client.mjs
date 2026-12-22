import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'

const source = fs.readFileSync(new URL('./client.js', import.meta.url), 'utf8')
let now = Date.parse('2026-12-22T12:00:00Z'), requests = 0, fail = false, quota
const response = (body, ok = true) => ({ ok, json: async () => body })
class Clock extends Date { static now() { return now } }
const update = percentages => { quota = { ok: true, configured: true, windows: ['rolling', 'weekly', 'monthly'].map((id, index) => ({ id, percent: percentages[index], resetsAt: new Date(now + 3600_000).toISOString() })) } }
update([25, 50, 80])
let root, component, cursor = 0, popupStyle, rect = { right: 300, top: 850 }, wide = true
const hooks = [], effects = [], timers = new Set(), docEvents = new Map(), winEvents = new Map(), dictionaries = new Map(), disposers = []
const React = {
  createElement(type, props, ...children) {
    if (props?.ref) {
      const element = { style: {}, getBoundingClientRect: () => rect, closest: () => ({ parentElement: { parentElement: {} } }), parentElement: { parentElement: {} } }
      props.ref.current = element
      if (props.className === 'ocg-sidebar-popover') popupStyle = element.style
    }
    return { type, props: props ?? {}, children }
  },
  useState(initial) { const index = cursor++; if (!(index in hooks)) hooks[index] = initial; return [hooks[index], value => { hooks[index] = typeof value === 'function' ? value(hooks[index]) : value }] },
  useId: () => ':sidebar:',
  useRef(value) { const index = cursor++; return hooks[index] ??= { current: value } },
  useCallback: callback => callback,
  useSyncExternalStore: (_subscribe, snapshot) => snapshot(),
  useEffect(callback, deps) {
    const index = cursor++, old = hooks[index]
    if (!old || deps.some((value, i) => !Object.is(value, old.deps[i]))) effects.push(() => { old?.cleanup?.(); hooks[index] = { deps, cleanup: callback() } })
  },
}
const document = { visibilityState: 'visible', getElementById: () => null, createElement: () => ({}), head: { appendChild() {} },
  addEventListener: (name, handler) => docEvents.set(name, handler), removeEventListener: name => docEvents.delete(name) }
const window = { innerWidth: 1000, innerHeight: 900,
  addEventListener: (name, handler) => winEvents.set(name, handler), removeEventListener: name => winEvents.delete(name) }
let plugin
window.__ModuleLoader__ = { load: ({ factory }) => { plugin = factory(() => React) } }
vm.runInNewContext(source, {
  Date: Clock, document, window,
  setInterval: callback => { timers.add(callback); return callback }, clearInterval: callback => timers.delete(callback),
  ResizeObserver: class { observe() {} disconnect() {} },
  fetch: async (url, options) => {
    assert.equal(url, '/api/opencode-go-usage/quota-status')
    assert.equal(options.body, undefined); assert.equal(options.headers, undefined)
    requests++
    if (fail) throw new Error('offline')
    return response(quota, quota.ok === true)
  },
})
plugin.apply({ effect: callback => { const dispose = callback(); if (dispose) disposers.push(dispose) },
  locale: { register: (_ns, language, dict) => { dictionaries.set(language, dict); return () => {} }, bind: () => key => dictionaries.get('zh')[key] ?? key,
    getLocale: () => ({ active: 'zh' }), subscribe: () => () => {} },
  slots: { inject: (_name, callback) => callback(), register: (options, value) => { if (options.name === 'sidebar.footer.action') component = value; return () => {} } },
})
const render = () => { cursor = 0; root = component({ wide }); effects.splice(0).forEach(effect => effect()) }
const nodes = (node = root) => !node || typeof node !== 'object' ? [] : Array.isArray(node) ? node.flatMap(item => nodes(item)) : [node, ...nodes(node.children)]
const find = predicate => nodes().find(predicate)
const text = (node = root) => node == null || typeof node === 'boolean' ? '' : typeof node !== 'object' ? String(node) : (Array.isArray(node) ? node : node.children ?? []).map(item => text(item)).join(' ')
const settle = async () => { for (let i = 0; i < 5; i++) { await new Promise(setImmediate); render() } }
const trigger = () => find(node => node.props.className === 'ocg-sidebar-trigger')
const popup = () => find(node => node.props.popover === 'auto')
try {
  assert.equal(typeof component, 'function')
  render(); await settle()
  assert.equal(requests, 1)
  assert.equal(text(trigger()), '  20%')
  assert.equal(find(node => node.props.className === 'ocg-sidebar-fill').props.strokeDashoffset, 80)
  assert.equal(trigger().props.popovertarget, popup().props.id)
  assert.equal(popup().props.role, 'dialog')
  assert.equal(nodes(popup()).filter(node => ['input', 'button', 'select', 'textarea'].includes(node.type)).length, 0, 'the popup is read-only')
  assert.equal(nodes(popup()).filter(node => node.type === 'dd').length, 3)
  assert.ok(text(popup()).includes('剩余 75%')); assert.ok(text(popup()).includes('剩余 50%')); assert.ok(text(popup()).includes('剩余 20%'))
  popup().props.onToggle({ newState: 'open' }); await settle()
  assert.equal(trigger().props['aria-expanded'], true)
  trigger().props.onClick(); assert.equal(popupStyle.left, '92px'); assert.equal(popupStyle.bottom, '58px')
  rect = { right: 44, top: 850 }; wide = false; await settle(); trigger().props.onClick()
  assert.equal(popupStyle.left, '8px', 'collapsed-rail popup must stay inside the viewport')
  popup().props.onToggle({ nativeEvent: { newState: 'closed' } }); await settle()
  assert.equal(trigger().props['aria-expanded'], false)
  update([10, 20, 30]); for (const tick of timers) tick(); await settle()
  assert.ok(text(trigger()).includes('70%'))
  fail = true; for (const tick of timers) tick(); await settle()
  assert.ok(text(trigger()).includes('70%')); assert.equal(trigger().props['data-stale'], 'true')
  now += 3600_001; await settle()
  assert.ok(text(trigger()).includes('--'), 'stale windows cannot survive their reset time')
  fail = false; quota = { ok: true, configured: false, windows: [] }
  docEvents.get('visibilitychange')(); await settle()
  assert.ok(trigger().props.title.includes('保存 OpenCode Go API key'))
  assert.ok(nodes(popup()).filter(node => node.type === 'dd').every(node => text(node).includes('--')))
  document.visibilityState = 'hidden'
  const hiddenCount = requests; for (const tick of timers) tick(); winEvents.get('focus')(); await settle()
  assert.equal(requests, hiddenCount, 'hidden windows must not poll')
  document.visibilityState = 'visible'; update([100, 100, 100]); docEvents.get('visibilitychange')(); await settle()
  assert.ok(text(trigger()).includes('0%')); assert.equal(find(node => node.props.className === 'ocg-sidebar-fill'), undefined)
  update([0, 0, 0]); for (const tick of timers) tick(); await settle()
  assert.ok(text(trigger()).includes('100%')); assert.equal(find(node => node.props.className === 'ocg-sidebar-fill').props.strokeDashoffset, 0)
  console.log('sidebar client ok: remaining percentages, read-only three-row popover, native toggle binding, viewport bounds, polling, offline/reset and empty/full quota')
} finally {
  hooks.forEach(hook => hook?.cleanup?.()); disposers.reverse().forEach(dispose => dispose())
  assert.equal(timers.size, 0); assert.equal(docEvents.size, 0); assert.equal(winEvents.size, 0)
}
