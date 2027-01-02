/**
 * Run by EventBridge Scheduler once a day and by infra/deploy.sh (#154, #162).
 * It takes nothing from the event: what is checked comes from config/models.json and
 * from what Bedrock lists.
 */
import { BedrockClient } from '@aws-sdk/client-bedrock'
import { DynamoDBClient } from '@aws-sdk/client-dynamodb'
import { checkModels } from './models/check'
import { modelAccess } from './models/model-account'

// Calls models as chat does, so in another account while MODEL_ROLE_ARN is set
// (#334). The list of models is read in this account.
const access = modelAccess(process.env)
const models = new BedrockClient({ maxAttempts: 2 })
const dynamo = new DynamoDBClient({ maxAttempts: 2 })

export const handler = (_event: unknown, context: { getRemainingTimeInMillis(): number }) =>
  checkModels({
    bedrock: access.bedrock,
    modelReady: access.ready,
    models,
    fetch,
    dynamo,
    env: process.env,
    now: () => new Date(),
    remainingMs: () => context.getRemainingTimeInMillis(),
  })
