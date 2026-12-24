-- The enquiry form sends a submission_id per page load. Make it unique so a
-- double tap (or a retry on a slow connection) cannot create a second lead.
-- Rows that already share an id are kept, but only the first one keeps the id,
-- otherwise the index could not be created.
UPDATE leads SET submission_id = NULL
WHERE submission_id IS NOT NULL
  AND id NOT IN (SELECT MIN(id) FROM leads WHERE submission_id IS NOT NULL GROUP BY submission_id);

CREATE UNIQUE INDEX leads_submission_id_unique ON leads (submission_id) WHERE submission_id IS NOT NULL;
