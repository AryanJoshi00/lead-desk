# Incidents

Six problems were reported. Each section says how it was found, what caused it, how it was fixed and which test covers it.
Every fix has a commit that adds the failing test first, followed by a commit with the fix.

Run the tests with `npm test`.

## 0. `npm test` did not run (found along the way)

- **Found:** the first `npm test` failed with `MODULE_NOT_FOUND` before any test ran.
- **Cause:** the script was `node --test test/`. On Node 22 a bare directory is treated as a module path.
- **Fix:** `node --test test/*.test.js`.

## 1. Late-night leads missing from the morning summary

- **Found:** the README says the server clock is IST and the digest covers "yesterday" in IST. In `server/lib/digest.js` the window start was built with `new Date('2026-03-09T00:00:00')` (no offset, so it uses the server's local timezone) while the end used an explicit `+05:30`. The two ends only agree if the server really runs in IST.
- **Cause:** on a server in UTC, the start becomes 05:30 IST, so leads received between 00:00 and 05:30 IST never appear in the summary. The "late night" leads are those.
- **Fix:** both ends of the window use an explicit `+05:30` offset (`istDayWindow`). The end is now exclusive (`< next midnight`) instead of `<= 23:59:59.999`.
- **Test:** `test/digest.test.js` forces `TZ=UTC` and checks leads at 00:10 and 23:50 IST are included and 23:50 the day before and 00:10 the day after are not.

## 2. "Leads today" counter drops to zero on the live site

- **Found:** the counter was a variable (`leadsToday`) inside `createApp`. The README says Lambda runs several copies and freezes or stops idle ones, which explains "fine on the laptop" (one process) but wrong in production.
- **Cause:** every API copy kept its own count, and a copy that was started fresh began at 0. A request landed on whichever copy happened to answer.
- **Fix:** `/api/stats` counts rows in `leads` for the current IST day. There is no in-memory state any more.
- **Test:** `test/stats.test.js` starts two API instances on one database. A lead submitted through one must show in the other's count.

## 3. Leads list takes seconds

- **Found:** `GET /api/leads` ran two extra queries per lead (the owner's name and the note count). The README says each query costs about 10 ms in production.
- **Cause:** an N+1 query pattern. 400 leads meant about 800 round trips, roughly 8 seconds.
- **Fix:** one query with a `LEFT JOIN` for the owner and a correlated `COUNT(*)` subquery for the notes.
- **Test:** `test/list-performance.test.js` counts `db.prepare` calls for 5 leads and 60 leads. It was 12 and 122 before. Now it must be equal.

## 4. A sales manager can see the Accounts team's leads

- **Found:** in `server/lib/access.js` managers got `where: '1 = 1'`, the same as admins, although the comment says managers see "every lead in their team". While tracing it I also found `GET /api/leads/:id` and `POST /api/leads/:id/notes` never applied the scope, so any signed-in user could open or annotate any lead by ID.
- **Cause:** a manager rule that matched everything, plus two routes that skipped the access check.
- **Fix:** managers are limited to `leads.team = ?`. The detail and add-note routes use the same `leadScope`. A lead outside the user's scope returns 404, so its existence is not revealed.
- **Test:** `test/access.test.js` covers list, detail and add-note for a manager of the other team, and checks that admins still see everything.

## 5. Notes empty after the latest migration

- **Found:** `003_notes_content.sql` adds `content` and then runs `UPDATE notes SET content = body WHERE content IS NOT NULL`. The app reads `content`.
- **Cause:** the condition is inverted. `content` has just been created, so it is `NULL` for every row, and no row matched. Nothing was copied. The old text is still safe in `body`.
- **Fix:** 003 has already run in production and must not be edited (README), so `004_backfill_note_content.sql` runs `UPDATE notes SET content = body WHERE content IS NULL`. It is safe to run again. I also fixed `seed.js`, which wrote only `body` and so produced empty notes locally.
- **Test:** `test/migrations.test.js` builds a database at migration 002 with a real note, applies the rest, and checks `content` holds the text.

## 6. Duplicate thank-you emails and duplicate leads

- **Found:** the form sends a `submission_id`, but the server stored it without any uniqueness check. The handler also sent the email first and inserted afterwards. The README says mobile users tap Send repeatedly.
- **Cause:** two quick taps are two independent requests, and each sent an email and inserted a row. The race can't be fixed in memory because several API copies run at once.
- **Fix:** `005_unique_submission_id.sql` adds a unique index on `submission_id`. The handler inserts with `ON CONFLICT DO NOTHING`, and a repeat returns the existing lead (status 200) without sending another email. The email is sent only when a row was really created. The migration first clears `submission_id` on any existing duplicate rows (it deletes nothing), otherwise the index could not be created on production data. The Send button is also disabled while a request is running.
- **Test:** `test/duplicates.test.js` sends two identical submissions at once, then one after the other. It expects one lead, one email, the same ID, and checks different submissions stay separate. `test/migrations.test.js` also checks 005 applies cleanly to a database that already has duplicates.

## Not changed, but worth a follow-up

- `POST /api/internal/digest` has no authentication. Anyone who can reach it can trigger the email. The scheduler should send a secret, which needs a deployment change.
- `GET /api/stats` needs no sign-in and counts leads across all teams.
- The app identifies users with a plain `x-user-id` header, so anyone can pretend to be an admin. The README says this is by design for the exercise, so I left it.
- Existing duplicate leads in production were not deleted. Which duplicates to merge is a business decision.
