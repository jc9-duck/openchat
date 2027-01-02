// #4: the deploy pipeline. Its IAM policies are rendered from their templates
// and asked what they allow, with a small evaluator that knows only what these
// policies use. This is not IAM: it checks intent, not that AWS agrees. No AWS.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { fill, placeholders } from '../../infra/pipeline/fill-config.mjs'
import { check, safeAddress } from '../../infra/pipeline/plan-check.mjs'

const root = fileURLToPath(new URL('../..', import.meta.url))
const read = (path) => readFileSync(join(root, path), 'utf8')

const account = '000000000000'
const values = {
  partition: 'aws', account, region: 'eu-west-1', name: 'openchat-dev', pipeline: 'conceptchat-pipeline',
  project_tag: 'openchat', state_bucket: 'state-bucket',
  boundary_arn: `arn:aws:iam::${account}:policy/conceptchat-pipeline-boundary`,
  provider_arn: 'provider', subject: 'repo:o/r:environment:deploy', repository_id: '1', owner_id: '2',
  workflow_ref: 'o/r/.github/workflows/deploy.yml@refs/heads/main',
}
const policy = (name) =>
  JSON.parse(read(`infra/pipeline/policies/${name}.json.tftpl`).replace(/\$\{(\w+)\}/g, (_, key) => {
    assert.ok(key in values, `unknown template value ${key}`)
    return values[key]
  }))

const list = (v) => [v].flat()
const like = (pattern, value) =>
  new RegExp(`^${pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replaceAll('*', '.*').replaceAll('?', '.')}$`).test(value)
function holds(condition = {}, context) {
  return Object.entries(condition).every(([operator, tests]) =>
    Object.entries(tests).every(([key, wanted]) => {
      const got = context[key]
      const matches = got !== undefined && list(wanted).some((w) => (/Like$|^ArnEquals$/.test(operator) ? like(w, got) : w === got))
      if (operator === 'Null') return String(got === undefined) === wanted
      if (['StringEquals', 'StringLike', 'ArnEquals', 'ArnLike'].includes(operator)) return matches
      if (['StringNotEquals', 'StringNotLike'].includes(operator)) return !matches
      throw new Error(`the evaluator does not know ${operator}`)
    }),
  )
}
function decide(names, action, resource, context = {}) {
  const request = { 'aws:RequestedRegion': 'eu-west-1', ...context }
  const matching = names.flatMap((n) => policy(n).Statement).filter(
    (s) => list(s.Action).some((a) => like(a, action)) && list(s.Resource).some((r) => like(r, resource)) && holds(s.Condition, request),
  )
  return matching.some((s) => s.Effect === 'Deny') ? 'deny' : matching.length ? 'allow' : 'none'
}

// #334: the one more statement, while model_role_arn is set.
const modelRole = 'arn:aws:iam::111111111111:role/conceptchat-model-invoke'
const modelRoleStatement = () =>
  JSON.parse(read('infra/pipeline/policies/boundary-model-role.json.tftpl').replace(/\$\{(\w+)\}/g, (_, key) => {
    const known = { ...values, model_role_arn: modelRole }
    assert.ok(key in known, `unknown template value ${key}`)
    return known[key]
  }))

const planRole = ['read', 'plan', 'deny-data', 'deny-control']
const deployRole = ['read', 'deploy', 'deny-data', 'deny-control']
const arn = (service, resource, region = 'eu-west-1') => `arn:aws:${service}:${region}:${account}:${resource}`
const iam = (resource) => `arn:aws:iam::${account}:${resource}`
const fn = (name) => arn('lambda', `function:openchat-dev-${name}`)
const conversations = 'arn:aws:s3:::openchat-dev-conversations-x'
const bounded = { 'iam:PermissionsBoundary': values.boundary_arn }

