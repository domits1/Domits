# fix(onboarding): rename Enterprise Onboarding to Manager and Enterprise Onboarding (#122)

Pull request: #<number>
Issue: #122
Reviewed commit: f5f6f37c2
Result: no blocking findings

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P3 (6/10) | frontend/web/src/content/nl.json, de.json, es.json (`enterprise.breadcrumb` and `enterprise.title`) | The other three languages keep their old wording, so English now differs from them. | Accepted, because the issue item is in English and the translations should be written by someone who speaks the language. The PR says so. |

The checks the review made:

- Only `HostOnboardingEnterprise.jsx` reads `enterprise.breadcrumb` and `enterprise.title` (through `SettingsSubPage`). The text "Enterprise Onboarding" is not hardcoded anywhere else, and no test or Cypress file uses it.
- The longer text does not break the layout. `SettingsSubPage` shows the breadcrumb in a flex row and the title in an `<h1>`, and `hostSettings.css` has no `nowrap`, fixed width or ellipsis on either, so the text wraps.
- `en.json` is still valid JSON, and the onboarding hub tests pass.

## Not in scope

- Translating the title and the breadcrumb for Dutch, German and Spanish.
- The "Host" and "Enterprise" tab labels, which the issue item does not mention.
