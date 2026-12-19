export type View = 'inbox' | 'pinned' | 'recent' | 'all' | 'archive' | 'trash';

export interface NoteLocation {
  view: View;
  folder?: string;
  tags?: string[];
}
