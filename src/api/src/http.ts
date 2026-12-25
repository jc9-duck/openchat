import type { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda'

/**
 * A JSON response for this request's API. Each API allows one browser origin,
 * set as a stage variable by OpenTofu. The request's Origin header is never
 * read, so it cannot widen what is allowed.
 */
export function respond(event: APIGatewayProxyEvent, statusCode: number, body: object): APIGatewayProxyResult {
  const origin = event.stageVariables?.allowedOrigin
  return {
    statusCode,
    headers: {
      'content-type': 'application/json',
      'cache-control': 'no-store',
      ...(origin ? { 'access-control-allow-origin': origin } : {}),
    },
    body: JSON.stringify(body),
  }
}
