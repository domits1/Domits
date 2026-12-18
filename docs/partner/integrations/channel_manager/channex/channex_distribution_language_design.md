# The Distribution tab follows the chosen language (#4312)

Status: approved by Enes, 18 Dec 2026.

## Why

The Distribution tab is English only. A host who picks NL, DE or ES in the navigation still sees English on the
tiles, the connect and turn-off popups, the guides and the Sync status card, while other host pages (the
marketplace) already change language.

## Goals, non-goals, anti-goals

- Goal: every host-facing text of the Distribution tab and its guide pages in English, Dutch, German and Spanish,
  following the language in the navigation (`LanguageContext`), including dates ("12 Dec" / "12 dec." / "12. Dez." /
  "12 dic").
- Non-goal: the old account view (`ChannexStatusCard`, `LastSyncCard`, `SyncHistoryCard`, `PropertyMappingTable`,
  `ConnectChannexModal`, `DisconnectChannexModal`): it only shows when the platform cards are switched off, which
  production does not do. Console logs and developer error messages stay English. The mock fixtures in
  `hostDistributionApi.js` (tests only).
- Anti-goal: a missing translation that shows an empty label or a key name. A platform name that changes with the
  language. Host-facing text naming the company behind Domits beyond what exists today (the checklist lines name the
  connectivity provider because the host picks it by that name).

## What exists

- `src/context/LanguageContext.js`: `{ language, setLanguage }`, values `en`, `nl`, `de`, `es`, stored in
  localStorage, default `en`.
- The marketplace pattern: texts under one key in `src/content/{en,nl,de,es}.json` (`hostIntegrations`), a resolver
  that falls back to English (`hostintegrations/utils/integrationContent.js`), and a test that every language has
  exactly the same keys and no empty text.

## Inventory (live view only)

| Area | Files | Texts (about) |
|---|---|---|
| Tiles and states | `utils/distributionStates.js`, `utils/domitsChannels.js`, `components/PlatformCardsSection.js`, `views/HostChannelDistribution.js` (title, subtitle) | 55 |
| Connect | `utils/connectChecklist.js`, `components/ConnectChecklistModal.js`, `components/ChannexIframeModal.js`, `components/ConnectFlowLayer.js`, `utils/connectErrors.js`, `utils/enableErrors.js`, `components/TimezoneModal.js` | 30 |
| Turn-off | `utils/disconnectConfirm.js`, `components/DisconnectFlowLayer.js`, `utils/disconnectErrors.js` | 20 |
| Notices and errors | `components/DistributionNotices.js`, `utils/listingErrors.js`, `utils/withTimeout.js`, `hooks/useHostDistribution.js` | 10 |
| Sync status card | `components/SyncStatusCard.js`, `utils/syncStatusCard.js` (incl. dates) | 30 |
| Guides | `utils/connectGuides.js`, `views/ConnectGuidePage.js` (7 guides, steps and alt texts) | 75 |

About 220 texts, so about 660 translations.

## Approaches

| | Approach | Trade-off |
|---|---|---|
| **A (chosen)** | Like the marketplace: English texts move to a `hostDistribution` key in the four content files; a hook `useDistributionTexts()` reads `LanguageContext`; the pure rules get the texts as a parameter and fill in `{platform}`-style placeholders with one small helper | Same pattern as the marketplace, one key test covers all languages, rules stay pure and table-tested; many function signatures get a `texts` argument |
| B | A `t("English sentence")` lookup with a dictionary per language, rules unchanged | Small diff, but a changed English sentence silently breaks its translations, and no test can list what is missing |
| C | Separate JS text modules per language in the feature folder | Placeholders can be functions, but a second pattern next to the content files the rest of the site uses |

## Fallback

The resolver falls back to English when the language is unknown or missing. `LanguageContext` is created with `{}`
as its default, so a component rendered without the provider (every existing test) gets English: the existing
tests keep passing unchanged, which is the proof for step 1 below.

## Build order (each step test-first, green, committed)

1. Refactor, no behaviour change: English texts to `en.json` under `hostDistribution`, the resolver and hook, the rules
   take `texts`. All existing tests stay green unchanged, which proves nothing changed for English hosts.
2. Dutch, German and Spanish texts, plus the key test (same keys, no empty text, placeholders identical per language).
3. Dates and times in the chosen language (`en-GB`, `nl-NL`, `de-DE`, `es-ES`).
4. The guides (longest texts), with their alt texts.
5. Browser check per language, screenshots, review record, PR.

## Decisions (Enes, 18 Dec 2026)

- Approach A.
- The translations are checked in the PR review; no separate read by a native speaker.
