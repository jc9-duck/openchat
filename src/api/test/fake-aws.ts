import { createHash } from 'node:crypto'

/**
 * An in-memory stand-in for STS, S3, DynamoDB and KMS. The session's sub limits
 * what each client may touch, as the IAM and key policies do. It models those
 * policies; only the live smoke script tests the real ones.
 */
export const ROLE = 'data-role'
export const KEYS: Record<string, string> = { alice: 'key-alice', bob: 'key-bob' }

export const idToken = (sub: string) => `h.${Buffer.from(JSON.stringify({ sub })).toString('base64url')}.s`

const named = (name: string) => Object.assign(new Error(`${name}: very-private-content`), { name })

type Input = Record<string, never>
type Item = Record<string, { S?: string; N?: string; B?: Uint8Array }>

export function fakeAws() {
  const items = new Map<string, Item>()
  const objects = new Map<string, { id: string; body: string; keyId: string }[]>()
  const calls: string[] = []
  const state = { fail: undefined as string | undefined, next: 0, beforeUpdate: undefined as (() => void) | undefined, retryUpdate: false }

  const hit = (name: string) => {
    calls.push(name)
    if (state.fail === name) throw named('InternalError')
  }

  const sts = {
    send: async (command: { input: { WebIdentityToken: string; RoleArn: string } }) => {
      hit('AssumeRoleWithWebIdentity')
      const sub = JSON.parse(Buffer.from(command.input.WebIdentityToken.split('.')[1], 'base64url').toString()).sub
      if (command.input.RoleArn !== ROLE || !Object.hasOwn(KEYS, sub)) throw named('AccessDenied')
      return { Credentials: { AccessKeyId: sub, SecretAccessKey: 'x', SessionToken: 'x' } }
    },
  }

  const clients = ({ accessKeyId: sub }: { accessKeyId: string }) => {
    const ownItem = (value: { S?: string }) => {
      if (value.S !== sub) throw named('AccessDenied')
    }
    const ownObject = (key: string) => {
      if (!key.startsWith(`users/${sub}/`)) throw named('AccessDenied')
    }
    const ownKey = (keyId: string) => {
      if (keyId !== KEYS[sub]) throw named('AccessDenied')
    }

    const dynamo = {
      send: async (command: { constructor: { name: string }; input: Input }) => {
        const op = command.constructor.name.replace('Command', '')
        hit(op)
        const input = command.input as unknown as {
          Key: { sub: { S: string }; id: { S: string } }
          Item: Item
          ExpressionAttributeValues: Item
        }
        if (op === 'Query') {
          ownItem(input.ExpressionAttributeValues[':sub'])
          return { Items: [...items.values()].filter((item) => item.sub.S === sub) }
        }
        if (op === 'UpdateItem') state.beforeUpdate?.()
        const key = op === 'PutItem' ? input.Item : input.Key
        ownItem(key.sub)
        const at = `${key.sub.S}/${key.id.S}`
        const existing = items.get(at)
        if (op === 'GetItem') return { Item: existing && { ...existing } }
        if (op === 'DeleteItem') items.delete(at)
        if (op === 'PutItem') {
          if (existing) throw named('ConditionalCheckFailedException')
          items.set(at, { ...input.Item })
        }
        if (op === 'UpdateItem') {
          const values = input.ExpressionAttributeValues
          if (!existing) throw named('ConditionalCheckFailedException')
          if (!values[':next']) items.set(at, { ...existing, state: values[':deleting'] })
          else {
            if (existing.version.N !== values[':expected'].N || existing.state.S === 'deleting') {
              throw named('ConditionalCheckFailedException')
            }
            items.set(at, {
              ...existing,
              version: values[':next'],
              state: values[':saved'],
              updatedAt: values[':updated'],
              sealed: values[':sealed'],
            })
            // Applied, but the reply was lost and the SDK's retry is refused.
            if (state.retryUpdate) throw named('ConditionalCheckFailedException')
          }
        }
        return {}
      },
    }

    const s3 = {
      send: async (command: { constructor: { name: string }; input: Input }) => {
        const op = command.constructor.name.replace('Command', '')
        hit(op)
        const input = command.input as unknown as {
          Key: string
          Prefix: string
          Body: string
          SSEKMSKeyId: string
          VersionId: string
          Delete: { Objects: { Key: string; VersionId: string }[] }
        }
        const drop = (key: string, version: string) => {
          ownObject(key)
          const left = (objects.get(key) ?? []).filter((v) => v.id !== version)
          if (left.length) objects.set(key, left)
          else objects.delete(key)
        }
        if (op === 'ListObjectVersions') {
          ownObject(input.Prefix)
          return { Versions: (objects.get(input.Prefix) ?? []).map((v) => ({ Key: input.Prefix, VersionId: v.id })) }
        }
        if (op === 'DeleteObjects') {
          for (const object of input.Delete.Objects) drop(object.Key, object.VersionId)
          return {}
        }
        ownObject(input.Key)
        if (op === 'DeleteObject') drop(input.Key, input.VersionId)
        if (op === 'PutObject') {
          ownKey(input.SSEKMSKeyId)
          const id = `v${++state.next}`
          objects.set(input.Key, [...(objects.get(input.Key) ?? []), { id, body: input.Body, keyId: input.SSEKMSKeyId }])
          return { VersionId: id }
        }
        if (op === 'GetObject') {
          const version = objects.get(input.Key)?.find((v) => v.id === input.VersionId)
          if (!version) throw named('NoSuchVersion')
          ownKey(version.keyId)
          return { Body: { transformToString: async () => version.body } }
        }
        return {}
      },
    }

    const kms = {
      send: async (command: { constructor: { name: string }; input: Input }) => {
        const op = command.constructor.name.replace('Command', '')
        hit(op)
        const input = command.input as unknown as {
          KeyId: string
          Plaintext: Uint8Array
          CiphertextBlob: Uint8Array
          EncryptionContext: Record<string, string>
        }
        ownKey(input.KeyId)
        const tag = createHash('sha256').update(JSON.stringify([input.KeyId, input.EncryptionContext])).digest('hex')
        if (op === 'Encrypt') {
          return { CiphertextBlob: Buffer.from(JSON.stringify([tag, Buffer.from(input.Plaintext).toString('base64')])) }
        }
        const [sealedTag, data] = JSON.parse(Buffer.from(input.CiphertextBlob).toString())
        if (sealedTag !== tag) throw named('InvalidCiphertextException')
        return { Plaintext: Buffer.from(data, 'base64') }
      },
    }

    return { s3, dynamo, kms } as never
  }

  return { sts: sts as never, clients, items, objects, calls, state }
}
