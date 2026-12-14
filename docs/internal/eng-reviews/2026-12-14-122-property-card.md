# fix(property-card): icons for guests, bedrooms and bathrooms, the location instead of the description, arrows between photos (#122)

Pull request: #4263
Issue: #122
Reviewed commit: ad6eb8fe2
Result: no blocking findings

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P3 (8/10) | styles/sass/node-modules/swiper/modules/navigation.scss | The photo buttons showed the words "prev" and "next" next to the arrow. The style file set `content: 'prev'` and `content: 'next'` in the `swiper-icons` font, but that font is not loaded (Swiper 12 draws the arrow as an svg), so the words showed as plain text. | Fixed. The two `content` rules are removed. The arrow is the svg that Swiper adds, and the previous button turns it around. Only this card uses the Swiper navigation, so no other slider changes. |
| P3 (7/10) | AccommodationCard.js | The card showed "Bedroom(s)" and "Guest(s)" in words and had no bathrooms. | Fixed. Guests, bedrooms and bathrooms each show an icon and a number. The words are kept for screen readers (`aria-label` and `title`, for example "1 bathroom"). A missing count shows 0, as before. |
| P3 (7/10) | AccommodationCard.js | The description took the place the location should have. The list API already sends `propertyLocation` for each card, so no backend change is needed. | Fixed. The card shows "city, country". A part that is missing is left out. With no location the line is not shown, and the description is not shown either. |
| P3 (5/10) | AccommodationCard.js | The issue does not say whether the location should have an icon, or whether to show the street. | Accepted. The card shows a small place icon and the city and country only, so the exact address is not public. The pull request names this so a reviewer can change it. |
| P3 (5/10) | styles/sass/pages/home/Accommodations.scss | With three icons instead of two, the row no longer spreads over the card width. | Accepted. The icons are left-aligned with a fixed gap, like the examples in the issue. Not checked on every screen size; the screenshots in the pull request show the card. |

## Not in scope

- The same card on the guest wishlist and the home page changes with it, because they use the same component. The title, price, share and like buttons are not changed.
- Translating the icon labels. The card was never translated, and the other texts on it ("per night", "Share property") are English as well.
- The other items in #122.
