# feat(marketplace): add Airbnb, Booking.com and Vrbo cards that open the distribution page (#122)

Pull request: #
Issue: #122
Reviewed commit: 1e781ef2b
Result: no blocking findings

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P3 (6/10) | integrationCatalog.js | The cards use the status "Available" and the category "Channel management". The issue does not say which status they should show. | Accepted, because the issue was written by the product owner and Channex already connects these channels. The defaults are named in the pull request so a reviewer can change them. |
| P3 (6/10) | IntegrationCard.jsx | The button says "Connect" when the link is not the contact page, and "Talk to Sales" otherwise. A per-card action field would be more explicit. | Accepted, because there are only two cases and the catalog test pins the three links. |
| P3 (5/10) | content/nl.json, de.json, es.json | The Dutch, German and Spanish descriptions and the "Connect" label were written by the developer and not checked by a native speaker. | Accepted. A test checks that every language has every text; the wording is for the reviewers to read. |

## Not in scope

- The cards open the Distribution page with a plain link, as the other cards do. The page reloads instead of navigating inside the app.
- The Distribution entry in the host dashboard menu is only shown to hosts with Channex access (`internalOnly: "channex"` in `Pages2.js`). The cards link to the page the issue asks for; whether hosts without that access should see them is a separate decision.
- The cards have no logos, so they show the first letter, like the other cards.
- The sibling item in #122 about the marketplace categories is a separate change.
