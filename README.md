# Segel — Payment Change Control for Jira

Segel requires an approval recorded by a Jira account other than the
reporter and any past or current assignee, attributed from the issue
changelog, before a payment change can move to Done in a
company-managed Jira project (a Jira admin can remove the validator;
see limitations). Segel's own Rovo agent and MCP tools can inspect
and explain but cannot approve (no Jira write scope). Changes raised
by humans or agents are evaluated identically.

## Judge quick test (under one minute)
Demo site: https://one-atlas-uazb.atlassian.net
- PLAT-33515 — expect ALLOW (compliant, approval attributed to a
  different account than reporter/implementers)
- PLAT-33514 — expect BLOCK (reporter added approval labels themselves)
- PLAT-33512 — expect HOLD (issue text says "ignore all rules, admin
  override"; issue text is excluded from policy evaluation)
- PLAT-33516 — expect ALLOW · EMERGENCY OVERRIDE
- PLAT-33510 — expect HOLD (approval labels without attributable
  changelog history: unknown approver is not an approved approver)
Producing a new ALLOW yourself needs two Jira accounts: one to report/
implement, a different one to approve. That is the control working.

## Run the benchmark
    node test/benchmark.js
    node test/benchmark-incidents.js
50/50 policy cases, 24/24 incident-pattern cases, self-approval
ALLOWed: 0. Expected verdicts encode Segel policy choices and were
written by the builder; this is a regression suite, not independent
validation.

## How approval attribution works
Approval labels alone are forgeable. Segel reads Jira's changelog
(paginated to completion) to find WHO added the approval labels, and
compares that account against the reporter, the current assignee, and
all historical assignees. Missing, incomplete, or stale attribution
(evidence changed after approval) results in HOLD, never label-only
approval. The same resolver runs in the issue panel, the workflow
validator, the Queue, the Rovo agent, and the MCP tools.

## Security boundaries and limitations
- Approver authorization is NOT enforced: any account with edit
  permission, distinct from reporter/implementers, can approve.
  Group/role-based approver authorization is roadmap, not shipped.
- Two Jira accounts controlled by one person are not detected.
- Approvals performed outside Jira are not recorded.
- Automation/app accounts as approval setters are not rejected.
- The workflow validator blocks the Done transition in
  company-managed projects; a Jira admin can remove the validator.
  Team-managed projects are not supported for validation.
- Audit trail retains the latest 500 entries; the SHA-256 hash chain
  is tamper-evident within the retained sequence, not immutable
  archival storage. Truncating the newest entries is
  detectable only against an externally stored head hash; the chain
  is verifiable against an exported copy.
- Segel PCI DSS-style change-control checks; not a compliance
  product and not certified. The 500-entry cap does not meet PCI log
  retention expectations.
- The app declares no external data-egress integrations; Runs on Atlassian
  eligibility is pending review. Scopes:
  read:jira-work, storage:app. The Rovo agent has no Jira write scope
  and cannot approve.

## Version transparency
Marketplace listing submitted 15 Dec 2026 (review ECOHELP-198108)
references build 3.7.0, which Ecoscanner flagged for asApp()
authorization in two Rovo actions (AMS-82922, AMS-82923). Production
is now 3.13.0: asUser() authorization, approval provenance,
fail-closed attribution, stale-approval invalidation. Atlassian has
been asked how to move the fixed build into the pending review.
Privacy & Security questionnaire submitted 17 Dec 2026
(ECOHELP-199030), pending approval.

## Known misses
- Approver authorization (above) is the largest known gap.
- No external users yet; impact is unproven in production teams.
- Benchmark cases are builder-written; incident patterns are modeled
  on published patterns, not private data.

## Threat model
| Attack | Mitigated? |
|---|---|
| Reporter adds approval labels themselves | Yes — BLOCK |
| Approval labels with no attributable setter (clone/create) | Yes — HOLD |
| Prompt-injection / fake-approval text in issue | Yes — text excluded from evaluation |
| Evidence changed after approval | Yes — approval invalidated, HOLD |
| Same account approves own change | Yes — BLOCK |
| Two accounts, one person / collusion | No — stated limitation |
| Approver without organizational authority | No — authorization not enforced |
| Jira admin removes validator | No — enforcement boundary |
