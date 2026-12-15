# feat(distribution): connect guide for Booking.com, Airbnb and Vrbo (#506)

Pull request: #4254
Issue: #506
Design: `docs/partner/integrations/channel_manager/channex/channex_connect_guide_design.md` (approved by Enes 10 Dec), plan `docs/partner/integrations/channel_manager/channex/channex_connect_guide_plan.md`
Reviewed: the branch on top of #4249, each task before its commit, then the whole branch (self-review: no second reviewer was run)
Result: no blocking findings

Hosts get stuck in the Channex screen and on the platform-side steps of the checklist. Each platform now has one guide page with every step and a picture, opened in a new tab:

```
Connect checklist popup ── "How do I do this?" ──────────────▶ /hostdashboard/distribution/guide/<slug>
Channex screen popup ───── "How to connect in this screen" ──▶ /hostdashboard/distribution/guide/<slug>#in-domits
                                                                 ├─ On {platform}   (steps on the platform)
                                                                 └─ In Domits       (steps in the Channex screen)
```

## Decisions

- One page per platform in a new tab (design approach A): the host follows it next to the Extranet or the Channex screen without losing the popup.
- No link to Channex's help centre (Enes). The Extranet pictures are Channex's help-article screenshots, used with Channex's permission (Enes asked, 10 Dec).
- Content in `utils/connectGuides.js`, so a text change does not touch the page. `Object.hasOwn` lookups, so a slug like "constructor" is no guide.
- The page scrolls to `#in-domits` itself: a new tab is a fresh load, and React Router does not scroll to a hash.
- Plain `<a target="_blank" rel="noopener noreferrer">`, not a router `Link`: a new tab is a full load anyway.
- Steps run on in one count across both parts (`<ol start>`).
- Route behind `ChannexInternalRoute`, like the Distribution tab.

## Findings

| Severity | Where | Note | Decision |
|---|---|---|---|
| note | `images/guide/booking-com/05-domits-hotel-id.png` | Taken on 8 Dec, before the polish: the page behind the popup still shows the old "+ Add channel" button. The form itself is the current one. | Replace when a new shot is taken. |
| note | `images/guide/booking-com/06-domits-mapping.png` | Channex's picture of a hotel with several rooms; a Domits listing has one room and one rate. | Replace with a staging shot of a Domits listing when available. |
| note | Airbnb and Vrbo guides | Pictures from Channex's articles (Enes, 10 Dec): Airbnb 4 (Create, Connect with Airbnb, Mapping, Listing published), Vrbo 3 (linked-to-software warning, Mapping, plus Create and Activate shared with Booking.com). The Vrbo login step and the "On Airbnb" steps are text only: no picture exists for them. | Accepted. |

## Failure modes

| New path | Realistic failure | Test | Handling | What the host sees |
|---|---|---|---|---|
| Guide page | unknown or wrong-case slug | yes | `null` guide | "We don't have a guide for this platform yet." and a link back |
| `#in-domits` | new tab does not scroll | yes | `scrollIntoView` after render | the Domits part |
| Step without picture | no image yet | yes | no `<img>` | the step text only |
| Guide link in the checklist | a click ticks a box or closes | yes | link outside the labels | the guide opens in a new tab, popup unchanged |

## Not in scope

- Translations (the Distribution tab is English only).
- Compressing the pictures to `.webp` (no image tool locally; ~600 KB in total, loaded only on the guide page).
