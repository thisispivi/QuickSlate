ALTER TABLE notes ALTER COLUMN search_document SET EXPRESSION AS
  (to_tsvector('simple', title || ' ' || left(content, 65536)));
