# fix: create Stripe connected accounts in host country

Pull request: #4088
Issue: N/A
Reviewed commit: e42fb48
Result: no blocking code findings; Thai live onboarding has an external Stripe funds-flow blocker to resolve before release

## Findings

No blocking code findings.

## Review notes

- The payment handler authenticates the host and uses the Cognito `sub` as the `host_id` for the company profile, matching the existing company-profile API and repository.
- `company_profile.country` is the available company-country field. The payment handler reads it only when creating an account; a valid saved Stripe account continues through the existing reuse path without an extra database read.
- Country labels are normalized through the existing `react-select-country-list` dependency, which is already used by backend integration code. Two-letter ISO alpha-2 values are also accepted.
- The Stripe create payload now includes `country` for both new Express accounts and legacy-account replacements. The same mapping is used in each flow.
- Missing or unrecognized company country stops before the Stripe create call or database mapping write. This avoids silently allowing Stripe to default the connected account to the platform country.
- Tests cover Thailand resolving to `TH`, country lookup from the company profile, existing-account reuse, and refusing to create/replace an account when country is absent.

## Failure modes

| Failure mode | Handling | Coverage |
|---|---|---|
| Company profile has no country | Return a clear bad-request message; do not create an account or update a mapping | New-account and legacy-recovery service tests |
| Country label is a known country name | Resolve to uppercase ISO alpha-2 before calling Stripe | Thailand service tests |
| Country is already a valid ISO alpha-2 code | Normalize to uppercase and validate against the country list | Resolver path |
| Existing saved account is valid | Reuse the account without reading country or creating a new account | Existing-account service test |
| Stripe rejects a cross-border account country or funds flow | Surface Stripe's create/booking error; Operations must obtain confirmation/approval or agree an alternative supported flow before Thai live onboarding | Not verifiable in repository tests |

## Not in scope / rollout blocker

- The country value must represent the account holder's residence or the business's legal establishment, not merely the location of a rental property. Operations/product should ensure the company profile captures that meaning.
- **Do not treat this PR as enabling Thai payouts.** Stripe's current [cross-border payouts documentation](https://docs.stripe.com/connect/connect-cross-border-payouts) says self-serve cross-border payouts are available for platforms in the US, UK, EEA, Canada, or Switzerland to connected accounts in those regions, and that self-serve cross-border payouts to countries outside those regions are not supported. Thailand is outside that list.
- The current Domits booking PaymentIntent uses `transfer_data.destination` and `application_fee_amount` (destination charges with an application fee). Stripe's [Thailand Connect guidance](https://support.stripe.com/questions/stripe-thailand-support-for-marketplaces?locale=en-GB) documents additional country-specific limitations, including unsupported direct charges with platform fees from an outside-Thailand platform to a Thai connected account, and unsupported separate charges and transfers. That page does not itself settle whether Domits' exact destination-charge flow is supported.
- Before a Thai host creates a live connected account, Operations must confirm with Stripe whether the Netherlands/EEA platform is permitted to create the account and whether Domits' current destination-charge + application-fee funds flow can pay it. If not, the funds flow or payout product needs a separate design change.
- This change does not alter existing connected accounts; Stripe account country is effectively fixed at creation for this Express onboarding flow.
- No AWS configuration, Stripe platform settings, or live connected accounts were changed during this code review.

## References

- [Stripe Accounts API — Create an account](https://docs.stripe.com/api/accounts/create): `country` is an ISO 3166-1 alpha-2 code and identifies the account holder's residence or the business's legal establishment.
- [Stripe cross-border payouts](https://docs.stripe.com/connect/connect-cross-border-payouts): country and platform eligibility and supported funds flows.
- [Stripe Thailand Connect marketplace guidance](https://support.stripe.com/questions/stripe-thailand-support-for-marketplaces?locale=en-GB): Thailand-specific Connect limitations.
