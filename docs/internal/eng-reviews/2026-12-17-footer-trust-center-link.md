# feat(footer): link the Trust Center at trust.domits.com

Pull request: not opened yet
Issue: #3216 (Domits Trust Center on trust.domits.com)
Reviewed commit: working tree on 17ac2b026
Result: no blocking findings; 2 non-blocking notes, 1 pre-existing defect reported

## The change

The Trust Center has been live on trust.domits.com since 15 December. Nothing on domits.com links to it. Visitors cannot find it, and crawlers have no path to it from the main site. This change adds one link to the Navigation column of the footer, directly after Security.

```
domits.com footer ── Navigation
                     ├── ...
                     ├── Security          (internal route /security)
                     ├── Trust Center  ◀── new, external: https://trust.domits.com
                     ├── Performance
                     └── ...
```

- `frontend/web/src/constants/externalLinks.js`: `TRUST_CENTER_URL`, next to the two helpdesk URLs that already live there.
- `frontend/web/src/components/base/Footer.js`: a plain `<a>` with the existing `footer-links` class, the same pattern as the helpdesk links. It is not a router `Link`, because the target is another host.
- `en.json`, `nl.json`, `de.json`, `es.json`: `component.footer.navigation.trustCenter`.
- `Footer.test.js`: two tests. The link points at `https://trust.domits.com` in the same tab, and it comes directly after Security.

## Findings

1. Non-blocking, a design choice. `nl.json`, `de.json` and `es.json` use the label "Trust Center" without translating it. This is deliberate. It is the product name, the page itself is in English, and the term is used untranslated in Dutch and German. Change the label if the team prefers a translation.
2. Non-blocking (confidence 6/10). The tests render only `en`. If a future language file lacks `trustCenter`, the link renders with empty text and no test fails. The existing footer tests share this limit, so this change follows the pattern already in use.

## Pre-existing defect, outside this change

`frontend/web/src/components/base/Footer.js:50` reads `footerContent.navigation.productUpdates`, but `frontend/web/src/content/en.json:104` defines `"producUpdates"`. The same typo is in nl, de and es. The "Product Updates" footer link therefore renders with no text. It is reported here and not fixed, to keep this diff to one change.

## Failure modes

- trust.domits.com is down or misconfigured. The link leads to an error page. No client-side handling is possible or needed. The user sees the failure directly. The Trust Center is monitored through Niagaros, not through this repository.
- A language file misses the key. See finding 2.

## Not in scope

- Server-rendered HTML for trust.domits.com, so that AI crawlers can read it. That belongs to the Niagaros repository, and it is planned there as a separate change.
- A link from the `/security` page to the Trust Center. One entry point at a time; the footer reaches every page.
- The `producUpdates` typo. See above.

## What already exists

The helpdesk links (`GUEST_FAQ_URL`, `HOST_FAQ_URL`) already establish the pattern: an external URL constant, a plain `<a>` in the same tab, and a test on href and target. This change reuses that pattern unchanged.

## Verification

- The new tests fail before the change (2 failed, 5 passed) and pass after it (7 of 7).
- Full web suite: 438 suites passed, 2 failed. Neither failure involves the footer.
  - `HostPayments.test.js` fails the same 4 tests on clean `acceptance` with this change stashed.
  - `websiteEditorPageSiteProperties.test.jsx` timed out under full-suite load (73 s). It passes alone, both with and without this change (17 of 17).
- `npm run build` succeeds, and the built bundle contains `trust.domits.com`. It was built with a temporary `src/aws-exports.js` stub, which was removed afterwards.
- Backend: untouched, so the backend suite was not run.
