# Website booking requests: requiring the house rules

`POST /public/sites/{siteId}/bookings` refuses a request with 422 `house_rules_not_accepted` when all three hold:

- the setting `WEBSITE_BOOKING_REQUESTS_REQUIRE_HOUSE_RULES` is exactly `true` on the Lambda `General-Bookings-CRUD-Bookings-develop`;
- the quote token says `requiresHouseRules: true`, which the quote route signs when the published listing has house rules the page shows;
- the body has no `acceptsHouseRules: true`.

With no setting, or any other value, every request is taken as before. Quote tokens signed before this change have no `requiresHouseRules` and never ask for it.

## Why it starts off

The Lambda is shared: a merge to `acceptance` puts the backend live for www at once, while the web app reaches www only with the release from `main`. A live site from before that release has no house rules box and sends no `acceptsHouseRules`, so with the setting on, every request for a listing with house rules would be refused.

## Turning it on

1. Check that the web app with the house rules box is released to `main` and live on www: open a published website with one property whose listing has house rules, pick dates, check availability and see the house rules with the box above "Request to book".
2. In the Lambda console, Configuration, Environment variables, add `WEBSITE_BOOKING_REQUESTS_REQUIRE_HOUSE_RULES` with the value `true` and keep the other variables. `aws lambda update-function-configuration --environment` replaces all variables at once, so use the console or pass the full set. New containers read the setting; no deploy is needed, and a deploy (`update-function-code`) keeps it.
3. Check on that website: a request sent with the box ticked is answered 201; the CloudWatch log of the Lambda shows no `house_rules_not_accepted` for it.

## Turning it off

Remove the variable or set it to `false`. Requests are taken as before; an acceptance that is sent is still stored in `house_rules_accepted_at`.

## Status

Off. Fill in the date it was turned on.
