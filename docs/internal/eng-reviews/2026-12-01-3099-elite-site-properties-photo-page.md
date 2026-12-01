# #3099 Show the photos of a property on its own Elite photo page

Branch: `elite-site-properties-photo-page`, from `acceptance`. Issue: #3099. Reviewed before every commit, each guard broken on purpose, then a second review.

```
/properties/<slug>  ── "View all photos" (only with a real photo) ──▶ /properties/<slug>/photos?<same stay>
                                                                          │
     photo page: light header "Photos of <name>", crumbs Our properties / <name> / Photos
                 every real photo of that property, still, in the Elite gallery layout
                 a photo ──▶ photo browser at that photo
                 "Back to <name>" ──▶ /properties/<slug>?<same stay>
```

| Risk | Where it is closed |
|---|---|
| Photos of another property, or of the site's own property | The page takes the model of the property on the path, built from its own snapshot, as the property page does. |
| A placeholder or empty photo in the list | `listElitePropertyPhotoSlots` keeps only real photos and keeps each photo's own index, so the photo browser opens at the photo that was clicked. |
| More than the six photos of the site's gallery | The site's content overrides cut `media.galleryImages` to the six gallery slots for every property. `buildWebsiteTemplateModel` now also keeps every photo of the listing in `media.listingGalleryImages`, and the photo page gets the six slots as the site shows them followed by the other photos (`withEveryListingPhoto`), for the page and the photo browser alike. The rest of the site keeps its six. |
| Rotation of the site's photos moving the photos of the page | The page turns rotation off for its own model, as the Elite accommodation page does. |
| A property without photos | The property page has no "View all photos"; the photo page itself says the property has no photos yet and leads back. |
| The stay chosen on the property page lost on the way | The photos link and the way back keep the dates and guests of the address. |
| Other templates than Panorama | Unchanged: every property path keeps the Accommodation page. |

Not closed: the photo page has no price card or Book. On acceptance the photos path still showed the old Accommodation page with a price card and Book; a guest now books from the property page, one click back. The photo browser opens at a photo that is too early when the list has empty entries before it, because the template limits the index by the non-empty entries only; the gallery of the site pages has the same behaviour.

The request page tests of the price card used `/properties/<slug>/photos` to reach a price card of a property; that card no longer exists on Panorama, so they now use the Accommodation page of the site, which still has it.

Guards broken on purpose: 14 of 15 caught in the first round; rotation turned back on survived, and a test for it now catches it. The second review found that a property with more than six photos showed only six, because the tests built the model without the content overrides; a routed test with eight photos now covers the page and the photo browser, and the three guards of that fix are caught (18 of 18). The quote panel check of the price card, broken once on its new page, is caught too. Checked in Chrome at 390 and 1280 pixels wide with a faked render answer: no horizontal scroll, the Elite header, crumbs, gallery and closing section in place.
