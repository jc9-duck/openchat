// #176: deploy.sh applies nothing while Bedrock model invocation logging is on,
// or when it cannot tell. #312: it waits for a new API, and a failed check does
// not skip the model check. It also checks what the deploy does about ignored
// files and the saved plan (#38). It runs a copy of the script against pretend tools, so
// no AWS, OpenTofu or npm is used.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const script = fileURLToPath(new URL('../../infra/deploy.sh', import.meta.url))
const stamp = '{"version":"0.0.1","commit":"abc1234def","date":"2026-01-01"}'

const tools = {
  git: `case "$*" in
  "branch --show-current") echo main ;;
  "rev-parse "*) echo abc1234def ;;
esac`,
  npm: '',
  aws: `echo "aws $*" >>"$CALLS"
case "$1 $2" in
  "bedrock get-model-invocation-logging-configuration")
    [ -z "$AWS_FAILS" ] || { echo "AccessDeniedException" >&2; exit 254; }
    echo "$LOGGING" ;;
  "lambda invoke") echo None ;;
esac`,
  tofu: `echo "tofu $*" >>"$CALLS"
case "$2" in
  output) if [ "$3" = "-raw" ]; then echo https://example.test
    # The model check does not exist until the apply has run.
    elif grep -q ' apply ' "$CALLS"; then echo "$OUTPUTS"; else echo '{}'; fi ;;
  plan) : >infra/dev/deploy.tfplan; ls -l infra/dev/deploy.tfplan | cut -c1-10 >"$PLAN_MODE"; exit "$PLAN_CODE" ;;
  show) echo "$SHOWN" ;;
esac`,
  curl: `echo "curl $*" >>"$CALLS"
case "$*" in
  *version.json) printf '%s' '${stamp}' ;;
  */health) if [ "$(grep -c '^curl .*/health$' "$CALLS")" -gt "$HEALTH_403S" ]; then printf 200; else printf 403; fi ;;
  *) printf 200 ;;
esac`,
  sleep: '',
}

// Runs `bash infra/deploy.sh --yes` in a pretend checkout.
function deploy(t, { args = ['--yes'], actions, logging = 'null', awsFails = '', planCode = '2', region = 'eu-west-1', health403s = 0, wait, outputs = {}, files = [], modelRole } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'deploy-test-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  for (const folder of ['bin', 'infra/dev', 'src/api/dist', 'src/web/dist']) {
    mkdirSync(join(root, folder), { recursive: true })
  }
  copyFileSync(script, join(root, 'infra/deploy.sh'))
  writeFileSync(join(root, 'infra/isolate.sh'), 'echo "isolate $*" >>"$CALLS"\n')
  for (const file of files) writeFileSync(join(root, file), '', { mode: 0o644 })
  writeFileSync(join(root, 'infra/version.mjs'), `console.log('${stamp}')\n`)
  writeFileSync(join(root, 'infra/backend.hcl'), '')
  mkdirSync(join(root, 'infra/pipeline'))
  writeFileSync(join(root, 'infra/pipeline/fill-config.mjs'), '')
  symlinkSync(process.execPath, join(root, 'bin/node'))
  for (const [name, body] of Object.entries(tools)) {
    writeFileSync(join(root, 'bin', name), `#!/bin/bash\n${body}\n`)
    chmodSync(join(root, 'bin', name), 0o755)
  }
  const calls = join(root, 'calls')
  writeFileSync(calls, '')
  const run = spawnSync('/bin/bash', ['infra/deploy.sh', ...args], {
    cwd: root,
    encoding: 'utf8',
    env: {
      PATH: `${join(root, 'bin')}:/usr/bin:/bin`,
      HOME: root,
      ...(actions ? { GITHUB_ACTIONS: 'true' } : {}),
      CALLS: calls,
      PLAN_MODE: join(root, 'plan-mode'),
      LOGGING: logging,
      AWS_FAILS: awsFails,
      PLAN_CODE: planCode,
      SHOWN: JSON.stringify({
        variables: {
          ...(region && { aws_region: { value: region } }),
          ...(modelRole !== undefined && { model_role_arn: { value: modelRole } }),
        },
      }),
      TF_VAR_use_custom_domain: 'false',
      OUTPUTS: JSON.stringify(Object.fromEntries(Object.entries(outputs).map(([name, value]) => [name, { value }]))),
      HEALTH_403S: String(health403s),
      ...(wait === undefined ? {} : { DEPLOY_HEALTH_WAIT_SECONDS: wait }),
    },
  })
  const planMode = join(root, 'plan-mode')
  return {
    ...run,
    planMode: existsSync(planMode) ? readFileSync(planMode, 'utf8').trim() : '',
    calls: readFileSync(calls, 'utf8'),
    planLeft: existsSync(join(root, 'infra/dev/deploy.tfplan')),
  }
}

