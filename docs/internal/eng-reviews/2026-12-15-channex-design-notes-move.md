# docs(channex): move the Channex design notes next to the others

Pull request: #4290
Issue: related to #506 and #3927 (docs cleanup)
Reviewed: the working-tree diff before the commit (self-review: no second reviewer was run)
Result: no blocking findings

The design notes and plans for the connect guide (#506) and the run limits (#3927) were written to a new `docs/superpowers/` folder, the default of a planning tool, instead of where the team keeps Channex designs. This moves them there and removes the folder.

```
docs/superpowers/specs/2026-12-10-distribution-connect-guide-design.md ─▶ channex/channex_connect_guide_design.md
docs/superpowers/plans/2026-12-10-distribution-connect-guide.md        ─▶ channex/channex_connect_guide_plan.md
docs/superpowers/specs/2026-12-14-channex-run-limits-design.md         ─▶ channex/channex_run_limits_design.md
docs/superpowers/plans/2026-12-14-channex-run-limits.md                ─▶ channex/channex_run_limits_plan.md
(channex/ = docs/partner/integrations/channel_manager/channex/)
```

## Decisions

- The plans move with the designs instead of being deleted (Enes).
- Links to the old paths are updated in the two eng-review records; the moved files had no relative links.
- The two designs get a row in the Channex README, which is where readers start.
- The root `EmailNotificationService-source/` folder stays out of this PR (Enes): it is the source of the shared email Lambda, a backend test imports it, and the review-requests README deploys from it. Its owner is asked to move it under `backend/`.

## Findings

| Severity | Where | Finding | Outcome |
|---|---|---|---|
| P3 (9/10) | `docs/partner/integrations/channel_manager/channex/README.md:15` | The Health dashboard row said "not built yet"; it is the Health tab, live since 12 Nov (#3878) | Fixed in this PR (Enes) |

## Not in scope

- Moving `EmailNotificationService-source/`: someone else's live Lambda source, see Decisions.
- `channex_host_self_distribution_design.md` has no README row yet: older gap, not introduced here.

## Tests

Docs only, no code changed; the test suites were not run for this change.
