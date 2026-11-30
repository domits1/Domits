# fix: create Stripe connected accounts in host country

Pull request: #4088
Issue: N/A
Reviewed commit: 942c195
Result: no blocking findings

## Findings

No blocking findings.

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
| Stripe platform is not approved to create connected accounts in the host's country | Stripe rejects account creation; platform approval remains an operational prerequisite | Not verifiable in repository tests |

## Not in scope

- The country value must represent the account holder's residence or the business's legal establishment, not merely the location of a rental property. Operations/product should ensure the company profile captures that meaning.
- Passing a country does not grant cross-border Connect permissions. Stripe must allow the platform to create connected accounts in that country. In particular, verify Netherlands-platform to Thailand-account support before testing the first Thai host.
- This change does not alter existing connected accounts; Stripe account country is effectively fixed at creation for this Express onboarding flow.
- No AWS configuration, Stripe platform settings, or live connected accounts were changed during this code review.

## References

- [Stripe Accounts API — Create an account](https://docs.stripe.com/api/accounts/create): `country` is an ISO 3166-1 alpha-2 code and identifies the account holder's residence or the business's legal establishment.
- [Stripe cross-border payouts](https://docs.stripe.com/connect/cross-border-payouts): availability depends on the platform's approval and country configuration.
