# #3858 Property Owner notification delivery

Date: 09-12-2026

Pull request: [#4221](https://github.com/domits1/Domits/pull/4221)

## Scope

This is the first delivery slice for #3858. It preserves the existing host email recipient for finance events and adds the Property Owner contacts assigned to the booking's property, while checking each linked owner's corresponding saved preference.

## Data flow

```text
GUEST_PAYMENT_RECEIVED / refund event
        │ hostId + propertyId
        ├───────────────────────────────┐
        ▼                               ▼
GetUserInfo                       Property_Owner_Property
  host email                       active assignment scoped
        │                          to host + property
        │                               │ owner_id
        │                               ▼
        │                          Property_Owner
        │                            email + owner_user_id
        │                               │
        │                               ▼
        │                          Host_Notification_Preferences
        │                            batch lookup by owner_user_id
        │                               │ event Email choice
        │                               │
        └───────────────────────────────┘
                        │
                        ▼
             Validate + deduplicate recipients
                        │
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

The finance sender sends to the host email (preserving the pre-existing OWNER recipient) and adds the property's active assigned Property Owner contact emails. Host delivery does not depend on an owner assignment being present. Owner preference checks remain scoped to `owner_user_id`; they never use the host identity as a substitute.

Where an owner has a linked Domits account, the preference lookup uses `owner_user_id`, not the booking's `hostId`. An explicit Email opt-out suppresses the message. An owner with no linked account or no saved matrix row uses the documented default (Email enabled). A failed preference lookup or malformed saved preference document fails closed for linked owners.

The finance sender currently supports Email only. This integration does not claim that it delivers In-app or SMS notifications. The message body contains the event label, priority and record identifiers only; it does not include booking totals or payout amounts, so all assigned owners receive the same generic notice rather than a monetary allocation statement. Empty email values are discarded and duplicate host/owner addresses are collapsed before dispatch.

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
| Missing property ID or no active ownership assignment | Property Owner delivery is skipped; the existing host recipient is still notified when available. | Service and repository tests |
| Host lookup fails | The host recipient is skipped and the error is logged; Property Owner and finance/team recipients can still be sent. | Sender error isolation |
| Owner lookup fails | Owner email is skipped and the error is logged; the host and other resolved finance/team recipients can still be sent. | Existing sender failure isolation plus repository coverage |
| Linked owner's preference lookup fails | That owner's email is skipped and the error is logged. | Preference lookup failure test |
| Saved preference JSON is invalid | That owner's email is skipped and the error is logged. | Invalid document test |
| No preference row or no linked owner user | Email uses the default-enabled behaviour. | Missing preference and unlinked owner tests |

Every current finance matrix rule containing `OWNER` has a corresponding preference-key mapping, guarded by a regression test. If a future OWNER rule is added without a mapping, owner delivery is skipped and a warning is logged rather than silently disappearing. Team-member preference enforcement and the other catalogue categories remain outside this Property Owner slice of #3858.
