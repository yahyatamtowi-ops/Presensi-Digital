import test from 'node:test';
import assert from 'node:assert/strict';
import {
  initAutoFullscreen,
  isDocumentFullscreen,
  requestElementFullscreen,
  exitDocumentFullscreen,
  type FullscreenDocumentLike,
  type FullscreenWindowLike,
} from './autoFullscreen';

function createMockEnv(options?: {
  allowImmediate?: boolean;
  allowOnGesture?: boolean;
}) {
  const allowImmediate = options?.allowImmediate ?? false;
  const allowOnGesture = options?.allowOnGesture ?? true;
  let inGesture = false;
  let requestCount = 0;
  let exitCount = 0;

  const docListeners = new Map<string, Set<EventListener>>();
  const winListeners = new Map<string, Set<EventListener>>();

  const emitDoc = (type: string) => {
    for (const fn of Array.from(docListeners.get(type) ?? [])) {
      fn({ type } as Event);
    }
  };

  const emitWin = (type: string, extra: Record<string, unknown> = {}) => {
    inGesture = true;
    try {
      for (const fn of Array.from(winListeners.get(type) ?? [])) {
        fn({ type, ...extra } as unknown as Event);
      }
    } finally {
      inGesture = false;
    }
  };

  const doc: FullscreenDocumentLike = {
    fullscreenElement: null,
    documentElement: {
      requestFullscreen: async () => {
        requestCount++;
        const allowed = inGesture ? allowOnGesture : allowImmediate;
        if (!allowed) {
          throw new Error('Permissions check failed');
        }
        doc.fullscreenElement = {} as Element;
        emitDoc('fullscreenchange');
      },
    },
    exitFullscreen: async () => {
      exitCount++;
      doc.fullscreenElement = null;
      emitDoc('fullscreenchange');
    },
    addEventListener: (type, listener) => {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type)!.add(listener as EventListener);
    },
    removeEventListener: (type, listener) => {
      docListeners.get(type)?.delete(listener as EventListener);
    },
  };

  const win: FullscreenWindowLike = {
    addEventListener: (type, listener) => {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type)!.add(listener as EventListener);
    },
    removeEventListener: (type, listener) => {
      winListeners.get(type)?.delete(listener as EventListener);
    },
  };

  return {
    doc,
    win,
    emitDoc,
    emitWin,
    getRequestCount: () => requestCount,
    getExitCount: () => exitCount,
    getWinListenerCount: (type: string) => winListeners.get(type)?.size ?? 0,
  };
}

test('initAutoFullscreen immediately enters fullscreen with 0ms delay when environment permits', async () => {
  const env = createMockEnv({ allowImmediate: true });
  const states: boolean[] = [];

  const controller = initAutoFullscreen({
    doc: env.doc,
    win: env.win,
    onFullscreenChange: (fs) => states.push(fs),
  });

  // Flush microtask queue
  await Promise.resolve();
  await Promise.resolve();

  assert.equal(env.getRequestCount(), 1);
  assert.equal(isDocumentFullscreen(env.doc), true);
  assert.equal(states[states.length - 1], true);
  // Once entered, gesture fallback listeners are detached automatically
  assert.equal(env.getWinListenerCount('pointerdown'), 0);

  controller.cleanup();
});

test('initAutoFullscreen arms instant zero-delay capture listener when browser blocks pre-gesture fullscreen', async () => {
  const env = createMockEnv({ allowImmediate: false, allowOnGesture: true });
  const controller = initAutoFullscreen({
    doc: env.doc,
    win: env.win,
  });

  await Promise.resolve();
  await Promise.resolve();
  // Tried immediately on mount (1 call + 1 retry without options = 2 calls), rejected by browser policy
  assert.equal(isDocumentFullscreen(env.doc), false);
  assert.equal(env.getWinListenerCount('pointerdown'), 1);

  // First user pointerdown anywhere on screen immediately triggers fullscreen synchronously
  env.emitWin('pointerdown');
  await Promise.resolve();
  await Promise.resolve();

  assert.equal(isDocumentFullscreen(env.doc), true);
  assert.equal(env.getWinListenerCount('pointerdown'), 0);

  // User presses Esc (fullscreenchange -> false) -> controller respects opt-out and does NOT re-arm
  env.doc.fullscreenElement = null;
  env.emitDoc('fullscreenchange');
  assert.equal(env.getWinListenerCount('pointerdown'), 0);

  const countBeforeTap = env.getRequestCount();
  env.emitWin('pointerdown');
  await Promise.resolve();
  assert.equal(env.getRequestCount(), countBeforeTap);

  controller.cleanup();
});

test('requestElementFullscreen and exitDocumentFullscreen handle webkit prefix cleanly', async () => {
  let webkitReq = 0;
  let webkitExit = 0;
  const doc = {
    webkitFullscreenElement: null as Element | null,
    documentElement: {
      webkitRequestFullscreen: () => {
        webkitReq++;
        doc.webkitFullscreenElement = {} as Element;
      },
    },
    webkitExitFullscreen: () => {
      webkitExit++;
      doc.webkitFullscreenElement = null;
    },
    addEventListener: () => {},
    removeEventListener: () => {},
  } as FullscreenDocumentLike;

  assert.equal(await requestElementFullscreen(doc.documentElement), true);
  assert.equal(webkitReq, 1);
  assert.equal(isDocumentFullscreen(doc), true);

  assert.equal(await exitDocumentFullscreen(doc), true);
  assert.equal(webkitExit, 1);
  assert.equal(isDocumentFullscreen(doc), false);
});
