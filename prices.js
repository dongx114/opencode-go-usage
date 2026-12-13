/**
 * OpenCode Go model rate table.
 *
 * Rates are US dollars per one million tokens and come from OpenCode's Go
 * model catalog. The display layer never contains rates: every amount is
 * derived from this table (and from the per-record rate snapshot written when
 * the usage row is recorded).
 */
export const CURRENCY = 'USD'
export const PRICE_UNIT = 'USD per 1M tokens'

const model = (id, name, input, cacheRead, output) => ({ id, name, input, cacheRead, output })

export const MODELS = [
  model('deepseek-v4.1-flash', 'DeepSeek V4.1 Flash', 0.15, 0.003, 0.6),
  model('deepseek-v4-pro', 'DeepSeek V4 Pro', 0.66, 0.022, 1.98),
  model('glm-5.3', 'GLM-5.3', 1.4, 0.26, 4.4),
  model('glm-5.3-flash', 'GLM-5.3-Flash', 0.15, 0.03, 0.5),
  model('kimi-k3.1-pro', 'Kimi K3.1 Pro', 2, 0.2, 10),
  model('kimi-k3', 'Kimi K3', 3, 0.3, 15),
  model('kimi-k2.7-code', 'Kimi K2.7 Code', 0.95, 0.19, 4),
  model('qwen4-max', 'Qwen4 Max', 1.5, 0.075, 4.5),
  model('qwen3.8-max', 'Qwen3.8 Max', 2, 0.25, 6),
  model('qwen3.8-flash', 'Qwen3.8 Flash', 0.15, 0.016, 0.47),
  model('qwen3.7-plus', 'Qwen3.7 Plus', 0.4, 0.04, 1.6),
  model('minimax-m3.1-flash', 'MiniMax M3.1 Flash', 0.15, 0.015, 0.6),
  model('minimax-m3', 'MiniMax-M3', 0.3, 0.06, 1.2),
  model('mimo-v2.6-pro', 'MiMo-V2.6-Pro', 0.435, 0.003625, 0.87),
  model('mimo-v2.6-flash', 'MiMo-V2.6-Flash', 0.14, 0.0028, 0.28),
  model('gpt-6-luna', 'GPT-6 Luna', 0.1, 0.01, 0.5),
  model('gpt-5.6-luna', 'GPT-5.6 Luna', 0.2, 0.02, 1.2),
  model('claude-haiku-5-5', 'Claude Haiku 5.5', 0.1, 0.01, 0.5),
  model('gemini-4-argon', 'Gemini 4 Argon', 4, 0.2, 20),
  model('grok-4.7', 'Grok 4.7', 2, 0.5, 6),
  model('hy4', 'Hy4', 0.834, 0.042, 2.501),
  model('hy4-preview', 'Hy4 preview', 0.834, 0.042, 2.501),
  model('hy3', 'Hy3', 0.14, 0.035, 0.58),
  model('step-5-preview', 'Step 5 Preview', 1, 0.1, 2.7),
  model('longcat-2.5', 'LongCat-2.5', 0.3, 0.006, 1.2),
  model('muse-spark-1.3-contributor', 'Muse Spark 1.3 Contributor', 0.1, 0.002, 0.2),
  model('muse-spark-1.2-contributor', 'Muse Spark 1.2 Contributor', 0.1, 0.002, 0.2),
  model('beam-free', 'Beam Free', 0, 0, 0),
  model('iceman-contributor-free', 'Iceman Contributor Free', 0, 0, 0),
  model('hy4-flash-free', 'Hy4 flash Free', 0, 0, 0),
  // Append new IDs to preserve existing model colors and retired-model history.
  model('minimax-m4', 'MiniMax M4', 0.8, 0.05, 3.1),
  model('glm-5.4', 'GLM-5.4', 1.4, 0.26, 4.4),
  model('step-5', 'Step 5', 1, 0.1, 2.7),
  model('hy4-flash', 'Hy4 flash', 0.07, 0.003, 0.281),
  model('beam-contributor', 'Beam Contributor', 0, 0, 0),
  model('subq-savant-1.4-free', 'SubQ Savant 1.4 Free', 0, 0, 0),
  model('muse-ember-1.1-free', 'Muse Ember 1.1 Free', 0, 0, 0),
  model('jev-1.14', 'Jev 1.14', 0.042, 0, 0),
  model('gemini-decision-1', 'Gemini Decision 1', 0.1, 0, 0),
  model('gpt-6-luna-decision', 'GPT-6 Luna Decision', 0.1, 0.01, 0),
  model('text-embedding-3-small', 'text-embedding-3-small', 0.02, 0, 0),
  model('qwen3-embedding-8b', 'Qwen3 Embedding 8B', 0.01, 0, 0),
  model('gemini-embedding-2', 'Gemini Embedding 2', 0.2, 0, 0),
  model('hungerg-free', 'HungerG Free', 0, 0, 0),
]

export const MODEL_BY_ID = new Map(MODELS.map((entry, index) => [entry.id, { ...entry, index }]))

const PALETTE = [
  '#4F7CFF', '#22B8A7', '#F59E0B', '#EF6A6A', '#8B5CF6',
  '#2DB55D', '#E0679A', '#0EA5E9', '#D97706', '#14B8A6',
]

// Verified against https://opencode.ai/inference/go/v1/models on 2026-12-14.
// UTC weekdays 01:00–04:00 and 06:00–10:00; interval ends are exclusive.
// Keep exact model IDs: unrelated models must not inherit DeepSeek's multiplier.
const PEAK_MODELS = new Set(['deepseek-v4.1-flash', 'deepseek-v4-pro'])

/** Official peak multiplier at a usage event's timestamp, independent of local TZ. */
export function priceMultiplierFor(modelId, at) {
  if (!PEAK_MODELS.has(modelId) || typeof at !== 'number' || !Number.isFinite(at)) return 1
  const date = new Date(at)
  const weekday = date.getUTCDay()
  if (!(weekday >= 1 && weekday <= 5)) return 1
  const minute = date.getUTCHours() * 60 + date.getUTCMinutes()
  return (minute >= 60 && minute < 240) || (minute >= 360 && minute < 600) ? 2 : 1
}

/** Stable, distinct color per catalog model. */
export function colorFor(modelId) {
  const entry = MODEL_BY_ID.get(modelId)
  const index = entry?.index ?? MODELS.length
  if (index < PALETTE.length) return PALETTE[index]
  return `hsl(${Math.round((index * 137.508) % 360)} 60% 52%)`
}

/** The rate snapshot persisted beside one usage row. */
export function ratesFor(modelId, at) {
  const entry = MODEL_BY_ID.get(modelId)
  const multiplier = priceMultiplierFor(modelId, at)
  return {
    cacheHit: (entry?.cacheRead ?? 0) * multiplier,
    cacheMiss: (entry?.input ?? 0) * multiplier,
    output: (entry?.output ?? 0) * multiplier,
    currency: CURRENCY,
    unit: PRICE_UNIT,
  }
}

/** Human display name for a model id, falling back to the id. */
export function displayNameFor(modelId) {
  return MODEL_BY_ID.get(modelId)?.name ?? modelId
}
