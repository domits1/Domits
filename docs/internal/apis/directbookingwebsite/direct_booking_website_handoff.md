# Direct Booking Website Handoff

> Naming note: this feature is now named **Direct Booking Website**. Legacy `standalone_*` schema and storage names still appear below where they refer to already deployed tables and payloads.

## Purpose

This document is the practical handoff entry point for the Direct Booking Website feature. It is intended for the next engineer who needs to understand what is already implemented, where the code lives, what is live today, which parts are still forward design, and where future work should start.

This file does not replace the deeper docs. It sits on top of them and points to the right source of truth depending on the task.

## Read this first

If you are picking up this feature for the first time, use this reading order:

1. This handoff document
2. [Direct Booking Website Frontend Status](./direct_booking_website_frontend_status.md)
3. [Direct Booking Website Design Pack](./direct_booking_website_design_pack.md)
4. [ADR - Direct Booking Website V1](./direct_booking_website_adr.md)
5. [Direct Booking Website Implementation Log](./direct_booking_website_implementation_log.md)

Use the implementation log only when you need historical reasoning or want to understand when a specific behavior was introduced.

## Current implementation at a glance

The current foundation is no longer only a research or setup shell. The feature already supports:

- host-side website builder flow
- persisted draft storage per host and property
- dedicated editor page with section-scoped overrides
- internal draft preview route
- separate published live-site lifecycle
- public resolve/render APIs
- fallback-domain based runtime
- public preview and published-site telemetry
- WhatsApp-based public host contact widget
- first-party analytics events
- KPI dashboard for usage, build, preview, live-site, and research-aligned metrics

The current architecture deliberately separates:

- working draft state
- published live-site state
- domain state
- analytics event state

That split is important. Future work should preserve it.

## Feature surfaces

The current Direct Booking Website implementation spans six practical surfaces:

- builder workspace
- saved websites workspace
- draft editor
- internal public preview
- published public runtime
- KPI dashboard

Each surface is implemented in the same feature folder, but they do not all use the same data source or lifecycle state. Keep those boundaries explicit when changing behavior.

## What is live today

### Host-side flows

The host dashboard currently exposes:

- `/hostdashboard/website`
  - website builder workspace
  - listing selection
  - template selection
  - draft creation
  - `My websites` overview
  - permanent deletion with deletion reasons
- `/hostdashboard/website/:propertyId`
  - full editor page for an existing website draft
  - section-scoped overrides
  - preview viewport switching for desktop, tablet, and mobile
  - save draft, publish, unpublish, update live site, and discard-to-published actions
- `/hostdashboard/website/kpis`
  - Direct Booking Website KPI dashboard

### Public and preview routes

The frontend currently contains:

- `/website-preview/:draftId`
  - internal draft preview route
  - uses the saved draft plus enriched property details
  - emits preview LCP telemetry
- `/website-live/:domain`
  - same-origin debug route for published sites
- `/website-live`
  - same-origin published runtime entry
- `/`
  - when the current hostname matches the fallback-domain suffix, the root path renders the published Direct Booking Website runtime instead of the standard homepage
  - published live site uses `standalone_site` plus published overrides, not the draft row

### Backend APIs currently used

The current website foundation routes inside `PropertyHandler` are:

- `POST /property/website/event`
- `POST /property/website/draft`
- `GET /property/website/drafts`
- `GET /property/website/draft`
- `DELETE /property/website/draft`
- `GET /property/website/site`
- `POST /property/website/site/publish`
- `POST /property/website/site/unpublish`
- `GET /property/website/public/resolve`
- `GET /property/website/public/render`
- `GET /property/website/preview` (the logged-in host who owns the draft; answers the listing through the public site view, like the live render)
- `GET /property/website/kpis`

## What is not implemented yet

The current foundation still does **not** include:

- public quote API as a fully delivered guest-facing booking step
- checkout
- payment
- booking creation
- booking confirmation
- custom domains
- multiple fully implemented production templates
- host-scoped KPI isolation in the current dashboard view

These are still later-phase concerns, even when parts of the design pack already describe them.

## Current template status

Templates visible in the chooser:

- Panorama Landing
- Trust Signals
- Experience Journey
- Amenities Spotlight
- Gallery Grid
- Editorial Split
- Booking Focus
- Contact Focus
- Local Guide

Real rendered templates:

- Panorama Landing
- Trust Signals
- Experience Journey

Currently builder-enabled:

- Panorama Landing