test('the roles are attached as the tests assume', () => {
  const main = read('infra/pipeline/main.tf')
  for (const names of [planRole, deployRole]) assert.ok(main.includes(JSON.stringify(names).replaceAll(',', ', ')), names.join())
  assert.match(main, /max_session_duration = 3600/)
})

test('the trust policy is StringEquals on six claims, with no wildcard', () => {
  const [statement, ...rest] = policy('trust').Statement
  assert.equal(rest.length, 0)
  assert.equal(statement.Action, 'sts:AssumeRoleWithWebIdentity')
  assert.deepEqual(Object.keys(statement.Condition), ['StringEquals'])
  assert.deepEqual(
    Object.keys(statement.Condition.StringEquals).map((k) => k.split(':')[1]).sort(),
    ['aud', 'job_workflow_ref', 'ref', 'repository_id', 'repository_owner_id', 'sub'],
  )
  assert.ok(!JSON.stringify(statement).includes('*'))
})

test('every policy fits in a managed policy', () => {
  for (const name of ['read', 'plan', 'deploy', 'deny-data', 'deny-control', 'boundary']) {
    assert.ok(JSON.stringify(policy(name)).length <= 6144, `${name} is too long`)
  }
})

test('nothing is allowed by a whole service or by NotAction', () => {
  for (const name of ['read', 'plan', 'deploy', 'boundary']) {
    for (const s of policy(name).Statement) {
      assert.ok(!s.NotAction && !s.NotResource)
      for (const action of list(s.Action)) assert.doesNotMatch(action, /^\*$|:\*$|^iam:.*\*/)
    }
  }
})

