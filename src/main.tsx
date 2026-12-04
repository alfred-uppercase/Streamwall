import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import {installGlobalErrorListeners} from './lib/errorReporter';
import './index.css';

installGlobalErrorListeners();

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  registerSW({
    immediate: true,
    onRegisteredSW(_swUrl, registration) {
      if (!registration) return;
      const checkUpdate = () => {
        registration.update().catch(() => undefined);
      };
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') checkUpdate();
      });
      window.setInterval(checkUpdate, 30 * 60_000);
    },
  });
}

createRoot(document.getElementById('root')!).render(<App />);
