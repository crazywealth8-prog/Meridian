export interface GoogleAuthErrorGuidance {
  code: string;
  message: string;
  shouldAutoRedirect: boolean;
  highlightNoPopupOption: boolean;
}

export function buildFullTabRedirectUrl(currentHref: string): string {
  try {
    const parsed = new URL(currentHref);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return '/?google_redirect=1';
    }
    parsed.searchParams.set('google_redirect', '1');
    return parsed.toString();
  } catch {
    return '/?google_redirect=1';
  }
}

export function hasGoogleRedirectParam(currentHref: string): boolean {
  try {
    const parsed = new URL(currentHref);
    return parsed.searchParams.get('google_redirect') === '1';
  } catch {
    return false;
  }
}

export function stripGoogleRedirectParam(currentHref: string): string {
  try {
    const parsed = new URL(currentHref);
    parsed.searchParams.delete('google_redirect');
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return '/';
  }
}

export function classifyGoogleAuthError(
  err: unknown,
  inIframe: boolean
): GoogleAuthErrorGuidance {
  const rawCode =
    err && typeof err === 'object' && 'code' in err && typeof (err as { code?: unknown }).code === 'string'
      ? (err as { code: string }).code
      : '';

  if (
    rawCode === 'auth/popup-blocked' ||
    rawCode === 'auth/popup-blocked-in-iframe' ||
    rawCode === 'auth/operation-not-supported-in-this-environment'
  ) {
    if (!inIframe) {
      return {
        code: rawCode,
        message: 'Chrome blocked the pop-up window. Switching to direct page sign-in...',
        shouldAutoRedirect: true,
        highlightNoPopupOption: true,
      };
    }
    return {
      code: rawCode,
      message:
        'Chrome blocked the pop-up inside this preview frame. Click "Continue in Full Tab (No Pop-ups)" below to sign in with Google.',
      shouldAutoRedirect: false,
      highlightNoPopupOption: true,
    };
  }

  if (rawCode === 'auth/popup-closed-by-user') {
    return {
      code: rawCode,
      message:
        'Google sign-in window was closed before finishing. Click Sign in with Google again or use the no-popup option below.',
      shouldAutoRedirect: false,
      highlightNoPopupOption: true,
    };
  }

  if (rawCode === 'auth/cancelled-popup-request') {
    return {
      code: rawCode,
      message: 'Another sign-in window is already opening. Please complete it or try once more.',
      shouldAutoRedirect: false,
      highlightNoPopupOption: false,
    };
  }

  if (rawCode === 'auth/unauthorized-domain') {
    return {
      code: rawCode,
      message:
        'This domain is not yet authorized for Google sign-in. Add this hostname under Firebase Console → Authentication → Settings → Authorized domains.',
      shouldAutoRedirect: false,
      highlightNoPopupOption: false,
    };
  }

  if (rawCode === 'auth/network-request-failed') {
    return {
      code: rawCode,
      message: 'Network error while connecting to Google. Check your connection and try again.',
      shouldAutoRedirect: false,
      highlightNoPopupOption: false,
    };
  }

  return {
    code: rawCode || 'auth/unknown',
    message: inIframe
      ? 'Google pop-up could not complete in this frame. Use "Continue in Full Tab (No Pop-ups)" below to sign in.'
      : 'Could not complete Google pop-up sign-in. Use "Continue without pop-up" below instead.',
    shouldAutoRedirect: false,
    highlightNoPopupOption: true,
  };
}
