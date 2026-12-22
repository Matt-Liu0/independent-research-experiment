// The one way the pipeline calls a model: data guard → cost cap → call → log. Probes, the
// baseline and policy emission all go through callModel, so none of them can skip a step.
import { sendGuarded } from '../guard'
import type { Transcript } from '../data/load'
import type { JsonlLog, LogRow } from '../log'
import type { ModelConfig, RunConfig } from './config'
import { Budget, costUSD, worstCaseCostUSD } from './cost'
import type { CompletionRequest, CompletionResult, ModelClient } from './types'

export interface CallContext {
  run: RunConfig
  model: ModelConfig
  client: ModelClient
  budget: Budget
  log: JsonlLog
  now?: () => number
}

export interface CallInput {
  jobKey: string
  /** The transcript the request contains, or null if it contains none. Required for the data guard. */
  transcript: Pick<Transcript, 'studyCode' | 'done' | 'synthetic'> | null
  request: CompletionRequest
}

export interface CallOutcome {
  result: CompletionResult
  costUSD: number
  latencyMs: number
}

export async function callModel(ctx: CallContext, input: CallInput): Promise<CallOutcome> {
  const { run, model, client, budget, log } = ctx
  const now = ctx.now ?? Date.now
  if (client.provider !== model.provider || client.model !== model.model) {
    throw new Error(`Client ${client.provider}/${client.model} does not match config "${model.id}" (${model.provider}/${model.model})`)
  }
  const worstCaseUSD = worstCaseCostUSD(input.request, model.price)
  const send = async (): Promise<CallOutcome> => {
    const reservation = budget.reserve(worstCaseUSD) // throws before anything is sent
    const base: Omit<LogRow, 'modelServed' | 'response' | 'usage' | 'costUSD' | 'latencyMs' | 'error'> = {
      at: new Date(now()).toISOString(),
      jobKey: input.jobKey,
      configId: model.id,
      provider: model.provider,
      model: model.model,
      studyCode: input.transcript?.studyCode ?? null,
      request: input.request,
      worstCaseUSD,
    }
    const started = now()
    let result: CompletionResult
    try {
      result = await client.complete(input.request)
    } catch (e) {
      budget.settle(reservation, 0)
      log.append({ ...base, modelServed: null, response: null, usage: null, costUSD: 0, latencyMs: now() - started, error: e instanceof Error ? `${e.name}: ${e.message}` : String(e) })
      throw e
    }
    const latencyMs = now() - started
    const cost = costUSD(result.usage, model.price)
    budget.settle(reservation, cost)
    log.append({
      ...base,
      modelServed: result.modelServed,
      response: { text: result.text, stopReason: result.stopReason, refused: result.refused },
      usage: result.usage,
      costUSD: cost,
      latencyMs,
      error: null,
    })
    return { result, costUSD: cost, latencyMs }
  }
  if (input.transcript === null) return send()
  return sendGuarded(input.transcript, client.provider, { irbClearedForThirdParties: run.irbClearedForThirdParties }, send)
}
