/**
 * Where model calls are made from (#334). With MODEL_ROLE_ARN blank, the
 * default, the function's own role calls Bedrock. With it set, every call is
 * made with that role's credentials, in the account that holds it: a temporary
 * way to run while this account's model limits are zero (infra/model-account).
 * Listing models, web search and everything else stay in this account.
 */
import { BedrockRuntimeClient, type BedrockRuntimeClientConfig } from '@aws-sdk/client-bedrock-runtime'
import { AssumeRoleCommand, STSClient } from '@aws-sdk/client-sts'
import { ChatFailure } from '../chat/model'

/** Credentials this close to expiring are replaced. The SDK uses the same margin. */
export const REFRESH_MARGIN_MS = 5 * 60_000
const ASSUME_TIMEOUT_MS = 10_000

export interface ModelAccess {
  bedrock: BedrockRuntimeClient
  /**
   * Rejects if the role is set and cannot be assumed. Asked before anything is
   * taken from a budget or counted, so that such a failure costs nothing.
   */
  ready(): Promise<void>
}

interface Options {
  sts?: Pick<STSClient, 'send'>
  now?: () => number
  /** For tests: where the model requests go. */
  requestHandler?: BedrockRuntimeClientConfig['requestHandler']
}

export function modelAccess(
  env: Record<string, string | undefined>,
  { sts, now = Date.now, requestHandler }: Options = {},
): ModelAccess {
  // The same attempts everywhere: one retry at most.
  const config = { maxAttempts: 2, ...(requestHandler && { requestHandler }) }
  const roleArn = env.MODEL_ROLE_ARN
  if (!roleArn) return { bedrock: new BedrockRuntimeClient(config), ready: async () => {} }

  const client = sts ?? new STSClient({ maxAttempts: 2 })
  let cached: { accessKeyId: string; secretAccessKey: string; sessionToken: string; expiration: Date } | undefined
  let pending: Promise<NonNullable<typeof cached>> | undefined

  const assume = async () => {
    try {
      const { Credentials: issued } = await client.send(
        new AssumeRoleCommand({ RoleArn: roleArn, RoleSessionName: 'conceptchat-model' }),
        { abortSignal: AbortSignal.timeout(ASSUME_TIMEOUT_MS) },
      )
      const { AccessKeyId, SecretAccessKey, SessionToken, Expiration } = issued ?? {}
      if (!AccessKeyId || !SecretAccessKey || !SessionToken || !Expiration) throw new Error('no credentials')
      return {
        accessKeyId: AccessKeyId,
        secretAccessKey: SecretAccessKey,
        sessionToken: SessionToken,
        expiration: Expiration,
      }
    } catch {
      // A fixed code only: the error names the role and the account.
      console.error('model_role: assume_failed')
      throw new ChatFailure('unavailable')
    }
  }

  const credentials = async () => {
    if (cached && cached.expiration.getTime() - now() > REFRESH_MARGIN_MS) return cached
    // One request for all who ask at once. A failure is not kept.
    pending ??= assume().finally(() => {
      pending = undefined
    })
    cached = await pending
    return cached
  }

  return {
    bedrock: new BedrockRuntimeClient({ ...config, credentials }),
    ready: async () => {
      await credentials()
    },
  }
}
