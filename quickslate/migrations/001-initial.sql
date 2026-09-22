CREATE TABLE users (
  id uuid PRIMARY KEY,
  username text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE sessions (
  id text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  agent text NOT NULL
);
CREATE INDEX sessions_user_idx ON sessions(user_id);

CREATE TABLE folders (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name text NOT NULL,
  parent_id uuid,
  position integer NOT NULL DEFAULT 0,
  deleted_at timestamptz,
  UNIQUE(id, user_id),
  FOREIGN KEY(parent_id, user_id) REFERENCES folders(id, user_id),
  CHECK(parent_id IS DISTINCT FROM id)
);
CREATE INDEX folders_user_idx ON folders(user_id, parent_id);

CREATE TABLE notes (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind text NOT NULL DEFAULT 'note' CHECK(kind IN ('note', 'scratchpad')),
  title text NOT NULL DEFAULT '',
  content text NOT NULL DEFAULT '',
  folder_id uuid,
  tags text[] NOT NULL DEFAULT '{}',
  pinned_at timestamptz,
  archived_at timestamptz,
  deleted_at timestamptz,
  version integer NOT NULL DEFAULT 1 CHECK(version > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  search_document tsvector GENERATED ALWAYS AS (to_tsvector('simple', title || ' ' || content)) STORED,
  UNIQUE(id, user_id),
  FOREIGN KEY(folder_id, user_id) REFERENCES folders(id, user_id)
);
CREATE UNIQUE INDEX one_scratchpad_per_user ON notes(user_id) WHERE kind = 'scratchpad';
CREATE INDEX notes_user_updated_idx ON notes(user_id, updated_at DESC, id);
CREATE INDEX notes_search_idx ON notes USING gin(search_document);
CREATE INDEX notes_tags_idx ON notes USING gin(tags);

CREATE TABLE tags (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name text NOT NULL,
  PRIMARY KEY(user_id, name)
);

CREATE TABLE revisions (
  id uuid PRIMARY KEY,
  note_id uuid NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
  title text NOT NULL,
  content text NOT NULL,
  version integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX revisions_note_idx ON revisions(note_id, created_at DESC);

CREATE TABLE attachments (
  id uuid PRIMARY KEY,
  note_id uuid REFERENCES notes(id) ON DELETE SET NULL,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name text NOT NULL,
  mime text NOT NULL,
  size integer NOT NULL,
  checksum text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX attachments_note_idx ON attachments(note_id);

CREATE TABLE attachment_links (
  note_id uuid NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
  attachment_id uuid NOT NULL REFERENCES attachments(id) ON DELETE CASCADE,
  PRIMARY KEY(note_id, attachment_id)
);

CREATE TABLE mutations (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  result jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
