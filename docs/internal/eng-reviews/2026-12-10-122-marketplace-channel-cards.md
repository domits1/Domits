# feat(marketplace): add Airbnb, Booking.com and Vrbo cards that open the distribution page (#122)

Pull request: #4244
Issue: #122
Reviewed commit: fa3d62af9
Result: 1 blocking, fixed

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P2 (9/10) | integrationCatalog.js:27 | Every host sees the Marketplace, but Distribution is only open to accounts with Channex access (the menu entry is `internalOnly` and the route guard checks the same). A host without access saw the cards as "Available", clicked "Connect" and landed on "Distribution isn't available for this account." | Fixed. `HostIntegrations.js` asks `loadChannexAccess`, the check the menu entry uses. `withDistributionAccess` keeps "Connect" and "Available" for hosts with access; hosts without access, and hosts whose check fails or has not answered yet, get "Talk to Sales" to `/contact` and the status "On request". Tests cover a host with access, one without and a failed check. |
| P3 (7/10) | IntegrationCard.jsx | The card used a plain link, so the whole app reloaded when going to Distribution. | Fixed. Paths inside the app use a router `Link`; the WhatsApp anchor stays a plain link. |
| P3 (6/10) | HostIntegrations.cards.test.js | The test for the booking channels only checked the href, so it also passed when the host is refused on the next page. | Fixed. It now checks the link and the status for a host with access and for one without. |
| P3 (6/10) | integrationCatalog.js | The cards use the status "Available" and the category "Channel management". The issue does not say which status they should show. | Accepted, because the issue was written by the product owner and Channex already connects these channels. The defaults are named in the pull request so a reviewer can change them. |
| P3 (5/10) | content/nl.json, de.json, es.json | The Dutch, German and Spanish descriptions and the "Connect" label were written by the developer and not checked by a native speaker. | Accepted. A test checks that every language has every text; the wording is for the reviewers to read. |

## Not in scope

- A host with access sees the Sales version of the three cards for a moment, until the access check answers. The default has to be the safe one, because the other way round a host without access would see "Connect" first.
- The cards have no logos, so they show the first letter, like the other cards.
- The sibling item in #122 about the marketplace categories is a separate change.
