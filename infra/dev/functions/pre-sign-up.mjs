// F-14: Cognito pre-sign-up trigger. Deny by default: a user is created only
// for a Google identity whose verified email is on the allowlist.
//
// It never confirms, verifies, or links users, and it logs only the decision
// and a reason code: never an email address, username, or the event.

// ALLOWED_EMAILS is a JSON array of one or two addresses, set by OpenTofu.
// Anything else yields an empty list, which denies everyone.
function allowedEmails(raw) {
  let list;
  try {
    list = JSON.parse(raw);
  } catch {
    return [];
  }

  if (!Array.isArray(list) || list.length < 1 || list.length > 2) return [];

  const emails = list.map(normalize);
  return emails.every(Boolean) ? emails : [];
}

// Printable ASCII only, so lowercasing cannot turn a look-alike character into
// an ASCII letter. Returns null for anything that is not an address.
function normalize(email) {
  if (typeof email !== 'string' || !/^[!-~]+@[!-~]+$/.test(email)) return null;
  return email.toLowerCase();
}

export function decide(event, rawAllowedEmails) {
  const allowed = allowedEmails(rawAllowedEmails);
  if (allowed.length === 0) return 'allowlist_missing';

  // Local sign-up and admin-created users are never allowed.
  if (event?.triggerSource !== 'PreSignUp_ExternalProvider') return 'wrong_trigger';

  // Federated usernames are "<provider>_<subject>"; case can vary.
  if (!/^google_./i.test(event.userName ?? '')) return 'wrong_provider';

  const attributes = event.request?.userAttributes ?? {};
  const email = normalize(attributes.email);
  if (!email) return 'email_missing';

  if (String(attributes.email_verified).toLowerCase() !== 'true') return 'email_unverified';

  return allowed.includes(email) ? 'allowed' : 'not_on_allowlist';
}

export async function handler(event) {
  const reason = decide(event, process.env.ALLOWED_EMAILS);
  console.log(JSON.stringify({ decision: reason === 'allowed' ? 'allow' : 'deny', reason }));

  // Cognito shows this message to the person signing in, so it says nothing
  // about why.
  if (reason !== 'allowed') throw new Error('Sign-up is not allowed.');

  return event;
}