The builder offers two plan cards, Essentials and Elite, and both build Panorama Landing. Only the card of the host's plan can be picked: Elite once the plan read (`GET /property/website/rate-plan?view=entitlements`) gives `website.multi_property`, Essentials otherwise. An Essentials host sees a link to the plan page on the Elite card, an Elite host a note on the Essentials card that the plan includes it; while the plan is read, or when it cannot be read, Essentials stays picked and the Elite card offers "Try again". The saved websites list and the editor badge name Panorama Landing after the host's plan (`getWebsiteTemplateLabel` in `websiteTemplates.js`), and "Website" while the plan is read or when it cannot be read; the features stay per host plan, not per site. The builder and the editor read the plan again, without showing it as loading, when the host comes back to the tab, at most once per ten seconds and never while a read runs; a failed read keeps the plan they know. Step 2 says that the plan decides the website type, with the upgrade link for an Essentials host.

No other template is offered. Saved websites on Trust Signals or another real-rendered template keep rendering and keep opening in the editor, named after their template.

Current practical product state:

- Panorama Landing has the deepest editor coverage and is the safest template to build on
- the other implemented templates are real-rendered, but are not currently builder-enabled and do not all have the same depth of section editing as Panorama
- silhouette-only templates should be treated as future work, not production-complete website variants

## Current implementation inventory

### Builder workspace

The builder workspace currently covers:

- host-owned listing selection
- listing summary preview before build
- template chooser
- for an Elite host, a step "Choose your properties" (`WebsiteBuilderPropertiesStep.jsx`, `useWebsiteBuilderSiteProperties.js`): the main property stays first, up to 11 more live listings of the host can be added, removed and moved, and listings that are not live are shown but cannot be added. Before the website is created the listings are read again, and a chosen listing that is no longer live stops the step with its name. The draft is saved with the list in one write, the list made like the editor makes it (`applySitePropertiesEdit`, `upsertWebsiteDraft`), so the server checks it the same way; when that write is refused nothing changes, a draft keeps the list it had, and the reason shows under the preview. Build my website stays off until the plan is read, and the listing, the steps, Refresh preview and Open editor stay locked until the whole build is done
- real preview build workflow
- draft creation and persistence
- `My websites` overview with compact preview cards
- permanent delete flow with reason capture

Important current product reality:

- only Panorama Landing is builder-enabled
- the rest of the visible templates are product placeholders for later iteration

### Draft editor

The editor currently covers:

- section-scoped sidebar editing instead of one flat form
- collapsible editor sections
- preview-to-editor targeting
- image picker dialog for hero, residence, and gallery slot selection
- icon picker support for configurable amenities and template-specific icon areas
- desktop, tablet, and mobile preview switching
- internal working draft save
- live-site publish and unpublish actions
- update-live-site action
- discard back to published draft snapshot

Panorama Landing currently has the deepest implementation coverage. That is the template future work should use as the reference path.

### Internal public preview

The internal preview route currently:

- opens only for the logged-in host who owns the draft; anyone else gets a login message or not found
- loads a saved draft by `draftId`, with the listing through the public site view and the host block of the live site
- enriches property details before rendering
- uses the shared template rendering layer
- subscribes to preview refresh events so an already-open preview can update after editor changes
- records preview-side LCP telemetry

### Published public runtime

The published public runtime currently:

- resolves the site by domain or by debug-route site context
- loads published site state separately from the draft
- renders from published snapshot data plus published overrides
- supports same-origin debug rendering through `/website-live/:domain`
- supports hostname-based runtime rendering on the fallback domain
- subscribes to live-site update messages so an already-open live site can refresh after editor updates
- records live-site LCP telemetry

### Public host contact

The public website currently includes a WhatsApp-based host contact widget when the host has a usable WhatsApp integration. That widget:

- is driven by shared host contact enrichment
- can be shown or hidden through visibility controls (`visibility.chatWidget`, on unless the host turns it off)
- when the host turns it off, the public render sends an empty `host.whatsapp` block (no number) and the quote panel shows no WhatsApp link
- is best-effort presentation only and not a public chat platform

### Availability surface

The current website availability experience is read-only. It currently supports:

- imported external blocked dates
- accepted booking date keys
- PMS unavailable override dates
- iCal-related sync context where available
- month-to-month navigation inside the website availability surface

It does **not** yet support direct booking checkout or a finished quote/booking flow.

## KPI dashboard and implemented KPIs

The KPI dashboard lives at:

- `/hostdashboard/website/kpis`

Current implementation note:

- the dashboard is currently platform-wide across Domits, not host-scoped

