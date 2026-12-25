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
  hasGoogleRedirectParam,
  stripGoogleRedirectParam,
  classifyGoogleAuthError,
  type GoogleAuthErrorGuidance,
} from './gmailAuthHelpers.ts';

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
const auth = getAuth(app);

// Standard Google Sign-In only (no extra Workspace scopes)
const provider = new GoogleAuthProvider();
provider.setCustomParameters({ prompt: 'select_account' });

let isRedirecting = false;
let currentGoogleUser: User | null = null;
let authChecked = false;
let redirectChecked = false;
let lastError: string | null = null;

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

export interface GoogleUserProfile {
  uid: string;
  email: string;
  name: string;
  photoURL: string;
}

export interface GoogleAuthState {
  isCheckingAuth: boolean;
  isRedirecting: boolean;
  inIframe: boolean;
  fullTabUrl: string;
  authenticated: boolean;
  user: GoogleUserProfile | null;
  error: string | null;
}

type StateListener = (state: GoogleAuthState) => void;
const listeners = new Set<StateListener>();

function mapUser(user: User | null): GoogleUserProfile | null {
  if (!user) return null;
  return {
    uid: user.uid,
    email: user.email || '',
    name: user.displayName || user.email || 'Google Member',
    photoURL: user.photoURL || '',
  };
}

function getState(): GoogleAuthState {
  return {
    isCheckingAuth: !(authChecked && redirectChecked),
    isRedirecting,
    inIframe: isEmbeddedInIframe(),
    fullTabUrl: getFullTabRedirectUrl(),
    authenticated: Boolean(currentGoogleUser),
    user: mapUser(currentGoogleUser),
    error: lastError,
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
  currentGoogleUser = user;
  if (user) {
    lastError = null;
    isRedirecting = false;
  }
  notifyListeners();
});

async function initializeRedirectAuth(): Promise<void> {
  try {
    const redirectResult = await getRedirectResult(auth, browserPopupRedirectResolver);
    if (redirectResult?.user) {
      currentGoogleUser = redirectResult.user;
      lastError = null;
    }
  } catch (err) {
    const guidance = classifyGoogleAuthError(err, isEmbeddedInIframe());
    lastError = guidance.message;
  } finally {
    redirectChecked = true;
    notifyListeners();
  }

  // If opened in a top-level tab via the no-popup link (?google_redirect=1),
  // clean the URL first so returning from Google never loops, then redirect immediately.
  if (!currentGoogleUser && !isEmbeddedInIframe() && hasGoogleRedirectParam(window.location.href)) {
    const cleanUrl = stripGoogleRedirectParam(window.location.href);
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
      lastError = guidance.message;
      notifyListeners();
    }
  }
}

void initializeRedirectAuth();

export async function signInWithGoogleRedirect(): Promise<void> {
  isRedirecting = true;
  lastError = null;
  notifyListeners();
  try {
    await signInWithRedirect(auth, provider, browserPopupRedirectResolver);
  } catch (err) {
    isRedirecting = false;
    const guidance = classifyGoogleAuthError(err, isEmbeddedInIframe());
    lastError = guidance.message;
    notifyListeners();
    throw err;
  }
}

export function signInWithGoogle(): Promise<GoogleAuthState> {
  // CRITICAL: Invoke signInWithPopup synchronously inside the click gesture
  // (no preceding await) so Chrome allows the popup window.
  lastError = null;
  const popupPromise = signInWithPopup(auth, provider, browserPopupRedirectResolver);

  return popupPromise
    .then((result) => {
      currentGoogleUser = result.user;
      authChecked = true;
      redirectChecked = true;
      isRedirecting = false;
      notifyListeners();
      return getState();
    })
    .catch(async (err) => {
      const inIframe = isEmbeddedInIframe();
      const guidance = classifyGoogleAuthError(err, inIframe);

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
    });
}

export async function signOutGoogle(): Promise<void> {
  currentGoogleUser = null;
  lastError = null;
  isRedirecting = false;
  try {
    await auth.signOut();
  } catch {
    // ignore signOut errors
  }
  notifyListeners();
}

export function subscribeGoogleAuth(listener: StateListener): () => void {
  listeners.add(listener);
  listener(getState());
  return () => {
    listeners.delete(listener);
  };
}

export interface MeridianGoogleAuthBridge {
  isEmbeddedInIframe: () => boolean;
  getFullTabRedirectUrl: () => string;
  classifyError: (err: unknown) => GoogleAuthErrorGuidance;
  getState: () => GoogleAuthState;
  signIn: () => Promise<GoogleAuthState>;
  signInRedirect: () => Promise<void>;
  signOut: () => Promise<void>;
  subscribe: (listener: StateListener) => () => void;
}

declare global {
  interface Window {
    __MERIDIAN_GOOGLE_AUTH__?: MeridianGoogleAuthBridge;
  }
}

window.__MERIDIAN_GOOGLE_AUTH__ = {
  isEmbeddedInIframe,
  getFullTabRedirectUrl,
  classifyError: (err: unknown) => classifyGoogleAuthError(err, isEmbeddedInIframe()),
  getState,
  signIn: signInWithGoogle,
  signInRedirect: signInWithGoogleRedirect,
  signOut: signOutGoogle,
  subscribe: subscribeGoogleAuth,
};

window.dispatchEvent(new CustomEvent('meridian:google-auth-ready'));
