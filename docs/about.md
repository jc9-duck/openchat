ConceptChat: the concept of how secure chat should be.

## Security first. Open source. Open weights.

ConceptChat is how a security practitioner thinks an AI chat tool should work. You should know what is kept, who holds the key, and what leaves, and you should be able to read the code that decides it.

- **Zero Data Retention by default:** a new conversation is not saved unless you say so.
- **Per-user encryption:** what you save is encrypted with a key for your account alone.
- **Open-weight models** on Amazon Bedrock, not a closed consumer AI product.
- **No tool or web search runs on its own:** both stay off until you turn them on, and each call waits for your approval.
- **Open source:** inspect it, challenge it, run your own.
- **Bring your own key:** coming soon. Today only whoever runs a copy can set it up, by naming an existing AWS KMS key for a user.

Know the limits. This is not end-to-end encryption: the server reads your messages, and whoever runs a copy could change who has access. Amazon Bedrock processes every message, and AWS may check it automatically for abuse. The models normally run in the same AWS account as the rest of the copy; whoever runs it can have them run in another AWS account for a time, and that account’s logging and retention settings then apply to your messages. Zero Data Retention covers only what this app stores, and some records are still kept.

It is a proof of concept: an individual’s project for learning and demonstration, not a commercial service.

## What you can do

- Chat with replies that stream in. Pick a model, and an effort level where it has one. Stop, copy, or ask for the last reply again.
- Edit an earlier message and send it again. The earlier version stays one click away.
- Compare two models: send one message to both, read the replies side by side, and continue with the one you pick.
- Save the chats you choose, then rename, search, archive, or export them.
- Keep memories you write yourself, set how replies should be written, and group saved chats into projects.
- Use tools and web search, where whoever runs the copy has turned them on.

Saving, memories, instructions and projects need a key set up for your account.

## Who can sign in

Only accounts that whoever runs this copy has approved. There is no public sign-up, and you sign in with Google, so the app has no password for you.

## Your data

- If you turn Zero Data Retention off, the conversation is saved, encrypted with the key for your account.
- If you edit a message, the earlier version and its replies are kept with the chat, and are deleted with it.
- A saved conversation gets a short title: a model reads its first question and answer once. The title is encrypted like the conversation, and you can rename it.
- You can search and archive saved conversations. The search runs in your browser: no search index is made or kept.
- You can export your saved conversations as a Markdown or JSON file. The file is not encrypted.
- A memory, custom instructions (including what you write about yourself), or a project’s name and instructions that you save are kept either way, until you delete them.
- Records that are still kept include your sign-in record (name, email address, and Google picture address), usage details without your messages, request logs, and a short sample of web requests with IP addresses.
- Zero Data Retention does not cover tools or web search. What you approve is sent to the tool’s server or to AWS’s web search service, which have their own retention rules.
- With web search on, website names in your message and in the results may be checked with Cloudflare and domain registries. Your memories and custom instructions are not used while it is on.

[What is and is not kept](https://github.com/jc9-duck/conceptchat/blob/main/docs/data-kept.md)

## Models, cost, and limits

- Only open-weight models, meaning the model itself can be downloaded. That is not always open source: some licenses restrict use.
- Models are found and tested automatically on Amazon Bedrock. Expensive ones are left out, and their licenses and data terms have not been reviewed one by one.
- Everyone shares a limit of 100 chats a day and 2,000 a month (UTC), and each account has a one-time spending budget. Whoever runs this copy can change both. Approving a tool call or search uses one more chat, and so does naming a newly saved conversation. Each message sent while comparing uses two. Searches have their own limits.
- Running your own copy can cost you money, and these limits are not a cap on your AWS bill.
- Models and other third-party parts have their own license terms.

## Before you use it

- Replies can be wrong or made up, even when they sound sure. Check anything that matters.
- Web search results are written by strangers and can be wrong or hostile. A link you can click is one no check found against, which is not the same as safe.
- Keeping two real users’ data apart, saving across two devices, and the spending limits have not been tried live, and many features have no recorded live test.
- These claims have been tested internally, not independently reviewed, and [some are not yet proven](https://github.com/jc9-duck/conceptchat#not-yet-proven). It’s open source, so test it yourself and tell us what you find by [filing a GitHub issue](https://github.com/jc9-duck/conceptchat/issues/new). Found a security flaw? [Report it privately](https://github.com/jc9-duck/conceptchat/security/advisories/new), not in a public issue.
