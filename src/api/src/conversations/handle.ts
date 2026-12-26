import { DynamoDBClient } from '@aws-sdk/client-dynamodb'
import { KMSClient } from '@aws-sdk/client-kms'
import { S3Client } from '@aws-sdk/client-s3'
import { AssumeRoleWithWebIdentityCommand, type STSClient } from '@aws-sdk/client-sts'
import type { APIGatewayProxyEvent } from 'aws-lambda'
import { readIdentity } from '../claims'
import { respond } from '../http'
import { isConversationId, readSave, type Limits } from './limits'
import { list, read, Refused, remove, save, type Store } from './store'

export type Clients = Pick<Store, 's3' | 'dynamo' | 'kms'>

export interface Credentials {
  accessKeyId: string
  secretAccessKey: string
  sessionToken: string
}

export interface Deps {
  sts: Pick<STSClient, 'send'>
  clients: (credentials: Credentials) => Clients
  env: Record<string, string | undefined>
  now: () => Date
}

export const awsClients = (credentials: Credentials): Clients => ({
  s3: new S3Client({ credentials }),
  dynamo: new DynamoDBClient({ credentials, maxAttempts: 2 }),
  kms: new KMSClient({ credentials, maxAttempts: 2 }),
})

/** The sub claim of an ID token. Not verified here: STS verifies the signature. */
function subjectOf(token: string): unknown {
  try {
    return JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8')).sub
  } catch {
    return undefined
  }
}

/**
 * The caller's KMS key, from the server's own map. Null if there is none.
 * hasOwn, so that no sub can match something inherited from Object.
 */
function keyFor(raw: string | undefined, sub: string): string | null {
  try {
    const keys = JSON.parse(raw ?? '') as Record<string, unknown>
    const key = Object.hasOwn(keys, sub) ? keys[sub] : null
    return typeof key === 'string' && key !== '' ? key : null
  } catch {
    return null
  }
}

/**
 * Trades the caller's ID token for credentials limited to that caller. The
 * function's own role can reach no data, so without this token nothing works.
 */
async function userCredentials(deps: Deps, idToken: string): Promise<Credentials> {
  try {
    const { Credentials: issued } = await deps.sts.send(
      new AssumeRoleWithWebIdentityCommand({
        RoleArn: deps.env.DATA_ROLE_ARN,
        RoleSessionName: 'openchat-conversations',
        WebIdentityToken: idToken,
        DurationSeconds: 900,
      }),
    )
    return {
      accessKeyId: issued!.AccessKeyId!,
      secretAccessKey: issued!.SecretAccessKey!,
      sessionToken: issued!.SessionToken!,
    }
  } catch (error) {
    const name = (error as Error)?.name
    if (name === 'ExpiredTokenException' || name === 'InvalidIdentityToken') throw new Refused(401, 'unauthorized')
    if (name === 'AccessDenied' || name === 'AccessDeniedException') throw new Refused(403, 'saving_unavailable')
    throw new Refused(503, 'unavailable')
  }
}

const number = (value: string | undefined) => {
  const parsed = Number(value)
  // Unset or unreadable allows nothing.
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0
}

export async function handleConversations(event: APIGatewayProxyEvent, deps: Deps) {
  const { env } = deps
  try {
    const identity = readIdentity(event.requestContext.authorizer?.claims, env.CLIENT_ID)
    if (!identity) throw new Refused(401, 'unauthorized')

    const keyArn = keyFor(env.USER_KEYS, identity.sub)
    if (!keyArn) throw new Refused(403, 'saving_unavailable')

    const idToken = Object.entries(event.headers ?? {}).find(([name]) => name.toLowerCase() === 'x-id-token')?.[1]
    if (!idToken || subjectOf(idToken) !== identity.sub) throw new Refused(401, 'unauthorized')

    const limits: Limits = {
      maxConversations: number(env.MAX_CONVERSATIONS),
      maxMessages: number(env.MAX_MESSAGES),
      maxBytes: number(env.MAX_BYTES),
      maxVersions: number(env.MAX_VERSIONS),
    }

    // Check the request before asking AWS for anything.
    const method = event.httpMethod
    const id = event.pathParameters?.id
    let request
    if (id === undefined) {
      if (method !== 'GET') throw new Refused(400, 'invalid_request')
    } else {
      if (!isConversationId(id)) throw new Refused(400, 'invalid_request')
      if (method === 'PUT') {
        request = readSave(event.body, event.isBase64Encoded, limits)
        if (!request) throw new Refused(400, 'invalid_request')
      } else if (method !== 'GET' && method !== 'DELETE') {
        throw new Refused(400, 'invalid_request')
      }
    }

    const store: Store = {
      ...deps.clients(await userCredentials(deps, idToken)),
      bucket: env.BUCKET!,
      table: env.TABLE!,
      keyArn,
      sub: identity.sub,
      limits,
      now: deps.now,
    }

    if (id === undefined) return respond(event, 200, { conversations: await list(store) })
    if (request) return respond(event, 200, await save(store, id, request))
    if (method === 'GET') return respond(event, 200, await read(store, id))
    await remove(store, id)
    return respond(event, 200, { id, deleted: true })
  } catch (error) {
    if (error instanceof Refused) {
      // The code only: never a message, which could quote content or a token.
      if (error.status >= 500) console.error(`conversations_failed: ${error.code}`)
      return respond(event, error.status, { code: error.code })
    }
    console.error('conversations_failed: failed')
    return respond(event, 500, { code: 'failed' })
  }
}
