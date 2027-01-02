# What is kept, and what is not

The one list of what stays behind after a chat (#254). The app links here from the Zero Data Retention switch. Checked against the code on 2026-12-31; the behaviour of AWS's own services is from AWS's documentation and was not observed. Nothing here says that nothing is recorded.

**In short: with Zero Data Retention (ZDR) on, ConceptChat keeps no prompts or replies, but it does keep usage metadata, and each user's spending budget.**

## With ZDR on

| | |
| --- | --- |
| **Not kept by ConceptChat** | Prompts, replies, titles, tool arguments and results, search queries, and, in the usage record, memory text |
| **Kept in the usage record** (`metadata` mode, the default) | User ID, a random conversation ID, time, model, token counts, whether a tool ran and whether a search ran, whether ZDR was on, estimated cost. One per reply, for 90 days by default, plus a running total per user that does not expire |
| **Kept anyway, outside this feature** | The sign-in record (name, email address, picture address); a count of chats (shared, no user) and of each user's searches per day (7 days); API access logs (time, route, status; no user or address) and function logs (fixed codes), 14 days; the website firewall's short sample of requests, with IP addresses; AWS CloudTrail records of model calls (with token counts, made by the app's role, not a user) and of each use of a user's key (with the user ID) |
| **Kept for the spending budget** ([#228](https://github.com/jc9-duck/conceptchat/issues/228), both audit modes) | User ID, the amount granted, what is left, and whether the owner exempted the account. One item per user, updated by every request to a model; it does not expire |
| **Kept because the user asked** | Memories they added, whatever ZDR says |
| **Kept because the user saved them** | Their custom instructions (#285), with what they write about themselves and the reply style they pick (#298), whatever ZDR says, encrypted with their key, until they delete them |
| **Kept because the user saved them** | Projects' names and instructions (#284), whatever ZDR says, encrypted with their key, until they delete them. A saved chat also keeps the random ID of its project, and a mark if it was ever moved between projects |
| **Outside ConceptChat's control** | What a tool server or web search keeps, what Cloudflare and domain registries keep of the website names in search results and, with web search on, in your message ([the check](web-search-design.md#the-check-of-the-sites-245)), and AWS's abuse-detection policy |

[Comparing two models](../src/web/README.md#compare-two-models-199) (#199) is two chat requests, so there are two usage records, two budget charges, and a count of two, whichever reply is picked. The reply not picked is never saved; with ZDR off, your message and the picked reply are saved only once you pick.

With ZDR off, all of the above applies and the conversation is also saved, encrypted with the user's key ([ADR 0001](adr/0001-zero-data-retention.md)). Its title is encrypted with it. If a message was [edited](../src/web/README.md#editing-a-message-60), the earlier wording and the replies that followed it are saved with it too, until the conversation is deleted. Unless the deployer turns titles off, a model reads the first question and answer once to write that title ([#56](https://github.com/jc9-duck/conceptchat/issues/56)): one more model call, with its own usage record and budget charge, and no content in either. The entry also records, unencrypted, whether the title was generated or set by the user.

Whether a saved conversation is archived (#61) is encrypted with its title. [Search](../src/web/README.md#search-and-archive) runs in the browser: no index is made, and the words searched for are not sent. Request logs show that conversations were read, as for opening or exporting them.

A user can [export](../src/web/README.md#export) their saved conversations (#62). The file is made in the browser, so the server keeps nothing more. The downloaded copy is not encrypted, and deleting a conversation does not remove it.

The light or dark choice (`openchat.theme`, #257), "Don't show again" on the welcome (`openchat.welcome.hidden`), and a closed side menu on a wide screen (`openchat.menu`, #302) are kept in this browser only and are never sent to the server. Choosing System removes the first.

**Models through another account (#334, temporary, off by default).** If the deployer sets [`model_role_arn`](../infra/model-account/README.md), prompts and replies are processed by Bedrock in a second AWS account, and CloudTrail records of model calls are written there. That account's invocation logging must be off and its data retention mode `none`; the app and its deploy script do not check either.

## Audit mode

The deployer sets `usage_audit_mode`. Users cannot choose it.

| Mode | Written by this feature |
| --- | --- |
| `metadata` (default) | The record and total above |
| `strict` | No record and no usage total. The spending budget is still updated, so a running total of what each user has spent is kept (granted less left). The "kept anyway" and "outside ConceptChat's control" rows still apply in full |

Turning `strict` on does not delete earlier records: each expires as it would have, and totals stay. The user still sees the cost of their conversation, worked out for the screen and not stored.

## About the spending budget

- **Before anything is called**, the most the request could cost is taken from what is left, in one conditional write. When the reply ends, what was not used is given back. If the budget cannot be read or written, the chat is refused.
- **It holds no content and no history:** no time, model, conversation ID, or count of replies. CloudWatch and CloudTrail do not record the writes as configured here (no data events).
- **A stopped or failed reply** is charged the same higher figure as in the usage record.
- **Exempt accounts** (the owner's, for example) are not limited, but what they spend is still counted here.
- **Removing someone** (`npm run budget -- <table> remove <sub>`) leaves the item, so that they are not given a new budget. To erase it, delete the item in the DynamoDB console after removing their sign-in.
- There is no backup or point-in-time recovery of this table.

## About the usage record

- **The user ID** is the Cognito `sub`, not a name or address. The owner can look it up in Cognito.
- **The conversation ID** is made in the browser. It only groups records, and is never used for permissions or limits. For a saved conversation it is that conversation's ID.
- **"ZDR on"** is what the browser reported.
- **Cost** is worked out by the server from Bedrock's token counts and the price in the last model check, plus USD 0.007 for each web search sent, even while AWS's free searches last. It is an estimate, not the AWS bill. It does not include Gateway calls, saving, memory, or the daily model check.
- **A reply with no token counts** (stopped before Bedrock reported them, failed, timed out, or refused by Bedrock) is recorded at the most it could cost: every byte sent counted as a token, and a full-length reply. It is marked as such. This reads high, on purpose.
- **A reply with tool calls** is one record, over all its requests.
- **If the record cannot be written, the chat is refused**, and no model or tool is called. If only the later correction fails, the record keeps the higher figure.
- A chat refused before any model is called (by a cap, as invalid, or for [naming a blocked site](web-search-design.md#refusing-a-blocked-site-262)) has no record.
- Expired records are removed by DynamoDB some time after they expire, typically within a few days; the owner's command leaves them out.
- There is no backup or point-in-time recovery of this table.

## Reading it

From `src/api`, with the owner's AWS credentials:

```bash
npm run usage -- "$(tofu -chdir=../../infra/dev output -raw usage_audit_table_name)"
```

It lists each user's running total, then each conversation still on record with its cost, models, and whether tools or search ran.

Budgets are read and changed with `npm run budget` ([runbook](../infra/README.md#spending-budgets-228)).
