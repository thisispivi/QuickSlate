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

const html = await readFile(join(root, 'index.html'), 'utf8');
const entry = /<script [^>]*src="\/(assets\/index-[^"]+\.js)"/.exec(html)?.[1];
if (!entry) throw new Error('Missing main script');
const sent = await readFile(join(root, entry + '.br'));
const limit = process.env.VITE_BUGSINK_DSN ? 260_000 : 215_000;
console.log(`Main script: ${sent.length} Brotli bytes (limit ${limit})`);
if (sent.length > limit) throw new Error('Main script exceeds the transfer budget');