const applied = (run) => /^tofu \S+ apply/m.test(run.calls)

test('applies when logging is off, and asks about the Region in the plan', (t) => {
  const run = deploy(t)
  assert.equal(run.status, 0, run.stderr)
  assert.ok(applied(run))
  assert.match(run.calls, /^aws bedrock get-model-invocation-logging-configuration --region eu-west-1 /m)
})

for (const [name, options, message] of [
  ['logging is on', { logging: 'object' }, /is on in eu-west-1, so nothing was applied/],
  ['the call fails', { awsFails: '1' }, /could not tell.*eu-west-1.*\n.*bedrock:GetModelInvocationLoggingConfiguration/],
  ['the answer is empty', { logging: '' }, /could not tell/],
  ['the plan names no Region', { region: '' }, /could not read the Region/],
]) {
  test(`applies nothing when ${name}, even with --yes`, (t) => {
    const run = deploy(t, options)
    assert.equal(run.status, 1, run.stdout)
    assert.match(run.stderr, message)
    assert.ok(!applied(run), run.calls)
    assert.ok(!run.planLeft, 'the saved plan was left behind')
  })
}

test('stops on logging with nothing to change too', (t) => {
  const run = deploy(t, { planCode: '0', logging: 'object' })
  assert.equal(run.status, 1, run.stdout)
  assert.match(run.stderr, /invocation logging is on/)
})

test('a failed plan is still reported as one', (t) => {
  const run = deploy(t, { planCode: '1' })
  assert.match(run.stderr, /deploy: plan failed/)
  assert.ok(!applied(run))
})

const newCopy = {
  api_url: 'https://api.example.test',
  model_check_function_arn: 'arn:aws:lambda:eu-west-1:000000000000:function:model-check',
}
const healthTries = (run) => run.calls.match(/^curl .*\/health$/gm)?.length ?? 0
const modelChecks = (run) => run.calls.match(/^aws lambda invoke /gm)?.length ?? 0

test('waits while a new API answers 403', (t) => {
  const run = deploy(t, { outputs: newCopy, health403s: 12 })
  assert.equal(run.status, 0, run.stderr)
  assert.equal(healthTries(run), 13)
  assert.match(run.stdout, /health returned 403; trying again/)
  assert.match(run.stdout, /API health returned 200/)
})

test('stops after the wait, with the models already checked', (t) => {
  const run = deploy(t, { outputs: newCopy, health403s: 99, wait: '0' })
  assert.equal(run.status, 1, run.stdout)
  assert.match(run.stderr, /health returned 403/)
  assert.equal(healthTries(run), 1)
  assert.equal(modelChecks(run), 1, run.calls)
})

test('refuses a wait that is not a number, before doing anything', (t) => {
  const run = deploy(t, { wait: 'ten' })
  assert.equal(run.status, 1, run.stdout)
  assert.match(run.stderr, /DEPLOY_HEALTH_WAIT_SECONDS/)
  assert.equal(run.calls, '')
})

for (const file of [
  'override.tf',
  'override.tf.json',
  'extra_override.tf',
  'extra_override.tf.json',
  'override.tofu',
  'extra_override.tofu.json',
]) {
  test(`stops before OpenTofu runs when infra/dev has ${file}`, (t) => {
    const run = deploy(t, { files: [`infra/dev/${file}`] })
    assert.equal(run.status, 1, run.stdout)
    assert.ok(run.stderr.includes(`infra/dev/${file} would change what is applied`), run.stderr)
    assert.equal(run.calls, '')
  })
}

