# feat(property-tasks): link a task to the guest and the booking it is about (#2794, item 19)

Pull request: #4276
Issue: #2794
Reviewed commit: c9908b304
Result: no blocking findings

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P2 (9/10) | Property_Task.js, 20261214_property_task_guest_booking_links.sql | The entity selects `guest_id` and `booking_id`, so every task read fails until the columns exist. If the code is deployed before the migration, the whole Tasks page breaks. | Handled in the run order. The `.sql` file says to run it before the code is deployed, on `test` first and then `main`, one statement at a time (Aurora DSQL allows one DDL statement per transaction). The pull request repeats the order. The columns are nullable, because DSQL cannot add a column with a default. |
| P2 (7/10) | taskValidator.js | The links are only checked for being text of 1 to 255 characters. Nothing checks that the booking belongs to this host, or that the guest belongs to the booking, so a host could store the id of any guest. | Accepted for this pull request, because nothing reads the links and nothing is sent to the guest yet. The pull request that shows the links and the one that messages the guest on completion must check that the booking belongs to the host and that the guest is the booking's guest before using them. |
| P3 (7/10) | taskValidator.js | Booking ids and guest ids are not all UUIDs (a test booking is called `obvious-test-101`; guests are Cognito ids), so a UUID check would reject real ones. | Accepted. Text only. |
| P3 (6/10) | taskService.js, editableTaskFields.js | A later update could change the guest or the booking of a task. | Fixed by leaving both out of the editable fields, so a `PATCH` that sends them is refused. A test and the tasks doc say so. |
| P3 (5/10) | Property_Task.js | No index on `guest_id` and `booking_id`. | Accepted. Nothing searches by them yet. |

## Not in scope

- The "Create task" button on a guest message, and showing the links on the task (the next pull request).
- The message to the guest when the task is completed (the pull request after that).
- Linking old tasks. Existing tasks keep empty links, and so do tasks made by automation or by hand.
- A migration runner. The `.js` file is the migration record; the `.sql` file is run by hand.
