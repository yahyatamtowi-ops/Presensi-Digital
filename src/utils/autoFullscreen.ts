export interface FullscreenDocumentLike {
  fullscreenElement?: Element | null;
  webkitFullscreenElement?: Element | null;
  mozFullScreenElement?: Element | null;
  msFullscreenElement?: Element | null;
  documentElement: FullscreenElementLike;
  exitFullscreen?: () => Promise<void> | void;
  webkitExitFullscreen?: () => Promise<void> | void;
  mozCancelFullScreen?: () => Promise<void> | void;
  msExitFullscreen?: () => Promise<void> | void;
  addEventListener: (
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: boolean | AddEventListenerOptions
  ) => void;
  removeEventListener: (
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: boolean | EventListenerOptions
  ) => void;
}

export interface FullscreenElementLike {
  requestFullscreen?: (options?: FullscreenOptions) => Promise<void> | void;
  webkitRequestFullscreen?: () => Promise<void> | void;
  mozRequestFullScreen?: () => Promise<void> | void;
  msRequestFullscreen?: () => Promise<void> | void;
}

export interface FullscreenWindowLike {
  addEventListener: (
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: boolean | AddEventListenerOptions
  ) => void;
  removeEventListener: (
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: boolean | EventListenerOptions
  ) => void;
}

export function isDocumentFullscreen(
  doc: Partial<FullscreenDocumentLike> | null | undefined = typeof document !== 'undefined'
    ? (document as unknown as FullscreenDocumentLike)
    : null
): boolean {
  if (!doc) return false;
  return Boolean(
    doc.fullscreenElement ||
      doc.webkitFullscreenElement ||
      doc.mozFullScreenElement ||
      doc.msFullscreenElement
  );
}

/**
 * Requests browser fullscreen immediately (0ms delay) across standard and vendor-prefixed APIs.
 * Never throws unhandled rejections when a browser requires a user gesture.
 */
