# feat(tasks): create a task from a guest message in the host chat (#2794, item 19)

Pull request: #
Issue: #2794
Reviewed commit:
Result: no blocking findings

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P2 (9/10) | taskService.js (`updateTask`, `toBackendPayload`) | The task page saves a task by sending the whole loaded task to `updateTask`. A task made from a guest message now loads with `guest_id`, `booking_id` and `source`. If `toBackendPayload` sent them, every edit of such a task would be refused with "These fields cannot be changed". | Fixed. The three fields are sent only by `createTask` (`toCreationLinks`) and stay out of `toBackendPayload`. A test checks that `updateTask` does not send them, and one checks that `createTask` does. |
| P2 (7/10) | HostTasks.js, Messages.js | The ids come from the conversation the host has open, but the server still does not check that the booking belongs to this host or that the guest belongs to the booking, so a hand-made request could store the id of any guest. | Accepted for this pull request, as recorded in the first pull request: nothing reads the links back and nothing is sent to the guest yet. The pull request that messages the guest on completion must check both before it sends anything. |
| P3 (8/10) | ChatScreen.jsx (`canCreateTask`) | A WhatsApp or Channex conversation has no Domits guest id (its contact id is an external id), so a task linked to it would hold a wrong guest. | The button is only offered in a Domits conversation that has a booking and a property, on the host dashboard. Tests cover the guest dashboard, WhatsApp, Channex, no booking, no property and no handler. Tasks from those conversations are left for a later pull request. |
| P3 (7/10) | HostTasks.js | The create form opens from the route state. A refresh or the back button could open it again. | The state is cleared at once with `navigate(pathname, { replace: true, state: null })`. A test checks the call. |
| P3 (6/10) | HostTasks.js | The task also stores the property name, but the guest message only carries the property id. | The name is filled in from the loaded property options once they arrive. If the property is not among the options, the host picks one, because the field is required. A test checks that the name is sent. |
| P3 (5/10) | guestRequestTask.js | The `source` is chosen by the browser, and the server accepts any text. | Accepted. This is how the server already treats `source`. |

## Not in scope

- A badge or filter for tasks that came from a guest, and showing the guest or booking on the task (a later pull request).
- The message to the guest when the task is completed, including the check that the guest belongs to the booking.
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
