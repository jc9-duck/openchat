import { DynamoDBClient } from '@aws-sdk/client-dynamodb'
import { KMSClient } from '@aws-sdk/client-kms'
import { STSClient } from '@aws-sdk/client-sts'
import type { APIGatewayProxyEvent, Context } from 'aws-lambda'
import type { Writable } from 'node:stream'
import { handleChat } from './chat/handle'
import { modelAccess } from './models/model-account'
import { LIST_FILE, readBlockedList } from './tools/blocked'
import { domainChecker } from './tools/domain-check'
import { gatewayClient } from './tools/gateway'
import { LAMBDA_SERVERS } from './tools/servers'
import { offeredServers } from './tools/web-search'

// Provided by the Lambda Node.js runtime.
declare const awslambda: {
  streamifyResponse(
    handler: (event: APIGatewayProxyEvent, stream: Writable, context: Context) => Promise<void>,
  ): unknown
  HttpResponseStream: {
    from(stream: Writable, metadata: { statusCode: number; headers: Record<string, string> }): Writable
  }
}

// One retry at most: a retry happens only before the reply starts. In another
// account while MODEL_ROLE_ARN is set (#334).
const models = modelAccess(process.env)
const dynamo = new DynamoDBClient({ maxAttempts: 2 })

// Memory (#165) is read with the caller's own session. AssumeRoleWithWebIdentity
// is unsigned: this function's role cannot reach the records or the keys.
const memory = {
  sts: new STSClient({ maxAttempts: 2 }),
  clients: (credentials: { accessKeyId: string; secretAccessKey: string; sessionToken: string }) => ({
    dynamo: new DynamoDBClient({ credentials, maxAttempts: 2 }),
    kms: new KMSClient({ credentials, maxAttempts: 2 }),
  }),
}

/** A server decides how much it sends, so chat reads no more than this. */
const MAX_TOOL_RESPONSE_BYTES = 64 * 1024

// Set only while tools (#150) or web search (#242) are on. The function signs
// with its own role.
const { TOOLS_GATEWAY_URL: gatewayUrl, TOOLS_SIGNING_KEY: signingKey } = process.env
const tools =
  gatewayUrl && signingKey
    ? {
        signingKey,
        checkDomains: domainChecker(process.env),
        blockedDomains: readBlockedList(new URL(LIST_FILE, import.meta.url)),
        servers: offeredServers(process.env, LAMBDA_SERVERS),
        request: gatewayClient(
          gatewayUrl,
          async () => ({
            accessKeyId: process.env.AWS_ACCESS_KEY_ID!,
            secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY!,
            sessionToken: process.env.AWS_SESSION_TOKEN,
          }),
          fetch,
          MAX_TOOL_RESPONSE_BYTES,
        ),
      }
    : undefined

export const handler = awslambda.streamifyResponse(async (event, stream, context) => {
  await handleChat(event, {
    bedrock: models.bedrock,
    modelReady: models.ready,
    dynamo,
    open: (statusCode, headers) => awslambda.HttpResponseStream.from(stream, { statusCode, headers }),
    env: process.env,
    now: () => new Date(),
    // Stop before Lambda does, so the browser is told why.
    budgetMs: context.getRemainingTimeInMillis() - 5_000,
    memory,
    tools,
  })
})
