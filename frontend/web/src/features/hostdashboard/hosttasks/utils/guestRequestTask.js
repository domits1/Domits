export const GUEST_REQUEST_SOURCE = 'guest_request';
export const GUEST_REQUEST_TASK_TYPE = 'Guest Experience';

const MAX_TITLE_TEXT_LENGTH = 60;

const toTitle = (text) => {
    const singleLine = String(text || '').replace(/\s+/g, ' ').trim();
    if (!singleLine) return 'Guest request';
    const shortened = singleLine.length > MAX_TITLE_TEXT_LENGTH
        ? `${singleLine.slice(0, MAX_TITLE_TEXT_LENGTH).trimEnd()}...`
        : singleLine;
    return `Guest request: ${shortened}`;
};

// The fields of the create form that a guest message fills in. The host still chooses the assignee,
// the due date and the priority.
export const buildGuestRequestDraft = (guestRequest) => ({
    title: toTitle(guestRequest.text),
    description: String(guestRequest.text || '').trim(),
    property_id: String(guestRequest.propertyId || ''),
    type: GUEST_REQUEST_TASK_TYPE,
    guest_id: String(guestRequest.guestId || ''),
    booking_id: String(guestRequest.bookingId || ''),
    source: GUEST_REQUEST_SOURCE,
});