const refused = [
  ['s3:GetObject', `${conversations}/users/a/b`],
  ['s3:DeleteObjectVersion', `${conversations}/users/a/b`],
  ['s3:DeleteBucket', conversations],
  ['s3:PutBucketPolicy', conversations],
  ['dynamodb:GetItem', arn('dynamodb', 'table/openchat-dev-conversations')],
  ['dynamodb:Scan', arn('dynamodb', 'table/openchat-dev-usage-audit')],
  ['dynamodb:DeleteTable', arn('dynamodb', 'table/openchat-dev-conversations')],
  ['dynamodb:UpdateTable', arn('dynamodb', 'table/openchat-dev-conversations')],
  ['kms:Decrypt', arn('kms', 'key/k')],
  ['kms:Decrypt', arn('kms', 'key/k'), { 'aws:ResourceTag/Project': 'openchat', 'kms:ViaService': 'lambda.eu-west-1.amazonaws.com' }],
  ['kms:PutKeyPolicy', arn('kms', 'key/k')],
  ['kms:ScheduleKeyDeletion', arn('kms', 'key/k')],
  ['cognito-idp:UpdateUserPool', arn('cognito-idp', 'userpool/p')],
  ['cognito-idp:UpdateUserPoolClient', arn('cognito-idp', 'userpool/p')],
  ['cognito-idp:DeleteUserPool', arn('cognito-idp', 'userpool/p')],
  ['cognito-idp:ListUsers', arn('cognito-idp', 'userpool/p')],
  ['lambda:UpdateFunctionCode', fn('pre-sign-up')],
  ['lambda:UpdateFunctionConfiguration', fn('pre-token')],
  ['lambda:CreateFunction', fn('new')],
  ['lambda:CreateFunctionUrlConfig', fn('api-chat')],
  ['lambda:UpdateFunctionConfiguration', fn('api-chat'), { 'lambda:Layer': 'arn:aws:lambda:eu-west-1:999999999999:layer:x:1' }],
  ['lambda:AddPermission', fn('api-chat'), { 'lambda:Principal': '999999999999' }],
  ['iam:CreateRole', iam('role/openchat-dev-new'), bounded],
  ['iam:CreateUser', iam('user/x')],
  ['iam:CreateAccessKey', iam('user/x')],
  ['iam:AttachRolePolicy', iam('role/openchat-dev-api-chat'), bounded],
  ['iam:UpdateAssumeRolePolicy', iam('role/openchat-dev-api-chat')],
  ['iam:DeleteRolePermissionsBoundary', iam('role/openchat-dev-api-chat')],
  ['iam:PutRolePolicy', iam('role/openchat-dev-api-chat')],
  ['iam:PutRolePolicy', iam('role/openchat-dev-conversations-user'), bounded],
  ['iam:PutRolePolicy', iam('role/openchat-dev-pre-sign-up'), bounded],
  ['iam:PutRolePolicy', iam('role/conceptchat-pipeline-deploy'), bounded],
  ['iam:CreatePolicyVersion', iam('policy/conceptchat-pipeline-boundary')],
  ['iam:UpdateAssumeRolePolicy', iam('role/conceptchat-pipeline-deploy')],
  ['iam:DeleteOpenIDConnectProvider', iam('oidc-provider/token.actions.githubusercontent.com')],
  ['iam:PassRole', iam('role/openchat-dev-api-chat'), { 'iam:PassedToService': 'lambda.amazonaws.com' }],
  ['s3:PutObject', 'arn:aws:s3:::state-bucket/pipeline/terraform.tfstate'],
  ['s3:GetObject', 'arn:aws:s3:::state-bucket/bootstrap/terraform.tfstate'],
  ['s3:PutObject', 'arn:aws:s3:::state-bucket/deploy-config/terraform.tfvars'],
  ['cloudtrail:StopLogging', arn('cloudtrail', 'trail/conceptchat-pipeline')],
  ['events:DisableRule', arn('events', 'rule/conceptchat-pipeline-role-assumed')],
  ['sns:SetTopicAttributes', arn('sns', 'openchat-dev-alarms')],
  ['logs:GetLogEvents', arn('logs', 'log-group:/aws/lambda/openchat-dev-api-chat:*')],
  ['secretsmanager:GetSecretValue', arn('secretsmanager', 'secret:x')],
  ['sts:AssumeRole', iam('role/anything')],
  ['organizations:LeaveOrganization', '*'],
  ['route53:ChangeResourceRecordSets', 'arn:aws:route53:::hostedzone/Z1'],
  ['cloudfront:UpdateDistribution', iam('distribution/d').replace(':iam:', ':cloudfront:')],
  ['apigateway:PATCH', 'arn:aws:apigateway:eu-west-1::/account'],
  ['apigateway:DELETE', 'arn:aws:apigateway:eu-west-1::/restapis/a/authorizers/b'],
  ['lambda:UpdateFunctionCode', arn('lambda', 'function:openchat-dev-api-chat', 'ap-south-1'), { 'aws:RequestedRegion': 'ap-south-1' }],
]

for (const [action, resource, context] of refused) {
  test(`neither role may ${action} on ${resource.split(':').slice(5).join(':')}`, () => {
    assert.notEqual(decide(planRole, action, resource, context), 'allow')
    assert.notEqual(decide(deployRole, action, resource, context), 'allow')
  })
}

const deploys = [
  ['s3:GetObject', 'arn:aws:s3:::state-bucket/dev/terraform.tfstate'],
  ['s3:PutObject', 'arn:aws:s3:::state-bucket/dev/terraform.tfstate'],
  ['s3:DeleteObject', 'arn:aws:s3:::state-bucket/dev/terraform.tfstate.tflock'],
  ['s3:PutObject', 'arn:aws:s3:::openchat-dev-site-x/index.html'],
  ['lambda:UpdateFunctionCode', fn('api-chat')],
  ['lambda:UpdateFunctionConfiguration', fn('model-check')],
  ['lambda:AddPermission', fn('api-chat'), { 'lambda:Principal': 'apigateway.amazonaws.com' }],
  ['iam:PutRolePolicy', iam('role/openchat-dev-api-chat'), bounded],
  ['apigateway:POST', 'arn:aws:apigateway:eu-west-1::/restapis/a/deployments'],
  ['cloudfront:PublishFunction', `arn:aws:cloudfront::${account}:function/openchat-dev-spa-rewrite`],
  ['sns:Publish', arn('sns', 'openchat-dev-alarms')],
  ['bedrock:GetModelInvocationLoggingConfiguration', '*'],
]

