/**
 * One scheduled check: every candidate that Bedrock lists (discovery.ts), at
 * each level its family takes, then the stored status is updated. Only model
 * IDs, levels, and fixed codes are logged: never a reply or an error message
 * from AWS.
 */
import type { BedrockClient } from '@aws-sdk/client-bedrock'
import type { BedrockRuntimeClient } from '@aws-sdk/client-bedrock-runtime'
import type { DynamoDBClient } from '@aws-sdk/client-dynamodb'
import { choicesOf } from '../chat/catalog'
import { probeAll, type ProbeResult } from '../chat/probe'
import { defaultOf } from './default'
import catalog from '../../../../config/models.json'
import { admit, discover, withinLimit, type Found } from './discovery'
import { addedModels, nextStatus, readStatus, toolTestsDue, withToolTests, writeStatus, type Status } from './status'
import { testTools } from './tool-test'

export interface Deps {
  bedrock: Pick<BedrockRuntimeClient, 'send'>
  /** Rejects if the models cannot be reached at all (model-account.ts). */
  modelReady?(): Promise<void>
  /** Bedrock's control API, to list models. */
  models: Pick<BedrockClient, 'send'>
  fetch: typeof fetch
  dynamo: Pick<DynamoDBClient, 'send'>
  env: Record<string, string | undefined>
  now(): Date
  /** Time left before the function is stopped. */
  remainingMs(): number
}

export interface Summary {
  /** 'off' while chat is turned off: no model is called. */
  check: 'done' | 'off'
  passed: number
  failed: number
  hidden: number
  /** Models now offered. */
  added: number
  /** Of those, the models that may be given tools. Only while tools are on. */
  withTools?: number
}

export async function checkModels(deps: Deps): Promise<Summary> {
  if (deps.env.CHAT_ENABLED !== 'true') {
    console.log('model_check: off')
    return { check: 'off', passed: 0, failed: 0, hidden: 0, added: 0 }
  }
  const table = deps.env.STATUS_TABLE
  const maxTokens = Number(deps.env.MAX_OUTPUT_TOKENS)
  const timeoutMs = Number(deps.env.CALL_TIMEOUT_MS)
  if (!table || !(maxTokens >= 1) || !(timeoutMs >= 1)) throw new Error('not configured')

  // #334: every call would fail, which would count against every model, so the
  // stored list is left as it is.
  try {
    await deps.modelReady?.()
  } catch {
    console.error('model_check: model_role')
    throw new Error('model_role')
  }

  // Read first: if the table cannot be read, no model is called.
  const previous = await readStatus(deps.dynamo, table)

  // If Bedrock or the price list cannot be read, or they leave no candidate at
  // all, the models already found are asked again and no new one is added. This
  // list is the only one there is, so an empty answer must not end chat. A price
  // that was read and is over the limit does drop its model, even the last (#179).
  // What the price rule has decided so far, and the default before this check.
  const known = new Set([...(previous?.admitted ?? []), ...(previous?.found ?? []).map(({ id }) => id)])
  let held = previous?.held ?? {}
  const before = addedModels(previous, maxTokens)
  const current = before.find(({ id }) => id === defaultOf(before, previous?.released))?.price
  let listed: Found[] = previous?.found ?? []
  let released: Record<string, string> = {}
  try {
    const region = deps.env.AWS_REGION ?? 'us-east-1'
    const { found, skipped, ...rest } = await discover(deps.models, deps.fetch, region, maxTokens, previous?.found)
    if (found.length) {
      const judged = admit(found, { known, held, current, maxTokens })
      listed = judged.allowed
      held = judged.held
      for (const { id } of listed) known.add(id)
      const limit = catalog.discovery.newModelMaxPercentAboveDefault
      for (const { id, percent } of judged.over) {
        console.log(`model_check: ${id} held_back ${percent}% over the default, limit ${limit}%`)
      }
    } else {
      console.error('model_check: discovery_empty')
      listed = listed.filter(({ id }) => !skipped.some((entry) => entry.id === id && entry.reason === 'too_dear'))
    }
    released = rest.released
    for (const { id, reason } of skipped) console.log(`model_check: ${id} skipped ${reason}`)
    for (const { id, priceMissed } of found) {
      if (priceMissed) console.log(`model_check: ${id} kept no_price ${priceMissed}`)
    }
  } catch {
    console.error('model_check: discovery_unavailable')
  }

  // A stored price can be over a limit that has since been lowered.
  listed = listed.filter(({ price }) => withinLimit(price, maxTokens))

  const report = ({ choice, ok, failure }: ProbeResult) => {
    console.log(`model_check: ${choice.modelId} ${choice.effort ?? '-'} ${ok ? 'pass' : (failure ?? 'failed')}`)
  }
  const choices = listed.flatMap(({ id }) => choicesOf(id))
  const results = await probeAll(deps.bedrock, choices, maxTokens, timeoutMs, report)

  const now = deps.now()
  let status: Status = {
    ...nextStatus(previous, results, now, listed, released),
    admitted: [...known].sort(),
    held,
  }
  // Stored before the tool tests, so that running out of time cannot lose it.
  await writeStatus(deps.dynamo, table, status)
  // Only while tools are on: with them off nothing more is asked or billed.
  const toolsOn = deps.env.TOOLS_ENABLED === 'true'
  const due = toolsOn ? toolTestsDue(status, results) : []
  if (due.length) {
    const tested = await testTools(deps.bedrock, due, maxTokens, deps.remainingMs, ({ choice, verdict, usable }) => {
      const outcome = verdict === 'untested' ? 'untested' : usable ? 'pass' : 'fail'
      console.log(`model_check: ${choice.modelId} ${choice.effort ?? '-'} tools ${outcome}`)
    })
    if (tested.some(({ verdict }) => verdict !== 'untested')) {
      status = withToolTests(status, tested)
      await writeStatus(deps.dynamo, table, status)
    }
  }
  const passed = results.filter((result) => result.ok).length
  const added = addedModels(status, maxTokens)
  console.log(`model_check: default ${defaultOf(added, status.released) ?? '-'}`)
  return {
    check: 'done',
    passed,
    failed: results.length - passed,
    hidden: status.choices.filter((entry) => entry.hidden).length,
    added: added.length,
    ...(toolsOn && { withTools: added.filter((model) => model.tools).length }),
  }
}
