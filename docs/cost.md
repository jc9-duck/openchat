# Cost inventory

What OpenChat is expected to be charged for. **The OpenTofu state bucket, static frontend, Cognito sign-in, the base API, and chat (F-29, F-30) are deployed.** No costs have been measured per service: every figure here is an expectation. It lists cost drivers from the approved plan; check the linked AWS pricing pages for current rates and free-tier terms. Update it in the same PR as any change that adds a cost driver.

## Inventory

| Item | Charged for | Fixed or usage | Planned control |
| --- | --- | --- | --- |
| [KMS customer-managed keys](https://aws.amazon.com/kms/pricing/) | Each key per month (USD 1 as of December 2026; first and second rotations each add USD 1) | **Fixed** | Two keys, one per user (#139). Keys scheduled for deletion are not charged |
| [KMS requests](https://aws.amazon.com/kms/pricing/) | Encrypt, decrypt, and data-key API calls | Usage | Bounded by two users |
| [Bedrock tokens](https://aws.amazon.com/bedrock/pricing/) | Input and output tokens, by model | Usage | On-demand only, one model, bounded context and output length, [a cap on chats](#chat-f-29-f-30) |
| [CloudFront](https://aws.amazon.com/cloudfront/pricing/) | Free flat-rate plan: no monthly charge and no overage charges | **Fixed** (USD 0) | 1 million requests and 100 GB a month; cache hashed static assets, compression |
| CloudFront Functions | Included in the Free plan | Usage (covered) | Two small functions |
| [Cognito user pool](https://aws.amazon.com/cognito/pricing/) | Monthly active users (Essentials plan) | Usage | Two users, far inside the free tier; no SMS, email, or Plus features |
| [Lambda](https://aws.amazon.com/lambda/pricing/) | Requests and duration. The pre-sign-up function (F-14) and two API functions (F-16) | Usage | 128 MB, arm64, 5-second timeout; no provisioned concurrency |
| [API Gateway REST](https://aws.amazon.com/api-gateway/pricing/) (F-16) | Requests and data transfer out. No free tier after an account's first 12 months | Usage | Stage throttling; no cache cluster |
| [CloudWatch alarms](https://aws.amazon.com/cloudwatch/pricing/) (F-16) | Alarm metrics beyond 10 | Covered by the free allowance | Four standard alarm metrics; no detailed API metrics |
| [SNS](https://aws.amazon.com/sns/pricing/) (F-16) | Requests and email deliveries | Usage | Alarm email only |
| [S3](https://aws.amazon.com/s3/pricing/) | Storage and requests (site assets, message bodies, OpenTofu state) | Usage | Lifecycle rules for old object versions |
| [DynamoDB on-demand](https://aws.amazon.com/dynamodb/pricing/) | Read and write requests, storage | Usage | On-demand capacity, no provisioned throughput. Today: the chat count, and saved-conversation entries once #139 is applied |
| [CloudWatch Logs](https://aws.amazon.com/cloudwatch/pricing/) | Log ingestion and retention | Usage | Explicit retention period on every log group; no prompt or completion logging |
| [Route 53](https://aws.amazon.com/route53/pricing/) | DNS queries. Alias queries to CloudFront are not charged. The existing `jeffcooper.dev` hosted zone already has its own monthly charge | Usage | Reuse the zone; alias records; no new zone or domain |
| [AWS WAF](https://aws.amazon.com/waf/pricing/) | One web ACL and one rate-based rule | Covered by the CloudFront Free plan | Billed separately if the plan is not in place (see below) |
| Any always-on resource (NAT gateway, EC2, containers, load balancer, provisioned concurrency) | Hourly, even when idle | **Fixed** | **Avoid.** Needs an explicit, reviewed decision |

## Sign-in (F-13, F-14)

Read from AWS pricing on 2026-12-22; check again before applying. The Essentials plan has an indefinite free tier of 10,000 monthly active users a month for direct and social sign-in, per account or organization. Google and Apple are social providers, so two users are expected to cost USD 0. The plan is needed for managed login and refresh token rotation. The `amazoncognito.com` prefix domain has no separate charge; there is no custom domain.

**Outside AWS:** Sign in with Apple is off and deferred, so it costs nothing today. Turning it on needs an [Apple Developer Program](https://developer.apple.com/programs/) membership, a fixed USD 99 a year (price varies by region), if the owner does not already have one. The Google OAuth client is not expected to cost anything.

**Allowlist (F-14).** The pre-sign-up function has no fixed charge. It runs once for each sign-up attempt, including each denied one, so anyone who reaches the login page can cause invocations and log lines; each is small and billed by use. Its log group keeps 14 days. The IAM role and policy have no charge. Nothing added is billed while idle.

**Browser sign-in (F-15)** adds no AWS resource and no new charge. It changes the code of an existing CloudFront Function, and token refreshes by two users do not add monthly active users.

## Base API (F-16, F-17)

Nothing added is billed while idle: two REST APIs, two functions, and log groups are billed only by use. There is no API cache, custom domain, WAF web ACL, or provisioned concurrency.

**Alarms.** CloudWatch's always-free allowance is [10 standard alarm metrics](https://aws.amazon.com/cloudwatch/pricing/) a month. This uses 4, leaving 6. The owner found no existing alarms in 18 Regions; `me-south-1` timed out and was not checked.

**Abuse.** `/health` and the preflight requests need no sign-in. Throttling applies to each method separately. Each API has six, five at 2 requests a second on the live API and 1 on the local one, and `POST /chat` far lower: about 15 a second in total. Traffic held at every limit for a month would be about 39 million requests, at about USD 3.50 per million (the first REST tier in `us-east-1`, from the pricing page on 2026-12-25) about **USD 140**, plus data transfer, Lambda, and log ingestion. This assumes every request is billed, so it is an upper estimate. Normal use by two people is a few cents at most. Throttling is not a spending cap.

## Chat (F-29, F-30)

Nothing added is billed while idle. New: one function, one on-demand DynamoDB table holding two counters, one log metric filter and its custom metric, and five more alarms (nine alarm metrics in all, inside the free 10). No KMS key, cache, or provisioned capacity.

**Model price** ([Bedrock pricing](https://aws.amazon.com/bedrock/pricing/), `us-east-1`, Standard tier, read 2026-12-25): NVIDIA Nemotron 3 Super 120B is USD 0.15 per million input tokens and USD 0.65 per million output tokens.

| Per chat | Input and output tokens | Estimate |
| --- | --- | --- |
| Typical | 1,500 and 400 | USD 0.0005 |
| Largest the limits allow | 32,000 and 1,024 | USD 0.0057 |

The largest case assumes at least one byte per token for the 32 KB body limit, and includes about USD 0.0002 of Lambda time for a 60-second run. API Gateway and DynamoDB add a few millionths of a dollar each. Lambda and DynamoDB rates were not re-read for this estimate. Nothing has been measured.

**The cap.** 100 chats a day and 2,000 a month, for all users and both APIs together, counted in UTC. Stopped and failed chats count.

| Held at the cap | Model and function cost, at most about |
| --- | --- |
| One day | USD 0.57 |
| One month | **USD 11.40**, inside the USD 20 budget, which the whole account shares |

Raising `chat_max_output_tokens` to 4,096 raises the largest chat to about USD 0.0077, or USD 15.40 a month. To change a limit, see the [runbook](../infra/README.md#chat-f-29-f-30).

**Without the cap**, the throttles alone would allow about 390,000 chats a month, roughly USD 2,200 if every one were the largest. Throttling is not a cap; the count is.

**What the cap does not cover:** API requests that never reach the model (see [Abuse](#base-api-f-16-f-17)), and any other use of Bedrock in the account. The `chat-volume` alarm fires at 30 model calls in an hour.

## Saved conversations (#139)

**This adds the only fixed charge: two KMS keys**, USD 2 a month from the day they are created, about USD 4 after the first yearly rotation and USD 6 after the second ([KMS pricing](https://aws.amazon.com/kms/pricing/)). A user who brings a key from their own account pays for it there.

Everything else is billed by use: KMS requests (20,000 a month free), S3 storage and requests, on-demand DynamoDB, one function, its logs, and its routes. One new alarm makes ten alarm metrics, the whole free allowance.

**Versions.** Every save stores the conversation again and keeps the old one. At the limits (100 conversations of 100 saves, averaging 128 KB) one user holds about 1.3 GB, about USD 0.03 a month at USD 0.023 per GB. These are estimates; nothing has been measured. Deleting a conversation removes its versions. Object Lock has no charge.

The IAM roles, OIDC provider, and STS calls have no charge. There is no point-in-time recovery, S3 access logging, or CloudTrail data events.

## Budgets are not a spending cap

[AWS Budgets](https://docs.aws.amazon.com/cost-management/latest/userguide/budgets-managing-costs.html) alerts are informational. They **do not stop or cap spending**, and billing data lags actual usage. Limiting spend needs application limits, service quotas, and someone acting on the alert. The Free plan has no overage charges for what it covers; everything else in this inventory can still be billed by use. The owner monitors billing.

The account has one budget: USD 20 a month, alerting by email at 85% and 100% of actual and 100% of forecast spend, with no budget actions. It covers the whole account, not only OpenChat. On 2026-12-24 all three alerts were in `ALARM`; the cause has not been analyzed.

## Static frontend (F-12)

The public address is <https://openchat.jeffcooper.dev>. The configuration is in [`infra/dev`](../infra/README.md). The frontend was deployed on 2026-12-22 on pay-as-you-go CloudFront without WAF, and moved to the Free plan with WAF the same day. The subscription is `ACTIVE`.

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

**What the plan does not cover here.** The existing `jeffcooper.dev` hosted zone is not attached to the plan, so it keeps its own monthly charge. S3 use beyond the credits and any service outside the plan is billed normally. The ACM certificate has no charge.

**What the plan restricts.** Custom response headers policies and custom cache policies need a paid tier. The distribution therefore uses the managed `SecurityHeadersPolicy` and `CachingOptimized` policies, and a CloudFront Function sets the stricter security headers.

### Risk: a web ACL without a plan is billed

The web ACL must exist before the subscription. If the subscription fails or is cancelled and the web ACL stays, it is billed at [AWS WAF](https://aws.amazon.com/waf/pricing/) rates:

| Period | Fixed per month | Per million requests |
| --- | --- | --- |
| Through 2027-01-31 | USD 5 per web ACL plus USD 1 per rule or managed rule group | USD 0.60 |
| From 2027-02-01 | About USD 7.30 per protected distribution (USD 0.01 per hour), rules included | USD 0.60 |

Accounts on the AWS Free Tier plan, and accounts that already have 3 Free plans, cannot subscribe. This account's subscription succeeded on 2026-12-22. For a new account, check eligibility before applying, and follow the [recovery steps](../infra/README.md#if-the-subscription-fails) if the subscription fails. A budget alert gives notice but stops nothing.
