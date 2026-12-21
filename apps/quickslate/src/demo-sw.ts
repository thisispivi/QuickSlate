/// <reference lib="webworker" />
import { openDB } from 'idb';
import { demoApi } from './demo/api';
import { seedWorkspace } from './demo/seed';
import type { DemoWorkspace } from './demo/seed';

declare const self: ServiceWorkerGlobalScope & {
  __WB_MANIFEST: { url: string; revision: string | null }[];
};
const assets = self.__WB_MANIFEST;
const cacheName =
  'quickslate-local-demo-' +
  (assets.find((entry) => entry.url === 'index.html')?.revision ?? assets.length);
const database = openDB('quickslate-local-demo', 1, {
  upgrade(db) {
    db.createObjectStore('workspace');
  },
});
let queue: Promise<unknown> = Promise.resolve();

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(cacheName);
      await cache.addAll([
        ...new Set(assets.map((entry) => new URL(entry.url, self.registration.scope).href)),
      ]);
      await self.skipWaiting();
    })(),
  );
});
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys())
        if (key.startsWith('quickslate-local-demo-') && key !== cacheName) await caches.delete(key);
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) {
    const task = queue.then(async () => {
      const db = await database;
      const existing = (await db.get('workspace', 'current')) as DemoWorkspace | undefined;
      const workspace = existing ?? seedWorkspace();
      const response = await demoApi(workspace, event.request);
      if (response.ok && (!existing || event.request.method !== 'GET'))
        await db.put('workspace', workspace, 'current');
      return response;
    });
    queue = task.catch(() => undefined);
    event.respondWith(task.catch(() => Response.json({ error: 'server' }, { status: 500 })));
    return;
  }
  if (event.request.method === 'GET') {
    event.respondWith(
      (async () => {
        const cache = await caches.open(cacheName);
        const hit = await cache.match(event.request.url, { ignoreVary: true });
        if (hit) return hit;
        try {
          return await fetch(event.request);
        } catch (error) {
          if (event.request.mode === 'navigate') {
            const index = await cache.match(new URL('index.html', self.registration.scope).href, {
              ignoreVary: true,
            });
            if (index) return index;
          }
          throw error;
        }
      })(),
    );
  }
});
