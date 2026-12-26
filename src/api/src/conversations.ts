import { STSClient } from '@aws-sdk/client-sts'
import type { APIGatewayProxyEvent } from 'aws-lambda'
import { awsClients, handleConversations } from './conversations/handle'

// AssumeRoleWithWebIdentity is unsigned: the user's token is the only credential.
const sts = new STSClient({ maxAttempts: 2 })

export const handler = (event: APIGatewayProxyEvent) =>
  handleConversations(event, { sts, clients: awsClients, env: process.env, now: () => new Date() })
