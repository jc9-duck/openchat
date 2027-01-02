// #334: model calls through a role in another account, only when it is set.
import { Readable } from 'node:stream'
import { ConverseStreamCommand } from '@aws-sdk/client-bedrock-runtime'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { modelAccess, REFRESH_MARGIN_MS } from '../src/models/model-account'

const ROLE = 'arn:aws:iam::000000000000:role/very-private-role'
const HOUR = 3_600_000

const logged: unknown[][] = []
beforeEach(() => {
  logged.length = 0
  for (const method of ['log', 'info', 'warn', 'error'] as const) {
    vi.spyOn(console, method).mockImplementation((...args) => void logged.push(args))
  }
  // The function's own credentials.
  vi.stubEnv('AWS_ACCESS_KEY_ID', 'OWNKEY')
  vi.stubEnv('AWS_SECRET_ACCESS_KEY', 'own-secret')
  vi.stubEnv('AWS_REGION', 'us-east-1')
})
afterEach(() => {
  expect(JSON.stringify(logged)).not.toMatch(/very-private|arn:/)
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

function fakeSts(lasts = HOUR) {
  const state = { asked: [] as object[], fail: false }
  const sts = {
    send: async (command: { input: object }) => {
      state.asked.push(command.input)
      if (state.fail) throw Object.assign(new Error(`very-private: ${ROLE}`), { name: 'AccessDenied' })
      const n = state.asked.length
      return {
        Credentials: {
          AccessKeyId: `ASSUMED${n}`,
          SecretAccessKey: 'x',
          SessionToken: `token${n}`,
          Expiration: new Date(Date.now() + lasts),
        },
      }
    },
  }
  return { sts: sts as never, state }
}

/** Records which key each model request was signed with, and refuses it. */
function wire() {
  const signedWith: string[] = []
  const requestHandler = {
    handle: async (request: { headers: Record<string, string> }) => {
      signedWith.push(/Credential=([A-Z0-9]+)\//.exec(request.headers.authorization)![1])
      return { response: { statusCode: 400, headers: {}, body: Readable.from([Buffer.from('{}')]) } }
    },
  }
  return { requestHandler: requestHandler as never, signedWith }
}

const call = (access: ReturnType<typeof modelAccess>) =>
  access.bedrock
    .send(new ConverseStreamCommand({ modelId: 'qwen.x', messages: [{ role: 'user', content: [{ text: 'hi' }] }] }))
    .catch((error: Error) => error)

describe('with MODEL_ROLE_ARN blank', () => {
  for (const env of [{}, { MODEL_ROLE_ARN: '' }]) {
    test(`calls with the function's own credentials and assumes nothing (${JSON.stringify(env)})`, async () => {
      const { sts, state } = fakeSts()
      const { requestHandler, signedWith } = wire()
      const access = modelAccess(env, { sts, requestHandler })
      await access.ready()
      await call(access)
      expect(signedWith).toEqual(['OWNKEY'])
      expect(state.asked).toEqual([])
    })
  }
})

describe('with MODEL_ROLE_ARN set', () => {
  const env = { MODEL_ROLE_ARN: ROLE }

  test('every model request is signed with the assumed role, assumed once', async () => {
    const { sts, state } = fakeSts()
    const { requestHandler, signedWith } = wire()
    const access = modelAccess(env, { sts, requestHandler })
    await Promise.all([access.ready(), access.ready()])
    await call(access)
    await call(access)
    expect(signedWith).toEqual(['ASSUMED1', 'ASSUMED1'])
    expect(state.asked).toEqual([{ RoleArn: ROLE, RoleSessionName: 'conceptchat-model' }])
  })

  test('assumes again shortly before the credentials expire', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const { sts, state } = fakeSts()
    const { requestHandler, signedWith } = wire()
    const access = modelAccess(env, { sts, requestHandler })
    await call(access)
    vi.setSystemTime(Date.now() + HOUR - REFRESH_MARGIN_MS - 1000)
    await call(access)
    expect(state.asked).toHaveLength(1)
    vi.setSystemTime(Date.now() + 2000)
    await call(access)
    expect(signedWith).toEqual(['ASSUMED1', 'ASSUMED1', 'ASSUMED2'])
  })

  test('a refused role sends nothing, logs a fixed code, and is asked again next time', async () => {
    const { sts, state } = fakeSts()
    const { requestHandler, signedWith } = wire()
    state.fail = true
    const access = modelAccess(env, { sts, requestHandler })
    await expect(access.ready()).rejects.toMatchObject({ code: 'unavailable', message: 'unavailable' })
    expect(await call(access)).toMatchObject({ message: 'unavailable' })
    expect(signedWith).toEqual([])
    expect(logged).toEqual([['model_role: assume_failed'], ['model_role: assume_failed']])
    state.fail = false
    await access.ready()
  })

  test('expired credentials are not used when they cannot be renewed', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const { sts, state } = fakeSts()
    const { requestHandler, signedWith } = wire()
    const access = modelAccess(env, { sts, requestHandler })
    await call(access)
    state.fail = true
    vi.setSystemTime(Date.now() + HOUR + 1000)
    await call(access)
    expect(signedWith).toEqual(['ASSUMED1'])
  })
})