### Dashboard tabs

The page currently contains these tabs:

- `Overview`
- `Performance`
- `Research`
- `Deletion reasons`

### Overview tab

The overview tab is currently grouped into these sections:

- `Usage in practice`
  - Website drafts created
  - Active website drafts
  - Draft saves
- `Builder and preview funnel`
  - Build attempts started
  - Successful website builds
  - Time to first preview p95
  - Build success rate
  - Build failure rate
  - Build abandonment rate
- `Live-site activity`
  - Unique live sites opened
  - Live site opens
  - Live site updates
  - Deleted websites

### Performance tab

The performance tab currently exposes:

- `site_lcp_p75`
  - mobile
  - tablet
  - desktop

Important implementation detail:

- this combines earlier preview-route telemetry and current live-site telemetry into one viewport-specific history

### Research tab

The research tab currently includes these KPI entries:

- `time_to_publish_p95`
- `cost_per_active_site_per_month`
- `fallback_subdomain_availability`
- `booking_api_error_rate`
- `quote_to_charge_mismatch_rate`
- `booking_funnel_completion_rate`
- `custom_domain_setup_success_rate`

Current implementation status of those entries:

- fully or practically instrumented:
  - `time_to_publish_p95`
  - `cost_per_active_site_per_month`
  - `fallback_subdomain_availability`
- proxy metric:
  - `quote_to_charge_mismatch_rate`
- not fully instrumented yet:
  - `booking_api_error_rate`
  - `booking_funnel_completion_rate`
  - `custom_domain_setup_success_rate`

Important implementation notes:

- `fallback_subdomain_availability` is a configuration/runtime-state availability metric, not synthetic uptime
- `quote_to_charge_mismatch_rate` is currently a proxy based on published room-rate snapshot versus current PMS base room rate, not a full quote-to-payment correctness chain

### Deletion reasons tab

The deletion reasons tab shows the current breakdown of website draft removals using the configured delete-reason list plus any additional persisted reasons already present in event storage.

## Analytics and event tracking

Current analytics and event coverage includes:

- `WEBSITE_BUILD_FLOW_STARTED`
- `WEBSITE_BUILD_STARTED`
- `WEBSITE_PREVIEW_READY`
- `WEBSITE_BUILD_SUCCEEDED`
- `WEBSITE_BUILD_FAILED`
- `WEBSITE_BUILD_FLOW_ABANDONED`
- `SITE_LCP_RECORDED`
- `LIVE_SITE_UPDATED`
- `PUBLIC_PREVIEW_OPENED`
- `PUBLIC_SITE_OPENED`

Important event split:

- host-side builder and editor events go through authenticated host event recording
- public preview and live-site telemetry is best-effort and uses the public event path without assuming host auth

## Source-of-truth file map

### Frontend feature root

Main frontend feature folder:

- `frontend/web/src/features/hostdashboard/website`

Start here for the main surfaces:

- `WebsiteBuilderPage.js`
- `WebsiteEditorPage.js`
- `WebsitePublicPreviewPage.jsx`
- `WebsitePublicSitePage.jsx`
- `websiteTemplates.js`

Shared render and model layer:

- `rendering/buildWebsiteTemplateModel.js`
- `rendering/templateRegistry.js`
- `rendering/WebsiteTemplatePreview.jsx`
- `rendering/WebsiteTemplatePreview.module.scss`
- `rendering/templates/PanoramaLandingTemplate.jsx`
- `rendering/templates/TrustSignalsTemplate.jsx`
- `rendering/templates/ExperienceJourneyTemplate.jsx`
- `rendering/templates/templateSharedSections.jsx`
- `rendering/websiteDraftContentOverrides.js`
- `rendering/websiteDraftThemeOverrides.js`
- `rendering/websiteImageSlotUtils.js`

Editor-specific structure:

- `editor/WebsiteEditorSidebar.jsx`
- `editor/WebsiteEditorPageSupport.jsx`
- `editor/hooks/useWebsiteEditorTargeting.js`
- `editor/sections/*`
- `editor/fields/*`
- `websiteEditorConfig.js`

Frontend service layer:

- `services/websiteDraftService.js`
- `services/websiteSiteService.js`
- `services/websitePublicPreviewService.js`
- `services/websitePublicSiteService.js`
- `services/websitePreviewWorkflow.js`
- `services/websitePropertyService.js`
- `services/websiteHostMessagingService.js`
- `services/websitePreviewSync.js`

Analytics and KPI frontend:

