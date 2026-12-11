ALTER TABLE tags ADD COLUMN colour text
  CHECK (colour IN ('red', 'orange', 'yellow', 'green', 'teal', 'blue', 'purple', 'pink'));
