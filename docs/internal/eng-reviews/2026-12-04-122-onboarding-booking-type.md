# feat(onboarding): let hosts pick the booking type, default to request first (#122)

Pull request: #<number>
Issue: #122
Reviewed commit: af3cbea7e
Result: no blocking findings

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P3 (8/10) | backend/functions/PropertyHandler/business/model/propertyBaseDetails.js:25 | `this.bookingType = params.bookingType \|\| "direct";` does not validate the value on create, so a hand-made request can store any string. | Accepted, because this is existing backend behaviour and the onboarding only ever sends `direct` or `inquiry`. Separate fix. |
| P3 (7/10) | frontend/web/src/features/hostonboarding/views/12_SummarySubmitView.js | The summary page does not show the chosen booking type, so the host cannot check it before submitting. | Accepted, because the item asks for the choice in onboarding, not in the summary. |
| P3 (6/10) | frontend/web/src/context/propertyBuilderContext.js:34 | A host who already passed the last onboarding step before this deploys has a saved builder without `bookingType`, so that listing gets `direct`. | Accepted, because it is a narrow case: `addProperty` runs again on every Proceed. |

## Not in scope

- The booking type dropdown in the listing editor still falls back to `direct` when a listing has no value (`HostPropertyTabContent.js:445`). The backend always stores a value, and changing the fallback would switch existing listings.
- Validating `bookingType` in the backend create endpoint.
