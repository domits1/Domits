# fix(onboarding): rename Enterprise Onboarding to Manager and Enterprise Onboarding (#122)

Pull request: #<number>
Issue: #122
Reviewed commit: 0aed4a66a (and f5f6f37c2 for the English text)
Result: no blocking findings

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P3 (4/10) | frontend/web/src/content/es.json:1392-1393, "Incorporación de gestores y empresas" | "gestores" is a new word in the Spanish file, which keeps "Property Manager" in English elsewhere and uses "Empresa" for the Enterprise tab. The meaning is right. | Accepted, because the Spanish text is a proposal. The PR asks a Spanish speaker to check it. |

The checks the review made:

- Only `HostOnboardingEnterprise.jsx` reads `enterprise.breadcrumb` and `enterprise.title` (through `SettingsSubPage`). The text "Enterprise Onboarding" is not hardcoded anywhere else, and no test or Cypress file uses it.
- The longer text does not break the layout. `SettingsSubPage` shows the breadcrumb in a flex row and the title in an `<h1>`, and `hostSettings.css` has no `nowrap`, fixed width or ellipsis on either, so the text wraps.
- Dutch "Manager- en Enterprise-onboarding" and German "Manager- und Enterprise-Onboarding" use the correct hyphen form. nl and de already keep "Property Manager" and "Enterprise" in English elsewhere.
- The translation commit changes only the two values per file and no keys. None of the old wording is left in nl, de or es.
- The four content files are valid JSON.

## Not in scope

- nl, de and es each miss 1 key and have 2 extra keys compared with `en.json`. That drift was already there and is not part of this change.
- The "Host" and "Enterprise" tab labels, which the issue item does not mention.
