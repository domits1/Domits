# fix(host-onboarding): send the Connect Channels step to the distribution page (#122)

Pull request: #4234
Issue: #122
Reviewed commit: 948ac2b1e
Result: no blocking findings

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P2 (9/10) | `HostOnboardingHub.jsx`, `HostOnboardingEnterprise.jsx` | The Distribution page is behind the Channex access check (`ChannexInternalRoute`), so a host without that access, which is most hosts, clicked Connect Channels and ended on "Distribution isn't available for this account". Before this change they landed on a working page. | Fixed. A new hook, `useChannelsStepLink`, asks `loadChannexAccess` (the check the menu entry, the route guard and the integrations page use). The step links to `/hostdashboard/distribution` only for a host with access. Everyone else keeps the destination the step had before: the Marketplace in the host wizard, Calendar & Pricing in the enterprise wizard. Until the check answers, and when it fails, the host also gets that destination. `onboardingChannelsLink.test.jsx` checks both wizards for a host with access, without access, a failing check and a check that has not answered yet. |
| P3 (7/10) | `HostOnboardingEnterprise.jsx` | The comment above `STEP_LINKS` said Channels and Pricing point at Calendar & Pricing. | Updated. Pricing still points there, and the comment says Channels goes to Distribution for a host with access. |

## Not in scope

- The Distribution entry in the host dashboard menu is only shown to hosts with Channex access (`internalOnly: "channex"` in `Pages2.js`), and the route itself is guarded by the same check (`ChannexInternalRoute`). This change follows both: the step links to the page only when the host can open it.
- The GoLive wizard (`HostOnboardingGoLive.jsx`) has a channels check but no link, so it is unchanged.
- Making Distribution available to more hosts. That is a separate decision about the allowlist.
