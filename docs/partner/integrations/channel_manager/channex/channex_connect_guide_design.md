# Connect guide for Booking.com, Airbnb and Vrbo (#506)

Date: 10 Dec 2026. Status: draft, waiting for Enes's approval.

## Why

Hosts get stuck in the Channex screen (empty channel list, a Create button, fields they don't know), and on the platform-side steps the connect checklist asks for (for example choosing Channex as connectivity provider in the Booking.com Extranet). They need to see, step by step with pictures, what to do on the platform and what to do in Domits, without leaving Domits for Channex's help centre.

## Goals

- One guide per platform (Booking.com, Airbnb, Vrbo), all steps on one page, one after another, each with a picture, like a help article.
- Two parts per guide: **"On {platform}"** (steps on the platform's own site) and **"In Domits"** (steps in the Channex screen inside the connect popup).
- Short: say what to do and where; no detailed explanations.

## Non-goals

- No link to Channex's help centre (Enes's decision).
- No step-by-step popups with Back/Next (Enes's decision: one page).
- No translations (the Distribution tab is English only).
- No guide for turning off.

## Anti-goals

- Pictures that don't match what the host sees. The "In Domits" part uses our own screenshots of the locked Channex screen (no Group or Property field, one room and one rate per listing), not Channex's full-app screenshots.

## Approaches considered

| | Approach | Trade-off | Decision |
|---|---|---|---|
| A | A Domits page per platform, opened in a new tab | The host follows the guide next to the Extranet or the Channex screen without losing the popup | **Chosen** |
| B | The guide inside the popup (swaps the checklist, Back button) | Stays in the page, but the popup is small for 8 pictures and would replace the Channex screen | Rejected |
| C | The same page in the same tab | Closes the popup; the host loses their place | Rejected |

## Design

**Route:** `/hostdashboard/distribution/guide/:platform`, with `platform` = `booking-com`, `airbnb`, `vrbo`, inside the host dashboard and behind the same access check as the Distribution tab. An unknown platform shows "We don't have a guide for this platform yet." and a link back to Distribution.

**Page:** title "Connect {platform}", then two sections, each a numbered list of steps. A step is one sentence (what to do, where) and one picture with descriptive alt text. The "In Domits" section has an anchor (`#in-domits`).

```
Connect Booking.com
On Booking.com
  1. Open Account → Connectivity provider.        [picture]
  2. Click Search and type "Channex".             [picture]
  3. Click Next and accept the agreement.         [picture]
  4. Copy your property ID at the top.            [picture]
In Domits
  5. In the Channex screen, click Create.         [picture]
  6. Choose Booking.com and paste your property ID as Hotel ID, then Test connection.  [picture]
  7. Open Mapping, map the room and rate, Save.   [picture]
  8. Actions → Activate.                          [picture]
```

**Content:** one data file per platform (steps: section, text, image, alt) so a text change does not touch the page component.

**Links (both open a new tab, `rel="noopener noreferrer"`):**
- Connect checklist popup: "How do I do this?" under the checkboxes → the guide page, top.
- Channex screen popup: "How to connect in this screen" above the frame → the guide page at `#in-domits`.

**Pictures:**
- "On {platform}": Channex's help-article screenshots (Booking.com: 4, Airbnb and Vrbo from their articles), used with Channex's permission (Enes asked, they agreed).
- "In Domits": our own staging screenshots of the locked screen (Booking.com shots of 7–8 Dec exist; Airbnb and Vrbo up to the platform's login page).
- Stored with the feature (`hostchanneldistribution/images/guide/<platform>/`), as compressed `.webp`.

## Constraints

- Airbnb and Vrbo end in a login on the platform itself; without test accounts, the pictures stop at that login page.
- The steps must match the locked Channex screen as it is on production.

## Testing

- The guide page renders the steps of each platform in order, both sections, every picture with alt text.
- An unknown platform shows the not-found sentence and the link back.
- The checklist link and the Channex popup link point to the right guide (and anchor) and open in a new tab.

## Left to the builder

- Exact step texts for Airbnb and Vrbo, from the Channex articles, rewritten short.
- Picture size and layout on the page (readable on desktop and mobile).
