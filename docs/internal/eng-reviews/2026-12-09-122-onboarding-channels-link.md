# fix(host-onboarding): send the Connect Channels step to the distribution page (#122)

Pull request: #
Issue: #122
Reviewed commit: 5fb3e2d2f
Result: no blocking findings

## Findings

No findings. The change is the destination of one step in two wizards: the host wizard (`HostOnboardingHub.jsx`) sent it to the Marketplace and the enterprise wizard (`HostOnboardingEnterprise.jsx`) to Calendar & Pricing; both now go to `/hostdashboard/distribution`, the page the item in #122 asks for. The comment above `STEP_LINKS` no longer says Channels points at Calendar & Pricing. `onboardingChannelsLink.test.jsx` renders both pages and checks the link of the Connect Channels tile.

## Not in scope

- The Distribution entry in the host dashboard menu is only shown to hosts with Channex access (`internalOnly: "channex"` in `Pages2.js`). The step links to the page the issue asks for; whether hosts without that access should see it is a separate decision.
- The GoLive wizard (`HostOnboardingGoLive.jsx`) has a channels check but no link, so it is unchanged.
