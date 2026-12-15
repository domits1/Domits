import { buildGuestRequestDraft } from './guestRequestTask';

const REQUEST = { text: 'Extra pillow please', guestId: 'guest-9', bookingId: 'booking-7', propertyId: 'prop-1' };

describe('buildGuestRequestDraft', () => {
    test('fills in the guest experience task, its links and the source', () => {
        expect(buildGuestRequestDraft(REQUEST)).toEqual({
            title: 'Guest request: Extra pillow please',
            description: 'Extra pillow please',
            property_id: 'prop-1',
            type: 'Guest Experience',
            guest_id: 'guest-9',
            booking_id: 'booking-7',
            source: 'guest_request',
        });
    });

    test('shortens a long message in the title and keeps all of it in the description', () => {
        const text = `${'a'.repeat(70)}\nsecond line`;
        const draft = buildGuestRequestDraft({ ...REQUEST, text });

        expect(draft.title).toBe(`Guest request: ${'a'.repeat(60)}...`);
        expect(draft.description).toBe(text);
    });

    test('puts a message on one line in the title', () => {
        expect(buildGuestRequestDraft({ ...REQUEST, text: 'Extra\n\n  pillow' }).title).toBe('Guest request: Extra pillow');
    });

    test('uses a plain title when the message has no text', () => {
        expect(buildGuestRequestDraft({ ...REQUEST, text: '   ' }).title).toBe('Guest request');
    });
});