- `analytics/*`
- `kpis/WebsiteKpiDashboardPage.js`
- `kpis/websiteKpiConfig.js`
- `kpis/websiteKpiFields.js`
- `kpis/services/websiteKpiService.js`

### Backend feature root

Current backend ownership is centered in:

- `backend/functions/PropertyHandler`

Main entry points:

- `index.js`
- `controller/propertyController.js`

Website-specific repositories:

- `data/repository/directBookingWebsiteDraftRepository.js`
- `data/repository/directBookingWebsiteSiteRepository.js`
- `data/repository/directBookingWebsiteDomainRepository.js`
- `data/repository/directBookingWebsiteEventRepository.js`

Routing and env helper:

- `util/directBookingWebsiteRouting.js`

## Data ownership and persistence

The current storage split is the key foundation decision:

- `main.standalone_site_draft`
  - working draft state used by the builder and editor
- `main.standalone_site`
  - published live-site snapshot and lifecycle state
- `main.standalone_site_domain`
  - fallback-domain and later custom-domain state
- `main.standalone_site_event`
  - analytics and KPI event storage

Important rules:

- `Save changes` updates the draft
- `Update live site` pushes the current draft into published live state
- `Publish` creates or updates the published standalone site lifecycle
- `Unpublish` affects live availability, not the host's working draft
- a publish the server refuses (any 4xx, or a login that cannot be refreshed) is shown as failed with the API message; only after a 5xx, a dropped connection or an answer that cannot be read does `publishWebsiteSite(propertyId, { draftSavedAt })` read the site again, and it counts the publish as done only when the site's `publishedAt` is at or after the `updatedAt` of the draft saved for that publish (both server times)
- `main.standalone_site_event` owns the KPI and event layer for builder, preview, live-site, and research metrics

Do not collapse draft state and published state back into one model.

## Site page settings and the Elite plan

Elite websites can have more than one page. The page settings live in the content overrides under one key, `sitePages`, in the draft (`contentOverrides`, `publishedContentOverrides`) and in the published site (`publishedContentOverrides`). No migration is needed.

- Saving a draft accepts the key like any other override and never reads the plan. A host whose Elite has ended can still save, and his settings stay in the draft.
- `siteProperties` (the properties of an Elite website, `business/service/websiteSiteProperties.js`): saving cleans the whole list (at most 12, main property included, one-segment lowercase slugs, no id or slug twice, else 400) and checks existence and owner only of the properties that the host's stored draft does not hold yet in `contentOverrides` or `publishedContentOverrides` (400 "siteProperties lists a property that does not exist.", 403). A stored property is kept without that check, so a host whose listing was deleted or moved, or whose Elite has ended, can still save. Publishing checks every listed property.
- `GET /property/website/public/render` and `GET /property/website/preview` serve the key only when the site's own host has the `website.unlimited_pages` entitlement. For every other host the key is removed from the response and everything else is unchanged.
- The check runs only when the key is present. Overrides without `sitePages` are returned as they are and no plan is read, so existing sites answer exactly as before.
- The host comes from the site or draft row, never from the request.
- The plan is read with `getCurrentEntitlements` in `directBookingWebsiteRatePlanService.js`, which never writes: no current row, or a row whose end date has passed, reads as Essentials.
- A failed plan read, or one that does not answer within 3 seconds (`WEBSITE_PLAN_READ_TIMEOUT_MS`), drops the key and logs a `[WebsitePageSettings]` line. The guest still gets the site with status 200.
- When Elite ends, the next request no longer serves the key.

`GET /property/website/rate-plan?view=entitlements` answers `{ plan, entitlements, effectiveUntil }` for the host in the token, read only. An Elite plan without a Stripe subscription or an end date reads like any other Elite plan. Without `view=entitlements` the route answers the full plan as before, including the Essentials row it creates for a new host.

Code: `business/service/websiteElitePageSettings.js` and `getCurrentEntitlements`. The static page worker does not apply the check yet; its renderer ignores `sitePages`.

Property paths (web): when the render answer has `siteProperties`, `/properties/<slug>`, `/properties/<slug>/photos` and `/properties/<slug>/request` open that property on the host's domain and in the live view (`rendering/websiteSiteProperties.js`, pages per kind in `SITE_PROPERTY_PAGES`, `rendering/WebsiteSitePropertyPage.jsx`). An unknown slug shows the not found page. The list in the content overrides is never read. Without the list nothing changes, except one background render request in the live view on a property path.

