# Connect guide Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One guide page per platform (Booking.com, Airbnb, Vrbo) with all connect steps and pictures, linked from the connect checklist and the Channex screen popup, opening in a new tab.

**Architecture:** Guide content lives in a data module (`utils/connectGuides.js`), one entry per platform slug, with two sections ("On {platform}", "In Domits"). A page component (`views/ConnectGuidePage.js`) renders a guide by route param and scrolls to `#in-domits` when asked. Two links reuse a path helper from the data module.

**Tech Stack:** React 18, react-router-dom v6, Jest + Testing Library (react-scripts), plain CSS in `styles/HostChannelDistribution.css`.

**Spec:** `docs/superpowers/specs/2026-12-10-distribution-connect-guide-design.md`

## Global Constraints

- Route: `/hostdashboard/distribution/guide/:platform`, slugs `booking-com`, `airbnb`, `vrbo`, behind `ChannexInternalRoute` like `distribution`.
- Section ids/titles: `on-platform` → "On {platform name}", `in-domits` → "In Domits".
- Links: "How do I do this?" (checklist) and "How to connect in this screen" (Channex popup, to `#in-domits`); `target="_blank"`, `rel="noopener noreferrer"`.
- Unknown slug: "We don't have a guide for this platform yet." plus a link "Back to Distribution" to `/hostdashboard/distribution`.
- No link to Channex's help centre. English only. Every picture has a descriptive `alt`.
- Pictures under `src/features/hostdashboard/hostchanneldistribution/images/guide/<slug>/`, used as-is (no image tool available locally to convert to webp).

## Review Focus

1. A guide link opened in a new tab lands on a fresh SPA load: the `#in-domits` anchor does not scroll by itself in React Router → the page must scroll to it after render (test in Task 2).
2. A platform without pictures yet (Airbnb, Vrbo until Enes supplies them) must not render broken `<img>` → a step without `image` renders text only (test in Task 2).
3. Unknown or mixed-case slug (`Booking-com`) → not-found sentence, not a crash (test in Task 2, lower-case only, by design).
4. The guide route must sit behind the same access check as the tab, not open to every host (Task 2 route placement; checked by reading the route).
5. A link inside the checklist must not tick a checkbox or submit anything (it is outside the `<label>`; test in Task 3).

---

### Task 1: Guide content

**Files:**
- Create: `frontend/web/src/features/hostdashboard/hostchanneldistribution/utils/connectGuides.js`
- Create: `frontend/web/src/features/hostdashboard/hostchanneldistribution/images/guide/booking-com/*.png|webp`
- Test: `frontend/web/src/features/hostdashboard/hostchanneldistribution/utils/connectGuides.test.js`

**Interfaces:**
- Produces: `describeConnectGuide(slug: string) -> { platformName, sections: [{ id: "on-platform"|"in-domits", title, steps: [{ text, image?: string, alt?: string }] }] } | null`
- Produces: `connectGuidePath(otaCode: string, { section?: "in-domits" } = {}) -> string | null` (`BookingCom`→`booking-com`, `Airbnb`→`airbnb`, `Vrbo`→`vrbo`; `/hostdashboard/distribution/guide/<slug>` plus `#in-domits` when asked)

