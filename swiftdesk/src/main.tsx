import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

// Installable app shell for Android / iOS / desktop. Only in production builds:
// a caching service worker during Vite HMR would fight the dev server.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    // Relative to the document, so /swiftdesk/sw.js and /sw.js both work.
    navigator.serviceWorker.register('sw.js').catch(() => {
      // Offline install is a bonus, never a hard requirement.
    });
  });
}