Home page of an Elite website (web): with a served `siteProperties` list, `/` shows all properties (`rendering/templates/elite/EliteSitePropertiesHome.jsx`), one card per property from its snapshot (photo, title, city and country, guests, bedrooms, no price), a location filter for more than one city, and, when the site's quote panel is on, a date search that sends one `POST /property/website/public/quote` with `propertyIds` of all served ids (`requestPublicWebsiteQuotes`). Answers are read by `propertyId`: free with the total and a link to `/properties/<slug>?checkIn=YYYY-MM-DD&checkOut=YYYY-MM-DD&guests=N` (after the live view's `?siteId=`), not free with a reason, or a price that could not be loaded with Try again; `property_not_found` is left out, and only the latest search is shown. Without the list the home page is unchanged.

Home page of a Panorama website with one property (web): the main page has the Elite style of the site pages (`panoramaEliteHome`, `rendering/templates/elite/_eliteHome.scss`), with the Elite top bar and footer; the sections, editor targets, `#availability` and the quote panel are the same as before, and the quote panel and calendar take the Elite colours through theme variables. A site with a list keeps the home page above.

Property page (web): on a Panorama site `/properties/<slug>` shows the Elite property page (`rendering/templates/elite/EliteSitePropertyPage.jsx`) with a booking panel when the site's quote panel is on. The stay comes from `?checkIn=YYYY-MM-DD&checkOut=YYYY-MM-DD&guests=N`, after `?siteId=` in the live view (`readSitePropertyStayQuery`, `buildSitePropertyStayQuery`): real dates from today, check-out after check-in, at most 365 nights, guests 1 to 99 and at most the property's capacity when it is known (`limitSitePropertyStayGuests`), anything else left out. The quote sends `propertyId` only for a property that is not the site's own and refuses an answer for another property; "Request to book" opens `/properties/<slug>/request` with the stay of the price shown. Its house rules, like those of the Elite accommodation page, come from the listing's own rules in `model.policies.rules` (`listEliteHouseRules`): every restriction from `readGuestHouseRules`, in the words of the request form, with `true`, `false`, `"true"` and `"false"` read alike, then the safety items, parking, the cancellation policy and other rules that are on.

Photo page (web): on a Panorama site `/properties/<slug>/photos` shows every real photo of that property in the Elite gallery layout (`rendering/templates/elite/EliteSitePropertyPhotos.jsx`, slots from `listElitePropertyPhotoSlots`): the six gallery slots as the site shows them, then the listing photos that are in no slot, each photo once (`media.listingGalleryImages`, `withEveryListingPhoto`), without the rotation of the site pages, under a light header "Photos of <name>" with the crumbs Our properties / <name> / Photos. A photo opens the photo browser at that photo; "Back to <name>" leads to the property page with the same stay. The property page links it with "View all photos" when the property has a real photo; a property without photos says so on the photo page. The photo page has no price card: the guest books from the property page.

Request page (web): on a Panorama site `/properties/<slug>/request` shows the Elite request page (`rendering/templates/elite/EliteSitePropertyRequestPage.jsx`, content in `EliteSitePropertyRequestContent.jsx`). It quotes the stay of the query again and shows the photo, name, location, dates, guests and the breakdown next to the name and email form of the quote panel (`BookingRequestForm`), which sends the existing booking request. Without a usable stay, or when the quote refuses the dates or guests, it shows the booking panel to choose them; without the site's quote panel it says online booking is off. The request keeps one `Idempotency-Key` per site, property and stay until a send succeeds (`idempotencyScope` of `useWebsiteBookingRequest`), so a send after a reload that follows an unknown outcome replays the stored request; the quote panel keeps one key per quote as before. On a site with a served list, the price card and Book of the site pages open the main property's request page when the quote panel is on, and show no link when it is off. Other templates than Panorama show the Accommodation page on every property path.

Request sent page (web): after a request is sent, the request page moves to `/properties/<slug>/sent` in place of itself in the history (`replace`), with the reference and the dates in the router state (`rendering/templates/elite/EliteSitePropertySentPage.jsx`). The page shows "Your request has been sent", the property and the dates with the year ("15 to 22 January 2027"), the three next steps, the booking reference, "Back to our properties" and "Contact the host" (the contact page of the site when it is on, else WhatsApp, else no button). Without that state, as when the address is opened directly, it says it shows a request only right after sending.