for (const [action, resource, context] of deploys) {
  test(`the deploy role may ${action} on ${resource.split(':').slice(5).join(':') || resource}`, () => {
    assert.equal(decide(deployRole, action, resource, context), 'allow')
  })
}

// An AWS managed key's own policy grants this, so the roles must only not deny it.
test('Lambda may still decrypt its settings for the caller', () => {
  const context = { 'kms:ViaService': 'lambda.eu-west-1.amazonaws.com' }
  for (const role of [planRole, deployRole]) assert.notEqual(decide(role, 'kms:Decrypt', arn('kms', 'key/aws-lambda'), context), 'deny')
})

test('the plan role changes nothing but its hand-over to the apply job', () => {
  const writes = planRole.slice(0, 2).flatMap((n) => policy(n).Statement).flatMap((s) => list(s.Action))
    .filter((a) => !/^[a-z0-9-]+:(Get|List|Describe)/.test(a) && a !== 'apigateway:GET')
  assert.deepEqual(writes, ['s3:PutObject'])
  assert.equal(decide(planRole, 's3:PutObject', 'arn:aws:s3:::state-bucket/dev/terraform.tfstate'), 'none')
  assert.equal(decide(planRole, 's3:PutObject', 'arn:aws:s3:::state-bucket/deploy-runs/1/bundle.tgz'), 'allow')
})

// A permission the app gains and the boundary lacks would fail only when used.
test('the boundary covers every action in the app roles’ policies', () => {
  const allowed = policy('boundary').Statement.flatMap((s) => list(s.Action))
  let seen = 0
  for (const file of readdirSync(join(root, 'infra/dev')).filter((f) => f.endsWith('.tf'))) {
    for (const block of read(`infra/dev/${file}`).split(/^(?=resource |data |locals )/m)) {
      if (!block.startsWith('resource "aws_iam_role_policy" ')) continue
      for (const [, action] of block.matchAll(/"([a-z0-9-]+:[A-Z][A-Za-z]+)"/g)) {
        if (action === 'dynamodb:LeadingKeys') continue // a condition key
        seen += 1
        assert.ok(allowed.includes(action), `${action} (${file}) is not in the boundary`)
      }
    }
  }
  assert.ok(seen > 15, `only ${seen} actions were found`)
})

test('every app role has the boundary', () => {
  for (const file of readdirSync(join(root, 'infra/dev')).filter((f) => f.endsWith('.tf'))) {
    for (const block of read(`infra/dev/${file}`).split(/^(?=resource |data |locals )/m)) {
      if (block.startsWith('resource "aws_iam_role" ')) assert.match(block, /permissions_boundary = local\.role_boundary_arn/, file)
    }
  }
})

test('in the boundary, saved data is for the data role only', () => {
  const ask = (action, resource, role) => decide(['boundary'], action, resource, { 'aws:PrincipalArn': iam(`role/${role}`) })
  for (const [action, resource] of [
    ['kms:Decrypt', arn('kms', 'key/k')],
    ['s3:GetObject', `${conversations}/users/a/b`],
    ['dynamodb:Query', arn('dynamodb', 'table/openchat-dev-conversations')],
  ]) {
    assert.equal(ask(action, resource, 'openchat-dev-conversations-user'), 'allow')
    assert.equal(ask(action, resource, 'openchat-dev-api-chat'), 'none')
  }
  assert.equal(ask('iam:PutRolePolicy', iam('role/openchat-dev-api-chat'), 'openchat-dev-api-chat'), 'none')
})

