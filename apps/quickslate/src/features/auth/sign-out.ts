import { api, okSchema } from '../sync/api';
import type { DraftStore } from '../sync/draft-store';
import { bootstrapKey } from '../notes/use-organisation';

/**
 * Ends the session and erases this device's offline data, but only once every queued draft
 * has reached the server; returns false and changes nothing while drafts are still pending.
 */
export async function signOut(store: DraftStore) {
  if (!(await store.flush())) return false;
  await api('/auth/logout', okSchema, { method: 'POST', body: '{}' });
  await store.erase();
  localStorage.removeItem(bootstrapKey);
  return true;
}
