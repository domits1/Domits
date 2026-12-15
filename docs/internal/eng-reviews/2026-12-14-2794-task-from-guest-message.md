# feat(tasks): create a task from a guest message in the host chat (#2794, item 19)

Pull request: #4280
Issue: #2794
Reviewed commit: a8e70417a
Result: no blocking findings

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P2 (9/10) | taskService.js (`updateTask`, `toBackendPayload`) | The task page saves a task by sending the whole loaded task to `updateTask`. A task made from a guest message now loads with `guest_id`, `booking_id` and `source`. If `toBackendPayload` sent them, every edit of such a task would be refused with "These fields cannot be changed". | Fixed. The three fields are sent only by `createTask` (`toCreationLinks`) and stay out of `toBackendPayload`. A test checks that `updateTask` does not send them, and one checks that `createTask` does. |
| P2 (9/10) | taskService.js (`assertBookingLinks`), taskRepository.js (`getBookingOfHost`) | The ids come from the browser. Without a check, a host could store another host's booking id and guest id on a task, and the message on completion would go to that guest. | Fixed in this pull request. `createTask` looks the booking up under the signed-in host and refuses the request with a 400 when the booking is not the host's, when `guest_id` is not the booking's guest, when the task's `property_id` is not the booking's property, or when only one of the two ids is sent. Nothing is looked up for a task without links (an automation task). Tests cover each refusal. The pull request that messages the guest must repeat the check before it sends, because a task can later be moved to another property. |
| P2 (8/10) | CreateTaskModal.js, HostTasks.js | The property can still be changed in the filled-in form. The booking belongs to one property, so the server refuses another one with a 400, and the host sees only "Error creating task" after the attachments are already uploaded. | Fixed. The property field is locked once the task is linked to a guest's booking and the property name is known, and a line says why. Before the name is known the field stays open, so the host can still pick a property. Tests cover the locked, the not yet known and the hand-made cases. |
| P3 (7/10) | taskService.js | A task sent with the source `guest_request` but without the two ids is accepted. | Accepted. The ids are what the checks use, so the pull request that messages the guest must go by `guest_id` and `booking_id`, not by `source`. The tasks doc says so. |
| P3 (8/10) | ChatScreen.jsx (`canCreateTask`) | A WhatsApp or Channex conversation has no Domits guest id (its contact id is an external id), so a task linked to it would hold a wrong guest. | The button is only offered in a Domits conversation that has a booking and a property, on the host dashboard. Tests cover the guest dashboard, WhatsApp, Channex, no booking, no property and no handler. Tasks from those conversations are left for a later pull request. |
| P3 (7/10) | HostTasks.js | The create form opens from the route state. A refresh or the back button could open it again. | The state is cleared at once with `navigate(pathname, { replace: true, state: null })`. A test checks the call. |
| P3 (6/10) | HostTasks.js | The task also stores the property name, but the guest message only carries the property id. | The name is filled in from the loaded property options once they arrive. If the property is not among the options, the host picks one, because the field is required. A test checks that the name is sent. |
| P3 (5/10) | guestRequestTask.js | The `source` is chosen by the browser, and the server accepts any text. | Accepted. This is how the server already treats `source`. |

## Not in scope

- A badge or filter for tasks that came from a guest, and showing the guest or booking on the task (a later pull request).
- The message to the guest when the task is completed, including repeating the booking check before it sends, and a check that the task has not been moved to another property since.
- Creating a task from a WhatsApp or Channex conversation.
- Creating a task for a managed host (`asHostId`) from the chat.
- Choosing the assignee, the due date and the priority for the host. The host still fills these in the form.

## Behaviour

```
Host chat (Domits conversation, booking and property known)
   │  "Create task" on a message from the guest
   ▼
/hostdashboard/tasks   (route state: text, guestId, bookingId, propertyId)
   │  create form opens: title, description, property, type "Guest Experience"
   ▼
Host adds assignee and due date ──▶ POST: guest_id, booking_id, source "guest_request"
```
