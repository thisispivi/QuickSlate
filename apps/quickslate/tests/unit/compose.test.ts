import { readFile } from 'node:fs/promises';
import { expect, it } from 'vitest';

it.each(['docker-compose.yml', 'compose.ghcr.yml'])(
  'allows slow database initialisation in %s',
  async (file) => {
    const compose = await readFile(`../../${file}`, 'utf8');
    const postgres = compose.split('\n  postgres:')[1]?.split('\n  backup:')[0];
    expect(postgres).toContain('start_period: 120s');
  },
);