Request details (web): the request page has its own form (`rendering/templates/elite/EliteSitePropertyRequestForm.jsx`, checks in `eliteSitePropertyRequestDetails.js`) with the steps "Your details", "Host confirms", "You pay"; first name and an optional last name, sent joined as `guest.name`; email; an optional `guest.phone` and an optional `message`, with the server's limits, the message cleaned as the server cleans it; and, when the listing has house rules, a box to accept them before sending; a ticked box sends `acceptsHouseRules: true` with the request. The house rules are the house category of `parseHouseRules` and the cooking rule of `parsePropertyRules` (`utils/policyDisplayUtils.js`), each rule read on its own with `"true"` and `"false"` read as `true` and `false`, the restrictions the Elite property page names in its words ("No pets", "No parties or events") and the others as "No cooking" or "Not suitable for children", plus the check-in and check-out times (`listRequestHouseRules`), each house rule from `readGuestHouseRules` (`eliteGuestHouseRules.js`), the function the property page takes its restrictions from too; the rules come from the property snapshot of the render answer, and the box is unticked when they change. A send with field errors moves the focus to the first field to fix. Phone and message are only added to the request body when given, so the quote panel sends the same body as before. The server mails phone and message to the host and stores neither, nor the acceptance of the house rules.

Quote panel (web): on a website with one property, the quote panel (`rendering/booking/QuoteAvailabilitySection.jsx`, used by the Panorama, Trust Signals and Experience Journey templates) lists the same house rules as the request form (`listRequestHouseRules` on `model.policies.rules` and the check-in and check-out times) with a box to accept them before sending, sends `acceptsHouseRules: true` only when it is ticked, together with `houseRulesFingerprint`, the fingerprint of the list it shows (`fingerprintRequestHouseRules`), and unticks the box when the rules or their fingerprint change. The request page of an Elite website sends the same fingerprint. The box is always required when the listing has house rules (the check-in and check-out times count), whatever the setting `WEBSITE_BOOKING_REQUESTS_REQUIRE_HOUSE_RULES` of the server side (#4115); the setting only decides whether the server refuses a request without it, and it goes on only after both are on `main`. A refusal `house_rules_not_accepted` shows over the form, on the panel and on the request page, and tells the guest to reload the page to read and accept the house rules; a refusal `house_rules_changed` shows "The house rules have changed, please reload the page."

Editor: a host with `website.multi_property` on Panorama edits `siteProperties` in a Properties section (`editor/hooks/useWebsiteEditorSiteProperties.js`), from his own listings (`fetchHostPropertySelectOptions`), with the main property always first; the editor checks the server's list rules before a save and holds back a publish with a listing that is not live. Other hosts get no section and no listings read; a stored list is saved back unchanged.

`backend/test/PropertyHandler/__fixtures__/existingSitePublicRender.json` is the public render response of the existing site in `backend/prerender/__fixtures__/renderPayload.json`, captured from the code before page settings existed. `publicWebsiteRender.elitePageSettings.test.js` compares the response with it byte for byte. When the public render response changes on purpose, regenerate that file in the same commit.

`POST /property/website/public/quote` takes an optional `propertyId`. Without it, or with the site's own property, the quote is exactly as before and reads no plan. Another property is quoted only when it is in the site's published `siteProperties`, the site's host has `website.multi_property`, and the render would still serve it (`listServedOtherProperties` in `websiteSitePropertySnapshots.js`: its snapshot of the current publish, `ACTIVE`, the site's host). A failed or slow plan or snapshot read refuses it. Every refusal is the same 404 `property_not_found`, "No property was found for this website."; a `propertyId` that is not a non-empty string is a 400 `invalid_request`. Availability and prices are read live for that property, the same way as for the main property, and the quote token binds the site and that property. The token also carries `requiresHouseRules: true` when the published listing of the quoted property (the site's `publishedPropertySnapshot`, or that property's snapshot of the current publish) has a house rule the guest is told or a check-in or check-out time, and then also `houseRulesFingerprint`: an 8 character FNV-1a fingerprint of that list, made from the rule names and values and the times, not from the shown text (`listGuestHouseRules` and `fingerprintGuestHouseRules` in `PropertyHandler/business/service/websiteGuestHouseRules.js`). The list and the fingerprint are made exactly as the request form makes them (`guestHouseRulesParity.test.js` compares both over more than 400 listings); without house rules the token is the same as before. The house rules come from the published listing and not from live data, because that is what the guest sees. The quote events keep the site's own property in `property_id` and add the quoted `propertyId` to the payload.

