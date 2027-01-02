import type { BedrockRuntimeClient } from '@aws-sdk/client-bedrock-runtime'
import type { DynamoDBClient } from '@aws-sdk/client-dynamodb'
import type { APIGatewayProxyEvent } from 'aws-lambda'
import { randomUUID } from 'node:crypto'
import { auditMode, costMicroUsd, DEFAULT_RETENTION_DAYS, startRecord, type Outcome } from '../audit/record'
import { budgetsFrom, giveBack, takeFromBudget } from '../budget/budget'
import { readIdentity } from '../claims'
import { corsHeaders, securityHeaders } from '../http'
import { recall as recallInstructions } from '../instructions/store'
import { openReader, recallWith, systemText, type MemoryDeps, type Reader } from '../memory/chat'
import { defaultOf } from '../models/default'
import type { Price } from '../models/discovery'
import { addedModels, outputTokens, readStatus } from '../models/status'
import { instructionsOf } from '../projects/store'
import { limit } from '../memory/handle'
import { idTokenOf, subjectOf } from '../session'
import { DEFAULT_BLOCKED_MESSAGE, listed, namedHosts, namesBlocked } from '../tools/blocked'
import { toCall, toolSpecs } from '../tools/chat-tools'
import { SEARCH_SERVER_ID, type Server } from '../tools/config'
import type { DomainCheck } from '../tools/domain-check'
import type { GatewayRequest } from '../tools/gateway'
import { searchNote } from '../tools/web-search'
import { replyIdOf, sign, verify } from './approval'
import { findChoice, type Choice, type Refusal } from './catalog'
import { fitTurns, instructionText, ownBlocks, type Block } from './instructions'
import { readRequest } from './limits'
import { startReply, toFailure, type Failure, type ModelEvent } from './model'
import { allowedTools, runCalls, stepMessages } from './tool-loop'
import { jsonBytes, MAX_CALLS, MAX_RESULTS_BYTES, type Step } from './tool-steps'
import { isTitleRequest, makeTitle, readTitleRequest } from './title'
import { reserveChat, reserveSearch } from './usage'

export interface Reply {
  write(chunk: string): void
  end(): void
}

export interface Deps {
  bedrock: Pick<BedrockRuntimeClient, 'send'>
  /** Rejects if the models cannot be reached at all (models/model-account.ts). */
  modelReady?(): Promise<void>
  dynamo: Pick<DynamoDBClient, 'send'>
  /** Starts the HTTP response. Called exactly once. */
  open(statusCode: number, headers: Record<string, string>): Reply
  env: Record<string, string | undefined>
  now(): Date
  /** Milliseconds allowed for the model and any tools. */
  budgetMs: number
  /** For reading the caller's memories with the caller's own session (#165). */
  memory?: MemoryDeps
  /** Present only while tools (#150) or web search (#242) are on. */
  tools?: {
    request: GatewayRequest
    servers: readonly Server[]
    signingKey: string
    checkDomains?: DomainCheck
    /** The deployer's list (#262). */
    blockedDomains?: readonly string[]
  }
}

/**
 * Bedrock adds text of its own around a request (a model's template, the tool
 * instructions), so this much is allowed for on top of its bytes.
 */
const TEMPLATE_TOKENS = 1_000

const STATUS: Record<Failure, number> = {
  throttled: 429,
  timeout: 504,
  model_unavailable: 502,
  unavailable: 503,
  broken: 502,
  failed: 500,
}

/**
 * Only what the last check offers may be called (#171). Null if that cannot be
 * read: then nothing is called.
 */
async function offeredChoice(
  model: string | undefined,
  effort: string | undefined,
  deps: Deps,
): Promise<{ choice: Choice; usesTools: boolean; price: Price } | Refusal | null> {
  try {
    const table = deps.env.STATUS_TABLE
    if (!table) return null
    const status = await readStatus(deps.dynamo, table)
    const offered = addedModels(status, outputTokens(deps.env.MAX_OUTPUT_TOKENS))
    const choice = findChoice(offered, model, effort, defaultOf(offered, status?.released))
    if (typeof choice === 'string') return choice
    const picked = offered.find((entry) => entry.id === choice.modelId)!
    return { choice, usesTools: Boolean(picked.tools), price: picked.price }
  } catch {
    return null
  }
}

