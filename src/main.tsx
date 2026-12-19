import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary';
import './index.css';

if (typeof window !== 'undefined') {
  const isBrowserExtensionError = (filename?: string, stack?: string): boolean => {
    const extPattern = /(chrome|moz|safari|safari-web|edge)-extension:\/\//i;
    if (filename && extPattern.test(filename)) return true;
    if (stack && extPattern.test(stack) && !stack.includes(window.location.origin)) {
      return true;
    }
    return false;
  };

  window.addEventListener(
    'error',
    (event) => {
      if (isBrowserExtensionError(event.filename, event.error?.stack)) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    },
    true
  );

  window.addEventListener('unhandledrejection', (event) => {
    // Gracefully absorb transient SDK/media/network promise rejections so the app stays responsive
    event.preventDefault();
  });
}

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
);