const change = (type, actions, name = 'x', address = `${type}.${name}`) => ({ type, name, address, change: { actions } })
const blocked = (resource) => check({ resource_changes: [resource] })[0]?.blocked

test('a plan that destroys or replaces data stops', () => {
  for (const [type, name] of [
    ['aws_kms_key'], ['aws_dynamodb_table'], ['aws_s3_bucket'], ['aws_cognito_user_pool'], ['aws_s3_bucket_versioning'],
    ['aws_dynamodb_resource_policy'], ['terraform_data', 'invited_slot'],
  ]) {
    for (const actions of [['delete'], ['delete', 'create'], ['create', 'delete'], ['forget']]) {
      assert.match(blocked(change(type, actions, name)), /destroy or replace data/, `${type} ${actions}`)
    }
  }
})

test('only what the pipeline ships goes through', () => {
  for (const resource of [
    change('aws_lambda_function', ['update'], 'api'),
    change('aws_s3_object', ['delete'], 'assets'),
    change('aws_api_gateway_deployment', ['create', 'delete'], 'main'),
    change('aws_iam_role_policy', ['update'], 'chat'),
  ]) assert.equal(blocked(resource), '', resource.address)
  for (const resource of [
    change('aws_kms_key', ['update'], 'conversation'),
    change('aws_cognito_user_pool', ['update'], 'main'),
    change('aws_iam_role', ['update'], 'api_function'),
    change('aws_lambda_function', ['create'], 'api'),
    change('aws_lambda_function', ['update'], 'pre_sign_up'),
    change('aws_iam_role_policy', ['update'], 'conversation_data'),
    change('aws_something_new', ['create']),
  ]) assert.match(blocked(resource), /only deploy\.sh/, resource.address)
  assert.deepEqual(check({ resource_changes: [change('aws_kms_key', ['no-op'])] }), [])
  assert.throws(() => check({}))
})

test('an address never shows a name that could be private', () => {
  assert.equal(safeAddress('aws_route53_record.certificate_validation["chat.example.com"]'), 'aws_route53_record.certificate_validation["(hidden)"]')
  assert.equal(safeAddress('terraform_data.x["a@b.co"]'), 'terraform_data.x["(hidden)"]')
  assert.equal(safeAddress('x.y["123456789012"]'), 'x.y["(hidden)"]')
  assert.equal(safeAddress('aws_api_gateway_method.route["web/chat"]'), 'aws_api_gateway_method.route["web/chat"]')
  assert.equal(safeAddress('aws_s3_object.assets["assets/index-a1.js"]'), 'aws_s3_object.assets["assets/index-a1.js"]')
})

test('the web settings replace the placeholders, and a missing one stops', (t) => {
  const dist = mkdtempSync(join(tmpdir(), 'fill-test-'))
  t.after(() => rmSync(dist, { recursive: true, force: true }))
  mkdirSync(join(dist, 'assets'))
  const file = join(dist, 'assets/a.js')
  writeFileSync(file, Object.values(placeholders).map((p) => JSON.stringify(p)).join())
  fill(dist, ['https://a.example', 'b', 'https://c.example/d_e', 'https://e.example'])
  assert.equal(readFileSync(file, 'utf8'), '"https://a.example","b","https://c.example/d_e","https://e.example"')
  assert.throws(() => fill(dist, ['a', 'b', 'c', 'd']), /no placeholder/)
  assert.throws(() => fill(dist, ['"', 'b', 'c', 'd']), /unexpected character/)
})

const workflow = read('.github/workflows/deploy.yml')
const job = (name) => workflow.split(`\n  ${name}:\n`)[1].split(/\n {2}\w+:\n/)[0]

