# 0001: Save a conversation only when its owner chooses to

**Status:** accepted, 2026-12-26. Replaces the plan's save-every-conversation design. Issue: [#139](https://github.com/jc9-duck/openchat/issues/139).

## Context

OpenChat exists to show the difference between a consumer chat that keeps history and an enterprise "zero data retention" mode. It should also show that each user's data is tied to that user's own key, with no way for the backend to act for one user with another's access.

## Decisions

**Nothing is stored by default.** The chat route never writes content. Saving uses separate routes that the browser calls only when the user turns Zero Data Retention off.

**One role, unlocked by the user's own token.** The function passes the caller's ID token to STS `AssumeRoleWithWebIdentity`. AWS verifies it, and the role's policy and each KMS key policy test the token's `sub`. The function's own role reaches no data.

- *Rejected: the function role holds the access.* Separation would rest on code alone, and a bug or a forged event could reach another user (the confused deputy problem).
- *Rejected: a role per user.* It adds roles without adding separation: the key and data policies already test `sub`.

**One KMS key per user, and a user may bring one.** OpenTofu creates keys by default. A slot may instead name an existing key, including one in another account, which its owner can disable. Bringing your own key is optional.

**Versioned storage with Object Lock in governance mode.** A save adds a version and never alters one. The bucket and table refuse writes and deletes from anyone but a signed-in user's session, administrators included. The owner can still delete every version, so that turning Zero Data Retention back on works.

- *Rejected: compliance mode.* Nobody could delete until the lock expired, neither a user nor the owner taking the site down.
- *Rejected: no versioning* (#139 as first written). A delete would be final, but a bad or malicious overwrite would be silent and permanent.

**No DynamoDB point-in-time recovery.** A recoverable copy of a deleted conversation would break the promise.

## Consequences

- **A delete cannot be undone**, and a lost or deleted key makes its conversations unreadable for good.
- **Versioning is not a backup.** It keeps history until the conversation is deleted, then keeps nothing.
- Each save stores the whole conversation again. At the default limits this is under USD 0.10 per user per month.
- **An account administrator can still change the policies.** It is deliberate and CloudTrail records it. A swapped document also fails the hash check unless the key policy is changed too. A key in the user's own account cannot be re-granted by our administrator, though that administrator controls the role the key trusts.
- Someone who changes the table policy could also restore an older entry, and so an older saved version, without the check noticing.
- A compromised function, including one an administrator changed, can misuse the tokens of users while they are using it, until those tokens expire.
- **A technical user can trade their own ID token for AWS credentials directly**, skipping the app's limits. They reach only their own data. This is an accepted exception to "the browser gets no direct access".
- The server sees plaintext: this is not end-to-end encryption.
- Still kept with Zero Data Retention on: the sign-in record, request metadata, chat counts, and whatever AWS keeps under its abuse-detection policy. CloudTrail records KMS use with the `sub` and conversation ID, never content.
