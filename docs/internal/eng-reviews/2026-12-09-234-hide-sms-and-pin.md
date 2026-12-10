# chore(settings): hide the SMS and PIN placeholders on the privacy and security page (#234)

Pull request: (to be opened)
Issue: #234
Reviewed commit: uncommitted changes on top of c560050c8 (staged diff, 4 files)
Result: no blocking findings

The host Privacy & Security page (`/hostdashboard/settings/privacy-security`) showed an SMS row with "Coming soon: SMS sign-in." and a whole PIN section with "Coming soon.". Neither does anything yet. Both are now hidden. Email, Authenticator app and Password are unchanged.

## What changed

- `HostSettingsPrivacySecurity.jsx` declares `SHOW_AUTH_SMS = false` and `SHOW_PIN_SECTION = false`. This follows the existing `SHOW_*` pattern (`SHOW_AUTH_MFA`, `SHOW_PREF_FORMATS` in `GuestSettings.js`, `HostSettingsPersonalData.jsx` and `HostSettings.js`). The page passes `showAuthSms={SHOW_AUTH_SMS}` to `AuthenticationStatusSection` and wraps the PIN `<section>` in `{SHOW_PIN_SECTION && (...)}`.
- `AuthenticationStatusSection.jsx` takes a required `showAuthSms` prop and renders the SMS row only when it is true.
- The note under the SMS row did two jobs: it showed the "Coming soon" text, or the error text when a lookup failed. It is now split into two named conditions. The error text still shows when the profile or MFA lookup fails, because it explains the "Unavailable" pills on Email and Authenticator app. "Coming soon" only shows when SMS is shown and nothing failed.
- Nothing is deleted. The translation keys (`pinSection`, `pin.comingSoon`, `auth.sms`, `auth.comingSoon`) stay, and so do the `useUserProfile` requests. Email and the Authenticator app still need `currentAuthenticatedUser` and `getPreferredMFA`, so no request can be skipped.

```
mfaUnavailable  showAuthSms   SMS row   note
--------------  -----------   -------   ----
false           false         hidden    none                 (production now)
true            false         hidden    error text
false           true          shown     Coming soon: SMS sign-in.
true            true          shown     error text
```

## Tests

- 7 tests failed before the implementation and all 15 passed after it, across `AuthenticationStatusSection.test.jsx` and `HostSettingsPrivacySecurity.test.jsx`.
- The 5 existing component tests now run with `showAuthSms: true`, so they cover the path where SMS is turned back on.
- 3 new component tests cover `showAuthSms={false}`: the normal case, an MFA lookup failure and a full profile fetch failure.
- The page tests check that:
  - the PIN heading, "Coming soon.", "SMS" and "Coming soon: SMS sign-in." are absent;
  - Email Active/Verified, the Authentication heading, Change Password and the Authenticator app group are still shown;
  - "Unavailable" appears 2 times on a full fetch failure (was 3) and 1 time on an MFA-only failure (was 2);
  - the error text still shows in both failure cases.

Full web suite: 380 suites passed, 4 failed, 6 skipped.

- `HostPayments.test.js` and `panoramaElitePagesPin.test.jsx` also fail on HEAD.
- `websiteEditorPageSitePages.test.jsx` and `websiteEditorPageSiteProperties.test.jsx` timed out (5 s) under full-suite load. They pass when run alone, both with and without the change.
- None of the four imports a changed file.

Manual check: Checked on localhost (desktop): the Authentication card shows Email (Active, Verified), Authenticator app and Password; no SMS row, no 'Coming soon: SMS sign-in.' note, no PIN section and no empty gap.

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P3 (7/10) | `AuthenticationStatusSection.test.jsx:56`, `:63` | No test checks that "Coming soon" is absent when SMS is shown and a lookup fails (`showComingSoon = showAuthSms && !mfaUnavailable`, `AuthenticationStatusSection.jsx:18`). The old ternary made both texts showing at once impossible by construction. Two separate conditions do not. | Fixed: both failure tests now assert that the coming-soon note is absent. |
| P3 (5/10) | `HostSettingsPrivacySecurity.jsx:14-15` | Hide flags are module-level constants in four page files now. Turning a section back on means a code change and a deploy, not configuration. | Accepted: it is the existing pattern, and a placeholder that comes back with a real feature is a code change anyway. |

## What already exists

- The `SHOW_*` constant passed down as a `show*` prop is the pattern the settings pages already use for hidden sections. This change reuses it instead of adding an env flag.
- `AuthenticationStatusSection` has one caller, this page. The guest and Personal Data pages use `PersonalDataForm`, where SMS is already hidden by `SHOW_AUTH_MFA`.

## Failure modes

- If the MFA or profile lookup fails, the error text still shows. Tests cover both cases, at component and page level.
- A future caller could leave out `showAuthSms`. The SMS row would stay hidden (`undefined` is falsy), and PropTypes would warn in development.

## Not in scope

- SMS sign-in and PIN themselves (still planned under #234). Set the two constants to true to show the placeholders again.
- The nested ternary in the SMS pill (`AuthenticationStatusSection.jsx`): pre-existing, and now hidden.
- 5 pre-existing `testing-library/prefer-find-by` lint errors in `HostSettingsPrivacySecurity.test.jsx`.
- The error note has no padding inside the card (pre-existing layout quirk).
- `HostPayments.test.js` and `panoramaElitePagesPin.test.jsx` fail on acceptance.
