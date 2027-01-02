# Security and IAM review (#38)

Done on 2026-12-31 by a coding agent, from the code and OpenTofu on `main` at commit `287e2ce`. It is not an independent audit (#168 was the adversarial review), and **nothing was run against AWS or the deployed app**. "Code" below means read or tested in the repository; what the live account does is for the [owner's checks](#for-the-owner-to-check-live).

The repository is public. Anything exploitable and not yet fixed is left out of this page and reported to the owner privately, so this page is not a statement that nothing else was found.

## Second pass: features added since (2027-01-01)

Read on `main` at commit `887a1a6`, again without running anything against AWS or the deployed app. The sections below it are the first pass, brought up to date where they changed.

| Added | What was found in code |
| --- | --- |
| Export (#62) | Built in the browser from the routes the user already reads through; no new route, grant or stored copy. In Markdown, everything a conversation holds is inside code, so a viewer renders no link, image or HTML from it; hidden characters are written out. The file is not encrypted, and the screen says so |
| Titles and rename (#56) | A title request takes the same budget, chat cap and usage record as a reply; the server picks the model and cuts the input. A title is sealed with the user's key, and rename works only under the caller's own `sub` |
| Projects and moving a chat (#284, #297) | Same role, table and key as other saved data. A chat sends only a project ID; the server reads the text from the caller's own signed record. A chat cannot be moved into another user's project |
| Custom instructions (#285, #298) | One signed, encrypted record for each user; the text never comes from the chat request; not read while web search is on |
| Deploy script and authorizer (#176, #269, #312) | No secret in the notice or on a command line; the deploy still stops if invocation logging is on or cannot be checked. One `aws apigateway update-authorizer` call runs in an apply that creates an authorizer |
| Hosted zone in the CloudFront plan (#310) | Off by default; no new grant |

No IAM or KMS grant changed since the first pass.

Hardening added with #6, deployed on 2027-01-02 (version 0.61.2) and not checked live: a title request is refused for a blocked site like a chat message; the site adds `Permissions-Policy` and `Cross-Origin-Opener-Policy`; and preflight and error answers from API Gateway add the same HSTS and `nosniff` headers as the functions.

## Changed by the first pass

The two APIs set no security policy, so AWS's default accepted TLS 1.0 and later (#218). `infra/dev/api.tf` now requires TLS 1.2 or later with forward secrecy. It costs nothing extra. **Deployed on 2026-12-31.** Checked live that day, after this review was written: TLS 1.2 works and a TLS 1.1 connection is refused ([#218](https://github.com/jc9-duck/conceptchat/issues/218)).

The plan should show each REST API **updated in place**, with the same ID and so the same `execute-api` address. AWS says a change to [`SecurityPolicy` or `EndpointAccessMode`](https://docs.aws.amazon.com/AWSCloudFormation/latest/TemplateReference/aws-resource-apigateway-restapi.html) needs no interruption, and [an API can still be invoked while its policy updates](https://docs.aws.amazon.com/apigateway/latest/developerguide/apigateway-security-policies.html), which takes about 15 minutes. The AWS provider version used here (6.75.0) [changes both with `UpdateRestApi`](https://github.com/hashicorp/terraform-provider-aws/blob/v6.75.0/internal/service/apigateway/rest_api.go) and does not force a replacement. A new API deployment is expected too, because `api.tf` changed.

## Changed by the second pass

Answers from the functions now carry `Strict-Transport-Security` and `X-Content-Type-Options: nosniff`. Preflight and error answers that API Gateway writes itself did not (added later, see above). A test was added that one user cannot rename another's conversation. **Deployed on 2027-01-01 (version 0.59.1); not checked live.**

## IAM and KMS

Each row is what the OpenTofu grants. "Own logs" means `logs:CreateLogStream` and `logs:PutLogEvents` on one log group.

| Principal | May do |
| --- | --- |
| `/health`, `/me`, saved-conversations, pre-sign-up and pre-token functions | Own logs |
| Model list function | Own logs; `GetItem` on the model list and budget tables |
| Chat function | Own logs; stream from the approved model families; `GetItem` on the model list; `UpdateItem` on the count, budget and usage record tables (none on the last in `strict` mode); invoke the one Gateway, if tools or search are on |
| Model check | Own logs; stream from the same families; `bedrock:ListFoundationModels` (`*`, AWS offers no narrower resource); `GetItem` and `PutItem` on the model list |
| Its schedule | Invoke the model check; trusted only for this account's default schedule group |
| Gateway role | Nothing, or `InvokeWebSearch` on AWS's search tool; trusted only for this account and Gateway name |
| Signed-in user's role | S3 and DynamoDB under the token's own `sub` only; trusted only for this app's ID tokens from mapped users, or tagged with an invited slot (#234, added after this review) |
| Each user's KMS key | The account may administer it but not use it; only the role above, with the owner's `sub` (or, for an unpinned invited slot, its session tag, #234) may encrypt and decrypt |
| API Gateway logging role | AWS's managed policy, for every API in the account and Region (AWS requires one account-wide role) |

**With `model_role_arn` set (#334, temporary, added after this review):** the chat function and model check may also `sts:AssumeRole` that one role, in [another account](../infra/model-account/README.md). The role may only stream from the same model families, with the same names denied, and trusts only those two roles of the app account. Their own Bedrock permission stays, unused. With it blank nothing is added. Whether the other account logs or retains prompts is not checked by any code.

Functions are invoked only by their own API routes, user pool or schedule. No IAM users or access keys are created.

**Broader than the minimum, and left so:**

| Grant | Why it stays | Tracked |
| --- | --- | --- |
| The chat function can update any user's budget and usage items | It serves every user, so IAM cannot narrow it to one | [Threat model](threat-model.md#chat-and-its-caps-denial-of-wallet) |
| Chat and the check may call any model of an approved family, not only the offered ones; excluded name parts are denied | Models are discovered, not listed, and IAM cannot express price. Accepted by the owner | [Threat model](threat-model.md#chat-and-its-caps-denial-of-wallet) |
| The chat role may call every tool behind the Gateway | IAM cannot allow one tool and not another | #197 |
| With a user's ID token, the chat function could ask for that user's full data role; the narrowing for memory is in its code | Needs a design change | #210 |
| The user's role also has `s3:GetObject` (the app reads by version) and `kms:DescribeKey` | Own data only; removing them would mean testing saved data again | |
| An account administrator can change key, bucket and trust policies | True of one account with one owner | [Threat model](threat-model.md#what-the-two-keys-do-and-do-not-show) |

## Browser, edge and logs

| Area | Found in code |
| --- | --- |
| CORS | One exact origin for each API, set by OpenTofu; the request's `Origin` is never read; no credentials mode. The `localhost` API and sign-in callbacks are public and live, for development |
| CSP and headers | Scripts, styles and connections limited to the site, the sign-in domain and the API; images also from `data:` and Google's avatar host; no framing, plugins or inline script. CloudFront error responses (400 and above) carry the managed headers, which have no CSP. Function, preflight and API Gateway error responses add `nosniff` and HSTS; the site also sets `Permissions-Policy` and `Cross-Origin-Opener-Policy` |
| Browser storage | Refresh token and one sign-in's `state`, `nonce` and verifier in `sessionStorage`; theme, "don't show the welcome" and a closed side menu in `localStorage`; access and ID tokens in memory; the app sets no cookie |
| Logging | API access logs hold no address, header, query or body; execution logging and data tracing are off; functions log fixed codes; 14 days. The firewall keeps a short sample of site requests |
| Public exposure | The site (private S3 bucket behind CloudFront), the sign-in domain, and the two APIs, where only `/health` and preflight need no token. All three S3 buckets block public access. No Lambda function URLs. The Gateway requires IAM |

## Cross-user and injection tests

All passed on the second pass's branch: API 624, web 286, infrastructure 34, with lint, type checks, builds, `tofu fmt -check` and `tofu validate`. `npm audit` reported no known vulnerabilities in either package.

| Case | Test files |
| --- | --- |
| Another user's ID or token, for saved conversations, renaming, memories, custom instructions, projects, moving a chat and tool approvals | `conversations.test.ts`, `memory.test.ts`, `custom-instructions.test.ts`, `projects.test.ts`, `chat.test.ts`, `tool-loop.test.ts` |
| Exported Markdown renders nothing from a conversation | `export.test.tsx` |
| Instructions planted in tool or search results run nothing without approval; altered or forged approvals are refused | `tool-loop.test.ts`, `web-search.test.ts`, `chat.test.ts` |
| Model output cannot add HTML, images or unsafe links | `polish.test.tsx`, `avatar.test.tsx`, `tools.test.tsx`, `search.test.tsx` |
| Only listed, verified Google accounts are created | `tests/infra/pre-sign-up.test.mjs` |

These use simulated AWS: they show what the code asks for, not what AWS enforces. **Two real users have still not been tried (#145).**

## Infrastructure and secret scans

Trivy 0.69.1, Checkov 3.2.440 and gitleaks 8.30.0 (whole history: no leaks), run by hand, and again on the second pass with no new kind of finding; CI scanning came later ([below](#scans-in-ci-6)). `infra/dev` must be scanned with placeholder values that set `enable_cognito`, `tools_enabled` and `web_search_enabled` to `true` (`trivy config --tf-vars`, `checkov --var-file`): with the defaults, both tools silently skip sign-in, saved data and most of the backend. One Trivy CloudFront rule was skipped as too new for this version. Dependency audit warnings were cleared separately (#279).

No finding was changed. All are accepted:

| Finding | Why |
| --- | --- |
| No customer-managed key for the state and site buckets, tables, log groups, function settings or schedule (AWS-0132, 0017, 0025, CKV_AWS_119, 158, 173, 297) | Each key is a fixed monthly cost. AWS encrypts these at rest with its own keys. Anyone allowed to read the settings or state can read the signing keys ([threat model](threat-model.md#deployment-and-development)) |
| The saved-conversations bucket defaults to AES256 (AWS-0132) | A backstop only: its policy refuses any write not encrypted with the owner's own KMS key |
| Alarm topic not encrypted (AWS-0095, CKV_AWS_26) | Alarms and deployment notices hold no user data, and CloudWatch cannot publish to a topic that uses AWS's managed SNS key, so it would take a paid key |
| No point-in-time recovery on any table (AWS-0024, CKV_AWS_28) | Deliberate for saved data and usage records, so that a delete is final; the others are not backed up either ([data kept](data-kept.md)) |
| Site bucket not versioned (AWS-0090) | Rebuilt from the repository on each deploy |
| No reserved concurrency on functions (CKV_AWS_115) | It takes from the account's shared pool; chat's can be set with `chat_reserved_concurrency` |
| Logs kept 14 days, not a year (CKV_AWS_338) | Deliberate: keep little |
| No S3 or CloudFront access logs, and no X-Ray (AWS-0089, 0066, 0003, CKV_AWS_50, 73, 86) | More stored data and cost. The trade-off: after an incident there is no per-request record of the site or the buckets |
| No VPC, dead-letter queue or code signing for functions (CKV_AWS_116, 117, 272) | A VPC needs paid networking; calls are synchronous or deliberately not retried; deploys are from the owner's computer |
| No API caching (AWS-0190, CKV_AWS_120, 225) | Billed by the hour, and answers are per user |
| No Log4j firewall rule, origin failover or geographic limit (CKV_AWS_192, 310, 374) | Static files and no Java; one Region by design |
| No create-before-destroy on the REST APIs (CKV_AWS_237) | A replacement would change the address either way |
| Everything in `infra/tag-test` (AWS-0065, CKV_AWS_7 and the same rules as above) | A temporary test stack, not deployed by `deploy.sh` |

## Scans in CI (#6)

Added on 2027-01-01. Each runs on pull requests to `main`, on `main`, and weekly.

| Check | Fails on |
| --- | --- |
| `secret-scan`: Gitleaks 8.30.1 | A recognised secret anywhere in the history |
| `codeql (javascript-typescript)` and `codeql (actions)` | Any result of CodeQL's default queries |
| `npm-audit` | A known advisory, of any severity, in `src/web` or `src/api` |
| `dependency-review` (pull requests only) | A pull request that adds a vulnerable dependency. **Skipped with a warning while the repository's dependency graph is off**, as it was on 2027-01-01 |
| `iac-scan`: Checkov 3.2.440 on `infra/` | A failed check that is not in [`infra/.checkov.baseline`](../infra/.checkov.baseline) |

The baseline names each accepted check on each resource, so the same finding on a new resource fails. It is scanned with [made-up values](../.github/security/scan-placeholders.tfvars) that turn the optional parts on. The table above gives the reasons; these are the findings it did not cover, all in code that the owner applies by hand:

| Finding | Why accepted |
| --- | --- |
| The pipeline's CloudTrail trail and its bucket: no customer-managed key, no SNS topic (CKV_AWS_35, 252) | The key is a fixed monthly cost. Refusals and uses of the deploy roles already send email |
| No rule to abort unfinished uploads on the state and trail buckets (CKV_AWS_300) | Only the account's own services and owner write to them. Worth adding with the next change to those files |
| False positives on the saved-conversations and trail buckets: no public access block, versioning or lifecycle rule (CKV2_AWS_6, CKV_AWS_21, CKV2_AWS_61) | Checkov does not follow resources made with `count`. The public access blocks and lifecycle rules exist, and the conversations bucket is versioned. The trail bucket is not versioned: its logs expire after 90 days |
| No lifecycle rule on the site, state and test buckets; no event notifications, access logging, cross-region replication or default KMS key on any bucket (CKV2_AWS_61, 62, CKV_AWS_18, 144, 145) | Nothing on those three needs expiring that a rule would not also risk; the rest is more cost or data, as above. Each user's saved objects must use their own KMS key by bucket policy |
| No request validation on API methods (CKV2_AWS_53) | The functions validate every request, with tests |
| No firewall, client certificate or execution logging on the APIs (CKV2_AWS_29, 51, 4) | A firewall is a fixed cost; the back ends are Lambda functions, which take no client certificate; execution logs can hold request data |
| No firewall logging, and no Log4j rule (CKV2_AWS_31, 47) | Cost and more stored data; static files and no Java |
| The CloudTrail trail does not also send to CloudWatch Logs (CKV2_AWS_10) | More stored data and cost |

Gitleaks and Checkov versions are raised by hand. Trivy is not run in CI: it skipped the API functions, which Checkov reads.

## For the owner to check live

- [ ] **TLS (#218).** Before deploying, run `curl --tlsv1.1 --tls-max 1.1 "$(tofu -chdir=infra/dev output -raw api_url)/health"` and note the result. The plan must show both REST APIs **updated in place**, not replaced; stop if it says replaced. About 15 minutes after the deploy, the same command must fail, plain `curl` must still answer, and a chat from the site must work. If the command failed before the deploy too, your `curl` cannot offer TLS 1.1: check with another client. **Recorded on #218:** TLS 1.2 works and TLS 1.1 is refused. The other steps here are not recorded.
- [ ] **Drift.** A `tofu plan` after the deploy shows no changes, so the live roles and policies match this review.
- [ ] **Headers.** `curl -sI` on the site shows the CSP, and the browser console shows no violation while signing in and chatting.
- [ ] Two real users (#145) and the checks in #178, including that the second user cannot see the first one's projects or custom instructions.
- [ ] **API headers.** After the next deploy, `curl -sI "$(tofu -chdir=infra/dev output -raw api_url)/health"` shows `strict-transport-security` and `x-content-type-options`, and a chat still works.
- [ ] **Authorizer cache.** `aws apigateway get-authorizers` for each REST API shows `authorizerResultTtlInSeconds` of 0.
- [x] Bedrock account settings (#176), read on 2026-12-31 at the owner's request: no invocation logging and retention mode `inherit` in `us-east-1`, `us-east-2` and `us-west-2`. Other Regions were not checked. `deploy.sh` now checks logging on each deploy. On 2026-12-31 the owner had it set to `none` for their account in `us-east-1`; 25 models in the app's families each answered a one-line test call there afterwards.