/**
 * One model call of a chat turn. The response is either an error status with
 * `{"code"}`, or 200 with one JSON event per line: any number of `delta`, then
 * `done` (with the token counts and `costUsd`, when Bedrock reports counts) or
 * `error`.
 *
 * Before any of that, the most the request could cost is taken from the user's
 * budget (#228, budget/budget.ts). If that cannot be done, nothing is called.
 *
 * Unless the deployment's audit mode is `strict`, a usage record without content
 * is written before the model is called (audit/record.ts). If it cannot be,
 * nothing is called.
 *
 * With `memory`, the reply starts with `{"type":"memory","count":n}`: how many
 * saved memories the model was given, with `unavailable` if any could not be.
 * With `instructions`, it starts with `{"type":"instructions","applied":bool}`
 * too (#285): whether the model was given them.
 *
 * With `project`, the instructions of that project of the caller's are put in
 * the system prompt, and the reply starts with `{"type":"project","applied"}`:
 * false if they could not be used.
 *
 * With web search on (docs/web-search-design.md), no memory or project is read, the model
 * is told the date and time, and a search's `tool_result` carries its `sources`,
 * after their sites are checked (#245).
 *
 * With web search on, a message that names a blocked site is answered with
 * `done`, stopReason `blocked_site` and the fixed `message`, before anything is
 * counted, recorded, or called (#262). A search the model asks for that names a
 * listed site ends the reply the same way, and is not offered.
 *
 * With tools (docs/mcp-tools-design.md): `tool_calls` comes before a `done`
 * whose stopReason is `tool_use`, and a request that continues the reply starts
 * with one `tool_result` for each of those calls.
 * A body with `title` instead of `messages` asks for a conversation title
 * (#56, title.ts), answered with one JSON object.
 *
 * Nothing from the request, the reply, or the caller is ever logged.
 */
