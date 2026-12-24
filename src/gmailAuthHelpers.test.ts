import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFullTabRedirectUrl,
  hasGmailRedirectParam,
  stripGmailRedirectParam,
  classifyGoogleAuthError,
} from './gmailAuthHelpers.ts';

test('buildFullTabRedirectUrl and stripGmailRedirectParam round-trip safely without redirect loops', () => {
  const base = 'https://ais-dev.example.run.app/workspace?tab=home#top';
  const redirectUrl = buildFullTabRedirectUrl(base);
  assert.equal(hasGmailRedirectParam(redirectUrl), true);
  assert.match(redirectUrl, /gmail_redirect=1/);
  assert.match(redirectUrl, /tab=home/);

  const cleaned = stripGmailRedirectParam(redirectUrl);
  assert.equal(cleaned, '/workspace?tab=home#top');
  assert.equal(hasGmailRedirectParam(`https://ais-dev.example.run.app${cleaned}`), false);

  // Rejects unsafe schemes
  assert.equal(buildFullTabRedirectUrl('javascript:alert(1)'), '/?gmail_redirect=1');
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
  assert.match(unauthDomain.message, /authorized/i);
});
