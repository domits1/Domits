# #3099 Choose the properties of an Elite website while creating it

Branch: `elite-site-create-properties`, on `elite-site-template-choice` (#4113). Issue: #3099. Reviewed commit: 0d26da834, before it was made. Result: no blocking findings.

When the Elite card is picked, the website builder has a step 3 "Choose your properties". The main property from step 1 stays first; the host adds up to 11 more of his live listings, removes them and changes their order, and the website is created with that list. Everything stays editable in the editor.

```
Elite card picked ─▶ step 3: main property first, Add (live only, at most 11 more), Remove, Up, Down
        │ Build my website (locked until the whole build is done; a second click in the same moment is ignored)
        ▼
nothing chosen ─────────────────────────────────▶ build as before
chosen ─▶ read the listings again ─ one not live or the read fails ─▶ stay on step 3, say which, create nothing
        │ all still live
        ▼
preview, then the draft as before (upsertWebsiteDraft)
        ▼
applySitePropertiesEdit + upsertWebsiteDraft, as the editor saves (the server checks the plan, the owner and the listings)
        │ saved ─▶ "Website built and ready for review."
        │ refused ─▶ the draft stays; the editor opens with a message to add the properties under Properties
```

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P1 (9/10) | useWebsiteBuilderSiteProperties.js | Nothing new may be trusted from the browser. | Closed: the list goes through the editor's `applySitePropertiesEdit` and `upsertWebsiteDraft`, so the server runs the same checks as for the editor (Elite plan, the host's own listings, at most 12, addresses). |
| P2 (9/10) | WebsiteBuilderPage.js | A listing that goes offline between picking and creating. | Closed: the listings are read again just before creating; a chosen listing that is no longer live, or a read that fails, stops on step 3 with a message and creates nothing. Between that read and the save the window is short; the server then takes the listing into the draft and the editor flags it and blocks publishing, as it does today. |
| P2 (9/10) | WebsiteBuilderPage.js | The list save fails after the draft is created, for example a host who downgraded in between. | Closed: the draft stays, and the editor opens with a message that stays until it is closed: "Your website was created, but its other properties could not be saved." with the reason and where to add them. |
| P2 (8/10) | WebsiteBuilderPage.js | A double click on create. | Closed: a ref ignores a second start while a build runs, and the step stays locked until the list is saved (found by this review: it was unlocked while the draft and the list were saved). |
| P3 (7/10) | websiteBuilderSiteProperties.js | The addresses are suggested from the titles; the host can't change them in this step. | Accepted: they are the editor's suggestions and can be changed in the editor. |
| P3 (6/10) | editor/websiteEditorSiteProperties.js | When the server refuses a listing as not the host's, the editor's message mentions "Update live site", also for a website that was never published. | Accepted: the same message as in the editor. |

Checks: 10 of 10 guards broken on purpose turned a test red (a listing that is not live added, no limit of eleven, no check before creating, the list not saved, no editor after a failed save, no double click guard, the choice kept for another main listing, the step for every host, a list saved without a choice, the step open while saving); the double click test first passed without the guard and now clicks twice before React renders. Web `npm test`: 348 suites and 5202 tests green, 6 skipped as on acceptance.

## Not in scope

- Editing the addresses in the builder; the editor does that.
- One shared check of a listing's status for the builder and the editor.
