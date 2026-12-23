import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tapenaka-stores-test-'));
process.env.TAPENAKA_DB_FILE = path.join(tempDir, 'stores.sqlite');
process.env.TAPENAKA_SILENT_LOGS = '1';

const {
  isRemoteMirrorAllowed,
  readModuleSnapshot,
  writeModuleSnapshot,
} = await import('../src/server/persistentDb.ts');
const { InFlightCoalescer, TimedLruCache } = await import('../src/server/cacheUtils.ts');
const { sbResolveUser } = await import('../src/server/supabaseAdapter.ts');
const { clearErrorLogs, listErrorLogs, recordErrorLog, sanitizeLogContext } = await import(
  '../src/server/errorLogger.ts'
);
const {
  createDefaultPrivacyConfig,
  getPrivacyPageConfig,
  resetPrivacyPageConfig,
  sanitizePrivacyConfig,
  updatePrivacyPageConfig,
} = await import('../src/server/privacyStore.ts');
const {
  createBrokenReport,
  createOrVoteContentRequest,
  listBrokenReports,
  listContentRequests,
  toggleVoteContentRequest,
  updateBrokenReportStatus,
  updateContentRequestStatus,
} = await import('../src/server/requestsStore.ts');
const {
  getPushStats,
  getVapidPublicKey,
  removePushSubscription,
  syncPushSubscriptionProFlag,
  upsertPushSubscription,
} = await import('../src/server/webPushStore.ts');
const {
  acceptFriendRequest,
  cancelFriendRequest,
  cleanupUserFriendRequests,
  createOrMatchFriendRequest,
  declineFriendRequest,
  listUserFriendRequests,
} = await import('../src/server/friendsStore.ts');
const {
  DEFAULT_PINOY_DOWNLOAD_MESSAGE,
  DEFAULT_PINOY_MEDIA_BASE_URL,
  DEFAULT_PINOY_PLAYER_TEMPLATE,
  validatePinoyApiUrl,
  validatePinoyMediaBaseUrl,
  validatePinoyPlayerTemplate,
  resolvePinoyPlayerUrl,
  embedToDirectDownloadUrl,
  isDirectDownloadUrl,
  sanitizePinoyDownloadMessage,
  sanitizeExternalHttpUrl,
  resolvePinoyMediaUrl,
  fetchPinoyFacets,
  fetchPinoyList,
  fetchPinoyDetail,
} = await import('../src/server/pinoyService.ts');

test.after(() => {
  fs.rmSync(tempDir, { recursive: true, force: true });
});

test('errorLogger redacts sensitive fields, filters, counts, and clears logs', () => {
  clearErrorLogs();

  const redacted = sanitizeLogContext({
    email: 'user@example.com',
    password: 'super-secret-password',
    nested: {
      accessToken: 'jwt-token-value',
      apiKey: 'secret-api-key',
      safeField: 'visible',
    },
  }) as Record<string, unknown>;

  assert.equal(redacted.password, '[REDACTED]');
  assert.equal((redacted.nested as Record<string, unknown>).accessToken, '[REDACTED]');
  assert.equal((redacted.nested as Record<string, unknown>).apiKey, '[REDACTED]');
  assert.equal((redacted.nested as Record<string, unknown>).safeField, 'visible');

  recordErrorLog({
    level: 'fatal',
    source: 'api',
    message: 'Crash critique test',
    route: '/api/test',
    method: 'POST',
    statusCode: 500,
    context: { token: 'abc123', action: 'checkout' },
  });
  recordErrorLog({
    level: 'warn',
    source: 'upstream',
    message: 'Timeout TMDB test',
  });

  const all = listErrorLogs();
  assert.equal(all.counts.total, 2);
  assert.equal(all.counts.fatal, 1);
  assert.equal(all.counts.warn, 1);
  const fatalEntry = all.logs.find((l) => l.level === 'fatal');
  assert.equal(fatalEntry?.context?.token, '[REDACTED]');

  const filtered = listErrorLogs({ level: 'fatal', source: 'api' });
  assert.equal(filtered.logs.length, 1);
  assert.equal(filtered.logs[0]?.message, 'Crash critique test');

  const deleted = clearErrorLogs();
  assert.equal(deleted, 2);
  assert.equal(listErrorLogs().counts.total, 0);
});

test('privacyStore provides defaults, sanitizes updates, and resets cleanly', () => {
  const defaults = createDefaultPrivacyConfig();
  assert.equal(defaults.sections.length, 4);
  const initial = getPrivacyPageConfig();
  assert.equal(initial.sections.length, 4);

  const sanitized = sanitizePrivacyConfig({
    title: '  Confidentialité Custom  ',
    sections: [
      {
        id: 'sec-custom',
        title: 'Ma Section',
        items: [
          {
            id: 'it-1',
            icon: 'not-a-valid-icon',
            title: 'Point test',
            description: 'Description test',
            technicalDetails: 'AES-256',
          },
        ],
      },
    ],
  });
  assert.equal(sanitized.title, 'Confidentialité Custom');
  assert.equal(sanitized.sections[0]?.items[0]?.icon, 'shield');

  const updated = updatePrivacyPageConfig(sanitized);
  assert.equal(updated.title, 'Confidentialité Custom');
  assert.equal(getPrivacyPageConfig().sections.length, 1);

  const reset = resetPrivacyPageConfig();
  assert.equal(reset.sections.length, 4);
});

test('requestsStore persists broken reports, content requests, and merges duplicate votes', () => {
  const report = createBrokenReport({
    itemType: 'serie',
    itemId: '9650',
    itemTitle: 'GIFT',
    season: 1,
    episode: 2,
    reason: 'Lecteur hors ligne',
    comment: 'Erreur 404 sur le lecteur',
    userId: null,
    username: 'Testeur',
  });
  assert.equal(report.status, 'pending');
  assert.equal(listBrokenReports().length, 1);

  const resolved = updateBrokenReportStatus(report.id, 'resolved', 'Lien remplacé');
  assert.equal(resolved?.status, 'resolved');
  assert.equal(resolved?.adminNote, 'Lien remplacé');

  const first = createOrVoteContentRequest({
    mediaType: 'film',
    title: 'Inception',
    year: 2010,
    tmdbId: '27205',
    viewerKey: 'v:guest-1',
    username: 'Invité 1',
  });
  assert.equal(first.merged, false);
  assert.equal(first.request.votes, 1);

  const duplicate = createOrVoteContentRequest({
    mediaType: 'film',
    title: 'inception',
    year: 2010,
    tmdbId: '27205',
    viewerKey: 'v:guest-2',
    username: 'Invité 2',
  });
  assert.equal(duplicate.merged, true);
  assert.equal(duplicate.request.votes, 2);

  const toggledOff = toggleVoteContentRequest(first.request.id, 'v:guest-2');
  assert.equal(toggledOff?.votes, 1);

  const added = updateContentRequestStatus(first.request.id, {
    status: 'added',
    resolvedItemUrl: '/film/24417',
  });
  assert.equal(added?.status, 'added');
  assert.equal(listContentRequests().length, 1);
});

test('webPushStore manages VAPID key, member/guest subscriptions, Pro sync, and cleanup', () => {
  const publicKey = getVapidPublicKey();
  assert.ok(publicKey.length > 30);

  upsertPushSubscription({
    endpoint: 'https://push.example.com/sub-guest',
    p256dh: 'guest-p256dh',
    auth: 'guest-auth',
    userId: null,
    isPro: false,
    userAgent: 'Mozilla/5.0 Chrome Windows',
  });
  upsertPushSubscription({
    endpoint: 'https://push.example.com/sub-member',
    p256dh: 'member-p256dh',
    auth: 'member-auth',
    userId: 'user-42',
    isPro: false,
    userAgent: 'Mozilla/5.0 Firefox Linux',
  });

  let stats = getPushStats();
  assert.equal(stats.totalDevices, 2);
  assert.equal(stats.guestDevices, 1);
  assert.equal(stats.memberDevices, 1);
  assert.equal(stats.proDevices, 0);

  syncPushSubscriptionProFlag('user-42', true);
  stats = getPushStats();
  assert.equal(stats.proDevices, 1);

  assert.equal(removePushSubscription('https://push.example.com/sub-guest'), true);
  assert.equal(removePushSubscription('https://push.example.com/sub-member'), true);
  assert.equal(getPushStats().totalDevices, 0);
});

test('friendsStore handles requests, permission guards, decline, cancel, and mutual match', () => {
  const alice = { id: 'u-alice', username: 'alice', avatar: null, isPro: false };
  const bob = { id: 'u-bob', username: 'bob', avatar: null, isPro: true };
  const charlie = { id: 'u-charlie', username: 'charlie', avatar: null, isPro: false };

  const created = createOrMatchFriendRequest({ fromUser: alice, toUser: bob });
  assert.equal(created.outcome, 'created');
  assert.ok(created.request);
  assert.equal(listUserFriendRequests(alice.id).outgoing.length, 1);
  assert.equal(listUserFriendRequests(bob.id).incoming.length, 1);

  // Duplicate outgoing returns already_pending without duplicating
  const dup = createOrMatchFriendRequest({ fromUser: alice, toUser: bob });
  assert.equal(dup.outcome, 'already_pending');
  assert.equal(listUserFriendRequests(bob.id).incoming.length, 1);

  // Sender cannot accept their own request
  const unauthorized = acceptFriendRequest(created.request.id, alice.id);
  assert.equal(unauthorized.ok, false);

  // Bob declines; Alice can send again later
  const declined = declineFriendRequest(created.request.id, bob.id);
  assert.equal(declined.ok, true);
  assert.equal(listUserFriendRequests(bob.id).incoming.length, 0);

  const reRequested = createOrMatchFriendRequest({ fromUser: alice, toUser: bob });
  assert.equal(reRequested.outcome, 'created');
  assert.ok(reRequested.request);

  // Bob accepts
  const accepted = acceptFriendRequest(reRequested.request.id, bob.id);
  assert.equal(accepted.ok, true);
  assert.equal(listUserFriendRequests(bob.id).incoming.length, 0);

  // Mutual auto-accept when Charlie asks Alice, then Alice asks Charlie
  const cToA = createOrMatchFriendRequest({ fromUser: charlie, toUser: alice });
  assert.equal(cToA.outcome, 'created');
  const aToC = createOrMatchFriendRequest({ fromUser: alice, toUser: charlie });
  assert.equal(aToC.outcome, 'matched_accept');
  assert.equal(listUserFriendRequests(alice.id).incoming.length, 0);

  // Cancel test
  const bToC = createOrMatchFriendRequest({ fromUser: bob, toUser: charlie });
  assert.ok(bToC.request);
  const cancelled = cancelFriendRequest(bToC.request.id, bob.id);
  assert.equal(cancelled.ok, true);
  assert.equal(listUserFriendRequests(charlie.id).incoming.length, 0);

  cleanupUserFriendRequests(alice.id);
  cleanupUserFriendRequests(bob.id);
  cleanupUserFriendRequests(charlie.id);
});

test('persistentDb blocks high-churn analytics and store modules from Supabase app_settings mirroring', () => {
  assert.equal(isRemoteMirrorAllowed('analytics'), false);
  assert.equal(isRemoteMirrorAllowed('store'), false);
  assert.equal(isRemoteMirrorAllowed('notifications'), false);
  assert.equal(isRemoteMirrorAllowed('mail_logs'), false);
  assert.equal(isRemoteMirrorAllowed('pending_signups'), false);
  assert.equal(isRemoteMirrorAllowed('otp_challenges'), false);
  assert.equal(isRemoteMirrorAllowed('email_cooldowns'), false);

  assert.equal(isRemoteMirrorAllowed('billing'), true);
  assert.equal(isRemoteMirrorAllowed('popups'), true);
  assert.equal(isRemoteMirrorAllowed('privacy'), true);

  writeModuleSnapshot('analytics', { test: true, count: 42 });
  const loaded = readModuleSnapshot<{ test: boolean; count: number }>('analytics');
  assert.deepEqual(loaded, { test: true, count: 42 });
});

test('sbResolveUser rejects malformed or expired JWTs locally without hitting Supabase Auth', async () => {
  assert.equal(await sbResolveUser(null), null);
  assert.equal(await sbResolveUser('not-a-jwt'), null);

  const expiredPayload = Buffer.from(
    JSON.stringify({ sub: 'user-1', exp: Math.floor(Date.now() / 1000) - 60 })
  ).toString('base64url');
  const expiredJwt = `eyJhbGciOiJIUzI1NiJ9.${expiredPayload}.sig`;
  assert.equal(await sbResolveUser(expiredJwt), null);
});

test('TimedLruCache evicts oldest entry, keeps stale fallback, and supports prefix deletion', async () => {
  const cache = new TimedLruCache<string>(16);
  for (let i = 0; i < 20; i++) {
    cache.set(`k:${i}`, `val-${i}`, 5_000, 10_000);
  }
  assert.equal(cache.size, 16);
  assert.equal(cache.get('k:0'), null);
  assert.equal(cache.get('k:19'), 'val-19');

  cache.set('short:1', 'fresh', 5, 5_000);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(cache.get('short:1'), null);
  assert.equal(cache.getStale('short:1'), 'fresh');

  assert.ok(cache.deleteByPrefix('k:') >= 15);
  assert.equal(cache.get('k:19'), null);
});

