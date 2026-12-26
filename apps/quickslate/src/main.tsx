import { createRoot } from 'react-dom/client';
import App from './app';
import { startErrorReporting } from './error-reporting';
import './styles.css';

startErrorReporting();
const root = document.getElementById('root');
if (!root) throw new Error('Missing application root');
const app = createRoot(root);

async function start() {
  if (import.meta.env.MODE === 'demo' && !navigator.serviceWorker.controller) {
    await navigator.serviceWorker.register('/demo-sw.js', { type: 'module' });
    await Promise.race([
      navigator.serviceWorker.ready,
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('Demo initialization timed out')), 30000),
      ),
    ]);
    if (!navigator.serviceWorker.controller) {
      await new Promise<void>((resolve) =>
        navigator.serviceWorker.addEventListener('controllerchange', () => resolve(), {
          once: true,
        }),
      );
    }
  }
  app.render(<App />);
}

void start().catch(() => {
  app.render(
    <main className="auth-page">
      <p>The local demo needs service worker support. Please reload in a supported browser.</p>
    </main>,
  );
});
