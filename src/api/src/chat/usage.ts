import { TransactWriteItemsCommand, type DynamoDBClient, type TransactWriteItem } from '@aws-sdk/client-dynamodb'

/**
 * The spending cap: a count of chats per UTC day and month, shared by all users
 * and both APIs. A chat is counted before the model is called, so one that
 * fails or is stopped still counts. Only a date and a number are stored.
 */
export type Reservation = 'ok' | 'day_limit' | 'month_limit'

export interface Caps {
  table: string
  daily: number
  monthly: number
}

/** Throws if the count cannot be read or written; the caller must then refuse. */
export async function reserveChat(client: Pick<DynamoDBClient, 'send'>, caps: Caps, now: Date): Promise<Reservation> {
  // A limit below one, or unreadable, allows nothing.
  if (!(caps.daily >= 1)) return 'day_limit'
  if (!(caps.monthly >= 1)) return 'month_limit'

  const today = now.toISOString().slice(0, 10)
  const add = (period: string, limit: number, keepDays: number): TransactWriteItem => ({
    Update: {
      TableName: caps.table,
      Key: { period: { S: period } },
      // Named indirectly, so that neither can clash with a reserved word.
      UpdateExpression: 'ADD #used :one SET #expires = :expires',
      ConditionExpression: 'attribute_not_exists(#used) OR #used < :limit',
      ExpressionAttributeNames: { '#used': 'used', '#expires': 'expiresAt' },
      ExpressionAttributeValues: {
        ':one': { N: '1' },
        ':limit': { N: String(Math.floor(limit)) },
        ':expires': { N: String(Math.floor(now.getTime() / 1000) + keepDays * 86_400) },
      },
    },
  })

  try {
    // Both counts move together, or neither does.
    await client.send(
      new TransactWriteItemsCommand({
        TransactItems: [add(`day#${today}`, caps.daily, 7), add(`month#${today.slice(0, 7)}`, caps.monthly, 62)],
      }),
    )
    return 'ok'
  } catch (error) {
    const reasons = (error as { CancellationReasons?: { Code?: string }[] }).CancellationReasons
    if (reasons?.[1]?.Code === 'ConditionalCheckFailed') return 'month_limit'
    if (reasons?.[0]?.Code === 'ConditionalCheckFailed') return 'day_limit'
    throw error
  }
}
