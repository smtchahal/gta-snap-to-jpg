import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Pending updates and holds live in the module, so every test gets a fresh copy.
let updates: typeof import('../appUpdate');

beforeEach(async () => {
  vi.resetModules();
  updates = await import('../appUpdate');
});

function fakeDocument(visibilityState: DocumentVisibilityState) {
  return Object.assign(new EventTarget(), {
    visibilityState,
  }) as unknown as Document;
}

function setVisibility(
  doc: Document,
  visibilityState: DocumentVisibilityState,
) {
  Object.assign(doc, { visibilityState });
  doc.dispatchEvent(new Event('visibilitychange'));
}

describe('checkForUpdates', () => {
  const update = vi.fn(async () => {});
  let stop = () => {};

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('navigator', { onLine: true });
    update.mockClear();
  });

  afterEach(() => {
    stop();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('checks each time the app comes back to the screen', () => {
    const doc = fakeDocument('hidden');
    stop = updates.checkForUpdates({ update }, doc);

    setVisibility(doc, 'visible');
    setVisibility(doc, 'hidden');
    setVisibility(doc, 'visible');

    expect(update).toHaveBeenCalledTimes(2);
  });

  it('checks every 15 minutes while on screen', () => {
    stop = updates.checkForUpdates({ update });

    vi.advanceTimersByTime(15 * 60 * 1000 - 1);
    expect(update).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(update).toHaveBeenCalledTimes(1);
  });

  it("doesn't check in the background or offline", () => {
    stop = updates.checkForUpdates({ update }, fakeDocument('hidden'));
    vi.advanceTimersByTime(15 * 60 * 1000);
    stop();

    vi.stubGlobal('navigator', { onLine: false });
    stop = updates.checkForUpdates({ update }, fakeDocument('visible'));
    vi.advanceTimersByTime(15 * 60 * 1000);

    expect(update).not.toHaveBeenCalled();
  });

  it('swallows a failed check, as when the connection drops mid-request', async () => {
    const failing = vi.fn(() => Promise.reject(new Error('offline')));
    const doc = fakeDocument('visible');
    stop = updates.checkForUpdates({ update: failing }, doc);

    setVisibility(doc, 'visible');
    await Promise.resolve();

    expect(failing).toHaveBeenCalledTimes(1);
  });
});

describe('applyUpdatesInBackground', () => {
  const apply = vi.fn();
  let doc = fakeDocument('visible');
  let stop = () => {};

  beforeEach(() => {
    apply.mockClear();
    doc = fakeDocument('visible');
    stop = updates.applyUpdatesInBackground(doc);
  });

  afterEach(() => stop());

  it('waits for the app to leave the screen', () => {
    updates.offerUpdate(apply, doc);
    setVisibility(doc, 'visible');
    expect(apply).not.toHaveBeenCalled();

    setVisibility(doc, 'hidden');
    expect(apply).toHaveBeenCalledOnce();
  });

  it('updates straight away when the download finishes in the background', () => {
    updates.offerUpdate(apply, fakeDocument('hidden'));

    expect(apply).toHaveBeenCalledOnce();
  });

  it('waits until every hold is released, then updates the next time the app is hidden', () => {
    const releaseFirst = updates.holdBackgroundUpdates();
    const releaseSecond = updates.holdBackgroundUpdates();
    updates.offerUpdate(apply, doc);
    releaseFirst();
    setVisibility(doc, 'hidden');
    expect(apply).not.toHaveBeenCalled();

    setVisibility(doc, 'visible');
    releaseSecond();
    expect(apply).not.toHaveBeenCalled();
    setVisibility(doc, 'hidden');
    expect(apply).toHaveBeenCalledOnce();
  });

  it('holds for as long as a component needs it', () => {
    const { rerender, unmount } = renderHook(
      ({ active }) => updates.useHoldBackgroundUpdates(active),
      { initialProps: { active: true } },
    );
    updates.offerUpdate(apply, doc);
    setVisibility(doc, 'hidden');
    expect(apply).not.toHaveBeenCalled();

    rerender({ active: false });
    setVisibility(doc, 'hidden');
    expect(apply).toHaveBeenCalledOnce();
    unmount();
  });

  describe('with a file picker open', () => {
    const input = document.createElement('input');
    input.type = 'file';
    let stopHolding = () => {};

    beforeEach(() => {
      document.body.append(input);
      stopHolding = updates.holdWhilePickingFiles();
      updates.offerUpdate(apply, doc);
    });

    afterEach(() => {
      stopHolding();
      input.remove();
    });

    it.each(['change', 'cancel'])('waits for its %s event', closing => {
      input.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      setVisibility(doc, 'hidden');
      expect(apply).not.toHaveBeenCalled();

      setVisibility(doc, 'visible');
      input.dispatchEvent(new Event(closing));
      setVisibility(doc, 'hidden');
      expect(apply).toHaveBeenCalledOnce();
    });

    it('ignores clicks on anything else', () => {
      document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      document.body.dispatchEvent(new Event('change', { bubbles: true }));
      setVisibility(doc, 'hidden');

      expect(apply).toHaveBeenCalledOnce();
    });
  });
});

