import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  browserPopupRedirectResolver,
  GoogleAuthProvider,
  onAuthStateChanged,
  type User,
} from 'firebase/auth';
import firebaseConfig from '../firebase-applet-config.json';
import {
  buildFullTabRedirectUrl,
  hasGmailRedirectParam,
  stripGmailRedirectParam,
  classifyGoogleAuthError,
  type GoogleAuthErrorGuidance,
} from './gmailAuthHelpers.ts';

export const GMAIL_SCOPES = ['https://www.googleapis.com/auth/gmail.send'] as const;

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
const auth = getAuth(app);

const provider = new GoogleAuthProvider();
for (const scope of GMAIL_SCOPES) {
  provider.addScope(scope);
}
provider.setCustomParameters({ prompt: 'select_account' });

// Strictly in-memory token storage (never localStorage or sessionStorage)
let isSigningIn = false;
let isRedirecting = false;
let cachedAccessToken: string | null = null;
let currentGoogleUser: User | null = null;
let authChecked = false;
let redirectChecked = false;
let lastAuthNotice: string | null = null;

export function isEmbeddedInIframe(): boolean {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export function getFullTabRedirectUrl(): string {
  return buildFullTabRedirectUrl(window.location.href);
}

export interface GmailBridgeState {
  isCheckingAuth: boolean;
  isRedirecting: boolean;
  inIframe: boolean;
  fullTabUrl: string;
  connected: boolean;
  email: string;
  displayName: string;
  notice: string | null;
}

type StateListener = (state: GmailBridgeState) => void;
const listeners = new Set<StateListener>();

function getState(): GmailBridgeState {
  return {
    isCheckingAuth: !(authChecked && redirectChecked),
    isRedirecting,
    inIframe: isEmbeddedInIframe(),
    fullTabUrl: getFullTabRedirectUrl(),
    connected: Boolean(cachedAccessToken && currentGoogleUser),
    email: currentGoogleUser?.email || '',
    displayName: currentGoogleUser?.displayName || '',
    notice: lastAuthNotice,
  };
}

function notifyListeners(): void {
  const snapshot = getState();
  for (const listener of listeners) {
    try {
      listener(snapshot);
    } catch {
      // ignore listener errors
    }
  }
}

onAuthStateChanged(auth, (user: User | null) => {
  authChecked = true;
  if (user) {
    if (cachedAccessToken) {
      currentGoogleUser = user;
    } else if (!isSigningIn && redirectChecked) {
      // Token is strictly in memory; after reload user must reconnect
      cachedAccessToken = null;
      currentGoogleUser = null;
    }
  } else {
    cachedAccessToken = null;
    currentGoogleUser = null;
  }
  notifyListeners();
});

async function initializeRedirectAuth(): Promise<void> {
  try {
    const redirectResult = await getRedirectResult(auth, browserPopupRedirectResolver);
    if (redirectResult) {
      const credential = GoogleAuthProvider.credentialFromResult(redirectResult);
      if (credential?.accessToken) {
        cachedAccessToken = credential.accessToken;
        currentGoogleUser = redirectResult.user;
        lastAuthNotice = `Gmail connected (${redirectResult.user.email || 'Google account'}). Your 6-digit verification code will be sent to your inbox.`;
      }
    }
  } catch (err) {
    const guidance = classifyGoogleAuthError(err, isEmbeddedInIframe());
    lastAuthNotice = guidance.message;
  } finally {
    redirectChecked = true;
    notifyListeners();
  }

  // If opened in a fresh top-level tab via the no-popup link (?gmail_redirect=1),
  // strip the query param to prevent loops and immediately trigger redirect sign-in.
  if (!cachedAccessToken && !isEmbeddedInIframe() && hasGmailRedirectParam(window.location.href)) {
    const cleanUrl = stripGmailRedirectParam(window.location.href);
    try {
      window.history.replaceState({}, '', cleanUrl);
    } catch {
      // ignore history errors
    }
    isRedirecting = true;
    notifyListeners();
    try {
      await signInWithRedirect(auth, provider, browserPopupRedirectResolver);
    } catch (err) {
      isRedirecting = false;
      const guidance = classifyGoogleAuthError(err, false);
      lastAuthNotice = guidance.message;
      notifyListeners();
    }
  }
}

void initializeRedirectAuth();

export async function connectGmailViaRedirect(): Promise<void> {
  isSigningIn = true;
  isRedirecting = true;
  lastAuthNotice = null;
  notifyListeners();
  try {
    await signInWithRedirect(auth, provider, browserPopupRedirectResolver);
  } catch (err) {
    isRedirecting = false;
    isSigningIn = false;
    notifyListeners();
    throw err;
  }
}

export function connectGmail(): Promise<GmailBridgeState> {
  // CRITICAL: Invoke signInWithPopup synchronously inside the click gesture
  // (no preceding await) so Chrome allows the popup window.
  isSigningIn = true;
  lastAuthNotice = null;

  const popupPromise = signInWithPopup(auth, provider, browserPopupRedirectResolver);

  return popupPromise
    .then((result) => {
      const credential = GoogleAuthProvider.credentialFromResult(result);
      if (!credential?.accessToken) {
        throw new Error('Could not obtain Gmail send permission from Google sign-in.');
      }
      cachedAccessToken = credential.accessToken;
      currentGoogleUser = result.user;
      authChecked = true;
      redirectChecked = true;
      notifyListeners();
      return getState();
    })
    .catch(async (err) => {
      const inIframe = isEmbeddedInIframe();
      const guidance = classifyGoogleAuthError(err, inIframe);

      // When top-level and Chrome blocked the popup, automatically fall back to popup-free redirect
      if (guidance.shouldAutoRedirect && !inIframe) {
        isRedirecting = true;
        notifyListeners();
        await signInWithRedirect(auth, provider, browserPopupRedirectResolver);
        return getState();
      }

      const enriched = new Error(guidance.message) as Error & {
        code?: string;
        guidance?: GoogleAuthErrorGuidance;
      };
      enriched.code = guidance.code;
      enriched.guidance = guidance;
      throw enriched;
    })
    .finally(() => {
      isSigningIn = false;
    });
}

export function getGmailAccessToken(): string | null {
  return cachedAccessToken;
}

export function invalidateGmailToken(): void {
  cachedAccessToken = null;
  notifyListeners();
}

export async function disconnectGmail(): Promise<void> {
  cachedAccessToken = null;
  currentGoogleUser = null;
  lastAuthNotice = null;
  try {
    await auth.signOut();
  } catch {
    // ignore signOut errors when already signed out
  }
  notifyListeners();
}

export function subscribeGmailState(listener: StateListener): () => void {
  listeners.add(listener);
  listener(getState());
  return () => {
    listeners.delete(listener);
  };
}

export interface MeridianGmailAuthBridge {
  scopes: readonly string[];
  isEmbeddedInIframe: () => boolean;
  getFullTabRedirectUrl: () => string;
  classifyError: (err: unknown) => GoogleAuthErrorGuidance;
  getState: () => GmailBridgeState;
  connectGmail: () => Promise<GmailBridgeState>;
  connectGmailViaRedirect: () => Promise<void>;
  disconnectGmail: () => Promise<void>;
  getAccessToken: () => string | null;
  invalidateToken: () => void;
  subscribe: (listener: StateListener) => () => void;
}

declare global {
  interface Window {
    __MERIDIAN_GMAIL_AUTH__?: MeridianGmailAuthBridge;
  }
}

window.__MERIDIAN_GMAIL_AUTH__ = {
  scopes: GMAIL_SCOPES,
  isEmbeddedInIframe,
  getFullTabRedirectUrl,
  classifyError: (err: unknown) => classifyGoogleAuthError(err, isEmbeddedInIframe()),
  getState,
  connectGmail,
  connectGmailViaRedirect,
  disconnectGmail,
  getAccessToken: getGmailAccessToken,
  invalidateToken: invalidateGmailToken,
  subscribe: subscribeGmailState,
};

window.dispatchEvent(new CustomEvent('meridian:gmail-bridge-ready'));
