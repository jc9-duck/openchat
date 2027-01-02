# 0001: Save a conversation only when its owner chooses to

**Status:** accepted, 2026-12-26. Replaces the plan's save-every-conversation design. Issue: [#139](https://github.com/jc9-duck/conceptchat/issues/139).

## Context

ConceptChat exists to show the difference between a consumer chat that keeps history and an enterprise "zero data retention" mode. It should also show that each user's data is tied to that user's own key, with no way for the backend to act for one user with another's access.

## Decisions

**No content is stored by default.** The chat route never writes content. It does write usage metadata ([#254](https://github.com/jc9-duck/conceptchat/issues/254), below). Saving uses separate routes that the browser calls only when the user turns Zero Data Retention off with its switch, or on an opened saved conversation, which is already off. The shield icon only opens the panel with the switch (#336, which removed the first press turning it off, #272).

**One role, unlocked by the user's own token.** The function passes the caller's ID token to STS `AssumeRoleWithWebIdentity`. AWS verifies it, and the role's policy and each KMS key policy test the token's `sub`. The function's own role reaches no data.

- *Rejected: the function role holds the access.* Separation would rest on code alone, and a bug or a forged event could reach another user (the confused deputy problem).
- *Rejected: a role per user.* It adds roles without adding separation: the key and data policies already test `sub`.

**One KMS key per user, and a user may bring one.** OpenTofu creates keys by default. A slot may instead name an existing key, including one in another account, which its owner can disable. Bringing your own key is optional. A person invited by address gets a key at invite time, before their `sub` exists (#234, [design](../automatic-user-setup-design.md)). Until their slot is pinned to their `sub`, their key's policy tests a slot tag that our sign-in function puts in their ID token, not their `sub`. The owner accepted this on 2027-01-01.

**Versioned storage with Object Lock in governance mode.** A save adds a version and never alters one. The bucket and table refuse writes and deletes from anyone but a signed-in user's session, administrators included. The owner can still delete every version, so that turning Zero Data Retention back on works.

- *Rejected: compliance mode.* Nobody could delete until the lock expired, neither a user nor the owner taking the site down.
- *Rejected: no versioning* (#139 as first written). A delete would be final, but a bad or malicious overwrite would be silent and permanent.

**A title is content ([#56](https://github.com/jc9-duck/conceptchat/issues/56)).** It is classed as sensitive as the messages it comes from: it is stored only for a saved conversation, only inside the entry's `sealed` field, encrypted with the user's key, and is never logged or put in a usage record. A deleted conversation's marker drops it. To generate one, the browser sends the first question and answer to the chat route, which stores nothing of them, and then saves the title through the conversations function, so the chat function still writes no content and the conversations function still calls no model. It is asked for only while a conversation is being saved. Outside `sealed`, the entry records only that a title was set, and whether by the user (`named`), so that a save keeps it and a generated title never replaces the user's.

- *Rejected: generate it in the conversations function.* It would need permission to call models, and its caps and budget.
- *Rejected: generate it as part of the reply.* A slow or failed title would then delay or break the reply, and would happen with Zero Data Retention on.
- *Rejected: let the browser choose the model.* The server picks it, as for every call.

**Search runs in the browser, and the archive mark is sealed ([#61](https://github.com/jc9-duck/conceptchat/issues/61)).** Search reads titles from the list and, when the user asks, each conversation through the read route, and keeps the text only in the tab. Whether a conversation is archived is stored inside `sealed`, so nothing new is readable in the table.

- *Rejected: a search index on the server.* Readable words or their hashes would say what a user wrote without their key, and a search service would be a standing cost.
- *Rejected: an archived attribute on the entry.* It would show, without the user's key, what they put away.

**Usage is recorded without content, whatever the switch says ([#254](https://github.com/jc9-duck/conceptchat/issues/254)).** The owner has to be able to answer who used what, when, and at what cost. Zero Data Retention means no content is kept; it has never meant nothing is recorded, and the app says so by the switch. The deployer may set `strict` mode, which writes no such record. Users cannot choose it. In both modes each user's spending budget (#228) is kept: what was granted and what is left, so a running total even in `strict`. [What is and is not kept](../data-kept.md) is the one list.

- *Rejected: record nothing while the switch is On.* The owner could not see cost or set budgets (#228), and a user could avoid both with one switch.
- *Rejected: let the browser report cost.* A user could change it.
- *Rejected: write the record after the reply.* A function that dies would leave a billed call with no record. It is written first, at the most it could cost, and then corrected; if it cannot be written, nothing is called.

**No DynamoDB point-in-time recovery.** A recoverable copy of a deleted conversation would break the promise.

**A deleted conversation leaves a marker ([#214](https://github.com/jc9-duck/conceptchat/issues/214)).** Its entry is replaced by the user's `sub`, the random conversation ID, and `deleted`: no title, content, hash, or date (the date fields hold 1970-01-01, for the previous code). Without it, a device whose first save got no reply, or a save still running, creates the conversation again. The marker is not listed or counted, and is kept until the table is removed.

- *Rejected: ask the user before saving again.* It cannot stop a delete that overtakes a save already on its way.
- *Rejected: expire the marker.* A tab can retry at any later time, and expiry needs a table setting.

## Consequences

- **A delete cannot be undone**, and a lost or deleted key makes its conversations unreadable for good.
- **For an invited, unpinned user one AWS check tests their `sub` instead of two (#234).** The data role's policy still limits S3 and DynamoDB to the token's `sub`. A faulty or altered sign-in function could give one invited person another's slot, and so the use of their key, but not their data. It cannot open a mapped user's key. Pinning restores the `sub` check.
- **Versioning is not a backup.** It keeps history until the conversation is deleted, then keeps only the marker above.
- **A save that races a delete can leave an encrypted version behind for a while ([#180](https://github.com/jc9-duck/conceptchat/issues/180)).** The save writes its version first, so if the delete has already finished, and the function then stops or cannot remove it, the version stays. Loading the saved list removes anything stored under a deleted ID. Until the user next does that it stays in S3, unlisted and unreadable in the app. It is not swept for a conversation deleted before markers existed; repeating `DELETE` for its ID does that.
- Deleting an ID that was never saved leaves a marker too, so a user can add markers without limit, among their own entries only.
- A conversation deleted before markers existed has none, so a device still holding it unconfirmed can save it again.
- **Rolling back** to the version before markers: each marker is listed as an untitled conversation dated 1970 and counts toward the conversation limit. It cannot be opened or saved. Deleting it removes the marker, and with it the protection for that ID.
- Each save stores the whole conversation again. At the default limits this is under USD 0.20 per user per month, even with every save at the largest size.
- A saved conversation also records, per reply, its status, model, effort, and token counts, and may hold message IDs, a parent, and an attempt number (schema 2, #59). They are in the same encrypted object, under the same key and rules. With Zero Data Retention on, none of it is stored.
- An edited message's earlier wording and the replies that followed it are kept in the same object (schema 5, #60), and are deleted with it. There is no way to delete one version alone.
- **Those records come from the browser.** A user can change their own, so they are shown, never used for caps or billing.
- A stored object is never converted: older versions stay as written, and are read in their own format.
- **Tools send content outside the app (#150).** Off by default and turned on per conversation. An approved call sends its arguments, which can include the user's words, to the tool's server: outside this AWS account, under that server's rules. Zero Data Retention covers only what this app stores, not what that server or the Gateway keeps, and the screen says so.
- **Web search is not covered by Zero Data Retention (#46, #242).** Off unless the deployer and then the user turn it on. An approved query goes to AWS's web search service, and AWS does not say how long it keeps it; the screen says so while search is on (#243). No memory is sent to the model while search is on. To check the results (#245), and the sites the user's message names (#262), their host names go to Cloudflare's filtering DNS and the registered domains to their registries, unless the deployer turns the checks off; the app keeps neither beyond 10 minutes in a function's memory and logs none. A saved conversation keeps a search's query and source links, never the snippets (schema 4).
- While a call waits, the browser holds the half-finished reply and sends it back, signed by the server, so the chat route still stores nothing. The signing key is in the OpenTofu state and the chat function's settings; it protects the reply from being altered, not from being read.
- A saved conversation also holds each tool call's arguments, status and result (schema 3), in the same encrypted object. A reply waiting for approval is not saved. With Zero Data Retention on, none of it is stored.
- Saved tool records come from the browser too: shown as plain text, never used for permissions or limits, and not sent to a model again.
- Arguments and results are never logged, and Gateway log delivery stays off.
- **Memory is stored whatever Zero Data Retention says (#165).** Adding one is an explicit save, with that notice. Zero Data Retention still means the conversation is not stored. Each memory is one item in the conversations table, encrypted with the user's key, and deleting it leaves no copy.
- **So are custom instructions (#285), with About you and the reply style (#298):** one item per user in the same table, encrypted with the user's key, saved only on the user's action, and read by the chat function with the same read-only session.
- **A project's name and instructions are stored whatever Zero Data Retention says (#284)**, as memory is, and for the same reason: saving one is an explicit act ([design](../projects-design.md)). A chat in a project is saved only if the user chooses.
- **The chat function now receives the ID token** of a user who uses memory, and reads that user's records. It asks for a session that can only query and decrypt, but that limit is set by its own code: a compromised chat function could ask for the full data role, as a compromised conversations function can.
- Memories are signed by the server, so a record written or altered with a user's own credentials is not sent to a model. A deleted or replaced record put back as it was is accepted, and a record removed is not noticed ([details](../../src/api/README.md#memory)). The signing key is in the OpenTofu state and two functions' settings.
- **An account administrator can still change the policies.** It is deliberate and CloudTrail records it. A swapped document also fails the hash check unless the key policy is changed too. A key in the user's own account cannot be re-granted by our administrator, though that administrator controls the role the key trusts.
- Someone who changes the table policy could also restore an older entry, and so an older saved version, without the check noticing.
- A compromised function, including one an administrator changed, can misuse the tokens of users while they are using it, until those tokens expire.
- **A technical user can trade their own ID token for AWS credentials directly**, skipping the app's limits. They reach only their own data. This is an accepted exception to "the browser gets no direct access".
- The server sees plaintext: this is not end-to-end encryption.
- Still kept with Zero Data Retention on: the sign-in record (including the Google picture address), request metadata, the firewall's short sample of web requests (with IP addresses), chat counts, web search counts (one item per user per day holding their `sub`, expiring after 7 days, and one per month), usage records (#254), and whatever AWS keeps under its abuse-detection policy. CloudTrail records KMS use with the `sub` and conversation ID, never content.
- **Usage records hold the user's `sub` and a conversation ID (#254).** A saved conversation's ID is the one on its records, so they show when and how much it was used, for as long as they last (90 days by default), even after it is deleted. The running total per user does not expire. Unlike saved conversations, the owner can read all of this: it is in a table encrypted with a key AWS owns, not the user's key.
- The chat function may only update that table (`dynamodb:UpdateItem`). A compromised function could overwrite or read back a record whose user and ID it knows, and add false ones; it cannot list them.