test('the workflow runs only from main, and only jobs without third-party code get a token', () => {
  assert.doesNotMatch(workflow, /pull_request|workflow_run/)
  assert.match(job('build'), /if: \$\{\{ vars\.DEPLOY_PIPELINE == 'on' && github\.ref == 'refs\/heads\/main' \}\}/)
  assert.match(job('plan'), /needs: build/)
  assert.match(job('apply'), /needs: plan/)
  assert.doesNotMatch(job('build'), /id-token|environment:|secrets\./)
  assert.equal(workflow.match(/id-token: write/g).length, 2)
  for (const name of ['plan', 'apply']) assert.doesNotMatch(job(name), /npm /)
  assert.match(job('apply'), /environment: deploy\n/)
})

test('every action is pinned to a full commit', () => {
  for (const file of readdirSync(join(root, '.github/workflows'))) {
    for (const [, ref] of read(`.github/workflows/${file}`).matchAll(/uses: (\S+)/g)) assert.match(ref, /@[0-9a-f]{40}$/, file)
  }
})

test('the build uses the placeholders the plan job replaces', () => {
  for (const [name, value] of Object.entries(placeholders)) assert.ok(job('build').includes(`${name}: ${value}\n`), name)
})

// ci.sh against pretend tools that print private-looking values everywhere.
test('ci.sh puts nothing private in the public log', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'ci-test-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  for (const folder of ['bin', 'infra/pipeline', 'infra/dev/.terraform', 'src/api', 'src/web', 'config', 'temp/build/api', 'temp/build/web']) {
    mkdirSync(join(dir, folder), { recursive: true })
  }
  for (const file of ['ci.sh', 'plan-check.mjs']) copyFileSync(join(root, 'infra/pipeline', file), join(dir, 'infra/pipeline', file))
  const secret = 'PRIVATE arn:aws:iam::123456789012:role/x https://chat.private.example a@private.example'
  writeFileSync(join(dir, 'infra/deploy.sh'), `echo '== Planning'; echo '${secret}'; echo '${secret}' >&2\n`)
  const shown = JSON.stringify({ resource_changes: [change('terraform_data', ['create'], 'x', 'terraform_data.x["a@private.example"]')] })
  const tools = {
    git: 'echo "abc1234 refs/heads/main" | tr " " "\\t"',
    curl: `echo '{"value":"jwt"}'`,
    aws: `echo '${secret}' >&2
case "$*" in *assume-role*) echo "KEYID SECRETKEY SESSIONTOKEN" ;; esac`,
    tofu: `case "$*" in *show*) echo '${shown}' ;; *) echo '${secret}' ;; esac`,
  }
  for (const [name, body] of Object.entries(tools)) {
    writeFileSync(join(dir, 'bin', name), `#!/bin/bash\n${body}\n`)
    chmodSync(join(dir, 'bin', name), 0o755)
  }
  const run = spawnSync('bash', ['infra/pipeline/ci.sh', 'plan'], {
    cwd: dir,
    encoding: 'utf8',
    env: {
      PATH: `${join(dir, 'bin')}:${join(process.execPath, '..')}:/usr/bin:/bin`,
      GITHUB_ACTIONS: 'true', GITHUB_SHA: 'abc1234', GITHUB_RUN_ID: '1', GITHUB_RUN_ATTEMPT: '1',
      GITHUB_OUTPUT: join(dir, 'output'), GITHUB_STEP_SUMMARY: join(dir, 'summary'), RUNNER_TEMP: join(dir, 'temp'),
      ACTIONS_ID_TOKEN_REQUEST_URL: 'u?', ACTIONS_ID_TOKEN_REQUEST_TOKEN: 't',
      AWS_ROLE_ARN: 'arn:aws:iam::123456789012:role/x', TF_STATE_BUCKET: 'private-bucket', AWS_REGION: 'eu-west-1',
    },
  })
  // The plan is blocked (an unknown change), which is the path that says most.
  assert.equal(run.status, 1, run.stdout + run.stderr)
  assert.match(run.stderr, /blocked/)
  const published = run.stdout.replace(/^::add-mask::.*$/gm, '') + run.stderr + readFileSync(join(dir, 'summary'), 'utf8')
  for (const word of ['PRIVATE', '123456789012', 'private.example', 'private-bucket', 'SECRETKEY']) {
    assert.ok(!published.includes(word), `${word} is in:\n${published}`)
  }
})

