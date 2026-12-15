# feat(tasks): tell the guest in the chat when their request is completed (#2794, item 19)

Pull request: #4304
Issue: #2794
Reviewed commit: 620dcbf89
Result: no blocking findings

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P1 (9/10) | messageService.js (`sendTaskCompletionMessage`) | The ids on a task come from the browser and were only checked on create. If the message were sent from the task's ids alone, a task linked to another host's booking, or moved to another property, would message the wrong guest. | Fixed. UnifiedMessaging loads the booking itself and refuses with a 403 unless its host, guest and property all equal the task's. Tests cover another host, another guest and another property, and check nothing is stored or published. |
| P2 (9/10) | AWS, property-tasks Lambda role | The tasks Lambda has to invoke `UnifiedMessaging`. Without the permission the call fails, and the guest is never told. | Checked, no change needed. In the Lambda console (Configuration, Permissions, Resource summary, AWS Lambda) the execution role `General-Lambda-Function` allows `lambda:InvokeFunction` on all resources, through the managed policy `General-Lambda-Function`, statement `VisualEditor0`. The role is shared with `AutomatedMessaging`. If the call is ever refused, the failure is logged and the task is still completed, so nothing breaks for the host. |
| P2 (8/10) | taskGuestMessageService.js | A task with the source `guest_request` but without both ids is accepted by the create check. | Fixed as the reviews of the earlier pull request asked: the message goes by `guest_id` and `booking_id`, not by `source`. A test covers a `guest_request` task without links. |
| P2 (8/10) | messageService.js, messageRepository.js | A task can be reopened and completed again, and two people can complete it at the same moment. | One message per task: `platformMessageId` is `property-task-completed:<task id>`, which has a unique index per thread, and the task side only notifies the request that won the completion write. A test checks a second call sends and publishes nothing. |
| P3 (7/10) | taskService.js | The message is sent after the task is saved, so a failure cannot roll the completion back. | Accepted. The failure is logged with the task id, and the host's request still succeeds. The host is not told, and nothing retries. |
| P3 (7/10) | taskGuestMessageService.js | The text is English only, because the server does not know the guest's language. | Accepted. It says "request", never "task", and a test checks both. Translated texts need the guest's language, which is a later pull request. |
| P3 (6/10) | messageService.js | The booking status is not checked, so a guest of a cancelled booking would still get the message. | Accepted. A request is only created from a booking the host has open in the chat. A status rule needs the list of statuses, which is not decided. |
| P3 (6/10) | index.js | The internal event handling was repeated for the automation event and the new event. | The shared try and catch is now `deliverInternalMessage`, used by both. The automation event keeps its answers, and a test checks both events and the error answers. |

## Run order (AWS)

1. AWS: nothing to change. The execution role `General-Lambda-Function` already allows `lambda:InvokeFunction` on all resources (checked in the console on 2026-12-15). No new environment variable is needed, because the function name defaults to `UnifiedMessaging`.
2. Deploy `UnifiedMessaging` and `property-tasks` (the usual deploy after the merge). Order does not matter for safety: until both are deployed, a completion logs an error and sends no message.
3. Check once: complete a task made from a guest message and see the message in the guest's chat.

## Not in scope

- A message in the guest's language, and a status rule for the booking.
- Telling the host that the message was sent or failed, and a retry.
- A task that is reopened: it does not send a second message, and nothing tells the guest.
- A guest button to ask for something. The guest still writes a normal message.

## Behaviour

```
Task completed (this request won the write) ──▶ task has guest_id and booking_id? ──no──▶ stop
        │ yes
        ▼
UnifiedMessaging: booking.hostid == task host, booking.guestid == guest_id, booking.property_id == task property?
        │ no ──▶ 403, logged, nothing stored
        │ yes
        ▼
message already stored for this task? ──yes──▶ stop (reused)
        │ no
        ▼
store one automated message host → guest in the booking's chat, update the thread, publish it live
```