The same route quotes several properties of one site at once with `propertyIds` (1 to 12 different ids, never together with `propertyId`, otherwise 400): the answer is 200 `{ siteId, quotes: [{ propertyId, quote } | { propertyId, error: { code, message } }] }` in the order asked, each entry exactly what a single quote of that property answers, events included. The site, the plan and the served list are read once, at most 4 properties are quoted at the same time, and a property without an answer after 12 seconds gets `pricing_service_unavailable`. Site errors stay errors of the whole request. The home date search uses this; the booking keeps the single `propertyId`.

`POST /public/sites/{siteId}/bookings` (General-Bookings) accepts the quote token of any property the quote route serves for the site. For a property other than the site's own, the live price check sends the token's `propertyId` to the quote route, so the published list, `website.multi_property`, the snapshot, `ACTIVE` and the site's host are checked again before anything is stored. The answer must name the same property (otherwise 503 `booking_service_unavailable`); a refusal is 404 `property_not_found`, "This property can no longer be booked on this website.". The row (`property_id`), the property name, the cancellation policy, the conflict checks and the emails use the token's property; `SITE_BOOKING_REQUESTED` keeps the site's own property in `property_id` and adds `propertyId` to the payload. An idempotency key replays only for the same site, property, dates, guests, guest name and email, phone and message (both cleaned as below) and house rules acceptance (stored or not, see below), else 422 `idempotency_key_reused`; a race on the key that ends in `23505` or `40001` reads the winner's row the same way, and answers 503 `booking_service_unavailable` when no row has the key or that read fails. The body takes an optional `guest.phone` (6 to 15 digits, at most 32 characters, only digits, spaces, brackets, dots, dashes and a leading `+`, else 400 `invalid_guest_phone`) and an optional `message` (text, at most 2000 characters after line breaks become `\n` and control characters are removed, else 400 `invalid_guest_message`). Both go only into the host's request email, as a `- Phone:` line and the message with each line quoted with `> `, and are stored with the request in `guest_phone` and `special_request`, but not in the event or a log line. An optional `acceptsHouseRules: true` stores the time of the request in `house_rules_accepted_at`; any other value stores nothing. With `WEBSITE_BOOKING_REQUESTS_REQUIRE_HOUSE_RULES` set to `true` on the Lambda, a new request whose token has `requiresHouseRules: true` is refused with 422 `house_rules_not_accepted` when the body has no `acceptsHouseRules: true`, and with 422 `house_rules_changed` when the token has a `houseRulesFingerprint` and the body's `houseRulesFingerprint` differs or is missing; a token without the fingerprint asks only for the acceptance. With the setting on, a live quote of the published listing that signs another fingerprint than the token is also 422 `house_rules_changed`. The check runs after the idempotency lookup, so a matching replay returns the stored request, and before the price check and anything is stored; the setting is off by default and is turned on only once the web app with the house rules box is live on www (runbook: `docs/internal/tools/website_house_rules_requirement_runbook.md`). These two columns are outside ordinary queries of the Booking model (`select: false`, `insert: false`): only this route names them, so the rest of the platform does not depend on them (runbook: `docs/internal/tools/dsql_booking_request_guest_details_runbook.md`). API Gateway data trace on this route logs request bodies; it must be off before a client sends them. The guest and host emails are sent one by one, so a failed guest email no longer stops the host email. A token of the site's own property and a body without phone and message give the same request, event, emails and answer as before, and a row whose `guest_phone`, `special_request` and `house_rules_accepted_at` are empty.

## Environment and runtime assumptions

Current Direct Booking Website config depends on these active env names:

Backend:

- `DIRECT_BOOKING_WEBSITE_FALLBACK_DOMAIN_SUFFIX`
- `DIRECT_BOOKING_WEBSITE_FALLBACK_ROUTING_ACTIVE`
- `DIRECT_BOOKING_WEBSITE_MONTHLY_FIXED_COST_EUR`
- `DIRECT_BOOKING_WEBSITE_MONTHLY_VARIABLE_COST_PER_SITE_EUR`
- `DIRECT_BOOKING_WEBSITE_USAGE_WINDOW_DAYS`
- `DIRECT_BOOKING_WEBSITE_COST_PER_BUILD_ATTEMPT_EUR`
- `DIRECT_BOOKING_WEBSITE_COST_PER_DRAFT_SAVE_EUR`
- `DIRECT_BOOKING_WEBSITE_COST_PER_LIVE_SYNC_EUR`
- `DIRECT_BOOKING_WEBSITE_COST_PER_PUBLIC_PREVIEW_OPEN_EUR`
- `DIRECT_BOOKING_WEBSITE_COST_PER_PUBLIC_SITE_OPEN_EUR`

Frontend:

