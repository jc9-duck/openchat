# Cost inventory

What ConceptChat is expected to be charged for. **In the owner's deployment, the OpenTofu state bucket, static frontend, Cognito sign-in, the base API, chat (F-29, F-30), saved conversations (#139), the model check, the tools Gateway (#150), memory (#165), web search (#46, 2026-12-30), usage records (#254), and the check of result sites (#245) have been applied.** No costs have been measured per service: every figure here is an expectation. It lists cost drivers from the approved plan; check the linked AWS pricing pages for current rates and free-tier terms. Update it in the same PR as any change that adds a cost driver.

## Inventory

| Item | Charged for | Fixed or usage | Planned control |
| --- | --- | --- | --- |
| [KMS customer-managed keys](https://aws.amazon.com/kms/pricing/) | Each key per month (USD 1 as of December 2026; first and second rotations each add USD 1) | **Fixed** | One per user slot: two by default, one more for each newly [invited user](../infra/README.md#invite-a-user-so-they-can-save-at-once-234) (#234), at most `max_user_keys` (10). So up to about USD 10 a month at first and USD 30 after two rotations. Removed people's keys count until deleted. Keys scheduled for deletion are not charged |
| [Tag test](../infra/tag-test/README.md) (#234), only while the owner has it applied | One more KMS key, USD 1 a month billed by the hour; a few requests, three test users | **Fixed** while it exists | Off unless applied by hand; `tofu destroy` the same day, a few cents. Never part of `deploy.sh` |
| [KMS requests](https://aws.amazon.com/kms/pricing/) | Encrypt, decrypt, and data-key API calls | Usage | Two users; [memory](#saved-conversations-139) adds one request for each memory in each chat |
| [Bedrock tokens](https://aws.amazon.com/bedrock/pricing/) | Input and output tokens, by model | Usage | On-demand only, only models the [check offers](../config/README.md#which-models-are-offered), bounded context and output length, [a cap on chats](#chat-f-29-f-30) |
| [CloudFront](https://aws.amazon.com/cloudfront/pricing/) | Free flat-rate plan: no monthly charge and no overage charges | **Fixed** (USD 0) | 1 million requests and 100 GB a month; cache hashed static assets, compression |
| CloudFront Functions | Included in the Free plan | Usage (covered) | Two small functions |
| [Cognito user pool](https://aws.amazon.com/cognito/pricing/) | Monthly active users (Essentials plan) | Usage | At most 10 users, far inside the free tier; no SMS, email, or Plus features |
| [Lambda](https://aws.amazon.com/lambda/pricing/) | Requests and duration. The pre-sign-up function, five API functions (health, identity, model list, chat, conversations), and the [model check](#model-check-154-162) | Usage | arm64; 128 to 512 MB; 5 to 900 second timeouts; no provisioned concurrency |
| [API Gateway REST](https://aws.amazon.com/api-gateway/pricing/) (F-16) | Requests and data transfer out. No free tier after an account's first 12 months | Usage | Stage throttling; no cache cluster |
| [CloudWatch alarms](https://aws.amazon.com/cloudwatch/pricing/) (F-16) | Alarm metrics beyond 10 | Covered by the free allowance | Ten standard alarm metrics, the whole free allowance; no detailed API metrics |
| [SNS](https://aws.amazon.com/sns/pricing/) (F-16) | Requests and email deliveries | Usage | Alarm email, and one [deployment email](../infra/README.md#deployment-email-269) for each completed deploy (#269). Email only, no SMS. The first 1,000 email deliveries a month are free ([pricing](https://aws.amazon.com/sns/pricing/), read 2026-12-31) |
| [S3](https://aws.amazon.com/s3/pricing/) | Storage and requests (site assets, saved conversations, OpenTofu state) | Usage | Deleting a conversation removes its versions; old state versions are kept. One lifecycle rule, on saved conversations, removes uploads left unfinished for 7 days; it expires no object and has no charge of its own |
| [DynamoDB on-demand](https://aws.amazon.com/dynamodb/pricing/) | Read and write requests, storage | Usage | On-demand capacity, no provisioned throughput. Today: the chat count, the search counts (one item per user per day, holding their ID and expiring after 7 days, and one per month; two writes a search), the model check's result, saved-conversation entries, a marker of about 100 bytes for each deleted one (kept), memories, and [usage records](data-kept.md) (#254): two transactions of two small items for each model request, about a US cent a month at the chat cap; and [spending budgets](../infra/README.md#spending-budgets-228) (#228): one small item per user, one read when the app loads and after each reply, and two transactional writes for each model request |
| [CloudWatch Logs](https://aws.amazon.com/cloudwatch/pricing/) | Log ingestion and retention | Usage | Explicit retention period on every log group; no prompt or completion logging |
| [Route 53](https://aws.amazon.com/route53/pricing/) | DNS queries. Alias queries to CloudFront are not charged. A hosted zone has its own monthly charge, which the CloudFront plan covers only with [`attach_zone_to_plan`](../infra/README.md#cover-the-hosted-zone-with-the-plan-310) (off by default, untried). Custom domain only | Usage | Reuse your existing zone (an [account move](account-move.md) adds a second zone, with its own monthly charge); alias records; or [use the CloudFront address](../infra/README.md#choose-your-address) and no Route 53 |
| [AWS WAF](https://aws.amazon.com/waf/pricing/) | One web ACL and one rate-based rule | Covered by the CloudFront Free plan | Billed separately if the plan is not in place (see below) |
| [AgentCore Gateway](https://aws.amazon.com/bedrock/agentcore/pricing/) (#150) | Tool lists and calls, USD 0.005 per 1,000. No hourly or monthly charge | Usage | Off by default (`tools_enabled`, or `web_search_enabled`); no semantic search, stored credential, or log delivery. Chat calls it only for approved calls and searches, at most 5 in a reply |
| [AgentCore Web Search](https://aws.amazon.com/bedrock/agentcore/pricing/) (#241) | First 5,000 queries a month free, shared by the organization, then USD 7 per 1,000. No hourly or monthly charge | Usage | Off by default (`web_search_enabled`). Chat searches only after the user approves each query, at most 50 a day per user and 4,000 a month ([caps](web-search-design.md#cost)). The owner's check makes one search a run, outside the caps. The check of result sites (#245) uses Cloudflare's public DNS and public RDAP servers, with no key and no charge |
| Any always-on resource (NAT gateway, EC2, containers, load balancer, provisioned concurrency) | Hourly, even when idle | **Fixed** | **Avoid.** Needs an explicit, reviewed decision |

## Sign-in (F-13, F-14)

Read from AWS pricing on 2026-12-22; check again before applying. The Essentials plan has an indefinite free tier of 10,000 monthly active users a month for direct and social sign-in, per account or organization. Google and Apple are social providers, so two users are expected to cost USD 0. The plan is needed for managed login and refresh token rotation. The `amazoncognito.com` prefix domain has no separate charge; there is no custom domain.

**Outside AWS:** Sign in with Apple is off and deferred, so it costs nothing today. Turning it on needs an [Apple Developer Program](https://developer.apple.com/programs/) membership, a fixed USD 99 a year (price varies by region), if the owner does not already have one. The Google OAuth client is not expected to cost anything.

**Allowlist (F-14).** The pre-sign-up function has no fixed charge. It runs once for each sign-up attempt, including each denied one, so anyone who reaches the login page can cause invocations and log lines; each is small and billed by use. Its log group keeps 14 days. The IAM role and policy have no charge. Nothing added is billed while idle.

**Browser sign-in (F-15)** adds no AWS resource and no new charge. It changes the code of an existing CloudFront Function, and token refreshes by two users do not add monthly active users.

## Base API (F-16, F-17)

Nothing added is billed while idle: two REST APIs, two functions, and log groups are billed only by use. There is no API cache, custom domain, WAF web ACL, or provisioned concurrency.

**Alarms.** CloudWatch's always-free allowance is [10 standard alarm metrics](https://aws.amazon.com/cloudwatch/pricing/) a month. The base API used 4; [chat](#chat-f-29-f-30) and [saved conversations](#saved-conversations-139) brought it to 10, leaving none. The owner found no existing alarms in 18 Regions; `me-south-1` timed out and was not checked.

**Abuse.** `/health` and the preflight requests need no sign-in. Throttling applies to each method separately. Besides `POST /chat`, which is far lower, each API has 28 methods: 17 routes and 11 preflights. They allow 2 requests a second each on the live API, except preflights at 10, and 1 on the local one: about 172 a second in total. Traffic held at every limit for a month would be about 446 million requests, at about USD 3.50 per million (the first REST tier in `us-east-1`, from the pricing page on 2026-12-25) about **USD 1,600**, plus data transfer, Lambda, and log ingestion. This assumes every request is billed, so it is an upper estimate. Normal use by two people is a few cents at most. Throttling is not a spending cap.

## Chat (F-29, F-30)

Nothing added is billed while idle. New: one function, one on-demand DynamoDB table holding two counters, one log metric filter and its custom metric, and five more alarms (nine alarm metrics in all, inside the free 10). No KMS key, cache, or provisioned capacity.

**Usage records (#254)** add one on-demand table and no fixed charge: no point-in-time recovery, streams, or index. Each model request takes about 8 write units in all (two items, written twice, at double rate in a transaction), so 2,000 requests a month are about 16,000, around USD 0.01 at USD 0.625 per million ([pricing](https://aws.amazon.com/dynamodb/pricing/on-demand/), not measured). Records are a few hundred bytes and expire after 90 days; the totals are one item per user.

**Comparing two models (#199)** adds no resource and no fixed charge. Each comparison is two ordinary chat requests: it counts as two chats, so the [worst month](#worst-month-at-the-cap) does not rise, and takes both from the user's budget, including the reply that is dropped.

**Conversation titles (#56)** add no resource and no fixed charge: one more small model call for each newly saved chat, unless `chat_titles_enabled` is `false`. It uses the cheapest offered model (or `chat_title_model`), at most 256 output tokens (`chat_title_max_output_tokens`), and 1,000 characters each of the first question and answer (`chat_title_max_input_chars`). A typical one is expected to cost a few thousandths of a US cent; the largest at the defaults, at most about 9,300 input tokens by the byte rule, about USD 0.002 on the default model (calculated, not measured). It is taken from the user's budget and **counts as a chat** against the caps, so it uses cap room that a larger chat would otherwise have used: the [worst month](#worst-month-at-the-cap) does not rise, but fewer of the 2,000 are replies. The stored title adds a DynamoDB read and write and two KMS requests, and each later save of a titled chat one more KMS request.

**Spending budgets (#228)** add one on-demand table and no fixed charge. **Deployed on 2026-12-31** (version 0.51.0). Each model request adds two transactional writes of one item (4 write units) and about one read, well under a US cent a month at the chat cap.

Each account may spend USD 5 once on models and searches (`tester_budget_usd`), so nine testers are at most about USD 45 in all, however long the test runs. The shared caps below still apply, and an exempt account is limited only by them. A budget does not cover saving, memory, KMS keys, or any other AWS cost, and is counted from list prices.

### Worst month at the cap

The cap is 100 chats a day and 2,000 a month, for all users and both APIs together, counted in UTC. Stopped and failed chats count. It counts chats, not money, so the worst month depends on how much one chat can hold and on the model's price.

**What a month could cost at the cap, if every chat were the largest** (model and chat function, `us-east-1` list prices):

| What the largest chat holds | Most expensive of today's models | Default model (Nemotron 3 Super) | Any model the [price limit](../config/README.md#which-models-are-offered) admits |
| --- | --- | --- | --- |
| Conversation only | **USD 21** (Qwen3 Next 80B) | USD 16 | USD 61 |
| With memory | **USD 33** (Gemma 3 27B) | USD 26 | USD 61 |
| With tools | **USD 43** (Nemotron Nano 12B v2) | USD 34 | USD 61 |
| With tools and memory | **USD 55** (Nemotron Nano 12B v2) | USD 43 | USD 61 |

One day at the cap is a twentieth of each figure: up to about USD 2.75 today. The account's budget is USD 20 a month, shared with everything else in the account, and it only warns.

These are extreme cases calculated from list prices, **not measurements**. A typical chat is far smaller (below).

#### The arithmetic

```
one month = 2,000 x (input tokens x input price + 4,096 x output price + function time)
```

Prices are per token (the table below gives them per million). The input is counted by the project's rule that a byte of text is at most one token:

| Part of the request | Most bytes | Set by |
| --- | --- | --- |
| Conversation the browser sends | 32,768 | `MAX_BODY_BYTES` |
| Memory: 20 memories of 500 characters, at up to 3 bytes each, quoted, with the instruction around them | 30,591 | `memory_max_count`, `memory_max_chars`, `systemText` |
| Continuing a tool reply: everything the browser sends back (conversation, the model's earlier text and arguments, earlier results) | 65,536 | `MAX_TOOL_BODY_BYTES` |
| Continuing a tool reply: new tool results added by the server | 24,576 | `MAX_RESULTS_BYTES` |
| The definitions of the tools in `config/tools.json`, and the note about memory | about 1,100 | `toolSpecs`, `CANNOT_SAVE` |

Rounded up, that is the input of each case:

| Case | Bytes added up | Input tokens used |
| --- | --- | --- |
| Conversation only | 32,768 + 218 (note) = 32,986 | 33,000 |
| With memory | 32,768 + 30,591 = 63,359 | 63,400 |
| With tools | 65,536 + 24,576 + 1,097 (definitions and note) = 91,209 | 91,300 |
| With tools and memory | 65,536 + 24,576 + 30,591 + 879 (definitions) = 121,582 | 121,600 |

The tool cases are upper bounds: the 64 KB and the 24 KB share the results between them, so a real request is somewhat smaller. Any of the 2,000 chats can be that large, because an approval can be [replayed for 10 minutes](threat-model.md#tools). Output is 4,096 tokens (`chat_max_output_tokens`, also the most it accepts). Function time is 180 seconds at 256 MB on arm64, USD 0.0006.

Example, Nemotron 3 Super with tools and memory: 121,600 x 0.15 / 1,000,000 = USD 0.01824, plus 4,096 x 0.65 / 1,000,000 = USD 0.00266, plus USD 0.0006, is USD 0.0215 a chat and **USD 43.00** for 2,000.

"Any model the price limit admits" is 2,000 x (USD 0.03 + 0.0006), about **USD 61**. The check finds models by itself, so a new one can cost more than today's, up to that; a new one may be at most [10% dearer than the default](../config/README.md#a-new-model-must-not-cost-much-more-than-the-default), which can rise in steps. It is the same in every row because the limit caps the price of the largest request, not each price: a model priced mostly on input would reach USD 61 only with tools and memory (up to USD 0.247 per million), and one priced mostly on output could reach it with a plain conversation and a full reply (up to USD 7.32 per million).

Since 2027-01-01 the check offers 6 models: Bedrock marks the other 10 of the 16 below Legacy. "Today's models" on this page means those 16, so its worst figures are ceilings.

**For each of the 16 models** the owner's probe found on 2026-12-28, USD for 2,000 of the largest chats. Prices are per million tokens, from [AWS's price list](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonBedrock/current/us-east-1/index.json) (read 2026-12-29, published that day). For Qwen3 Next the table uses the [pricing page](https://aws.amazon.com/bedrock/pricing/)'s USD 0.15 input (read 2026-12-27, not re-read); the price list, which the price limit reads, says USD 0.14.

| Model | Input | Output | Conversation only | With memory | With tools | Tools and memory |
| --- | --- | --- | --- | --- | --- | --- |
| Gemma 3 27B (no tools) | 0.23 | 0.38 | 19 | 33 | | |
| Nemotron Nano 12B v2 | 0.20 | 0.60 | 19 | 31 | 43 | 55 |
| Ministral 3 14B | 0.20 | 0.20 | 16 | 28 | 39 | 51 |
| Qwen3 Next 80B | 0.15 | 1.20 | 21 | 30 | 38 | 48 |
| Nemotron 3 Super (default) | 0.15 | 0.65 | 16 | 26 | 34 | 43 |
| gpt-oss-120b | 0.15 | 0.60 | 16 | 25 | 34 | 43 |
| Qwen3 32B | 0.15 | 0.60 | 16 | 25 | 34 | 43 |
| Qwen3 Coder 30B (no tools) | 0.15 | 0.60 | 16 | 25 | | |
| Ministral 3 8B | 0.15 | 0.15 | 12 | 21 | 30 | 39 |
| Ministral 3 3B | 0.10 | 0.10 | 9 | 15 | 20 | 26 |
| Gemma 3 12B (no tools) | 0.09 | 0.29 | 10 | 15 | | |
| GLM 4.7 Flash | 0.07 | 0.40 | 9 | 13 | 17 | 22 |
| gpt-oss-20b | 0.07 | 0.30 | 8 | 13 | 16 | 21 |
| Nemotron Nano 3 30B (no tools) | 0.06 | 0.24 | 7 | 11 | | |
| Nemotron Nano 9B v2 (no tools) | 0.06 | 0.23 | 7 | 11 | | |
| Gemma 3 4B (no tools) | 0.04 | 0.08 | 4 | 7 | | |

"No tools" is how the owner's [tool probe](tool-use-results.md#results) came out. The daily check decides this for itself and can differ. If it gave Gemma 3 27B tools, the highest figure would be about USD 60.

**Web search (#242)** does not raise the largest request the price limit counts, because no memory is sent while search is on. With search and the documentation server both on, the input is up to about 92,000 bytes (65,536 + 24,576 + 1,374 of definitions + 218 + 335 for the date note), against 91,300 in the tools row: at the dearest tool model, about USD 0.30 more a month at the cap. With search alone it is 91,161, under the tools row. The date note is on every chat with search on, about USD 0.11 for 2,000 chats on the default model. Search results and their source lists share the same 24 KB. A request refused for naming a blocked site (#262) calls no model and costs nothing but a little function time. The searches themselves are billed [separately](web-search-design.md#cost): at most USD 28 a month at the 4,000 cap.

#### What these figures leave out

- **Higher memory settings.** At the most OpenTofu accepts (50 memories of 1,000 characters) memory is about 151,000 bytes, five times the default.
- **Your own tool servers** (`config/tools.local.json`). Their definitions are input on every message with that server on, and nothing limits their total size.
- **Tokens a model adds itself**, such as its chat template or tool instructions. These are not bytes the app sends and were not measured.
- Web searches: at most USD 28 a month at the 4,000 [search cap](web-search-design.md#cost), and USD 0 while the free 5,000 is unused elsewhere in the organization.
- Gateway calls (about USD 0.05 a month at the cap), API Gateway, DynamoDB, KMS, logs, and the [model check](#model-check-154-162). Lambda and DynamoDB rates are small beside the model charges; only the Lambda time rate was re-read on 2026-12-29.

#### The limits

**The [price limit](../config/README.md#which-models-are-offered) counts the largest request** ([#217](https://github.com/jc9-duck/conceptchat/issues/217)). It admits a model if 121,582 input tokens (the tools and memory case above) and 4,096 output tokens cost at most USD 0.03. The size comes from the code's constants, the memory defaults and `config/tools.json`, and is counted with tools on or off. It does **not** count higher memory settings, your own tool servers, or tokens a model adds itself, so with any of those one chat can cost more than USD 0.03. It was USD 0.01 for 32,768 input tokens until 2026-12-29; against that day's price list, the same models pass both. Gemma 3 27B is closest to the new limit, at USD 0.0295, so a small price rise would remove it.

**The worst case does not fit the budget.** To keep it under USD 20 with today's models, the monthly cap would have to be about 930 chats on the default model with tools and memory, 730 with the dearest tool model, and 650 for any model the price limit admits. The cap has not been changed. To change a limit, see the [runbook](../infra/README.md#chat-f-29-f-30).

**A typical chat** of 1,500 input and 1,500 output tokens (answer and reasoning at Medium, a guess) on the default model is about USD 0.0012. A full set of memories in English adds roughly 2,500 input tokens (an estimate), about USD 0.0004. API Gateway and DynamoDB add a few millionths of a dollar each.

**Effort** does not raise the largest case: reasoning is assumed to count as output and to stay inside the same output limit. It does make a typical chat cost more. Models with levels default to Medium (#158), and the limit was raised from 1,024 to 4,096 tokens so that reasoning leaves room for an answer; a long think can still use it all, and the chat then says so. AWS's pages do not confirm either assumption for these models.

**Without the cap**, the throttles alone would allow about 390,000 chats a month: roughly USD 4,000 if every one were the largest plain chat, or USD 11,000 with tools and memory. Throttling is not a cap; the count is.

The [budgets](#chat-f-29-f-30) limit each account in money, once; this cap limits everyone together, each month.

**What the cap does not cover:** API requests that never reach the model (see [Abuse](#base-api-f-16-f-17)), and any other use of Bedrock in the account. The `chat-volume` alarm fires at 30 chat requests in an hour. Running the [probe](../config/README.md#probe) is outside the cap: one or two small calls for each model and effort level, expected under USD 0.01 in all. The owner's [tool-use probe](tool-use-results.md#calls-and-cost) (#150) is outside it too: 3 calls for each model and effort level, a few cents at most expected. So is the [model check](#model-check-154-162). Searches have their own [caps](web-search-design.md#caps); the owner's `search:check` is outside them.

**Models through another account (#334, temporary, off by default).** With [`model_role_arn`](../infra/model-account/README.md) set, the model charges in this document, including titles and the model check, are billed to the account that holds the role. The app account's AWS budget and Cost Explorer do not see them, so set a budget there. The chat caps and user budgets are counted by the app as before. The role and the STS call to assume it are not billed. To see this spend by its `project=conceptchat` tag, activate the tag as an [IAM principal cost allocation tag](https://aws.amazon.com/about-aws/whats-new/2026/04/bedrock-iam-cost-allocation/) in the billing account (not tried).

## Model check (#154, #162)

Nothing added is billed while idle, but **the daily run is a steady usage cost**: it happens whether or not anyone chats. It adds one scheduled function, one on-demand DynamoDB table with one item, one schedule, a log group, and the `GET /models` route. No alarm, so the ten in use stay the free ten. Listing models and reading the public price list cost nothing.

Each run asks each [discovered model](../config/README.md#which-models-are-offered), at each effort level, for five words. The table assumes about 40 model and level pairs; the real number is not known until a run.

| | Per run | 31 daily runs |
| --- | --- | --- |
| Expected (100-token budget) | Under USD 0.01 | Under USD 0.30 |
| Worst: every model only reasons and each retry uses 4,096 tokens | About USD 0.30 | About **USD 9** |
| Function time, worst: 900 seconds at 256 MB | Under USD 0.01 | About USD 0.10 |

**Chat with tools (#150).** Every model call, including each continuation after an approval, counts against the cap, so a reply with one approved call uses 2 chats and one with five separate calls uses 6. The chat function is billed while it waits for a tool. A request that continues a reply can hold up to 64 KB from the browser and 24 KB of new results, so the largest one costs two to three times a plain chat, and the [worst month](#worst-month-at-the-cap) goes from about USD 21 to **about USD 43** without memory and **USD 55** with it. The owner kept the caps when the estimate was about USD 42 (#150). The signing key is a random value in the function's settings: no secret service, no charge.

**Tool tests (#150), only with `tools_enabled` or `web_search_enabled`.** Each model and level is tested once, with 3 calls, when it first passes; a failure is tested once more. The owner's probe of 16 models made 71 calls for about USD 0.0034. Worst case for 40 pairs, every call using its whole output: about USD 1.20 with today's prices or less, and about USD 3.60 at the price limit, once. A new test version tests them all again.

A deploy adds a run only with `--check-models`, or when it creates the check. These are estimates from AWS's prices; nothing has been measured. The bounds are the price limit, the schedule (once a day), no rerun of a failed run, at most one retry of a request, `chat_max_output_tokens`, and the time limit of each call. The worst-case row uses prices like today's. At the price limit, a model priced mostly on output can cost up to USD 0.03 a call, so 40 such pairs would be about USD 1.20 a run and USD 37 a month. The chat cap does not count these calls, so add them to the [capped figures](#chat-f-29-f-30). `chat_enabled = false` stops them.

**Models and the chat cap.** Every offered model is within the price limit (for up to 2 checks, at its [last known price](../config/README.md#a-price-missing-from-the-list), if the price list misses it), which counts memory at its defaults and tool results. The [capped figures](#worst-month-at-the-cap) show what it leaves out.

[EventBridge Scheduler](https://aws.amazon.com/eventbridge/pricing/) includes 14 million invocations a month free (read 2026-12-28); this uses about 31. Lambda and DynamoDB use is a few requests a day. Each app load adds one `GET /models` request and one read, and each chat one more read.

## Deploy pipeline (#4)

Off by default. No fixed charge: GitHub-hosted runners are free for a public repository, and IAM, OIDC and STS cost nothing. Its alert needs a CloudTrail trail: the first copy of management events is free, the log bucket (kept 90 days) is billed by use, cents a month at this size, and a second trail beside an organization trail is charged per event (`create_trail = false` avoids it). The EventBridge rule on AWS's own events and the emails are within free allowances. Saved plans in the state bucket expire after 14 days.

## Saved conversations (#139)

**This adds the only fixed charge: one KMS key per user slot**. With the two default slots it is USD 2 a month from the day they are created, about USD 4 after the first yearly rotation and USD 6 after the second; each [invited user](#inventory) adds USD 1 to 3 a month. The pre-token function (#234) is billed only by use: once for each sign-in and token refresh, and only while someone is invited and not pinned ([KMS pricing](https://aws.amazon.com/kms/pricing/)). A user who brings a key from their own account pays for it there.

Everything else is billed by use: KMS requests (20,000 a month free), S3 storage and requests, on-demand DynamoDB, one function, its logs, and its routes. One new alarm makes ten alarm metrics, the whole free allowance.

**Versions.** Every save stores the conversation again and keeps the old one. With 100 conversations of 100 saves, averaging 128 KB, one user holds about 1.3 GB, about USD 0.03 a month at USD 0.023 per GB. At the hard limits (100 conversations, 200 saves, 384 KiB each) it is about 7.9 GB, about USD 0.18. Schema 2 (#59) adds about 27 KB to a 200-message conversation. Saved tool calls (#150, schema 3) add at most about 35 KB to a reply, inside the same 384 KiB limit, so the hard limits are unchanged. These are estimates; nothing has been measured. Deleting a conversation removes its versions. Once a user has deleted one, each load of their saved list also lists their object versions, to remove any a racing save left behind (#180): one S3 LIST request per 1,000 versions, so at most 20 at the default limits, about USD 0.0001 a load. Object Lock has no charge.

The IAM roles, OIDC provider, and STS calls have no charge. There is no point-in-time recovery, S3 access logging, or CloudTrail data events.

**Search and archive (#61)** add no resource, route or fixed charge. Archiving or restoring is one request with at most two KMS requests. Searching titles costs nothing more than the list. Searching message text reads every saved conversation, as an export does: at most 100 reads of one KMS and one S3 request each by default, well under USD 0.01.

**Memory (#165)** adds no resource and no fixed charge: items in the same table, the same function, and a signing key held in the state. It adds requests and model input:

- Each chat with memory reads the records once and makes one KMS request per memory, at most 20 by default. Loading the app or opening the panel does the same. At the 100-a-day chat limit that is about 2,000 KMS requests a day; the monthly cap of 2,000 chats holds it to about 40,000 a month against 20,000 free, about USD 0.06 a month, plus the requests from loading the app.
- A short note that the model cannot save memories is input on every message, with memory or without: about 60 tokens (an estimate) (#206).
- **The text is input to the model on every message.** At the defaults it is at most 10,000 characters, roughly 2,500 tokens of English (an estimate) and at most about 30,600 by the byte rule, on each request, including each continuation after a tool approval. `memory_max_count` and `memory_max_chars` set it. The [worst month](#worst-month-at-the-cap) and the model price limit (`maxModelUsdPerChat`) count it at the defaults, not at higher settings.

**Custom instructions (#285)** add no resource and no fixed charge: one item per user in the same table. Each chat that uses them reads it once and makes one KMS request, as does loading the app. The text is input on every message that uses them: at most 2,000 characters by default (`instruction_max_chars`) for How to reply and About you together, roughly 500 tokens of English (an estimate). A reply style (#298) adds one fixed sentence. It takes room inside the request limits, so the [worst month](#worst-month-at-the-cap) and the model price limit are unchanged.

**Projects (#284)** add no resource and no fixed charge: items in the same table, the same function, and two routes. Listing them makes one KMS request each (at most 20 by default), when the app loads and when the panel opens. A chat in a project makes one read and one KMS request. The instructions are input on every message in that chat, but [inside the size limit that already existed](projects-design.md#limits-and-cost), so the largest request and the price limit are unchanged.

## Budgets are not a spending cap

[AWS Budgets](https://docs.aws.amazon.com/cost-management/latest/userguide/budgets-managing-costs.html) alerts are informational. They **do not stop or cap spending**, and billing data lags actual usage. Limiting spend needs application limits, service quotas, and someone acting on the alert. The Free plan has no overage charges for what it covers; everything else in this inventory can still be billed by use. The owner monitors billing.

The account has one budget: USD 20 a month, alerting by email at 85% and 100% of actual and 100% of forecast spend, with no budget actions. It covers the whole account, not only ConceptChat. On 2026-12-24 all three alerts were in `ALARM`; the cause has not been analyzed.

## Static frontend (F-12)

Each deployment [chooses its own address](../infra/README.md#choose-your-address). The configuration is in [`infra/dev`](../infra/README.md). The frontend was deployed on 2026-12-22 on pay-as-you-go CloudFront without WAF, and moved to the Free plan with WAF the same day. The subscription is `ACTIVE`.

### CloudFront pricing decision: Free flat-rate plan with WAF

On 2026-12-22 the owner chose the [CloudFront Free flat-rate plan](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/flat-rate-pricing-plan.html), with its included AWS WAF, replacing the earlier pay-as-you-go, no-WAF decision. The terms below were read from AWS documentation on that date; check them again before relying on them.

| | Free plan |
| --- | --- |
| Monthly price | USD 0 |
| Allowances | 1 million requests and 100 GB of data transfer a month |
| Overage | **No overage charges.** Allowances are not hard limits; sustained excess can slow delivery. Requests blocked by WAF do not count |
| WAF | Required, and covered: web ACL, rules, and request fees. At most 5 rules; no rule groups |
| Also included | DDoS protection, TLS certificate, CloudFront Functions, 5 GB of S3 Standard storage credits |
| Quota | 3 Free plans per AWS account |

The configuration uses one rate-based rule: an IP address is blocked while it exceeds 500 requests in 5 minutes.

**What the plan does not cover here.** By default the custom domain's hosted zone is not attached to the plan, so it keeps its own monthly charge. [`attach_zone_to_plan`](../infra/README.md#cover-the-hosted-zone-with-the-plan-310) attaches it (#310); that has not been applied. S3 use beyond the credits and any service outside the plan is billed normally. The ACM certificate has no charge.

**What the plan restricts.** Custom response headers policies and custom cache policies need a paid tier, and the [price class stays at all edge locations](#global-access-and-what-keeps-the-cost-down). The distribution therefore uses the managed `SecurityHeadersPolicy` and `CachingOptimized` policies, and a CloudFront Function sets the stricter security headers.

### Global access, and what keeps the cost down

**A global deployment should give global access: every CloudFront edge location, and no country blocked.** The current setup does both for the site. It was chosen to keep the cost of an MVP and proof of concept down, with no fixed monthly charge, and is not a design for serving a worldwide audience:

- The [Free plan](#cloudfront-pricing-decision-free-flat-rate-plan-with-waf) has small allowances. A site that stays well over them [may be served from fewer or more distant edge locations](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/flat-rate-pricing-plan.html).
- Only the static site is served from the edge. The API is a Regional endpoint, and it, the functions and the data run in one AWS Region, so a distant user's requests travel there.

**Leave the price class at `PriceClass_All`.** A narrower one would not lower the bill, because the plan's price is already USD 0. It is also likely to fail the deploy: [public reports](https://github.com/jonwein/ParkSafeWebsite/pull/5) show the Free plan refusing a distribution with a narrower price class. AWS's [list of unsupported features](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/flat-rate-pricing-plan.html), read on 2027-01-01, does not mention it, and this project has not tried it.

**There is no US-only price class.** The smallest, [`PriceClass_100`](https://aws.amazon.com/cloudfront/pricing/pay-as-you-go/), covers the United States, Mexico, Canada, Europe, Israel and Türkiye. [Geographic restriction](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/georestrictions.html) can block visitors outside the US, but it decides who may view the site, not which edge locations serve it. It would not cover the API or sign-in, which do not go through this distribution.

**Pay-as-you-go would cost more here.** For a few users, CloudFront itself would be USD 0 either way: its [always-free tier](https://aws.amazon.com/cloudfront/pricing/pay-as-you-go/) is 1 TB and 10 million requests a month for the account. The difference is WAF, which pay-as-you-go [bills as a fixed monthly charge](#risk-a-web-acl-without-a-plan-is-billed). Removing WAF would avoid that charge and also remove the rate limit.

### Risk: a web ACL without a plan is billed

The web ACL must exist before the subscription. If the subscription fails or is cancelled and the web ACL stays, it is billed at [AWS WAF](https://aws.amazon.com/waf/pricing/) rates:

| Period | Fixed per month | Per million requests |
| --- | --- | --- |
| Through 2027-01-31 | USD 5 per web ACL plus USD 1 per rule or managed rule group | USD 0.60 |
| From 2027-02-01 | About USD 7.30 per protected distribution (USD 0.01 per hour), rules included | USD 0.60 |

Accounts on the AWS Free account plan, and accounts that already have 3 Free plans, cannot subscribe ([new accounts](../infra/README.md#new-aws-account)). This account's subscription succeeded on 2026-12-22. For a new account, check eligibility before applying, and follow the [recovery steps](../infra/README.md#if-the-subscription-fails) if the subscription fails. A budget alert gives notice but stops nothing.
