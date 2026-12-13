# fix(auth): send a new host to the onboarding settings after registering (#122)

Pull request: #<number>
Issue: #122
Reviewed commit: 911b214fd
Result: no blocking findings

## Findings

No findings.

The new path sits under the same `/hostdashboard/*` route as before (`App.js:278`, `settings/onboarding` at `mainDashboardHost.js:205`), so access rules do not change.

## Not in scope

- Hosts who sign in later still land on the page they came from or on `/hostdashboard`. Only the first landing after registration changes.
- Streamlining the rest of the flow from register to a live listing (separate item on #122).