test('with model_role_arn blank the boundary allows no role to be assumed', () => {
  assert.ok(!policy('boundary').Statement.some((s) => list(s.Action).some((a) => like(a, 'sts:AssumeRole'))))
  assert.match(read('infra/pipeline/main.tf'), /boundary_with_model_role = var\.model_role_arn == "" \? local\.boundary : /)
  assert.match(read('infra/pipeline/main.tf'), /policy\s+= local\.boundary_with_model_role/)
})

test('with it set, only chat and the check may assume only that role', () => {
  const statement = modelRoleStatement()
  assert.deepEqual(
    [statement.Effect, statement.Action, statement.Resource],
    ['Allow', 'sts:AssumeRole', modelRole],
  )
  const may = (role, resource) =>
    like(statement.Resource, resource) && holds(statement.Condition, { 'aws:PrincipalArn': iam(`role/${role}`) })
  for (const role of ['openchat-dev-api-chat', 'openchat-dev-model-check']) {
    assert.ok(may(role, modelRole), role)
    assert.ok(!may(role, 'arn:aws:iam::111111111111:role/another'), role)
  }
  for (const role of ['openchat-dev-api-me', 'openchat-dev-conversations-user']) assert.ok(!may(role, modelRole), role)
  const whole = { ...policy('boundary'), Statement: [...policy('boundary').Statement, statement] }
  assert.ok(JSON.stringify(whole).length <= 6144, 'the boundary is too long with the model role')
  // The pipeline's own roles still may not: they never call a model.
  for (const role of [planRole, deployRole]) assert.equal(decide(role, 'sts:AssumeRole', modelRole), 'deny')
})

test('the app asks for the role, and names it to the functions, only when it is set', () => {
  const main = read('infra/dev/main.tf')
  assert.match(main, /model_role_environment = var\.model_role_arn == "" \? \{\} : /)
  assert.match(main, /model_role_statements = var\.model_role_arn == "" \? \[\] : \[\{\s+Effect\s+= "Allow"\s+Action\s+= "sts:AssumeRole"\s+Resource = var\.model_role_arn\s/)
  for (const file of ['chat.tf', 'model-check.tf']) assert.match(read(`infra/dev/${file}`), /local\.model_role_statements/, file)
  for (const file of ['api.tf', 'model-check.tf']) assert.match(read(`infra/dev/${file}`), /local\.model_role_environment/, file)
})

// #334: the role in the other account.
test('the model role invokes only what chat may, and trusts only the two app roles', () => {
  const role = read('infra/model-account/main.tf')
  const actions = [...role.matchAll(/Action\s+= "([^"]+)"/g)].map((match) => match[1])
  assert.deepEqual(actions, ['sts:AssumeRole', 'bedrock:InvokeModelWithResponseStream', 'bedrock:InvokeModelWithResponseStream'])
  assert.match(role, /Effect\s+= "Deny"\s+Action\s+= "bedrock:InvokeModelWithResponseStream"\s+Resource = local\.excluded_model_arns/)
  assert.match(role, /for name in \["openchat-dev-api-chat", "openchat-dev-model-check"\]/)
  assert.match(role, /ArnEquals = \{ "aws:PrincipalArn" = local\.app_roles \}/)
  assert.match(role, /project = "conceptchat"/)
  assert.equal(role.match(/^resource "/gm).length, 2)
  // The same lists as infra/dev/chat.tf.
  for (const list of ['families', 'exclude']) {
    assert.ok(role.includes(`local.model_config.discovery.${list} :`), list)
    assert.ok(read('infra/dev/chat.tf').includes(`local.model_config.discovery.${list} :`), list)
  }
})
