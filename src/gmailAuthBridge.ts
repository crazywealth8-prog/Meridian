import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  signInWithPopup,
  GoogleAuthProvider,
  onAuthStateChanged,
  type User,
} from 'firebase/auth';
import firebaseConfig from '../firebase-applet-config.json';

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
let cachedAccessToken: string | null = null;
let currentGoogleUser: User | null = null;
let authChecked = false;

export interface GmailBridgeState {
  isCheckingAuth: boolean;
  connected: boolean;
  email: string;
  displayName: string;
}

type StateListener = (state: GmailBridgeState) => void;
const listeners = new Set<StateListener>();

function getState(): GmailBridgeState {
  return {
    isCheckingAuth: !authChecked,
    connected: Boolean(cachedAccessToken && currentGoogleUser),
    email: currentGoogleUser?.email || '',
    displayName: currentGoogleUser?.displayName || '',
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
    } else if (!isSigningIn) {
      // Token is strictly in memory; after page reload user must reconnect via popup
      cachedAccessToken = null;
      currentGoogleUser = null;
    }
  } else {
    cachedAccessToken = null;
    currentGoogleUser = null;
  }
  notifyListeners();
});

export async function connectGmail(): Promise<GmailBridgeState> {
  isSigningIn = true;
  try {
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Could not obtain Gmail send permission from Google sign-in.');
    }
    cachedAccessToken = credential.accessToken;
    currentGoogleUser = result.user;
    authChecked = true;
    notifyListeners();
    return getState();
  } finally {
    isSigningIn = false;
  }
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
  getState: () => GmailBridgeState;
  connectGmail: () => Promise<GmailBridgeState>;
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
  getState,
  connectGmail,
  disconnectGmail,
  getAccessToken: getGmailAccessToken,
  invalidateToken: invalidateGmailToken,
  subscribe: subscribeGmailState,
};

window.dispatchEvent(new CustomEvent('meridian:gmail-bridge-ready'));
