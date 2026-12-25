import type { APIGatewayProxyEvent } from 'aws-lambda'
import { respond } from './http'

export const handler = async (event: APIGatewayProxyEvent) => respond(event, 200, { status: 'ok' })
