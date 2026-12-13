# fix(channex): a change Channex ignores with a warning is FAILED, not sent

Pull request: #4083
Issue: #3620
Base: `acceptance`
Reviewed: the commit's diff before it was made (30 Nov)
Result: no blocking findings; one non-blocking finding, fixed before the commit

## Why

A deliberate failure test on production on 30 Nov: a price change on Emerald Estate, whose Channex mapping still pointed at a property that only exists on Channex staging. The change could never arrive, so the outbox row should have become `FAILED` and fired the failed-changes alarm. Instead the row became `PROCESSED`, the alarm stayed OK and the health page showed "0 failed".

A call to Channex production with the same property and rate plan showed why:

```
HTTP 200
{"data":[],"meta":{"message":"Success","warnings":[{"warning":{"property_id":["Not found property for this change"]}, ...}]}}
```

Channex answers 200 "Success" with no task and a warning when it ignores a change. `classifySyncResponse` only looked at the status code. The outbox design (section 8.3) said "2xx, including a push Channex accepted with warnings → `PROCESSED`", written before anyone had seen a warning that means "ignored completely". The same section already holds the principle this change applies: a change that went nowhere must be visible (`CHANNEX_NOTHING_SENT`).

## Commits

| Commit | What |
|---|---|
| `3c5b8c54e` | A 2xx with a warning and no task is `FAILED` with reason `CHANNEX_WARNING <field>: <message>`; a warning with a task stays `PROCESSED`; a rate limit or outage in the same answer still wins. Design note section 8.3 updated |

## Rule

```
Channex answer (all calls 2xx)
   │
   ├─ a call with a warning and no task ──▶ FAILED  CHANNEX_WARNING <field>: <message>
   │                                          ▼
   │                                 log CHANNEX_ARI_OUTBOX_ROWS_FAILED ▶ alarm ▶ banner Down
   │                                 (Down while the alarm is on, then Degraded for 24 h)
   │
   └─ otherwise (no warnings, or a warning with a task) ──▶ PROCESSED   (unchanged)

any call 401 / 403 / 4xx / 429 / 5xx ──▶ existing handling, checked before this rule
```

## Findings and decisions

| Severity | Where | Finding | Decision |
|---|---|---|---|
| Checked | `channexAriExecutionUtils.js` both result formatters | The rule needs `taskId` and `warnings` on every result | Both the availability and the restrictions formatter pass them through |
| Checked | `providerClient.js` `pushGroupedPayloads` | A warning must not stop the remaining pushes and drop them silently | An `ok` answer continues; only a non-2xx stops when `stopOnFailure` is set |
| Checked | `classifySyncResponse` | A 401, 429 or 5xx in the same answer must keep its own handling, or a retryable part is dropped | The warning rule only runs when every call is 2xx; test with a 429 |
| Checked | Worker `markFailedAndReport` | `FAILED` must reach the log line, the alarm and the health count | Existing path, unchanged |
| Checked | Design note state diagram (section 6) | Still true after the change | Yes: `FAILED` means "will not work by retrying", which fits a warning |
| Checked | Several payload groups in one call, one ignored | The whole row becomes `FAILED` although part arrived | Accepted (Enes, option A): an alarm rather than silence; a partial warning has not been seen, and the reason shows which warning it was |
| P3 (5/10) | `channexAriOutboxPlanning.js` `describeWarning` | A warning sent as plain text would be split into letters by `Object.entries` | Fixed before the commit: a string is kept as it is, with a test |

## Failure modes

| Path | Failure | Test | Handling | Visible |
|---|---|---|---|---|
| Change for an unknown property or rate plan | 200, warning, no task | Yes | `FAILED`, `CHANNEX_WARNING …` | Alarm email, banner Down while the alarm is on, then Degraded for 24 h, reason in `failurereason` |
| Change accepted with a remark | 200, warning, task | Yes | `PROCESSED` | Not shown (as designed) |
| Warning and a rate limit in one answer | Mixed | Yes | `RETRY` | Retried later |
| Warning as plain text | Unknown shape | Yes | Reason keeps the text | Readable reason |

## Tests

Full backend suite before the commit: 28 failed tests in 7 suites, the same as the known baseline on acceptance (database and infrastructure suites), no new failures.

## Live check after deploy

Done on 30 Nov 2026 after deploy run 46407421748. Emerald Estate's price for 12 Jan 2027 was set back to 15,000, the same kind of change as the morning test.

| Check | Expected | Result |
|---|---|---|
| Outbox row | `FAILED` with the warning as reason | `FAILED`, attempt 1, `CHANNEX_WARNING property_id: Not found property for this change` (13:06 UTC) |
| Alarm | Email from `channex-alerts` | `channex-outbox-rows-failed` OK → ALARM at 13:09 UTC, back to OK at 13:14 UTC when nothing new failed |
| Health page | Banner Down | Degraded, "1 failed change in the last 24 hours" |

The outbox query shows the before and after in one result: the morning change (08:42 UTC) was `PROCESSED` with `{"taskIds":[],"calls":1}`, the same change after the fix is `FAILED`.

The banner showed Degraded instead of Down because the page was opened after the alarm had already returned to OK. That is the designed state (a failure in the last 24 hours, alarm cleared), not a defect.

Afterwards Emerald Estate's mapping to the staging property was set to `ARCHIVED` (1 row), so its changes are now skipped as `NOT_MAPPED` instead of failing again. The listing itself is untouched. Two more `ACTIVE` mappings to the same staging property were archived (2 rows): typing mistakes from the manual mapping form in September (a URL and the Channex id saved as the Domits listing id), with no existing listing behind them. They counted as mapped properties on the health page. The mapping routes now check that the listing exists and belongs to the host (`checkPropertyOwner`), so this cannot recur.

## Not in scope

- Storing warnings in `sentsummary` for a change accepted with a remark.
- Logging Channex's answer on a successful call: the worker logs nothing on success, which is why the test left no trace. Separate follow-up.
- Treating an empty task list without a warning as a failure: not seen.

## What already exists

- The `FAILED` path, `CHANNEX_ARI_OUTBOX_ROWS_FAILED` log line, the `channex-outbox-rows-failed` alarm and the health page count, all reused.
- The provider already read Channex's warnings (`normalizeWarnings`); only the classification ignored them.
