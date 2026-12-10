DELETE FROM notes n
WHERE n.kind = 'scratchpad'
  AND btrim(n.title) = ''
  AND btrim(n.content) = ''
  AND cardinality(n.tags) = 0
  AND NOT EXISTS (SELECT 1 FROM revisions r WHERE r.note_id = n.id)
  AND NOT EXISTS (SELECT 1 FROM attachments a WHERE a.note_id = n.id)
  AND NOT EXISTS (SELECT 1 FROM attachment_links l WHERE l.note_id = n.id);

UPDATE notes
SET title = CASE WHEN btrim(title) = '' THEN 'Scratchpad' ELSE title END
WHERE kind = 'scratchpad';

DROP INDEX one_scratchpad_per_user;
ALTER TABLE notes DROP COLUMN kind;