- [ ] Step 1: failing tests — `describeConnectGuide("booking-com")` has sections `["on-platform","in-domits"]` titled "On Booking.com"/"In Domits", 4 + 4 steps, every step with `image` has a non-empty `alt`; `describeConnectGuide("expedia")` and `("Booking-com")` → `null`; `connectGuidePath("BookingCom")` → `/hostdashboard/distribution/guide/booking-com`; `connectGuidePath("Vrbo", { section: "in-domits" })` → `.../guide/vrbo#in-domits`; `connectGuidePath("Expedia")` → `null`; Airbnb and Vrbo guides exist with both sections.
- [ ] Step 2: run, expect FAIL (module missing).
- [ ] Step 3: implement; Booking.com texts from the spec sketch; Airbnb/Vrbo texts rewritten short from the Channex articles (Airbnb: on Airbnb — log in as the account owner, disconnect any other channel manager; in Domits — Create → Airbnb → Connect to Airbnb → accept on Airbnb → map → Save. Vrbo: on Vrbo — make sure the account is not linked to other software, have the owner's phone ready for the sign-in code; in Domits — Create → Vrbo → username + password → Authenticate → enter the code → map → Save → Activate). `Object.hasOwn` lookup so "constructor" is not a guide.
- [ ] Step 4: run, expect PASS. Full web suite.
- [ ] Step 5: commit `feat(distribution): add the connect guide content for Booking.com, Airbnb and Vrbo (#506)`

### Task 2: Guide page and route

**Files:**
- Create: `frontend/web/src/features/hostdashboard/hostchanneldistribution/views/ConnectGuidePage.js`
- Modify: `frontend/web/src/features/hostdashboard/mainDashboardHost.js` (route `distribution/guide/:platform` inside `ChannexInternalRoute`)
- Modify: `frontend/web/src/features/hostdashboard/hostchanneldistribution/styles/HostChannelDistribution.css`
- Test: `frontend/web/src/features/hostdashboard/hostchanneldistribution/views/ConnectGuidePage.test.js`

**Interfaces:**
- Consumes: `describeConnectGuide` (Task 1)
- Produces: default export `ConnectGuidePage` (reads `useParams().platform`, `useLocation().hash`)

- [ ] Step 1: failing tests (render in `MemoryRouter` + `Routes` at `/hostdashboard/distribution/guide/:platform`) — heading "Connect Booking.com"; section headings "On Booking.com", "In Domits"; steps as an ordered list in order; images by alt text; a step without image renders no `img`; unknown slug shows the not-found sentence and a "Back to Distribution" link to `/hostdashboard/distribution`; with hash `#in-domits`, `scrollIntoView` is called on the In Domits section (mock `Element.prototype.scrollIntoView`).
- [ ] Step 2: run, expect FAIL.
- [ ] Step 3: implement; numbering continues across sections (Booking.com 1–8); `useEffect` on `hash` → `document.getElementById(hash.slice(1))?.scrollIntoView()`; add the route; CSS: page uses `.host-chdist` padding, picture `max-width: 100%`, border, radius.
- [ ] Step 4: run, expect PASS. Full web suite.
- [ ] Step 5: commit `feat(distribution): add the connect guide page (#506)`

### Task 3: Links from the checklist and the Channex popup

**Files:**
- Modify: `components/ConnectChecklistModal.js`, `components/ChannexIframeModal.js`, CSS
- Test: `components/ConnectChecklistModal.test.js`, `components/ChannexIframeModal.test.js`

**Interfaces:**
- Consumes: `connectGuidePath` (Task 1)

- [ ] Step 1: failing tests — checklist: link "How do I do this?" with `href` `/hostdashboard/distribution/guide/airbnb`, `target="_blank"`, `rel="noopener noreferrer"`; clicking it ticks no checkbox and calls neither `onContinue` nor `onClose`; an OTA without a guide shows no link. Channex popup: link "How to connect in this screen" to `.../guide/booking-com#in-domits`, new tab, shown above the frame; not shown when the screen could not open.
- [ ] Step 2: run, expect FAIL.
- [ ] Step 3: implement with plain `<a>` (a new tab is a full load, so a router `Link` adds nothing).
- [ ] Step 4: run, expect PASS. Full web suite; check on localhost.
- [ ] Step 5: commit `feat(distribution): link the connect guide from the checklist and the Channex screen (#506)`

### Task 4: Wrap-up

- [ ] Eng-review record `docs/internal/eng-reviews/2026-12-10-506-connect-guide.md`, PR text in chat, after screenshots.
