import { registerSW } from 'virtual:pwa-register';
import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './components/App';
import {
  applyUpdatesInBackground,
  checkForUpdates,
  holdWhilePickingFiles,
  offerUpdate,
  reloadAfterUpdate,
  reloadUncontrolledPage,
} from './helpers/appUpdate';
import './index.css';

let registration: ServiceWorkerRegistration | undefined;
const updateServiceWorker = registerSW({
  immediate: true,
  onNeedRefresh: () =>
    offerUpdate(() => {
      reloadUncontrolledPage(registration);
      void updateServiceWorker();
    }),
  onNeedReload: () => reloadAfterUpdate(),
  onRegisteredSW: (_url, registered) => {
    registration = registered;
    if (registered) {
      checkForUpdates(registered);
    }
  },
});
applyUpdatesInBackground();
holdWhilePickingFiles();

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
