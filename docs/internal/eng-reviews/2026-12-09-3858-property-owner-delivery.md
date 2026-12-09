# #3858 Property Owner notification delivery

Date: 09-12-2026

## Scope

This is the first delivery slice for #3858. It connects the existing finance email producer to the Property Owner contacts assigned to the booking's property and checks the corresponding recipient preference without treating the host account as the Property Owner recipient.

## Data flow

```text
GUEST_PAYMENT_RECEIVED / refund event
        │ hostId + propertyId
        ▼
Property_Owner_Property
  active assignment scoped to host + property
        │ owner_id
        ▼
Property_Owner
  email + owner_user_id
        │
        ├── owner_user_id is null ──▶ documented default (Email on)
        │
        ▼
Host_Notification_Preferences
  batch lookup by linked owners' user_id
        │
        ▼
event-specific Email choice
        │ enabled
        ▼
EmailNotificationService
```

The owner assignment query is scoped by both `host_id` and `property_id`, and only current assignments and active owners are returned. Linked owners' preference rows are loaded in one batch, not one query per recipient.

## Implemented delivery

| Notification event | Producer | Preference key | Channel |
|---|---|---|---|
| Guest payment received / owner revenue received | `GUEST_PAYMENT_RECEIVED` from the booking payment confirmation flow | `owner_revenue_received` | Email |
| Refund initiated | Existing `REFUND_INITIATED` finance sender | `finance_refund_initiated` | Email |
| Refund completed | Existing `REFUND_COMPLETED` finance sender | `finance_refund_completed` | Email |

The finance sender resolves the property's active ownership assignments, then sends to the assigned Property Owner contact email. It does not fall back to the host email when the property has no active owner assignment.

Where an owner has a linked Domits account, the preference lookup uses `owner_user_id`, not the booking's `hostId`. An explicit Email opt-out suppresses the message. An owner with no linked account or no saved matrix row uses the documented default (Email enabled). A failed preference lookup or malformed saved preference document fails closed for linked owners.

The finance sender currently supports Email only. This integration does not claim that it delivers In-app or SMS notifications.

## Existing events not yet delivered

The 12 Property Owner catalogue entries are not all backed by senders. In the current code:

- `owner_new_booking` and `owner_booking_cancelled`: no matching Property Owner delivery producer was found.
- `owner_revenue_received`: connected by this change to `GUEST_PAYMENT_RECEIVED`.
- `owner_payout_generated`, `owner_payout_completed`, and `owner_payout_failed`: catalog entries exist, but no matching producer invocation was found.
- `owner_property_unavailable`, `owner_major_maintenance`, `owner_negative_review`, `owner_monthly_performance_report`, `owner_monthly_statement`, and `owner_contract_issue`: no matching delivery producer was found.

The `Property_Owner` API currently creates owners with `owner_user_id = null` and documents this field as reserved for owners with their own Domits login. Those recipients therefore have no per-user saved preference record yet and use the enabled default. The integration is ready to read a linked owner's matrix when that identity is available; it does not reuse the manager/host's identity as a substitute.

## Failure modes

| Failure | Behaviour | Coverage |
|---|---|---|
| Missing property ID or no active ownership assignment | No Property Owner email is sent; no host fallback is used. | Service and repository tests |
| Owner lookup fails | Owner email is skipped and the error is logged; other resolved finance/team recipients can still be sent. | Existing sender failure isolation plus repository coverage |
| Linked owner's preference lookup fails | That owner's email is skipped and the error is logged. | Preference lookup failure test |
| Saved preference JSON is invalid | That owner's email is skipped and the error is logged. | Invalid document test |
| No preference row or no linked owner user | Email uses the default-enabled behaviour. | Missing preference and unlinked owner tests |

Team-member preference enforcement and the other catalogue categories remain outside this Property Owner slice of #3858.
