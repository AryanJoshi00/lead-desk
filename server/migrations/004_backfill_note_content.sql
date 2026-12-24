-- Migration 003 meant to copy `body` into the new `content` column but its
-- WHERE clause was inverted (content IS NOT NULL), so nothing was copied and
-- existing notes show up empty. 003 has already run in production and must not
-- be edited, so copy the text here. `body` was kept, so no data was lost.
UPDATE notes SET content = body WHERE content IS NULL;