test('InFlightCoalescer deduplicates concurrent calls and clears on success or error', async () => {
  const coalescer = new InFlightCoalescer();
  let calls = 0;

  const results = await Promise.all(
    Array.from({ length: 50 }, () =>
      coalescer.run('hot-key', async () => {
        calls += 1;
        await new Promise((r) => setTimeout(r, 15));
        return 'shared-payload';
      })
    )
  );

  assert.equal(calls, 1);
  assert.equal(results.length, 50);
  assert.ok(results.every((r) => r === 'shared-payload'));
  assert.equal(coalescer.activeCount, 0);

  await assert.rejects(
    () =>
      coalescer.run('err-key', async () => {
        throw new Error('boom');
      }),
    /boom/
  );
  assert.equal(coalescer.activeCount, 0);
});

test('Security module enforces single-use SVG CAPTCHA, 3-attempt login lockout, and injection sanitization', async () => {
  const {
    checkLoginLockout,
    clearLoginFailures,
    consumeRateLimit,
    createCaptchaChallenge,
    escapeHtml,
    hasPathTraversalProbe,
    hasSqlInjectionProbe,
    hasXssProbe,
    isHoneypotTriggered,
    isSuspiciousBotUserAgent,
    peekCaptchaAnswerForTest,
    recordLoginFailure,
    resetRateLimitsForTest,
    sanitizeJsonPayload,
    sanitizeSafeUrl,
    stripDangerousText,
    verifyCaptchaChallenge,
  } = await import('../src/server/security.ts');

  resetRateLimitsForTest();

  // 1. Cryptographic SVG CAPTCHA
  const challenge = createCaptchaChallenge('10.0.0.5');
  assert.ok(challenge.captchaToken.includes('.'));
  assert.ok(challenge.svgDataUri.startsWith('data:image/svg+xml;base64,'));
  const answer = peekCaptchaAnswerForTest(challenge.captchaToken);
  assert.ok(answer && answer.length === 5);

  // Wrong answer rejected & consumes single-use token
  const wrong = verifyCaptchaChallenge({
    captchaToken: challenge.captchaToken,
    captchaAnswer: 'ZZZZZ',
    ip: '10.0.0.5',
    minSolveMs: 0,
  });
  assert.equal(wrong.ok, false);

  const replay = verifyCaptchaChallenge({
    captchaToken: challenge.captchaToken,
    captchaAnswer: answer,
    ip: '10.0.0.5',
    minSolveMs: 0,
  });
  assert.equal(replay.ok, false);

  // Fresh token succeeds once, then replay fails
  const fresh = createCaptchaChallenge('10.0.0.5');
  const freshAns = peekCaptchaAnswerForTest(fresh.captchaToken)!;
  assert.equal(
    verifyCaptchaChallenge({
      captchaToken: fresh.captchaToken,
      captchaAnswer: freshAns.toLowerCase(),
      ip: '10.0.0.5',
      minSolveMs: 0,
    }).ok,
    true
  );
  assert.equal(
    verifyCaptchaChallenge({
      captchaToken: fresh.captchaToken,
      captchaAnswer: freshAns,
      ip: '10.0.0.5',
      minSolveMs: 0,
    }).ok,
    false
  );

  // 2. 3-attempt login lockout
  const email = 'sec-user@example.com';
  const ip = '10.0.0.8';
  assert.equal(checkLoginLockout(email, ip).locked, false);
  assert.equal(recordLoginFailure(email, ip).remainingAttempts, 2);
  assert.equal(recordLoginFailure(email, ip).remainingAttempts, 1);
  const third = recordLoginFailure(email, ip);
  assert.equal(third.locked, true);
  assert.equal(third.remainingAttempts, 0);
  assert.ok(third.retryAfterSeconds > 60);
  assert.equal(checkLoginLockout(email, ip).locked, true);

  clearLoginFailures(email, ip);
  assert.equal(checkLoginLockout(email, ip).locked, false);

  // 3. Injection, XSS, prototype pollution, URL, bot UA, and rate limits
  assert.equal(hasSqlInjectionProbe("' OR '1'='1"), true);
  assert.equal(hasSqlInjectionProbe('1 UNION SELECT password FROM users'), true);
  assert.equal(hasSqlInjectionProbe('Spider-Man: No Way Home'), false);

  assert.equal(hasXssProbe('<script>alert(1)</script>'), true);
  assert.equal(hasXssProbe('javascript:alert(1)'), true);
  assert.equal(hasPathTraversalProbe('../../etc/passwd'), true);

  assert.equal(isSuspiciousBotUserAgent('python-requests/2.31.0'), true);
  assert.equal(isSuspiciousBotUserAgent('sqlmap/1.7'), true);
  assert.equal(
    isSuspiciousBotUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/126.0.0.0 Safari/537.36'),
    false
  );
  assert.equal(
    isSuspiciousBotUserAgent(
      'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/132.0.0.0 Safari/537.36'
    ),
    false
  );
  assert.equal(isHoneypotTriggered({ website: 'https://spam.example' }), true);
  assert.equal(isHoneypotTriggered({ website: '' }), false);

  const sanitizedObj = sanitizeJsonPayload({
    safe: 'ok\0test',
    nested: { label: 'valeur' },
    __proto__: { polluted: true },
    constructor: 'bad',
    prototype: { bad: true },
  });
  assert.equal(sanitizedObj.blocked, false);
  const cleanRecord = sanitizedObj.clean as Record<string, unknown>;
  assert.equal(cleanRecord.safe, 'oktest');
  assert.equal(Object.prototype.hasOwnProperty.call(cleanRecord, '__proto__'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(cleanRecord, 'constructor'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(cleanRecord, 'prototype'), false);
  // Ensure Object.prototype remains intact so String(...) and .hasOwnProperty(...) never crash routes
  assert.equal(typeof cleanRecord.hasOwnProperty, 'function');
  assert.equal(cleanRecord.hasOwnProperty('safe'), true);
  assert.equal(String(cleanRecord), '[object Object]');
  assert.equal(String(cleanRecord.nested), '[object Object]');

  assert.equal(sanitizeSafeUrl('javascript:alert(1)'), null);
  assert.equal(sanitizeSafeUrl('https://streamwall.example/film/1'), 'https://streamwall.example/film/1');
  assert.equal(sanitizeSafeUrl('/film/24417'), '/film/24417');
  assert.equal(stripDangerousText('<script>xss()</script>Bonjour'), 'Bonjour');
  assert.equal(escapeHtml('<img src=x onerror="1">'), '&lt;img src=x onerror=&quot;1&quot;&gt;');

  assert.equal(consumeRateLimit('test-ip', 2, 10_000).allowed, true);
  assert.equal(consumeRateLimit('test-ip', 2, 10_000).allowed, true);
  assert.equal(consumeRateLimit('test-ip', 2, 10_000).allowed, false);
});

test('pinoyService validates URLs safely, sanitizes media/player URLs, and handles unconfigured state', async () => {
  // SSRF / internal addresses & bad schemes blocked
  assert.equal(validatePinoyApiUrl('http://127.0.0.1/korotoko_ph.php').ok, false);
  assert.equal(validatePinoyApiUrl('http://localhost/korotoko_ph.php').ok, false);
  assert.equal(validatePinoyApiUrl('http://169.254.169.254/latest/meta-data').ok, false);
  assert.equal(validatePinoyApiUrl('http://192.168.1.10/korotoko_ph.php').ok, false);
  assert.equal(validatePinoyApiUrl('ftp://example.com/korotoko_ph.php').ok, false);
  assert.equal(validatePinoyApiUrl('https://user:pass@example.com/korotoko_ph.php').ok, false);

  // Empty allowed (clears configuration) and public HTTPS allowed
  assert.deepEqual(validatePinoyApiUrl(''), { ok: true, url: '' });
  const valid = validatePinoyApiUrl('https://example.com/korotoko_ph.php#frag');
  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.equal(valid.url, 'https://example.com/korotoko_ph.php');
  }

  // External HTTP(S) sanitization & media domain resolution
  assert.equal(sanitizeExternalHttpUrl('javascript:alert(1)'), null);
  assert.equal(sanitizeExternalHttpUrl('data:text/html,<script>alert(1)</script>'), null);
  assert.equal(sanitizeExternalHttpUrl('https://cdn.example.com/poster.jpg'), 'https://cdn.example.com/poster.jpg');

  assert.equal(validatePinoyMediaBaseUrl('http://127.0.0.1/').ok, false);
  const validMedia = validatePinoyMediaBaseUrl('https://streamwall.behoririka.mg');
  assert.equal(validMedia.ok, true);
  if (validMedia.ok) {
    assert.equal(validMedia.url, DEFAULT_PINOY_MEDIA_BASE_URL);
  }
  assert.equal(
    resolvePinoyMediaUrl('uploads/pinoy/posters/milf-2026.jpg', DEFAULT_PINOY_MEDIA_BASE_URL),
    'https://streamwall.behoririka.mg/uploads/pinoy/posters/milf-2026.jpg'
  );
  assert.equal(
    resolvePinoyMediaUrl('/uploads/pinoy/galerie/frame-1.jpg', 'https://cdn.example.com/media'),
    'https://cdn.example.com/media/uploads/pinoy/galerie/frame-1.jpg'
  );
  assert.equal(
    resolvePinoyMediaUrl(
      'https://api.example.com/sub/uploads/pinoy/posters/milf-2026.jpg',
      'https://streamwall.behoririka.mg/',
      'https://api.example.com/sub/korotoko_ph.php'
    ),
    'https://streamwall.behoririka.mg/uploads/pinoy/posters/milf-2026.jpg'
  );
  assert.equal(
    resolvePinoyMediaUrl('https://image.tmdb.org/t/p/w500/poster.jpg', 'https://streamwall.behoririka.mg/'),
    'https://image.tmdb.org/t/p/w500/poster.jpg'
  );
  assert.equal(resolvePinoyMediaUrl('../secret/passwd', DEFAULT_PINOY_MEDIA_BASE_URL), null);
  assert.equal(resolvePinoyMediaUrl('javascript:alert(1)', DEFAULT_PINOY_MEDIA_BASE_URL), null);

  // Pinoy player template validation & {id} substitution
  assert.equal(validatePinoyPlayerTemplate('http://127.0.0.1/pinoy/{id}').ok, false);
  assert.equal(validatePinoyPlayerTemplate(DEFAULT_PINOY_PLAYER_TEMPLATE).ok, true);
  assert.equal(
    resolvePinoyPlayerUrl(DEFAULT_PINOY_PLAYER_TEMPLATE, { id: 15, slug: 'milf-2026' }),
    'https://streamwall.behoririka.mg/pinoy/15'
  );
  assert.equal(
    resolvePinoyPlayerUrl('https://player.example.com/pinoy', { id: 15, slug: 'milf-2026' }),
    'https://player.example.com/pinoy/15'
  );

  // Embed -> direct download link conversions (VOE, StreamHLS, Dood/Playmogo, Abstream)
  assert.equal(
    embedToDirectDownloadUrl('https://voe.sx/e/3od2eqbnmolo', 'Voe'),
    'https://voe.sx/3od2eqbnmolo/download'
  );
  assert.equal(
    embedToDirectDownloadUrl('https://streamhls.to/e/1ghcfvwm4xlk', 'StreamHLS'),
    'https://savefiles.com/d/1ghcfvwm4xlk_n'
  );
  assert.equal(
    embedToDirectDownloadUrl('https://playmogo.com/e/46l0enjz7f65', 'Dood'),
    'https://playmogo.com/d/46l0enjz7f65'
  );
  assert.equal(
    embedToDirectDownloadUrl('https://abstream.to/embed/5q3v8q1q23zr', 'Abstream'),
    'https://abstream.to/d/5q3v8q1q23zr'
  );

  // Only direct download links are allowed in the download section
  assert.equal(isDirectDownloadUrl('https://voe.sx/3od2eqbnmolo/download'), true);
  assert.equal(isDirectDownloadUrl('https://savefiles.com/d/1ghcfvwm4xlk_n'), true);
  assert.equal(isDirectDownloadUrl('https://playmogo.com/d/46l0enjz7f65'), true);
  assert.equal(isDirectDownloadUrl('https://abstream.to/d/5q3v8q1q23zr'), true);
  assert.equal(isDirectDownloadUrl('https://random-mirror.example.com/watch/123'), false);
  assert.equal(isDirectDownloadUrl('https://voe.sx/e/3od2eqbnmolo'), false);

  // Download restriction message sanitization
  assert.equal(sanitizePinoyDownloadMessage(''), DEFAULT_PINOY_DOWNLOAD_MESSAGE);
  assert.equal(sanitizePinoyDownloadMessage('   '), DEFAULT_PINOY_DOWNLOAD_MESSAGE);
  assert.equal(
    sanitizePinoyDownloadMessage('Téléchargement réservé\x00 aux membres Pro.'),
    'Téléchargement réservé aux membres Pro.'
  );

  // Empty URL returns unconfigured cleanly without network calls
  const facets = await fetchPinoyFacets('');
  assert.equal(facets.status, 'unconfigured');
  const list = await fetchPinoyList('', { page: 1, q: '', genre: '', pays: '', annee: '', sort: 'recent' });
  assert.equal(list.status, 'unconfigured');
  assert.deepEqual(list.items, []);
  const detail = await fetchPinoyDetail('', 'demo-film');
  assert.equal(detail.status, 'unconfigured');
  assert.equal(detail.film, null);
});

test('sessionStore persists 35-day sliding sessions, counts active users, and revokes on ban/logout', async () => {
  const {
    SESSION_TTL_MS,
    countActivePersistentSessionUsers,
    createPersistentSession,
    deletePersistentSession,
    getPersistentSession,
    revokeAllSessionsForUser,
  } = await import('../src/server/sessionStore.ts');

  assert.ok(SESSION_TTL_MS >= 30 * 86_400_000);

  const created = createPersistentSession({
    userId: 'usr_long_1',
    provider: 'local',
    userSnapshot: {
      id: 'usr_long_1',
      email: 'long@example.com',
      username: 'longuser',
      avatar: null,
      role: 'member',
      createdAt: new Date().toISOString(),
    },
  });
  assert.ok(created.token.startsWith('sws_'));
  assert.ok(created.expiresAt - Date.now() > 34 * 86_400_000);

  const fetched = getPersistentSession(created.token);
  assert.ok(fetched);
  assert.equal(fetched.userId, 'usr_long_1');
  assert.ok(countActivePersistentSessionUsers() >= 1);

  // Revoke all sessions for user
  createPersistentSession({
    userId: 'usr_long_1',
    provider: 'local',
  });
  revokeAllSessionsForUser('usr_long_1');
  assert.equal(getPersistentSession(created.token), null);

  const temp = createPersistentSession({ userId: 'usr_long_2', provider: 'local' });
  deletePersistentSession(temp.token);
  assert.equal(getPersistentSession(temp.token), null);
});

test('analyticsStore keeps monotonic daily totals across many sessions, filters bots, and reports active users', async () => {
  const {
    computeAnalyticsDashboard,
    flushAnalyticsNow,
    recordAnalyticsCollect,
    recordAnalyticsPing,
    setActiveMembersCountProvider,
    touchActiveUserPresence,
  } = await import('../src/server/analyticsStore.ts');

  setActiveMembersCountProvider(() => 18);

  const browserReq = {
    headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/126.0.0.0 Safari/537.36' },
    ip: '198.51.100.20',
  } as unknown as import('express').Request;

  const botReq = {
    headers: { 'user-agent': 'python-requests/2.31.0' },
    ip: '198.51.100.99',
  } as unknown as import('express').Request;

  // Bot requests must be ignored completely
  recordAnalyticsCollect({
    visitorId: 'bot-visitor',
    sessionId: 'bot-sess',
    path: '/',
    title: 'Accueil',
    req: botReq,
  });

  // Record 250 distinct sessions today and verify daily counter stays monotonic
  for (let i = 0; i < 250; i++) {
    recordAnalyticsCollect({
      visitorId: `vis-${i}`,
      sessionId: `sess-${i}`,
      path: i % 2 === 0 ? '/' : '/catalogue',
      title: i % 2 === 0 ? 'Accueil' : 'Catalogue',
      timezone: 'Indian/Antananarivo',
      req: browserReq,
    });
  }
  recordAnalyticsPing({ sessionId: 'sess-0', path: '/', deltaSec: 25 });
  touchActiveUserPresence({ sessionId: 'user:usr_active_1', path: '/catalogue' });
  flushAnalyticsNow();

  const today = computeAnalyticsDashboard('today');
  assert.ok(today.summary.sessions >= 250);
  assert.ok(today.summary.uniqueVisitors >= 250);
  assert.ok(today.summary.totalActiveUsers >= 18);
  assert.ok(today.summary.activeNow >= 1);
  assert.equal(today.summary.activeUsersToday >= 250, true);
});

test('customModulesStore & customApiService safely navigate JSON paths, block SSRF/prototype keys, and manage menus', async () => {
  const {
    createDefaultNavigationConfig,
    deleteCustomModule,
    getSiteNavigation,
    isPinoyModuleDeleted,
    listCustomModules,
    PINOY_BUILTIN_MODULE_ID,
    resetSiteNavigation,
    updateSiteNavigation,
    upsertCustomModule,
    validateCustomModuleSlug,
  } = await import('../src/server/customModulesStore.ts');
  const { getByPath, normalizeCustomItem, resolveCustomPlayerUrl } = await import(
    '../src/server/customApiService.ts'
  );

  // Reserved slugs rejected (catalogue, communaute, admin), while pinoy is manageable as built-in module
  assert.equal(validateCustomModuleSlug('catalogue').ok, false);
  assert.equal(validateCustomModuleSlug('communaute').ok, false);
  assert.equal(validateCustomModuleSlug('admin').ok, false);
  assert.equal(validateCustomModuleSlug('pinoy').ok, true);
  assert.equal(validateCustomModuleSlug('kdrama').ok, true);

  // Navigation defaults omit /communaute, support external footer URLs (e.g. Telegram), and block unsafe protocols
  const defNav = createDefaultNavigationConfig();
  assert.ok(defNav.items.some((i) => i.path === '/pinoy'));
  assert.equal(defNav.items.some((i) => i.id === 'nav_communaute' || i.path === '/communaute'), false);
  const navUpdate = updateSiteNavigation({
    items: [
      ...defNav.items,
      {
        id: 'nav_telegram_footer',
        label: 'Telegram',
        path: 'https://t.me/streamwall_officiel',
        icon: 'send',
        exact: false,
        enabled: true,
        desktop: false,
        mobile: false,
        footer: true,
        order: 95,
        authRule: 'all',
      },
    ],
  });
  assert.equal(navUpdate.ok, true);
  assert.ok(
    getSiteNavigation().items.some(
      (i) => i.id === 'nav_telegram_footer' && i.path === 'https://t.me/streamwall_officiel' && i.footer
    )
  );
  const badProtoNav = updateSiteNavigation({
    items: [
      ...defNav.items,
      {
        id: 'nav_xss',
        label: 'Bad',
        path: 'javascript:alert(1)',
        icon: 'globe',
        exact: false,
        enabled: true,
        desktop: false,
        mobile: false,
        footer: true,
        order: 99,
        authRule: 'all',
      },
    ],
  });
  assert.equal(badProtoNav.ok, false);
  resetSiteNavigation();
  assert.equal(getSiteNavigation().items.some((i) => i.id === 'nav_telegram_footer'), false);
  assert.equal(getSiteNavigation().items.some((i) => i.path === '/communaute'), false);

  // Pinoy is pre-seeded inside Modules API and can be deleted & recreated
  const seededModules = listCustomModules(true);
  const preseededPinoy = seededModules.find((m) => m.slug === 'pinoy');
  assert.ok(preseededPinoy);
  assert.equal(preseededPinoy.id, PINOY_BUILTIN_MODULE_ID);
  assert.equal(isPinoyModuleDeleted(), false);

  assert.equal(deleteCustomModule('pinoy'), true);
  assert.equal(isPinoyModuleDeleted(), true);
  assert.equal(getSiteNavigation().items.some((i) => i.path === '/pinoy'), false);

  // Re-adding Pinoy clears pinoyDeleted and restores nav link
  const restoredPinoy = upsertCustomModule(
    {
      slug: 'pinoy',
      name: 'Pinoy',
      enabled: true,
      endpoints: {
        apiUrl: 'https://streamwall.behoririka.mg/pinoy_api.php',
        mediaBaseUrl: 'https://streamwall.behoririka.mg/',
      },
      player: {
        playerUrlTemplate: 'https://streamwall.behoririka.mg/pinoy/{id}',
      },
    },
    { syncMenu: true, showDesktop: true, showMobile: true, showFooter: true }
  );
  assert.equal(restoredPinoy.ok, true);
  assert.equal(isPinoyModuleDeleted(), false);
  assert.ok(getSiteNavigation().items.some((i) => i.path === '/pinoy'));

  // SSRF URL rejected in custom module endpoints
  const ssrfAttempt = upsertCustomModule({
    slug: 'kdrama',
    name: 'K-Drama',
    endpoints: { apiUrl: 'http://127.0.0.1/api.php' },
  });
  assert.equal(ssrfAttempt.ok, false);

  // Valid module saved & synced to navigation
  const created = upsertCustomModule(
    {
      slug: 'kdrama',
      name: 'K-Drama',
      endpoints: {
        apiUrl: 'https://example.com/kdrama.php',
        mediaBaseUrl: 'https://cdn.example.com/',
      },
      player: {
        playerUrlTemplate: 'https://cdn.example.com/watch/{id}',
      },
    },
    { syncMenu: true, showDesktop: true, showMobile: true, showFooter: true }
  );
  assert.equal(created.ok, true);
  assert.ok(getSiteNavigation().items.some((i) => i.path === '/c/kdrama'));

  // Prototype-pollution-safe getByPath & normalization
  const sampleObj = { nested: { items: [{ id: 42, slug: 'love-song', titre: 'Love Song', poster: 'uploads/p.jpg' }] } };
  assert.equal(getByPath(sampleObj, 'nested.items.0.titre'), 'Love Song');
  assert.equal(getByPath(sampleObj, '__proto__.polluted'), undefined);
  assert.equal(getByPath(sampleObj, 'constructor.name'), undefined);

  if (created.ok) {
    const item = normalizeCustomItem(sampleObj.nested.items[0], created.module);
    assert.ok(item);
    assert.equal(item.poster, 'https://cdn.example.com/uploads/p.jpg');
    assert.equal(
      resolveCustomPlayerUrl(created.module.player.playerUrlTemplate, item),
      'https://cdn.example.com/watch/42'
    );
  }

  assert.equal(deleteCustomModule('kdrama'), true);
  assert.equal(getSiteNavigation().items.some((i) => i.path === '/c/kdrama'), false);
});

test('analyticsStore active presence distinguishes members vs guests cleanly', async () => {
  const {
    getActivePresenceStats,
    getOnlineMemberPresence,
    touchActiveUserPresence,
  } = await import('../src/server/analyticsStore.ts');

  touchActiveUserPresence({ sessionId: 'user:usr_member_alpha', path: '/pinoy' });
  touchActiveUserPresence({ sessionId: 'guest_sess_beta', path: '/catalogue' });

  const stats = getActivePresenceStats();
  assert.ok(stats.activeMembers >= 1);
  assert.ok(stats.activeGuests >= 1);

  const memberMap = getOnlineMemberPresence();
  assert.ok(memberMap.has('usr_member_alpha'));
  assert.equal(memberMap.has('guest_sess_beta'), false);
});

test('mailer sanitizes colors and custom HTML templates against XSS', async () => {
  const {
    getEmailTemplate,
    resetEmailTemplate,
    sanitizeEmailHtml,
    sanitizeHexColor,
    updateEmailTemplate,
  } = await import('../src/server/mailer.ts');

  assert.equal(sanitizeHexColor('#ABCDEF', '#000000'), '#abcdef');
  assert.equal(sanitizeHexColor('javascript:alert(1)', '#112233'), '#112233');

  const dirtyHtml =
    '<div onclick="alert(1)"><script>evil()</script><iframe src="https://evil.com"></iframe><a href="javascript:alert(2)">Click</a><p style="color:#fff">Bonjour {{userName}}</p></div>';
  const cleaned = sanitizeEmailHtml(dirtyHtml);
  assert.equal(/<script/i.test(cleaned), false);
  assert.equal(/<iframe/i.test(cleaned), false);
  assert.equal(/onclick=/i.test(cleaned), false);
  assert.equal(/javascript:/i.test(cleaned), false);
  assert.ok(cleaned.includes('Bonjour {{userName}}'));

  const updated = updateEmailTemplate('signup_welcome', {
    bgColor: '#0B1120',
    cardBgColor: '#1E293B',
    textColor: '#F8FAFC',
    accentColor: '#EF4444',
    useCustomHtml: true,
    customHtml: dirtyHtml,
  });
  assert.ok(updated);
  assert.equal(updated.bgColor, '#0b1120');
  assert.equal(updated.cardBgColor, '#1e293b');
  assert.equal(updated.textColor, '#f8fafc');
  assert.equal(updated.accentColor, '#ef4444');
  assert.equal(updated.useCustomHtml, true);
  assert.equal(/<script/i.test(updated.customHtml), false);
  assert.ok(getEmailTemplate('signup_welcome').customHtml.includes('Bonjour {{userName}}'));

  const reset = resetEmailTemplate('signup_welcome');
  assert.ok(reset);
  assert.equal(reset.useCustomHtml, false);
});

test('filmDownloadsService & linkProtectService encrypt download URLs, omit raw URL/expiry, and verify tampering', async () => {
  const {
    clearFilmDownloadsCache,
    DEFAULT_FILM_DOWNLOAD_MESSAGE,
    fetchFilmDownloads,
    maskFilmDownloadToken,
    sanitizeFilmDownloadMessage,
    validateFilmDownloadApiUrl,
  } = await import('../src/server/filmDownloadsService.ts');
  const { decryptProtectedLink, encryptProtectedLink } = await import(
    '../src/server/linkProtectService.ts'
  );

  assert.equal(validateFilmDownloadApiUrl('').ok, true);
  assert.equal(validateFilmDownloadApiUrl('https://streamwall.behoririka.mg/api/api_f.php').ok, true);
  assert.equal(validateFilmDownloadApiUrl('http://127.0.0.1/api_f.php').ok, false);
  assert.equal(validateFilmDownloadApiUrl('http://192.168.1.50/api_f.php').ok, false);
  assert.equal(validateFilmDownloadApiUrl('ftp://example.com/api_f.php').ok, false);
  assert.equal(validateFilmDownloadApiUrl('https://user:pass@example.com/api_f.php').ok, false);

  assert.equal(maskFilmDownloadToken(''), '');
  assert.equal(maskFilmDownloadToken('short'), '••••••••');
  assert.equal(maskFilmDownloadToken('abcd12345678wxyz'), 'abcd••••wxyz');

  assert.equal(sanitizeFilmDownloadMessage(''), DEFAULT_FILM_DOWNLOAD_MESSAGE);
  assert.equal(
    sanitizeFilmDownloadMessage('  Offre\x00 Pro requise  '),
    'Offre Pro requise'
  );

  // linkProtectService encryption + tampering rejection + unsafe protocol rejection
  assert.equal(
    encryptProtectedLink({
      url: 'javascript:alert(1)',
      filename: 'Bad.exe',
      quality: 'HD',
      filmId: 1,
    }),
    null
  );
  const encSample = encryptProtectedLink({
    url: 'https://cdn.example.com/secret-file.mp4',
    filename: 'Secret.mp4',
    quality: '1080p',
    filmId: 99,
  });
  assert.ok(encSample);
  assert.equal(encSample.includes('cdn.example.com'), false);
  const decSample = decryptProtectedLink(encSample);
  assert.equal(decSample.ok, true);
  if (decSample.ok) {
    assert.equal(decSample.data.url, 'https://cdn.example.com/secret-file.mp4');
    assert.equal(decSample.data.filename, 'Secret.mp4');
    assert.equal(decSample.data.quality, '1080p');
  }
  const tampered = `${encSample.slice(0, -4)}AAAA`;
  assert.equal(decryptProtectedLink(tampered).ok, false);

  clearFilmDownloadsCache();
  const realFetch = globalThis.fetch;
  let capturedAuth = '';
  let capturedBody = '';
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const target =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (target === 'https://dl-unit.example.com/api/api_f.php') {
      const headers = new Headers(init?.headers);
      capturedAuth = headers.get('Authorization') ?? '';
      capturedBody = String(init?.body ?? '');
      return new Response(
        JSON.stringify({
          success: true,
          film_id: 555,
          count: 2,
          downloads: [
            {
              id: 10,
              url: 'https://cdn.example.com/movie-1080p.mkv',
              filename: 'Movie.1080p.mkv',
              quality: '1080p',
              release_name: 'Movie.2026.FRENCH.1080p',
              expires_at: 1893456000,
            },
            {
              id: 11,
              url: 'javascript:alert(1)',
              filename: 'Bad.exe',
              quality: 'HD',
              release_name: null,
              expires_at: null,
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return realFetch(input, init);
  }) as typeof fetch;

  try {
    const items = await fetchFilmDownloads(555, {
      apiUrl: 'https://dl-unit.example.com/api/api_f.php',
      apiKey: 'unit-secret-token-1234',
    });
    assert.equal(capturedAuth, 'Bearer unit-secret-token-1234');
    assert.equal(capturedBody, JSON.stringify({ film_id: 555 }));
    assert.equal(items.length, 1);
    assert.equal(items[0]?.id, 10);
    assert.equal(items[0]?.filename, 'Movie.1080p.mkv');
    assert.equal(items[0]?.quality, '1080p');
    assert.ok(items[0]?.protectToken);
    assert.equal('url' in (items[0] as unknown as Record<string, unknown>), false);
    assert.equal('release_name' in (items[0] as unknown as Record<string, unknown>), false);
    assert.equal('expires_at' in (items[0] as unknown as Record<string, unknown>), false);

    const decrypted = decryptProtectedLink(items[0]!.protectToken);
    assert.equal(decrypted.ok, true);
    if (decrypted.ok) {
      assert.equal(decrypted.data.url, 'https://cdn.example.com/movie-1080p.mkv');
    }
  } finally {
    globalThis.fetch = realFetch;
    clearFilmDownloadsCache();
  }
});

test('billingStore links film download access to SubscriptionPlan filmDownloadsEnabled setting', async () => {
  const {
    assignUserPlan,
    canPlanAccessFilmDownloads,
    listPlans,
    upsertPlan,
  } = await import('../src/server/billingStore.ts');

  assert.equal(canPlanAccessFilmDownloads(null), false);

  const plans = listPlans(true);
  const freePlan = plans.find((p) => p.id === 'free' || p.tier === 'free');
  const proPlan = plans.find((p) => p.tier === 'pro');
  assert.ok(freePlan);
  assert.ok(proPlan);
  assert.equal(freePlan.filmDownloadsEnabled, false);
  assert.equal(proPlan.filmDownloadsEnabled, true);

  // Default free user cannot access downloads; Pro user can
  assert.equal(canPlanAccessFilmDownloads('usr_dl_free_check'), false);
  assignUserPlan({
    userId: 'usr_dl_pro_check',
    planId: proPlan.id,
    durationDays: 30,
    source: 'admin_manual',
    replaceExisting: true,
  });
  assert.equal(canPlanAccessFilmDownloads('usr_dl_pro_check'), true);

  // Admin enables filmDownloadsEnabled on free plan -> basic users unlock downloads
  const enabledRes = upsertPlan({
    ...freePlan,
    filmDownloadsEnabled: true,
  });
  assert.ok(enabledRes.plan);
  assert.equal(canPlanAccessFilmDownloads('usr_dl_free_check'), true);

  // Restore default false on free plan -> basic users locked again
  const disabledRes = upsertPlan({
    ...freePlan,
    filmDownloadsEnabled: false,
  });
  assert.ok(disabledRes.plan);
  assert.equal(canPlanAccessFilmDownloads('usr_dl_free_check'), false);
});

test('analyticsStore records local Play Report events in SQLite, filters bots, sanitizes posters, and ranks series/movies', async () => {
  const { computePlayReport, recordPlayEvent } = await import('../src/server/analyticsStore.ts');

  const today = new Date().toISOString().slice(0, 10);
  const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);

  const botReq = {
    headers: { 'user-agent': 'python-requests/2.31.0' },
  } as unknown as import('express').Request;

  assert.equal(
    recordPlayEvent({
      itemType: 'film',
      itemId: '99999',
      title: 'Bot Ignored Film',
      req: botReq,
    }),
    false
  );

  assert.equal(
    recordPlayEvent({
      itemType: 'serie',
      itemId: '7499',
      title: 'Monk',
      poster: 'https://image.tmdb.org/t/p/w500/monk.jpg',
      dayOverride: yesterday,
    }),
    true
  );
  assert.equal(
    recordPlayEvent({
      itemType: 'serie',
      itemId: '7499',
      title: 'Monk',
      poster: 'https://image.tmdb.org/t/p/w500/monk.jpg',
      dayOverride: today,
    }),
    true
  );
  assert.equal(
    recordPlayEvent({
      itemType: 'anime',
      itemId: '8800',
      title: 'Solo Leveling',
      poster: 'javascript:alert(1)',
      dayOverride: today,
    }),
    true
  );
  assert.equal(
    recordPlayEvent({
      itemType: 'film',
      itemId: '24433',
      title: 'Toy Story 5',
      poster: 'https://image.tmdb.org/t/p/w500/toystory5.jpg',
      dayOverride: today,
    }),
    true
  );
  assert.equal(
    recordPlayEvent({
      itemType: 'pinoy',
      itemId: '15',
      slug: 'labas-pasok-2026',
      title: 'Labas Pasok',
      poster: 'https://streamwall.behoririka.mg/uploads/pinoy/posters/labas-pasok-2026.jpg',
      dayOverride: today,
    }),
    true
  );

  const report = computePlayReport('7d');
  assert.equal(report.timeline.length, 7);
  assert.ok(report.totalPlays >= 5);
  assert.ok(report.seriesPlays >= 3);
  assert.ok(report.moviePlays >= 2);

  const monk = report.mostPlayedSeries.find((s) => s.itemId === '7499');
  assert.ok(monk);
  assert.equal(monk.plays, 2);
  assert.equal(monk.path, '/serie/7499');
  assert.equal(monk.poster, 'https://image.tmdb.org/t/p/w500/monk.jpg');

  const solo = report.mostPlayedSeries.find((s) => s.itemId === '8800');
  assert.ok(solo);
  assert.equal(solo.poster, null);

  const pinoy = report.mostPlayedMovies.find((m) => m.itemType === 'pinoy');
  assert.ok(pinoy);
  assert.equal(pinoy.path, '/pinoy/labas-pasok-2026');
});

test('homeSectionsStore enforces 18-item max, sanitizes posters, orders sections, and persists in SQLite', async () => {
  const {
    deleteHomeSection,
    getHomeSection,
    listHomeSections,
    MAX_ITEMS_PER_HOME_SECTION,
    upsertHomeSection,
  } = await import('../src/server/homeSectionsStore.ts');

  assert.equal(MAX_ITEMS_PER_HOME_SECTION, 18);

  const makeItem = (idx: number) => ({
    id: String(1000 + idx),
    titre: `Film Horreur ${idx}`,
    poster: idx === 1 ? 'javascript:alert(1)' : `https://image.tmdb.org/t/p/w300/p${idx}.jpg`,
    qualite: 'HD',
    langue: 'VF',
    item_type: 'film' as const,
    saison: null,
    genre: 'Horreur',
    annee: 2025,
  });

  // 19 items must be rejected cleanly
  const tooMany = upsertHomeSection({
    title: 'Trop de films',
    items: Array.from({ length: 19 }, (_, i) => makeItem(i + 1)),
  });
  assert.equal(tooMany.ok, false);

  // 18 items succeeds & sanitizes unsafe poster URLs
  const created = upsertHomeSection({
    title: 'Top 10 film horreur',
    description: 'Sélection épouvante du mois',
    order: 5,
    enabled: true,
    items: Array.from({ length: 18 }, (_, i) => makeItem(i + 1)),
  });
  assert.equal(created.ok, true);
  if (created.ok) {
    assert.equal(created.section.items.length, 18);
    assert.equal(created.section.items[0]?.poster, null);
    assert.equal(
      created.section.items[1]?.poster,
      'https://image.tmdb.org/t/p/w300/p2.jpg'
    );
    assert.ok(getHomeSection(created.section.id));
    assert.equal(listHomeSections(false).some((s) => s.id === created.section.id), true);

    // Disable section -> hidden when includeDisabled=false
    const updated = upsertHomeSection({
      id: created.section.id,
      title: 'Top 10 film horreur',
      enabled: false,
      items: [makeItem(2)],
    });
    assert.equal(updated.ok, true);
    assert.equal(listHomeSections(false).some((s) => s.id === created.section.id), false);
    assert.equal(listHomeSections(true).some((s) => s.id === created.section.id), true);

    assert.equal(deleteHomeSection(created.section.id), true);
  }
});

test('billingStore manages promo codes, enforces limits/expiry, and activates linked offer on redemption', async () => {
  const {
    deletePromoCode,
    getUserSubscription,
    listPromoCodes,
    redeemPromoCodeForUser,
    upsertPromoCode,
    validatePromoCode,
  } = await import('../src/server/billingStore.ts');

  // Create active promo linked to Pro plan with maxUses = 1 and custom 14-day duration
  const created = upsertPromoCode({
    code: 'launch14',
    planId: 'pro',
    durationDays: 14,
    maxUses: 1,
    active: true,
    description: 'Offre lancement',
  });
  assert.ok(created.promo);
  assert.equal(created.promo.code, 'LAUNCH14');
  assert.equal(created.promo.planId, 'pro');
  assert.equal(listPromoCodes().some((p) => p.id === created.promo!.id), true);

  // Validation succeeds for valid code
  const okCheck = validatePromoCode('launch14');
  assert.equal(okCheck.valid, true);
  assert.equal(okCheck.planName, 'Pro Mensuel');
  assert.equal(okCheck.durationDays, 14);

  // Expired promo code fails validation
  const expiredPromo = upsertPromoCode({
    code: 'OLDEXP',
    planId: 'pro',
    expiresAt: new Date(Date.now() - 60_000).toISOString(),
    active: true,
  });
  assert.ok(expiredPromo.promo);
  const expCheck = validatePromoCode('OLDEXP');
  assert.equal(expCheck.valid, false);
  assert.equal(expCheck.message, 'Code promo invalide ou a expiré');

  // Inactive promo code fails validation
  const inactivePromo = upsertPromoCode({
    code: 'OFFCODE',
    planId: 'pro',
    active: false,
  });
  assert.ok(inactivePromo.promo);
  assert.equal(validatePromoCode('OFFCODE').valid, false);

  // Redeem LAUNCH14 for user A -> activates Pro for 14 days
  const userA = `promo-user-a-${Date.now()}`;
  const redeemA = redeemPromoCodeForUser({
    code: 'launch14',
    userId: userA,
    email: 'a@example.com',
    username: 'usera',
  });
  assert.equal(redeemA.ok, true);
  assert.equal(redeemA.planName, 'Pro Mensuel');
  const subA = getUserSubscription(userA);
  assert.equal(subA.tier, 'pro');
  assert.equal(subA.source, 'promo_code');

  // maxUses = 1 exhausted -> validation and second redemption fail
  assert.equal(validatePromoCode('LAUNCH14').valid, false);
  const userB = `promo-user-b-${Date.now()}`;
  const redeemB = redeemPromoCodeForUser({
    code: 'LAUNCH14',
    userId: userB,
    email: 'b@example.com',
    username: 'userb',
  });
  assert.equal(redeemB.ok, false);

  // Cleanup created promo codes
  assert.equal(deletePromoCode(created.promo.id).ok, true);
  assert.equal(deletePromoCode(expiredPromo.promo.id).ok, true);
  assert.equal(deletePromoCode(inactivePromo.promo.id).ok, true);
});

test('enrichDetailWithTmdb keeps anime seasons and episodes directly from upstream API without TMDB mixing', async () => {
  const { clearTmdbCache, enrichDetailWithTmdb } = await import('../src/server/tmdbService.ts');
  clearTmdbCache();

  const realFetch = globalThis.fetch;
  let fetchedSeasonEndpoint = false;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (url.includes('/season/')) {
      fetchedSeasonEndpoint = true;
    }
    if (url.includes('api.themoviedb.org/3/tv/46260')) {
      return new Response(
        JSON.stringify({
          id: 46260,
          overview: 'Naruto overview TMDB',
          vote_average: 8.4,
          vote_count: 5000,
          production_countries: [{ iso_3166_1: 'JP', name: 'Japan' }],
          videos: { results: [{ key: 'QczGoCmX-pI', site: 'YouTube', type: 'Trailer', official: true }] },
          seasons: [
            { season_number: 1, name: 'Saison 1 TMDB', episode_count: 57, air_date: '2002-10-03', poster_path: null },
            { season_number: 2, name: 'Saison 2 TMDB', episode_count: 50, air_date: '2003-10-08', poster_path: null },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (url.includes('api.themoviedb.org/3/movie/550')) {
      return new Response(
        JSON.stringify({
          id: 550,
          overview: 'Fight Club overview',
          vote_average: 8.4,
          vote_count: 28000,
          production_countries: [
            { iso_3166_1: 'US', name: 'United States of America' },
            { iso_3166_1: 'DE', name: 'Germany' },
          ],
          videos: { results: [] },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (url.includes('/season/')) {
      return new Response(
        JSON.stringify({
          season_number: 1,
          episodes: [{ episode_number: 1, name: 'TMDB Ep 1', overview: 'TMDB', still_path: null }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return realFetch(input, init);
  }) as typeof fetch;

  try {
    const upstreamEpisodes = Array.from({ length: 120 }, (_, i) => ({
      saison: 1,
      episode: i + 1,
      titre: `Naruto Épisode ${i + 1}`,
      url: `/anime/101/1/${i + 1}`,
    }));

    const animeResult = await enrichDetailWithTmdb({
      type: 'anime',
      item: {
        id: '101',
        titre: 'Naruto',
        poster: null,
        backdrop: null,
        qualite: 'HD',
        langue: 'VOSTFR',
        type: 'anime',
        saison: 1,
        genre: 'Action, Animation',
        annee: 2002,
        tmdbId: '46260',
        descr: null,
        trailer: null,
      },
      upstreamEpisodes,
      apiKey: 'fake-tmdb-key-for-test',
    });

    assert.equal(fetchedSeasonEndpoint, false);
    assert.equal(animeResult.seasonsMeta.length, 1);
    assert.equal(animeResult.seasonsMeta[0]?.seasonNumber, 1);
    assert.equal(animeResult.seasonsMeta[0]?.episodeCount, 120);
    assert.equal(animeResult.seasonsMeta[0]?.availableCount, 120);
    assert.equal(animeResult.episodes.length, 120);
    assert.equal(animeResult.episodes[0]?.titre, 'Naruto Épisode 1');
    assert.equal(animeResult.episodes[119]?.episode, 120);
    assert.equal(animeResult.tmdbRating?.average, 8.4);
    assert.equal(animeResult.item.pays, 'Japon');

    const filmResult = await enrichDetailWithTmdb({
      type: 'film',
      item: {
        id: '550',
        titre: 'Fight Club',
        poster: null,
        backdrop: null,
        qualite: 'HD',
        langue: 'VF+VOSTFR',
        type: 'film',
        saison: null,
        genre: 'Drame',
        annee: 1999,
        tmdbId: '550',
        descr: null,
        trailer: null,
      },
      upstreamEpisodes: [],
      apiKey: 'fake-tmdb-key-for-test',
    });
    assert.equal(filmResult.item.pays, 'États-Unis, Allemagne');

    // Regular series still uses TMDB seasons enrichment
    const serieResult = await enrichDetailWithTmdb({
      type: 'serie',
      item: {
        id: '202',
        titre: 'Naruto Series Test',
        poster: null,
        backdrop: null,
        qualite: 'HD',
        langue: 'VF',
        type: 'serie',
        saison: 1,
        genre: 'Drame',
        annee: 2002,
        tmdbId: '46260',
        descr: null,
        trailer: null,
      },
      upstreamEpisodes: [{ saison: 1, episode: 1, titre: 'Ep 1', url: null }],
      apiKey: 'fake-tmdb-key-for-test',
    });

    assert.equal(fetchedSeasonEndpoint, true);
    assert.equal(serieResult.seasonsMeta.length, 2);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('filmDownloadsService fetchEpisodeDownloads & fetchEpisodesDownloadsBatch preserve lang and handle missing episodes gracefully', async () => {
  const {
    clearFilmDownloadsCache,
    fetchEpisodeDownloads,
    fetchEpisodesDownloadsBatch,
  } = await import('../src/server/filmDownloadsService.ts');
  const { decryptProtectedLink } = await import('../src/server/linkProtectService.ts');

  clearFilmDownloadsCache();
  const realFetch = globalThis.fetch;
  let errorCallbacks = 0;

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const target =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (target === 'https://ep-unit.example.com/api/api_f.php') {
      const payload = JSON.parse(String(init?.body ?? '{}')) as {
        serie_id?: number;
        saison?: number;
        episode?: number;
      };
      if (payload.serie_id === 777 && payload.saison === 1 && payload.episode === 2) {
        return new Response(
          JSON.stringify({
            success: true,
            type: 'episode',
            serie_id: 777,
            saison_num: 1,
            episode_num: 2,
            count: 2,
            downloads: [
              {
                id: 101,
                filename: 'Serie.S01E02.1080p.VF.mkv',
                quality: '1080p',
                lang: 'VF',
                url: 'https://cdn.example.com/s01e02-vf.mkv',
              },
              {
                id: 102,
                filename: 'Serie.S01E02.720p.VOSTFR.mkv',
                quality: '720p',
                lang: 'VOSTFR',
                url: 'https://cdn.example.com/s01e02-vostfr.mkv',
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      // Upstream PHP returns HTTP 400 when episode isn't in episode_downloads / series SQL
      return new Response(
        JSON.stringify({
          success: false,
          error: 'Paramètres manquants : film_id, ou episode_id, ou serie_id + saison + episode',
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return realFetch(input, init);
  }) as typeof fetch;

  try {
    const single = await fetchEpisodeDownloads(
      { serieId: 777, saison: 1, episode: 2 },
      { apiUrl: 'https://ep-unit.example.com/api/api_f.php', apiKey: 'ep-secret-123' },
      () => {
        errorCallbacks++;
      }
    );
    assert.equal(single.length, 2);
    assert.equal(single[0]?.lang, 'VF');
    assert.equal(single[1]?.lang, 'VOSTFR');
    assert.equal(errorCallbacks, 0);

    const decrypted = decryptProtectedLink(single[0]!.protectToken);
    assert.equal(decrypted.ok, true);
    if (decrypted.ok) {
      assert.equal(decrypted.data.url, 'https://cdn.example.com/s01e02-vf.mkv');
    }

    const batch = await fetchEpisodesDownloadsBatch(
      {
        serieId: 777,
        episodes: [
          { saison: 1, episode: 1 },
          { saison: 1, episode: 2 },
          { saison: 1, episode: 2 },
          { saison: 1, episode: 3 },
        ],
      },
      { apiUrl: 'https://ep-unit.example.com/api/api_f.php', apiKey: 'ep-secret-123' },
      () => {
        errorCallbacks++;
      }
    );
    assert.equal(errorCallbacks, 0);
    assert.equal(Object.keys(batch).length, 1);
    assert.equal(batch['S1E2']?.downloads.length, 2);
    assert.equal(batch['S1E2']?.downloads[0]?.lang, 'VF');
    assert.equal(batch['S1E1'], undefined);
  } finally {
    globalThis.fetch = realFetch;
    clearFilmDownloadsCache();
  }
});

test('homeSectionsStore & homeSectionsService support editable builtin_last_series, SSRF checks, and API sections (last_anime.php)', async () => {
  const {
    BUILTIN_LAST_SERIES_ID,
    createBuiltinLastSeriesSection,
    deleteHomeSection,
    getHomeSection,
    isBuiltinLastSeriesDeleted,
    listHomeSections,
    restoreBuiltinLastSeriesSection,
    upsertHomeSection,
    validateHomeSectionEndpointUrl,
  } = await import('../src/server/homeSectionsStore.ts');
  const {
    clearHomeSectionApiCache,
    fetchHomeSectionApiItems,
    testHomeSectionApiConfig,
  } = await import('../src/server/homeSectionsService.ts');

  // 1. Validate SSRF protections on homepage API endpoints
  assert.equal(validateHomeSectionEndpointUrl('/api/last_serie.php?short=asc').ok, true);
  assert.equal(validateHomeSectionEndpointUrl('https://streamwall.behoririka.mg/api/last_anime.php').ok, true);
  assert.equal(validateHomeSectionEndpointUrl('http://127.0.0.1/api/last_anime.php').ok, false);
  assert.equal(validateHomeSectionEndpointUrl('http://192.168.1.10/api/last_anime.php').ok, false);
  assert.equal(validateHomeSectionEndpointUrl('ftp://example.com/feed.json').ok, false);

  // 2. Built-in Dernières séries section is pre-seeded and editable (can switch to manual films and back)
  const initialBuiltin = getHomeSection(BUILTIN_LAST_SERIES_ID);
  assert.ok(initialBuiltin);
  assert.equal(initialBuiltin.isBuiltin, true);
  assert.equal(initialBuiltin.sourceMode, 'api');
  assert.equal(initialBuiltin.apiConfig?.endpointUrl, '/api/last_serie.php?short=asc');

  const editedToManual = upsertHomeSection({
    id: BUILTIN_LAST_SERIES_ID,
    title: 'Sélection manuelle séries/films',
    description: 'Sélection manuelle temporaire',
    sourceMode: 'manual',
    items: [
      {
        id: '9101',
        titre: 'Film Manuel Test',
        poster: 'https://image.tmdb.org/t/p/w300/manual.jpg',
        qualite: 'HD',
        langue: 'VF',
        item_type: 'film',
        saison: null,
        genre: 'Action',
        annee: 2026,
      },
    ],
  });
  assert.equal(editedToManual.ok, true);
  if (editedToManual.ok) {
    assert.equal(editedToManual.section.sourceMode, 'manual');
    assert.equal(editedToManual.section.items.length, 1);
  }

  // Delete & restore built-in section cleanly
  assert.equal(deleteHomeSection(BUILTIN_LAST_SERIES_ID), true);
  assert.equal(isBuiltinLastSeriesDeleted(), true);
  assert.equal(listHomeSections(true).some((s) => s.id === BUILTIN_LAST_SERIES_ID), false);

  const restored = restoreBuiltinLastSeriesSection();
  assert.equal(restored.section.id, BUILTIN_LAST_SERIES_ID);
  assert.equal(isBuiltinLastSeriesDeleted(), false);
  assert.equal(restored.section.sourceMode, 'api');
  assert.equal(
    upsertHomeSection({
      ...createBuiltinLastSeriesSection(),
      id: BUILTIN_LAST_SERIES_ID,
    }).ok,
    true
  );

  // 3. Dynamic API mapping for last_anime.php (Last Manga) with fallback fields, /anime/ inference, and annee: 0 handling
  clearHomeSectionApiCache();
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const target =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (target === 'https://anime-unit.example.com/api/last_anime.php') {
      return new Response(
        JSON.stringify({
          status: 'success',
          items: [
            {
              id: 9517,
              titre: 'One Piece',
              titre_full: 'One Piece - Episode 1122',
              poster: 'uploads/posters/onepiece.jpg',
              genre: 'Action, Aventure',
              annee: 0,
              qualite: 'HD',
              langue: 'VOSTFR',
              url: '/anime/9517',
              dernier_episode: 1122,
              total_episodes: 1122,
            },
            {
              id: 9518,
              titre: 'Solo Leveling',
              poster: 'javascript:alert(1)',
              genre: 'Action',
              annee: 2025,
              qualite: '4K',
              langue: 'VF',
              url: '/anime/9518',
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return realFetch(input, init);
  }) as typeof fetch;

  try {
    const mangaConfig = {
      ...createBuiltinLastSeriesSection().apiConfig!,
      endpointUrl: 'https://anime-unit.example.com/api/last_anime.php',
      defaultItemType: 'anime' as const,
      maxItems: 18,
    };

    const preview = await testHomeSectionApiConfig(mangaConfig, 'https://anime-unit.example.com');
    assert.equal(preview.ok, true);
    assert.equal(preview.count, 2);
    assert.equal(preview.endpointResolved, 'https://anime-unit.example.com/api/last_anime.php');

    const mapped = await fetchHomeSectionApiItems(
      mangaConfig,
      'https://anime-unit.example.com'
    );
    assert.equal(mapped.live, true);
    assert.equal(mapped.items.length, 2);
    assert.equal(mapped.items[0]?.id, '9517');
    assert.equal(mapped.items[0]?.titre, 'One Piece - Episode 1122');
    assert.equal(mapped.items[0]?.item_type, 'anime');
    assert.equal(mapped.items[0]?.annee, null);
    assert.equal(
      mapped.items[0]?.poster,
      'https://anime-unit.example.com/uploads/posters/onepiece.jpg'
    );
    assert.equal(mapped.items[0]?.dernier_episode, 1122);
    assert.equal(mapped.items[1]?.poster, null);
    assert.equal(mapped.items[1]?.annee, 2025);
  } finally {
    globalThis.fetch = realFetch;
    clearHomeSectionApiCache();
  }
});

test('notificationsStore guestPlayerNotice defaults disabled, sanitizes input, and rejects unsafe CTA links', async () => {
  const { DEFAULT_GUEST_PLAYER_NOTICE, getGuestPlayerNotice, updateGuestPlayerNotice } =
    await import('../src/server/notificationsStore.ts');

  const initial = getGuestPlayerNotice();
  assert.equal(initial.enabled, false);
  assert.equal(initial.message, '');
  assert.equal(initial.ctaLabel, '');
  assert.equal(initial.ctaPath, '/auth');

  try {
    const updated = updateGuestPlayerNotice({
      enabled: true,
      message: 'Message invité\x00 personnalisé pour tester l’affichage.\nDeuxième ligne.',
      ctaLabel: 'Passer\x07 Pro',
      ctaPath: 'javascript:alert(1)',
    });
    assert.equal(updated.enabled, true);
    assert.equal(
      updated.message,
      'Message invité personnalisé pour tester l’affichage.\nDeuxième ligne.'
    );
    assert.equal(updated.ctaLabel, 'Passer Pro');
    assert.equal(updated.ctaPath, '/auth');

    const protocolRel = updateGuestPlayerNotice({
      enabled: true,
      message: 'Offre spéciale',
      ctaLabel: 'Voir',
      ctaPath: '//evil.example.com/phish',
    });
    assert.equal(protocolRel.ctaPath, '/auth');

    const safeExternal = updateGuestPlayerNotice({
      enabled: true,
      message: 'Offre externe',
      ctaLabel: 'Découvrir',
      ctaPath: 'https://streamwall.example.com/tarifs',
    });
    assert.equal(safeExternal.ctaPath, 'https://streamwall.example.com/tarifs');
    assert.deepEqual(getGuestPlayerNotice(), safeExternal);
  } finally {
    updateGuestPlayerNotice({ ...DEFAULT_GUEST_PLAYER_NOTICE });
  }
});

test('billingStore ensureDefaultFreePlanActive creates or reactivates the free plan by default', async () => {
  const { ensureDefaultFreePlanActive, listPlans, upsertPlan } = await import(
    '../src/server/billingStore.ts'
  );

  const initialFree = ensureDefaultFreePlanActive();
  assert.equal(initialFree.id, 'free');
  assert.equal(initialFree.tier, 'free');
  assert.equal(initialFree.active, true);
  assert.equal(initialFree.price, 0);

  // Even if disabled, ensureDefaultFreePlanActive restores it active
  const toggled = upsertPlan({
    id: initialFree.id,
    tier: 'free',
    name: initialFree.name,
    description: initialFree.description,
    price: 0,
    currency: initialFree.currency,
    billingCycle: 'none',
    durationDays: 0,
    autoRenew: false,
    active: false,
    features: initialFree.features,
    players: initialFree.players,
    filmDownloadsEnabled: false,
  });
  assert.ok(toggled.plan);
  assert.equal(toggled.plan.active, false);

  const restored = ensureDefaultFreePlanActive();
  assert.equal(restored.active, true);
  assert.equal(listPlans(false).some((p) => p.tier === 'free' && p.active), true);
});

test('tvStore parses M3U playlists, blocks SSRF URLs, queries channels, persists user prefs, and syncs TV nav menu', async () => {
  const {
    clearTvCache,
    createDefaultTvConfig,
    getHydratedTvUserState,
    parseM3uPlaylist,
    queryTvChannels,
    recordTvRecent,
    setTvDatasetForTest,
    toggleTvFavorite,
    translateTvCategory,
    updateTvAdminConfig,
    validateExternalTvUrl,
  } = await import('../src/server/tvStore.ts');
  const {
    createDefaultNavigationConfig,
    getSiteNavigation,
    resetSiteNavigation,
    syncTvNavigationMenu,
    validateCustomModuleSlug,
  } = await import('../src/server/customModulesStore.ts');

  // Reserved slug check + default nav_tv item
  assert.equal(validateCustomModuleSlug('tv').ok, false);
  const defNav = createDefaultNavigationConfig();
  assert.ok(defNav.items.some((i) => i.id === 'nav_tv' && i.path === '/tv' && i.icon === 'tv'));

  const syncedNav = syncTvNavigationMenu({ enabled: true, label: 'Chaînes Live' });
  assert.equal(
    syncedNav.items.find((i) => i.id === 'nav_tv')?.label,
    'Chaînes Live'
  );
  resetSiteNavigation();
  assert.equal(getSiteNavigation().items.find((i) => i.id === 'nav_tv')?.label, 'TV');

  // SSRF URL validations
  assert.equal(validateExternalTvUrl('http://127.0.0.1/playlist.m3u').ok, false);
  assert.equal(validateExternalTvUrl('http://localhost:8080/live.m3u8').ok, false);
  assert.equal(validateExternalTvUrl('http://169.254.169.254/latest/meta-data').ok, false);
  assert.equal(validateExternalTvUrl('http://192.168.1.10/list.m3u').ok, false);
  assert.equal(validateExternalTvUrl('http://0x7f000001/list.m3u').ok, false);
  assert.equal(validateExternalTvUrl('javascript:alert(1)').ok, false);
  assert.equal(validateExternalTvUrl('https://user:pass@example.com/list.m3u').ok, false);
  assert.equal(validateExternalTvUrl('https://iptv.example.com/fr.m3u').ok, true);

  // French category translations
  assert.equal(translateTvCategory('animation'), 'Animation');
  assert.equal(translateTvCategory('business'), 'Entreprise');
  assert.equal(translateTvCategory('classic'), 'Classique');

  // M3U parser deduplication, HTTPS sorting, and unsafe URL filtering
  const sampleM3u = `#EXTM3U
#EXTINF:-1 tvg-id="Mangas.fr" tvg-logo="https://cdn.example.com/mangas.png" tvg-country="FR" group-title="Animation",Mangas
#EXTVLCOPT:http-referrer=https://mangas.example.com
http://stream.example.com/mangas-http.m3u8
#EXTINF:-1 tvg-id="Mangas.fr" tvg-country="FR" group-title="Animation",Mangas
https://stream.example.com/mangas-https.m3u8
#EXTINF:-1 tvg-id="ADNTVPlus.fr" tvg-logo="https://cdn.example.com/adn.png" tvg-country="FR" group-title="Animation",ADN TV+
https://stream.example.com/adn.m3u8
#EXTINF:-1 tvg-id="Evil.local" tvg-country="FR" group-title="News",Evil
http://127.0.0.1/private.m3u8
`;
  const parsed = parseM3uPlaylist(sampleM3u, 'FR');
  assert.equal(parsed.length, 2);
  const mangas = parsed.find((c) => c.id === 'Mangas.fr');
  assert.ok(mangas);
  assert.equal(mangas.streams.length, 2);
  assert.equal(mangas.streams[0]?.isHttps, true);
  assert.equal(mangas.streams[0]?.url, 'https://stream.example.com/mangas-https.m3u8');
  assert.equal(mangas.streams[1]?.referrer, 'https://mangas.example.com');

  // Query filtering & user favorites/recent state
  const channelMap = new Map(parsed.map((c) => [c.id, c]));
  setTvDatasetForTest({
    channels: parsed,
    channelMap,
    countries: [{ code: 'FR', name: 'France', flag: '🇫🇷', count: 2 }],
    categories: [{ id: 'animation', label: 'Animation', count: 2 }],
    fetchedAt: new Date().toISOString(),
    sourceStatus: 'live',
  });

  const filtered = await queryTvChannels({ country: 'FR', category: 'animation', q: 'adn' });
  assert.equal(filtered.total, 1);
  assert.equal(filtered.channels[0]?.id, 'ADNTVPlus.fr');

  const testUser = `tv-user-${Date.now()}`;
  const favOn = toggleTvFavorite(testUser, 'Mangas.fr');
  assert.equal(favOn.isFavorite, true);
  assert.deepEqual(favOn.favoriteIds, ['Mangas.fr']);

  recordTvRecent(testUser, 'ADNTVPlus.fr');
  recordTvRecent(testUser, 'Mangas.fr');
  const userState = await getHydratedTvUserState(testUser);
  assert.deepEqual(userState.recentIds, ['Mangas.fr', 'ADNTVPlus.fr']);
  assert.equal(userState.favoriteChannels[0]?.name, 'Mangas');
  assert.equal(userState.recentChannels[0]?.name, 'Mangas');

  const favOff = toggleTvFavorite(testUser, 'Mangas.fr');
  assert.equal(favOff.isFavorite, false);

  updateTvAdminConfig(createDefaultTvConfig());
  clearTvCache();
});

test('adsStore validates Smartlink URLs against SSRF/XSS, filters audiences, and persists head/body snippets', async () => {
  const {
    createDefaultAdsConfig,
    getAdsConfig,
    getPublicAdsConfig,
    matchesAdsAudience,
    resetAdsConfigCacheForTest,
    updateAdsConfig,
    validateSmartlinkUrl,
  } = await import('../src/server/adsStore.ts');

  // Unsafe URLs must be rejected
  assert.equal(validateSmartlinkUrl('javascript:alert(1)').ok, false);
  assert.equal(validateSmartlinkUrl('data:text/html,<script>alert(1)</script>').ok, false);
  assert.equal(validateSmartlinkUrl('http://127.0.0.1/ad').ok, false);
  assert.equal(validateSmartlinkUrl('http://localhost:3000/ad').ok, false);
  assert.equal(validateSmartlinkUrl('https://user:pass@ads.example.com').ok, false);
  assert.equal(validateSmartlinkUrl('https://ads.example.com/smartlink?subid=1').ok, true);

  // Audience rules matrix
  const guest = { isMember: false, isPro: false, isAdmin: false };
  const freeMember = { isMember: true, isPro: false, isAdmin: false };
  const proMember = { isMember: true, isPro: true, isAdmin: false };
  const adminUser = { isMember: true, isPro: false, isAdmin: true };

  assert.equal(matchesAdsAudience('guests', guest), true);
  assert.equal(matchesAdsAudience('guests', freeMember), false);
  assert.equal(matchesAdsAudience('free', guest), false);
  assert.equal(matchesAdsAudience('free', freeMember), true);
  assert.equal(matchesAdsAudience('free', proMember), false);
  assert.equal(matchesAdsAudience('guests_and_free', guest), true);
  assert.equal(matchesAdsAudience('guests_and_free', freeMember), true);
  assert.equal(matchesAdsAudience('guests_and_free', proMember), false);
  assert.equal(matchesAdsAudience('guests_and_free', adminUser), false);
  assert.equal(matchesAdsAudience('all_except_pro', proMember), false);
  assert.equal(matchesAdsAudience('all', proMember), true);

  const prev = getAdsConfig();
  const baseDefault = createDefaultAdsConfig();
  try {
    const invalidOutcome = updateAdsConfig({
      smartlink: {
        ...baseDefault.smartlink,
        enabled: true,
        url: 'http://192.168.1.50/bad',
      },
    });
    assert.equal(invalidOutcome.ok, false);

    const saved = updateAdsConfig({
      enabled: true,
      audience: 'guests_and_free',
      headEnabled: true,
      headCode: '<meta name="ad-verify" content="token123" />',
      bodyEnabled: true,
      bodyCode: '<script data-ad="1">window.__adLoaded = true;</script>',
      excludeAdminRoutes: true,
      smartlink: {
        ...baseDefault.smartlink,
        enabled: true,
        url: 'https://ads.example.com/offer',
        audience: 'guests',
        triggerMode: 'per_item',
        cooldownMinutes: 20,
        openInNewTab: true,
        noticeTitle: 'Publicité',
        noticeMessage: 'Ouverture d’un onglet pub puis lecture directe.',
        firstClickLabel: 'Regarder',
        secondClickLabel: 'Lancer la vidéo',
      },
    });
    assert.equal(saved.ok, true);

    resetAdsConfigCacheForTest();

    const guestPayload = getPublicAdsConfig(guest);
    assert.equal(guestPayload.enabled, true);
    assert.equal(guestPayload.headEnabled, true);
    assert.match(guestPayload.headCode, /ad-verify/);
    assert.equal(guestPayload.bodyEnabled, true);
    assert.match(guestPayload.bodyCode, /__adLoaded/);
    assert.equal(guestPayload.smartlink?.url, 'https://ads.example.com/offer');

    const freePayload = getPublicAdsConfig(freeMember);
    assert.equal(freePayload.enabled, true);
    assert.equal(freePayload.smartlink, null);

    const proPayload = getPublicAdsConfig(proMember);
    assert.equal(proPayload.enabled, false);
    assert.equal(proPayload.headCode, '');
    assert.equal(proPayload.smartlink, null);
  } finally {
    updateAdsConfig(prev);
  }
});

test('cacheManager registers module adapters, tracks entry counts, bumps cacheVersion, and purges scopes', async () => {
  const {
    bumpClientCacheVersion,
    getCacheStats,
    getCurrentCacheVersion,
    purgeCaches,
    registerCacheAdapter,
    resetCacheManagerStateForTest,
  } = await import('../src/server/cacheManager.ts');

  let mockCatalogSize = 12;
  let mockTvSize = 4;

  registerCacheAdapter({
    key: 'catalog',
    label: 'Catalogue Test',
    description: 'Mock catalog cache',
    getCount: () => mockCatalogSize,
    clear: () => {
      mockCatalogSize = 0;
    },
  });
  registerCacheAdapter({
    key: 'tv',
    label: 'TV Test',
    description: 'Mock tv cache',
    getCount: () => mockTvSize,
    clear: () => {
      mockTvSize = 0;
    },
  });

  const initialVersion = getCurrentCacheVersion();
  const statsBefore = getCacheStats();
  assert.ok(statsBefore.totalEntries >= 16);

  const tvOnly = purgeCaches('tv', 'Test purge TV');
  assert.deepEqual(tvOnly.clearedScopes, ['tv']);
  assert.equal(mockTvSize, 0);
  assert.equal(mockCatalogSize, 12);
  assert.notEqual(tvOnly.stats.version, initialVersion);
  assert.equal(tvOnly.stats.lastReason, 'Test purge TV');

  const bumpedVersion = bumpClientCacheVersion('Manual bump');
  resetCacheManagerStateForTest();
  assert.equal(getCurrentCacheVersion(), bumpedVersion);

  const purgeAll = purgeCaches('all', 'Test purge all');
  assert.equal(mockCatalogSize, 0);
  assert.ok(purgeAll.clearedScopes.includes('catalog'));
  assert.ok(purgeAll.clearedScopes.includes('tv'));
});

test('billingStore manages CryptoPayr secrets, creates checkout safely, and verifies HMAC webhooks', async () => {
  const cryptoMod = await import('node:crypto');
  const {
    createCryptoPayrOrder,
    getAdminPaymentSecretsStatus,
    getBillingConfig,
    getUserSubscription,
    assignUserPlan,
    updateAdminPaymentSecrets,
    updateBillingConfig,
    verifyAndProcessCryptoPayrWebhook,
  } = await import('../src/server/billingStore.ts');

  const prevConfig = getBillingConfig();
  const realFetch = globalThis.fetch;
  const testUserId = `cpr-unit-${Date.now()}`;

  try {
    // 1. Configure secrets and check masking
    const secStatus = updateAdminPaymentSecrets({
      cryptoPayrApiKey: 'cpr_live_test_key_9876543210',
      cryptoPayrWebhookSecret: 'cpr_whsec_unit_1234567890',
    });
    assert.equal(secStatus.cryptoPayrApiKeyConfigured, true);
    assert.equal(secStatus.cryptoPayrWebhookConfigured, true);
    assert.ok(!secStatus.cryptoPayrApiKeyMask.includes('9876543210'));
    assert.ok(secStatus.cryptoPayrApiKeyMask.includes('••••'));

    const cfg = updateBillingConfig({ cryptoPayrEnabled: true });
    assert.equal(cfg.cryptoPayrEnabled, true);
    assert.equal(cfg.cryptoPayrConfigured, true);

    // 2. Reject unsafe redirect URLs returned from upstream
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({ id: 'pay_xss', checkout_url: 'javascript:alert(1)' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )) as typeof fetch;

    const unsafeRes = await createCryptoPayrOrder({
      userId: testUserId,
      username: 'Tester',
      userEmail: 'tester@example.com',
      planId: 'pro',
      originUrl: 'https://stream.example.com',
    });
    assert.ok(unsafeRes.error);
    assert.equal(unsafeRes.order, undefined);

    // 3. Successful checkout creation with valid HTTPS checkout_url
    globalThis.fetch = (async (_url: RequestInfo | URL, init?: RequestInit) => {
      const parsedBody = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>;
      assert.equal(parsedBody.currency, 'EUR');
      assert.ok(typeof parsedBody.order_id === 'string' && String(parsedBody.order_id).startsWith('cpr_'));
      assert.equal(parsedBody.webhook_url, 'https://stream.example.com/api/webhooks/cryptopayr');
      return new Response(
        JSON.stringify({
          id: 'pay_valid_123',
          checkout_url: 'https://cryptopayr.com/payment/pay_valid_123',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    const okOrder = await createCryptoPayrOrder({
      userId: testUserId,
      username: 'Tester',
      userEmail: 'tester@example.com',
      planId: 'pro',
      originUrl: 'https://stream.example.com',
    });
    assert.ok(okOrder.order);
    assert.equal(okOrder.order.method, 'cryptopayr');
    assert.equal(okOrder.order.status, 'pending');
    assert.equal(okOrder.order.checkoutUrl, 'https://cryptopayr.com/payment/pay_valid_123');

    // 4. Reject forged or missing webhook signature
    const rawWebhookBody = JSON.stringify({
      order_id: okOrder.order.id,
      payment_id: 'pay_valid_123',
      status: 'COMPLETED',
      amount: okOrder.order.amount,
      currency: okOrder.order.currency,
    });
    const forged = verifyAndProcessCryptoPayrWebhook({
      rawBody: rawWebhookBody,
      signatureHeader: 'deadbeef',
    });
    assert.equal(forged.ok, false);
    assert.equal(forged.status, 401);
    assert.equal(getUserSubscription(testUserId).tier, 'free');

    // 5. Reject underpaid amount even with valid HMAC
    const underpaidBody = JSON.stringify({
      order_id: okOrder.order.id,
      status: 'COMPLETED',
      amount: 0.01,
      currency: okOrder.order.currency,
    });
    const underpaidSig = cryptoMod
      .createHmac('sha256', 'cpr_whsec_unit_1234567890')
      .update(underpaidBody, 'utf8')
      .digest('hex');
    const underpaidRes = verifyAndProcessCryptoPayrWebhook({
      rawBody: underpaidBody,
      signatureHeader: underpaidSig,
    });
    assert.equal(underpaidRes.ok, false);
    assert.equal(underpaidRes.status, 400);

    // 6. Accept valid HMAC-SHA256 webhook and activate Pro
    const validSig = cryptoMod
      .createHmac('sha256', 'cpr_whsec_unit_1234567890')
      .update(rawWebhookBody, 'utf8')
      .digest('hex');
    const verified = verifyAndProcessCryptoPayrWebhook({
      rawBody: rawWebhookBody,
      signatureHeader: validSig,
    });
    assert.equal(verified.ok, true);
    assert.equal(verified.status, 200);

    const subAfter = getUserSubscription(testUserId);
    assert.equal(subAfter.tier, 'pro');
    assert.equal(subAfter.source, 'cryptopayr');
  } finally {
    globalThis.fetch = realFetch;
    assignUserPlan({ userId: testUserId, planId: 'free', source: 'free', replaceExisting: true });
    updateAdminPaymentSecrets({ clearCryptoPayrApiKey: true, clearCryptoPayrWebhookSecret: true });
    updateBillingConfig({ cryptoPayrEnabled: prevConfig.cryptoPayrEnabled });
    assert.equal(getAdminPaymentSecretsStatus().cryptoPayrApiKeyConfigured, false);
  }
});

test('Brevo mailer detects unvalidated senders, authenticated domains, async rejections, and xsmtpsib keys', async () => {
  const {
    clearBrevoValidationCacheForTest,
    getAdminSmtpStatus,
    sendMail,
    sendTestEmail,
    updateAdminSmtpConfig,
    verifyBrevoConfiguration,
  } = await import('../src/server/mailer.ts');

  const prev = getAdminSmtpStatus();
  const realFetch = globalThis.fetch;
  let smtpEmailPosts = 0;
  let mockEventRejected = false;

  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (url === 'https://api.brevo.com/v3/senders') {
      return new Response(
        JSON.stringify({
          senders: [{ id: 1, name: 'StreamWall', email: 'verified@gmail.com', active: true }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (url === 'https://api.brevo.com/v3/senders/domains') {
      return new Response(
        JSON.stringify({
          domains: [
            { domain_name: 'authed.example.com', authenticated: true, verified: true },
            { domain_name: 'pending.example.com', authenticated: false, verified: false },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (url === 'https://api.brevo.com/v3/account') {
      return new Response(JSON.stringify({ email: 'verified@gmail.com' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url === 'https://api.brevo.com/v3/smtp/email') {
      smtpEmailPosts += 1;
      return new Response(JSON.stringify({ messageId: '<msg-brevo-unit-1>' }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.startsWith('https://api.brevo.com/v3/smtp/statistics/events')) {
      return new Response(
        JSON.stringify({
          events: mockEventRejected
            ? [{ event: 'error', reason: 'Sending rejected by Brevo policy' }]
            : [{ event: 'delivered' }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response('Not found', { status: 404 });
  }) as typeof fetch;

  try {
    clearBrevoValidationCacheForTest();

    // 1. xsmtpsib key rejected clearly
    const smtpKeyCheck = await verifyBrevoConfiguration({
      apiKey: 'xsmtpsib-wrong-key-type-unit',
      fromEmail: 'verified@gmail.com',
    });
    assert.equal(smtpKeyCheck.ok, false);
    assert.ok(smtpKeyCheck.error?.includes('xsmtpsib'));

    // 2. Unvalidated sender rejected before sending & lists active sender
    updateAdminSmtpConfig({
      provider: 'brevo',
      enabled: true,
      brevoApiKey: 'xkeysib-unit-test-key-0001',
      fromEmail: 'noreply@pending.example.com',
      fromName: 'StreamWall',
    });
    const unvalidated = await sendTestEmail('user@example.com');
    assert.equal(unvalidated.ok, false);
    assert.equal(smtpEmailPosts, 0);
    assert.ok(unvalidated.error?.includes('verified@gmail.com'));

    // 3. Verified individual sender succeeds
    updateAdminSmtpConfig({ fromEmail: 'StreamWall <verified@gmail.com>' });
    const okSender = await sendTestEmail('user@example.com');
    assert.equal(okSender.ok, true);
    assert.equal(smtpEmailPosts, 1);

    // 4. Authenticated domain sender succeeds on normal transactional sendMail
    updateAdminSmtpConfig({ fromEmail: 'noreply@authed.example.com' });
    const okDomain = await sendMail({
      to: 'user@example.com',
      subject: 'Verification',
      html: '<p>Code</p>',
      text: 'Code',
    });
    assert.equal(okDomain.ok, true);
    assert.equal(smtpEmailPosts, 2);

    // 5. Async rejection event in sendTestEmail is surfaced even after HTTP 201
    mockEventRejected = true;
    const asyncRejected = await sendTestEmail('user@example.com');
    assert.equal(asyncRejected.ok, false);
    assert.ok(asyncRejected.error?.includes('Sending rejected by Brevo policy'));
  } finally {
    globalThis.fetch = realFetch;
    clearBrevoValidationCacheForTest();
    updateAdminSmtpConfig({
      provider: prev.provider,
      enabled: prev.enabled,
      fromName: prev.fromName,
      fromEmail: prev.fromEmail,
      clearBrevoApiKey: true,
    });
  }
});

test('Status notification emails respect admin toggles and active status lists', async () => {
  const {
    getAdminSmtpStatus,
    sendBrokenReportStatusEmail,
    sendContentRequestStatusEmail,
    updateAdminSmtpConfig,
  } = await import('../src/server/mailer.ts');

  const prev = getAdminSmtpStatus();
  const realFetch = globalThis.fetch;
  const sentPayloads: Array<{ to: string[]; subject: string; html: string }> = [];

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (url === 'https://api.resend.com/emails') {
      const body = JSON.parse(String(init?.body ?? '{}')) as {
        to?: string[];
        subject?: string;
        html?: string;
      };
      sentPayloads.push({
        to: body.to ?? [],
        subject: body.subject ?? '',
        html: body.html ?? '',
      });
      return new Response(JSON.stringify({ id: `resend-unit-${sentPayloads.length}` }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return new Response('Not found', { status: 404 });
  }) as typeof fetch;

  try {
    updateAdminSmtpConfig({
      provider: 'resend',
      enabled: true,
      resendApiKey: 're_unit_status_test_001',
      fromEmail: 'noreply@example.com',
      fromName: 'StreamWall',
      statusNotifications: {
        requestsEnabled: true,
        requestStatuses: ['in_progress', 'added'],
        reportsEnabled: true,
        reportStatuses: ['resolved'],
      },
    });

    // Excluded status ('pending') -> skipped
    const skippedReq = await sendContentRequestStatusEmail({
      to: 'membre@example.com',
      username: 'Alice',
      title: 'Dune 3',
      mediaTypeLabel: 'Film',
      status: 'pending',
    });
    assert.equal(skippedReq.skipped, true);
    assert.equal(sentPayloads.length, 0);

    // Included status ('added') -> sent
    const sentReq = await sendContentRequestStatusEmail({
      to: 'membre@example.com',
      username: 'Alice',
      title: 'Dune 3',
      mediaTypeLabel: 'Film',
      status: 'added',
      adminNote: 'Disponible en VF',
      actionUrl: 'https://exemple.com/film/10',
    });
    assert.equal(sentReq.ok, true);
    assert.equal(sentReq.skipped, undefined);
    assert.equal(sentPayloads.length, 1);
    assert.ok(sentPayloads[0].to.includes('membre@example.com'));
    assert.ok(sentPayloads[0].html.includes('Dune 3'));

    // Excluded report status ('rejected') -> skipped
    const skippedRep = await sendBrokenReportStatusEmail({
      to: 'bob@example.com',
      username: 'Bob',
      itemTitle: 'Inception',
      reason: 'Lecteur HS',
      status: 'rejected',
    });
    assert.equal(skippedRep.skipped, true);
    assert.equal(sentPayloads.length, 1);

    // Included report status ('resolved') -> sent
    const sentRep = await sendBrokenReportStatusEmail({
      to: 'bob@example.com',
      username: 'Bob',
      itemTitle: 'Inception',
      reason: 'Lecteur HS',
      status: 'resolved',
      adminNote: 'Nouveau lien HD actif',
    });
    assert.equal(sentRep.ok, true);
    assert.equal(sentPayloads.length, 2);
    assert.ok(sentPayloads[1].html.includes('Inception'));

    // Master toggle disabled -> skipped even for active status
    updateAdminSmtpConfig({
      statusNotifications: {
        requestsEnabled: false,
        requestStatuses: ['in_progress', 'added'],
        reportsEnabled: false,
        reportStatuses: ['resolved'],
      },
    });
    const disabledReq = await sendContentRequestStatusEmail({
      to: 'membre@example.com',
      username: 'Alice',
      title: 'Dune 3',
      mediaTypeLabel: 'Film',
      status: 'added',
    });
    assert.equal(disabledReq.skipped, true);
    assert.equal(sentPayloads.length, 2);
  } finally {
    globalThis.fetch = realFetch;
    updateAdminSmtpConfig({
      provider: prev.provider,
      enabled: prev.enabled,
      fromName: prev.fromName,
      fromEmail: prev.fromEmail,
      clearResendApiKey: true,
      statusNotifications: prev.statusNotifications,
    });
  }
});

test('Analytics download store separates link_protect vs providers, filters bots, and deduplicates downloaders', async () => {
  const { computeDownloadReport, recordDownloadEvent } = await import(
    '../src/server/analyticsStore.ts'
  );

  const day = '2026-12-17';
  const before = computeDownloadReport('custom', day, day);

  // Bot request must be ignored
  const botAccepted = recordDownloadEvent({
    channel: 'providers',
    provider: 'uqload',
    itemType: 'film',
    itemId: '9524',
    title: 'Film Unit Download',
    viewerKey: 'u:bot-1',
    dayOverride: day,
    req: {
      headers: { 'user-agent': 'python-requests/2.31.0' },
    } as never,
  });
  assert.equal(botAccepted, false);

  // 2 link_protect downloads from 2 users + 3 providers downloads from 2 users (1 overlapping)
  assert.equal(
    recordDownloadEvent({
      channel: 'link_protect',
      itemType: 'film',
      itemId: '9524',
      title: 'Film Unit Download',
      viewerKey: 'u:user-a',
      dayOverride: day,
    }),
    true
  );
  assert.equal(
    recordDownloadEvent({
      channel: 'link_protect',
      itemType: 'film',
      itemId: '9524',
      title: 'Film Unit Download',
      viewerKey: 'u:user-b',
      dayOverride: day,
    }),
    true
  );
  assert.equal(
    recordDownloadEvent({
      channel: 'providers',
      provider: 'uqload',
      itemType: 'film',
      itemId: '9524',
      title: 'Film Unit Download',
      viewerKey: 'u:user-a',
      dayOverride: day,
    }),
    true
  );
  assert.equal(
    recordDownloadEvent({
      channel: 'providers',
      provider: 'uqload',
      itemType: 'film',
      itemId: '9524',
      title: 'Film Unit Download',
      viewerKey: 'u:user-a',
      dayOverride: day,
    }),
    true
  );
  assert.equal(
    recordDownloadEvent({
      channel: 'providers',
      provider: 'playmogo',
      itemType: 'film',
      itemId: '9524',
      title: 'Film Unit Download',
      viewerKey: 'u:user-c',
      dayOverride: day,
    }),
    true
  );

  // Series provider click from user-a
  assert.equal(
    recordDownloadEvent({
      channel: 'providers',
      provider: 'uqload',
      itemType: 'serie',
      itemId: '9781',
      title: 'Toronto Unit Serie',
      viewerKey: 'u:user-a',
      dayOverride: day,
    }),
    true
  );

  const after = computeDownloadReport('custom', day, day);
  assert.equal(after.totalClicks - before.totalClicks, 6);
  assert.equal(after.linkProtectClicks - before.linkProtectClicks, 2);
  assert.equal(after.providerClicks - before.providerClicks, 4);

  const filmEntry = after.topItems.find((i) => i.itemType === 'film' && i.itemId === '9524');
  assert.ok(filmEntry);
  assert.equal(filmEntry.totalClicks, 5);
  assert.equal(filmEntry.linkProtectClicks, 2);
  assert.equal(filmEntry.providerClicks, 3);
  assert.equal(filmEntry.uniqueDownloaders, 3);
  assert.equal(filmEntry.providersBreakdown.uqload, 2);
  assert.equal(filmEntry.providersBreakdown.playmogo, 1);

  const serieEntry = after.topItems.find((i) => i.itemType === 'serie' && i.itemId === '9781');
  assert.ok(serieEntry);
  assert.equal(serieEntry.mediaKind, 'series');
  assert.equal(serieEntry.providerClicks, 1);
  assert.equal(serieEntry.linkProtectClicks, 0);
});

test('Brand wordmark parser supports pipe and bracket separator tags for dual-color rendering', async () => {
  const { parseBrandWordmarkSegments, stripBrandWordmarkTags } = await import(
    '../src/shared/types.ts'
  );

  assert.deepEqual(parseBrandWordmarkSegments('StreamWall'), [
    { text: 'Stream', accent: false },
    { text: 'Wall', accent: true },
  ]);

  assert.deepEqual(parseBrandWordmarkSegments('Mon|Ciné'), [
    { text: 'Mon', accent: false },
    { text: 'Ciné', accent: true },
  ]);

  assert.deepEqual(parseBrandWordmarkSegments('Super[Ciné]HD'), [
    { text: 'Super', accent: false },
    { text: 'Ciné', accent: true },
    { text: 'HD', accent: false },
  ]);

  assert.equal(stripBrandWordmarkTags('Mon|Ciné'), 'MonCiné');
  assert.equal(stripBrandWordmarkTags('Super[Ciné]HD'), 'SuperCinéHD');
});

test('notificationsStore deleteUserNotification deletes only owned notification', async () => {
  const { createNotification, deleteUserNotification, listUserNotifications } = await import(
    '../src/server/notificationsStore.ts'
  );

  const n1 = createNotification({
    userId: 'notif-owner-a',
    kind: 'admin_announcement',
    title: 'Alpha',
    message: 'Message alpha',
    link: '/',
  });
  const n2 = createNotification({
    userId: 'notif-owner-a',
    kind: 'admin_announcement',
    title: 'Beta',
    message: 'Message beta',
    link: '/',
  });

  assert.ok(n1);
  assert.ok(n2);

  // Non-owner cannot delete Alpha
  assert.equal(deleteUserNotification('notif-owner-b', n1.id), false);
  assert.equal(listUserNotifications('notif-owner-a').notifications.length, 2);

  // Owner deletes only Alpha, leaving Beta intact
  assert.equal(deleteUserNotification('notif-owner-a', n1.id), true);
  const remaining = listUserNotifications('notif-owner-a').notifications;
  assert.equal(remaining.length, 1);
  assert.equal(remaining[0]?.id, n2.id);

  // Clean up
  assert.equal(deleteUserNotification('notif-owner-a', n2.id), true);
});

test('requestsStore manages broken report ticket conversations and cascades deletes', async () => {
  const {
    addBrokenReportMessage,
    deleteBrokenReport,
    getBrokenReportById,
    listUserBrokenReports,
  } = await import('../src/server/requestsStore.ts');

  const ticket = createBrokenReport({
    itemType: 'film',
    itemId: '42001',
    itemTitle: 'Ticket Test Film',
    reason: 'Lien mort',
    comment: 'Le lecteur ne démarre pas du tout.',
    userId: 'ticket-user-1',
    username: 'Alice',
  });

  assert.equal(ticket.messages?.length, 1);
  assert.equal(ticket.messages?.[0]?.authorRole, 'member');
  assert.equal(ticket.messages?.[0]?.body, 'Le lecteur ne démarre pas du tout.');

  const withAdminReply = addBrokenReportMessage({
    reportId: ticket.id,
    authorRole: 'admin',
    authorUserId: 'admin-1',
    authorName: 'Admin',
    body: 'Nous vérifions le lien maintenant.',
  });
  assert.equal(withAdminReply?.messages?.length, 2);
  assert.equal(withAdminReply?.messages?.[1]?.authorRole, 'admin');

  const withMemberReply = addBrokenReportMessage({
    reportId: ticket.id,
    authorRole: 'member',
    authorUserId: 'ticket-user-1',
    authorName: 'Alice',
    body: 'Merci beaucoup !',
  });
  assert.equal(withMemberReply?.messages?.length, 3);
  assert.equal(withMemberReply?.messageCount, 3);

  assert.equal(listUserBrokenReports('ticket-user-1').length, 1);
  assert.equal(listUserBrokenReports('ticket-user-other').length, 0);

  assert.equal(deleteBrokenReport(ticket.id), true);
  assert.equal(getBrokenReportById(ticket.id), null);
});

test('rewriteEmbedNavigationUrls rewrites tvspro, custom template prefixes, backticks, JSON escapes, and absolute embed URLs idempotently', async () => {
  const { extractWatchPathPrefixes, rewriteEmbedNavigationUrls } = await import(
    '../src/shared/types.ts'
  );

  const templates = ['/film/{id}', '/tvspro/{id}/{s}/{e}', '/vipplay/{id}/{s}/{e}'];
  const origin = 'https://api.streamwall.cc';
  const prefixes = extractWatchPathPrefixes(templates, origin);
  assert.ok(prefixes.indexOf('tvspro') < prefixes.indexOf('tvs'));
  assert.ok(prefixes.includes('vipplay'));

  const html = [
    '<a href="/tvspro/564/1/2">Suivant</a>',
    '<a href=/tvspro/564/1/3>Ep3</a>',
    "<script>const a = '/tvspro/564/1/4';",
    'const b = `/tvspro/${id}/${s}/${e}`;',
    'const c = "https://api.streamwall.cc/tvspro/564/1/5";',
    'const d = "\\/tvspro\\/564\\/1\\/6";',
    'const e = "https:\\/\\/api.streamwall.cc\\/tvspro\\/564\\/1\\/7";',
    'const f = "/vipplay/564/1/8";',
    'const g = "/api/public/watch/tvspro/564/1/9";',
    'const h = "/assets/player.js";</script>',
  ].join('\n');

  const rewritten = rewriteEmbedNavigationUrls(html, templates, origin);
  assert.ok(rewritten.includes('href="/api/public/watch/tvspro/564/1/2"'));
  assert.ok(rewritten.includes('href=/api/public/watch/tvspro/564/1/3'));
  assert.ok(rewritten.includes("'/api/public/watch/tvspro/564/1/4'"));
  assert.ok(rewritten.includes('`/api/public/watch/tvspro/${id}/${s}/${e}`'));
  assert.ok(rewritten.includes('"/api/public/watch/tvspro/564/1/5"'));
  assert.ok(rewritten.includes('"\\/api\\/public\\/watch\\/tvspro\\/564\\/1\\/6"'));
  assert.ok(rewritten.includes('"\\/api\\/public\\/watch\\/tvspro\\/564\\/1\\/7"'));
  assert.ok(rewritten.includes('"/api/public/watch/vipplay/564/1/8"'));
  assert.ok(rewritten.includes('"/api/public/watch/tvspro/564/1/9"'));
  assert.equal(rewritten.includes('/api/public/watch/api/public/watch/'), false);
  assert.ok(rewritten.includes('"/api/embed-assets/player.js"'));

  // Idempotent on second pass
  assert.equal(rewriteEmbedNavigationUrls(rewritten, templates, origin), rewritten);
});

