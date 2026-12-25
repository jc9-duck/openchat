import type { APIGatewayProxyEvent } from 'aws-lambda'
import { readIdentity } from './claims'
import { respond } from './http'

export const handler = async (event: APIGatewayProxyEvent) => {
  const identity = readIdentity(event.requestContext.authorizer?.claims, process.env.CLIENT_ID)
  if (!identity) {
    // No claim values: they identify a person.
    console.warn('deny: claims_rejected')
    return respond(event, 401, { message: 'Unauthorized' })
  }
  return respond(event, 200, { sub: identity.sub })
}
