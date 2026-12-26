import { createHash } from 'node:crypto'
import {
  DeleteItemCommand,
  GetItemCommand,
  PutItemCommand,
  QueryCommand,
  UpdateItemCommand,
  type AttributeValue,
  type DynamoDBClient,
} from '@aws-sdk/client-dynamodb'
import { DecryptCommand, EncryptCommand, type KMSClient } from '@aws-sdk/client-kms'
import {
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  ListObjectVersionsCommand,
  PutObjectCommand,
  type S3Client,
} from '@aws-sdk/client-s3'
import { titleOf, type Limits, type Message, type SaveRequest } from './limits'

/**
 * One user's saved conversations. Every client here holds credentials for that
 * user's session only, so IAM and the key policy refuse anything outside it.
 *
 * DynamoDB holds one entry per conversation, S3 one object whose versions are
 * its saves. The entry's `sealed` field, encrypted with the user's key, names
 * the current version and its hash, so a swapped document is refused.
 */
export interface Store {
  s3: Pick<S3Client, 'send'>
  dynamo: Pick<DynamoDBClient, 'send'>
  kms: Pick<KMSClient, 'send'>
  bucket: string
  table: string
  keyArn: string
  sub: string
  limits: Limits
  now: () => Date
}

/** A refusal with a fixed code. It never carries content. */
export class Refused extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code)
  }
}

interface Sealed {
  version: number
  title: string
  objectVersion: string
  sha256: string
}

interface Entry {
  id: string
  version: number
  state: 'new' | 'saved' | 'deleting'
  createdAt: string
  updatedAt: string
  sealed?: Uint8Array
}

export interface Summary {
  id: string
  title: string | null
  version: number
  state: 'saved' | 'incomplete' | 'deleting'
  createdAt: string
  updatedAt: string
}

export type Conversation = Summary & { messages: Message[] }

const objectKey = (store: Store, id: string) => `users/${store.sub}/${id}.json`
const itemKey = (store: Store, id: string) => ({ sub: { S: store.sub }, id: { S: id } })
const context = (store: Store, id: string) => ({ app: 'openchat', sub: store.sub, id })
const sha256 = (text: string) => createHash('sha256').update(text).digest('hex')
const isConditionFailure = (error: unknown) => (error as Error)?.name === 'ConditionalCheckFailedException'

function toEntry(item: Record<string, AttributeValue>): Entry {
  return {
    id: item.id.S!,
    version: Number(item.version.N),
    state: item.state.S as Entry['state'],
    createdAt: item.createdAt.S!,
    updatedAt: item.updatedAt.S!,
    sealed: item.sealed?.B,
  }
}

const summary = (entry: Entry, title: string | null): Summary => ({
  id: entry.id,
  title,
  version: entry.version,
  state: entry.state === 'new' ? 'incomplete' : entry.state,
  createdAt: entry.createdAt,
  updatedAt: entry.updatedAt,
})

async function getEntry(store: Store, id: string): Promise<Entry | null> {
  const { Item } = await store.dynamo.send(
    new GetItemCommand({ TableName: store.table, Key: itemKey(store, id), ConsistentRead: true }),
  )
  return Item ? toEntry(Item) : null
}

async function allEntries(store: Store): Promise<Entry[]> {
  const entries: Entry[] = []
  let start: Record<string, AttributeValue> | undefined
  do {
    const page = await store.dynamo.send(
      new QueryCommand({
        TableName: store.table,
        KeyConditionExpression: '#sub = :sub',
        ExpressionAttributeNames: { '#sub': 'sub' },
        ExpressionAttributeValues: { ':sub': { S: store.sub } },
        ConsistentRead: true,
        ExclusiveStartKey: start,
      }),
    )
    entries.push(...(page.Items ?? []).map(toEntry))
    start = page.LastEvaluatedKey
  } while (start)
  return entries
}

async function unseal(store: Store, entry: Entry): Promise<Sealed> {
  const { Plaintext } = await store.kms.send(
    new DecryptCommand({ KeyId: store.keyArn, CiphertextBlob: entry.sealed, EncryptionContext: context(store, entry.id) }),
  )
  const sealed = JSON.parse(Buffer.from(Plaintext!).toString('utf8')) as Sealed
  // An older sealed field copied onto a newer entry is refused.
  if (sealed.version !== entry.version) throw new Refused(500, 'integrity_failed')
  return sealed
}

