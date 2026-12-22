# Cost inventory

What OpenChat is expected to be charged for. **The OpenTofu state bucket and the static frontend are deployed**, but no costs have been measured: every figure here is an expectation. It lists cost drivers from the approved plan; check the linked AWS pricing pages for current rates and free-tier terms. Update it in the same PR as any change that adds a cost driver.

## Inventory

| Item | Charged for | Fixed or usage | Planned control |
| --- | --- | --- | --- |
| [KMS customer-managed keys](https://aws.amazon.com/kms/pricing/) | Each key per month (USD 1 as of December 2026; first and second rotations each add USD 1) | **Fixed** | Two demo keys only. Keys scheduled for deletion are not charged |
| [KMS requests](https://aws.amazon.com/kms/pricing/) | Encrypt, decrypt, and data-key API calls | Usage | Bounded by two users |
| [Bedrock tokens](https://aws.amazon.com/bedrock/pricing/) | Input and output tokens, by model | Usage | On-demand only, one model, bounded context and output length |
| [CloudFront](https://aws.amazon.com/cloudfront/pricing/) | Requests and data transfer out | Usage (pay-as-you-go, see below) | Cache hashed static assets, compression, `PriceClass_100` |
| [CloudFront Functions](https://aws.amazon.com/cloudfront/pricing/pay-as-you-go/) | Invocations (one per viewer request to the site) | Usage | One small rewrite function |
| [S3](https://aws.amazon.com/s3/pricing/) | Storage and requests (site assets, message bodies, OpenTofu state) | Usage | Lifecycle rules for old object versions |
| [DynamoDB on-demand](https://aws.amazon.com/dynamodb/pricing/) | Read and write requests, storage | Usage | On-demand capacity, no provisioned throughput |
| [CloudWatch Logs](https://aws.amazon.com/cloudwatch/pricing/) | Log ingestion and retention | Usage | Explicit retention period on every log group; no prompt or completion logging |
| [Route 53](https://aws.amazon.com/route53/pricing/) | DNS queries. Alias queries to CloudFront are not charged. The existing `jeffcooper.dev` hosted zone already has its own monthly charge | Usage | Reuse the zone; alias records; no new zone or domain |
| [AWS WAF](https://aws.amazon.com/waf/pricing/) | Web ACL, rules, and requests | **Fixed** plus usage | **Not enabled.** Deferred until the owner approves the cost (see below) |
| Any always-on resource (NAT gateway, EC2, containers, load balancer, provisioned concurrency) | Hourly, even when idle | **Fixed** | **Avoid.** Needs an explicit, reviewed decision |

API Gateway and Lambda, also in the target design, are usage-based and will be added to the table with their resources.

## Budgets are not a spending cap

[AWS Budgets](https://docs.aws.amazon.com/cost-management/latest/userguide/budgets-managing-costs.html) alerts are informational. They **do not stop or cap spending**, and billing data lags actual usage. Limiting spend needs application limits, service quotas, and someone acting on the alert.

## Static frontend (F-12: deployed 2026-12-22)

The public address is <https://openchat.jeffcooper.dev>. The configuration is in [`infra/dev`](../infra/README.md). Prices below were read from the AWS pricing pages on 2026-12-22 (US and Europe rates); check them again before relying on them.

**F-12 adds no fixed monthly charge.** The owner's rule is no fixed monthly costs other than the planned KMS keys. The existing `jeffcooper.dev` hosted zone keeps its current monthly charge.

| Cost driver | Price | Expected for a demo |
| --- | --- | --- |
| CloudFront data transfer out | Always-free 1 TB per month per account, then from USD 0.085 per GB | Free |
| CloudFront HTTPS requests | Always-free 10 million per month, then about USD 0.010-0.012 per 10,000 | Free |
| CloudFront Function invocations | Always-free 2 million per month, then USD 0.10 per million | Free |
| S3 storage and requests (site bucket) | Usage; transfer from S3 to CloudFront is free | Under 1 MB stored; cents at most |
| Route 53 queries | Alias queries to CloudFront are free | Negligible |
| ACM public certificate | No charge | Free |

The function runs on every request, so its 2 million free invocations are used up before the 10 million free requests.

Not created, so not charged: WAF web ACL, KMS key, CloudFront access logs, CloudWatch alarms, extra hosted zone.

### CloudFront pricing decision: pay-as-you-go, no WAF

| | Pay-as-you-go (chosen) | [Free flat-rate plan](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/flat-rate-pricing-plan.html) |
| --- | --- | --- |
| Monthly price | No fixed charge | USD 0 |
| Included | 1 TB and 10 million requests (always free) | 100 GB and 1 million requests, WAF, DDoS protection, 5 GB of S3 credits, the hosted zone if attached |
| Beyond that | Billed per use, **no cap** | No overage charges; delivery may be slowed |
| WAF web ACL | Not required | **Required**, covered by the plan |
| OpenTofu | Supported | Supported: `aws_pricingplanmanager_subscription` exists in the pinned AWS provider 6.75.0 |

The Free plan can be managed through OpenTofu, so provider support is not the reason. The owner decided on 2026-12-22 to hold off on WAF until its cost is understood, and the plan cannot be used without a web ACL. The web ACL must exist before the subscription, so a failed or cancelled subscription would leave it billed at pay-as-you-go WAF rates.

What a web ACL costs outside a plan ([AWS WAF pricing](https://aws.amazon.com/waf/pricing/)):

| Period | Fixed per month | Per million requests |
| --- | --- | --- |
| Through 2027-01-31 | USD 5 per web ACL plus USD 1 per rule or managed rule group | USD 0.60 |
| From 2027-02-01 | About USD 7.30 per protected distribution (USD 0.01 per hour), rules included | USD 0.60 |

**Accepted risk:** with pay-as-you-go and no WAF there is no rate limit and no spending cap. Heavy or abusive traffic beyond the free allowances is billed. A budget alert gives notice but stops nothing. To stop delivery, disable the distribution.