export async function handleChat(event: APIGatewayProxyEvent, deps: Deps): Promise<void> {
  const origin = event.stageVariables?.allowedOrigin
  const open = (statusCode: number, contentType: string) =>
    deps.open(statusCode, {
      'content-type': contentType,
      'cache-control': 'no-store',
      ...securityHeaders,
      ...corsHeaders(origin),
    })
  const refuse = (statusCode: number, code: string) => {
    const reply = open(statusCode, 'application/json')
    reply.write(JSON.stringify({ code }))
    reply.end()
  }

  let reply: Reply | undefined
  const send = (item: object) => {
    reply ??= open(200, 'application/x-ndjson')
    reply.write(`${JSON.stringify(item)}\n`)
  }
  const started = Date.now()
  /** For the usage record: what was sent, and what Bedrock counted. */
  const outcome: Outcome = { searches: 0, tool: false }
  let settle: ((outcome: Outcome) => Promise<void>) | undefined
  /** Gives back the part of the budget that was taken and not used. */
  let repay: (() => Promise<void>) | undefined
  /** Whether a tool or model may have been reached, and so billed. */
  let called = false
  const repayBudget = async () => {
    const once = repay
    repay = undefined
    try {
      await once?.()
    } catch {
      // The budget keeps the most the request could have cost.
      console.warn('chat_budget: not_corrected')
    }
  }
  const abort = new AbortController()
  const timer = setTimeout(() => abort.abort(), deps.budgetMs)
  try {
    const identity = readIdentity(event.requestContext.authorizer?.claims, deps.env.CLIENT_ID)
    if (!identity) {
      console.warn('deny: claims_rejected')
      return refuse(401, 'unauthorized')
    }
    if (deps.env.CHAT_ENABLED !== 'true') return refuse(503, 'disabled')

    // A title for a saved conversation (#56): its own limits, and not a reply.
    if (isTitleRequest(event.body, event.isBase64Encoded)) {
      const wanted = readTitleRequest(event.body, event.isBase64Encoded)
      if (!wanted) return refuse(400, 'invalid_request')
      // A blocked site is refused here too (#262). A title request does not say
      // whether its chat was searching, so this applies while search is on at all.
      // The reply is the model's words: matched against the list, never looked up.
      const { tools } = deps
      if (tools?.servers.some((server) => server.id === SEARCH_SERVER_ID)) {
        const blocked = tools.blockedDomains ?? []
        if (
          listed(namedHosts(wanted.reply), blocked) ||
          (await namesBlocked(wanted.user, blocked, tools.checkDomains))
        ) {
          console.warn('chat_refused: blocked_site')
          return refuse(400, 'blocked_site')
        }
      }
      const { status, body } = await makeTitle(wanted, identity.sub, deps)
      const answer = open(status, 'application/json')
      answer.write(JSON.stringify(body))
      answer.end()
      return
    }

    const request = readRequest(event.body, event.isBase64Encoded)
    if (!request) return refuse(400, 'invalid_request')
    // Refused before counting: nothing that is not offered costs anything.
    const found = await offeredChoice(request.model, request.effort, deps)
    if (found === null) {
      console.error('chat_failed: unavailable')
      return refuse(503, 'unavailable')
    }
    if (found === 'unknown_model') return refuse(400, 'model_unavailable')
    if (found === 'unknown_effort') return refuse(400, 'invalid_request')
    const { choice, usesTools, price } = found

    const { servers, turns, toolRun } = request
    // Memories are not sent while search is on (#242): a query could carry them out.
    const searching = servers.includes(SEARCH_SERVER_ID)
    const useMemory = request.memory && !searching
    // Nor are a project's instructions (#284), or custom ones, which can also
    // say things about the user (#285).
    const project = searching ? undefined : request.project
    const useInstructions = request.instructions && !searching
    // Whether anything the user saved is to be read.
    const reads = useMemory || useInstructions || project !== undefined
    // The token only unlocks the records of the person it names: the caller's own.
    const idToken = reads ? idTokenOf(event.headers) : undefined
    if (reads && (!idToken || subjectOf(idToken) !== identity.sub)) return refuse(401, 'unauthorized')
    const toolsDeps = servers.length ? deps.tools : undefined
    if (servers.length && (!toolsDeps || !usesTools)) return refuse(400, 'tools_unavailable')
    if (searching && !toolsDeps!.servers.some((server) => server.id === SEARCH_SERVER_ID)) {
      return refuse(400, 'tools_unavailable')
    }
    if (!servers.every((id) => toolsDeps!.servers.some((server) => server.id === id))) {
      return refuse(400, 'invalid_request')
    }
    const replyId = toolRun ? (replyIdOf(toolRun.state) ?? '') : randomUUID()
    const signed = {
      sub: identity.sub,
      replyId,
      model: choice.modelId,
      effort: choice.effort,
      servers,
      turns,
      // A reply is continued in the project it was begun in.
      ...(request.project && { project: request.project }),
    }
    // The signature is checked before the chat is counted or anything runs.
    if (toolRun && !verify(toolsDeps!.signingKey, toolRun.state, { ...signed, steps: toolRun.steps }, deps.now())) {
      return refuse(400, 'invalid_request')
    }

    const blockedDomains = toolsDeps?.blockedDomains ?? []
    const blockedMessage = deps.env.WEB_SEARCH_BLOCKED_MESSAGE || DEFAULT_BLOCKED_MESSAGE
    // Before anything is counted or called (#262). A continued reply passed this already.
    if (searching && !toolRun && (await namesBlocked(turns.at(-1)!.content, blockedDomains, toolsDeps!.checkDomains))) {
      console.warn('chat_refused: blocked_site')
      send({ type: 'done', stopReason: 'blocked_site', message: blockedMessage })
      reply!.end()
      return
    }

    const maxTokens = Number(deps.env.MAX_OUTPUT_TOKENS)
    const table = deps.env.USAGE_TABLE
    if (!table || !(maxTokens >= 1)) throw new Error('not configured')

    const tools = toolsDeps && allowedTools(toolsDeps.servers, servers)

    let reader: Reader | undefined
    if (idToken) {
      try {
        if (!deps.memory) throw new Error('not configured')
        reader = await openReader(deps.memory, deps.env, identity.sub, idToken)
      } catch {
        // Each thing that needed it says that it could not be read.
      }
    }
    let memory: { texts: string[]; unreadable: boolean } | undefined
    if (useMemory) {
      try {
        if (!reader) throw new Error('unreadable')
        memory = await recallWith(reader, deps.env, deps.now)
      } catch {
        // The chat goes on without it, and says so.
        console.warn('chat_memory: unavailable')
        memory = { texts: [], unreadable: true }
      }
    }
    let own: Awaited<ReturnType<typeof recallInstructions>> | undefined
    if (useInstructions) {
      try {
        if (!reader) throw new Error('unreadable')
        own = await recallInstructions({ ...reader, maxChars: limit(deps.env.INSTRUCTION_MAX_CHARS) })
      } catch {
        own = { unreadable: true }
      }
      if (own.unreadable) console.warn('chat_instructions: unavailable')
    }
    /** Whether the project's instructions could be used (#284). */
    let applied: boolean | undefined
    let projectText: string | null = null
    if (project) {
      try {
        if (reader) {
          projectText = await instructionsOf({ ...reader, maxChars: limit(deps.env.INSTRUCTION_MAX_CHARS) }, project)
        }
      } catch {
        // Said below, and the chat goes on without them.
      }
      applied = projectText !== null
      if (!applied) console.warn('chat_project: unavailable')
    }
    /** What the reply starts with: what of the user's saved text the model was given. */
    const told = [
      ...(applied !== undefined ? [{ type: 'project', applied }] : []),
      ...(memory
        ? [{ type: 'memory', count: memory.texts.length, ...(memory.unreadable && { unavailable: true }) }]
        : []),
      ...(own ? [{ type: 'instructions', applied: Boolean(own.own), ...(own.unreadable && { unavailable: true }) }] : []),
    ]
    // Saved instructions, in the order the model is told them: the project's after the user's own.
    const blocks: Block[] = [
      ...(own?.own ? ownBlocks(own.own) : []),
      ...(projectText ? [{ label: 'For the project this chat is in:', text: projectText }] : []),
    ]
    const instructions = instructionText(blocks, tools !== undefined)
    const system = [
      instructions,
      systemText(memory?.texts ?? [], tools !== undefined),
      ...(searching ? [searchNote(deps.now())] : []),
    ]
      .filter(Boolean)
      .join('\n\n')
    // The oldest exchanges make room for the instructions. A signature still covers all of them.
    const sent = fitTurns(turns, instructions, toolRun ? jsonBytes(toolRun.steps) : 0)
    if (!sent) return refuse(400, 'invalid_request')
    const specs = tools && toolSpecs(tools)

    const last = toolRun?.steps.at(-1)
    const approved = last?.calls.filter((call) => toolRun!.decisions[call.id] === 'approve') ?? []
    // A token is at least a byte. Results not yet in hand count in full.
    const maxInputTokens =
      jsonBytes([sent, system, specs ?? [], toolRun?.steps ?? []]) +
      (approved.length ? MAX_RESULTS_BYTES : 0) +
      TEMPLATE_TOKENS
    const searches = approved.filter((call) => call.server === SEARCH_SERVER_ID).length

    // #334: before anything is taken or counted, so that a model role that
    // cannot be assumed costs the user nothing.
    try {
      await deps.modelReady?.()
    } catch {
      console.error('chat_failed: model_role')
      return refuse(503, 'unavailable')
    }

    // Taken before the chat is counted, so that a refused user uses no chat.
    try {
      const budgets = budgetsFrom(deps.env)
      const most = costMicroUsd(price, maxInputTokens, maxTokens, searches)
      if ((await takeFromBudget(deps.dynamo, budgets, identity.sub, most)) === 'budget_used') {
        console.warn('chat_refused: budget_used')
        return refuse(402, 'budget_used')
      }
      repay = () => {
        const { usage, searches: sent } = outcome
        const cost = !called
          ? 0
          : costMicroUsd(price, usage?.inputTokens ?? maxInputTokens, usage?.outputTokens ?? maxTokens, sent)
        return giveBack(deps.dynamo, budgets, identity.sub, most - cost)
      }
    } catch {
      console.error('chat_failed: budget')
      return refuse(503, 'unavailable')
    }

    // Counted before the model is called. If counting fails, nothing is called.
    const reservation = await reserveChat(
      deps.dynamo,
      { table, daily: Number(deps.env.DAILY_LIMIT), monthly: Number(deps.env.MONTHLY_LIMIT) },
      deps.now(),
    )
    if (reservation !== 'ok') {
      console.warn(`chat_refused: ${reservation}`)
      return refuse(429, reservation)
    }

    // Recorded before any tool or model is called, at the most this can cost.
    if (auditMode(deps.env.AUDIT_MODE) === 'metadata') {
      try {
        const name = deps.env.AUDIT_TABLE
        if (!name) throw new Error('not configured')
        settle = await startRecord(
          deps.dynamo,
          { name, retentionDays: Number(deps.env.AUDIT_RETENTION_DAYS) || DEFAULT_RETENTION_DAYS },
          {
            sub: identity.sub,
            replyId,
            isNew: !toolRun,
            session: request.session,
            zdr: request.zdr,
            model: choice.modelId,
            price,
            maxInputTokens,
            maxOutputTokens: maxTokens,
            searches,
          },
          deps.now(),
        )
      } catch {
        console.error('chat_failed: audit')
        return refuse(503, 'unavailable')
      }
    }

    let steps: Step[] = []
    called = true
    if (toolRun) {
      // The response starts here, so that each result is seen as it arrives.
      const run = {
        request: toolsDeps!.request,
        tools: tools!,
        checkDomains: toolsDeps!.checkDomains,
        blockedDomains,
        sent: (search: boolean) => {
          if (search) outcome.searches++
          else outcome.tool = true
        },
        leftMs: () => deps.budgetMs - (Date.now() - started),
        countSearch: () =>
          reserveSearch(
            deps.dynamo,
            { table, daily: Number(deps.env.WEB_SEARCH_DAILY_LIMIT), monthly: Number(deps.env.WEB_SEARCH_MONTHLY_LIMIT) },
            identity.sub,
            deps.now(),
          ),
      }
      reply = open(200, 'application/x-ndjson')
      told.forEach(send)
      steps = await runCalls(toolRun, run, (result) => send({ type: 'tool_result', ...result }))
    }

    const events = await startReply(
      deps.bedrock,
      sent,
      maxTokens,
      abort.signal,
      choice,
      specs && { tools: specs, steps: stepMessages(steps) },
      system,
      // Without memories it is only a note, and the reply matters more.
      !memory?.texts.length && !instructions,
    )
    reply ??= open(200, 'application/x-ndjson')
    if (!toolRun) told.forEach(send)
    let text = ''
    for await (const item of events) {
      if (item.type === 'delta') {
        text += item.text
        send(item)
        continue
      }
      const { asked, ...stopped }: Extract<ModelEvent, { type: 'done' }> = item
      outcome.usage = stopped.usage
      // The cost is what the server worked out, with this request's searches.
      const { usage } = stopped
      // Before `done`, so that the screen then reads what is really left.
      await repayBudget()
      const done = usage
        ? { ...stopped, costUsd: costMicroUsd(price, usage.inputTokens, usage.outputTokens, outcome.searches) / 1_000_000 }
        : stopped
      if (!asked || !tools) {
        send(done)
        continue
      }
      // Not offered and not sent (#262): the reply ends here.
      const names = (call: (typeof asked)[number]) => {
        const found = toCall(tools, call)
        return found?.server === SEARCH_SERVER_ID && listed(namedHosts(String(found.input.query ?? '')), blockedDomains)
      }
      if (asked.some(names)) {
        console.warn('chat_refused: blocked_site')
        send({ ...done, stopReason: 'blocked_site', message: blockedMessage })
        continue
      }
      const room = MAX_CALLS - steps.reduce((sum, step) => sum + step.calls.length, 0)
      const calls = asked.map((one) => toCall(tools, one)).filter((call) => call !== null)
      if (room < 1 || !calls.length) {
        // The reply ends here, and says why.
        send({ ...done, stopReason: room < 1 ? 'tool_limit' : 'tool_refused' })
        continue
      }
      const waiting = { text, calls: calls.slice(0, room) }
      const state = sign(toolsDeps!.signingKey, { ...signed, steps: [...steps, waiting] }, deps.now())
      send({ type: 'tool_calls', calls: waiting.calls, state })
      send(done)
    }
    reply.end()
  } catch (error) {
    // An abort can surface under other names, so the signal decides.
    const code = abort.signal.aborted ? 'timeout' : toFailure(error)
    console.error(`chat_failed: ${code}`)
    await repayBudget()
    if (!reply) return refuse(STATUS[code], code)
    send({ type: 'error', code })
    reply.end()
  } finally {
    clearTimeout(timer)
    await repayBudget()
    try {
      await settle?.(outcome)
    } catch {
      // The record keeps the most the request could have cost.
      console.warn('chat_audit: not_corrected')
    }
  }
}
