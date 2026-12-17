# #3099 Choose the properties of an Elite website while creating it

Branch: `elite-site-create-properties`, on `elite-site-template-choice` (#4113). Issue: #3099. Reviewed commit: 0d26da834, then b184f728a, 5a5bf3ddb, 3f86818a6, 2b8f2db15 and 147c71b01 after a team review, each before it was made. Result: no blocking findings left.

When the Elite card is picked, the website builder has a step 3 "Choose your properties". The main property from step 1 stays first; the host adds up to 11 more of his live listings, removes them and changes their order, and the website is created with that list. Everything stays editable in the editor.

```
Elite card picked ─▶ step 3: main property first, Add (live only, at most 11 more), Remove, Up, Down
        │ Build my website (off until the plan is read; the listing, the steps, Refresh preview and Open editor
        │ locked until the whole build is done; a second click in the same moment is ignored)
        ▼
nothing chosen ─────────────────────────────────▶ build as before
chosen ─▶ read the listings again ─ one not live or the read fails ─▶ stay on step 3, say which, create nothing
        │ all still live
        ▼
preview, then one draft write with the list (upsertWebsiteDraft, list from applySitePropertiesEdit as the editor saves;
        the server checks that every listed property is the host's, the size and the addresses)
        │ saved ─▶ "Website built and ready for review."
        │ refused ─▶ nothing changes, a draft keeps the list it had; the reason shows under the preview
```

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P1 (9/10) | useWebsiteBuilderSiteProperties.js | Nothing new may be trusted from the browser. | Closed: the list goes through the editor's `applySitePropertiesEdit` and `upsertWebsiteDraft`, so the server runs the same checks as for the editor (the host's own listings, at most 12, addresses); the Elite plan decides at publish whether the other properties are published. |
| P2 (9/10) | WebsiteBuilderPage.js | A listing that goes offline between picking and creating. | Partly closed: the listings are read again just before creating; a chosen listing that is no longer live, or a read that fails, stops on step 3 with a message and creates nothing. Between that read and the save the window stays open (Not closed below). |
| P2 (9/10) | WebsiteBuilderPage.js | The draft was written twice, first with empty overrides, then with the list; on Refresh preview a failed second write lost the list the host had (team review). | Fixed in b184f728a: the draft and the list are saved in one write; a refused write changes nothing and shows the server's reason. The test of a plan refusal the draft handler never gives is gone, and the tests use what the services really answer (5a5bf3ddb). |
| P2 (8/10) | WebsiteBuilderPage.js | A double click on create. | Closed: a ref ignores a second start while a build runs. After the team review (3f86818a6, 147c71b01) the listing, the build button of step 2, step 3, Refresh preview and every Open editor stay locked until the whole build is done, also while a refresh checks the listings again with the old preview on screen. |
| P2 (8/10) | WebsiteBuilderPage.js | Build my website was on while the plan was still read (team review). | Fixed in 2b8f2db15: it stays off until the plan is read; when the read fails, Try again on the Elite card reads it again. |
| P3 (7/10) | websiteBuilderSiteProperties.js | The addresses are suggested from the titles; the host can't change them in this step. | Accepted: they are the editor's suggestions and can be changed in the editor. |
| P3 (6/10) | editor/websiteEditorSiteProperties.js | When the server refuses a listing as not the host's, the editor's message mentions "Update live site", also for a website that was never published. | Accepted: the same message as in the editor. |

Checks: 10 of 10 guards broken on purpose turned a test red (a listing that is not live added, no limit of eleven, no check before creating, the list not saved, no editor after a failed save, no double click guard, the choice kept for another main listing, the step for every host, a list saved without a choice, the step open while saving); the double click test first passed without the guard and now clicks twice before React renders. After the team review 6 of 6 (two writes again, the preview Open editor, the My websites Open editor, the listing, the Essentials build button after the preview, a build before the plan is read); the preview Open editor first survived, because the save itself locked it, and a test now pins the refresh window. Web `npm test`: 351 suites and 5304 tests green, 6 skipped as on acceptance.

## Not closed

- A chosen listing that goes offline between the check before creating and the save: the server takes it into the draft, and the editor flags it and blocks publishing, as it does today.

## Not in scope

- Editing the addresses in the builder; the editor does that.
- One shared check of a listing's status for the builder and the editor.