export async function requestElementFullscreen(
  el: FullscreenElementLike | null | undefined = typeof document !== 'undefined'
    ? (document.documentElement as unknown as FullscreenElementLike)
    : null
): Promise<boolean> {
  if (!el) return false;
  try {
    if (typeof el.requestFullscreen === 'function') {
      try {
        await el.requestFullscreen({ navigationUI: 'hide' });
        return true;
      } catch (err) {
        // Retry without options only if FullscreenOptions dictionary itself caused a TypeError
        if (err instanceof TypeError) {
          try {
            await el.requestFullscreen();
            return true;
          } catch {
            return false;
          }
        }
        return false;
      }
    }
    if (typeof el.webkitRequestFullscreen === 'function') {
      await el.webkitRequestFullscreen();
      return true;
    }
    if (typeof el.mozRequestFullScreen === 'function') {
      await el.mozRequestFullScreen();
      return true;
    }
    if (typeof el.msRequestFullscreen === 'function') {
      await el.msRequestFullscreen();
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

/**
 * Exits fullscreen cleanly across standard and vendor-prefixed APIs.
 */
export async function exitDocumentFullscreen(
  doc: FullscreenDocumentLike | null | undefined = typeof document !== 'undefined'
    ? (document as unknown as FullscreenDocumentLike)
    : null
): Promise<boolean> {
  if (!doc) return false;
  try {
    if (typeof doc.exitFullscreen === 'function') {
      await doc.exitFullscreen();
      return true;
    }
    if (typeof doc.webkitExitFullscreen === 'function') {
      await doc.webkitExitFullscreen();
      return true;
    }
    if (typeof doc.mozCancelFullScreen === 'function') {
      await doc.mozCancelFullScreen();
      return true;
    }
    if (typeof doc.msExitFullscreen === 'function') {
      await doc.msExitFullscreen();
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

export interface AutoFullscreenController {
  /** Attempt fullscreen immediately (e.g. inside a synchronous user click handler) */
  tryEnterNow: () => Promise<boolean>;
  /** Call when user explicitly clicks the Exit Fullscreen toggle so we don't re-force it */
  markManualExit: () => void;
  /** Call when user explicitly clicks the Enter Fullscreen toggle */
  markManualEnter: () => void;
  /** Unregister all listeners */
  cleanup: () => void;
}

const GESTURE_EVENTS = ['pointerdown', 'touchstart', 'click', 'keydown'] as const;
const FULLSCREEN_CHANGE_EVENTS = [
  'fullscreenchange',
  'webkitfullscreenchange',
  'mozfullscreenchange',
  'MSFullscreenChange',
] as const;

/**
 * Automatically enters fullscreen on first app load with 0ms delay:
 * 1. Calls requestFullscreen() immediately on initialization (succeeds directly in kiosk,
 *    WebView, installed PWA, and permissive environments without waiting for any delay).
 * 2. Simultaneously arms capture-phase listeners on the very first user gesture anywhere
 *    on the screen (pointerdown / touchstart / click / keydown) so standard browsers that
 *    enforce user-activation enter fullscreen instantaneously on the user's first tap/key
 *    without ever needing to click the top-right fullscreen button.
 * 3. Respects explicit user exit (Esc or Minimize button) and never fights the user by
 *    forcing fullscreen back after they exit.
 */
export function initAutoFullscreen(options?: {
  doc?: FullscreenDocumentLike | null;
  win?: FullscreenWindowLike | null;
  onFullscreenChange?: (isFullscreen: boolean) => void;
}): AutoFullscreenController {
  const doc =
    options?.doc !== undefined
      ? options.doc
      : typeof document !== 'undefined'
        ? (document as unknown as FullscreenDocumentLike)
        : null;
  const win =
    options?.win !== undefined
      ? options.win
      : typeof window !== 'undefined'
        ? (window as unknown as FullscreenWindowLike)
        : null;

  if (!doc || !win) {
    return {
      tryEnterNow: async () => false,
      markManualExit: () => {},
      markManualEnter: () => {},
      cleanup: () => {},
    };
  }

  let hasEnteredFullscreenOnce = isDocumentFullscreen(doc);
  let userOptedOut = false;
  let gestureListenersAttached = false;
  let inFlight = false;

  const detachGestureListeners = () => {
    if (!gestureListenersAttached) return;
    gestureListenersAttached = false;
    for (const evt of GESTURE_EVENTS) {
      win.removeEventListener(evt, handleFirstGesture, true);
    }
  };

  const tryEnterNow = async (fromUserGesture = false): Promise<boolean> => {
    if (userOptedOut) return false;
    if (isDocumentFullscreen(doc)) {
      hasEnteredFullscreenOnce = true;
      detachGestureListeners();
      options?.onFullscreenChange?.(true);
      return true;
    }
    if (inFlight && !fromUserGesture) return false;
    inFlight = true;
    try {
      const ok = await requestElementFullscreen(doc.documentElement);
      if (ok || isDocumentFullscreen(doc)) {
        hasEnteredFullscreenOnce = true;
        detachGestureListeners();
        options?.onFullscreenChange?.(true);
        return true;
      }
      return false;
    } finally {
      inFlight = false;
    }
  };

  const handleFirstGesture: EventListener = (event) => {
    if (userOptedOut) {
      detachGestureListeners();
      return;
    }
    // If user is explicitly clicking the fullscreen toggle button, let its handler run
    const target = event?.target as { closest?: (sel: string) => Element | null } | null;
    if (target && typeof target.closest === 'function' && target.closest('[data-testid="btn-fullscreen"]')) {
      return;
    }
    // Ignore Escape key so pressing Esc never triggers fullscreen
    if ('key' in event && (event as KeyboardEvent).key === 'Escape') {
      return;
    }
    if (isDocumentFullscreen(doc)) {
      hasEnteredFullscreenOnce = true;
      detachGestureListeners();
      return;
    }
    // Synchronously initiate requestFullscreen inside the user gesture call stack (0ms delay)
    void tryEnterNow(true);
  };

  const attachGestureListeners = () => {
    if (gestureListenersAttached || userOptedOut || isDocumentFullscreen(doc)) return;
    gestureListenersAttached = true;
    for (const evt of GESTURE_EVENTS) {
      win.addEventListener(evt, handleFirstGesture, { capture: true, passive: true });
    }
  };

  const handleFullscreenChange: EventListener = () => {
    const active = isDocumentFullscreen(doc);
    options?.onFullscreenChange?.(active);
    if (active) {
      hasEnteredFullscreenOnce = true;
      detachGestureListeners();
    } else if (hasEnteredFullscreenOnce) {
      // User exited fullscreen (e.g., pressed Esc) — respect their choice
      userOptedOut = true;
      detachGestureListeners();
    }
  };

  for (const evt of FULLSCREEN_CHANGE_EVENTS) {
    doc.addEventListener(evt, handleFullscreenChange);
  }

  // Attempt immediately (0ms delay) and arm zero-delay gesture fallback
  attachGestureListeners();
  if (!hasEnteredFullscreenOnce) {
    void tryEnterNow();
  }

  return {
    tryEnterNow,
    markManualExit: () => {
      userOptedOut = true;
      detachGestureListeners();
    },
    markManualEnter: () => {
      userOptedOut = false;
    },
    cleanup: () => {
      detachGestureListeners();
      for (const evt of FULLSCREEN_CHANGE_EVENTS) {
        doc.removeEventListener(evt, handleFullscreenChange);
      }
    },
  };
}
