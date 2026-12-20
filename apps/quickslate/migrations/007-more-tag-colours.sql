ALTER TABLE tags DROP CONSTRAINT tags_colour_check;
ALTER TABLE tags ADD CONSTRAINT tags_colour_check
  CHECK (colour IN ('red', 'orange', 'yellow', 'lime', 'green', 'teal', 'cyan', 'blue', 'indigo', 'purple', 'pink', 'brown', 'grey'));
