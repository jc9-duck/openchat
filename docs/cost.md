# Cost inventory

What OpenChat is expected to be charged for. **No OpenChat AWS resources have been deployed**, so nothing here is a measured cost. It lists cost drivers from the approved plan; check the linked AWS pricing pages for current rates and free-tier terms. Update it in the same PR as any change that adds a cost driver.

## Inventory

| Item | Charged for | Fixed or usage | Planned control |
| --- | --- | --- | --- |
| [KMS customer-managed keys](https://aws.amazon.com/kms/pricing/) | Each key per month (USD 1 as of December 2026; first and second rotations each add USD 1) | **Fixed** | Two demo keys only. Keys scheduled for deletion are not charged |
| [KMS requests](https://aws.amazon.com/kms/pricing/) | Encrypt, decrypt, and data-key API calls | Usage | Bounded by two users |
| [Bedrock tokens](https://aws.amazon.com/bedrock/pricing/) | Input and output tokens, by model | Usage | On-demand only, one model, bounded context and output length |
| [CloudFront](https://aws.amazon.com/cloudfront/pricing/) | Requests and data transfer out | Usage (see flat-rate plans below) | Cache hashed static assets, compression |
| [S3](https://aws.amazon.com/s3/pricing/) | Storage and requests (site assets, message bodies, OpenTofu state) | Usage | Lifecycle rules for old object versions |
| [DynamoDB on-demand](https://aws.amazon.com/dynamodb/pricing/) | Read and write requests, storage | Usage | On-demand capacity, no provisioned throughput |
| [CloudWatch Logs](https://aws.amazon.com/cloudwatch/pricing/) | Log ingestion and retention | Usage | Explicit retention period on every log group; no prompt or completion logging |
| [Route 53](https://aws.amazon.com/route53/pricing/) | DNS queries. Alias queries to CloudFront are not charged. The existing `jeffcooper.dev` hosted zone already has its own monthly charge | Usage | Reuse the zone; alias records; no new zone or domain |
| [AWS WAF](https://aws.amazon.com/waf/pricing/) | Web ACL, rules, and requests | **Fixed** plus usage | **Not enabled.** Only if a later scoped issue adds it |
| Any always-on resource (NAT gateway, EC2, containers, load balancer, provisioned concurrency) | Hourly, even when idle | **Fixed** | **Avoid.** Needs an explicit, reviewed decision |

API Gateway and Lambda, also in the target design, are usage-based and will be added to the table with their resources.

CloudFront also offers [flat-rate pricing plans](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/flat-rate-pricing-plan.html) that bundle other services. F-12 should compare them with pay-as-you-go before choosing; no choice is made here.

## Budgets are not a spending cap

[AWS Budgets](https://docs.aws.amazon.com/cost-management/latest/userguide/budgets-managing-costs.html) alerts are informational. They **do not stop or cap spending**, and billing data lags actual usage. Limiting spend needs application limits, service quotas, and someone acting on the alert.

## Future public URL (F-12, not provisioned)

The application is planned for <https://openchat.jeffcooper.dev>. That address is not live. F-12 will:

- Reuse the existing Route 53 hosted zone `jeffcooper.dev`. No domain registration and no second hosted zone.
- Request a public ACM certificate in `us-east-1` for CloudFront, validated by DNS in that zone. Non-exportable ACM public certificates have no charge.
- Serve a private S3 origin through CloudFront.
- Create Route 53 alias A and AAAA records pointing to the CloudFront distribution.
- Keep the hosted zone ID and other environment-specific values out of Git, supplied through ignored local tfvars or variables.
