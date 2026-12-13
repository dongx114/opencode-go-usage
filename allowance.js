/**
 * Official monthly USD pools, verified 2026-12-14:
 * https://opencode.ai/inference/go/v1/models (go.monthly_usage).
 * Column order: Go, Go Plus, Go Teams. Free models consume no allowance.
 * Update this snapshot when official pools change; token prices live in prices.js.
 */
export const PLANS = ['go', 'go-plus', 'go-teams']
const POOLS = new Map([
  ['deepseek-v4.1-flash', [100, 200, 105]],
  ['deepseek-v4-pro', [15, 60, 20]],
  ['glm-5.3', [200, 400, 205]],
  ['glm-5.3-flash', [60, 180, 65]],
  ['grok-4.7', [15, 60, 20]],
  ['muse-spark-1.2-contributor', [60, 120, 65]],
  ['muse-spark-1.3-contributor', [60, 120, 65]],
  ['gpt-5.6-luna', [15, 60, 20]],
  ['gpt-6-luna', [15, 60, 20]],
  ['claude-haiku-5-5', [15, 60, 20]],
  ['hy3', [60, 240, 65]],
  ['hy4', [60, 240, 65]],
  ['hy4-preview', [30, 120, 35]],
  ['kimi-k3', [15, 60, 20]],
  ['kimi-k3.1-pro', [60, 120, 65]],
  ['mimo-v2.6-flash', [60, 120, 65]],
  ['mimo-v2.6-pro', [15, 60, 20]],
  ['minimax-m3', [60, 180, 65]],
  ['minimax-m3.1-flash', [20, 80, 25]],
  ['step-5-preview', [15, 60, 20]],
  ['qwen3.8-max', [15, 60, 20]],
  ['qwen3.8-flash', [30, 90, 35]],
  ['qwen3.7-plus', [60, 180, 65]],
  ['qwen4-max', [15, 60, 20]],
  ['gemini-4-argon', [15, 60, 20]],
  ['longcat-2.5', [60, 240, 65]],
  ['jev-1.14', [10, 40, 15]],
  ['gemini-decision-1', [10, 40, 15]],
  ['gpt-6-luna-decision', [10, 40, 15]],
  ['text-embedding-3-small', [10, 40, 15]],
  ['qwen3-embedding-8b', [10, 40, 15]],
  ['gemini-embedding-2', [10, 40, 15]],
  ['minimax-m4', [15, 60, 20]],
  ['glm-5.4', [15, 60, 20]],
  ['step-5', [60, 180, 65]],
  ['hy4-flash', [100, 200, 105]],
])
const FREE_MODELS = new Set([
  'beam-free', 'iceman-contributor-free', 'hy4-flash-free', 'hungerg-free',
  'beam-contributor', 'subq-savant-1.4-free', 'muse-ember-1.1-free',
])

export function monthlyPoolFor(modelId, plan = 'go') {
  const column = PLANS.indexOf(plan)
  if (column < 0) return null
  if (FREE_MODELS.has(modelId)) return 0
  return POOLS.get(modelId)?.[column] ?? null
}

/** Sum full-precision model cost / its plan's pool; never alter dollar amounts. */
export function allowanceFor(models, plan = 'go') {
  let fraction = 0
  const unavailableModels = []
  for (const entry of models) {
    const pool = monthlyPoolFor(entry.id, plan)
    if (pool === 0 && entry.amount === 0) continue
    if (!(pool > 0) || !Number.isFinite(entry.amount) || entry.amount < 0) {
      unavailableModels.push(entry.id)
      continue
    }
    fraction += entry.amount / pool
  }
  return {
    plan,
    percent: PLANS.includes(plan) && unavailableModels.length === 0 ? fraction * 100 : null,
    unavailableModels,
  }
}
