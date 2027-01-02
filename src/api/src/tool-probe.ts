/**
 * The owner's check of which models can use a tool (#150). It makes billed
 * Bedrock calls outside the app's usage cap. Run from src/api:
 *
 *   npm run probe:tools -- --dry-run     what it would call, and the cost; no model is called
 *   npm run probe:tools                  every discovered model, at every level
 *   npm run probe:tools -- qwen gemma    only model IDs containing one of these
 *
 * Exits 1 if any model does not pass.
 *
 * It ignores the model role (MODEL_ROLE_ARN, #334), which only the deployed
 * functions may assume: models are listed and called in the account of your own
 * credentials. To check another account's models, use a profile for it.
 */
import { BedrockClient } from '@aws-sdk/client-bedrock'
import { BedrockRuntimeClient } from '@aws-sdk/client-bedrock-runtime'
import { choicesOf } from './chat/catalog'
import { CALLS_PER_CHOICE, INPUT_TOKENS_PER_CALL, MAX_CALLS_PER_CHOICE, modelVerdict, probeAllTools } from './chat/tool-probe'
import { discover, type Price } from './models/discovery'

// The same output limit and time budget as the deployed function (infra/dev).
const maxTokens = Number(process.env.MAX_OUTPUT_TOKENS ?? 4096)
const TIMEOUT_MS = 175_000
const region = process.env.AWS_REGION ?? 'us-east-1'

const usd = (price: Price, inputTokens: number, outputTokens: number) =>
  (inputTokens * price.inputUsdPerMillion + outputTokens * price.outputUsdPerMillion) / 1_000_000

async function main() {
  const args = process.argv.slice(2)
  const dryRun = args.includes('--dry-run')
  const wanted = args.filter((arg) => !arg.startsWith('--'))
  if (args.some((arg) => arg.startsWith('--') && arg !== '--dry-run')) throw new Error('the only option is --dry-run')
  if (!(maxTokens >= 1)) throw new Error('MAX_OUTPUT_TOKENS must be a number')

  // Lists models and reads the public price list, as the daily check does. No model is called.
  const { found } = await discover(new BedrockClient({ region }), fetch, region, maxTokens)
  const prices = new Map<string, Price>(found.map(({ id, price }) => [id, price]))
  const choices = found.flatMap(({ id }) => choicesOf(id))

  const picked = choices.filter((choice) => !wanted.length || wanted.some((part) => choice.modelId.includes(part)))
  if (!picked.length) throw new Error('no model matches')

  let expected = 0
  let worst = 0
  for (const choice of picked) {
    const price = prices.get(choice.modelId)!
    // Expected: 400 input and 300 output tokens a call, a guess.
    expected += CALLS_PER_CHOICE * usd(price, 400, 300)
    worst += MAX_CALLS_PER_CHOICE * usd(price, INPUT_TOKENS_PER_CALL, maxTokens)
  }
  const models = new Set(picked.map((choice) => choice.modelId))
  console.log(`${models.size} models, ${picked.length} model and effort pairs in ${region}:`)
  for (const id of models) {
    console.log(`  ${id}  ${picked.filter((c) => c.modelId === id).map((c) => c.effort ?? '-').join(', ')}`)
  }
  console.log(
    `Calls: ${picked.length * CALLS_PER_CHOICE} expected, at most ${picked.length * MAX_CALLS_PER_CHOICE}` +
      ' (the SDK may retry a failed request once).',
  )
  console.log(`Model cost: about USD ${expected.toFixed(3)}, at most about USD ${worst.toFixed(2)}.`)
  console.log(`Output limit ${maxTokens} tokens, as chat.\n`)
  if (dryRun) return

  const client = new BedrockRuntimeClient({ region, maxAttempts: 2 })
  const results = await probeAllTools(client, picked, maxTokens, TIMEOUT_MS, (result) => {
    const { choice, verdict, reasons, calls, detail } = result
    console.log(`${verdict.toUpperCase().padEnd(8)} ${choice.modelId}  effort=${choice.effort ?? '-'}  calls=${calls}`)
    for (const reason of reasons) console.log(`         ${reason}`)
    if (detail) console.log(`         ${detail}`)
  })

  console.log('\nBy model (paste into docs/tool-use-results.md):\n')
  console.log('| Model | Result | Reason |\n| --- | --- | --- |')
  let cost = 0
  let calls = 0
  for (const [id, levels] of results) {
    const { verdict, reason } = modelVerdict(levels)
    console.log(`| \`${id}\` | ${verdict} | ${reason.replaceAll('|', '/')} |`)
    if (verdict !== 'pass') process.exitCode = 1
    for (const level of levels) {
      calls += level.calls
      cost += usd(prices.get(id)!, level.inputTokens, level.outputTokens)
    }
  }
  console.log(`\n${calls} calls. Model cost from reported tokens: about USD ${cost.toFixed(4)}.`)
}

main().catch((error: unknown) => {
  console.error((error as Error).message)
  process.exitCode = 1
})
