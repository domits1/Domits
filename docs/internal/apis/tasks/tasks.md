# Tasks: notifications

Email notifications for the host dashboard Tasks module (issue #3510). This page covers notifications only, not the rest of the tasks API. Which fields a task update may change is in [task-updates.md](task-updates.md).

## What is sent today

| Event | Who is emailed | Setting that controls it | Sent when |
|---|---|---|---|
| Task assigned | The assignee (a team member) | The assignee's own `notif_email_assigned` | A task is created with an assignee, or an update changes the assignee to someone new |
| Task completed | The host | The host's own `notif_email_completed` | A **team member** moves a task to Completed. A host who completes their own task is not emailed |
| Task due soon | The assignee, or the host when there is no assignee or the assignee cannot be emailed (not an active team member) | The recipient's own `notif_email_due_soon` | A scheduled sweep finds an open task that is due within the next 24 hours and has not been emailed about its current due date. One email each time the due date changes |
| Task overdue | The assignee, or the host when there is no assignee or the assignee cannot be emailed (not an active team member) | The recipient's own `notif_email_overdue` | A scheduled sweep finds an open task that went past its due date in the last 24 hours and was never emailed (the first email), or one that was last emailed 2 or more days ago and has had fewer than 4 overdue emails (a reminder) |
| Task approved | The assignee, or the host when there is no assignee | None. It is always sent, and there is no Settings toggle for it | A host or manager approves a completed task |
| Task rejected | The assignee, or the host when there is no assignee | None. It is always sent, and there is no Settings toggle for it | A host or manager rejects a completed task, which reopens it as In progress |

Re-saving the same assignee, unassigning, completing an already completed task, and any other status change send nothing. A task gets at most 4 overdue emails: the first one, then a reminder every 2 days, at most 3 reminders. Reminders stop when the task is completed or cancelled, and a task that was escalated by hand after its due date is skipped, so nobody gets both. A task escalated before its due date still gets the overdue emails once it goes late.

## Settings

- Stored in the `host_settings` table, written by the `host-settings` Lambda. There is one row per **logged-in user**, keyed by their Cognito username, so a team member has their own row.
- The email settings (assigned, due soon, overdue, completed) and the in-app setting default to **on**. `notif_email_due_soon` is a nullable column, and an empty value counts as on, so users who saved settings before it existed keep getting the email. The SMS setting defaults to **off**, and nothing reads it yet. A user with no saved row gets these defaults.
- Only **active** team members can be assigned a task and emailed. Someone whose invite is still pending (or who has left the team) cannot be assigned a task (the API answers 400) and gets no "Task assigned" email. The manual Escalate email looks the assignee up without checking this, so it is not covered.
- Users change them in **Tasks → Settings → Notifications**. "Task assigned to me", "Task due soon", "Task overdue" and "Task completed" are live. "Enable notifications" switches the in-app notifications. Only "Urgent tasks only" (SMS) is disabled and tagged "Coming soon".
- The page blocks **Save** until the settings have loaded. A save sends every field, so saving over defaults that never loaded would overwrite a saved opt-out. If the load fails, an alert says so, and if a save fails, a message says so and the Save button stays available.

## How it works

```
createTask / updateTask (property-tasks)
        │  task is saved and the activity is logged first
        ▼
notifyTaskAssigned / notifyTaskCompleted     business/service/taskNotificationService.js
        │  read the recipient's host_settings row; opted out → stop
        ▼
EmailNotificationService (existing Lambda)   payload: { body: { toEmail, subject, body } }
```

- `updateTask(hostId, taskId, updateData, { actorIsTeamMember })` takes the option from the controller, which fills it from `isPOM` (derived server-side from the token and team membership, never from the request body).
- The completed email looks the host's address up through the `GetUserInfo` Lambda, as the escalation email does.
- Completing a task is written with `UPDATE ... WHERE status <> 'Completed'` (`updateTaskUnlessCompleted`). If two people complete the same task at the same moment, one wins; the other changes nothing, logs no activity and sends no email, so the host gets exactly one completion email.

### The message to the guest

```
updateTask (property-tasks)  ── status changes to Completed, and this request won the write ──┐
        │  only a task with guest_id AND booking_id (the ids decide, not the source)          │
        ▼                                                                                     │
notifyGuestRequestCompleted    business/service/taskGuestMessageService.js                    │
        │  invokes UnifiedMessaging: { source: "domits.property-tasks",                       │
        │     action: "SEND_TASK_COMPLETION_MESSAGE", detail: { taskId, hostId, bookingId,    │
        │     guestId, propertyId, content } }                                                │
        ▼                                                                                     │
MessageService.sendTaskCompletionMessage     UnifiedMessaging/business/messageService.js ◀────┘
        │  loads the booking; its host, guest and property must all equal the task's, else 403
        │  finds or creates the booking's thread, stores ONE automated message host → guest
        ▼  (platformMessageId "property-task-completed:<taskId>"), updates the thread, publishes it live
guest sees it in the chat of the booking
```

- The text says "request", never "task", because the guest does not know about tasks. It is English only, because the server does not know the guest's language.
- It is sent whoever completes the task (the host or a team member), once per task. A task that is completed again after a reopen does not send a second message, because the message id contains the task id.
- A task that was moved to another property before it was completed sends nothing, because the task's property no longer equals the booking's property. The refusal is logged.
- The task is saved before this runs. A failed or refused message is logged and does not fail the request, so the host is not told. The booking status is not checked.
- The tasks Lambda invokes `UnifiedMessaging` (`lambda:InvokeFunction`). Its role `General-Lambda-Function` already allows this on all resources, so no AWS change is needed. The function name is read from `UNIFIED_MESSAGING_LAMBDA_NAME` and defaults to `UnifiedMessaging`.

### The overdue sweep

```
EventBridge Scheduler  ── {"task":"notify-overdue-tasks","limit":20} ──▶ property-tasks (index.js)
        │  only events with no httpMethod; API Gateway requests are refused
        ▼
taskOverdueService.notifyOverdueTasks      business/service/taskOverdueService.js
        │  getOverdueTasksToNotify: open, past due, not escalated after its due date, not legacy, and either
        │     never emailed and due within the last 24 hours (first email), or
        │     last emailed 2+ days ago with fewer than 4 emails so far (reminder)
        │  for each task: claimOverdueNotification (UPDATE ... WHERE overdue_last_notified_at is still the value read)
        │     lost the claim → skip; won it → notifyTaskOverdue
        ▼
notifyTaskOverdue → recipient's notif_email_overdue → EmailNotificationService
```

- The claim comes **before** the email, so overlapping runs cannot send twice. The cost is that a failed email is not retried.
- `limit` defaults to 20 and is capped at 100.
- The **first** email goes only to tasks that went overdue in the last 24 hours. That stops the first run from emailing about every old unfinished task. The cost is that a task more than a day overdue when the sweep first sees it never gets a first email, so if the schedule is off or failing for over a day, those tasks are skipped. Reminders are not limited by this window.
- Reminders are sent every 2 days after the last email, up to 4 emails in total. The three numbers (`FIRST_EMAIL_WINDOW_MS`, `REMINDER_INTERVAL_MS`, `MAX_OVERDUE_EMAILS`) are constants in `taskRepository.js`. A reminder's subject starts with "Reminder, task still overdue".
- Tasks that were never emailed are picked before reminders, so a backlog of reminders cannot delay a first email.
- Reminders go to whoever is the assignee at that moment, so a reassigned task reminds the new assignee.
- The query covers every host. It is a system job, so there is no token: the caller needs `lambda:InvokeFunction` on the Lambda.

### The due soon sweep

```
EventBridge Scheduler  ── {"task":"notify-due-soon-tasks","limit":20} ──▶ property-tasks (index.js)
        │  only events with no httpMethod; API Gateway requests are refused
        ▼
taskDueSoonService.notifyDueSoonTasks      business/service/taskDueSoonService.js
        │  getDueSoonTasksToNotify: open, due within the next 24 hours, not legacy, and
        │     not yet emailed about the task's current due date (due_soon_notified_for)
        │  for each task: claimDueSoonNotification (UPDATE ... WHERE due_date is still the value read
        │     and due_soon_notified_for is not already that date)
        │     lost the claim → skip; won it → notifyTaskDueSoon
        ▼
notifyTaskDueSoon → recipient's notif_email_due_soon → EmailNotificationService
```

- It shares the claim-then-email loop (`sweepTasks`), the recipient rule and the 20 / 100 `limit` with the overdue sweep, but runs as its own scheduled event, so each can be switched off on its own.
- What is stored is the **due date that was emailed about**, not a time. A task whose due date is moved gets one more email for the new date. Only the latest emailed date is stored, so if the due date goes from A to B and back to A, the task is emailed again for A.
- "A day early" means the first sweep that runs once the task is within 24 hours of its due date. With the schedule at every 15 minutes, that is between 24 hours and 23 hours 45 minutes before.
- A task created with a due date less than 24 hours away is emailed on the next sweep, as well as getting its "Task assigned" email.
- Escalated tasks are **not** skipped here. Any open task can be escalated, so a task escalated early can still get a due soon email, and an escalated task whose due date is moved into the future can too.
- The claim comes before the email, so a failed email is not retried.

### In-app notifications

When an email is sent for a task being assigned, completed or overdue, an **in-app notification** is also stored for the same person who gets the email: the assignee for "assigned", the host for "completed", and the assignee for "overdue", or the host when there is none or the assignee is not an active team member. It is stored whether or not they turned that email off, and it is skipped when they turned in-app notifications off (`notif_inapp_enabled`, on by default).

```
notifyTaskAssigned / notifyTaskCompleted / notifyTaskOverdue
        │  read the recipient's host_settings row
        │  notif_inapp_enabled on (the default) and the recipient has a user id?
        ▼
createNotification (INSERT ... ON CONFLICT DO NOTHING)   data/taskNotificationRepository.js
        │  task_notification row: id = <event>:<task id>:<user id>:<marker>
        ▼
GET   ?action=notifications               the 30 newest, with the unread count
PATCH ?action=notification-read&id=...    one notification
PATCH ?action=notifications-read-all
```

- The row id is the primary key and the dedupe key. The marker is the update time for "assigned", the completion time for "completed" and the email number for "overdue" (1 for the first, 2 for the first reminder, and so on). Storing the same event for the same person twice does nothing: `createNotification` answers true when it stored the row and false when it was already there.
- A failure to store a notification is logged as `Failed to store in-app notification for task <id>` and never stops the email.
- Someone with no user id yet, such as an invitee who has not accepted, has nobody to show it to, so nothing is stored for them.
- The endpoints use the signed-in person's own username, never the host id they may be acting for, and every query is limited to that user. A person cannot read or mark anyone else's notifications, and a host and a team member each see their own.
- The bell is in the Tasks page header (`NotificationBell.js`). It loads the notifications when the page opens and again every 60 seconds, and shows an unread badge (99+ at most), the list, "Mark all as read", and "No notifications yet." when there are none. When loading fails it shows "Couldn't load your notifications." with "Try again". If the server answers OK but with something that is not a list of notifications, which is what an API without these endpoints does, the bell shows the same message and the rest of the page keeps working.
- The "Enable notifications" toggle in Settings switches in-app notifications on and off for the signed-in person.

## Approving and rejecting a completed task

- **Who:** the host, an Admin, and the manager roles (General, Reservation, Guest Experience, Financial, Distribution, Revenue and Sales Manager, and Property Operations Manager). Anyone else gets a 401. The role comes from the signed-in user's token, never from the request. A manager cannot approve or reject a task assigned to them (also a 401), so nobody reviews their own work. A task that is not found under the host answers 404. A manager reviewing under a host sends `asHostId`, as the other task calls do.
- **Approve** sets `property_task.approved_at`. **Reject** sets the status to In progress and clears the completed date, so the assignee can complete it again. Both are one `UPDATE ... WHERE status = 'Completed' AND approved_at IS NULL`, so two people deciding at once cannot both succeed, and an approved task cannot be rejected.
- Moving a task to a different status clears `approved_at`, so completing it again needs a new approval. A normal task update cannot set `approved_at`, so nobody can approve a task by editing it.
- Each decision is recorded in the `property_task_activity` table (`TASK_APPROVED` or `TASK_REJECTED`, with the person who decided) and emailed to the assignee, or to the host when there is none. There is no reason text yet. If the email cannot be sent, the decision still stands and the failure is logged.
- **Before deploying:** add the column with `backend/ORM/migrations/20261026_property_task_approved_at.sql`, on `main` and `test`, one statement at a time. The entity reads it, so every task query fails until it exists. The rollback file drops it again.

## Failure behaviour

- The task is already saved when the email is sent. A failed lookup or send is logged as `Failed to send task assigned notification for task <id>` (or `task completed`, `task overdue`, `task due soon`) and **never fails the task request**.
- There is no retry, no delivery record, and no message to the user when an email fails. For overdue, the task is marked as emailed before the email goes out, so a failed overdue email is **not** retried straight away. It counts as one of the 4, and the next reminder comes 2 days later.
- If the overdue or the due soon sweep itself fails (for example the database is down), the error is logged and the invocation fails, so it shows up in the Lambda's error metrics. A single failed email does not do this: that is logged and the sweep carries on.
- The email calls are synchronous Lambda invokes with no timeout, so a slow email service slows the task request.

## Turning on the overdue sweep

The code is inert until these are done, in this order. They are manual AWS steps.

1. **Add the columns before the code is deployed.** `property_task.overdue_last_notified_at` and `property_task.overdue_notify_count` are in the entity, so every task query fails with "column does not exist" until they exist. Run `backend/ORM/migrations/20261019_property_task_overdue_notified.sql` as the `admin` user, `test` schema first, then `main`, one statement at a time. The rollback file drops the column again. Not verified: whether Aurora DSQL allows `DROP COLUMN`. An unused nullable column is harmless to leave.
2. In the `property-tasks` Lambda, raise the timeout (a sweep makes several sequential calls per task) and set asynchronous retries to 0.
3. Create the scheduler role and the schedule from `backend/infrastructure/task-overdue/`. The schedule file is created `DISABLED`.
4. After deployment, invoke the Lambda once by hand with `{"task":"notify-overdue-tasks","limit":1}` on an overdue test task and check the email and the column.
5. Enable the schedule.

## Turning on the due soon sweep

Do the overdue steps above first: the Lambda timeout, async retries and the scheduler role are shared. Then, in this order:

1. **Add the columns before the code is deployed.** `property_task.due_soon_notified_for` and `host_settings.notif_email_due_soon` are in the entities, so every task query and every settings read fails with "column does not exist" until they exist. Run `backend/ORM/migrations/20261023_task_due_soon.sql` as the `admin` user, `test` schema first, then `main`, one statement at a time. The `test` schema has no `host_settings` table, so `notif_email_due_soon` is added to `main` only. The rollback file drops the columns again.
2. Create the schedule from `backend/infrastructure/task-due-soon/schedule.json`. It is created `DISABLED` and reuses the overdue scheduler role.
3. After deployment, invoke the Lambda once by hand with `{"task":"notify-due-soon-tasks","limit":1}` on an open test task due within 24 hours and check the email and `due_soon_notified_for`.
4. Enable the schedule.

## Turning on in-app notifications

**Create the table before the code is deployed.** The `Task_Notification` entity is registered with the ORM, and the three new endpoints read the table, so they fail until `task_notification` exists. Run `backend/ORM/migrations/20261020_task_notification.sql` as the `admin` user, one statement at a time, `test` schema first and then `main`. The index on `main.task_notification (user_id)` is created with `CREATE INDEX ASYNC`: run it last, then run the `sys.jobs` query in the same file until the job shows as completed. The rollback file drops the table.

The bell needs the server part to be deployed first. Until then it shows "Couldn't load your notifications."

## Not built yet

- SMS and push channels, in-app notifications for due soon, reassigned, status-changed and deadline-changed events, quiet hours, daily digests, reminders other than due soon and overdue, retries and a delivery log.

## Where the code is

| Layer | File |
|---|---|
| Routing | `backend/functions/property-tasks/index.js` (the scheduled `notify-overdue-tasks` and `notify-due-soon-tasks` events; the `notifications`, `notification-read` and `notifications-read-all` actions) |
| Controller | `backend/functions/property-tasks/controller/controller.js` (`updateTask`, `runOverdueSweep`, `runDueSoonSweep`, `getNotifications`, `markNotificationRead`, `markAllNotificationsRead`) |
| Business | `backend/functions/property-tasks/business/service/taskNotificationService.js`, `taskOverdueService.js`, `taskDueSoonService.js`, `taskSweep.js`, `taskService.js`, `taskInAppNotificationService.js` |
| Data | `backend/functions/property-tasks/data/taskRepository.js` (`getHostSettings`, `getOverdueTasksToNotify`, `claimOverdueNotification`, `getDueSoonTasksToNotify`, `claimDueSoonNotification`), `taskNotificationRepository.js` |
| Schema | `backend/ORM/models/Property_Task.js`, `backend/ORM/models/Host_Settings.js`, `backend/ORM/migrations/20261019_property_task_overdue_notified.*`, `backend/ORM/migrations/20261023_task_due_soon.*`, `Task_Notification.js`, `backend/ORM/migrations/20261020_task_notification.*` |
| Schedule | `backend/infrastructure/task-overdue/`, `backend/infrastructure/task-due-soon/` |
| UI | `frontend/web/src/features/hostdashboard/hosttasks/components/SettingsView.js`, `NotificationBell.js`, `services/notificationService.js` |
| Tests | `backend/test/property-tasks/` (`taskNotificationService`, `taskOverdueService`, `taskDueSoonService`, `taskRepository.overdue`, `taskRepository.dueSoon`, `taskService.assignment`, `taskService.completionNotification`, `controller.updateTask`, `controller.runOverdueSweep`, `controller.notifications`, `taskInAppNotificationService`, `taskNotificationRepository`, `index`), `SettingsView.test.js`, `NotificationBell.test.js` and `notificationService.test.js` |
