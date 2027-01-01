import { useEffect, useSyncExternalStore } from 'react';

const CHECK_INTERVAL_MS = 15 * 60 * 1000;

export interface UpdateOffer {
  apply: () => void;
  dismiss: () => void;
}

let offer: UpdateOffer | null = null;
let applyPending: (() => void) | null = null;
let requestedHere = false;
const holds = new Set<symbol>();
const listeners = new Set<() => void>();

function setOffer(next: UpdateOffer | null) {
  offer = next;
  for (const listener of listeners) {
    listener();
  }
}

function applyIfHidden(doc: Document) {
  if (doc.visibilityState === 'hidden' && holds.size === 0) {
    applyPending?.();
  }
}

/**
 * Called when a new version has downloaded and is waiting. Dismissing only hides the toast: the
 * update stays pending until the app is next in the background.
 */
export function offerUpdate(apply: () => void, doc: Document = document) {
  applyPending = () => {
    requestedHere = true;
    apply();
  };
  setOffer({ apply: applyPending, dismiss: () => setOffer(null) });
  applyIfHidden(doc);
}

/** Updating reloads the page, so it waits until nobody is looking. */
export function applyUpdatesInBackground(doc: Document = document) {
  const onVisibilityChange = () => applyIfHidden(doc);
  doc.addEventListener('visibilitychange', onVisibilityChange);
  return () => doc.removeEventListener('visibilitychange', onVisibilityChange);
}

/**
 * A new version takes over every open tab at once. A tab that didn't ask for it may hold unsaved
 * work, so it gets the usual offer instead of an immediate reload.
 */
export function reloadAfterUpdate(reload = () => window.location.reload()) {
  if (requestedHere) {
    reload();
  } else {
    offerUpdate(reload);
  }
}

/**
 * The plugin reloads only pages a service worker controlled at launch. The first session after
 * installing isn't one, and an installed app can stay in that session for days.
 */
export function reloadUncontrolledPage(
  registration: Pick<ServiceWorkerRegistration, 'waiting'> | undefined,
  reload = () => window.location.reload(),
) {
  if (navigator.serviceWorker.controller) {
    return;
  }
  const waiting = registration?.waiting;
  // With no controlled page open, a new version activates by itself instead of waiting.
  if (!waiting) {
    return reload();
  }
  waiting.addEventListener('statechange', () => {
    if (waiting.state === 'activated') {
      reload();
    }
  });
}

/** For state a reload would lose; the user can still update from the toast. */
export function holdBackgroundUpdates() {
  const hold = Symbol('hold');
  holds.add(hold);
  return () => {
    holds.delete(hold);
  };
}

export function useHoldBackgroundUpdates(active: boolean) {
  useEffect(() => (active ? holdBackgroundUpdates() : undefined), [active]);
}

const isFileInput = (target: EventTarget | null) =>
  target instanceof HTMLInputElement && target.type === 'file';

/** Android's file picker hides the app, and a reload behind it would lose the chosen file. */
export function holdWhilePickingFiles(doc: Document = document) {
  let release = () => {};
  const onOpen = (event: Event) => {
    if (!isFileInput(event.target)) {
      return;
    }
    release();
    release = holdBackgroundUpdates();
  };
  const onClose = (event: Event) => {
    if (isFileInput(event.target)) {
      release();
    }
  };
  doc.addEventListener('click', onOpen, true);
  doc.addEventListener('change', onClose, true);
  doc.addEventListener('cancel', onClose, true);
  return () => {
    release();
    doc.removeEventListener('click', onOpen, true);
    doc.removeEventListener('change', onClose, true);
    doc.removeEventListener('cancel', onClose, true);
  };
}

/**
 * iOS resumes a home-screen app from memory instead of reloading it, so the browser's own
 * check, which runs on page load, can go days without running.
 */
export function checkForUpdates(
  registration: { update: () => Promise<unknown> },
  doc: Document = document,
) {
  const check = () => {
    if (doc.visibilityState !== 'visible' || !navigator.onLine) {
      return;
    }
    registration.update().catch(() => {});
  };
  doc.addEventListener('visibilitychange', check);
  const timer = setInterval(check, CHECK_INTERVAL_MS);
  return () => {
    doc.removeEventListener('visibilitychange', check);
    clearInterval(timer);
  };
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const useUpdateOffer = () =>
  useSyncExternalStore(subscribe, () => offer);