/** Newest first. A title that cannot be decrypted, such as with a disabled key, is null. */
export async function list(store: Store): Promise<Summary[]> {
  const entries = await allEntries(store)
  const results: Summary[] = []
  // A few at a time: each title is one KMS request.
  for (let at = 0; at < entries.length; at += 10) {
    results.push(
      ...(await Promise.all(
        entries.slice(at, at + 10).map(async (entry) => {
          const title = entry.sealed ? await unseal(store, entry).then((s) => s.title, () => null) : null
          return summary(entry, title)
        }),
      )),
    )
  }
  return results.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
}

export async function read(store: Store, id: string): Promise<Conversation> {
  const entry = await getEntry(store, id)
  if (!entry) throw new Refused(404, 'not_found')
  if (entry.state === 'deleting') throw new Refused(409, 'delete_incomplete')
  if (!entry.sealed) return { ...summary(entry, null), messages: [] }

  const sealed = await unseal(store, entry)
  const { Body } = await store.s3.send(
    new GetObjectCommand({ Bucket: store.bucket, Key: objectKey(store, id), VersionId: sealed.objectVersion }),
  )
  const text = await Body!.transformToString('utf-8')
  if (sha256(text) !== sealed.sha256) throw new Refused(500, 'integrity_failed')
  const document = JSON.parse(text) as { messages: Message[] }
  return { ...summary(entry, sealed.title), messages: document.messages }
}

/** Records a new conversation before any content is written, so none is ever unlisted. */
async function claim(store: Store, id: string): Promise<Entry> {
  const existing = await getEntry(store, id)
  // A first save that did not finish may be retried.
  if (existing) {
    if (existing.state === 'new') return existing
    throw new Refused(409, existing.state === 'deleting' ? 'delete_incomplete' : 'version_conflict')
  }

  // Two creates at once can pass this together, so the count can run slightly over.
  if ((await allEntries(store)).length >= store.limits.maxConversations) throw new Refused(409, 'limit_reached')

  const at = store.now().toISOString()
  const entry: Entry = { id, version: 0, state: 'new', createdAt: at, updatedAt: at }
  try {
    await store.dynamo.send(
      new PutItemCommand({
        TableName: store.table,
        Item: {
          ...itemKey(store, id),
          version: { N: '0' },
          state: { S: 'new' },
          createdAt: { S: at },
          updatedAt: { S: at },
        },
        ConditionExpression: 'attribute_not_exists(#id)',
        ExpressionAttributeNames: { '#id': 'id' },
      }),
    )
  } catch (error) {
    if (isConditionFailure(error)) throw new Refused(409, 'version_conflict')
    throw error
  }
  return entry
}

async function current(store: Store, id: string, version: number): Promise<Entry> {
  const entry = await getEntry(store, id)
  // Deleted elsewhere: a stale device must not bring it back.
  if (!entry) throw new Refused(404, 'not_found')
  if (entry.state === 'deleting') throw new Refused(409, 'delete_incomplete')
  if (entry.version !== version) throw new Refused(409, 'version_conflict')
  return entry
}

