# Website booking requests: requiring the house rules

The server side is in this change; the page side (the box on the quote panel, the fingerprint the pages send) is in `elite-site-house-rules-box`. They can merge in any order, and the setting goes on only after both are on `main`.

The house rules box on the quote panel and on the request page is always required when the listing has house rules, check-in and check-out times included: the page does not send the request before the box is ticked, whatever the setting. The setting only decides whether the server refuses a request without the acceptance, for example one sent by a page from before the box.

`POST /public/sites/{siteId}/bookings` checks a new request when the setting `WEBSITE_BOOKING_REQUESTS_REQUIRE_HOUSE_RULES` is exactly `true` on the Lambda `General-Bookings-CRUD-Bookings-develop` and the quote token says `requiresHouseRules: true`, which the quote route signs when the published listing has house rules the page shows or a check-in or check-out time:

- the body has no `acceptsHouseRules: true`: 422 `house_rules_not_accepted`;
- the token has a `houseRulesFingerprint` and the body's `houseRulesFingerprint` differs or is missing, because the host published other house rules after the page was opened: 422 `house_rules_changed`, which the page shows as "The house rules have changed, please reload the page.".

With the setting on, the server also compares the fingerprint in the token with the one the live quote of the published listing signs, and answers 422 `house_rules_changed` when they differ, also for a quote from before the listing had house rules. A quote token lives 30 minutes, so tokens from before this change are gone long before the setting goes on.

The check runs after the idempotency lookup, so a retry that matches a stored request returns it, also when that request was stored before the setting was on. With no setting, or any other value, every request is taken as before. Quote tokens signed before this change have no `requiresHouseRules` and never ask for it; tokens with `requiresHouseRules` but no fingerprint ask only for the acceptance.

Almost every listing has a check-in or check-out time, so with the setting on almost every request needs the acceptance; the page asks for it on those listings already.

## Why it starts off

The Lambda is shared: a merge to `acceptance` puts the backend live for www at once, while the web app reaches www only with the release from `main`. A live site from before that release has no house rules box and sends no `acceptsHouseRules`, so with the setting on, every request for a listing with house rules would be refused.

## Turning it on

1. Check that this change and `elite-site-house-rules-box` are both released to `main` and live on www: open a published website with one property whose listing has house rules, pick dates, check availability and see the house rules with the box above "Request to book".
2. In the Lambda console, Configuration, Environment variables, add `WEBSITE_BOOKING_REQUESTS_REQUIRE_HOUSE_RULES` with the value `true` and keep the other variables. `aws lambda update-function-configuration --environment` replaces all variables at once, so use the console or pass the full set. New containers read the setting; no deploy is needed, and a deploy (`update-function-code`) keeps it.
3. Check on that website: a request sent with the box ticked is answered 201; the CloudWatch log of the Lambda shows no `house_rules_not_accepted` or `house_rules_changed` for it.

## Turning it off

Remove the variable or set it to `false`. Requests are taken as before; an acceptance that is sent is still stored in `house_rules_accepted_at`.

## Status

Off. Fill in the date it was turned on.
