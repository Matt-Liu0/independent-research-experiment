// Cost accounting and the spending cap (plan D8). The runner stops BEFORE a call whose worst-case
// cost would take total spend past budgetUSD, so the cap is never crossed even with calls in flight.
import type { Price } from './config'
import { textOf, type CompletionRequest, type Usage } from './types'

const PER = 1_000_000

export function costUSD(usage: Usage, price: Price): number {
  return (
    (usage.inputTokens * price.input +
      usage.outputTokens * price.output +
      usage.cacheReadTokens * price.cacheRead +
      usage.cacheWriteTokens * price.cacheWrite) /
    PER
  )
}

/**
 * A deliberately high estimate of one call's cost: 1 token per 3 characters (real text runs closer
 * to 4), all input at the higher of the full and cache-write rates, and the full maxTokens of output.
 */
export function worstCaseCostUSD(request: CompletionRequest, price: Price): number {
  // Tool calls, results and definitions count too; replayed raw blocks (thinking, signatures) are
  // counted by their JSON size, which overstates them, as an upper bound should.
  const messageChars = (m: CompletionRequest['messages'][number]) =>
    textOf(m.content).length +
    (m.toolResults ?? []).reduce((n, r) => n + r.output.length + 40, 0) +
    (m.raw ? JSON.stringify(m.raw.data).length : JSON.stringify(m.toolCalls ?? []).length)
  const chars =
    request.system.length +
    request.messages.reduce((n, m) => n + messageChars(m), 0) +
    JSON.stringify(request.responseFormat ?? '').length +
    JSON.stringify(request.tools ?? []).length
  const inputTokens = Math.ceil(chars / 3) + 50
  return (inputTokens * Math.max(price.input, price.cacheWrite) + request.maxTokens * price.output) / PER
}

export class BudgetExceededError extends Error {
  override name = 'BudgetExceededError'
}

/** Tracks spend against the cap. Reserve the worst case before a call, then settle with the real cost. */
export class Budget {
  private spent: number
  private readonly held = new Map<number, number>()
  private nextId = 0

  readonly capUSD: number

  /** alreadySpentUSD: spend already recorded, e.g. from the log of an earlier run being resumed. */
  constructor(capUSD: number, alreadySpentUSD = 0) {
    this.capUSD = capUSD
    this.spent = alreadySpentUSD
  }

  get spentUSD(): number {
    return this.spent
  }

  get reservedUSD(): number {
    let total = 0
    for (const v of this.held.values()) total += v
    return total
  }

  /** Throws BudgetExceededError if this call could push spend past the cap. */
  reserve(worstCaseUSD: number): number {
    if (this.spent + this.reservedUSD + worstCaseUSD > this.capUSD) {
      throw new BudgetExceededError(
        `Stopping before a call that could cost up to $${worstCaseUSD.toFixed(4)}: spent $${this.spent.toFixed(4)}, ` +
          `$${this.reservedUSD.toFixed(4)} in flight, cap $${this.capUSD.toFixed(2)} (config/models.json budgetUSD).`,
      )
    }
    const id = this.nextId++
    this.held.set(id, worstCaseUSD)
    return id
  }

  settle(id: number, actualUSD: number): void {
    if (!this.held.delete(id)) throw new Error(`Budget: unknown or already settled reservation ${id}`)
    this.spent += actualUSD
  }
}
