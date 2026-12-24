// F-14: tests for the pre-sign-up allowlist. No dependencies:
//   node --test tests/infra/pre-sign-up.test.mjs
// Every address here is a reserved example address.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';

import { decide, handler } from '../../infra/dev/functions/pre-sign-up.mjs';

const allowlist = JSON.stringify(['first@example.com', 'Second@Example.com']);

function event({ attributes, ...overrides } = {}) {
  return {
    triggerSource: 'PreSignUp_ExternalProvider',
    userName: 'Google_100000000000000000001',
    request: {
      userAttributes: { email: 'first@example.com', email_verified: 'true', ...attributes },
    },
    response: { autoConfirmUser: false, autoVerifyEmail: false, autoVerifyPhone: false },
    ...overrides,
  };
}

let logged;
const realLog = console.log;

beforeEach(() => {
  logged = [];
  console.log = (line) => logged.push(line);
  process.env.ALLOWED_EMAILS = allowlist;
});

afterEach(() => {
  console.log = realLog;
  delete process.env.ALLOWED_EMAILS;
});

test('approved: both identities, ignoring case', () => {
  for (const email of ['first@example.com', 'FIRST@example.com', 'second@example.com']) {
    assert.equal(decide(event({ attributes: { email } }), allowlist), 'allowed');
  }
  assert.equal(decide(event({ userName: 'google_1' }), allowlist), 'allowed');
});

test('approved: the handler returns the event without confirming or verifying', async () => {
  const input = event();
  const output = await handler(input);

  assert.deepEqual(output, event());
});

test('denied: an address that is not on the list', async () => {
  for (const email of ['other@example.com', 'first+alias@example.com', 'first@example.com.test']) {
    assert.equal(decide(event({ attributes: { email } }), allowlist), 'not_on_allowlist');
  }

  await assert.rejects(handler(event({ attributes: { email: 'other@example.com' } })), {
    message: 'Sign-up is not allowed.',
  });
});

test('denied: a listed address from another provider or sign-up path', () => {
  for (const userName of ['SignInWithApple_1', 'first@example.com', 'Google_', undefined]) {
    assert.equal(decide(event({ userName }), allowlist), 'wrong_provider');
  }
  for (const triggerSource of ['PreSignUp_SignUp', 'PreSignUp_AdminCreateUser', undefined]) {
    assert.equal(decide(event({ triggerSource }), allowlist), 'wrong_trigger');
  }
});

test('unverified: anything other than true is denied', () => {
  for (const email_verified of ['false', '', 'yes', false, undefined]) {
    assert.equal(decide(event({ attributes: { email_verified } }), allowlist), 'email_unverified');
  }
});

test('missing input: no usable email', () => {
  for (const email of [undefined, '', 'first', ' first@example.com', 'f\u0130rst@example.com', 7]) {
    assert.equal(decide(event({ attributes: { email } }), allowlist), 'email_missing');
  }
  assert.equal(decide(event({ request: undefined }), allowlist), 'email_missing');
});

test('missing input: no event', () => {
  assert.equal(decide(undefined, allowlist), 'wrong_trigger');
});

test('missing input: an absent or malformed allowlist denies everyone', async () => {
  const bad = [
    undefined,
    '',
    'first@example.com',
    '{}',
    '[]',
    '[""]',
    '["first@example.com", null]',
    '["first@example.com", "b@example.com", "c@example.com"]',
  ];
  for (const raw of bad) {
    assert.equal(decide(event(), raw), 'allowlist_missing', String(raw));
  }

  delete process.env.ALLOWED_EMAILS;
  await assert.rejects(handler(event()));
});

test('logs carry only the decision and reason', async () => {
  await handler(event());
  await assert.rejects(handler(event({ attributes: { email: 'other@example.com' } })));

  assert.deepEqual(logged, [
    '{"decision":"allow","reason":"allowed"}',
    '{"decision":"deny","reason":"not_on_allowlist"}',
  ]);
});
