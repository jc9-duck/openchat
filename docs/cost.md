# Cost inventory

What OpenChat is expected to be charged for. **The OpenTofu state bucket and the static frontend are deployed** (the CloudFront Free plan change below is not yet applied), and no costs have been measured: every figure here is an expectation. It lists cost drivers from the approved plan; check the linked AWS pricing pages for current rates and free-tier terms. Update it in the same PR as any change that adds a cost driver.

## Inventory

| Item | Charged for | Fixed or usage | Planned control |
| --- | --- | --- | --- |
| [KMS customer-managed keys](https://aws.amazon.com/kms/pricing/) | Each key per month (USD 1 as of December 2026; first and second rotations each add USD 1) | **Fixed** | Two demo keys only. Keys scheduled for deletion are not charged |
| [KMS requests](https://aws.amazon.com/kms/pricing/) | Encrypt, decrypt, and data-key API calls | Usage | Bounded by two users |
| [Bedrock tokens](https://aws.amazon.com/bedrock/pricing/) | Input and output tokens, by model | Usage | On-demand only, one model, bounded context and output length |
| [CloudFront](https://aws.amazon.com/cloudfront/pricing/) | Free flat-rate plan: no monthly charge and no overage charges | **Fixed** (USD 0) | 1 million requests and 100 GB a month; cache hashed static assets, compression |
| CloudFront Functions | Included in the Free plan | Usage (covered) | Two small functions |
| [S3](https://aws.amazon.com/s3/pricing/) | Storage and requests (site assets, message bodies, OpenTofu state) | Usage | Lifecycle rules for old object versions |
| [DynamoDB on-demand](https://aws.amazon.com/dynamodb/pricing/) | Read and write requests, storage | Usage | On-demand capacity, no provisioned throughput |
| [CloudWatch Logs](https://aws.amazon.com/cloudwatch/pricing/) | Log ingestion and retention | Usage | Explicit retention period on every log group; no prompt or completion logging |
| [Route 53](https://aws.amazon.com/route53/pricing/) | DNS queries. Alias queries to CloudFront are not charged. The existing `jeffcooper.dev` hosted zone already has its own monthly charge | Usage | Reuse the zone; alias records; no new zone or domain |
| [AWS WAF](https://aws.amazon.com/waf/pricing/) | One web ACL and one rate-based rule | Covered by the CloudFront Free plan | Billed separately if the plan is not in place (see below) |
| Any always-on resource (NAT gateway, EC2, containers, load balancer, provisioned concurrency) | Hourly, even when idle | **Fixed** | **Avoid.** Needs an explicit, reviewed decision |

API Gateway and Lambda, also in the target design, are usage-based and will be added to the table with their resources.

## Budgets are not a spending cap

[AWS Budgets](https://docs.aws.amazon.com/cost-management/latest/userguide/budgets-managing-costs.html) alerts are informational. They **do not stop or cap spending**, and billing data lags actual usage. Limiting spend needs application limits, service quotas, and someone acting on the alert. The Free plan has no overage charges for what it covers; everything else in this inventory can still be billed by use. The owner monitors billing.

## Static frontend (F-12)

The public address is <https://openchat.jeffcooper.dev>. The configuration is in [`infra/dev`](../infra/README.md). The frontend was deployed on 2026-12-22 on pay-as-you-go CloudFront without WAF. **The move to the Free plan with WAF exists in code only: it has not been planned or applied**, so the live site has no rate limit yet.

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

Accounts on the AWS Free Tier plan, and accounts that already have 3 Free plans, cannot subscribe. Eligibility has **not** been checked: it needs an AWS account call. Check it before applying, and follow the [recovery steps](../infra/README.md#if-the-subscription-fails) if the subscription fails. A budget alert gives notice but stops nothing.
