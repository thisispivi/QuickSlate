ALTER TABLE mutations ADD COLUMN note_ids uuid[] NOT NULL DEFAULT '{}';
UPDATE mutations SET note_ids = array_remove(
  ARRAY[(result->'note'->>'id')::uuid, (result->'conflict'->>'id')::uuid],
  NULL
);
CREATE INDEX mutations_note_ids ON mutations USING gin (note_ids);
CREATE INDEX mutations_created_at ON mutations (created_at);
