import { readFileSync, readdirSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { preferencesSchema, tagColourSchema } from '../../src/shared/contracts';
import { en, it as italian } from '../../src/i18n/messages';

const latestCheck = readdirSync('migrations')
  .sort()
  .map((name) => readFileSync(`migrations/${name}`, 'utf8'))
  .filter((sql) => sql.includes('colour IN'))
  .at(-1);
const styles = readFileSync('src/styles.css', 'utf8');

describe('tag colours', () => {
  it('are allowed by the latest database constraint, themed and named in both locales', () => {
    for (const colour of tagColourSchema.options) {
      expect(latestCheck).toContain(`'${colour}'`);
      expect(styles.match(new RegExp(`--tag-${colour}:`, 'g'))).toHaveLength(2);
      expect(styles).toContain(`.tag-colour-${colour} {`);
      expect(en[`colour_${colour}`]).toBeTruthy();
      expect(italian[`colour_${colour}`]).toBeTruthy();
    }
  });

  it('keeps stored preferences readable after the tree Inbox row was removed', () => {
    const parsed = preferencesSchema.parse({ treeInbox: true, treeNotes: false });
    expect(parsed.treeNotes).toBe(false);
    expect(parsed).not.toHaveProperty('treeInbox');
  });
});