- `REACT_APP_DIRECT_BOOKING_WEBSITE_FALLBACK_DOMAIN_SUFFIX`

If the public site works but KPI fallback-domain readiness looks wrong, check the backend Lambda env first. The frontend suffix alone is not enough for backend KPI interpretation.

## What to use each document for

Use these docs for these questions:

- **What is implemented right now?**
  - [Direct Booking Website Frontend Status](./direct_booking_website_frontend_status.md)
- **Why is the architecture shaped this way?**
  - [ADR - Direct Booking Website V1](./direct_booking_website_adr.md)
- **What is the intended v1/v2 design and data ownership?**
  - [Direct Booking Website Design Pack](./direct_booking_website_design_pack.md)
- **What changed over time?**
  - [Direct Booking Website Implementation Log](./direct_booking_website_implementation_log.md)
- **What names, envs, and legacy terms are still valid?**
  - [Direct Booking Website Naming](./direct_booking_website_naming.md)
- **What belongs to the research document rather than implementation handoff?**
  - [Direct Booking Website Plan Of Approach](./direct_booking_website_plan_of_approach.md)

## Practical handoff guidance

When continuing this feature, prefer this workflow:

1. Confirm whether the task is:
   - builder and editor UX
   - template rendering
   - public runtime
   - backend persistence or API
   - analytics or KPI
2. Read this document and the frontend status doc first.
3. Inspect the relevant frontend service or backend repository before changing UI behavior.
4. Check whether the behavior belongs to:
   - draft state
   - published site state
   - domain state
   - event or KPI state
5. If the task changes ownership boundaries, also check the ADR and design pack before implementing.

## Best next areas for future work

The most likely next engineering tracks are:

- make KPI dashboard host-scoped instead of platform-wide
- harden fallback-domain and public-runtime rollout beyond debug-route usage
- deepen template parity beyond Panorama Landing
- introduce authoritative quote APIs
- later add checkout and booking creation
- add custom-domain activation lifecycle

## Roadmap and likely next steps

The most realistic next-step roadmap for this feature is:

- **Custom domains**
  - complete the custom-domain verification and activation lifecycle on top of the existing domain model
  - keep fallback-domain continuity when custom domain setup fails
- **Multi-listing compatibility**
  - the current v1 model is one Direct Booking Website per PMS property
  - a later expansion could support multi-listing or multi-property websites, but that would require new ownership, navigation, and snapshot decisions rather than a small UI change
- **Host-scoped KPI dashboard**
  - the current KPI page is still platform-wide
  - moving to host-scoped analytics is one of the highest-value next operational improvements
- **Template expansion**
  - finish builder-enabled support beyond Panorama Landing
  - deepen editor parity so other templates are not only renderable but also safely editable
- **Authoritative quote flow**
  - add real server-side quote APIs as the first direct-booking extension beyond the current read-only availability foundation
- **Checkout and booking lifecycle**
  - after quote APIs, add checkout, booking creation, confirmation, and the required event instrumentation
- **Custom-domain and public-runtime hardening**
  - improve rollout confidence, failure handling, and smoke-test guidance for live domain routing
- **Broader product expansion**
  - later phases can explore multilingual support, more advanced SEO handling, and possibly multi-property presentation, but those are not small v1 follow-ups

## Known traps

- Do not assume draft preview and live site are the same data source.
- Do not trust the browser host header for public API tenant resolution without checking the current explicit domain flow.
- Do not treat the research-oriented design sections as proof that a flow is already implemented.
- Do not assume all templates have equal editor coverage.
- Do not assume all real-rendered templates are currently builder-enabled.
- Do not treat KPI labels as proof that every research KPI is fully instrumented; some are still proxy or not-yet-instrumented states.
- Do not forget that the KPI page is currently platform-wide, so host-specific product decisions should not be made from it without further filtering.
- Do not use `requireEntitlement` or `getCurrentPlan` on a public or unauthenticated path: both create an Essentials plan row when none exists. Use `getCurrentEntitlements`.

## Related docs

- [Direct Booking Website Frontend Status](./direct_booking_website_frontend_status.md)
- [Direct Booking Website Design Pack](./direct_booking_website_design_pack.md)
- [ADR - Direct Booking Website V1](./direct_booking_website_adr.md)
- [Direct Booking Website Implementation Log](./direct_booking_website_implementation_log.md)
- [Direct Booking Website Naming](./direct_booking_website_naming.md)
- [Direct Booking Website Plan Of Approach](./direct_booking_website_plan_of_approach.md)