export async function save(store: Store, id: string, request: SaveRequest): Promise<Summary> {
  const entry = request.version === 0 ? await claim(store, id) : await current(store, id, request.version)
  if (entry.version >= store.limits.maxVersions) throw new Refused(409, 'limit_reached')

  const version = entry.version + 1
  const updatedAt = store.now().toISOString()
  const title = titleOf(request.messages)
  const body = JSON.stringify({
    schema: 1,
    id,
    version,
    createdAt: entry.createdAt,
    updatedAt,
    messages: request.messages,
  })

  const put = await store.s3.send(
    new PutObjectCommand({
      Bucket: store.bucket,
      Key: objectKey(store, id),
      Body: body,
      ContentType: 'application/json',
      ServerSideEncryption: 'aws:kms',
      SSEKMSKeyId: store.keyArn,
    }),
  )
  const objectVersion = put.VersionId!

  const { CiphertextBlob } = await store.kms.send(
    new EncryptCommand({
      KeyId: store.keyArn,
      Plaintext: Buffer.from(JSON.stringify({ version, title, objectVersion, sha256: sha256(body) } satisfies Sealed)),
      EncryptionContext: context(store, id),
    }),
  )

  try {
    await store.dynamo.send(
      new UpdateItemCommand({
        TableName: store.table,
        Key: itemKey(store, id),
        UpdateExpression: 'SET #version = :next, #state = :saved, #updated = :updated, #sealed = :sealed',
        // A missing item has no version, so this also refuses a deleted one.
        ConditionExpression: '#version = :expected AND #state <> :deleting',
        ExpressionAttributeNames: { '#version': 'version', '#state': 'state', '#updated': 'updatedAt', '#sealed': 'sealed' },
        ExpressionAttributeValues: {
          ':next': { N: String(version) },
          ':expected': { N: String(entry.version) },
          ':saved': { S: 'saved' },
          ':deleting': { S: 'deleting' },
          ':updated': { S: updatedAt },
          ':sealed': { B: CiphertextBlob! },
        },
      }),
    )
  } catch (error) {
    // Only a refused condition proves the entry does not point at this version.
    // After any other error it might, so the version stays until a delete.
    if (!isConditionFailure(error)) throw error
    const latest = await getEntry(store, id)
    // The SDK retries. If the first attempt landed, the retry is refused but the
    // entry already holds this save.
    if (latest?.sealed && Buffer.from(latest.sealed).equals(Buffer.from(CiphertextBlob!))) {
      return summary({ ...entry, version, state: 'saved', updatedAt }, title)
    }
    await store.s3
      .send(
        new DeleteObjectCommand({
          Bucket: store.bucket,
          Key: objectKey(store, id),
          VersionId: objectVersion,
          BypassGovernanceRetention: true,
        }),
      )
      .catch(() => console.warn('conversations: orphan_version'))
    throw latest ? new Refused(409, 'version_conflict') : new Refused(404, 'not_found')
  }

  return summary({ ...entry, version, state: 'saved', updatedAt }, title)
}

/** Every version and delete marker of one conversation's object. */
async function versionsOf(store: Store, id: string): Promise<string[]> {
  const key = objectKey(store, id)
  const found: string[] = []
  let keyMarker: string | undefined
  let versionMarker: string | undefined
  do {
    const page = await store.s3.send(
      new ListObjectVersionsCommand({ Bucket: store.bucket, Prefix: key, KeyMarker: keyMarker, VersionIdMarker: versionMarker }),
    )
    for (const item of [...(page.Versions ?? []), ...(page.DeleteMarkers ?? [])]) {
      if (item.Key === key) found.push(item.VersionId!)
    }
    keyMarker = page.IsTruncated ? page.NextKeyMarker : undefined
    versionMarker = page.IsTruncated ? page.NextVersionIdMarker : undefined
  } while (keyMarker)
  return found
}

/**
 * Removes every version, then the entry. It needs no KMS, so it works with a
 * disabled key, and it sweeps even without an entry. Safe to repeat.
 */
export async function remove(store: Store, id: string): Promise<void> {
  try {
    if (await getEntry(store, id)) {
      // Blocks further saves before anything is removed.
      await store.dynamo.send(
        new UpdateItemCommand({
          TableName: store.table,
          Key: itemKey(store, id),
          UpdateExpression: 'SET #state = :deleting',
          ConditionExpression: 'attribute_exists(#id)',
          ExpressionAttributeNames: { '#state': 'state', '#id': 'id' },
          ExpressionAttributeValues: { ':deleting': { S: 'deleting' } },
        }),
      )
    }

    const versions = await versionsOf(store, id)
    for (let at = 0; at < versions.length; at += 1000) {
      const result = await store.s3.send(
        new DeleteObjectsCommand({
          Bucket: store.bucket,
          BypassGovernanceRetention: true,
          Delete: {
            Quiet: true,
            Objects: versions.slice(at, at + 1000).map((VersionId) => ({ Key: objectKey(store, id), VersionId })),
          },
        }),
      )
      if (result.Errors?.length) throw new Error('delete_failed')
    }
    if ((await versionsOf(store, id)).length) throw new Error('versions_remain')

    await store.dynamo.send(new DeleteItemCommand({ TableName: store.table, Key: itemKey(store, id) }))
  } catch {
    throw new Refused(502, 'delete_incomplete')
  }
}