test('ignored files that a normal checkout has do not stop a deploy', (t) => {
  const run = deploy(t, {
    files: [
      'infra/dev/terraform.tfvars',
      'infra/dev/._extra_override.tf',
      'src/web/.env.local',
      'src/web/tsconfig.tsbuildinfo',
    ],
  })
  assert.equal(run.status, 0, run.stderr)
  assert.ok(applied(run))
})

test('tells the web build to read no .env files', (t) => {
  const run = deploy(t)
  assert.match(run.calls, /^isolate src\/web .*CONCEPTCHAT_DEPLOY_BUILD=1 npm run build$/m)
})

for (const [name, files] of [
  ['a new plan', []],
  ['a plan left by an earlier run', ['infra/dev/deploy.tfplan']],
]) {
  test(`${name} is readable only by its owner`, (t) => {
    const run = deploy(t, { files })
    assert.equal(run.status, 0, run.stderr)
    assert.equal(run.planMode, '-rw-------')
    assert.ok(!run.planLeft)
  })
}

// #4: the two halves the deploy pipeline runs. Neither builds or asks.
const signIn = {
  cognito_hosted_ui_url: 'https://login.example.test',
  cognito_app_client_id: 'client',
  cognito_issuer_url: 'https://issuer.example.test',
  api_url: 'https://api.example.test',
}

for (const arg of ['--ci-plan', '--ci-apply']) {
  test(`${arg} is refused outside the pipeline`, (t) => {
    const run = deploy(t, { args: [arg] })
    assert.equal(run.status, 1, run.stdout)
    assert.match(run.stderr, /for the deploy pipeline only/)
    assert.equal(run.calls, '')
  })
}

test('--ci-plan plans without a lock, builds nothing, applies nothing, and keeps the plan', (t) => {
  // The pretend tofu has outputs only once an apply is on record.
  const run = deploy(t, { args: ['--ci-plan'], actions: true, outputs: signIn })
  assert.equal(run.status, 1)
  assert.match(run.stderr, /no outputs to build with/)
  assert.ok(!applied(run))
  assert.doesNotMatch(run.calls, /^isolate/m)
})

test('--ci-apply applies the saved plan without planning or building', (t) => {
  const run = deploy(t, { args: ['--ci-apply'], actions: true, files: ['infra/dev/deploy.tfplan'] })
  assert.equal(run.status, 0, run.stderr)
  assert.ok(applied(run))
  assert.doesNotMatch(run.calls, /^tofu \S+ plan|^isolate/m)
  assert.equal(modelChecks(run), 0)
  assert.ok(!run.planLeft)
})

test('--ci-apply stops without a saved plan, or with invocation logging on', (t) => {
  assert.match(deploy(t, { args: ['--ci-apply'], actions: true }).stderr, /no saved plan/)
  const run = deploy(t, { args: ['--ci-apply'], actions: true, files: ['infra/dev/deploy.tfplan'], logging: 'object' })
  assert.match(run.stderr, /invocation logging is on/)
  assert.ok(!applied(run))
})

// #334: models in another account, which the logging check does not cover.
for (const [name, modelRole] of [['not in the plan', undefined], ['blank', '']]) {
  test(`says nothing about another account when model_role_arn is ${name}`, (t) => {
    const run = deploy(t, { modelRole })
    assert.equal(run.status, 0, run.stderr)
    assert.doesNotMatch(run.stdout, /another AWS account/)
  })
}

test('with model_role_arn set, says so without printing it, and still checks this account', (t) => {
  const run = deploy(t, { modelRole: 'arn:aws:iam::000000000000:role/very-private-role' })
  assert.equal(run.status, 0, run.stderr)
  assert.match(run.stdout, /another AWS account/)
  assert.doesNotMatch(run.stdout + run.stderr, /very-private-role/)
  assert.match(run.calls, /get-model-invocation-logging-configuration/)
})
