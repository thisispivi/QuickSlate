import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';

const root = 'dist/client';
for (const file of await readdir(root, { recursive: true })) {
  if (!/\.(js|css|svg)$/.test(file)) continue;
  const path = join(root, file);
  const bytes = await readFile(path);
  const brotli = brotliCompressSync(bytes, {
    params: { [constants.BROTLI_PARAM_QUALITY]: 6 },
  });
  await writeFile(path + '.br', brotli);
  await writeFile(path + '.gz', gzipSync(bytes));
}
