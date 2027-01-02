# ConceptChat web shell

A React, Vite, and TypeScript chat layout built on [assistant-ui](https://github.com/assistant-ui/assistant-ui) primitives (F-11), behind Google sign-in through Cognito (F-15). Chat goes to the [API](../api/README.md#chat), which streams the model's reply. With `VITE_API_URL` set, it also makes one authenticated call to show that the API accepts the session. [`infra/`](../../infra/README.md#static-frontend-f-12) publishes the `npm run build` output, to [your own domain or the CloudFront address](../../infra/README.md#choose-your-address).

## Requirements

Node.js 22 LTS, 22.13 or later. [`.nvmrc`](.nvmrc) selects major version 22 for tools that read it.

## Commands

Setup and troubleshooting are in the [local development guide](../../docs/local-development.md).

Run these from `src/web`:

| Command | Purpose |
| --- | --- |
| `npm ci` | Install exactly what `package-lock.json` records |
| `npm run dev` | Local development server |
| `npm run lint` | ESLint |
| `npm run typecheck` | TypeScript, no output |
| `npm test` | Vitest and Testing Library smoke tests |
| `npm run build` | Typecheck and production build into `dist/` |
| `npm run preview` | Serve the production build locally |

## Version

Both the main page and the app show the [deployed version](../../infra/README.md#deployed-version-151). Only `infra/deploy.sh` sets it, through the public `VITE_APP_VERSION`, `VITE_APP_COMMIT`, and `VITE_APP_COMMIT_DATE`; any other build shows `Development build`. Nothing needs setting for local development.

## Main page (#283)

A signed-out visitor to the site sees the main page ([`MainPage.tsx`](src/auth/MainPage.tsx)): **Sign in with Google** at the top, visible without scrolling, then what the project is, the [architecture diagram](../../docs/architecture/README.md) (select it to open it full size; the build takes the SVG from `docs/architecture`), who can sign in, data handling, models and limits, warnings, and links to GitHub. Sign-in notices show above the button. A signed-in user goes straight to the chat; while the session is checked, only a short page shows.

Apart from the diagram section, its text is [`docs/about.md`](../../docs/about.md) (#291), built into the app and rendered with `react-markdown`, so no raw HTML is rendered. The text above the first heading sits above sign-in, the diagram follows the first `##` section, and the README carries a copy that the [repository checks](../../.github/scripts/repository-checks.sh) compare. It loads nothing from another site, and its links open in a new tab without a referrer. **Change `docs/about.md` when the product's claims, or anything under [Not yet proven](../../README.md#not-yet-proven), change.**

## Chat

A saved conversation is named after its first saved exchange, if the deployer has titles on (#56, [`title.ts`](src/chat/title.ts)): the request runs beside the chat, and a failure leaves the start of the first message, with no message. **Rename**, on a saved chat in the saved list ([`RenameChat.tsx`](src/components/RenameChat.tsx)), sets your own, which later saves keep.

One conversation at a time, held in memory: a reload, **New chat**, or signing out discards it unless it was [saved](#saving-and-zero-data-retention). Each message is sent with as many recent exchanges as fit the API's limits. **Stop** cancels the browser's request and keeps the text that arrived; the model may [keep generating](../api/README.md#chat) on the server. A saved copy records that a reply was stopped or failed, and shows it when reopened.

**Copy message** copies a message as written, markdown included; each code block has its own **Copy code**.

**Regenerate** asks again for the latest reply, without repeating your message. It is a new chat request, so it counts toward the [cap](../api/README.md#chat). The new reply replaces the old one only if it completes; if it is stopped or fails, the old one stays. A saved conversation then saves the new reply. The old one is not shown again, but like every earlier save it stays in the stored [versions](../../docs/adr/0001-zero-data-retention.md) until the conversation is deleted.

Replies are rendered as markdown ([`Markdown.tsx`](src/components/Markdown.tsx)), with tables and code blocks ([highlighted](#code-blocks-31)). Your own messages are plain text. A reply is untrusted:

- No HTML is created from it. Raw HTML shows as text.
- Images are never loaded, so a reply cannot make the browser call another site by itself.
- Only absolute `http`, `https` and `mailto` links work. They open in a new tab without a referrer, and hovering shows the real address. From the first tool call in a conversation on, every reply's links are only written out.
- The Content Security Policy allows the [profile picture's](#profile-picture-202) host, so these rules in the app, not the policy, are what keep a reply or tool result from loading an image from it.

It uses [`react-markdown`](https://github.com/remarkjs/react-markdown), which builds React elements rather than HTML strings, and [`remark-gfm`](https://github.com/remarkjs/remark-gfm) for tables, both MIT. Errors are shown as fixed messages ([`client.ts`](src/chat/client.ts)), never as server or model text. Without `VITE_API_URL`, sending a message says chat isn't set up.

### Code blocks (#31)

A code block shows the language its fence names, above the code and beside **Copy code**, which copies the code alone. The code is colored for Bash and shell sessions, C, C++, C#, CSS, diff, Dockerfile, Go, HTML and XML, INI and TOML, Java, JavaScript, JSON, Kotlin, Markdown, PHP, Python, Ruby, Rust, SQL, Swift, TypeScript and YAML, under their usual short names too.

- **Plain:** a block with no language, or another one (nothing is guessed); one longer than 10,000 characters; and a block that once took over 100 ms, because odd input can slow a grammar badly. A first, single pause of up to about a second is still possible with such input.
- **Download:** the highlighter is a separate file of this site, 109 KB (37 KB gzipped), fetched the first time a reply holds a named block. The main script and styles grew by about 1.4 KB gzipped. Until it arrives, and if it cannot be fetched, the code is plain.
- **Safety:** [`highlighter.ts`](src/highlight/highlighter.ts) returns a tree that becomes `span` elements with a class and text, so no HTML is set and the Content Security Policy is unchanged. It uses [`lowlight`](https://github.com/wooorm/lowlight) (MIT) and [`highlight.js`](https://github.com/highlightjs/highlight.js) (BSD-3-Clause).

Made-up data, from a local production build of the reply component alone, served with the site's Content Security Policy (not the deployed site):

| | Light | Dark |
| --- | --- | --- |
| Computer | ![Highlighted code, light](../../docs/images/code/desktop-light.png) | ![Highlighted code, dark](../../docs/images/code/desktop-dark.png) |
| Phone width | ![Highlighted code on a phone, light](../../docs/images/code/phone-light.png) | ![Highlighted code on a phone, dark](../../docs/images/code/phone-dark.png) |

A reply still streaming, its block not yet closed:

![A partly written SQL block](../../docs/images/code/phone-streaming.png)

### Tools

Where the deployer turned them on (#150), a **Tools** button under the message box lists the servers, for a model that passed the tool test. All are off for every new or opened conversation, and the menu holds a notice saying where content goes while one is on; each approval says it too. Each call shows the server, the tool and the full arguments, with **Approve** and **Don't allow**; nothing runs without a click, and a new message leaves the call unrun. Results are closed, plain text. From the first call on, links in every reply of the conversation are written out and cannot be clicked, including later replies with tools off (#197): they get the earlier text as history, which can carry what a result told the model. A call that was denied, refused or failed counts too. A new chat starts clean. Tool calls are held in this tab, and saved only with the conversation.

### Web search

Where the deployer turned it on (#243, [design](../../docs/web-search-design.md#the-screen)), a globe icon is in the message box for a model that passed the tool test. It opens a panel with the **Web search** switch, off for every new or opened conversation; the first press in a tab also turns search on. While it is on the globe is amber and the panel's notice says what leaves this app, that web results may be wrong or hostile, and that memories are off; no memory flag or ID token is sent.

- Each search shows its exact query, with **Approve** and **Don't allow**.
- The sources are under the reply, folded behind **Sources (n)** until opened (#263): the site first, then title, date and full address ([`Sources.tsx`](src/components/Sources.tsx)). Everything in them was written by strangers, so it is shown as text. An address is a link only if the API marked its source `checked` ([the check](../../docs/web-search-design.md#the-check-of-the-sites-245)); otherwise it says **Not checked**. A call says how many results were removed. **Copy message** copies the sources too.
- A request that names a blocked site shows the API's short message and no usage line. It is not saved as a reply or sent on later turns ([#262](../../docs/web-search-design.md#refusing-a-blocked-site-262)).
- Links in a reply made with search on are written out, as after any tool call.
- A saved conversation keeps the query and the source links and titles, not the results' text or dates, nor what was checked: reopened, no source can be clicked.

### Layout

The header holds only the menu button and the title. Everything about the account and the app is in the side menu ([`SideMenu.tsx`](src/components/SideMenu.tsx), #302): **New chat**, **Saved conversations**, **Projects**, **Memory**, **Instructions**, **About ConceptChat**, the [theme button](#light-and-dark-257), the [profile picture](#profile-picture-202) and name, **Sign out** and the version. The controls for the chat in hand are not: the model and effort menus and the [icons](#the-icons-in-the-message-box-263) stay in the message box, whose keyboard hint is left to screen readers. The API access check is shown only if it fails.

The menu button opens and closes the menu at every width.

| Width | The menu |
| --- | --- |
| Wider than 45rem | Open at first, beside the chat. Closing it gives the chat the room, and that is remembered in `localStorage` (`openchat.menu`) |
| Up to 45rem (phones) | Closed at first. It slides over the chat, which cannot be reached until it closes: on a tap outside it, **Escape**, the menu button, **New chat**, **About ConceptChat**, or starting or opening a chat from a section. Not remembered |

**Saved conversations**, **Projects**, **Memory** and **Instructions** each open in place, under their own button, in a box styled like the model list ([`MenuSection.tsx`](src/components/MenuSection.tsx), #315). One is open at a time, and the menu is a little wider while it is. The box scrolls on its own. It closes on its button or on **Escape**, which leaves focus on the button (in an open **Rename** or **Move**, **Escape** cancels only that); on a phone a second **Escape** closes the menu. Unlike the model list, it stays open when focus or a tap goes elsewhere: it covers nothing, and closing it would lose what is being typed. Closing the menu keeps the section, and what is typed in it, until the menu is opened again. Opening a section from outside the menu (a project's name over the message box, **Add to memory**, or a "remember" message) opens the menu too, without changing what is remembered. With Reduce Motion the menu does not slide.

### Light and dark (#257)

By default the app follows the browser or system setting, including a change made while the page is open. The theme button, in the top right corner of the main page and in the app's [menu](#layout), cycles **System**, **Light**, **Dark**; its name (`Theme: Dark`) says the current choice. The welcome dialog covers it, and uses the same theme.

Light or Dark is remembered in `localStorage` (one value, `openchat.theme`, for every account on that browser), never on the server; System removes it. If the browser blocks storage, the choice lasts until the page is closed.

- Colors are `light-dark()` pairs in [`styles.css`](src/styles.css), chosen by `color-scheme`. The build rewrites them for older browsers.
- [`public/theme.js`](public/theme.js) applies a saved choice before the first paint. It is a separate file in `<head>` because the Content Security Policy does not allow inline script.

### Welcome

After sign-in a short welcome ([`Welcome.tsx`](src/components/Welcome.tsx), #167) says what ConceptChat is, why the model list looks as it does, what happens to data, the shared limits, and that models can be wrong. It is not shown before sign-in, where the [main page](#main-page-283) covers much of the same. **About ConceptChat**, in the menu, reopens it. Ticking **Don't show again on this browser** is remembered in `localStorage` (one value, `openchat.welcome.hidden`, for every account on that browser), never on the server; if the browser blocks storage it still closes, and shows again next time.

Its text makes claims about the model rules, data handling, and default limits. **Check it, and the main page, when any of those change**; tests check only the two limits.

### Token usage and estimated cost

Under each reply: its model, input and output tokens, and estimated cost. The **Usage and estimated cost** line shows the conversation's estimated cost, and opens to show the conversation's totals, the tokens of context used by the latest reply, and the selected model's price per million tokens (#64).

- Token counts are the ones Bedrock reports, passed on by the API. The browser never estimates them.
- The cost of a reply is the **server's estimate**: model tokens at the price the [model check](../../config/README.md#which-models-are-offered) read from AWS's price list, plus web searches. It is not a bill and leaves out Lambda, API Gateway, storage, and keys. The browser works one out from the listed price only when the server gave none, as for a reopened conversation, without searches.
- Each request sends a random conversation ID and whether Zero Data Retention is on, for the server's [usage record](../../docs/data-kept.md).
- Regenerated and discarded replies stay in the total, because they were billed.
- A stopped or failed reply reads "usage unknown", and the total says it is incomplete. This includes a request refused before it reached the model, such as at the daily cap, which was probably not billed. The server's [usage record](../../docs/data-kept.md) counts a reply without token counts at the most it could cost.
- A [saved conversation](#saving-and-zero-data-retention) records each reply's model, effort, and counts, so a reopened one shows them, on any device. Its total covers only the replies it holds: regenerated, discarded, and empty ones are not saved, so it reads "at least". Replies saved before this read "Usage wasn't recorded."
- A reply whose model is no longer offered reads "cost unknown". A cost is worked out at today's price, not the price when the reply was made.
- With Zero Data Retention On, this page's totals are kept in this tab only. The server's record is separate.

The **Model** and **Effort** menus, inside the message box under the text, list what the [daily model check](../../config/README.md#daily-check) passed; none is built in. The choice applies to the next reply and to **Regenerate**, lasts until a reload or sign-out. Opening a saved conversation does not change it. **Effort** shows only for a model with levels. A model that is removed, refused, or not found reads "This model is unavailable. Pick another.", and the message and any earlier reply stay.

The Model button opens a list by publisher, A to Z, newest first by the date each model arrived on Bedrock. It is read once from `GET /models` when the app loads; until it arrives, the message box is disabled. A line under the box says when the list is loading, could not be loaded, or has no model yet, and another says when the models were last checked.

## The icons in the message box (#263)

Nothing is written under the message box unless something is wrong. Text that used to sit there is one press away, in a panel over the box ([`DockButtons.tsx`](src/components/DockButtons.tsx)):

| Icon | Panel |
| --- | --- |
| Globe (only where search is offered) | The web search switch and notice |
| Shield, filled and blue with "ZDR" while Zero Data Retention is on, amber with "Saved" while off | The switch, save status, what is recorded and kept |
| **i** | Spending budget, usage and estimated cost, when the models were checked |

The first press of the globe in a tab turns search on. The shield only opens and closes its panel (#336): only the switch there turns Zero Data Retention off or on. While on, which every new conversation is, the shield is lit: filled, outlined in the accent colour, with "ZDR". While off it is unfilled, amber, and says "Saved", as it also does for an opened saved conversation; a problem with saving takes the word away. The word is part of the button's name. On a narrow screen the model's name is cut short, so that the model picker and these buttons stay on one row.

One panel is open at a time. It closes on its icon, on **Escape**, or on going back to the chat or the message box. A failed or unconfirmed save, a model list problem, a failed API check and recent errors are still shown without opening anything. A dot on the shield means there is something to read; pulses stop after three and are off with Reduce Motion.

## Projects

**Projects**, in the menu, opens a [section](#layout) ([`Projects.tsx`](src/components/Projects.tsx)) to create, rename and delete projects, edit their instructions, start a chat in one, and open its saved chats ([design](../../docs/projects-design.md)). A chat is in a project if it was started there or moved there; a line above the message box says which. **Move**, on a saved chat in the saved list or in a project ([`MoveChat.tsx`](src/components/MoveChat.tsx)), puts it in another project or in none (#297). Zero Data Retention works as elsewhere, so an unsaved chat is not listed. The browser sends the project's ID and the ID token with each message, never the instructions, and nothing for them while web search is on. Deleting a project keeps its chats. An account with no saving key is told that projects aren't available.

## Memory

**Memory**, in the menu, opens a [section](#layout) ([`Memory.tsx`](src/components/Memory.tsx)) listing every saved record with its date, to edit, delete, or delete all. **Add to memory** on one of your own messages puts its text there; nothing is saved until you press **Save memory**. Adding works with Zero Data Retention on, and the section says it is still saved.

A message that starts with "remember" (or "please remember") also opens that section with your own words in the box ([`remember.ts`](src/chat/remember.ts)). It is plain matching in the browser: other phrasings are missed, questions are ignored, and nothing is saved until you press **Save memory**. The message is still sent as usual.

The button says how many are in use, and each reply says how many it was given. Their tokens are part of the input tokens Bedrock reports, and so of the estimated cost; there is no separate count. A switch turns memory off for the conversation (not saved; on again for a new or reopened one). The browser sends only that flag and the ID token, never memory text. The list is read when the app loads and when the section opens, so one added on another device is used after either.

With a tool on, the approval request warns that what you approve can include memories, and links in a reply that was given memories are written out, not clickable. A saved conversation records only the number, so reopened, such a reply has its links written out whether or not a tool was on.

## Custom instructions

**Instructions**, in the menu, opens a [section](#layout) ([`Instructions.tsx`](src/components/Instructions.tsx)) with an **About you** box, a **Reply style** list (none, concise, detailed, plain language) and a **How to reply** box (#298). The two boxes share one character limit. **Save instructions** saves all three; **Use my instructions** switches it off or on at once; **Delete** removes it. Instructions apply to every conversation, work with Zero Data Retention on (the section says they are still saved), and are not sent while web search is on. An account without a saving key sees a plain message instead of the button.

## Spending budget

When `GET /models` includes a `budget` (#228), a line above **Usage and estimated cost** says what is left, rounded down to a cent, and it is read again after each reply. A message there is not enough left for is refused and says so. An exempt account shows no line.

### Compare two models (#199)

**Compare two models**, at the foot of the model list, asks for the second model; its effort level is set in the same list. The button then names both, such as *A vs B*, and **✕** beside it turns compare off. Nothing is sent by turning it on, and a line over the message box says what it costs before you send.

Each message is then two ordinary chat requests sent at once, with the same earlier messages ([`store.ts`](src/chat/store.ts), [`Compare.tsx`](src/components/Compare.tsx)). There is no new route: the server checks, [caps](../api/README.md#chat), [budgets](#spending-budget), and records each one as any other. So each message **counts as two chats**. With room for only one, one reply arrives and the other says why not. The app is not told how many chats are left, so it cannot say beforehand which it will be.

- **Tools and web search are off**, so that neither reply can wait for an approval. Your switches come back once compare is off. Memories, custom instructions, and the project are used as for any chat.
- The replies are side by side with a line between them. Where there is no room, as on a phone, the first is **above** the second.
- **Nothing more can be sent until you pick.** **Continue with this one** works once both have ended. The reply you pick becomes the turn, its model becomes the chosen one, and compare turns off. The other is dropped: it is not sent later, shown again, or saved. Its usage stays in this tab's total, because it was billed.
- A reply that failed, was stopped, or is empty has **Try again**, which is one more chat. **Discard both** puts your message back in the box. **Stop** stops both.
- **Nothing is saved until you pick.** With Zero Data Retention Off, your message and the picked reply are saved then. With it On, neither is. A reload, **New chat**, or opening a saved chat discards both replies, and turns compare off.

The live API allows a burst of 3 chat requests, refilled at one every 10 seconds (8 with tools or web search on), and the local one 2. A comparison uses 2, so sending again at once can answer "Too many messages". Screenshots, with made-up data: [side by side](../../docs/images/compare/desktop-compare.png), [dark](../../docs/images/compare/desktop-compare-dark.png), [the picker](../../docs/images/compare/desktop-picker.png), [before sending](../../docs/images/compare/desktop-before.png), and on a phone [the picker](../../docs/images/compare/phone-picker.png), [the replies](../../docs/images/compare/phone-compare.png), [dark](../../docs/images/compare/phone-compare-dark.png), and [below them](../../docs/images/compare/phone-compare-end.png).

### Editing a message (#60)

**Edit** on any of your messages opens its text. **Send edit** (or Enter) asks for a new reply to the new wording; **Cancel** or Escape changes nothing. Only what came before the message is sent with it. It is a new chat request, so it counts toward the [cap](../api/README.md#chat) and the spending budget.

Screenshots, with made-up data: [the versions](../../docs/images/edit/desktop-versions.png), [editing](../../docs/images/edit/desktop-edit.png), and [at phone width](../../docs/images/edit/phone-edit.png).

Nothing is replaced: the old message and everything after it are kept as an earlier **version**, and the message shows **‹ Version 2 of 2 ›**. The arrows switch between versions, each with its own later messages, and send nothing to a model. **The chat continues from the version shown**: that is what the next message follows and what **Regenerate** acts on. A failed or stopped reply to an edit leaves the earlier version one arrow away.

Regenerate and Edit differ: Regenerate replaces the latest reply once the new one completes, and Edit keeps both. There is no way to remove one version; deleting the saved conversation removes all of them.

Versions are kept like the rest of the conversation: in memory while Zero Data Retention is On, so a reload loses them, and in the saved copy while it is Off. Switching versions in a saved chat saves it, which counts as one of that conversation's saves (200 by default). Every version counts toward the conversation's most messages (200) and largest save (384 KiB), so a much-edited long chat reaches them sooner and then reads "Not saved. It may be too long to save."

## Saving and Zero Data Retention

The **Zero Data Retention** toggle is On for every new conversation ([ADR 0001](../../docs/adr/0001-zero-data-retention.md)). While it is On the browser sends no save or delete request, and it asks for the saved list only when you open it.

- **Off** saves the conversation so far, then again after each reply, including a stopped or failed one. Empty replies are left out. With each reply it saves whether it completed, stopped, or failed (not why), its model, effort, and token counts ([format](../api/README.md#saved-format-schema-2-to-5)). A reply's tool calls and results are saved with it, and reopen as they were (a web search [without its results' text](#web-search)), with links written out; a call still waiting for approval is not. A reopened reply does not repeat the length-limit notice.
- **On again** asks for confirmation, then deletes the saved copy. The toggle turns On only when the API confirms. Until then nothing more is saved, and the delete can be tried again.
- **Saved conversations** lists them, to open, continue, or delete (with confirmation), on any device signed in to the same account. They can also be [searched and archived](#search-and-archive).
- **Export as Markdown** and **Export as JSON**, below that list, download every saved conversation, archived ones too, in one file (#62). See [export](#export).

An account with no saving key finds that out when the app reads its memories. The toggle then stays On and is disabled, and the status says saving isn't available for the account (#232). Any other failure leaves it usable; if the first save is refused for this reason, it turns On again and says nothing was saved.

The status beside the toggle says **Saved** or **deleted** only after the API confirms it. A lost reply reads as unconfirmed. After a conflict the app reads the saved copy and builds on it only if it holds nothing that is not on screen; otherwise it offers to load it and overwrites nothing. A conversation deleted on another device is not saved again by itself. Leaving or reloading with unsaved messages asks first.

A line under the toggle says what the server records even when it is On, following the deployment's `usage_audit_mode` as `GET /models` reports it, and links to [what is and is not kept](../../docs/data-kept.md).

**Memories you add are saved, even when this is On.** stays in view under the toggle, On or Off, unless memory isn't available for the account (#220). The section below it says what is kept even when it is On. Its Bedrock statement follows AWS's [abuse detection](https://docs.aws.amazon.com/bedrock/latest/userguide/abuse-detection.html) and [data retention](https://docs.aws.amazon.com/bedrock/latest/userguide/data-retention.html) pages as read on 2026-12-31. **Check them again when the model changes.** The owner's account retention mode was set to `none` in `us-east-1` on 2026-12-31 ([what was checked](../../infra/README.md#before-the-first-apply)); a copy's account may differ.

### Search and archive

**Search** (#61) runs in the browser, over what you can already read. No index is made, here or on the server, and the words you type are not sent anywhere.

- **Titles** are searched as you type ([`search.ts`](src/conversations/search.ts)). This sends no request.
- **Edited messages:** every [version](#editing-a-message-60) is searched. Opening a result shows the version last shown, so a match in another one is reached with its arrows.
- **Message text** is searched only after **Search message text too**, which reads every saved conversation through the read route, one at a time, with the same retries and shared request limits as [export](#export). The text is held in the tab's memory until the list closes, which includes opening a result. A conversation saved again since is read again only when you ask.
- A conversation matches if every word appears in its title or, once read, its messages, whatever the case. Words are matched as typed: no spelling correction, word stems or ranking.
- **Not searched:** tool calls, their results, search sources, project names, memories, instructions, and chats that were never saved. A title that cannot be decrypted is not searched.
- A search covers archived conversations too, and marks them.

**Archive** takes a conversation out of the list, and out of its project's list, without deleting it. **Show archived** lists those, to open, restore or delete. Adding a message to an archived conversation restores it, as does editing one or switching its version, since both save. Archived conversations still count toward the saved limit and are still exported. The mark is encrypted with your key, as the title is ([how](../api/README.md#archive-61)).

### Export

The file is built in the browser ([`export.ts`](src/conversations/export.ts)) from the list and read routes the user already uses, so nothing new is stored and the server has no export route. It holds only what those routes return for the signed-in user.

- **What is in it:** each saved conversation's title, date, project, and messages in order, with each reply's attempt number, model, status, and any tool calls and search source links. An edited message's [other versions](#editing-a-message-60) are included, marked as ones the chat did not continue from. JSON also has the IDs and token counts. Anything that could not be read is listed in the file with the reason.
- **Not in it:** chats that were never saved, replies that were regenerated or discarded, attachments (the app has none), memories, custom instructions, and project instructions.
- **Bounds:** the deployment's limits on [saved conversations](../../infra/README.md#saved-conversations-139) (by default 100 of them, each saved in a request of at most 384 KiB). One conversation is read at a time. A throttled or failed request is tried up to four more times, after 1, 2, 4 and 8 seconds. If it still fails, or sign-in expires, nothing is downloaded. **Cancel export**, or closing the list, stops it. The API's request limits are shared by everyone, so a large export can be slow.
- **Safe content:** in Markdown, titles, messages and tool text appear only as code, so a viewer shows no image, link or HTML from them, and hidden or reordering characters are written out. Formatting such as tables therefore shows as typed. JSON holds the text as it was saved; treat it as untrusted.
- **The file is not encrypted.** Once downloaded it is outside this app, and deleting a conversation does not remove it. A web search's results keep their own terms.

## Error report (#233)

After a request to the API fails, **Recent errors** appears under the chat, closed. It lists the last 10 failures and **Copy report** copies them with the app version: time, method, route shape (`/conversations/{id}`, never the ID), HTTP status, the app's own error code, and API Gateway's request ID if the browser can read it. Sign-in requests to Cognito are not listed, and stopping a reply is not a failure.

It never holds messages, titles, memories, tool arguments or results, emails, names, tokens, `sub`, conversation or memory IDs, addresses, or server error text: a record has no field for them ([`log.ts`](src/diagnostics/log.ts), `diagnostics.test.tsx`). The list is in the tab's memory only. It is not stored or sent, so Zero Data Retention is unaffected.

A request ID matches `requestId` in the API's access log. The functions expose it to the browser; a request that API Gateway refuses itself (such as a rate limit or a gateway timeout) is listed without one.

## Sign-in settings

Sign-in needs three **public** values, read at build time. They are not secrets, but they identify the account, so they are not committed. Without all three Cognito values the app shows "Sign-in isn't set up" and never shows the shell.

| Variable | OpenTofu output |
| --- | --- |
| `VITE_COGNITO_LOGIN_URL` | `cognito_hosted_ui_url` |
| `VITE_COGNITO_CLIENT_ID` | `cognito_app_client_id` |
| `VITE_COGNITO_ISSUER` | `cognito_issuer_url` |
| `VITE_API_URL` (optional) | `api_url` for the live build, `api_local_url` for local development |

For local development, put them in the ignored `.env.local` (see [`.env.example`](.env.example)), then restart `npm run dev`. The [runbook](../../infra/README.md#test-sign-in-locally) has the command that writes it. `infra/deploy.sh` passes them to the build itself. Never put a secret in a `VITE_` variable: it ends up in the public bundle.

Use `http://localhost:5173`. The app client has no `127.0.0.1` URL, and the dev and preview servers refuse to move to another port.

## Authentication

Authorization code flow with PKCE (S256), `state` and `nonce`, for a public client with no secret. [`oauth4webapi`](https://github.com/panva/oauth4webapi) does the protocol checks; [`src/auth/`](src/auth) does the rest. The app has one page, so "protected routes" means that no path renders the shell without a session, and signed-out visitors are always sent to `/`. The browser code is public: hiding the shell is not access control. The API (#16, #17) validates every token itself.

### Where tokens are stored

| Value | Where | Lifetime |
| --- | --- | --- |
| Access and ID tokens | Memory only. The ID token gives the email shown in the menu, and is sent to the API only with saved-conversation and memory requests, including a chat that uses memory or custom instructions | 15 minutes |
| Refresh token | `sessionStorage` (this tab) | Up to 7 days from sign-in |
| `state`, `nonce`, PKCE verifier | `sessionStorage`, removed when the callback is read | One sign-in |

No sign-in value goes into `localStorage` or into a cookie set by the app, and tokens are never logged. Cognito keeps its own login cookie on its domain for one hour.

### Profile picture (#202)

A small round Google picture sits beside the name, over the first letter of the name shown. The letter stays if there is no picture or it fails to load, so nothing moves.

- The address comes from the validated ID token's `picture` claim, which Cognito copies from Google at each sign-in. A session that began before the mapping was deployed shows the letter until the next sign-in.
- Only `https://lh3.googleusercontent.com` is used ([`session.ts`](src/auth/session.ts)), and the Content Security Policy allows the same host.
- The browser fetches the image from Google with `referrerpolicy="no-referrer"`. Google still sees the request and the IP address.
- The app holds the address in memory and does not save or log it. Cognito keeps it in the user's record, and it is part of the ID token the app already sends to the API.

### Session restore and refresh

- A reload restores the session by exchanging the refresh token. A new tab, or a reopened browser, shows the main page, to sign in again.
- The app refreshes about a minute before the access token expires, and checks again when a sleeping tab becomes visible.
- Refresh tokens rotate: each use returns a new one, which replaces the old. Rotation does not extend the 7 days.
- If Cognito rejects the refresh token, the session ends and the page says so. On a network error the token is kept: the app retries while the access token is still valid, and otherwise asks you to reload.

### Sign-out

Sign out removes the local tokens, revokes the refresh token, then visits Cognito's `/logout` to clear its cookie. Other open tabs of the app are told to sign out too, and each revokes its own token. Sign-out does not sign you out of Google.

### The XSS trade-off

Script that runs on this origin can read the refresh token from `sessionStorage`, or use the session while the page is open. There is no server to hold tokens in an `HttpOnly` cookie, so the app limits the risk instead of removing it:

- A Content Security Policy (set by CloudFront, see [`security-headers.js`](../../infra/dev/functions/security-headers.js)) allows only this site's scripts and styles, connections only to this site, the Cognito login domain, and the live API, and images only from this site, `data:` URLs, and `https://lh3.googleusercontent.com`. It applies to the deployed site, not to `npm run dev` or `npm run preview`. Do not add `'unsafe-inline'`, `'unsafe-eval'`, or third-party sources without review.
- `sessionStorage` ends with the tab, so a token is not left on disk for later visits the way `localStorage` would leave it.
- Short access tokens, rotation, and revocation limit how long a stolen token is useful. A stolen refresh token can still be used until it is rotated, revoked, or expires.

A compromised dependency would run as the site's own script, which the policy cannot stop.

### Other limits

- Duplicating a tab copies the refresh token. After one copy rotates it, the other is signed out at its next refresh.
- If revocation fails (for example offline), the browser is still signed out, but that token stays valid at Cognito until it expires.
- A closed tab that the browser later reopens can bring its `sessionStorage` back.

## Layout

- `public/`: files served as they are; only the theme script.
- `src/auth/`: sign-in, session, and the main page for signed-out visitors, with their tests.
- `src/api/`: the authenticated call to the API and its status line.
- `src/components/`: locally owned UI components over assistant-ui's unstyled primitives.
- `src/chat/`: the streaming client, the choice of turns to resend, the current conversation and its save state, and the assistant-ui runtime.
- `src/conversations/`: the client for the saved-conversation API, with the saving tests.
- `src/diagnostics/`: the list of failed requests and its panel.

The tests run in jsdom, which has no layout engine. Check narrow-screen layout (360px) and color contrast in a real browser.

## Accessibility and browsers

Last checked on 2027-01-01 (#39), on a development build with a fake API and made-up data, not on a deployed site:

| Engine | How | Covers |
| --- | --- | --- |
| Google Chrome 159 | Headless, installed copy on macOS | Desktop Chrome. Edge uses the same engine but was not run |
| Firefox | Headless, Playwright's build | Desktop Firefox |
| WebKit | Headless, Playwright's build | An approximation of Safari, not Safari itself |

Each ran [axe-core](https://github.com/dequelabs/axe-core) and checks for sideways scrolling and target size at 360, 768, and 1280px in light and dark, including each section of the side menu, Rename and Move, an opened chat, and the Tools menu, with a landscape phone size (740×360) for the last three. A keyboard-only pass of focus covered Rename, Move, export, delete, and opening a chat. The main page (last checked on 2026-12-31), its signed-in notices, sign-in itself, real phones, and screen readers were not checked.

Known and left as they are:

- On a 360px screen the tab order of the controls under the message box differs from the order on screen.
- A reply's `##` heading becomes a level 4 heading, so levels can skip.
- **Escape** in the Projects, Memory, and Instructions boxes closes the section, not just the edit, and what was typed there is dropped. Only Rename and Move cancel on their own.