describe('reloadAfterUpdate', () => {
  const reload = vi.fn();
  const doc = fakeDocument('visible');
  let stop = () => {};

  beforeEach(() => {
    reload.mockClear();
    vi.stubGlobal('document', doc);
    stop = updates.applyUpdatesInBackground(doc);
  });

  afterEach(() => {
    stop();
    setVisibility(doc, 'visible');
    vi.unstubAllGlobals();
  });

  it('reloads at once when this tab asked for the update', () => {
    updates.offerUpdate(() => updates.reloadAfterUpdate(reload), doc);
    setVisibility(doc, 'hidden');

    expect(reload).toHaveBeenCalledOnce();
  });

  it('keeps unsaved work when another tab applied the update', () => {
    const release = updates.holdBackgroundUpdates();
    updates.reloadAfterUpdate(reload);
    setVisibility(doc, 'hidden');
    expect(reload).not.toHaveBeenCalled();

    setVisibility(doc, 'visible');
    release();
    setVisibility(doc, 'hidden');
    expect(reload).toHaveBeenCalledOnce();
  });
});

describe('reloadUncontrolledPage', () => {
  const reload = vi.fn();

  const setController = (controller: object | null) =>
    vi.stubGlobal('navigator', { serviceWorker: { controller } });

  function fakeWorker() {
    const worker = Object.assign(new EventTarget(), { state: 'installed' });
    const enter = (state: ServiceWorkerState) => {
      worker.state = state;
      worker.dispatchEvent(new Event('statechange'));
    };
    return { worker: worker as unknown as ServiceWorker, enter };
  }

  beforeEach(() => {
    reload.mockClear();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('reloads at once in the first session, where the new version is already active', () => {
    setController(null);
    updates.reloadUncontrolledPage({ waiting: null }, reload);

    expect(reload).toHaveBeenCalledOnce();
  });

  it('waits for activation when another tab keeps the new version waiting', () => {
    setController(null);
    const { worker, enter } = fakeWorker();
    updates.reloadUncontrolledPage({ waiting: worker }, reload);
    enter('activating');
    expect(reload).not.toHaveBeenCalled();

    enter('activated');
    expect(reload).toHaveBeenCalledOnce();
  });

  it('leaves later sessions to the plugin, which reloads them itself', () => {
    setController({});
    const { worker, enter } = fakeWorker();
    updates.reloadUncontrolledPage({ waiting: worker }, reload);
    enter('activated');

    expect(reload).not.toHaveBeenCalled();
  });
});

describe('the page reload itself', () => {
  const reload = vi.fn();

  beforeEach(() => {
    reload.mockClear();
    vi.stubGlobal('location', { reload });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('is used when another tab applied the update', () => {
    const stop = updates.applyUpdatesInBackground();
    const visibility = vi
      .spyOn(document, 'visibilityState', 'get')
      .mockReturnValue('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    expect(reload).not.toHaveBeenCalled();

    updates.reloadAfterUpdate();

    expect(reload).toHaveBeenCalledOnce();
    visibility.mockRestore();
    stop();
  });

  it('is used in the first session after installing', () => {
    vi.stubGlobal('navigator', { serviceWorker: { controller: null } });

    updates.reloadUncontrolledPage(undefined);

    expect(reload).toHaveBeenCalledOnce();
  });
});
