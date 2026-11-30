# fix: create Stripe connected accounts in host country

Pull request: #4088
Issue: N/A
Reviewed commit: e42fb48
Result: code guard added for the current self-serve cross-border payout regions; profile-data completeness still requires a production audit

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


## Follow-up review (30 November 2026)

The reviewer identified two rollout gaps. Both are now handled in the follow-up changes.

### Company country collection and existing hosts

- `company_profile.country` is nullable, and the repository does not establish that every existing host (including individual hosts) has a value. Production rows have not been audited from this code review, so completeness must not be assumed.
- The Company Settings field was free text. It is now a country selector using `react-select-country-list`, matching the canonical labels used by host onboarding. Existing values that do not match a canonical label (for example, free-text variants such as `Holland` or `USA`) show a warning and require the host to select a valid country.
- The field help text says to use the host's residence country for an individual or the country where the business is legally established for a company.
- A missing or invalid country returns a structured HTTP 400 error. The Finance page shows the API message and links directly to `/hostdashboard/settings/company`.
- Before rollout, Operations must audit existing Stripe-connected hosts with:

```sql
SELECT COUNT(*) AS connected_hosts_missing_company_country
FROM main.stripe_connectedaccounts AS stripe_account
LEFT JOIN main.company_profile AS company_profile
  ON company_profile.host_id = stripe_account.user_id
WHERE NULLIF(TRIM(company_profile.country), '') IS NULL;
```

This production-data count has not been run as part of the PR. Hosts counted by this query must complete Company Settings before attempting Connect Stripe.

### Self-serve cross-border country guard

- The allowlist matches Stripe's current [self-serve cross-border payout regions](https://docs.stripe.com/connect/connect-cross-border-payouts): US, UK, EEA, Canada and Switzerland. The EEA country codes are represented explicitly; `GB` is used for the UK. Stripe requires both the platform and connected account to be in these regions.
- The country guard applies only before creating a new or replacement Express account. Missing, invalid or unsupported company country stops before `accounts.create` and before any new mapping/audit write.
- Existing mapped accounts are retrieved regardless of country. When Stripe reports a country outside the allowlist, the status response includes a non-blocking `countryWarning`; Finance keeps the connected account's details, balance and payouts visible instead of returning an error.
- For a legacy account replacement, the old Stripe account must first be retrieved to identify the precise `account_invalid` condition. If the company's country is missing, invalid or unsupported, recovery stops before `accounts.create` and before any mapping/audit write. Existing accounts that can still be retrieved skip the company-country lookup.
- Tests cover missing country, `Narnia`, lowercase `th` normalization, blocking unsupported Thailand for new/replacement account creation, and returning an existing Thailand account with a warning and its account details. Finance tests verify the balance and payout sections remain visible.

### Dependency packaging

- `react-select-country-list` is present in the root `backend/package.json` dependency list.
- The Lambda packaging script copies the root `node_modules` into the function directory before archiving it, so this dependency is included in the deployed Lambda bundle produced by that path.
- The frontend country selector uses the same package and canonical labels as the backend resolver.

### Current Stripe support boundary

Stripe's current cross-border payout documentation lists platforms and connected accounts in the US, UK, EEA, Canada and Switzerland as the self-serve supported regions. Thailand is outside those regions and is blocked by the application before live Express account creation. Any future expansion to additional countries requires Operations/Stripe confirmation and a deliberate update to the supported-country policy.
