# Incidents

Six problems were reported in Lead Desk. All six are fixed, and each has a test that failed before the fix and passes after it.

| # | Reported problem | Real cause | Failing test | Fix |
|---|---|---|---|---|
| 1 | Late-night leads missing from the summary | Start of the day was read in the server's timezone, not IST | `572e951` | `e4b395f` |
| 2 | "Leads today" drops to zero | The count was kept in each API copy's memory | `bd90b82` | `b9ee07d` |
| 3 | Leads list is slow | Up to two extra queries for every lead | `e2c3e09` | `8e9a427` |
| 4 | Manager sees another team's leads | The manager rule matched every lead, and two routes had no check | `63e9b54` | `aed3399` |
| 5 | Notes are empty after the migration | Inverted `WHERE` in migration 003, so nothing was copied | `718d304` | `aa4168a` |
| 6 | Duplicate leads and emails | Nothing enforced that a submission is saved only once | `81ed8f3` | `c43b13b` |

Most of these do not show up on a laptop, which runs one copy of the API with a fast local database. The "Production" section of the README was the best source of clues.

## 1. Late-night leads missing from the morning summary

**How I found it.** `digestWindow` in `server/lib/digest.js` built the two ends of "yesterday" differently:

```js
const start = new Date(`${ymd}T00:00:00`);             // server's timezone
const end = new Date(`${ymd}T23:59:59.999+05:30`);     // always IST
```

A comment there, and the README, say the server clock is in IST because it runs in the Mumbai region. That is not how Lambda works: its clock is UTC by default in every region.

**Cause.** On a UTC server the window started at 00:00 UTC, which is 05:30 IST. Leads received between 00:00 and 05:30 IST were left out. They were not in the next day's summary either, so they never appeared in any summary. On a laptop set to IST the code works.

**Fix.** Both ends now use an explicit `+05:30`, so the server's timezone no longer matters. The window runs from midnight up to, but not including, the next midnight.

I did not set `TZ=Asia/Kolkata` on the server instead, because the code would still break wherever that setting was missing.

**Test.** `test/digest.test.js` forces the timezone to UTC and adds leads just inside and just outside both midnights. Before the fix, the 00:10 IST lead was missing.

## 2. "Leads today" drops back to zero

**How I found it.** The counter was a variable, `leadsToday`, inside `createApp`. The README says Lambda runs several copies of the API and shuts idle ones down. That matches "works on the laptop", where there is only one copy.

**Cause.** Each copy counted only the leads it had received itself, and every new copy started at 0. The number shown depended on which copy answered. The variable also used the server's day instead of the IST day.

**Fix.** `/api/stats` now counts today's leads in the database, using the same IST day function as the summary. This costs one query per request, and every copy gives the same answer.

**Test.** `test/stats.test.js` runs two API instances on one database, adds a lead through the first and reads the count from the second. Before the fix the second returned 0. Another test checks that leads from earlier days are not counted.

## 3. Leads list takes several seconds

**How I found it.** `GET /api/leads` loaded the leads, then looped over them. For each lead it ran one query for the note count and, if the lead had an owner, one for the owner's name. The README says each query takes about 10 ms in production.

**Cause.** This is an N+1 query problem. By that figure, 400 leads means up to 800 extra queries, or about 8 seconds. A local database answers too quickly for anyone to notice.

**Fix.** One query now returns everything, with a `LEFT JOIN` for the owner (so unassigned leads still appear) and a subquery for the note count. The response has the same fields as before.

**Test.** `test/list-performance.test.js` counts queries instead of measuring time, because timing tests are unreliable. Loading 5 leads took 12 queries and 60 leads took 122. Now both take the same number.

## 4. A sales manager can see the Accounts team's leads

**How I found it.** `server/lib/access.js` decides who sees which leads. Its comment says managers see "every lead in their team", but the code gave them `1 = 1`, the same as admins. I then checked every route that reads a lead, to see whether they all used this rule.

**Cause.** There were two problems:

1. The manager rule had no team filter.
2. `GET /api/leads/:id` and `POST /api/leads/:id/notes` did not check access at all. Any user, not just managers, could open or add a note to any lead by changing the ID.

Fixing only the first would have cleaned up the list and left the leads themselves open.

**Fix.** Managers are limited to `leads.team = ?`, and both routes now use the same `leadScope` rule as the list. A lead outside the user's access returns 404, not 403, so the response does not reveal that it exists.

**Test.** `test/access.test.js` checks the list, the lead page and adding a note as a manager from the other team. It also checks that a manager can still open their own team's lead and that admins still see everything.

## 5. Notes are empty after the latest migration

**How I found it.** The app reads notes from the `content` column, which migration 003 added. This is how 003 filled it:

```sql
ALTER TABLE notes ADD COLUMN content TEXT;
UPDATE notes SET content = body WHERE content IS NOT NULL;
```

**Cause.** The condition is the wrong way round. A new column is `NULL` in every row, so the update matched nothing. No text was lost, because `body` still holds it.

**Fix.** 003 has already run in production and will not run again, so editing it would fix nothing there. The new migration `004_backfill_note_content.sql` copies `body` into `content` where `content` is `NULL`. Notes written since 003 already have `content` and are left alone.

`server/seed.js` also filled only `body`, so sample notes were empty on a new setup. It now fills both columns.

**Test.** `test/migrations.test.js` recreates the production situation: a database at migration 002 with a note in it, then the remaining migrations. A test on an empty database would have missed this bug.

**Before release.** The later release that drops `body` must not go out until 004 has run in production. Until then, `body` is the only copy of the old notes.

## 6. Duplicate thank-you emails and duplicate leads

**How I found it.** The README says mobile users often tap Send more than once. The form already sent a `submission_id` with each enquiry, and the server saved it but never checked it. The server also sent the email before saving the lead.

**Cause.** Two taps are two separate requests, and each one sent an email and saved a lead. Checking for an existing lead first would not be enough, because two copies of the API could both check before either one saves.

**Fix.**

- **Database:** `005_unique_submission_id.sql` adds a unique index on `submission_id`, so only one request can win, whichever copy handles it.
- **API:** the lead is saved first, and the email is sent only if a new row was created. A repeat gets the existing lead's ID with status 200.
- **Form:** the Send button is disabled while sending. This helps the user, but the index is what guarantees the result.

Production already has duplicates, which would stop the index from being created. The migration therefore keeps the `submission_id` on the first copy and clears it on the others. It deletes no leads.

**Trade-off.** If the email fails, the lead is kept, the error is logged and the email is not retried. I chose that because losing a lead is worse than missing a thank-you email.

**Test.** `test/duplicates.test.js` sends the same form twice at once, then again after the first has finished, and expects one lead and one email. It also checks that different submissions stay separate. `test/migrations.test.js` checks that 005 works on a database that already has duplicates.

## Also fixed: `npm test` did not start

On Node 22.17 on Windows, `node --test test/` failed with `MODULE_NOT_FOUND` before running any test. The script is now `node --test test/*.test.js`.

## Not changed

These are outside the six reports, so I left them alone:

- **The summary endpoint is open.** Anyone who can reach `POST /api/internal/digest` can trigger the email. It should require a secret shared with the scheduler.
- **There is no real login.** The API trusts the `x-user-id` header, so anyone can act as an admin. The access rules in #4 only protect data once real sign-in exists.
- **`GET /api/stats` needs no sign-in** and counts leads from both teams.
- **Old duplicate leads are still in the list.** Someone who knows the customers should decide which to merge.
- **The README still says the server clock is in IST.** That line should be corrected so it does not cause #1 again.

