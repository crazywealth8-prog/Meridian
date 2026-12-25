import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFullTabRedirectUrl,
  hasGoogleRedirectParam,
  stripGoogleRedirectParam,
  classifyGoogleAuthError,
} from './gmailAuthHelpers.ts';

test('buildFullTabRedirectUrl and stripGoogleRedirectParam round-trip safely without redirect loops', () => {
  const base = 'https://meridian-8fjc.vercel.app/workspace?tab=home#top';
  const redirectUrl = buildFullTabRedirectUrl(base);
  assert.equal(hasGoogleRedirectParam(redirectUrl), true);
  assert.match(redirectUrl, /google_redirect=1/);
  assert.match(redirectUrl, /tab=home/);

  const cleaned = stripGoogleRedirectParam(redirectUrl);
  assert.equal(cleaned, '/workspace?tab=home#top');
  assert.equal(hasGoogleRedirectParam(`https://meridian-8fjc.vercel.app${cleaned}`), false);

  // Rejects unsafe schemes
  assert.equal(buildFullTabRedirectUrl('javascript:alert(1)'), '/?google_redirect=1');
});

test('classifyGoogleAuthError auto-redirects top-level popup blocks and guides iframe users to full-tab link', () => {
  const topLevelBlocked = classifyGoogleAuthError({ code: 'auth/popup-blocked' }, false);
  assert.equal(topLevelBlocked.shouldAutoRedirect, true);
  assert.equal(topLevelBlocked.highlightNoPopupOption, true);

  const iframeBlocked = classifyGoogleAuthError({ code: 'auth/popup-blocked' }, true);
  assert.equal(iframeBlocked.shouldAutoRedirect, false);
  assert.equal(iframeBlocked.highlightNoPopupOption, true);
  assert.match(iframeBlocked.message, /Full Tab/i);

  const closedByUser = classifyGoogleAuthError({ code: 'auth/popup-closed-by-user' }, true);
  assert.equal(closedByUser.shouldAutoRedirect, false);
  assert.match(closedByUser.message, /closed/i);

  const unauthDomain = classifyGoogleAuthError({ code: 'auth/unauthorized-domain' }, false);
  assert.equal(unauthDomain.shouldAutoRedirect, false);
  assert.match(unauthDomain.message, /Authorized domains/i);
});
