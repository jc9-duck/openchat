/**
 * The owner's check that every discovered model answers in this account. It makes
 * one or two small, billed Bedrock calls per model and effort level, outside the app's
 * usage cap. Run from src/api: `npm run probe`. Exits 1 if any call fails.
 *
 * It ignores the model role (MODEL_ROLE_ARN, #334), which only the deployed
 * functions may assume: models are listed and called in the account of your own
 * credentials. To check another account's models, use a profile for it.
 */
import { BedrockClient } from '@aws-sdk/client-bedrock'
import { BedrockRuntimeClient } from '@aws-sdk/client-bedrock-runtime'
import { choicesOf } from './chat/catalog'
import { probeAll } from './chat/probe'
import { discover } from './models/discovery'

// The same output limit and time budget as the deployed function (infra/dev).
const maxTokens = Number(process.env.MAX_OUTPUT_TOKENS ?? 4096)
const TIMEOUT_MS = 175_000

async function main() {
  const region = process.env.AWS_REGION ?? 'us-east-1'
  // Lists models and reads the public price list, as the daily check does.
  const { found } = await discover(new BedrockClient({ region }), fetch, region, maxTokens)
  const client = new BedrockRuntimeClient({ region, maxAttempts: 2 })
  console.log(`Output limit ${maxTokens} tokens.`)
  const choices = found.flatMap(({ id }) => choicesOf(id))
  const results = await probeAll(client, choices, maxTokens, TIMEOUT_MS, (result) => {
    const { choice, ok, failure, stopReason, reasoned, text, detail } = result
    const what = `${choice.modelId}  effort=${choice.effort ?? '-'}`
    const reasoning = `reasoning=${reasoned ? 'yes' : 'no'}`
    if (ok) return console.log(`PASS  ${what}  ${reasoning}  stop=${stopReason}  ${JSON.stringify(text.slice(0, 60))}`)
    console.log(`FAIL  ${what}  ${reasoning}  ${failure}${stopReason ? `  stop=${stopReason}` : ''}`)
    if (detail) console.log(`      ${detail}`)
  })
  const failed = results.filter((result) => !result.ok).length
  console.log(`${results.length - failed} passed, ${failed} failed.`)
  if (failed) process.exitCode = 1
}

main().catch((error: unknown) => {
  console.error((error as Error).name)
  process.exitCode = 1
})
