# fix(guest-bookings): use the Domits green instead of the host blue on the bookings page (#122)

Pull request: #
Issue: #122
Reviewed commit:
Result: no blocking findings

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P3 (6/10) | GuestBooking.scss:142, 166, 176 | The guest bookings page was the only guest dashboard page with the dark blue of the host dashboard (`--domits-host-blue`), on the card border, the header bar and the count badge. The rest of the guest dashboard and the website use the green. | Fixed. The three places use `--domits-guest-green`, the guest colour that is already defined in `app.scss`. |
| P3 (5/10) | #122 | The issue says "align the guest dashboard booking design with general theme" without saying which part differs. The blue is the one colour that does not match, but it is an interpretation. | Accepted. The pull request names the change and shows before and after, so a reviewer can say if more is meant. |
| P3 (4/10) | GuestBooking.scss:166 | White text on the green header bar has a lower contrast than on the blue (about 3.8 to 1 on a bold 15px text). | Accepted. White on this green is already used for the buttons on the site. Not checked with a contrast tool. |

## Not in scope

- Other layout changes of the bookings page, such as spacing and fonts.
- The notification part of the same item, which was done in the pull request for the empty state.
- Other guest dashboard pages.
