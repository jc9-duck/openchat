import { BedrockRuntimeClient } from '@aws-sdk/client-bedrock-runtime'
import { DynamoDBClient } from '@aws-sdk/client-dynamodb'
import type { APIGatewayProxyEvent, Context } from 'aws-lambda'
import type { Writable } from 'node:stream'
import { handleChat } from './chat/handle'

// Provided by the Lambda Node.js runtime.
declare const awslambda: {
  streamifyResponse(
    handler: (event: APIGatewayProxyEvent, stream: Writable, context: Context) => Promise<void>,
  ): unknown
  HttpResponseStream: {
    from(stream: Writable, metadata: { statusCode: number; headers: Record<string, string> }): Writable
  }
}

// One retry at most: a retry happens only before the reply starts.
const bedrock = new BedrockRuntimeClient({ maxAttempts: 2 })
const dynamo = new DynamoDBClient({ maxAttempts: 2 })

export const handler = awslambda.streamifyResponse(async (event, stream, context) => {
  await handleChat(event, {
    bedrock,
    dynamo,
    open: (statusCode, headers) => awslambda.HttpResponseStream.from(stream, { statusCode, headers }),
    env: process.env,
    now: () => new Date(),
    // Stop before Lambda does, so the browser is told why.
    budgetMs: context.getRemainingTimeInMillis() - 5_000,
  })
})
