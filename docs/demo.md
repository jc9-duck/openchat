# Walkthrough

A short look at ConceptChat, and a script for showing it with two users.

**The screenshots use made-up data and made-up replies.** They show the real web app from `main` at `9be6588`, run on one computer with sign-in and every API call faked. No model, AWS service or Google account was involved, and `alice@example.com` is not a real account. The model names, token counts, costs, dates and search query are examples. The images show how the screens look, not that anything works live. A deployed copy may be older or set up differently: see [current status](../README.md#current-status).

ConceptChat is a proof of concept. [What it is and its limits](about.md) and the [threat model](threat-model.md) say what has and has not been shown.

## The screens

Each pair shows a desktop-width window and a phone-width one.

### 1. Before sign-in

The main page says what the project is and what its limits are. Only accounts approved by whoever runs the copy can sign in.

| Desktop | Phone |
| --- | --- |
| <img src="images/demo/desktop-main-page.png" width="560" alt="Main page with the Sign in with Google button above the project description"> | <img src="images/demo/phone-main-page.png" width="240" alt="The main page at phone width"> |

### 2. Chat

Pick an open-weight model and, where it has them, an effort level. Replies stream in, with token counts and an estimated cost.

| Desktop | Phone |
| --- | --- |
| <img src="images/demo/desktop-chat.png" width="560" alt="A made-up chat about a herb garden, with a table in the reply and the side menu open"> | <img src="images/demo/phone-chat.png" width="240" alt="The same chat at phone width"> |

On a phone, the side menu is closed until you open it:

<img src="images/demo/phone-menu.png" width="240" alt="The side menu slid over the chat at phone width">

### 3. Zero Data Retention

It is on for every new conversation, so this app does not save it, and the shield button is lit and says **ZDR**. Here the shield was pressed to open the panel and the switch turned off: the button reads **Saved**, and the panel says what is kept.

| Desktop | Phone |
| --- | --- |
| <img src="images/demo/desktop-privacy.png" width="560" alt="The privacy panel with Zero Data Retention switched off"> | <img src="images/demo/phone-privacy.png" width="240" alt="The privacy panel at phone width"> |

It covers only what this app stores. [Some records are still kept](data-kept.md), and Amazon Bedrock processes every message.

### 4. Saved conversations

Conversations you chose to save, each encrypted with the key for your account. This is not end-to-end encryption: the server reads your messages.

| Desktop | Phone |
| --- | --- |
| <img src="images/demo/desktop-saved.png" width="560" alt="A search box above a list of made-up saved conversations open in the side menu"> | <img src="images/demo/phone-saved.png" width="240" alt="The saved conversations list in the side menu at phone width"> |
| <img src="images/demo/desktop-saved-search.png" width="560" alt="A search of message text finding two made-up saved conversations"> | <img src="images/demo/phone-saved-search.png" width="240" alt="The same search at phone width"> |

Search runs in the browser. Titles are searched as you type; message text only after you ask ([how](../src/web/README.md#search-and-archive)).

### 5. Approving a web search

Web search is optional for whoever runs the copy, and off until you turn it on. Each query is shown to you and waits for your approval. What you approve leaves Zero Data Retention.

| Desktop | Phone |
| --- | --- |
| <img src="images/demo/desktop-search-approval.png" width="560" alt="A web search query waiting for Approve or Don't allow"> | <img src="images/demo/phone-search-approval.png" width="240" alt="The search approval at phone width"> |

## Two-user demo script

**This script has not been run with two real users.** Keeping two users' data apart is the largest untested claim ([#145](https://github.com/jc9-duck/conceptchat/issues/145)). Steps 5 and 6 say what should happen by design. If something else happens, [report it privately](https://github.com/jc9-duck/conceptchat/security/advisories/new).

**Set up first**

- A [deployed copy](../infra/README.md#deploy-your-own-copy). Chats are billed to whoever runs it.
- Two approved Google accounts, each [mapped to a key](../infra/README.md#map-the-users-to-keys). Called A and B below.
- A separate browser profile for each, so the two sessions do not mix.
- Use made-up messages, and keep names and email addresses out of anything you record. The side menu shows the signed-in address.

**Steps**

1. **A: nothing saved by default.** Sign in, check that the shield says **ZDR**, send a message, then reload. The chat is gone, and **Saved conversations** does not list it.
2. **A: choose to save.** In the new, empty chat, press the shield and turn the **Zero Data Retention** switch off. Check that the button reads **Saved**, send a message, and wait for the reply. Reload, then open it from **Saved conversations**.
3. **A: add a memory.** Under **Memory**, add a harmless line such as "I grow herbs". Memories are kept even with Zero Data Retention on.
4. **A: approve a search** (only if the copy has web search). Press the globe, ask something current, read the query, then choose **Approve** or **Don't allow**.
5. **B: sees none of it.** In the other profile, sign in. A's conversation and memory should not appear.
6. **B, then A.** B saves a conversation. Reload A: B's conversation should not appear.
7. **Clean up.** Each user deletes their own saved conversation and memory.

**What this would not show, even if every step passes**

- Both keys are in one AWS account, under one administrator, used through the same role and function. It is not separation between two parties.
- The server sees plaintext, and whoever runs the copy could change who has access.
- Looking at two screens does not prove that one user cannot reach the other's data another way.

More in [what the two keys do and do not show](threat-model.md#what-the-two-keys-do-and-do-not-show).

## Architecture

![As-built architecture diagram. Its text version is linked below.](architecture/implemented.svg)

The browser loads a React app through CloudFront and WAF, signs in with Google through Cognito, and calls API Gateway. One Lambda function streams replies from Amazon Bedrock; another stores what a user chose to save, encrypted with that user's KMS key. A daily check decides which models are offered. Tools and web search go through an AgentCore Gateway, after the user approves each call.

The [text version](architecture/README.md#text-version) has the detail. The diagram shows what the code and OpenTofu create, not a check of any running copy.

## Limits and what comes later

The limits that matter most:

- Replies can be wrong or made up.
- The app's claims have been tested internally, not independently reviewed, and [some are not yet proven](../README.md#not-yet-proven).
- The chat cap and spending budgets are not a cap on the AWS bill ([cost](cost.md)).
- Model licenses have not been reviewed one by one.

The [threat model](threat-model.md#highest-risks) ranks the gaps.

Ideas for after the first release, none promised: a user bringing their own key without help from whoever runs the copy, invitation commands and access requests ([#238](https://github.com/jc9-duck/conceptchat/issues/238)), automatic model routing ([#164](https://github.com/jc9-duck/conceptchat/issues/164)), side-by-side model comparison ([#199](https://github.com/jc9-duck/conceptchat/issues/199)), and documents and images. [GitHub Issues](https://github.com/jc9-duck/conceptchat/issues) hold the current scope.
