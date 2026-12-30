ALTER TABLE tags ADD CONSTRAINT tag_name_length CHECK (char_length(name) <= 60) NOT VALID;
