# Review alert triggers

Engineering review follow-up for [PR #3909](https://github.com/domits1/Domits/pull/3909) and [issue #90](https://github.com/domits1/Domits/issues/90).

- Publication writes the alert work in the same transaction as the review. The schedule can recover committed work after a crash, and stable event keys guard against duplicate delivery.
- The work table migration now runs in autocommit in both directions. It waits for each DSQL index build with `CALL sys.wait_for_job` and checks the result before continuing.
- Scheduled invocation failures now reach Lambda. The README documents that retries skip an email once it has been claimed, including after a failed send.
- Publication still waits for the initial alert processing. The trend scan still handles one host page per scheduled run.

Verification covered the migration and scheduled dispatch with local tests. The updated alert processing suite passed all 25 tests. The other 35 ReviewSystem and infrastructure suites passed in the broader run. The migration was not run against live DSQL.
