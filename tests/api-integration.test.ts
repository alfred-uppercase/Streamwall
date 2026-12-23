import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tapenaka-api-test-'));
process.env.TAPENAKA_DB_FILE = path.join(tempDir, 'api.sqlite');
process.env.TAPENAKA_DISABLE_AUTOSTART = '1';
process.env.TAPENAKA_SILENT_LOGS = '1';

const { createApiApp, resetToFreshInstallForTest, restoreSeededDbForTest } = await import(
  '../server.ts'
);
const { listErrorLogs } = await import('../src/server/errorLogger.ts');
const { peekCaptchaAnswerForTest } = await import('../src/server/security.ts');

let server: http.Server;
let baseUrl = '';

test.before(async () => {
  const app = await createApiApp();
  server = http.createServer(app);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

test.after(async () => {
  if (server) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  fs.rmSync(tempDir, { recursive: true, force: true });
});

test('GET /api/health responds 200 OK', async () => {
  const res = await fetch(`${baseUrl}/api/health`);
  assert.equal(res.status, 200);
  const json = (await res.json()) as { ok: boolean; db: string };
  assert.equal(json.ok, true);
  assert.equal(json.db, 'sqlite');
});

test('Admin endpoints reject unauthenticated callers', async () => {
  const logsRes = await fetch(`${baseUrl}/api/admin/logs`);
  assert.ok(logsRes.status === 401 || logsRes.status === 403);

  const privacyAdminRes = await fetch(`${baseUrl}/api/admin/privacy`);
  assert.ok(privacyAdminRes.status === 401 || privacyAdminRes.status === 403);
});

test('GET /api/privacy returns structured sections and items', async () => {
  const res = await fetch(`${baseUrl}/api/privacy`);
  assert.equal(res.status, 200);
  const json = (await res.json()) as {
    privacy: { title: string; sections: Array<{ title: string; items: unknown[] }> };
  };
  assert.equal(json.privacy.sections.length, 4);
  assert.ok(json.privacy.sections.every((s) => s.items.length >= 3));
});

test('POST /api/client-errors validates input and persists redacted browser errors', async () => {
  const badRes = await fetch(`${baseUrl}/api/client-errors`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: '' }),
  });
  assert.equal(badRes.status, 400);

  const okRes = await fetch(`${baseUrl}/api/client-errors`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      level: 'error',
      message: 'TypeError test navigateur',
      route: '/film/24417',
      stack: 'at DetailPage (DetailPage.tsx:120:5)',
      context: { password: 'should-be-redacted', action: 'play' },
    }),
  });
  assert.equal(okRes.status, 200);
  const okJson = (await okRes.json()) as { ok: boolean; id: string };
  assert.equal(okJson.ok, true);
  assert.ok(okJson.id.startsWith('err_'));

  const stored = listErrorLogs({ source: 'client', q: 'TypeError test navigateur' });
  assert.equal(stored.logs.length, 1);
  assert.equal(stored.logs[0]?.route, '/film/24417');
  assert.equal(stored.logs[0]?.context?.password, '[REDACTED]');
});

test('Push Web subscribe/unsubscribe API validates and persists', async () => {
  const keyRes = await fetch(`${baseUrl}/api/push/vapid-public-key`);
  assert.equal(keyRes.status, 200);
  const keyJson = (await keyRes.json()) as { publicKey: string };
  assert.ok(keyJson.publicKey.length > 30);

  const invalidRes = await fetch(`${baseUrl}/api/push/subscribe`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ endpoint: 'http://insecure.example.com' }),
  });
  assert.equal(invalidRes.status, 400);

  const endpoint = 'https://fcm.googleapis.com/fcm/send/integration-test-sub';
  const subRes = await fetch(`${baseUrl}/api/push/subscribe`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      endpoint,
      keys: { p256dh: 'test-p256dh', auth: 'test-auth' },
    }),
  });
  assert.equal(subRes.status, 200);

  const unsubRes = await fetch(`${baseUrl}/api/push/unsubscribe`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ endpoint }),
  });
  assert.equal(unsubRes.status, 200);
});

test('Broken stream report & content request APIs block guests (401) and succeed for authenticated members', async () => {
  // Guests must receive 401
  const guestReport = await fetch(`${baseUrl}/api/reports/broken`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      itemType: 'film',
      itemId: '24417',
      itemTitle: 'Les Vacances de Golo & Ritchie',
      reason: 'Lien mort',
    }),
  });
  assert.equal(guestReport.status, 401);

  const guestRequest = await fetch(`${baseUrl}/api/requests`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mediaType: 'serie', title: 'Severance' }),
  });
  assert.equal(guestRequest.status, 401);

  const guestVote = await fetch(`${baseUrl}/api/requests/nonexistent/vote`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
  });
  assert.equal(guestVote.status, 401);

  // Sign in as demo member
  const loginRes = await fetch(`${baseUrl}/api/auth/demo-login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'member' }),
  });
  assert.equal(loginRes.status, 200);
  const { token } = (await loginRes.json()) as { token: string };
  assert.ok(token);

  const invalidReport = await fetch(`${baseUrl}/api/reports/broken`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ itemType: 'film', itemId: '' }),
  });
  assert.equal(invalidReport.status, 400);

  const validReport = await fetch(`${baseUrl}/api/reports/broken`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      itemType: 'film',
      itemId: '24417',
      itemTitle: 'Les Vacances de Golo & Ritchie',
      reason: 'Lien mort',
      comment: 'Test automatisé',
    }),
  });
  assert.equal(validReport.status, 200);

  const validRequest = await fetch(`${baseUrl}/api/requests`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      mediaType: 'serie',
      title: 'Severance',
      year: 2022,
    }),
  });
  assert.equal(validRequest.status, 200);
  const reqJson = (await validRequest.json()) as { request: { id: string; votes: number } };
  assert.equal(reqJson.request.votes, 1);

  const memberVote = await fetch(`${baseUrl}/api/requests/${reqJson.request.id}/vote`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
  });
  assert.equal(memberVote.status, 200);
});

test('Friend requests notify recipient, require acceptance, and create mutual friendship', async () => {
  const memberLogin = await fetch(`${baseUrl}/api/auth/demo-login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'member' }),
  });
  const memberAuth = (await memberLogin.json()) as {
    token: string;
    user: { id: string; username: string };
  };

  const adminLogin = await fetch(`${baseUrl}/api/auth/demo-login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'admin' }),
  });
  const adminAuth = (await adminLogin.json()) as {
    token: string;
    user: { id: string; username: string };
  };

  assert.notEqual(memberAuth.user.id, adminAuth.user.id);

  // Clear any pre-seeded friendship between the two demo accounts first
  await fetch(`${baseUrl}/api/friends/${adminAuth.user.id}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${memberAuth.token}` },
  });

  // Member sends friend request to Admin
  const sendRes = await fetch(`${baseUrl}/api/friends`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${memberAuth.token}`,
    },
    body: JSON.stringify({ friendId: adminAuth.user.id }),
  });
  assert.equal(sendRes.status, 200);
  const sendJson = (await sendRes.json()) as {
    ok: boolean;
    status: string;
    request: { id: string };
  };
  assert.equal(sendJson.status, 'pending');
  const requestId = sendJson.request.id;

  // Admin receives friend_request notification + incoming request in /api/member
  const adminNotifRes = await fetch(`${baseUrl}/api/notifications`, {
    headers: { Authorization: `Bearer ${adminAuth.token}` },
  });
  const adminNotifs = (await adminNotifRes.json()) as {
    notifications: Array<{ kind: string; title: string }>;
  };
  assert.ok(adminNotifs.notifications.some((n) => n.kind === 'friend_request'));

  const adminMemberRes = await fetch(`${baseUrl}/api/member`, {
    headers: { Authorization: `Bearer ${adminAuth.token}` },
  });
  const adminMemberData = (await adminMemberRes.json()) as {
    incomingFriendRequests: Array<{ id: string; fromUserId: string }>;
    friends: Array<{ id: string }>;
  };
  assert.ok(adminMemberData.incomingFriendRequests.some((r) => r.id === requestId));
  assert.equal(
    adminMemberData.friends.some((f) => f.id === memberAuth.user.id),
    false
  );

  // Admin accepts request
  const acceptRes = await fetch(`${baseUrl}/api/friends/requests/${requestId}/accept`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminAuth.token}` },
  });
  assert.equal(acceptRes.status, 200);

  // Both users now see each other as mutual friends, and Member receives friend_accepted notification
  const [memberAfterRes, adminAfterRes, memberNotifRes] = await Promise.all([
    fetch(`${baseUrl}/api/member`, { headers: { Authorization: `Bearer ${memberAuth.token}` } }),
    fetch(`${baseUrl}/api/member`, { headers: { Authorization: `Bearer ${adminAuth.token}` } }),
    fetch(`${baseUrl}/api/notifications`, {
      headers: { Authorization: `Bearer ${memberAuth.token}` },
    }),
  ]);
  const memberAfter = (await memberAfterRes.json()) as { friends: Array<{ id: string }> };
  const adminAfter = (await adminAfterRes.json()) as { friends: Array<{ id: string }> };
  const memberNotifs = (await memberNotifRes.json()) as {
    notifications: Array<{ kind: string }>;
  };

  assert.ok(memberAfter.friends.some((f) => f.id === adminAuth.user.id));
  assert.ok(adminAfter.friends.some((f) => f.id === memberAuth.user.id));
  assert.ok(memberNotifs.notifications.some((n) => n.kind === 'friend_accepted'));

  // Mutual friend removal removes both directions
  const removeRes = await fetch(`${baseUrl}/api/friends/${adminAuth.user.id}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${memberAuth.token}` },
  });
  assert.equal(removeRes.status, 200);
  const adminAfterRemove = (await (
    await fetch(`${baseUrl}/api/member`, { headers: { Authorization: `Bearer ${adminAuth.token}` } })
  ).json()) as { friends: Array<{ id: string }> };
  assert.equal(
    adminAfterRemove.friends.some((f) => f.id === memberAuth.user.id),
    false
  );
});

test('Presence heartbeat and analytics ping respond quickly as zero-DB no-ops', async () => {
  const [hbRes, pingRes] = await Promise.all([
    fetch(`${baseUrl}/api/presence/heartbeat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ page: '/', item: null }),
    }),
    fetch(`${baseUrl}/api/analytics/ping`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId: 's_test', path: '/' }),
    }),
  ]);
  assert.equal(hbRes.status, 200);
  assert.equal(pingRes.status, 200);
  const hbJson = (await hbRes.json()) as { ok: boolean };
  const pingJson = (await pingRes.json()) as { ok: boolean };
  assert.equal(hbJson.ok, true);
  assert.equal(pingJson.ok, true);
});

test('Public API endpoints expose Cache-Control headers while authenticated /api/home stays private', async () => {
  const [privacyRes, plansRes, popupsRes, siteRes, genresRes, guestHomeRes] = await Promise.all([
    fetch(`${baseUrl}/api/privacy`),
    fetch(`${baseUrl}/api/billing/plans`),
    fetch(`${baseUrl}/api/popups/active`),
    fetch(`${baseUrl}/api/site/config`),
    fetch(`${baseUrl}/api/catalogue/genres`),
    fetch(`${baseUrl}/api/home`),
  ]);

  assert.match(privacyRes.headers.get('cache-control') || '', /^public, max-age=\d+/);
  assert.equal(plansRes.headers.get('cache-control'), 'private, no-cache');
  assert.match(popupsRes.headers.get('cache-control') || '', /^public, max-age=\d+/);
  assert.match(siteRes.headers.get('cache-control') || '', /no-store/i);
  assert.match(genresRes.headers.get('cache-control') || '', /^public, max-age=\d+/);
  assert.match(guestHomeRes.headers.get('cache-control') || '', /^public, max-age=\d+/);
  assert.match(guestHomeRes.headers.get('vary') || '', /Authorization/i);

  const loginRes = await fetch(`${baseUrl}/api/auth/demo-login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'member' }),
  });
  const { token } = (await loginRes.json()) as { token: string };
  const authHomeRes = await fetch(`${baseUrl}/api/home`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.equal(authHomeRes.status, 200);
  assert.match(authHomeRes.headers.get('cache-control') || '', /private, no-store/i);
});

test('Security protections enforce CAPTCHA, 3-attempt login lockout, anti-bot, anti-SQLi/XSS, and headers', async () => {
  const { peekCaptchaAnswerForTest } = await import('../src/server/security.ts');

  // Security headers present & X-Powered-By absent
  const healthRes = await fetch(`${baseUrl}/api/health`);
  assert.equal(healthRes.headers.get('x-powered-by'), null);
  assert.equal(healthRes.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(healthRes.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');

  // Known scraper / scanner User-Agents are blocked with 403
  for (const botUa of ['python-requests/2.31.0', 'Scrapy/2.11.0', 'sqlmap/1.8', 'curl/8.5.0']) {
    const botRes = await fetch(`${baseUrl}/api/catalogue`, {
      headers: { 'User-Agent': botUa },
    });
    assert.equal(botRes.status, 403, `Expected 403 for ${botUa}`);
  }

  // HeadlessChrome preview/browser User-Agent is allowed across bootstrap & app APIs
  const headlessUa =
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/132.0.0.0 Safari/537.36';
  for (const route of ['/api/site/config', '/api/auth/me', '/api/billing/plans', '/api/ads/config']) {
    const okRes = await fetch(`${baseUrl}${route}`, {
      headers: { 'User-Agent': headlessUa },
    });
    assert.equal(okRes.status, 200, `Expected 200 for HeadlessChrome on ${route}`);
  }

  // SQLi and XSS probes in query string are blocked with 403
  const sqliRes = await fetch(`${baseUrl}/api/catalogue?q=${encodeURIComponent("' UNION SELECT 1,2,3--")}`);
  assert.equal(sqliRes.status, 403);
  const xssRes = await fetch(`${baseUrl}/api/catalogue?q=${encodeURIComponent('<script>alert(1)</script>')}`);
  assert.equal(xssRes.status, 403);

  // Login rejects missing CAPTCHA & honeypot fills
  const noCaptchaRes = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'locktest@example.com', password: 'wrongpassword' }),
  });
  assert.equal(noCaptchaRes.status, 400);

  const hpRes = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'locktest@example.com',
      password: 'wrongpassword',
      website: 'https://bot-filled.example',
    }),
  });
  assert.equal(hpRes.status, 400);

  // 3 failed logins with valid CAPTCHA trigger 429 lockout
  const solveCaptcha = async () => {
    const capRes = await fetch(`${baseUrl}/api/auth/captcha`);
    assert.equal(capRes.status, 200);
    const cap = (await capRes.json()) as { captchaToken: string; svgDataUri: string };
    assert.ok(cap.svgDataUri.startsWith('data:image/svg+xml;base64,'));
    const ans = peekCaptchaAnswerForTest(cap.captchaToken);
    assert.ok(ans);
    return { captchaToken: cap.captchaToken, captchaAnswer: ans };
  };

  for (const expectedStatus of [401, 401, 429]) {
    const cap = await solveCaptcha();
    const res = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'locktest@example.com',
        password: 'wrong-password-123',
        ...cap,
      }),
    });
    assert.equal(res.status, expectedStatus);
    if (expectedStatus === 429) {
      assert.ok(Number(res.headers.get('retry-after')) > 0);
    }
  }

  // 4th attempt is immediately rejected with 429 even with another valid CAPTCHA
  const fourthCap = await solveCaptcha();
  const lockedRes = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'locktest@example.com',
      password: 'wrong-password-123',
      ...fourthCap,
    }),
  });
  assert.equal(lockedRes.status, 429);
});

test('Catalogue enforces 2-page cap for guests, 10-page cap for members, and unrestricted access for admins', async () => {
  // Guest: page 2 allowed, page 3 rejected with 401
  const guestP2 = await fetch(`${baseUrl}/api/catalogue?page=2`);
  assert.equal(guestP2.status, 200);
  const guestP3 = await fetch(`${baseUrl}/api/catalogue?page=3`);
  assert.equal(guestP3.status, 401);
  const guestP3Json = (await guestP3.json()) as { requiresAuth?: boolean };
  assert.equal(guestP3Json.requiresAuth, true);

  // Member: page 10 allowed, page 11 rejected with 403
  const memberLogin = await fetch(`${baseUrl}/api/auth/demo-login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'member' }),
  });
  const memberAuth = (await memberLogin.json()) as { token: string };
  const memberP10 = await fetch(`${baseUrl}/api/catalogue?page=10`, {
    headers: { Authorization: `Bearer ${memberAuth.token}` },
  });
  assert.equal(memberP10.status, 200);
  const memberP10Json = (await memberP10.json()) as { pages: number };
  assert.ok(memberP10Json.pages <= 10);

  const memberP11 = await fetch(`${baseUrl}/api/catalogue?page=11`, {
    headers: { Authorization: `Bearer ${memberAuth.token}` },
  });
  assert.equal(memberP11.status, 403);

  // Admin: page 11 allowed
  const adminLogin = await fetch(`${baseUrl}/api/auth/demo-login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'admin' }),
  });
  const adminAuth = (await adminLogin.json()) as { token: string };
  const adminP11 = await fetch(`${baseUrl}/api/catalogue?page=11`, {
    headers: { Authorization: `Bearer ${adminAuth.token}` },
  });
  assert.equal(adminP11.status, 200);
});

test('Pinoy endpoints respond cleanly and admin Pinoy URL settings validate access & SSRF', async () => {
  // Public Pinoy endpoints respond 200 with public Cache-Control (unconfigured by default)
  const facetsRes = await fetch(`${baseUrl}/api/pinoy/facets`);
  assert.equal(facetsRes.status, 200);
  assert.match(facetsRes.headers.get('cache-control') || '', /public/);
  const facetsJson = (await facetsRes.json()) as { status: string };
  assert.equal(facetsJson.status, 'unconfigured');

  const listRes = await fetch(`${baseUrl}/api/pinoy/list?page=1&sort=recent`);
  assert.equal(listRes.status, 200);
  assert.match(listRes.headers.get('cache-control') || '', /public/);
  const listJson = (await listRes.json()) as { status: string; items: unknown[] };
  assert.equal(listJson.status, 'unconfigured');
  assert.deepEqual(listJson.items, []);

  // Invalid slug rejected with 400
  const badSlugRes = await fetch(`${baseUrl}/api/pinoy/detail/invalid%24slug!`);
  assert.equal(badSlugRes.status, 400);

  // Unauthenticated PUT /api/admin/settings/pinoy rejected
  const unauthPut = await fetch(`${baseUrl}/api/admin/settings/pinoy`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pinoyApiUrl: 'https://example.com/korotoko_ph.php' }),
  });
  assert.ok(unauthPut.status === 401 || unauthPut.status === 403);

  // Member PUT /api/admin/settings/pinoy rejected with 403
  const memberLogin = await fetch(`${baseUrl}/api/auth/demo-login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'member' }),
  });
  const memberAuth = (await memberLogin.json()) as { token: string };
  const memberPut = await fetch(`${baseUrl}/api/admin/settings/pinoy`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${memberAuth.token}`,
    },
    body: JSON.stringify({ pinoyApiUrl: 'https://example.com/korotoko_ph.php' }),
  });
  assert.equal(memberPut.status, 403);

  // Admin login
  const adminLogin = await fetch(`${baseUrl}/api/auth/demo-login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'admin' }),
  });
  const adminAuth = (await adminLogin.json()) as { token: string };

  // SSRF URL blocked (API URL & Media domain)
  const ssrfPut = await fetch(`${baseUrl}/api/admin/settings/pinoy`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminAuth.token}`,
    },
    body: JSON.stringify({ pinoyApiUrl: 'http://127.0.0.1/korotoko_ph.php' }),
  });
  assert.equal(ssrfPut.status, 400);

  const ssrfMediaPut = await fetch(`${baseUrl}/api/admin/settings/pinoy`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminAuth.token}`,
    },
    body: JSON.stringify({ pinoyMediaBaseUrl: 'http://127.0.0.1/' }),
  });
  assert.equal(ssrfMediaPut.status, 400);

  const ssrfPlayerPut = await fetch(`${baseUrl}/api/admin/settings/pinoy`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminAuth.token}`,
    },
    body: JSON.stringify({ pinoyPlayerTemplate: 'http://localhost/pinoy/{id}' }),
  });
  assert.equal(ssrfPlayerPut.status, 400);

  // Valid API URL, media base, player template, and download restriction message saved
  const customDownloadMsg = 'Passez membre Pro pour débloquer le téléchargement HD.';
  const savePut = await fetch(`${baseUrl}/api/admin/settings/pinoy`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminAuth.token}`,
    },
    body: JSON.stringify({
      pinoyApiUrl: 'https://example.com/korotoko_ph.php',
      pinoyMediaBaseUrl: 'https://cdn.behoririka.mg',
      pinoyPlayerTemplate: 'https://cdn.behoririka.mg/pinoy/{id}',
      pinoyDownloadMessage: customDownloadMsg,
    }),
  });
  assert.equal(savePut.status, 200);
  const saveJson = (await savePut.json()) as {
    pinoyApiUrl: string;
    pinoyMediaBaseUrl: string;
    pinoyPlayerTemplate: string;
    pinoyDownloadMessage: string;
  };
  assert.equal(saveJson.pinoyApiUrl, 'https://example.com/korotoko_ph.php');
  assert.equal(saveJson.pinoyMediaBaseUrl, 'https://cdn.behoririka.mg/');
  assert.equal(saveJson.pinoyPlayerTemplate, 'https://cdn.behoririka.mg/pinoy/{id}');
  assert.equal(saveJson.pinoyDownloadMessage, customDownloadMsg);

  // Verify admin settings exposes pinoyDownloadMessage
  const settingsGet = await fetch(`${baseUrl}/api/admin/settings`, {
    headers: { Authorization: `Bearer ${adminAuth.token}` },
  });
  assert.equal(settingsGet.status, 200);
  const settingsJson = (await settingsGet.json()) as { pinoyDownloadMessage?: string };
  assert.equal(settingsJson.pinoyDownloadMessage, customDownloadMsg);

  // Mock upstream Pinoy PHP response to test server-side Pro/Admin-only download gating
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const target = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (target.startsWith('https://example.com/korotoko_ph.php')) {
      return new Response(
        JSON.stringify({
          status: 'success',
          film: {
            id: 15,
            titre: 'Milf 2026',
            titre_original: null,
            slug: 'milf-2026',
            url_source: null,
            annee: 2026,
            date_sortie: null,
            sortie_le: null,
            pays: 'PH',
            duree: '90 min',
            note: 7.5,
            genres: ['Drame'],
            synopsis: 'Synopsis test',
            poster: 'uploads/pinoy/posters/milf-2026.jpg',
            galerie: ['uploads/pinoy/galerie/frame-1.jpg'],
          },
          players: {
            embed: [{ provider: 'Voe', url: 'https://voe.sx/e/3od2eqbnmolo', quality: 'HD', language: null }],
            download: [],
          },
          similar: [],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (target === 'https://cdn.behoririka.mg/pinoy/15') {
      return new Response(
        `<!doctype html><html><body><div class="hero" style="background-image:url('/uploads/pinoy/posters/milf-2026.jpg')">Player OK</div></body></html>`,
        {
          status: 200,
          headers: {
            'Content-Type': 'text/html; charset=utf-8',
            'X-Frame-Options': 'SAMEORIGIN',
          },
        }
      );
    }
    return realFetch(input, init);
  }) as typeof fetch;

  try {
    // 1. Guest receives same-origin Pinoy player URL, no download URLs + downloadLocked + lockedDownloads + custom message
    const guestDetailRes = await realFetch(`${baseUrl}/api/pinoy/detail/milf-2026`);
    assert.equal(guestDetailRes.status, 200);
    const guestDetailText = await guestDetailRes.text();
    assert.equal(guestDetailText.includes('https://voe.sx/3od2eqbnmolo/download'), false);
    const guestDetail = JSON.parse(guestDetailText) as {
      players: { embed: Array<{ provider: string; url: string }>; download: unknown[] };
      lockedDownloads?: Array<{ provider: string; quality: string | null; language: string | null; url?: unknown }>;
      downloadLocked?: boolean;
      downloadMessage?: string;
    };
    assert.equal(guestDetail.players.embed[0]?.provider, 'Lecteur Pinoy');
    assert.equal(guestDetail.players.embed[0]?.url, '/api/public/watch/pinoy/15/milf-2026');
    assert.equal(guestDetail.players.download.length, 0);
    assert.equal(guestDetail.downloadLocked, true);
    assert.equal(guestDetail.downloadMessage, customDownloadMsg);
    assert.equal(guestDetail.lockedDownloads?.length, 1);
    assert.equal(guestDetail.lockedDownloads?.[0]?.url, undefined);

    // Same-origin Pinoy watch proxy strips X-Frame-Options and rewrites /uploads/
    const watchProxyRes = await realFetch(`${baseUrl}/api/public/watch/pinoy/15/milf-2026`);
    assert.equal(watchProxyRes.status, 200);
    assert.equal(watchProxyRes.headers.get('x-frame-options'), null);
    const watchHtml = await watchProxyRes.text();
    assert.ok(watchHtml.includes('https://cdn.behoririka.mg/uploads/pinoy/posters/milf-2026.jpg'));

    const badWatchProxyRes = await realFetch(`${baseUrl}/api/public/watch/pinoy/not-numeric`);
    assert.equal(badWatchProxyRes.status, 400);

    // 2. Free member receives no download URLs + downloadLocked + lockedDownloads + custom message
    const freeDetailRes = await realFetch(`${baseUrl}/api/pinoy/detail/milf-2026`, {
      headers: { Authorization: `Bearer ${memberAuth.token}` },
    });
    assert.equal(freeDetailRes.status, 200);
    const freeDetailText = await freeDetailRes.text();
    assert.equal(freeDetailText.includes('https://voe.sx/3od2eqbnmolo/download'), false);
    const freeDetail = JSON.parse(freeDetailText) as {
      players: { download: unknown[] };
      lockedDownloads?: Array<{ provider: string; url?: unknown }>;
      downloadLocked?: boolean;
      downloadMessage?: string;
    };
    assert.equal(freeDetail.players.download.length, 0);
    assert.equal(freeDetail.downloadLocked, true);
    assert.equal(freeDetail.downloadMessage, customDownloadMsg);
    assert.equal(freeDetail.lockedDownloads?.length, 1);
    assert.equal(freeDetail.lockedDownloads?.[0]?.url, undefined);

    // 3. Admin receives direct download URLs + downloadLocked=false
    const adminDetailRes = await realFetch(`${baseUrl}/api/pinoy/detail/milf-2026`, {
      headers: { Authorization: `Bearer ${adminAuth.token}` },
    });
    assert.equal(adminDetailRes.status, 200);
    const adminDetail = (await adminDetailRes.json()) as {
      players: { download: Array<{ url: string }> };
      lockedDownloads?: unknown[];
      downloadLocked?: boolean;
    };
    assert.equal(adminDetail.downloadLocked, false);
    assert.equal(adminDetail.lockedDownloads, undefined);
    assert.equal(adminDetail.players.download[0]?.url, 'https://voe.sx/3od2eqbnmolo/download');

    // 4. Pro member receives direct download URLs + downloadLocked=false
    const billingRes = await realFetch(`${baseUrl}/api/billing/plans`);
    const billingJson = (await billingRes.json()) as {
      plans: Array<{ id: string; tier: string }>;
    };
    const proPlan = billingJson.plans.find((p) => p.tier === 'pro');
    assert.ok(proPlan);

    const memberMeRes = await realFetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${memberAuth.token}` },
    });
    const memberMe = (await memberMeRes.json()) as { user: { id: string } };

    const assignRes = await realFetch(`${baseUrl}/api/admin/users/${memberMe.user.id}/subscription`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminAuth.token}`,
      },
      body: JSON.stringify({ planId: proPlan.id, durationDays: 30, replaceExisting: true }),
    });
    assert.equal(assignRes.status, 200);

    const proDetailRes = await realFetch(`${baseUrl}/api/pinoy/detail/milf-2026`, {
      headers: { Authorization: `Bearer ${memberAuth.token}` },
    });
    assert.equal(proDetailRes.status, 200);
    const proDetail = (await proDetailRes.json()) as {
      players: { download: Array<{ url: string }> };
      downloadLocked?: boolean;
    };
    assert.equal(proDetail.downloadLocked, false);
    assert.equal(proDetail.players.download[0]?.url, 'https://voe.sx/3od2eqbnmolo/download');

    // Revoke Pro so member returns to free tier
    await realFetch(`${baseUrl}/api/admin/users/${memberMe.user.id}/revoke-pro`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminAuth.token}` },
    });
  } finally {
    globalThis.fetch = realFetch;
  }

  const clearPut = await fetch(`${baseUrl}/api/admin/settings/pinoy`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminAuth.token}`,
    },
    body: JSON.stringify({
      pinoyApiUrl: '',
      pinoyMediaBaseUrl: 'https://streamwall.behoririka.mg/',
      pinoyPlayerTemplate: 'https://streamwall.behoririka.mg/pinoy/{id}',
      pinoyDownloadMessage:
        'Le téléchargement direct est réservé aux membres Pro et aux administrateurs.',
    }),
  });
  assert.equal(clearPut.status, 200);
  const clearJson = (await clearPut.json()) as {
    pinoyApiUrl: string;
    pinoyMediaBaseUrl: string;
    pinoyPlayerTemplate: string;
    pinoyDownloadMessage: string;
  };
  assert.equal(clearJson.pinoyApiUrl, '');
  assert.equal(clearJson.pinoyMediaBaseUrl, 'https://streamwall.behoririka.mg/');
  assert.equal(clearJson.pinoyPlayerTemplate, 'https://streamwall.behoririka.mg/pinoy/{id}');
  assert.equal(
    clearJson.pinoyDownloadMessage,
    'Le téléchargement direct est réservé aux membres Pro et aux administrateurs.'
  );

  // Pinoy comments and broken reports
  const commentRes = await fetch(`${baseUrl}/api/comments`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${memberAuth.token}`,
    },
    body: JSON.stringify({
      itemType: 'pinoy',
      itemId: 'milf-2026',
      itemTitle: 'Milf 2026',
      body: 'Super film Pinoy !',
      parentId: null,
    }),
  });
  assert.equal(commentRes.status, 200);
  const commentJson = (await commentRes.json()) as { comment: { itemType: string; itemId: string } };
  assert.equal(commentJson.comment.itemType, 'pinoy');
  assert.equal(commentJson.comment.itemId, 'milf-2026');

  const getCommentsRes = await fetch(`${baseUrl}/api/comments/pinoy/milf-2026`);
  assert.equal(getCommentsRes.status, 200);
  const getCommentsJson = (await getCommentsRes.json()) as { comments: Array<{ body: string }> };
  assert.ok(getCommentsJson.comments.some((c) => c.body === 'Super film Pinoy !'));

  const pinoyReportRes = await fetch(`${baseUrl}/api/reports/broken`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${memberAuth.token}`,
    },
    body: JSON.stringify({
      itemType: 'pinoy',
      itemId: 'milf-2026',
      itemTitle: 'Milf 2026',
      reason: 'Lien mort / ne charge pas',
    }),
  });
  assert.equal(pinoyReportRes.status, 200);
  const pinoyReportJson = (await pinoyReportRes.json()) as { report: { itemType: string } };
  assert.equal(pinoyReportJson.report.itemType, 'pinoy');
});

test('Auth login issues >= 35-day persistent session cookie and Analytics tracks today + active users', async () => {
  const loginRes = await fetch(`${baseUrl}/api/auth/demo-login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'admin' }),
  });
  assert.equal(loginRes.status, 200);
  const setCookie = loginRes.headers.get('set-cookie') || '';
  assert.match(setCookie, /tapenaka_session=sws_/);
  const maxAgeMatch = setCookie.match(/Max-Age=(\d+)/i);
  assert.ok(maxAgeMatch && Number(maxAgeMatch[1]) >= 30 * 86_400);

  const adminAuth = (await loginRes.json()) as { token: string };
  assert.ok(adminAuth.token.startsWith('sws_'));

  // Collect real browser analytics hit (avoid blocked test/bot User-Agent)
  const browserUa =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
  const collectRes = await fetch(`${baseUrl}/api/analytics/collect`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': browserUa,
    },
    body: JSON.stringify({
      visitorId: 'integ-vis-1',
      sessionId: 'integ-sess-1',
      path: '/catalogue',
      title: 'Catalogue',
      screenResolution: '1920×1080',
    }),
  });
  assert.equal(collectRes.status, 200);

  const analyticsRes = await fetch(`${baseUrl}/api/admin/analytics?period=today`, {
    headers: { Authorization: `Bearer ${adminAuth.token}` },
  });
  assert.equal(analyticsRes.status, 200);
  const analyticsJson = (await analyticsRes.json()) as {
    summary: {
      sessions: number;
      totalActiveUsers: number;
      activeSessionsCount: number;
      activeUsersToday: number;
      activeNow: number;
    };
  };
  assert.ok(analyticsJson.summary.sessions >= 1);
  assert.ok(analyticsJson.summary.totalActiveUsers >= 1);
  assert.ok(analyticsJson.summary.activeSessionsCount >= 1);
});

test('Navigation CMS & Custom API Modules enforce admin auth, block SSRF, and serve dynamic module endpoints', async () => {
  const adminLogin = await fetch(`${baseUrl}/api/auth/demo-login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'admin' }),
  });
  const adminAuth = (await adminLogin.json()) as { token: string };

  const memberLogin = await fetch(`${baseUrl}/api/auth/demo-login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'member' }),
  });
  const memberAuth = (await memberLogin.json()) as { token: string };

  // Public navigation endpoint returns seeded items
  const publicNavRes = await fetch(`${baseUrl}/api/site/navigation`);
  assert.equal(publicNavRes.status, 200);
  const publicNav = (await publicNavRes.json()) as { items: Array<{ path: string }> };
  assert.ok(publicNav.items.some((i) => i.path === '/pinoy'));

  // Non-admin cannot modify navigation or custom modules
  const memberNavPut = await fetch(`${baseUrl}/api/admin/navigation`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${memberAuth.token}`,
    },
    body: JSON.stringify({ items: [] }),
  });
  assert.equal(memberNavPut.status, 403);

  // SSRF blocked on custom module creation
  const ssrfModuleRes = await fetch(`${baseUrl}/api/admin/custom-modules`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminAuth.token}`,
    },
    body: JSON.stringify({
      slug: 'asian',
      name: 'Asian Movies',
      endpoints: { apiUrl: 'http://127.0.0.1/api.php' },
    }),
  });
  assert.equal(ssrfModuleRes.status, 400);

  // Create valid custom module with menu sync
  const createModuleRes = await fetch(`${baseUrl}/api/admin/custom-modules`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminAuth.token}`,
    },
    body: JSON.stringify({
      slug: 'asian',
      name: 'Asian Movies',
      enabled: true,
      endpoints: {
        apiUrl: 'https://example.com/asian_api.php',
        mediaBaseUrl: 'https://cdn.example.com/',
      },
      player: {
        playerUrlTemplate: 'https://cdn.example.com/embed/{id}',
        useSameOriginProxy: true,
        downloadProOnly: true,
        downloadRestrictionMessage: 'Pro requis pour télécharger.',
      },
      syncMenu: true,
      showDesktop: true,
      showMobile: true,
      showFooter: true,
    }),
  });
  assert.equal(createModuleRes.status, 200);
  const createdJson = (await createModuleRes.json()) as {
    module: { slug: string };
    navigation: { items: Array<{ path: string }> };
  };
  assert.equal(createdJson.module.slug, 'asian');
  assert.ok(createdJson.navigation.items.some((i) => i.path === '/c/asian'));

  // Mock upstream JSON API to verify /api/custom/asian/list, detail, and Pro-gating
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const target =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (target.startsWith('https://example.com/asian_api.php')) {
      return new Response(
        JSON.stringify({
          status: 'success',
          page: 1,
          total: 1,
          total_pages: 1,
          items: [
            {
              id: 77,
              slug: 'tokyo-drift',
              titre: 'Tokyo Drift Custom',
              annee: 2025,
              pays: 'JP',
              poster: 'uploads/tokyo.jpg',
              galerie: ['uploads/tokyo-banner.jpg'],
            },
          ],
          film: {
            id: 77,
            slug: 'tokyo-drift',
            titre: 'Tokyo Drift Custom',
            annee: 2025,
            pays: 'JP',
            poster: 'uploads/tokyo.jpg',
            galerie: ['uploads/tokyo-banner.jpg'],
          },
          players: {
            embed: [{ provider: 'Voe', url: 'https://voe.sx/e/abc123' }],
            download: [],
          },
          similar: [],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return realFetch(input, init);
  }) as typeof fetch;

  try {
    const customListRes = await realFetch(`${baseUrl}/api/custom/asian/list`);
    assert.equal(customListRes.status, 200);
    const customList = (await customListRes.json()) as {
      items: Array<{ routeKey: string; titre: string }>;
    };
    assert.equal(customList.items[0]?.titre, 'Tokyo Drift Custom');

    const customDetailGuest = await realFetch(`${baseUrl}/api/custom/asian/detail/tokyo-drift`);
    assert.equal(customDetailGuest.status, 200);
    const guestJson = (await customDetailGuest.json()) as {
      downloadLocked?: boolean;
      downloadMessage?: string;
      players: { embed: Array<{ url: string }>; download: unknown[] };
    };
    assert.equal(guestJson.downloadLocked, true);
    assert.equal(guestJson.downloadMessage, 'Pro requis pour télécharger.');
    assert.equal(guestJson.players.download.length, 0);
    assert.equal(guestJson.players.embed[0]?.url, '/api/public/watch/custom/asian/77/tokyo-drift');
  } finally {
    globalThis.fetch = realFetch;
  }

  // Delete custom module and verify navigation sync removes /c/asian
  const delRes = await fetch(`${baseUrl}/api/admin/custom-modules/asian`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${adminAuth.token}` },
  });
  assert.equal(delRes.status, 200);
  const navAfterDel = (await (await fetch(`${baseUrl}/api/site/navigation`)).json()) as {
    items: Array<{ path: string }>;
  };
  assert.equal(navAfterDel.items.some((i) => i.path === '/c/asian'), false);
});

test('Top 6 week, 6 recent watches, Pinoy/custom favorites, Admin activeStats, Email custom HTML/colors, and Pinoy module delete/restore', async () => {
  const [adminLogin, memberLogin] = await Promise.all([
    fetch(`${baseUrl}/api/auth/demo-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'admin' }),
    }),
    fetch(`${baseUrl}/api/auth/demo-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'member' }),
    }),
  ]);
  const adminAuth = (await adminLogin.json()) as { token: string; user: { id: string } };
  const memberAuth = (await memberLogin.json()) as { token: string; user: { id: string } };

  // 1. /api/home guarantees top 10 week items + /api/site/navigation removes /communaute & allows custom external footer links (e.g. Telegram)
  const [homeRes, navRes] = await Promise.all([
    fetch(`${baseUrl}/api/home`),
    fetch(`${baseUrl}/api/site/navigation`),
  ]);
  assert.equal(homeRes.status, 200);
  const homeJson = (await homeRes.json()) as { week: Array<{ item: { id: string }; plays: number }> };
  assert.equal(homeJson.week.length, 10);

  const navJson = (await navRes.json()) as { items: Array<{ path: string; id: string }> };
  assert.equal(
    navJson.items.some((i) => i.id === 'nav_communaute' || i.path === '/communaute'),
    false
  );

  // Admin can add a custom Telegram footer link and unsafe javascript: links are rejected
  const badNavRes = await fetch(`${baseUrl}/api/admin/navigation`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminAuth.token}`,
    },
    body: JSON.stringify({
      items: [
        ...navJson.items,
        {
          id: 'nav_bad_js',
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
    }),
  });
  assert.equal(badNavRes.status, 400);

  const tgNavRes = await fetch(`${baseUrl}/api/admin/navigation`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminAuth.token}`,
    },
    body: JSON.stringify({
      items: [
        ...navJson.items,
        {
          id: 'nav_telegram_test',
          label: 'Telegram',
          path: 'https://t.me/streamwall_test',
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
    }),
  });
  assert.equal(tgNavRes.status, 200);
  const updatedNavCheck = await fetch(`${baseUrl}/api/site/navigation`);
  const updatedNavJson = (await updatedNavCheck.json()) as {
    items: Array<{ id: string; path: string; footer: boolean }>;
  };
  assert.ok(
    updatedNavJson.items.some(
      (i) => i.id === 'nav_telegram_test' && i.path === 'https://t.me/streamwall_test' && i.footer
    )
  );
  await fetch(`${baseUrl}/api/admin/navigation/reset`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminAuth.token}` },
  });

  // 2. Member opens 7 distinct items -> /api/member & /api/home retain top 6 recent watches
  for (let i = 1; i <= 7; i++) {
    const openRes = await fetch(`${baseUrl}/api/player/open`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${memberAuth.token}`,
      },
      body: JSON.stringify({
        item: {
          id: 9000 + i,
          slug: `watch-test-${i}`,
          titre: `Watch Test ${i}`,
          item_type: 'film',
          poster: '',
        },
      }),
    });
    assert.equal(openRes.status, 200);
  }

  const [memberRes, authHomeRes] = await Promise.all([
    fetch(`${baseUrl}/api/member`, {
      headers: { Authorization: `Bearer ${memberAuth.token}` },
    }),
    fetch(`${baseUrl}/api/home`, {
      headers: { Authorization: `Bearer ${memberAuth.token}` },
    }),
  ]);
  assert.equal(memberRes.status, 200);
  const memberJson = (await memberRes.json()) as {
    progress: Array<{ item_id: number }>;
  };
  assert.equal(memberJson.progress.length, 6);
  const authHomeJson = (await authHomeRes.json()) as {
    continueWatching: Array<{ id: number }>;
  };
  assert.equal(authHomeJson.continueWatching.length, 6);

  // 3. Favorites toggle supports pinoy (with string slug id & rating) & custom:<slug>, persists to /api/member, toggles off, and rejects invalid item_type
  const pinoyFavPayload = {
    id: 'laplap-2026',
    titre: 'Laplap',
    poster: 'https://streamwall.behoririka.mg/uploads/laplap.jpg',
    qualite: '★ 9.0',
    langue: 'PH',
    item_type: 'pinoy',
    saison: null,
    genre: 'Drame',
    annee: 2026,
  };
  const favPinoyRes = await fetch(`${baseUrl}/api/favorites/toggle`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${memberAuth.token}`,
    },
    body: JSON.stringify({ item: pinoyFavPayload }),
  });
  assert.equal(favPinoyRes.status, 200);
  const favPinoyJson = (await favPinoyRes.json()) as {
    saved: boolean;
    favorites: Array<{ id: string; item_type: string }>;
  };
  assert.equal(favPinoyJson.saved, true);
  assert.ok(
    favPinoyJson.favorites.some((f) => f.item_type === 'pinoy' && f.id === 'laplap-2026')
  );

  const memberAfterPinoyFav = await fetch(`${baseUrl}/api/member`, {
    headers: { Authorization: `Bearer ${memberAuth.token}` },
  });
  assert.equal(memberAfterPinoyFav.status, 200);
  const memberPinoyJson = (await memberAfterPinoyFav.json()) as {
    favorites: Array<{ id: string; item_type: string }>;
  };
  assert.ok(
    memberPinoyJson.favorites.some((f) => f.item_type === 'pinoy' && f.id === 'laplap-2026')
  );

  const unfavPinoyRes = await fetch(`${baseUrl}/api/favorites/toggle`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${memberAuth.token}`,
    },
    body: JSON.stringify({ item: pinoyFavPayload }),
  });
  assert.equal(unfavPinoyRes.status, 200);
  const unfavPinoyJson = (await unfavPinoyRes.json()) as {
    saved: boolean;
    favorites: Array<{ id: string; item_type: string }>;
  };
  assert.equal(unfavPinoyJson.saved, false);
  assert.equal(
    unfavPinoyJson.favorites.some((f) => f.item_type === 'pinoy' && f.id === 'laplap-2026'),
    false
  );

  const favCustomRes = await fetch(`${baseUrl}/api/favorites/toggle`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${memberAuth.token}`,
    },
    body: JSON.stringify({
      item: {
        id: 77,
        slug: 'tokyo-drift',
        titre: 'Tokyo Drift',
        item_type: 'custom:asian',
      },
    }),
  });
  assert.equal(favCustomRes.status, 200);
  const favCustomJson = (await favCustomRes.json()) as {
    saved: boolean;
    favorites: Array<{ item_type: string }>;
  };
  assert.equal(favCustomJson.saved, true);
  assert.ok(favCustomJson.favorites.some((f) => f.item_type === 'custom:asian'));

  const badFavRes = await fetch(`${baseUrl}/api/favorites/toggle`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${memberAuth.token}`,
    },
    body: JSON.stringify({
      item: {
        id: 1,
        slug: 'bad',
        titre: 'Bad',
        item_type: 'javascript:evil',
      },
    }),
  });
  assert.equal(badFavRes.status, 400);

  // 4. Touch presence for member + guest, then inspect /api/admin/overview activeStats & online flag
  await Promise.all([
    fetch(`${baseUrl}/api/analytics/collect`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${memberAuth.token}`,
      },
      body: JSON.stringify({
        visitorId: 'vis-member-active',
        sessionId: 'sess-member-active',
        path: '/pinoy',
      }),
    }),
    fetch(`${baseUrl}/api/analytics/collect`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        visitorId: 'vis-guest-active',
        sessionId: 'sess-guest-active',
        path: '/catalogue',
      }),
    }),
  ]);

  const overviewRes = await fetch(`${baseUrl}/api/admin/overview`, {
    headers: { Authorization: `Bearer ${adminAuth.token}` },
  });
  assert.equal(overviewRes.status, 200);
  const overviewJson = (await overviewRes.json()) as {
    activeStats: { activeMembers: number; activeGuests: number };
    users: Array<{ id: string; online?: boolean }>;
  };
  assert.ok(overviewJson.activeStats.activeMembers >= 1);
  assert.ok(overviewJson.activeStats.activeGuests >= 1);
  const activeMemberRow = overviewJson.users.find((u) => u.id === memberAuth.user.id);
  assert.equal(activeMemberRow?.online, true);

  // 5. Email template colors & custom sanitized HTML save & reset
  const mailPutRes = await fetch(`${baseUrl}/api/admin/mail/templates/signup_welcome`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminAuth.token}`,
    },
    body: JSON.stringify({
      bgColor: '#111827',
      cardBgColor: '#1F2937',
      textColor: '#F3F4F6',
      accentColor: '#E11D48',
      useCustomHtml: true,
      customHtml: '<section><script>alert(1)</script><p>Bienvenue {{userName}}</p></section>',
    }),
  });
  assert.equal(mailPutRes.status, 200);
  const mailPutJson = (await mailPutRes.json()) as {
    template: {
      bgColor: string;
      cardBgColor: string;
      textColor: string;
      accentColor: string;
      useCustomHtml: boolean;
      customHtml: string;
    };
  };
  assert.equal(mailPutJson.template.bgColor, '#111827');
  assert.equal(mailPutJson.template.cardBgColor, '#1f2937');
  assert.equal(mailPutJson.template.textColor, '#f3f4f6');
  assert.equal(mailPutJson.template.accentColor, '#e11d48');
  assert.equal(mailPutJson.template.useCustomHtml, true);
  assert.equal(/<script/i.test(mailPutJson.template.customHtml), false);
  assert.ok(mailPutJson.template.customHtml.includes('Bienvenue {{userName}}'));

  const mailResetRes = await fetch(`${baseUrl}/api/admin/mail/templates/signup_welcome/reset`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminAuth.token}` },
  });
  assert.equal(mailResetRes.status, 200);

  // 6. Admin custom modules includes pre-seeded pinoy; deleting pinoy disables /api/pinoy/list, re-creating restores it
  const modulesRes = await fetch(`${baseUrl}/api/admin/custom-modules`, {
    headers: { Authorization: `Bearer ${adminAuth.token}` },
  });
  assert.equal(modulesRes.status, 200);
  const modulesJson = (await modulesRes.json()) as {
    modules: Array<{ id: string; slug: string }>;
  };
  assert.ok(modulesJson.modules.some((m) => m.slug === 'pinoy'));

  const deletePinoyRes = await fetch(`${baseUrl}/api/admin/custom-modules/pinoy`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${adminAuth.token}` },
  });
  assert.equal(deletePinoyRes.status, 200);

  const disabledPinoyList = await fetch(`${baseUrl}/api/pinoy/list`);
  assert.equal(disabledPinoyList.status, 404);

  // Restore Pinoy cleanly
  const restorePinoyRes = await fetch(`${baseUrl}/api/admin/custom-modules`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminAuth.token}`,
    },
    body: JSON.stringify({
      slug: 'pinoy',
      name: 'Pinoy',
      enabled: true,
      endpoints: {
        apiUrl: 'https://streamwall.behoririka.mg/pinoy_api.php',
        mediaBaseUrl: 'https://streamwall.behoririka.mg/',
      },
      player: {
        playerUrlTemplate: 'https://streamwall.behoririka.mg/pinoy/{id}',
        useSameOriginProxy: true,
        downloadProOnly: true,
      },
      syncMenu: true,
      showDesktop: true,
      showMobile: true,
      showFooter: true,
    }),
  });
  assert.equal(restorePinoyRes.status, 200);
});

test('/api/home fetches /api/last_serie.php?short=asc, slices 36 items to 18, and maps titre_full, id, dernier_episode, total_episodes, langue', async () => {
  const adminLogin = await fetch(`${baseUrl}/api/auth/demo-login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'admin' }),
  });
  const adminAuth = (await adminLogin.json()) as { token: string };

  const settingsRes = await fetch(`${baseUrl}/api/admin/settings`, {
    headers: { Authorization: `Bearer ${adminAuth.token}` },
  });
  const settingsJson = (await settingsRes.json()) as { origin: string };
  const originalOrigin = settingsJson.origin || 'https://streamwall.behoririka.mg';

  const setOriginRes = await fetch(`${baseUrl}/api/admin/settings/origin`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminAuth.token}`,
    },
    body: JSON.stringify({ origin: 'https://lastserie.example.com' }),
  });
  assert.equal(setOriginRes.status, 200);

  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const target =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (target === 'https://lastserie.example.com/api/last_serie.php?short=asc') {
      const mockItems = Array.from({ length: 36 }, (_, idx) => ({
        id: idx === 0 ? 7499 : 8000 + idx,
        titre: idx === 0 ? 'Sur le fil' : `Série Test ${idx + 1}`,
        serie_id: idx === 0 ? 7499 : 8000 + idx,
        titre_full: idx === 0 ? 'Sur le fil - Saison 1' : `Série Test ${idx + 1} - Saison 2`,
        saison: idx === 0 ? 1 : 2,
        dernier_episode: idx === 0 ? 12 : idx + 1,
        total_episodes: idx === 0 ? 12 : 24,
        poster: 'https://image.tmdb.org/t/p/w500/fFiDEccvC23OohMz84X11AeFRV8.jpg',
        langue: idx % 2 === 0 ? 'VF' : 'VOSTFR',
        qualite: 'HD',
        genre: 'Drame',
        annee: 2026,
      }));
      return new Response(
        JSON.stringify({ status: 'success', page: 1, limit: 36, total: 36, count: 36, items: mockItems }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (target.startsWith('https://lastserie.example.com/api/')) {
      return new Response(JSON.stringify({ items: [], data: [], pages: 1, total: 0 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return realFetch(input, init);
  }) as typeof fetch;

  try {
    const homeRes = await realFetch(`${baseUrl}/api/home`);
    assert.equal(homeRes.status, 200);
    const homeJson = (await homeRes.json()) as {
      lastSeries: Array<{
        id: string;
        titre: string;
        item_type: string;
        dernier_episode: number | null;
        total_episodes: number | null;
        langue: string | null;
      }>;
    };
    assert.equal(homeJson.lastSeries.length, 18);
    assert.equal(homeJson.lastSeries[0]?.id, '7499');
    assert.equal(homeJson.lastSeries[0]?.titre, 'Sur le fil - Saison 1');
    assert.equal(homeJson.lastSeries[0]?.item_type, 'serie');
    assert.equal(homeJson.lastSeries[0]?.dernier_episode, 12);
    assert.equal(homeJson.lastSeries[0]?.total_episodes, 12);
    assert.equal(homeJson.lastSeries[0]?.langue, 'VF');
    assert.equal(homeJson.lastSeries[1]?.langue, 'VOSTFR');
  } finally {
    globalThis.fetch = realFetch;
    await realFetch(`${baseUrl}/api/admin/settings/origin`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminAuth.token}`,
      },
      body: JSON.stringify({ origin: originalOrigin }),
    });
  }
});

test('film download links require Pro/Admin, mask Bearer key in admin settings, validate URLs, and test endpoint works', async () => {
  const [adminLogin, memberLogin] = await Promise.all([
    fetch(`${baseUrl}/api/auth/demo-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'admin' }),
    }),
    fetch(`${baseUrl}/api/auth/demo-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'member' }),
    }),
  ]);
  const adminAuth = (await adminLogin.json()) as { token: string };
  const memberAuth = (await memberLogin.json()) as { token: string };

  const settingsRes = await fetch(`${baseUrl}/api/admin/settings`, {
    headers: { Authorization: `Bearer ${adminAuth.token}` },
  });
  const settingsJson = (await settingsRes.json()) as {
    origin: string;
    filmDownload?: { apiUrl: string; message: string };
  };
  const originalOrigin = settingsJson.origin || 'https://streamwall.behoririka.mg';
  const originalDlUrl =
    settingsJson.filmDownload?.apiUrl ?? 'https://streamwall.behoririka.mg/api/api_f.php';
  const originalDlMsg =
    settingsJson.filmDownload?.message ??
    'Le téléchargement direct est réservé aux membres Pro et aux administrateurs.';

  // Non-admin blocked from updating or testing film download settings
  const memberPutRes = await fetch(`${baseUrl}/api/admin/settings/film-download`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${memberAuth.token}`,
    },
    body: JSON.stringify({ apiUrl: 'https://downloads.example.com/api_f.php' }),
  });
  assert.equal(memberPutRes.status, 403);

  const memberTestRes = await fetch(`${baseUrl}/api/admin/settings/film-download/test`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${memberAuth.token}`,
    },
    body: JSON.stringify({ filmId: 12345 }),
  });
  assert.equal(memberTestRes.status, 403);

  // SSRF URL rejected
  const ssrfRes = await fetch(`${baseUrl}/api/admin/settings/film-download`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminAuth.token}`,
    },
    body: JSON.stringify({ apiUrl: 'http://127.0.0.1/api_f.php' }),
  });
  assert.equal(ssrfRes.status, 400);

  // Set isolated origin + download settings with secret token
  await fetch(`${baseUrl}/api/admin/settings/origin`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminAuth.token}`,
    },
    body: JSON.stringify({ origin: 'https://dlfilm.example.com' }),
  });

  const testSecret = 'superSecretDownloadToken9876';
  const saveDlRes = await fetch(`${baseUrl}/api/admin/settings/film-download`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminAuth.token}`,
    },
    body: JSON.stringify({
      apiUrl: 'https://downloads.example.com/api_f.php',
      apiKey: testSecret,
      message: 'Passez en Pro pour débloquer les téléchargements directs.',
    }),
  });
  assert.equal(saveDlRes.status, 200);
  const saveDlJson = (await saveDlRes.json()) as {
    filmDownload: { apiUrl: string; apiKeyConfigured: boolean; apiKeyMask: string; message: string };
  };
  assert.equal(saveDlJson.filmDownload.apiUrl, 'https://downloads.example.com/api_f.php');
  assert.equal(saveDlJson.filmDownload.apiKeyConfigured, true);
  assert.equal(saveDlJson.filmDownload.apiKeyMask, 'supe••••9876');
  assert.equal(JSON.stringify(saveDlJson).includes(testSecret), false);

  // Admin settings GET also never leaks the raw secret
  const adminGetRes = await fetch(`${baseUrl}/api/admin/settings`, {
    headers: { Authorization: `Bearer ${adminAuth.token}` },
  });
  const adminGetJson = (await adminGetRes.json()) as {
    filmDownload?: { apiKeyConfigured: boolean; apiKeyMask: string };
  };
  assert.equal(adminGetJson.filmDownload?.apiKeyConfigured, true);
  assert.equal(adminGetJson.filmDownload?.apiKeyMask, 'supe••••9876');
  assert.equal(JSON.stringify(adminGetJson).includes(testSecret), false);

  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const target =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;

    if (target === 'https://downloads.example.com/api_f.php') {
      const headers = new Headers(init?.headers);
      if (headers.get('Authorization') !== `Bearer ${testSecret}`) {
        return new Response(JSON.stringify({ success: false, error: 'Invalid token' }), {
          status: 403,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      const parsedBody = JSON.parse(String(init?.body ?? '{}')) as { film_id?: number };
      if (parsedBody.film_id === 99999) {
        return new Response(
          JSON.stringify({
            success: true,
            film_id: 99999,
            count: 0,
            downloads: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(
        JSON.stringify({
          success: true,
          film_id: parsedBody.film_id,
          count: 2,
          downloads: [
            {
              id: 77,
              url: 'https://cdn.example.com/film-12345-1080p.mp4',
              filename: 'Film.Test.1080p.mp4',
              quality: '1080p',
              release_name: 'Film.Test.2026.FRENCH.1080p',
              expires_at: 1893456000,
            },
            {
              id: 78,
              url: 'javascript:alert(99)',
              filename: 'Malicious',
              quality: 'HD',
              release_name: null,
              expires_at: null,
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (target.startsWith('https://dlfilm.example.com/api/')) {
      return new Response(
        JSON.stringify({
          item: {
            id: 12345,
            titre: 'Film Test DL',
            type: 'film',
            poster: 'https://image.tmdb.org/t/p/w500/test.jpg',
            genre: 'Action',
            annee: 2026,
            qualite: 'HD',
            langue: 'VF',
            players: [],
          },
          items: [],
          related: [],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    return realFetch(input, init);
  }) as typeof fetch;

  try {
    // 1. Admin test endpoint returns protected sample without leaking raw url
    const testRes = await realFetch(`${baseUrl}/api/admin/settings/film-download/test`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminAuth.token}`,
      },
      body: JSON.stringify({ filmId: 12345 }),
    });
    assert.equal(testRes.status, 200);
    const testJson = (await testRes.json()) as {
      ok: boolean;
      count: number;
      sample: { filename: string; quality: string; protectToken: string } | null;
    };
    assert.equal(testJson.ok, true);
    assert.equal(testJson.count, 1);
    assert.equal(testJson.sample?.filename, 'Film.Test.1080p.mp4');
    assert.equal(testJson.sample?.quality, '1080p');
    assert.ok(testJson.sample?.protectToken);
    assert.equal(JSON.stringify(testJson).includes('https://cdn.example.com/film-12345-1080p.mp4'), false);

    // 2. Guest hitting /api/details/film/12345 gets downloadLocked=true, empty downloads, sanitized lockedDownloads, and no-cache headers
    const guestDetailRes = await realFetch(`${baseUrl}/api/details/film/12345`);
    assert.equal(guestDetailRes.status, 200);
    assert.equal(guestDetailRes.headers.get('cache-control'), 'private, no-cache');
    const guestDetailText = await guestDetailRes.text();
    assert.equal(guestDetailText.includes('https://cdn.example.com/film-12345-1080p.mp4'), false);
    assert.equal(guestDetailText.includes('Film.Test.2026.FRENCH.1080p'), false);
    const guestDetail = JSON.parse(guestDetailText) as {
      downloads?: unknown[];
      lockedDownloads?: Array<{
        id: number;
        filename: string;
        quality: string;
        protectToken?: unknown;
        url?: unknown;
      }>;
      downloadCount?: number;
      downloadLocked?: boolean;
      downloadMessage?: string;
    };
    assert.equal(guestDetail.downloadLocked, true);
    assert.equal(guestDetail.downloadCount, 1);
    assert.equal(guestDetail.downloads?.length, 0);
    assert.equal(guestDetail.lockedDownloads?.length, 1);
    assert.equal(guestDetail.lockedDownloads?.[0]?.filename, 'Film.Test.1080p.mp4');
    assert.equal(guestDetail.lockedDownloads?.[0]?.quality, '1080p');
    assert.equal(guestDetail.lockedDownloads?.[0]?.protectToken, undefined);
    assert.equal(guestDetail.lockedDownloads?.[0]?.url, undefined);
    assert.equal(
      guestDetail.downloadMessage,
      'Passez en Pro pour débloquer les téléchargements directs.'
    );

    // 2b. Guest hitting /api/details/film/99999 (no download links) omits downloadLocked & lockedDownloads
    const noDlGuestRes = await realFetch(`${baseUrl}/api/details/film/99999`);
    assert.equal(noDlGuestRes.status, 200);
    const noDlGuestJson = (await noDlGuestRes.json()) as {
      downloadLocked?: boolean;
      downloads?: unknown[];
      lockedDownloads?: unknown[];
    };
    assert.equal(noDlGuestJson.downloadLocked, undefined);
    assert.equal(noDlGuestJson.downloads, undefined);
    assert.equal(noDlGuestJson.lockedDownloads, undefined);

    // 3. Free member also gets downloadLocked=true, sanitized lockedDownloads, and no leaked URLs/tokens
    const memberDetailRes = await realFetch(`${baseUrl}/api/details/film/12345`, {
      headers: { Authorization: `Bearer ${memberAuth.token}` },
    });
    assert.equal(memberDetailRes.status, 200);
    const memberDetailText = await memberDetailRes.text();
    assert.equal(memberDetailText.includes('https://cdn.example.com/film-12345-1080p.mp4'), false);
    const memberDetail = JSON.parse(memberDetailText) as {
      downloads?: unknown[];
      lockedDownloads?: Array<{ filename: string; quality: string; protectToken?: unknown; url?: unknown }>;
      downloadLocked?: boolean;
    };
    assert.equal(memberDetail.downloadLocked, true);
    assert.equal(memberDetail.downloads?.length, 0);
    assert.equal(memberDetail.lockedDownloads?.length, 1);
    assert.equal(memberDetail.lockedDownloads?.[0]?.filename, 'Film.Test.1080p.mp4');
    assert.equal(memberDetail.lockedDownloads?.[0]?.protectToken, undefined);
    assert.equal(memberDetail.lockedDownloads?.[0]?.url, undefined);

    // 4. Admin gets unlocked list containing ONLY id, filename, quality, protectToken (no raw url/release_name/expires_at)
    const adminDetailRes = await realFetch(`${baseUrl}/api/details/film/12345`, {
      headers: { Authorization: `Bearer ${adminAuth.token}` },
    });
    assert.equal(adminDetailRes.status, 200);
    const adminDetailText = await adminDetailRes.text();
    assert.equal(adminDetailText.includes('https://cdn.example.com/film-12345-1080p.mp4'), false);
    assert.equal(adminDetailText.includes('Film.Test.2026.FRENCH.1080p'), false);
    const adminDetail = JSON.parse(adminDetailText) as {
      downloads?: Array<{ id: number; filename: string; quality: string; protectToken: string }>;
      lockedDownloads?: unknown[];
      downloadCount?: number;
      downloadLocked?: boolean;
    };
    assert.equal(adminDetail.downloadLocked, false);
    assert.equal(adminDetail.lockedDownloads, undefined);
    assert.equal(adminDetail.downloadCount, 1);
    assert.equal(adminDetail.downloads?.length, 1);
    assert.equal(adminDetail.downloads?.[0]?.filename, 'Film.Test.1080p.mp4');
    assert.equal(adminDetail.downloads?.[0]?.quality, '1080p');
    const protectToken = adminDetail.downloads?.[0]?.protectToken ?? '';
    assert.ok(protectToken.length > 20);

    // 5. /api/linprotect/inspect blocks guests (401) & free members (403)
    const guestInspect = await realFetch(
      `${baseUrl}/api/linprotect/inspect?token=${encodeURIComponent(protectToken)}`
    );
    assert.equal(guestInspect.status, 401);
    const memberInspect = await realFetch(
      `${baseUrl}/api/linprotect/inspect?token=${encodeURIComponent(protectToken)}`,
      { headers: { Authorization: `Bearer ${memberAuth.token}` } }
    );
    assert.equal(memberInspect.status, 403);

    // 6. Admin inspects encrypted link -> gets filename, quality & CAPTCHA challenge (still no url!)
    const adminInspect = await realFetch(
      `${baseUrl}/api/linprotect/inspect?token=${encodeURIComponent(protectToken)}`,
      { headers: { Authorization: `Bearer ${adminAuth.token}` } }
    );
    assert.equal(adminInspect.status, 200);
    const inspectText = await adminInspect.text();
    assert.equal(inspectText.includes('https://cdn.example.com/film-12345-1080p.mp4'), false);
    const inspectJson = JSON.parse(inspectText) as {
      ok: boolean;
      filename: string;
      quality: string;
      challenge: { captchaToken: string; svgDataUri: string };
    };
    assert.equal(inspectJson.ok, true);
    assert.equal(inspectJson.filename, 'Film.Test.1080p.mp4');
    assert.equal(inspectJson.quality, '1080p');
    assert.ok(inspectJson.challenge.captchaToken);

    // 7. Unlock rejects unchecked humanChecked & wrong CAPTCHA, returning fresh challenge; succeeds on valid answer
    const noCheckRes = await realFetch(`${baseUrl}/api/linprotect/unlock`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminAuth.token}`,
      },
      body: JSON.stringify({
        token: protectToken,
        captchaToken: inspectJson.challenge.captchaToken,
        captchaAnswer: 'WRONG',
        humanChecked: false,
      }),
    });
    assert.equal(noCheckRes.status, 400);
    const noCheckJson = (await noCheckRes.json()) as {
      challenge: { captchaToken: string };
    };
    assert.ok(noCheckJson.challenge?.captchaToken);

    const wrongCaptchaRes = await realFetch(`${baseUrl}/api/linprotect/unlock`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminAuth.token}`,
      },
      body: JSON.stringify({
        token: protectToken,
        captchaToken: noCheckJson.challenge.captchaToken,
        captchaAnswer: 'ZZZZZ',
        humanChecked: true,
      }),
    });
    assert.equal(wrongCaptchaRes.status, 400);
    const wrongJson = (await wrongCaptchaRes.json()) as {
      challenge: { captchaToken: string };
    };
    const validAnswer = peekCaptchaAnswerForTest(wrongJson.challenge.captchaToken);
    assert.ok(validAnswer);

    const unlockRes = await realFetch(`${baseUrl}/api/linprotect/unlock`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminAuth.token}`,
      },
      body: JSON.stringify({
        token: protectToken,
        captchaToken: wrongJson.challenge.captchaToken,
        captchaAnswer: validAnswer,
        humanChecked: true,
      }),
    });
    assert.equal(unlockRes.status, 200);
    const unlockJson = (await unlockRes.json()) as {
      ok: boolean;
      url: string;
      filename: string;
      quality: string;
    };
    assert.equal(unlockJson.ok, true);
    assert.equal(unlockJson.url, 'https://cdn.example.com/film-12345-1080p.mp4');
    assert.equal(unlockJson.filename, 'Film.Test.1080p.mp4');
    assert.equal(unlockJson.quality, '1080p');

    // 8. Admin enables filmDownloadsEnabled on the free plan -> free member unlocks details & LinProtect
    const billingRes = await realFetch(`${baseUrl}/api/admin/billing`, {
      headers: { Authorization: `Bearer ${adminAuth.token}` },
    });
    assert.equal(billingRes.status, 200);
    const billingJson = (await billingRes.json()) as {
      plans: Array<{
        id: string;
        tier: string;
        name: string;
        description: string;
        price: number;
        currency: string;
        billingCycle: string;
        durationDays: number;
        autoRenew: boolean;
        active: boolean;
        features: string[];
        players: { film: string; serie: string };
        filmDownloadsEnabled?: boolean;
      }>;
    };
    const freePlan = billingJson.plans.find((p) => p.id === 'free' || p.tier === 'free');
    assert.ok(freePlan);

    try {
      const enableFreeDlRes = await realFetch(`${baseUrl}/api/admin/billing/plans`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminAuth.token}`,
        },
        body: JSON.stringify({
          ...freePlan,
          filmDownloadsEnabled: true,
        }),
      });
      assert.equal(enableFreeDlRes.status, 200);

      // /api/billing/plans also serves fresh private no-cache headers after admin update
      const publicPlansRes = await realFetch(`${baseUrl}/api/billing/plans`);
      assert.equal(publicPlansRes.status, 200);
      assert.equal(publicPlansRes.headers.get('cache-control'), 'private, no-cache');

      // Guest still stays locked even when free plan allows downloads
      const guestStillLockedRes = await realFetch(`${baseUrl}/api/details/film/12345`);
      const guestStillLocked = (await guestStillLockedRes.json()) as {
        downloadLocked?: boolean;
        downloads?: unknown[];
      };
      assert.equal(guestStillLocked.downloadLocked, true);
      assert.equal(guestStillLocked.downloads?.length, 0);

      // Free member now gets unlocked downloads + 200 on LinProtect inspect/unlock
      const freeUnlockedRes = await realFetch(`${baseUrl}/api/details/film/12345`, {
        headers: { Authorization: `Bearer ${memberAuth.token}` },
      });
      assert.equal(freeUnlockedRes.status, 200);
      const freeUnlocked = (await freeUnlockedRes.json()) as {
        downloadLocked?: boolean;
        downloads?: Array<{ protectToken: string }>;
      };
      assert.equal(freeUnlocked.downloadLocked, false);
      assert.equal(freeUnlocked.downloads?.length, 1);
      const memberToken = freeUnlocked.downloads?.[0]?.protectToken ?? '';
      assert.ok(memberToken.length > 20);

      const freeInspectRes = await realFetch(
        `${baseUrl}/api/linprotect/inspect?token=${encodeURIComponent(memberToken)}`,
        { headers: { Authorization: `Bearer ${memberAuth.token}` } }
      );
      assert.equal(freeInspectRes.status, 200);
      const freeInspectJson = (await freeInspectRes.json()) as {
        challenge: { captchaToken: string };
      };
      const freeAnswer = peekCaptchaAnswerForTest(freeInspectJson.challenge.captchaToken);
      assert.ok(freeAnswer);

      const freeUnlockRes = await realFetch(`${baseUrl}/api/linprotect/unlock`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${memberAuth.token}`,
        },
        body: JSON.stringify({
          token: memberToken,
          captchaToken: freeInspectJson.challenge.captchaToken,
          captchaAnswer: freeAnswer,
          humanChecked: true,
        }),
      });
      assert.equal(freeUnlockRes.status, 200);
    } finally {
      // Restore free plan default (filmDownloadsEnabled: false) and verify member is locked again
      await realFetch(`${baseUrl}/api/admin/billing/plans`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminAuth.token}`,
        },
        body: JSON.stringify({
          ...freePlan,
          filmDownloadsEnabled: false,
        }),
      });
      const restoredMemberDetailRes = await realFetch(`${baseUrl}/api/details/film/12345`, {
        headers: { Authorization: `Bearer ${memberAuth.token}` },
      });
      const restoredMemberDetail = (await restoredMemberDetailRes.json()) as {
        downloadLocked?: boolean;
      };
      assert.equal(restoredMemberDetail.downloadLocked, true);
    }
  } finally {
    globalThis.fetch = realFetch;
    await realFetch(`${baseUrl}/api/admin/settings/origin`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminAuth.token}`,
      },
      body: JSON.stringify({ origin: originalOrigin }),
    });
    await realFetch(`${baseUrl}/api/admin/settings/film-download`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminAuth.token}`,
      },
      body: JSON.stringify({
        apiUrl: originalDlUrl,
        message: originalDlMsg,
        clearApiKey: true,
      }),
    });
  }
});

test('Play Report records watch button events locally via /api/player/open and /api/analytics/play and requires admin to read', async () => {
  const adminRes = await fetch(`${baseUrl}/api/auth/demo-login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'admin' }),
  });
  const adminAuth = (await adminRes.json()) as { token: string };

  const memberRes = await fetch(`${baseUrl}/api/auth/demo-login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'member' }),
  });
  const memberAuth = (await memberRes.json()) as { token: string };

  // 1. /api/admin/analytics/plays blocks guest (403) and non-admin member (403)
  const guestPlaysRes = await fetch(`${baseUrl}/api/admin/analytics/plays?period=7d`);
  assert.equal(guestPlaysRes.status, 403);
  const memberPlaysRes = await fetch(`${baseUrl}/api/admin/analytics/plays?period=7d`, {
    headers: { Authorization: `Bearer ${memberAuth.token}` },
  });
  assert.equal(memberPlaysRes.status, 403);

  const browserHeaders = {
    'Content-Type': 'application/json',
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/126.0.0.0 Safari/537.36',
  };

  // 2. Launching player via /api/player/open records series + movie plays in local SQLite
  const openSerieRes = await fetch(`${baseUrl}/api/player/open`, {
    method: 'POST',
    headers: browserHeaders,
    body: JSON.stringify({
      item: {
        id: '9001',
        titre: 'Broadchurch Play Test',
        poster: 'https://image.tmdb.org/t/p/w500/broadchurch.jpg',
        qualite: 'HD',
        langue: 'VF',
        item_type: 'serie',
        saison: 1,
        genre: 'Drame',
        annee: 2013,
      },
      tmdb: '46601',
      season: 1,
      episode: 1,
    }),
  });
  assert.equal(openSerieRes.status, 200);

  const openFilmRes = await fetch(`${baseUrl}/api/player/open`, {
    method: 'POST',
    headers: browserHeaders,
    body: JSON.stringify({
      item: {
        id: '9002',
        titre: 'Guarding Stars Play Test',
        poster: 'https://image.tmdb.org/t/p/w500/guarding.jpg',
        qualite: 'HD',
        langue: 'VF',
        item_type: 'film',
        saison: null,
        genre: 'Action',
        annee: 2026,
      },
      tmdb: '123456',
      season: 1,
      episode: 1,
    }),
  });
  assert.equal(openFilmRes.status, 200);

  // 3. Direct watch button event via /api/analytics/play records Pinoy/custom plays and rejects invalid payload
  const badPlayRes = await fetch(`${baseUrl}/api/analytics/play`, {
    method: 'POST',
    headers: browserHeaders,
    body: JSON.stringify({ itemType: 'invalid', itemId: '1', title: 'Bad' }),
  });
  assert.equal(badPlayRes.status, 400);

  const pinoyPlayRes = await fetch(`${baseUrl}/api/analytics/play`, {
    method: 'POST',
    headers: browserHeaders,
    body: JSON.stringify({
      itemType: 'pinoy',
      itemId: '88',
      slug: 'pinoy-play-test',
      title: 'Pinoy Watch Test',
      poster: 'https://streamwall.behoririka.mg/uploads/pinoy/posters/test.jpg',
    }),
  });
  assert.equal(pinoyPlayRes.status, 200);

  // 4. Admin Play Report endpoint returns chart timeline + ranked series & movies
  const reportRes = await fetch(`${baseUrl}/api/admin/analytics/plays?period=7d`, {
    headers: { Authorization: `Bearer ${adminAuth.token}` },
  });
  assert.equal(reportRes.status, 200);
  const report = (await reportRes.json()) as {
    totalPlays: number;
    moviePlays: number;
    seriesPlays: number;
    timeline: Array<{ bucket: string; label: string; plays: number }>;
    mostPlayedSeries: Array<{ itemId: string; title: string; plays: number; path: string }>;
    mostPlayedMovies: Array<{ itemId: string; title: string; plays: number; path: string }>;
  };

  assert.equal(report.timeline.length, 7);
  assert.ok(report.totalPlays >= 3);
  assert.ok(report.seriesPlays >= 1);
  assert.ok(report.moviePlays >= 2);
  assert.ok(
    report.mostPlayedSeries.some(
      (s) => s.itemId === '9001' && s.title === 'Broadchurch Play Test' && s.plays >= 1 && s.path === '/serie/9001'
    )
  );
  assert.ok(
    report.mostPlayedMovies.some(
      (m) => m.itemId === '9002' && m.title === 'Guarding Stars Play Test' && m.plays >= 1 && m.path === '/film/9002'
    )
  );
  assert.ok(
    report.mostPlayedMovies.some(
      (m) => m.title === 'Pinoy Watch Test' && m.plays >= 1 && m.path === '/pinoy/pinoy-play-test'
    )
  );
});

test('Realtime En ligne maintenant tracks IP, city, and member vs visitor status without double-counting and requires admin', async () => {
  const adminRes = await fetch(`${baseUrl}/api/auth/demo-login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'admin' }),
  });
  const adminAuth = (await adminRes.json()) as { token: string; user: { id: string; username: string } };

  const memberRes = await fetch(`${baseUrl}/api/auth/demo-login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'member' }),
  });
  const memberAuth = (await memberRes.json()) as { token: string; user: { id: string; username: string } };

  // 1. /api/admin/analytics/realtime blocks guests and non-admin members
  const guestRtRes = await fetch(`${baseUrl}/api/admin/analytics/realtime`);
  assert.equal(guestRtRes.status, 403);
  const memberRtRes = await fetch(`${baseUrl}/api/admin/analytics/realtime`, {
    headers: { Authorization: `Bearer ${memberAuth.token}` },
  });
  assert.equal(memberRtRes.status, 403);

  // 2. Guest heartbeat with IP + timezone + browser UA
  const guestSessionId = 's_live_guest_unique_1';
  const hbGuestRes = await fetch(`${baseUrl}/api/presence/heartbeat`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-forwarded-for': '203.0.113.45',
      'cf-ipcountry': 'FR',
      'cf-ipcity': 'Lyon',
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/126.0.0.0 Safari/537.36',
    },
    body: JSON.stringify({
      sessionId: guestSessionId,
      path: '/catalogue',
      title: 'Catalogue — StreamWall',
    }),
  });
  assert.equal(hbGuestRes.status, 200);

  // 3. Authenticated member collect + heartbeat on same browser sessionId (must NOT double-count as guest + member)
  const memberSessionId = 's_live_member_unique_1';
  const collectMemberRes = await fetch(`${baseUrl}/api/analytics/collect`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${memberAuth.token}`,
      'x-forwarded-for': '198.51.100.88',
      'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Safari/604.1',
    },
    body: JSON.stringify({
      visitorId: 'v_live_member_1',
      sessionId: memberSessionId,
      path: '/film/24433',
      title: 'The Social Reckoning',
      timezone: 'Indian/Antananarivo',
    }),
  });
  assert.equal(collectMemberRes.status, 200);

  const hbMemberRes = await fetch(`${baseUrl}/api/presence/heartbeat`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${memberAuth.token}`,
      'x-forwarded-for': '198.51.100.88',
      'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Safari/604.1',
    },
    body: JSON.stringify({
      sessionId: memberSessionId,
      path: '/film/24433',
      title: 'The Social Reckoning',
      timezone: 'Indian/Antananarivo',
    }),
  });
  assert.equal(hbMemberRes.status, 200);

  // 4. Admin fetches /api/admin/analytics/realtime and sees IP, city, visitorType, and deduped counts
  const adminRtRes = await fetch(`${baseUrl}/api/admin/analytics/realtime`, {
    headers: { Authorization: `Bearer ${adminAuth.token}` },
  });
  assert.equal(adminRtRes.status, 200);
  const rt = (await adminRtRes.json()) as {
    activeCount: number;
    memberCount: number;
    guestCount: number;
    visitors: Array<{
      sessionId: string;
      visitorType: 'member' | 'guest';
      userId?: string | null;
      username?: string | null;
      ip: string;
      city: string;
      geoSource?: string;
      currentPath: string;
    }>;
  };

  assert.equal(rt.activeCount, rt.memberCount + rt.guestCount);
  const guestEntry = rt.visitors.find((v) => v.sessionId === guestSessionId);
  assert.ok(guestEntry);
  assert.equal(guestEntry.visitorType, 'guest');
  assert.equal(guestEntry.ip, '203.0.113.45');
  assert.equal(guestEntry.city, 'Lyon');
  assert.equal(guestEntry.geoSource, 'cdn');
  assert.equal(guestEntry.currentPath, '/catalogue');

  const memberMatches = rt.visitors.filter((v) => v.userId === memberAuth.user.id);
  assert.equal(memberMatches.length, 1, 'Authenticated member must appear only once (no duplicate guest+member entries)');
  assert.equal(memberMatches[0]?.visitorType, 'member');
  assert.equal(memberMatches[0]?.username, memberAuth.user.username);
  assert.equal(memberMatches[0]?.ip, '198.51.100.88');
  assert.equal(memberMatches[0]?.city, 'Antananarivo');
  assert.equal(memberMatches[0]?.geoSource, 'timezone');
});

test('Pinoy module settings propagate live to /api/pinoy/* and /api/admin/home-sections curates up to 18 items for /api/home', async () => {
  const [adminLogin, memberLogin] = await Promise.all([
    fetch(`${baseUrl}/api/auth/demo-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'admin' }),
    }),
    fetch(`${baseUrl}/api/auth/demo-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'member' }),
    }),
  ]);
  const adminAuth = (await adminLogin.json()) as { token: string };
  const memberAuth = (await memberLogin.json()) as { token: string };

  // 1. Custom home sections endpoints require admin and enforce 18-item max
  const unauthHomeSec = await fetch(`${baseUrl}/api/admin/home-sections`);
  assert.equal(unauthHomeSec.status, 403);
  const memberHomeSec = await fetch(`${baseUrl}/api/admin/home-sections`, {
    headers: { Authorization: `Bearer ${memberAuth.token}` },
  });
  assert.equal(memberHomeSec.status, 403);

  const sampleCatalogueItem = (n: number) => ({
    id: String(3000 + n),
    titre: `Horreur Sélection ${n}`,
    poster: `https://image.tmdb.org/t/p/w300/horreur-${n}.jpg`,
    qualite: 'HD',
    langue: 'VF',
    item_type: n % 2 === 0 ? 'serie' : 'film',
    saison: null,
    genre: 'Horreur',
    annee: 2026,
  });

  const tooManyRes = await fetch(`${baseUrl}/api/admin/home-sections`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminAuth.token}`,
    },
    body: JSON.stringify({
      title: 'Top 19 Impossible',
      items: Array.from({ length: 19 }, (_, idx) => sampleCatalogueItem(idx + 1)),
    }),
  });
  assert.equal(tooManyRes.status, 400);

  const createSecRes = await fetch(`${baseUrl}/api/admin/home-sections`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminAuth.token}`,
    },
    body: JSON.stringify({
      title: 'Top 10 film horreur',
      description: 'Les meilleurs films et séries horreur sélectionnés',
      enabled: true,
      order: 10,
      items: Array.from({ length: 18 }, (_, idx) => sampleCatalogueItem(idx + 1)),
    }),
  });
  assert.equal(createSecRes.status, 200);
  const createdSec = (await createSecRes.json()) as {
    section: { id: string; title: string; items: unknown[] };
  };
  assert.equal(createdSec.section.items.length, 18);

  const homeWithCustomRes = await fetch(`${baseUrl}/api/home`);
  assert.equal(homeWithCustomRes.status, 200);
  const homeWithCustom = (await homeWithCustomRes.json()) as {
    customSections?: Array<{ id: string; title: string; description: string; items: unknown[] }>;
  };
  const foundOnHome = homeWithCustom.customSections?.find((s) => s.id === createdSec.section.id);
  assert.ok(foundOnHome);
  assert.equal(foundOnHome.title, 'Top 10 film horreur');
  assert.equal(foundOnHome.items.length, 18);

  // Clean up section
  const delSecRes = await fetch(
    `${baseUrl}/api/admin/home-sections/${encodeURIComponent(createdSec.section.id)}`,
    {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminAuth.token}` },
    }
  );
  assert.equal(delSecRes.status, 200);

  // 2. Pinoy module configuration changes propagate to /api/pinoy/facets, /list, /detail
  const modsRes = await fetch(`${baseUrl}/api/admin/custom-modules`, {
    headers: { Authorization: `Bearer ${adminAuth.token}` },
  });
  assert.equal(modsRes.status, 200);
  const modsJson = (await modsRes.json()) as { modules: Array<Record<string, unknown>> };
  const originalPinoy = modsJson.modules.find((m) => m.slug === 'pinoy');
  assert.ok(originalPinoy);

  const modSaveRes = await fetch(`${baseUrl}/api/admin/custom-modules`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminAuth.token}`,
    },
    body: JSON.stringify({
      ...originalPinoy,
      name: 'Pinoy VIP',
      badgeText: 'PH Exclusive',
      endpoints: {
        ...(originalPinoy.endpoints as Record<string, unknown>),
        apiUrl: 'https://example.com/pinoy_mod_prop.php',
        perPage: 12,
      },
      sections: {
        ...(originalPinoy.sections as Record<string, unknown>),
        catalogueTitle: 'Pinoy Cinema Custom',
        catalogueSubtitle: 'Description personnalisée depuis Module Pinoy',
        desktopGridCols: 4,
        detailShowGallerySection: true,
      },
      player: {
        ...(originalPinoy.player as Record<string, unknown>),
        playerUrlTemplate: 'https://cdn.example.com/pinoy/{id}',
        primaryPlayerLabel: 'Lecteur VIP',
        useSameOriginProxy: true,
        downloadProOnly: false,
      },
    }),
  });
  assert.equal(modSaveRes.status, 200);

  const realFetch = globalThis.fetch;
  let requestedListUrl = '';
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const target =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (target.startsWith('https://example.com/pinoy_mod_prop.php')) {
      if (target.includes('action=list')) requestedListUrl = target;
      return new Response(
        JSON.stringify({
          status: 'success',
          page: 1,
          total: 1,
          total_pages: 1,
          genres: [{ nom: 'Drame', total: 1 }],
          pays: [{ code: 'PH', total: 1 }],
          annees: { min: 2024, max: 2026 },
          items: [
            {
              id: 303,
              slug: 'custom-pinoy-title',
              titre: 'Custom Pinoy Title',
              annee: 2026,
              pays: 'PH',
              genres: ['Drame'],
              poster: 'uploads/pinoy/posters/custom.jpg',
            },
          ],
          film: {
            id: 303,
            slug: 'custom-pinoy-title',
            titre: 'Custom Pinoy Title',
            annee: 2026,
            pays: 'PH',
            genres: ['Drame'],
            poster: 'uploads/pinoy/posters/custom.jpg',
            galerie: ['uploads/pinoy/galerie/g1.jpg'],
          },
          players: {
            embed: [{ provider: 'Voe', url: 'https://voe.sx/e/custompinoy1', quality: 'HD' }],
            download: [],
          },
          similar: [],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return realFetch(input, init);
  }) as typeof fetch;

  try {
    const facetsRes = await realFetch(`${baseUrl}/api/pinoy/facets`);
    assert.equal(facetsRes.status, 200);
    const facetsJson = (await facetsRes.json()) as {
      module?: { sections: { catalogueTitle: string; catalogueSubtitle: string; desktopGridCols: number } };
    };
    assert.equal(facetsJson.module?.sections.catalogueTitle, 'Pinoy Cinema Custom');
    assert.equal(
      facetsJson.module?.sections.catalogueSubtitle,
      'Description personnalisée depuis Module Pinoy'
    );
    assert.equal(facetsJson.module?.sections.desktopGridCols, 4);

    const listRes = await realFetch(`${baseUrl}/api/pinoy/list`);
    assert.equal(listRes.status, 200);
    assert.ok(requestedListUrl.includes('per_page=12'));
    const listJson = (await listRes.json()) as {
      module?: { sections: { catalogueTitle: string } };
      items: Array<{ titre: string }>;
    };
    assert.equal(listJson.module?.sections.catalogueTitle, 'Pinoy Cinema Custom');
    assert.equal(listJson.items[0]?.titre, 'Custom Pinoy Title');

    const detailRes = await realFetch(`${baseUrl}/api/pinoy/detail/custom-pinoy-title`);
    assert.equal(detailRes.status, 200);
    const detailJson = (await detailRes.json()) as {
      module?: { sections: { detailShowGallerySection: boolean }; player: { downloadProOnly: boolean } };
      downloadLocked?: boolean;
      players: {
        embed: Array<{ provider: string; url: string }>;
        download: Array<{ url: string }>;
      };
    };
    assert.equal(detailJson.module?.sections.detailShowGallerySection, true);
    assert.equal(detailJson.module?.player.downloadProOnly, false);
    assert.equal(detailJson.players.embed[0]?.provider, 'Lecteur VIP');
    assert.equal(detailJson.players.embed[0]?.url, '/api/public/watch/pinoy/303/custom-pinoy-title');
    assert.equal(detailJson.downloadLocked, false);
    assert.equal(detailJson.players.download[0]?.url, 'https://voe.sx/custompinoy1/download');
  } finally {
    globalThis.fetch = realFetch;
    await realFetch(`${baseUrl}/api/admin/custom-modules`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminAuth.token}`,
      },
      body: JSON.stringify(originalPinoy),
    });
  }
});

test('Admin promo codes CRUD, public validation, and signup promo code verification work end-to-end', async () => {
  const { peekCaptchaAnswerForTest, resetRateLimitsForTest } = await import(
    '../src/server/security.ts'
  );
  resetRateLimitsForTest();
  const [adminLogin, memberLogin] = await Promise.all([
    fetch(`${baseUrl}/api/auth/demo-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'admin' }),
    }),
    fetch(`${baseUrl}/api/auth/demo-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'member' }),
    }),
  ]);
  const adminAuth = (await adminLogin.json()) as { token: string };
  const memberAuth = (await memberLogin.json()) as { token: string };

  // Non-admin cannot create promo codes
  const memberCreateRes = await fetch(`${baseUrl}/api/admin/billing/promo-codes`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${memberAuth.token}`,
    },
    body: JSON.stringify({ code: 'HACKPRO', planId: 'pro' }),
  });
  assert.equal(memberCreateRes.status, 403);

  // Admin creates promo code linked to pro
  const codeName = `PROMO${Date.now().toString().slice(-6)}`;
  const createRes = await fetch(`${baseUrl}/api/admin/billing/promo-codes`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminAuth.token}`,
    },
    body: JSON.stringify({
      code: codeName,
      planId: 'pro',
      durationDays: 21,
      maxUses: 1,
      active: true,
      description: 'Test promo',
    }),
  });
  assert.equal(createRes.status, 200);
  const createdJson = (await createRes.json()) as { promo: { id: string; code: string } };
  assert.equal(createdJson.promo.code, codeName);

  try {
    // Public validation succeeds for valid code and rejects invalid/expired code
    const validRes = await fetch(`${baseUrl}/api/billing/promo-codes/validate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: codeName.toLowerCase() }),
    });
    assert.equal(validRes.status, 200);
    const validJson = (await validRes.json()) as {
      valid: boolean;
      planName?: string;
      durationDays?: number;
    };
    assert.equal(validJson.valid, true);
    assert.equal(validJson.planName, 'Pro Mensuel');
    assert.equal(validJson.durationDays, 21);

    const invalidRes = await fetch(`${baseUrl}/api/billing/promo-codes/validate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 'EXPIREDORBAD' }),
    });
    assert.equal(invalidRes.status, 200);
    const invalidJson = (await invalidRes.json()) as { valid: boolean; message: string };
    assert.equal(invalidJson.valid, false);
    assert.equal(invalidJson.message, 'Code promo invalide ou a expiré');

    // Helper to get solved captcha
    const solveCap = async () => {
      const capRes = await fetch(`${baseUrl}/api/auth/captcha`);
      const cap = (await capRes.json()) as { captchaToken: string };
      return {
        captchaToken: cap.captchaToken,
        captchaAnswer: peekCaptchaAnswerForTest(cap.captchaToken)!,
      };
    };

    // Signup with invalid promo code is rejected with 400
    const badSignupRes = await fetch(`${baseUrl}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: `badpromo${Date.now().toString().slice(-5)}`,
        email: `badpromo-${Date.now()}@example.com`,
        password: 'Password123!',
        promoCode: 'INVALID999',
        ...(await solveCap()),
      }),
    });
    assert.equal(badSignupRes.status, 400);

    // Signup with valid promo code (local dev without SMTP) creates user with Pro activated
    const okEmail = `goodpromo-${Date.now()}@example.com`;
    const okSignupRes = await fetch(`${baseUrl}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: `goodpromo${Date.now().toString().slice(-5)}`,
        email: okEmail,
        password: 'Password123!',
        promoCode: codeName,
        ...(await solveCap()),
      }),
    });
    assert.equal(okSignupRes.status, 200);
    const okSignupJson = (await okSignupRes.json()) as {
      user: { isPro: boolean; subscription?: { source: string } };
      promoActivated?: { code: string; planName: string };
    };
    assert.equal(okSignupJson.user.isPro, true);
    assert.equal(okSignupJson.user.subscription?.source, 'promo_code');
    assert.equal(okSignupJson.promoActivated?.code, codeName);

    // Because maxUses was 1, validating the promo again now fails
    const exhaustedRes = await fetch(`${baseUrl}/api/billing/promo-codes/validate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: codeName }),
    });
    const exhaustedJson = (await exhaustedRes.json()) as { valid: boolean };
    assert.equal(exhaustedJson.valid, false);
  } finally {
    const delRes = await fetch(
      `${baseUrl}/api/admin/billing/promo-codes/${encodeURIComponent(createdJson.promo.id)}`,
      {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${adminAuth.token}` },
      }
    );
    assert.equal(delRes.status, 200);
  }
});

test('POST /api/downloads/episodes enforces Pro/Admin gating, preserves lang, and protects raw URLs', async () => {
  const { resetRateLimitsForTest } = await import('../src/server/security.ts');
  resetRateLimitsForTest();

  const [adminLogin, memberLogin] = await Promise.all([
    fetch(`${baseUrl}/api/auth/demo-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'admin' }),
    }),
    fetch(`${baseUrl}/api/auth/demo-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'member' }),
    }),
  ]);
  const adminAuth = (await adminLogin.json()) as { token: string };
  const memberAuth = (await memberLogin.json()) as { token: string };

  const settingsRes = await fetch(`${baseUrl}/api/admin/settings`, {
    headers: { Authorization: `Bearer ${adminAuth.token}` },
  });
  const settingsJson = (await settingsRes.json()) as {
    filmDownload?: { apiUrl: string; message: string };
  };
  const originalDlUrl =
    settingsJson.filmDownload?.apiUrl ?? 'https://streamwall.behoririka.mg/api/api_f.php';
  const originalDlMsg =
    settingsJson.filmDownload?.message ??
    'Le téléchargement direct est réservé aux membres Pro et aux administrateurs.';

  const epSecret = 'episodeSecretToken999';
  const putRes = await fetch(`${baseUrl}/api/admin/settings/film-download`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminAuth.token}`,
    },
    body: JSON.stringify({
      apiUrl: 'https://ep-integ.example.com/api_f.php',
      apiKey: epSecret,
      message: 'Offre Pro requise pour télécharger cet épisode.',
    }),
  });
  assert.equal(putRes.status, 200);

  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const target =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (target === 'https://ep-integ.example.com/api_f.php') {
      const headers = new Headers(init?.headers);
      if (headers.get('Authorization') !== `Bearer ${epSecret}`) {
        return new Response(JSON.stringify({ success: false, error: 'Invalid token' }), {
          status: 403,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      const reqBody = JSON.parse(String(init?.body ?? '{}')) as {
        serie_id?: number;
        saison?: number;
        episode?: number;
      };
      if (reqBody.serie_id === 909 && reqBody.saison === 1 && reqBody.episode === 1) {
        return new Response(
          JSON.stringify({
            success: true,
            type: 'episode',
            serie_id: 909,
            saison_num: 1,
            episode_num: 1,
            count: 2,
            downloads: [
              {
                id: 501,
                filename: 'Ep1.1080p.VF.mkv',
                quality: '1080p',
                lang: 'VF',
                url: 'https://secret-ep-cdn.example.com/ep1-vf.mkv',
              },
              {
                id: 502,
                filename: 'Ep1.720p.VOSTFR.mkv',
                quality: '720p',
                lang: 'VOSTFR',
                url: 'https://secret-ep-cdn.example.com/ep1-vostfr.mkv',
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({ success: false, error: 'Missing' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return realFetch(input, init);
  }) as typeof fetch;

  try {
    // 1. Invalid payload rejected
    const badRes = await realFetch(`${baseUrl}/api/downloads/episodes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ serieId: 0, episodes: [] }),
    });
    assert.equal(badRes.status, 400);

    // 2. Guest receives locked episode download metadata with lang and zero raw URLs/tokens
    const guestRes = await realFetch(`${baseUrl}/api/downloads/episodes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        serieId: 909,
        episodes: [
          { saison: 1, episode: 1 },
          { saison: 1, episode: 2 },
        ],
      }),
    });
    assert.equal(guestRes.status, 200);
    const guestText = await guestRes.text();
    assert.equal(guestText.includes('secret-ep-cdn.example.com'), false);
    const guestJson = JSON.parse(guestText) as {
      serieId: number;
      items: Record<
        string,
        {
          count: number;
          downloadLocked: boolean;
          downloads: unknown[];
          lockedDownloads?: Array<{ filename: string; quality: string; lang?: string }>;
          downloadMessage?: string;
        }
      >;
    };
    assert.equal(guestJson.serieId, 909);
    assert.equal(guestJson.items['S1E2'], undefined);
    assert.equal(guestJson.items['S1E1']?.count, 2);
    assert.equal(guestJson.items['S1E1']?.downloadLocked, true);
    assert.equal(guestJson.items['S1E1']?.downloads.length, 0);
    assert.equal(guestJson.items['S1E1']?.lockedDownloads?.[0]?.lang, 'VF');
    assert.equal(guestJson.items['S1E1']?.lockedDownloads?.[1]?.lang, 'VOSTFR');
    assert.equal(
      guestJson.items['S1E1']?.downloadMessage,
      'Offre Pro requise pour télécharger cet épisode.'
    );

    // 3. Free member also receives locked metadata
    const freeRes = await realFetch(`${baseUrl}/api/downloads/episodes`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${memberAuth.token}`,
      },
      body: JSON.stringify({
        serieId: 909,
        episodes: [{ saison: 1, episode: 1 }],
      }),
    });
    assert.equal(freeRes.status, 200);
    const freeJson = (await freeRes.json()) as {
      items: Record<string, { downloadLocked: boolean; downloads: unknown[] }>;
    };
    assert.equal(freeJson.items['S1E1']?.downloadLocked, true);
    assert.equal(freeJson.items['S1E1']?.downloads.length, 0);

    // 4. Admin receives unlocked protectToken links with lang and zero raw URLs
    const adminRes = await realFetch(`${baseUrl}/api/downloads/episodes`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminAuth.token}`,
      },
      body: JSON.stringify({
        serieId: 909,
        episodes: [{ saison: 1, episode: 1 }],
      }),
    });
    assert.equal(adminRes.status, 200);
    const adminText = await adminRes.text();
    assert.equal(adminText.includes('secret-ep-cdn.example.com'), false);
    const adminJson = JSON.parse(adminText) as {
      items: Record<
        string,
        {
          downloadLocked: boolean;
          downloads: Array<{ filename: string; quality: string; lang?: string; protectToken: string }>;
        }
      >;
    };
    assert.equal(adminJson.items['S1E1']?.downloadLocked, false);
    assert.equal(adminJson.items['S1E1']?.downloads.length, 2);
    assert.equal(adminJson.items['S1E1']?.downloads[0]?.lang, 'VF');
    assert.equal(adminJson.items['S1E1']?.downloads[1]?.lang, 'VOSTFR');
    assert.ok(adminJson.items['S1E1']?.downloads[0]?.protectToken);
  } finally {
    globalThis.fetch = realFetch;
    await realFetch(`${baseUrl}/api/admin/settings/film-download`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminAuth.token}`,
      },
      body: JSON.stringify({
        apiUrl: originalDlUrl,
        clearApiKey: true,
        message: originalDlMsg,
      }),
    });
  }
});

test('Admin home sections allow editing Dernières séries (API or manual) and adding API-driven sections like Last Manga', async () => {
  const [adminLogin, memberLogin] = await Promise.all([
    fetch(`${baseUrl}/api/auth/demo-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'admin' }),
    }),
    fetch(`${baseUrl}/api/auth/demo-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'member' }),
    }),
  ]);
  const adminAuth = (await adminLogin.json()) as { token: string };
  const memberAuth = (await memberLogin.json()) as { token: string };

  // 1. Pre-seeded builtin_last_series appears in /api/admin/home-sections
  const listRes = await fetch(`${baseUrl}/api/admin/home-sections`, {
    headers: { Authorization: `Bearer ${adminAuth.token}` },
  });
  assert.equal(listRes.status, 200);
  const listJson = (await listRes.json()) as {
    sections: Array<{
      id: string;
      title: string;
      sourceMode: string;
      isBuiltin?: boolean;
      apiConfig: { endpointUrl: string };
    }>;
  };
  const builtin = listJson.sections.find((s) => s.id === 'builtin_last_series');
  assert.ok(builtin);
  assert.equal(builtin.isBuiltin, true);
  assert.equal(builtin.sourceMode, 'api');
  assert.equal(builtin.apiConfig.endpointUrl, '/api/last_serie.php?short=asc');

  // 2. Non-admin blocked from test-api and restore-builtin; SSRF blocked for admin
  const memberTestRes = await fetch(`${baseUrl}/api/admin/home-sections/test-api`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${memberAuth.token}`,
    },
    body: JSON.stringify({
      apiConfig: { endpointUrl: 'https://manga-integ.example.com/api/last_anime.php' },
    }),
  });
  assert.equal(memberTestRes.status, 403);

  const memberRestoreRes = await fetch(`${baseUrl}/api/admin/home-sections/restore-builtin`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${memberAuth.token}` },
  });
  assert.equal(memberRestoreRes.status, 403);

  const ssrfSaveRes = await fetch(`${baseUrl}/api/admin/home-sections`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminAuth.token}`,
    },
    body: JSON.stringify({
      title: 'SSRF Bad Section',
      sourceMode: 'api',
      apiConfig: { endpointUrl: 'http://127.0.0.1/internal.php' },
    }),
  });
  assert.equal(ssrfSaveRes.status, 400);

  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const target =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (target === 'https://manga-integ.example.com/api/last_anime.php') {
      return new Response(
        JSON.stringify({
          status: 'success',
          items: [
            {
              id: 9517,
              titre: 'Kaiju No. 8',
              titre_full: 'Kaiju No. 8 - Épisode 12',
              poster: 'https://image.tmdb.org/t/p/w500/kaiju8.jpg',
              genre: 'Action, Animation',
              annee: 0,
              qualite: 'HD',
              langue: 'VOSTFR',
              url: '/anime/9517',
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return realFetch(input, init);
  }) as typeof fetch;

  let createdMangaSectionId = '';
  try {
    // 3. Admin tests Last Manga API endpoint
    const testApiRes = await realFetch(`${baseUrl}/api/admin/home-sections/test-api`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminAuth.token}`,
      },
      body: JSON.stringify({
        apiConfig: {
          endpointUrl: 'https://manga-integ.example.com/api/last_anime.php',
          defaultItemType: 'anime',
          maxItems: 18,
        },
      }),
    });
    assert.equal(testApiRes.status, 200);
    const testApiJson = (await testApiRes.json()) as {
      ok: boolean;
      count: number;
      items: Array<{ id: string; titre: string; item_type: string; annee: number | null }>;
    };
    assert.equal(testApiJson.ok, true);
    assert.equal(testApiJson.count, 1);
    assert.equal(testApiJson.items[0]?.id, '9517');
    assert.equal(testApiJson.items[0]?.titre, 'Kaiju No. 8 - Épisode 12');
    assert.equal(testApiJson.items[0]?.item_type, 'anime');
    assert.equal(testApiJson.items[0]?.annee, null);

    // 4. Create Last Manga section via API + switch builtin_last_series temporarily to manual film pick
    const createMangaRes = await realFetch(`${baseUrl}/api/admin/home-sections`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminAuth.token}`,
      },
      body: JSON.stringify({
        title: 'Last Manga',
        description: 'Derniers animes en VOSTFR',
        viewAllLabel: 'Catalogue Anime',
        viewAllPath: '/catalogue?type=anime',
        sourceMode: 'api',
        enabled: true,
        order: 60,
        apiConfig: {
          endpointUrl: 'https://manga-integ.example.com/api/last_anime.php',
          defaultItemType: 'anime',
          maxItems: 18,
        },
      }),
    });
    assert.equal(createMangaRes.status, 200);
    const createMangaJson = (await createMangaRes.json()) as {
      section: { id: string; title: string; sourceMode: string };
    };
    createdMangaSectionId = createMangaJson.section.id;

    const editBuiltinRes = await realFetch(`${baseUrl}/api/admin/home-sections`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminAuth.token}`,
      },
      body: JSON.stringify({
        id: 'builtin_last_series',
        title: 'Sélection manuelle du chef',
        description: 'Mode manuel actif',
        sourceMode: 'manual',
        enabled: true,
        order: 50,
        items: [
          {
            id: '4242',
            titre: 'Film Choisi Manuellement',
            poster: 'https://image.tmdb.org/t/p/w300/chosen.jpg',
            qualite: '4K',
            langue: 'VF',
            item_type: 'film',
            saison: null,
            genre: 'Sci-Fi',
            annee: 2026,
          },
        ],
      }),
    });
    assert.equal(editBuiltinRes.status, 200);

    // 5. /api/home reflects BOTH manual builtin_last_series and live Last Manga API section
    const homeRes = await realFetch(`${baseUrl}/api/home`);
    assert.equal(homeRes.status, 200);
    const homeJson = (await homeRes.json()) as {
      lastSeries: Array<{ id: string; titre: string }>;
      customSections: Array<{
        id: string;
        title: string;
        sourceMode: string;
        viewAllLabel: string;
        viewAllPath: string;
        items: Array<{ id: string; titre: string; item_type: string }>;
      }>;
    };

    const editedSectionOnHome = homeJson.customSections.find((s) => s.id === 'builtin_last_series');
    assert.ok(editedSectionOnHome);
    assert.equal(editedSectionOnHome.title, 'Sélection manuelle du chef');
    assert.equal(editedSectionOnHome.sourceMode, 'manual');
    assert.equal(editedSectionOnHome.items[0]?.id, '4242');
    assert.equal(homeJson.lastSeries[0]?.id, '4242');

    const mangaOnHome = homeJson.customSections.find((s) => s.id === createdMangaSectionId);
    assert.ok(mangaOnHome);
    assert.equal(mangaOnHome.title, 'Last Manga');
    assert.equal(mangaOnHome.sourceMode, 'api');
    assert.equal(mangaOnHome.viewAllPath, '/catalogue?type=anime');
    assert.equal(mangaOnHome.items[0]?.id, '9517');
    assert.equal(mangaOnHome.items[0]?.item_type, 'anime');
  } finally {
    globalThis.fetch = realFetch;
    if (createdMangaSectionId) {
      await realFetch(
        `${baseUrl}/api/admin/home-sections/${encodeURIComponent(createdMangaSectionId)}`,
        {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${adminAuth.token}` },
        }
      );
    }
    await realFetch(`${baseUrl}/api/admin/home-sections/restore-builtin`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminAuth.token}` },
    });
  }
});

test('Admin Notifications can enable, customize, and disable the guest player notice exposed via site config', async () => {
  const [adminLogin, memberLogin] = await Promise.all([
    fetch(`${baseUrl}/api/auth/demo-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'admin' }),
    }),
    fetch(`${baseUrl}/api/auth/demo-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'member' }),
    }),
  ]);
  const adminAuth = (await adminLogin.json()) as { token: string };
  const memberAuth = (await memberLogin.json()) as { token: string };

  const defaultConfigRes = await fetch(`${baseUrl}/api/site/config`);
  assert.equal(defaultConfigRes.status, 200);
  const cacheControl = defaultConfigRes.headers.get('cache-control') || '';
  assert.ok(cacheControl.includes('must-revalidate'));
  const defaultConfigJson = (await defaultConfigRes.json()) as {
    guestPlayerNotice?: { enabled: boolean; message: string; ctaLabel: string; ctaPath: string };
  };
  assert.equal(defaultConfigJson.guestPlayerNotice?.enabled, false);
  assert.equal(defaultConfigJson.guestPlayerNotice?.message, '');

  const guestPutRes = await fetch(`${baseUrl}/api/admin/notifications/guest-player-notice`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ enabled: true, message: 'Interdit' }),
  });
  assert.ok(guestPutRes.status === 401 || guestPutRes.status === 403);

  const memberPutRes = await fetch(`${baseUrl}/api/admin/notifications/guest-player-notice`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${memberAuth.token}`,
    },
    body: JSON.stringify({ enabled: true, message: 'Interdit' }),
  });
  assert.equal(memberPutRes.status, 403);

  try {
    const adminPutRes = await fetch(`${baseUrl}/api/admin/notifications/guest-player-notice`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminAuth.token}`,
      },
      body: JSON.stringify({
        enabled: true,
        message: 'Connectez-vous pour profiter du lecteur sans pub.',
        ctaLabel: 'Se connecter',
        ctaPath: 'javascript:alert(1)',
      }),
    });
    assert.equal(adminPutRes.status, 200);
    const putJson = (await adminPutRes.json()) as {
      ok: boolean;
      guestPlayerNotice: { enabled: boolean; message: string; ctaLabel: string; ctaPath: string };
    };
    assert.equal(putJson.ok, true);
    assert.equal(putJson.guestPlayerNotice.enabled, true);
    assert.equal(
      putJson.guestPlayerNotice.message,
      'Connectez-vous pour profiter du lecteur sans pub.'
    );
    assert.equal(putJson.guestPlayerNotice.ctaLabel, 'Se connecter');
    assert.equal(putJson.guestPlayerNotice.ctaPath, '/auth');

    const [adminHistoryRes, updatedSiteConfigRes] = await Promise.all([
      fetch(`${baseUrl}/api/admin/notifications`, {
        headers: { Authorization: `Bearer ${adminAuth.token}` },
      }),
      fetch(`${baseUrl}/api/site/config`),
    ]);

    assert.equal(adminHistoryRes.status, 200);
    const adminHistoryJson = (await adminHistoryRes.json()) as {
      guestPlayerNotice?: { enabled: boolean; message: string; ctaLabel: string; ctaPath: string };
    };
    assert.deepEqual(adminHistoryJson.guestPlayerNotice, putJson.guestPlayerNotice);

    assert.equal(updatedSiteConfigRes.status, 200);
    const updatedSiteConfigJson = (await updatedSiteConfigRes.json()) as {
      guestPlayerNotice?: { enabled: boolean; message: string; ctaLabel: string; ctaPath: string };
    };
    assert.deepEqual(updatedSiteConfigJson.guestPlayerNotice, putJson.guestPlayerNotice);
  } finally {
    await fetch(`${baseUrl}/api/admin/notifications/guest-player-notice`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminAuth.token}`,
      },
      body: JSON.stringify({ enabled: false, message: '', ctaLabel: '', ctaPath: '/auth' }),
    });
  }
});

test('Admin Configuration & API exposes and persists Catalogue (all movies) and Hero Slider API URLs safely', async () => {
  const [adminLogin, memberLogin] = await Promise.all([
    fetch(`${baseUrl}/api/auth/demo-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'admin' }),
    }),
    fetch(`${baseUrl}/api/auth/demo-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'member' }),
    }),
  ]);
  const adminAuth = (await adminLogin.json()) as { token: string };
  const memberAuth = (await memberLogin.json()) as { token: string };

  const initialSettingsRes = await fetch(`${baseUrl}/api/admin/settings`, {
    headers: { Authorization: `Bearer ${adminAuth.token}` },
  });
  assert.equal(initialSettingsRes.status, 200);
  const initialSettings = (await initialSettingsRes.json()) as {
    catalogueApiUrl?: string;
    sliderApiUrl?: string;
    detailApiUrl?: string;
  };
  assert.equal(initialSettings.catalogueApiUrl, '/api/korotoko.php');
  assert.equal(initialSettings.sliderApiUrl, '/api/api_slider.php');
  assert.equal(initialSettings.detailApiUrl, '/details_api.php');

  const memberPutRes = await fetch(`${baseUrl}/api/admin/settings/core-apis`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${memberAuth.token}`,
    },
    body: JSON.stringify({
      catalogueApiUrl: 'https://core-api.example.com/custom_cat.php',
      sliderApiUrl: 'https://core-api.example.com/custom_slider.php',
      detailApiUrl: 'https://core-api.example.com/custom_details.php',
    }),
  });
  assert.equal(memberPutRes.status, 403);

  const ssrfRes = await fetch(`${baseUrl}/api/admin/settings/core-apis`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminAuth.token}`,
    },
    body: JSON.stringify({
      catalogueApiUrl: 'http://127.0.0.1/secret.php',
      sliderApiUrl: '/api/api_slider.php',
      detailApiUrl: '/details_api.php',
    }),
  });
  assert.equal(ssrfRes.status, 400);

  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const target =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (target.startsWith('https://core-api.example.com/custom_cat.php')) {
      return new Response(
        JSON.stringify({
          total: 1,
          page: 1,
          pages: 1,
          data: [
            {
              id: 77701,
              titre: 'Film Custom Catalogue',
              type: 'film',
              visible: 1,
              poster: 'https://image.tmdb.org/t/p/w500/custom-cat.jpg',
              annee: 2025,
              qualite: '4K',
              langue: 'VF',
            },
            {
              id: 77702,
              titre: 'Film Desactive Catalogue',
              type: 'film',
              visible: 0,
              poster: 'https://image.tmdb.org/t/p/w500/hidden-cat.jpg',
              annee: 2025,
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (target === 'https://core-api.example.com/custom_slider.php') {
      return new Response(
        JSON.stringify({
          items: [
            {
              id: 88801,
              titre: 'Hero Custom Slider Film',
              type: 'film',
              visible: 1,
              poster: 'https://image.tmdb.org/t/p/w500/hero-poster.jpg',
              backdrop: 'https://image.tmdb.org/t/p/original/hero-bg.jpg',
              descr: 'Synopsis custom slider',
              annee: 2026,
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (target.startsWith('https://core-api.example.com/custom_details.php')) {
      const parsed = new URL(target);
      const reqId = parsed.searchParams.get('id');
      if (reqId === '77701') {
        return new Response(
          JSON.stringify({
            item: {
              id: 77701,
              titre: 'Film Custom Detail Visible',
              type: 'film',
              visible: 1,
              descr: 'Description film visible',
              annee: 2025,
            },
            cast: [],
            related: [],
            episodes: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (reqId === '77702') {
        return new Response(
          JSON.stringify({
            item: {
              id: 77702,
              titre: 'Film Desactive Detail',
              type: 'film',
              visible: 0,
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({ item: null }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return realFetch(input, init);
  }) as typeof fetch;

  try {
    const saveRes = await realFetch(`${baseUrl}/api/admin/settings/core-apis`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminAuth.token}`,
      },
      body: JSON.stringify({
        catalogueApiUrl: 'https://core-api.example.com/custom_cat.php',
        sliderApiUrl: 'https://core-api.example.com/custom_slider.php',
        detailApiUrl: 'https://core-api.example.com/custom_details.php',
      }),
    });
    assert.equal(saveRes.status, 200);
    const saveJson = (await saveRes.json()) as {
      catalogueApiUrl: string;
      sliderApiUrl: string;
      detailApiUrl: string;
    };
    assert.equal(saveJson.catalogueApiUrl, 'https://core-api.example.com/custom_cat.php');
    assert.equal(saveJson.sliderApiUrl, 'https://core-api.example.com/custom_slider.php');
    assert.equal(saveJson.detailApiUrl, 'https://core-api.example.com/custom_details.php');

    const [catRes, homeRes, visibleDetailRes, hiddenDetailRes, emptyDetailRes] = await Promise.all([
      realFetch(`${baseUrl}/api/catalogue?type=film&page=1`),
      realFetch(`${baseUrl}/api/home`),
      realFetch(`${baseUrl}/api/details/film/77701`),
      realFetch(`${baseUrl}/api/details/film/77702`),
      realFetch(`${baseUrl}/api/details/film/77703`),
    ]);
    assert.equal(catRes.status, 200);
    const catJson = (await catRes.json()) as { items: Array<{ id: string; titre: string }> };
    assert.equal(catJson.items.length, 1);
    assert.equal(catJson.items[0]?.id, '77701');
    assert.equal(catJson.items[0]?.titre, 'Film Custom Catalogue');

    assert.equal(homeRes.status, 200);
    const homeJson = (await homeRes.json()) as { slider: Array<{ id: string; titre: string }> };
    assert.equal(homeJson.slider[0]?.id, '88801');
    assert.equal(homeJson.slider[0]?.titre, 'Hero Custom Slider Film');

    assert.equal(visibleDetailRes.status, 200);
    const visibleDetailJson = (await visibleDetailRes.json()) as {
      item: { id: string; titre: string };
    };
    assert.equal(visibleDetailJson.item.id, '77701');
    assert.equal(visibleDetailJson.item.titre, 'Film Custom Detail Visible');

    assert.equal(hiddenDetailRes.status, 404);
    const hiddenJson = (await hiddenDetailRes.json()) as { error: string };
    assert.equal(hiddenJson.error, 'Catalogue introuvable');

    assert.equal(emptyDetailRes.status, 404);
    const emptyJson = (await emptyDetailRes.json()) as { error: string };
    assert.equal(emptyJson.error, 'Catalogue introuvable');

    // Even if 77701 was indexed in catalogue earlier, once details_api returns empty/disabled it returns 404 (not resurrected from index)
    await realFetch(`${baseUrl}/api/admin/settings/core-apis`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminAuth.token}`,
      },
      body: JSON.stringify({
        catalogueApiUrl: 'https://core-api.example.com/custom_cat.php',
        sliderApiUrl: 'https://core-api.example.com/custom_slider.php',
        detailApiUrl: 'https://core-api.example.com/custom_details.php?disabled=1',
      }),
    });
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const target =
        typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (target.startsWith('https://core-api.example.com/custom_details.php')) {
        return new Response(JSON.stringify({ item: null }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return realFetch(input, init);
    }) as typeof fetch;

    const disabledAfterCacheRes = await realFetch(`${baseUrl}/api/details/film/77701`);
    assert.equal(disabledAfterCacheRes.status, 404);
    const disabledAfterCacheJson = (await disabledAfterCacheRes.json()) as { error: string };
    assert.equal(disabledAfterCacheJson.error, 'Catalogue introuvable');
  } finally {
    globalThis.fetch = realFetch;
    await realFetch(`${baseUrl}/api/admin/settings/core-apis`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminAuth.token}`,
      },
      body: JSON.stringify({
        catalogueApiUrl: '/api/korotoko.php',
        sliderApiUrl: '/api/api_slider.php',
        detailApiUrl: '/details_api.php',
      }),
    });
  }
});

test('Admin Supabase configuration (RBAC, SSRF, masking) & API-First resilience when Supabase is unhealthy', async () => {
  const [adminLogin, memberLogin] = await Promise.all([
    fetch(`${baseUrl}/api/auth/demo-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'admin' }),
    }),
    fetch(`${baseUrl}/api/auth/demo-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'member' }),
    }),
  ]);
  const adminAuth = (await adminLogin.json()) as { token: string };
  const memberAuth = (await memberLogin.json()) as { token: string };

  // 1. Non-admin cannot modify or test Supabase settings
  const memberRes = await fetch(`${baseUrl}/api/admin/settings/supabase`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${memberAuth.token}`,
    },
    body: JSON.stringify({ enabled: false }),
  });
  assert.equal(memberRes.status, 403);

  // 2. SSRF & non-HTTPS URLs rejected
  for (const badUrl of [
    'http://127.0.0.1:54321',
    'https://169.254.169.254',
    'http://myproj.supabase.co',
    'https://localhost:8443',
  ]) {
    const badRes = await fetch(`${baseUrl}/api/admin/settings/supabase`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminAuth.token}`,
      },
      body: JSON.stringify({ enabled: true, url: badUrl, anonKey: 'sb_publishable_testkey123456' }),
    });
    assert.equal(badRes.status, 400, `Expected 400 for ${badUrl}`);
  }

  const realFetch = globalThis.fetch;
  let sbCallCount = 0;
  let sbHealthyMode = false;

  try {
    // 3. Configure Supabase with real secret keys & mock unhealthy Supabase returning HTTP 503
    const saveRes = await realFetch(`${baseUrl}/api/admin/settings/supabase`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminAuth.token}`,
      },
      body: JSON.stringify({
        enabled: true,
        url: 'https://mock-sb.example.com',
        anonKey: 'sb_publishable_anonkey_1234567890',
        serviceRoleKey: 'sb_secret_servicerole_secretvalue_987654',
      }),
    });
    assert.equal(saveRes.status, 200);
    const saveJson = (await saveRes.json()) as {
      supabase: {
        enabled: boolean;
        url: string;
        anonKeyConfigured: boolean;
        anonKeyMask: string;
        serviceRoleKeyConfigured: boolean;
        serviceRoleKeyMask: string;
        source: string;
      };
    };
    assert.equal(saveJson.supabase.enabled, true);
    assert.equal(saveJson.supabase.url, 'https://mock-sb.example.com');
    assert.equal(saveJson.supabase.anonKeyConfigured, true);
    assert.equal(saveJson.supabase.serviceRoleKeyConfigured, true);
    assert.equal(saveJson.supabase.source, 'admin');
    // Secret keys must NEVER be leaked raw in responses
    assert.ok(!JSON.stringify(saveJson).includes('servicerole_secretvalue'));
    assert.ok(!JSON.stringify(saveJson).includes('anonkey_1234567890'));

    // Mock fetch: Supabase is 503 unhealthy while PHP media APIs & site routes remain live
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const target =
        typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (target.startsWith('https://mock-sb.example.com')) {
        sbCallCount += 1;
        if (!sbHealthyMode) {
          return new Response(JSON.stringify({ message: 'Supabase unhealthy' }), {
            status: 503,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(JSON.stringify({ status: 'ok', users: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return realFetch(input, init);
    }) as typeof fetch;

    // 4. Test unhealthy diagnostic report & circuit-breaker tripping
    const unhealthyTestRes = await realFetch(`${baseUrl}/api/admin/settings/supabase/test`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminAuth.token}`,
      },
      body: JSON.stringify({}),
    });
    assert.equal(unhealthyTestRes.status, 200);
    const unhealthyTestJson = (await unhealthyTestRes.json()) as {
      report: { ok: boolean; authHealthOk: boolean; restOk: boolean };
      supabase: { circuit: { status: string } };
    };
    assert.equal(unhealthyTestJson.report.ok, false);
    assert.equal(unhealthyTestJson.report.authHealthOk, false);
    assert.equal(unhealthyTestJson.report.restOk, false);

    // Trigger one more unhealthy RPC check via home or a second test to guarantee circuit is open
    const secondTestRes = await realFetch(`${baseUrl}/api/admin/settings/supabase/test`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminAuth.token}`,
      },
      body: JSON.stringify({}),
    });
    const secondTestJson = (await secondTestRes.json()) as {
      supabase: { circuit: { status: string; consecutiveFailures: number } };
    };
    assert.equal(secondTestJson.supabase.circuit.status, 'open');
    assert.ok(secondTestJson.supabase.circuit.consecutiveFailures >= 2);

    // 5. While Supabase circuit is OPEN / unhealthy, API-First media & site routes MUST succeed fast with ZERO calls to Supabase!
    const callsBeforeMedia = sbCallCount;
    const t0 = Date.now();
    const [homeRes, catRes, siteCfgRes, commentsRes, memberDataRes] = await Promise.all([
      realFetch(`${baseUrl}/api/home`),
      realFetch(`${baseUrl}/api/catalogue?page=1`),
      realFetch(`${baseUrl}/api/site/config`),
      realFetch(`${baseUrl}/api/comments/film/1`),
      realFetch(`${baseUrl}/api/member`, {
        headers: { Authorization: `Bearer ${memberAuth.token}` },
      }),
    ]);
    const elapsedMs = Date.now() - t0;

    assert.equal(homeRes.status, 200);
    assert.equal(catRes.status, 200);
    assert.equal(siteCfgRes.status, 200);
    assert.equal(commentsRes.status, 200);
    assert.equal(memberDataRes.status, 200);
    // Media harvesting & public config must NOT call Supabase at all
    assert.equal(sbCallCount, callsBeforeMedia);
    assert.ok(elapsedMs < 3000, `Expected API-First response < 3s even with Supabase unhealthy, took ${elapsedMs}ms`);

    // 6. Test healthy recovery via /test
    sbHealthyMode = true;
    const healthyTestRes = await realFetch(`${baseUrl}/api/admin/settings/supabase/test`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminAuth.token}`,
      },
      body: JSON.stringify({}),
    });
    assert.equal(healthyTestRes.status, 200);
    const healthyTestJson = (await healthyTestRes.json()) as {
      report: { ok: boolean; authHealthOk: boolean; restOk: boolean; serviceRoleOk: boolean | null };
      supabase: { circuit: { status: string } };
    };
    assert.equal(healthyTestJson.report.ok, true);
    assert.equal(healthyTestJson.report.authHealthOk, true);
    assert.equal(healthyTestJson.report.restOk, true);
    assert.equal(healthyTestJson.report.serviceRoleOk, true);
    assert.equal(healthyTestJson.supabase.circuit.status, 'healthy');

    // 7. Admin can disable Supabase cleanly back to 100% local API-First mode without losing session
    const disableRes = await realFetch(`${baseUrl}/api/admin/settings/supabase`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminAuth.token}`,
      },
      body: JSON.stringify({
        enabled: false,
        clearUrl: true,
        clearAnonKey: true,
        clearServiceRoleKey: true,
      }),
    });
    assert.equal(disableRes.status, 200);
    const disableJson = (await disableRes.json()) as {
      backend: string;
      supabase: { enabled: boolean; circuit: { status: string } };
    };
    assert.equal(disableJson.backend, 'local');
    assert.equal(disableJson.supabase.enabled, false);
    assert.equal(disableJson.supabase.circuit.status, 'disabled');
  } finally {
    globalThis.fetch = realFetch;
    await realFetch(`${baseUrl}/api/admin/settings/supabase`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminAuth.token}`,
      },
      body: JSON.stringify({
        enabled: false,
        clearUrl: true,
        clearAnonKey: true,
        clearServiceRoleKey: true,
      }),
    });
  }
});

test('Autonomous First-Run Setup Wizard, One-Time Lock, Admin Checklist Bubbles, and Debug/Production Runtime Mode', async () => {
  resetToFreshInstallForTest();

  try {
    // 1. Fresh server reports setupRequired=true on both /api/setup/status and /api/site/config
    const [statusRes, siteCfgRes] = await Promise.all([
      fetch(`${baseUrl}/api/setup/status`),
      fetch(`${baseUrl}/api/site/config`),
    ]);
    assert.equal(statusRes.status, 200);
    assert.equal(siteCfgRes.status, 200);
    const statusJson = (await statusRes.json()) as {
      setupRequired: boolean;
      hasAdmin: boolean;
      runtimeMode: string;
      inspectRedirectUrl: string;
    };
    const siteCfgJson = (await siteCfgRes.json()) as {
      setupRequired?: boolean;
      runtimeMode?: string;
    };
    assert.equal(statusJson.setupRequired, true);
    assert.equal(statusJson.hasAdmin, false);
    assert.equal(statusJson.runtimeMode, 'debug');
    assert.equal(siteCfgJson.setupRequired, true);
    assert.equal(siteCfgJson.runtimeMode, 'debug');

    // 2. Demo-login MUST be blocked before setup is completed
    const demoBeforeSetup = await fetch(`${baseUrl}/api/auth/demo-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'admin' }),
    });
    assert.equal(demoBeforeSetup.status, 403);

    // 3. Setup SSRF test for Supabase blocks internal addresses
    const ssrfSb = await fetch(`${baseUrl}/api/setup/test-supabase`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: 'http://127.0.0.1:54321' }),
    });
    assert.equal(ssrfSb.status, 400);

    // 4. Short password rejected, valid setup completes & creates Admin + Free Offer + session
    const weakComplete = await fetch(`${baseUrl}/api/setup/complete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        authMode: 'local',
        siteName: 'MonSite',
        username: 'superadmin',
        email: 'boss@monsite.example',
        password: '123',
      }),
    });
    assert.equal(weakComplete.status, 400);

    const completeRes = await fetch(`${baseUrl}/api/setup/complete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        authMode: 'local',
        siteName: 'MonSite Autonome',
        username: 'SuperAdmin',
        email: 'boss@monsite.example',
        password: 'StrongPassword#2026',
      }),
    });
    assert.equal(completeRes.status, 200);
    const setCookie = completeRes.headers.get('set-cookie') || '';
    assert.match(setCookie, /tapenaka_session=sws_/);
    const completeJson = (await completeRes.json()) as {
      token: string;
      redirectTo: string;
      user: { email: string; role: string; username: string };
    };
    assert.ok(completeJson.token.startsWith('sws_'));
    assert.equal(completeJson.redirectTo, '/admin?tab=api');
    assert.equal(completeJson.user.role, 'admin');
    assert.equal(completeJson.user.email, 'boss@monsite.example');

    // 5. Repeat /api/setup/complete is permanently locked (409)
    const repeatSetup = await fetch(`${baseUrl}/api/setup/complete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        authMode: 'local',
        username: 'hacker',
        email: 'hacker@monsite.example',
        password: 'StrongPassword#2026',
      }),
    });
    assert.equal(repeatSetup.status, 409);

    // 6. Newly created Admin can log in with password (salted scrypt verification)
    const capRes = await fetch(`${baseUrl}/api/auth/captcha`);
    const capJson = (await capRes.json()) as { captchaToken: string };
    const captchaAnswer = peekCaptchaAnswerForTest(capJson.captchaToken);
    assert.ok(captchaAnswer);

    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'boss@monsite.example',
        password: 'StrongPassword#2026',
        captchaToken: capJson.captchaToken,
        captchaAnswer,
      }),
    });
    assert.equal(loginRes.status, 200);
    const loginJson = (await loginRes.json()) as { token: string; user: { role: string } };
    assert.equal(loginJson.user.role, 'admin');

    // 7. Admin Checklist & Tab Bubbles reflect missing APIs/TMDB/Emails/Players and active Free offer
    const checklistRes = await fetch(`${baseUrl}/api/admin/checklist`, {
      headers: { Authorization: `Bearer ${completeJson.token}` },
    });
    assert.equal(checklistRes.status, 200);
    const checklistJson = (await checklistRes.json()) as {
      freeOfferActive: boolean;
      totalPendingCount: number;
      pendingRequiredCount: number;
      tabCounts: Record<string, number>;
      missingFields: Record<string, boolean>;
    };
    assert.equal(checklistJson.freeOfferActive, true);
    assert.ok(checklistJson.totalPendingCount >= 4);
    assert.ok(checklistJson.tabCounts.api >= 3);
    assert.ok(checklistJson.tabCounts.emails >= 1);
    assert.equal(checklistJson.tabCounts.offers ?? 0, 0);
    assert.equal(checklistJson.missingFields.origin, true);
    assert.equal(checklistJson.missingFields.tmdbApiKey, true);
    assert.equal(checklistJson.missingFields.smtpGateway, true);
    assert.equal(checklistJson.missingFields.freeOffer, false);
    assert.equal(checklistJson.missingFields.guestFilmPlayer, false);

    // 8. Runtime Mode (Debug -> Production) rejects unsafe redirect URLs & activates anti-inspection config
    const badModeRes = await fetch(`${baseUrl}/api/admin/settings/runtime-mode`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${completeJson.token}`,
      },
      body: JSON.stringify({
        runtimeMode: 'production',
        inspectRedirectUrl: 'javascript:alert(1)',
      }),
    });
    assert.equal(badModeRes.status, 400);

    const prodModeRes = await fetch(`${baseUrl}/api/admin/settings/runtime-mode`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${completeJson.token}`,
      },
      body: JSON.stringify({
        runtimeMode: 'production',
        inspectRedirectUrl: 'google.com',
      }),
    });
    assert.equal(prodModeRes.status, 200);
    const prodModeJson = (await prodModeRes.json()) as {
      runtimeMode: string;
      inspectRedirectUrl: string;
    };
    assert.equal(prodModeJson.runtimeMode, 'production');
    assert.equal(prodModeJson.inspectRedirectUrl, 'https://google.com/');

    const prodSiteCfg = (await (await fetch(`${baseUrl}/api/site/config`)).json()) as {
      setupRequired?: boolean;
      runtimeMode?: string;
      inspectRedirectUrl?: string;
    };
    assert.equal(prodSiteCfg.setupRequired, false);
    assert.equal(prodSiteCfg.runtimeMode, 'production');
    assert.equal(prodSiteCfg.inspectRedirectUrl, 'https://google.com/');

    // Demo login is also disabled automatically in production mode
    const demoInProd = await fetch(`${baseUrl}/api/auth/demo-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'admin' }),
    });
    assert.equal(demoInProd.status, 403);
  } finally {
    restoreSeededDbForTest();
  }
});

test('Live TV (IPTV-org) API serves channels, syncs editable TV navigation menu, persists favorites/recent, and blocks SSRF', async () => {
  const { clearTvCache, createDefaultTvConfig, updateTvAdminConfig } = await import(
    '../src/server/tvStore.ts'
  );
  const { resetSiteNavigation } = await import('../src/server/customModulesStore.ts');

  clearTvCache();
  updateTvAdminConfig(createDefaultTvConfig());
  resetSiteNavigation();

  const [adminLogin, memberLogin] = await Promise.all([
    fetch(`${baseUrl}/api/auth/demo-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'admin' }),
    }),
    fetch(`${baseUrl}/api/auth/demo-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'member' }),
    }),
  ]);
  const adminAuth = (await adminLogin.json()) as { token: string };
  const memberAuth = (await memberLogin.json()) as { token: string };

  // 1. Default navigation exposes editable /tv menu item
  const navRes = await fetch(`${baseUrl}/api/site/navigation`);
  assert.equal(navRes.status, 200);
  const navJson = (await navRes.json()) as {
    items: Array<{ id: string; label: string; path: string; enabled: boolean }>;
  };
  const tvMenuItem = navJson.items.find((i) => i.id === 'nav_tv' || i.path === '/tv');
  assert.ok(tvMenuItem);
  assert.equal(tvMenuItem.label, 'TV');
  assert.equal(tvMenuItem.enabled, true);

  // 2. Non-admin cannot access or modify /api/admin/tv
  const memberAdminTv = await fetch(`${baseUrl}/api/admin/tv`, {
    headers: { Authorization: `Bearer ${memberAuth.token}` },
  });
  assert.equal(memberAdminTv.status, 403);

  // 3. SSRF checks: reject internal M3U URLs & internal proxy targets
  const ssrfM3u = await fetch(`${baseUrl}/api/admin/tv`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminAuth.token}`,
    },
    body: JSON.stringify({
      sourceMode: 'custom_m3u',
      customM3uUrl: 'http://127.0.0.1:8080/internal.m3u',
    }),
  });
  assert.equal(ssrfM3u.status, 400);

  const ssrfProxy = await fetch(
    `${baseUrl}/api/tv/stream-proxy?url=${encodeURIComponent('http://169.254.169.254/latest/meta-data')}`
  );
  assert.equal(ssrfProxy.status, 400);

  // 4. Mock iptv-org JSON API upstream responses & test full pipeline
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const target =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;

    if (target === 'https://iptv-org.github.io/api/channels.json') {
      return new Response(
        JSON.stringify([
          {
            id: 'Mangas.fr',
            name: 'Mangas',
            country: 'FR',
            categories: ['animation'],
            is_nsfw: false,
            closed: null,
          },
          {
            id: 'ADNTVPlus.fr',
            name: 'ADN TV+',
            country: 'FR',
            categories: ['animation'],
            is_nsfw: false,
            closed: null,
          },
          {
            id: 'France24.fr',
            name: 'France 24',
            country: 'FR',
            categories: ['news'],
            is_nsfw: false,
            closed: null,
          },
          {
            id: 'NSFW.fr',
            name: 'Hidden Adult',
            country: 'FR',
            categories: ['xxx'],
            is_nsfw: true,
            closed: null,
          },
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (target === 'https://iptv-org.github.io/api/streams.json') {
      return new Response(
        JSON.stringify([
          { channel: 'Mangas.fr', url: 'https://cdn.example.com/mangas.m3u8', quality: '1080p' },
          { channel: 'ADNTVPlus.fr', url: 'https://cdn.example.com/adn.m3u8', quality: '720p' },
          { channel: 'France24.fr', url: 'https://cdn.example.com/f24.m3u8', quality: '1080p' },
          { channel: 'NSFW.fr', url: 'https://cdn.example.com/nsfw.m3u8' },
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (target === 'https://iptv-org.github.io/api/logos.json') {
      return new Response(
        JSON.stringify([
          { channel: 'Mangas.fr', url: 'https://logos.example.com/mangas.png' },
          { channel: 'ADNTVPlus.fr', url: 'https://logos.example.com/adn.png' },
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (target === 'https://iptv-org.github.io/api/countries.json') {
      return new Response(
        JSON.stringify([{ code: 'FR', name: 'France', flag: '🇫🇷' }]),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (target === 'https://iptv-org.github.io/api/categories.json') {
      return new Response(
        JSON.stringify([
          { id: 'animation', name: 'Animation' },
          { id: 'news', name: 'News' },
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return realFetch(input, init);
  }) as typeof fetch;

  try {
    const refreshRes = await realFetch(`${baseUrl}/api/admin/tv/refresh`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminAuth.token}` },
    });
    assert.equal(refreshRes.status, 200);
    const refreshJson = (await refreshRes.json()) as {
      ok: boolean;
      stats: { totalChannels: number };
    };
    assert.equal(refreshJson.ok, true);
    assert.equal(refreshJson.stats.totalChannels, 3);

    const metaRes = await realFetch(`${baseUrl}/api/tv/meta?country=FR`);
    assert.equal(metaRes.status, 200);
    const metaJson = (await metaRes.json()) as {
      countries: Array<{ code: string; count: number }>;
      categories: Array<{ id: string; label: string; count: number }>;
    };
    assert.equal(metaJson.countries[0]?.code, 'FR');
    assert.equal(metaJson.countries[0]?.count, 3);
    assert.ok(metaJson.categories.some((c) => c.id === 'animation' && c.label === 'Animation'));

    const animChannelsRes = await realFetch(
      `${baseUrl}/api/tv/channels?country=FR&category=animation`
    );
    assert.equal(animChannelsRes.status, 200);
    const animChannels = (await animChannelsRes.json()) as {
      total: number;
      channels: Array<{ id: string; name: string }>;
    };
    assert.equal(animChannels.total, 2);

    // Member favorite + recent tracking
    const favRes = await realFetch(`${baseUrl}/api/tv/favorite`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${memberAuth.token}`,
      },
      body: JSON.stringify({ channelId: 'Mangas.fr' }),
    });
    assert.equal(favRes.status, 200);

    const recentRes = await realFetch(`${baseUrl}/api/tv/recent`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${memberAuth.token}`,
      },
      body: JSON.stringify({ channelId: 'Mangas.fr' }),
    });
    assert.equal(recentRes.status, 200);

    const stateRes = await realFetch(`${baseUrl}/api/tv/state`, {
      headers: { Authorization: `Bearer ${memberAuth.token}` },
    });
    assert.equal(stateRes.status, 200);
    const stateJson = (await stateRes.json()) as {
      favoriteIds: string[];
      recentIds: string[];
      recentChannels: Array<{ name: string }>;
    };
    assert.deepEqual(stateJson.favoriteIds, ['Mangas.fr']);
    assert.deepEqual(stateJson.recentIds, ['Mangas.fr']);
    assert.equal(stateJson.recentChannels[0]?.name, 'Mangas');

    // Admin renames menu label via /api/admin/tv and syncs navigation
    const renameTvRes = await realFetch(`${baseUrl}/api/admin/tv`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminAuth.token}`,
      },
      body: JSON.stringify({ menuLabel: 'TV Direct' }),
    });
    assert.equal(renameTvRes.status, 200);
    const navAfterRename = (await (await realFetch(`${baseUrl}/api/site/navigation`)).json()) as {
      items: Array<{ id: string; label: string }>;
    };
    assert.equal(navAfterRename.items.find((i) => i.id === 'nav_tv')?.label, 'TV Direct');
  } finally {
    globalThis.fetch = realFetch;
    updateTvAdminConfig(createDefaultTvConfig());
    resetSiteNavigation();
    clearTvCache();
  }
});

test('Ads (<head>/</body>) & Smartlink config endpoints enforce admin auth, Smartlink URL validation, and audience targeting', async () => {
  const { createDefaultAdsConfig, updateAdsConfig } = await import('../src/server/adsStore.ts');
  const [memberLogin, adminLogin] = await Promise.all([
    fetch(`${baseUrl}/api/auth/demo-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'member' }),
    }),
    fetch(`${baseUrl}/api/auth/demo-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'admin' }),
    }),
  ]);
  const memberAuth = (await memberLogin.json()) as { token: string };
  const adminAuth = (await adminLogin.json()) as { token: string };

  try {
    // Non-admin rejected on admin ads endpoints
    const forbiddenGet = await fetch(`${baseUrl}/api/admin/ads`, {
      headers: { Authorization: `Bearer ${memberAuth.token}` },
    });
    assert.equal(forbiddenGet.status, 403);

    // Invalid Smartlink URL rejected with 400
    const badPut = await fetch(`${baseUrl}/api/admin/ads`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminAuth.token}`,
      },
      body: JSON.stringify({
        smartlink: { enabled: true, url: 'http://127.0.0.1/internal-ssrf' },
      }),
    });
    assert.equal(badPut.status, 400);

    const beforeSite = (await (await fetch(`${baseUrl}/api/site/config`)).json()) as {
      cacheVersion?: string;
    };

    // Admin enables <head>/</body> tags for guests_and_free and Smartlink for guests only
    const validPut = await fetch(`${baseUrl}/api/admin/ads`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminAuth.token}`,
      },
      body: JSON.stringify({
        enabled: true,
        audience: 'guests_and_free',
        headEnabled: true,
        headCode: '<meta name="ad-slot" content="hero" />',
        bodyEnabled: true,
        bodyCode: '<script>window.__testBodyAd = 1;</script>',
        excludeAdminRoutes: true,
        smartlink: {
          enabled: true,
          url: 'https://smart.ads.example.com/go',
          audience: 'guests',
          triggerMode: 'per_item',
        },
      }),
    });
    assert.equal(validPut.status, 200);
    const putJson = (await validPut.json()) as { cacheVersion: string };
    assert.notEqual(putJson.cacheVersion, beforeSite.cacheVersion);

    // Guest receives tags + Smartlink
    const guestAdsRes = await fetch(`${baseUrl}/api/ads/config`);
    assert.equal(guestAdsRes.status, 200);
    assert.match(guestAdsRes.headers.get('cache-control') || '', /no-store/i);
    const guestAds = (await guestAdsRes.json()) as {
      enabled: boolean;
      headEnabled: boolean;
      headCode: string;
      smartlink: { enabled: boolean; url: string } | null;
    };
    assert.equal(guestAds.enabled, true);
    assert.equal(guestAds.headEnabled, true);
    assert.match(guestAds.headCode, /ad-slot/);
    assert.equal(guestAds.smartlink?.url, 'https://smart.ads.example.com/go');

    // Member receives tags but NOT guest-only Smartlink
    const memberAdsRes = await fetch(`${baseUrl}/api/ads/config`, {
      headers: { Authorization: `Bearer ${memberAuth.token}` },
    });
    assert.equal(memberAdsRes.status, 200);
    const memberAds = (await memberAdsRes.json()) as {
      enabled: boolean;
      smartlink: { url: string } | null;
    };
    assert.equal(memberAds.enabled, true);
    assert.equal(memberAds.smartlink, null);

    // Admin does not get guest/free ad tags
    const adminAdsRes = await fetch(`${baseUrl}/api/ads/config`, {
      headers: { Authorization: `Bearer ${adminAuth.token}` },
    });
    const adminAds = (await adminAdsRes.json()) as {
      enabled: boolean;
      headCode: string;
      smartlink: { url: string } | null;
    };
    assert.equal(adminAds.enabled, false);
    assert.equal(adminAds.headCode, '');
    assert.equal(adminAds.smartlink, null);
  } finally {
    updateAdsConfig(createDefaultAdsConfig());
  }
});

test('Cache management endpoints enforce admin auth, validate purge scope, and bump /api/cache/version + /api/site/config', async () => {
  const [memberLogin, adminLogin] = await Promise.all([
    fetch(`${baseUrl}/api/auth/demo-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'member' }),
    }),
    fetch(`${baseUrl}/api/auth/demo-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'admin' }),
    }),
  ]);
  const memberAuth = (await memberLogin.json()) as { token: string };
  const adminAuth = (await adminLogin.json()) as { token: string };

  const forbiddenStats = await fetch(`${baseUrl}/api/admin/cache`, {
    headers: { Authorization: `Bearer ${memberAuth.token}` },
  });
  assert.equal(forbiddenStats.status, 403);

  const forbiddenPurge = await fetch(`${baseUrl}/api/admin/cache/purge`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${memberAuth.token}`,
    },
    body: JSON.stringify({ scope: 'all' }),
  });
  assert.equal(forbiddenPurge.status, 403);

  const invalidScope = await fetch(`${baseUrl}/api/admin/cache/purge`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminAuth.token}`,
    },
    body: JSON.stringify({ scope: 'invalid_scope' }),
  });
  assert.equal(invalidScope.status, 400);

  const versionBeforeRes = await fetch(`${baseUrl}/api/cache/version`);
  assert.equal(versionBeforeRes.status, 200);
  const versionBefore = (await versionBeforeRes.json()) as { version: string };

  const statsRes = await fetch(`${baseUrl}/api/admin/cache`, {
    headers: { Authorization: `Bearer ${adminAuth.token}` },
  });
  assert.equal(statsRes.status, 200);
  const stats = (await statsRes.json()) as {
    version: string;
    scopes: Array<{ key: string }>;
  };
  assert.equal(stats.version, versionBefore.version);
  assert.ok(stats.scopes.some((s) => s.key === 'catalog'));
  assert.ok(stats.scopes.some((s) => s.key === 'tv'));

  const purgeRes = await fetch(`${baseUrl}/api/admin/cache/purge`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminAuth.token}`,
    },
    body: JSON.stringify({ scope: 'all', reason: 'Test intégration purge globale' }),
  });
  assert.equal(purgeRes.status, 200);
  const purgeJson = (await purgeRes.json()) as {
    ok: boolean;
    clearedScopes: string[];
    stats: { version: string; lastReason: string };
  };
  assert.equal(purgeJson.ok, true);
  assert.notEqual(purgeJson.stats.version, versionBefore.version);
  assert.equal(purgeJson.stats.lastReason, 'Test intégration purge globale');

  const siteAfterRes = await fetch(`${baseUrl}/api/site/config`);
  const siteAfter = (await siteAfterRes.json()) as { cacheVersion?: string };
  assert.equal(siteAfter.cacheVersion, purgeJson.stats.version);
});

test('CryptoPayr admin secrets, authenticated checkout, and raw-body HMAC webhook activate Pro cleanly', async () => {
  const cryptoMod = await import('node:crypto');
  const [adminLogin, memberLogin] = await Promise.all([
    fetch(`${baseUrl}/api/auth/demo-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'admin' }),
    }),
    fetch(`${baseUrl}/api/auth/demo-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'member' }),
    }),
  ]);
  const adminAuth = (await adminLogin.json()) as { token: string; user: { id: string } };
  const memberAuth = (await memberLogin.json()) as { token: string; user: { id: string } };

  const prevBillingRes = await fetch(`${baseUrl}/api/admin/billing`, {
    headers: { Authorization: `Bearer ${adminAuth.token}` },
  });
  const prevBilling = (await prevBillingRes.json()) as {
    config: { cryptoPayrEnabled: boolean };
  };

  // Non-admin cannot set CryptoPayr API keys
  const forbiddenSecret = await fetch(`${baseUrl}/api/admin/billing/secrets`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${memberAuth.token}`,
    },
    body: JSON.stringify({ cryptoPayrApiKey: 'cpr_stolen_key' }),
  });
  assert.equal(forbiddenSecret.status, 403);

  const realFetch = globalThis.fetch;
  try {
    // 1. Admin configures CryptoPayr API key & enables gateway
    const secretSaveRes = await realFetch(`${baseUrl}/api/admin/billing/secrets`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminAuth.token}`,
      },
      body: JSON.stringify({
        cryptoPayrApiKey: 'cpr_integ_secret_key_alpha_9999',
      }),
    });
    assert.equal(secretSaveRes.status, 200);
    const secretSaveJson = (await secretSaveRes.json()) as {
      secrets: { cryptoPayrApiKeyConfigured: boolean; cryptoPayrApiKeyMask: string };
      config: { cryptoPayrConfigured: boolean };
    };
    assert.equal(secretSaveJson.secrets.cryptoPayrApiKeyConfigured, true);
    assert.ok(!secretSaveJson.secrets.cryptoPayrApiKeyMask.includes('alpha_9999'));
    assert.equal(secretSaveJson.config.cryptoPayrConfigured, true);

    const enableRes = await realFetch(`${baseUrl}/api/admin/billing/config`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminAuth.token}`,
      },
      body: JSON.stringify({ cryptoPayrEnabled: true }),
    });
    assert.equal(enableRes.status, 200);

    // Public plans endpoint exposes enabled status without leaking secrets
    const plansRes = await realFetch(`${baseUrl}/api/billing/plans`);
    const plansText = await plansRes.text();
    assert.ok(!plansText.includes('cpr_integ_secret_key_alpha_9999'));
    const plansJson = JSON.parse(plansText) as {
      config: { cryptoPayrEnabled: boolean; cryptoPayrConfigured: boolean };
    };
    assert.equal(plansJson.config.cryptoPayrEnabled, true);
    assert.equal(plansJson.config.cryptoPayrConfigured, true);

    // 2. Member creates CryptoPayr checkout (upstream mocked)
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const target =
        typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (target === 'https://cryptopayr.com/api/v1/payment/create') {
        const headers = new Headers(init?.headers);
        assert.equal(headers.get('authorization'), 'Bearer cpr_integ_secret_key_alpha_9999');
        const body = JSON.parse(String(init?.body || '{}')) as { order_id?: string };
        return new Response(
          JSON.stringify({
            id: `cpr_ext_${body.order_id}`,
            checkout_url: `https://cryptopayr.com/payment/cpr_ext_${body.order_id}`,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return realFetch(input, init);
    }) as typeof fetch;

    const checkoutRes = await realFetch(`${baseUrl}/api/billing/checkout/cryptopayr`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${memberAuth.token}`,
      },
      body: JSON.stringify({ planId: 'pro' }),
    });
    assert.equal(checkoutRes.status, 200);
    const checkoutJson = (await checkoutRes.json()) as {
      order: { id: string; method: string; status: string; checkoutUrl: string; amount: number; currency: string };
    };
    assert.equal(checkoutJson.order.method, 'cryptopayr');
    assert.equal(checkoutJson.order.status, 'pending');
    assert.ok(checkoutJson.order.checkoutUrl.startsWith('https://cryptopayr.com/payment/'));

    // 3. Forged webhook fails with 401
    const webhookBody = JSON.stringify({
      order_id: checkoutJson.order.id,
      payment_id: `cpr_ext_${checkoutJson.order.id}`,
      status: 'COMPLETED',
      amount: checkoutJson.order.amount,
      currency: checkoutJson.order.currency,
    });
    const badHook = await realFetch(`${baseUrl}/api/webhooks/cryptopayr`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-CryptoPayr-Signature': 'forged_sig',
      },
      body: webhookBody,
    });
    assert.equal(badHook.status, 401);

    // 4. Valid HMAC-SHA256 webhook (signed with API key) succeeds and activates Pro
    const validSig = cryptoMod
      .createHmac('sha256', 'cpr_integ_secret_key_alpha_9999')
      .update(webhookBody, 'utf8')
      .digest('hex');

    const goodHook = await realFetch(`${baseUrl}/api/webhooks/cryptopayr`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-CryptoPayr-Signature': validSig,
      },
      body: webhookBody,
    });
    assert.equal(goodHook.status, 200);

    const meRes = await realFetch(`${baseUrl}/api/billing/me`, {
      headers: { Authorization: `Bearer ${memberAuth.token}` },
    });
    assert.equal(meRes.status, 200);
    const meJson = (await meRes.json()) as {
      subscription: { tier: string; source: string };
      orders: Array<{ id: string; status: string }>;
    };
    assert.equal(meJson.subscription.tier, 'pro');
    assert.equal(meJson.subscription.source, 'cryptopayr');
    assert.equal(meJson.orders.find((o) => o.id === checkoutJson.order.id)?.status, 'paid');
  } finally {
    globalThis.fetch = realFetch;
    await realFetch(`${baseUrl}/api/admin/users/${encodeURIComponent(memberAuth.user.id)}/subscription`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminAuth.token}`,
      },
      body: JSON.stringify({ planId: 'free', replaceExisting: true }),
    });
    await realFetch(`${baseUrl}/api/admin/billing/secrets`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminAuth.token}`,
      },
      body: JSON.stringify({
        clearCryptoPayrApiKey: true,
        clearCryptoPayrWebhookSecret: true,
      }),
    });
    await realFetch(`${baseUrl}/api/admin/billing/config`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminAuth.token}`,
      },
      body: JSON.stringify({ cryptoPayrEnabled: prevBilling.config.cryptoPayrEnabled }),
    });
  }
});

test('Embed watch proxy returns "Player ne répond pas" with a Recharger button when upstream fails', async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const target =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (target.includes('/film/987654')) {
      return new Response('Upstream error', { status: 502 });
    }
    return realFetch(input, init);
  }) as typeof fetch;

  try {
    const res = await realFetch(`${baseUrl}/api/public/watch/film/987654`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('cache-control') || '', /no-store/);
    const html = await res.text();
    assert.match(html, /Player ne répond pas/);
    assert.ok(!html.includes('Embed ne répond pas'));
    assert.match(html, />Recharger<\/button>/);
    assert.match(html, /window\.location\.reload\(\)/);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('Top de la semaine (/api/home week) ranks by total plays across guests and members', async () => {
  const uniqueFilmId = String(910000 + (Date.now() % 80000));
  const uniqueTitle = `Film Invite Populaire ${uniqueFilmId}`;
  const browserHeaders = {
    'Content-Type': 'application/json',
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/126.0.0.0 Safari/537.36',
  };

  // Launch 3 times as an anonymous guest via /api/player/open
  for (let i = 0; i < 3; i++) {
    const openRes = await fetch(`${baseUrl}/api/player/open`, {
      method: 'POST',
      headers: browserHeaders,
      body: JSON.stringify({
        item: {
          id: uniqueFilmId,
          titre: uniqueTitle,
          poster: 'https://image.tmdb.org/t/p/w500/example.jpg',
          qualite: 'HD',
          langue: 'VF',
          item_type: 'film',
          saison: null,
        },
        tmdb: '12345',
        season: 1,
        episode: 1,
      }),
    });
    assert.equal(openRes.status, 200);
  }

  // Launch 2 more times via /api/analytics/play (guest)
  for (let i = 0; i < 2; i++) {
    const playRes = await fetch(`${baseUrl}/api/analytics/play`, {
      method: 'POST',
      headers: browserHeaders,
      body: JSON.stringify({
        itemType: 'film',
        itemId: uniqueFilmId,
        title: uniqueTitle,
        poster: 'https://image.tmdb.org/t/p/w500/example.jpg',
      }),
    });
    assert.equal(playRes.status, 200);
  }

  const homeRes = await fetch(`${baseUrl}/api/home`);
  assert.equal(homeRes.status, 200);
  const homeJson = (await homeRes.json()) as {
    week: Array<{ item: { id: string; titre: string; item_type: string }; plays: number }>;
  };
  assert.equal(homeJson.week.length, 10);
  const found = homeJson.week.find((entry) => entry.item.id === uniqueFilmId);
  assert.ok(found, 'Expected guest-played film to appear in /api/home week ranking');
  assert.ok(found.plays >= 5, `Expected at least 5 plays, got ${found.plays}`);

  // Verify descending sort order by plays
  for (let i = 1; i < homeJson.week.length; i++) {
    assert.ok(
      homeJson.week[i - 1].plays >= homeJson.week[i].plays,
      'Expected week ranking to be sorted descending by total plays'
    );
  }

  // Admin can hide and re-show Top 10 plays count via /api/admin/settings/site
  const adminRes = await fetch(`${baseUrl}/api/auth/demo-login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'admin' }),
  });
  const adminAuth = (await adminRes.json()) as { token: string };

  try {
    const hideRes = await fetch(`${baseUrl}/api/admin/settings/site`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminAuth.token}`,
      },
      body: JSON.stringify({ showTopWeekPlays: false }),
    });
    assert.equal(hideRes.status, 200);
    const hideJson = (await hideRes.json()) as { site: { showTopWeekPlays?: boolean } };
    assert.equal(hideJson.site.showTopWeekPlays, false);

    const cfgHiddenRes = await fetch(`${baseUrl}/api/site/config`);
    assert.equal(cfgHiddenRes.status, 200);
    const cfgHidden = (await cfgHiddenRes.json()) as { showTopWeekPlays?: boolean };
    assert.equal(cfgHidden.showTopWeekPlays, false);
  } finally {
    await fetch(`${baseUrl}/api/admin/settings/site`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminAuth.token}`,
      },
      body: JSON.stringify({ showTopWeekPlays: true }),
    });
  }
});

test('Admin Top de la semaine section supports hiding popular titles (auto-promotion), custom title/description, visibility toggle, and restore', async () => {
  const adminRes = await fetch(`${baseUrl}/api/auth/demo-login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'admin' }),
  });
  const adminAuth = (await adminRes.json()) as { token: string };

  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${adminAuth.token}`,
  };

  // Seed a highly played title so it definitely ranks in Top 10
  const promoFilmId = String(920000 + (Date.now() % 70000));
  const promoTitle = `Film Tres Populaire ${promoFilmId}`;
  const browserHeaders = {
    'Content-Type': 'application/json',
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/126.0.0.0 Safari/537.36',
  };
  for (let i = 0; i < 6; i++) {
    await fetch(`${baseUrl}/api/analytics/play`, {
      method: 'POST',
      headers: browserHeaders,
      body: JSON.stringify({
        itemType: 'film',
        itemId: promoFilmId,
        title: promoTitle,
        poster: 'https://image.tmdb.org/t/p/w500/example.jpg',
      }),
    });
  }

  try {
    // 1. Admin list includes builtin_top_week + live topWeekPreview
    const listRes = await fetch(`${baseUrl}/api/admin/home-sections`, {
      headers: { Authorization: `Bearer ${adminAuth.token}` },
    });
    assert.equal(listRes.status, 200);
    const listJson = (await listRes.json()) as {
      sections: Array<{ id: string; sourceMode: string; title: string; excludedItems?: unknown[] }>;
      topWeekPreview?: Array<{ item: { id: string; item_type: string; titre: string; poster: string | null }; plays: number }>;
    };
    const builtinTop = listJson.sections.find((s) => s.id === 'builtin_top_week');
    assert.ok(builtinTop, 'Expected builtin_top_week to exist in admin home sections');
    assert.equal(builtinTop.sourceMode, 'top_week');
    assert.ok(
      listJson.topWeekPreview?.some((e) => e.item.id === promoFilmId),
      'Expected highly played film in topWeekPreview'
    );

    // 2. Hide promoFilmId from Top 10 and customize title & description
    const updateRes = await fetch(`${baseUrl}/api/admin/home-sections/builtin_top_week`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        title: 'Top 10 Tendances',
        description: 'Classement personnalisé cette semaine',
        viewAllLabel: 'Voir le catalogue',
        viewAllPath: '/catalogue',
        enabled: true,
        order: 40,
        sourceMode: 'top_week',
        excludedItems: [
          {
            item_type: 'film',
            id: promoFilmId,
            titre: promoTitle,
            poster: 'https://image.tmdb.org/t/p/w500/example.jpg',
          },
        ],
      }),
    });
    assert.equal(updateRes.status, 200);
    const updateJson = (await updateRes.json()) as {
      topWeekPreview?: Array<{ item: { id: string } }>;
    };
    assert.equal(
      updateJson.topWeekPreview?.some((e) => e.item.id === promoFilmId),
      false,
      'Hidden film must no longer appear in topWeekPreview'
    );

    // Public /api/home reflects hidden item, keeps 10 entries, exposes custom title/description, and strips excludedItems
    const homeAfterHideRes = await fetch(`${baseUrl}/api/home`);
    assert.equal(homeAfterHideRes.status, 200);
    const homeAfterHide = (await homeAfterHideRes.json()) as {
      week: Array<{ item: { id: string } }>;
      topWeekSection?: {
        title: string;
        description: string;
        viewAllLabel?: string;
        viewAllPath?: string;
        enabled: boolean;
        order: number;
        excludedItems?: unknown;
      } | null;
    };
    assert.equal(homeAfterHide.week.length, 10);
    assert.equal(
      homeAfterHide.week.some((e) => e.item.id === promoFilmId),
      false,
      'Hidden film must be excluded from public /api/home week'
    );
    assert.equal(homeAfterHide.topWeekSection?.title, 'Top 10 Tendances');
    assert.equal(homeAfterHide.topWeekSection?.description, 'Classement personnalisé cette semaine');
    assert.equal(homeAfterHide.topWeekSection?.order, 40);
    assert.equal(homeAfterHide.topWeekSection?.excludedItems, undefined);

    // 3. Toggle visibility off -> /api/home returns empty week and topWeekSection.enabled === false
    const disableRes = await fetch(`${baseUrl}/api/admin/home-sections/builtin_top_week`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        title: 'Top 10 Tendances',
        description: 'Classement personnalisé cette semaine',
        enabled: false,
        order: 40,
        sourceMode: 'top_week',
        excludedItems: [],
      }),
    });
    assert.equal(disableRes.status, 200);

    const homeDisabledRes = await fetch(`${baseUrl}/api/home`);
    const homeDisabled = (await homeDisabledRes.json()) as {
      week: unknown[];
      topWeekSection?: { enabled: boolean } | null;
    };
    assert.equal(homeDisabled.topWeekSection?.enabled, false);
    assert.equal(homeDisabled.week.length, 0);

    // 4. Delete builtin_top_week then restore via restore-builtin
    const delRes = await fetch(`${baseUrl}/api/admin/home-sections/builtin_top_week`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminAuth.token}` },
    });
    assert.equal(delRes.status, 200);
    const delJson = (await delRes.json()) as { builtinTopWeekDeleted?: boolean };
    assert.equal(delJson.builtinTopWeekDeleted, true);

    const restoreRes = await fetch(`${baseUrl}/api/admin/home-sections/restore-builtin`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ target: 'top_week' }),
    });
    assert.equal(restoreRes.status, 200);
    const restoreJson = (await restoreRes.json()) as {
      builtinTopWeekDeleted?: boolean;
      section: { id: string; enabled: boolean; title: string };
    };
    assert.equal(restoreJson.builtinTopWeekDeleted, false);
    assert.equal(restoreJson.section.id, 'builtin_top_week');
    assert.equal(restoreJson.section.enabled, true);
  } finally {
    await fetch(`${baseUrl}/api/admin/home-sections/restore-builtin`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ target: 'top_week' }),
    });
  }
});

test('Detail API parses providerDownloads for films & series episodes (direct links, unsafe URL filtering)', async () => {
  const realFetch = globalThis.fetch;
  const adminLogin = await realFetch(`${baseUrl}/api/auth/demo-login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'admin' }),
  });
  const adminAuth = (await adminLogin.json()) as { token: string };

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const target =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;

    if (target.startsWith('https://core-api.example.com/provider_details.php')) {
      const parsed = new URL(target);
      const id = parsed.searchParams.get('id');
      const type = parsed.searchParams.get('type');

      if (type === 'film' && id === '9524') {
        return new Response(
          JSON.stringify({
            success: true,
            item: {
              id: 9524,
              titre: 'Film Providers Test',
              description: 'Test film',
              qualite: 'HD',
              langue: 'VFQ',
              type: 'film',
              visible: 1,
            },
            cast: [],
            related: [],
            players: [
              {
                lang: 'default, vfq',
                provider: 'uqload',
                link: 'https://uqload.vc/d/7x2j5qtzk9ar.html',
              },
              {
                lang: 'default, vfq',
                provider: 'playmogo',
                link: 'https://playmogo.com/d/cdudth6sz4fx',
              },
              {
                lang: 'vf',
                provider: 'badprovider',
                link: 'javascript:alert(1)',
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (type === 'serie' && id === '9781') {
        return new Response(
          JSON.stringify({
            success: true,
            item: {
              id: 9781,
              titre: 'Toronto: Section Criminelle',
              description: '',
              qualite: 'HD',
              langue: 'VOSTFR',
              type: 'serie',
              visible: 1,
            },
            cast: [],
            related: [],
            episodes: [
              {
                saison: 4,
                episode: 1,
                episode_id: 5622116,
                titre: 'Épisode 1',
                url: '/serie//4/1',
                players: [
                  {
                    lang: 'vostfr',
                    provider: 'uqload',
                    link: 'https://uqload.vc/d/mrl6z0qbuvul.html',
                  },
                ],
              },
              {
                saison: 4,
                episode: 2,
                episode_id: 5622118,
                titre: 'Épisode 2',
                url: '/serie//4/2',
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
    }

    return realFetch(input, init);
  }) as typeof fetch;

  try {
    const saveRes = await realFetch(`${baseUrl}/api/admin/settings/core-apis`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminAuth.token}`,
      },
      body: JSON.stringify({
        catalogueApiUrl: '/api/korotoko.php',
        sliderApiUrl: '/api/api_slider.php',
        detailApiUrl: 'https://core-api.example.com/provider_details.php',
      }),
    });
    assert.equal(saveRes.status, 200);

    // Guest requests film detail -> gets direct providerDownloads (unsafe javascript: link filtered out)
    const filmRes = await realFetch(`${baseUrl}/api/details/film/9524`);
    assert.equal(filmRes.status, 200);
    const filmJson = (await filmRes.json()) as {
      providerDownloads?: Array<{ provider: string; lang?: string; link: string }>;
    };
    assert.equal(filmJson.providerDownloads?.length, 2);
    assert.deepEqual(filmJson.providerDownloads?.[0], {
      provider: 'uqload',
      lang: 'default, vfq',
      link: 'https://uqload.vc/d/7x2j5qtzk9ar.html',
    });
    assert.deepEqual(filmJson.providerDownloads?.[1], {
      provider: 'playmogo',
      lang: 'default, vfq',
      link: 'https://playmogo.com/d/cdudth6sz4fx',
    });

    // Guest requests series detail -> episode 1 preserves episodeId + providerDownloads, episode 2 has none
    const serieRes = await realFetch(`${baseUrl}/api/details/serie/9781`);
    assert.equal(serieRes.status, 200);
    const serieJson = (await serieRes.json()) as {
      episodes: Array<{
        saison: number;
        episode: number;
        episodeId?: number | null;
        providerDownloads?: Array<{ provider: string; lang?: string; link: string }>;
      }>;
    };
    const ep1 = serieJson.episodes.find((e) => e.saison === 4 && e.episode === 1);
    const ep2 = serieJson.episodes.find((e) => e.saison === 4 && e.episode === 2);
    assert.ok(ep1);
    assert.equal(ep1.episodeId, 5622116);
    assert.deepEqual(ep1.providerDownloads, [
      {
        provider: 'uqload',
        lang: 'vostfr',
        link: 'https://uqload.vc/d/mrl6z0qbuvul.html',
      },
    ]);
    assert.ok(ep2);
    assert.equal(ep2.episodeId, 5622118);
    assert.equal(ep2.providerDownloads?.length ?? 0, 0);
  } finally {
    globalThis.fetch = realFetch;
    await realFetch(`${baseUrl}/api/admin/settings/core-apis`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminAuth.token}`,
      },
      body: JSON.stringify({
        catalogueApiUrl: '/api/korotoko.php',
        sliderApiUrl: '/api/api_slider.php',
        detailApiUrl: '/details_api.php',
      }),
    });
  }
});

test('Admin downloadSmartlink config validates URLs and enforces audience targeting', async () => {
  const { createDefaultAdsConfig, updateAdsConfig } = await import('../src/server/adsStore.ts');
  const [memberLogin, adminLogin] = await Promise.all([
    fetch(`${baseUrl}/api/auth/demo-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'member' }),
    }),
    fetch(`${baseUrl}/api/auth/demo-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'admin' }),
    }),
  ]);
  const memberAuth = (await memberLogin.json()) as { token: string };
  const adminAuth = (await adminLogin.json()) as { token: string };

  try {
    // Reject local/loopback downloadSmartlink URL
    const badRes = await fetch(`${baseUrl}/api/admin/ads`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminAuth.token}`,
      },
      body: JSON.stringify({
        downloadSmartlink: {
          enabled: true,
          url: 'http://127.0.0.1/internal',
        },
      }),
    });
    assert.equal(badRes.status, 400);

    // Save valid downloadSmartlink for guests_and_free
    const okRes = await fetch(`${baseUrl}/api/admin/ads`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminAuth.token}`,
      },
      body: JSON.stringify({
        downloadSmartlink: {
          enabled: true,
          url: 'https://dl-ads.example.com/smart',
          audience: 'guests_and_free',
          triggerMode: 'per_item',
          cooldownMinutes: 20,
          noticeMessage: 'Pub avant Providers Download',
        },
      }),
    });
    assert.equal(okRes.status, 200);

    // Guest receives downloadSmartlink
    const guestAds = (await (await fetch(`${baseUrl}/api/ads/config`)).json()) as {
      downloadSmartlink: { enabled: boolean; url: string; noticeMessage: string } | null;
    };
    assert.equal(guestAds.downloadSmartlink?.enabled, true);
    assert.equal(guestAds.downloadSmartlink?.url, 'https://dl-ads.example.com/smart');
    assert.equal(guestAds.downloadSmartlink?.noticeMessage, 'Pub avant Providers Download');

    // Free member receives downloadSmartlink
    const memberAds = (await (
      await fetch(`${baseUrl}/api/ads/config`, {
        headers: { Authorization: `Bearer ${memberAuth.token}` },
      })
    ).json()) as {
      downloadSmartlink: { url: string } | null;
    };
    assert.equal(memberAds.downloadSmartlink?.url, 'https://dl-ads.example.com/smart');

    // Admin does NOT receive downloadSmartlink normally
    const adminAds = (await (
      await fetch(`${baseUrl}/api/ads/config`, {
        headers: { Authorization: `Bearer ${adminAuth.token}` },
      })
    ).json()) as {
      downloadSmartlink: { url: string } | null;
    };
    assert.equal(adminAds.downloadSmartlink, null);

    // Admin with ?previewGuest=1 receives guest preview config
    const adminPreviewAds = (await (
      await fetch(`${baseUrl}/api/ads/config?previewGuest=1`, {
        headers: { Authorization: `Bearer ${adminAuth.token}` },
      })
    ).json()) as {
      downloadSmartlink: { url: string } | null;
    };
    assert.equal(adminPreviewAds.downloadSmartlink?.url, 'https://dl-ads.example.com/smart');

    // Non-admin member cannot spoof ?previewGuest=1 when audience is guests-only
    const guestsOnlyRes = await fetch(`${baseUrl}/api/admin/ads`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminAuth.token}`,
      },
      body: JSON.stringify({
        downloadSmartlink: {
          enabled: true,
          url: 'https://dl-ads.example.com/smart',
          audience: 'guests',
        },
      }),
    });
    assert.equal(guestsOnlyRes.status, 200);

    const memberSpoofAds = (await (
      await fetch(`${baseUrl}/api/ads/config?previewGuest=1`, {
        headers: { Authorization: `Bearer ${memberAuth.token}` },
      })
    ).json()) as {
      downloadSmartlink: { url: string } | null;
    };
    assert.equal(memberSpoofAds.downloadSmartlink, null);
  } finally {
    updateAdsConfig(createDefaultAdsConfig());
  }
});

test('All BO parameter save endpoints succeed cleanly without hanging/5xx and malformed JSON returns 400/413 instead of 500/dropped socket', async () => {
  const { createDefaultAdsConfig, updateAdsConfig } = await import('../src/server/adsStore.ts');
  const { createDefaultTvConfig, updateTvAdminConfig, clearTvCache } = await import(
    '../src/server/tvStore.ts'
  );
  const { resetSiteNavigation } = await import('../src/server/customModulesStore.ts');

  const adminLogin = await fetch(`${baseUrl}/api/auth/demo-login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'admin' }),
  });
  assert.equal(adminLogin.status, 200);
  const adminAuth = (await adminLogin.json()) as { token: string };
  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${adminAuth.token}`,
  };

  // Malformed JSON should return 400 (never drop socket / 500)
  const malformedRes = await fetch(`${baseUrl}/api/admin/settings/site`, {
    method: 'PUT',
    headers,
    body: '{"siteName": ',
  });
  assert.equal(malformedRes.status, 400);
  const malformedJson = (await malformedRes.json()) as { error?: string };
  assert.ok(malformedJson.error);

  // Oversized JSON (> 4mb) should return 413 cleanly
  const hugePayload = JSON.stringify({ siteName: 'A', pad: 'x'.repeat(4_500_000) });
  const largeRes = await fetch(`${baseUrl}/api/admin/settings/site`, {
    method: 'PUT',
    headers,
    body: hugePayload,
  });
  assert.equal(largeRes.status, 413);

  try {
    // Non-blocking PUT /api/admin/tv even when upstream IPTV network fails/errors
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const target =
        typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (target.startsWith('https://iptv-org.github.io/')) {
        throw new Error('Simulated upstream outage');
      }
      return realFetch(input, init);
    }) as typeof fetch;

    try {
      const started = Date.now();
      const tvSaveRes = await realFetch(`${baseUrl}/api/admin/tv`, {
        method: 'PUT',
        headers,
        body: JSON.stringify({
          enabled: true,
          menuLabel: 'TV Test',
          defaultCountry: 'FR',
          sourceMode: 'iptv_org',
          hideNsfw: true,
          allowGuestAccess: true,
          allowStreamProxy: true,
          syncMenu: true,
        }),
      });
      const elapsed = Date.now() - started;
      assert.equal(tvSaveRes.status, 200);
      assert.ok(elapsed < 2000, `PUT /api/admin/tv should be non-blocking (took ${elapsed}ms)`);
    } finally {
      globalThis.fetch = realFetch;
    }

    // Core BO parameter save endpoints
    const saves: Array<{ method: 'PUT' | 'POST'; path: string; body: unknown }> = [
      {
        method: 'PUT',
        path: '/api/admin/settings/site',
        body: { siteName: 'StreamWall', faviconUrl: '/favicon.ico', showTopWeekPlays: true },
      },
      {
        method: 'PUT',
        path: '/api/admin/settings/runtime-mode',
        body: { runtimeMode: 'debug', inspectRedirectUrl: 'https://www.google.com' },
      },
      {
        method: 'PUT',
        path: '/api/admin/settings/origin',
        body: { origin: 'https://streamwall.behoririka.mg' },
      },
      {
        method: 'PUT',
        path: '/api/admin/settings/core-apis',
        body: {
          catalogueApiUrl: '/api/korotoko.php',
          sliderApiUrl: '/api/api_slider.php',
          detailApiUrl: '/details_api.php',
        },
      },
      {
        method: 'PUT',
        path: '/api/admin/settings/embed-provider',
        body: { embedProvider: 'https://streamwall.behoririka.mg/' },
      },
      {
        method: 'PUT',
        path: '/api/admin/settings/tmdb',
        body: { tmdbApiKey: 'abc1234567890def' },
      },
      {
        method: 'PUT',
        path: '/api/admin/settings/players',
        body: {
          player_guest_film: '/film/{id}',
          player_member_film: '/film/{id}',
          player_pro_film: '/film/{id}',
          player_guest_serie: '/tvs/{id}/{s}/{e}',
          player_member_serie: '/tvs/{id}/{s}/{e}',
          player_pro_serie: '/tvs/{id}/{s}/{e}',
        },
      },
      {
        method: 'PUT',
        path: '/api/admin/settings/film-download',
        body: {
          apiUrl: 'https://streamwall.behoririka.mg/api/api_f.php',
          message: 'Réservé aux membres Pro.',
        },
      },
      {
        method: 'PUT',
        path: '/api/admin/settings/smtp',
        body: {
          provider: 'smtp',
          enabled: false,
          host: 'smtp.example.com',
          port: 587,
          secure: false,
          fromName: 'StreamWall',
          fromEmail: 'noreply@example.com',
          requireSignupConfirmation: false,
        },
      },
      {
        method: 'PUT',
        path: '/api/admin/notifications/guest-player-notice',
        body: {
          enabled: false,
          message: 'Connectez-vous pour plus de lecteurs',
          ctaLabel: 'Connexion',
          ctaPath: '/auth',
        },
      },
      {
        method: 'PUT',
        path: '/api/admin/ads',
        body: {
          enabled: false,
          excludeAdminRoutes: true,
          audience: 'guests_and_free',
          smartlink: { enabled: false, url: '' },
          downloadSmartlink: { enabled: false, url: '' },
        },
      },
      {
        method: 'PUT',
        path: '/api/admin/billing/config',
        body: {
          cryptoGateEnabled: false,
          cryptoPayrEnabled: false,
          manualPaymentEnabled: true,
          defaultCurrency: 'EUR',
        },
      },
      {
        method: 'PUT',
        path: '/api/admin/privacy',
        body: {
          title: 'Confidentialité & Sécurité',
          subtitle: 'Politique de protection des données',
        },
      },
    ];

    for (const s of saves) {
      const r = await fetch(`${baseUrl}${s.path}`, {
        method: s.method,
        headers,
        body: JSON.stringify(s.body),
      });
      assert.equal(r.status, 200, `Expected 200 on ${s.method} ${s.path}, got ${r.status}`);
    }
  } finally {
    updateAdsConfig(createDefaultAdsConfig());
    updateTvAdminConfig(createDefaultTvConfig());
    resetSiteNavigation();
    clearTvCache();
    restoreSeededDbForTest();
  }
});

test('Admin Brevo verification endpoint validates admin auth and inspects senders/domains', async () => {
  const realFetch = globalThis.fetch;
  try {
    // 1. Unauthenticated request is rejected
    const unauth = await fetch(`${baseUrl}/api/admin/settings/smtp/brevo-verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ brevoApiKey: 'xkeysib-test', fromEmail: 'noreply@example.com' }),
    });
    assert.equal(unauth.status, 403);

    // 2. Admin diagnostic call with mocked Brevo upstream
    const loginRes = await fetch(`${baseUrl}/api/auth/demo-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'admin' }),
    });
    assert.equal(loginRes.status, 200);
    const { token } = (await loginRes.json()) as { token: string };

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url === 'https://api.brevo.com/v3/senders') {
        return new Response(
          JSON.stringify({
            senders: [{ id: 1, name: 'Streamwall', email: 'owner@gmail.com', active: true }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url === 'https://api.brevo.com/v3/senders/domains') {
        return new Response(JSON.stringify({ domains: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === 'https://api.brevo.com/v3/account') {
        return new Response(JSON.stringify({ email: 'owner@gmail.com' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return realFetch(input, init);
    }) as typeof fetch;

    const badSenderRes = await realFetch(`${baseUrl}/api/admin/settings/smtp/brevo-verify`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        brevoApiKey: 'xkeysib-integration-unit-key',
        fromEmail: 'noreply@unverified.cc',
      }),
    });
    assert.equal(badSenderRes.status, 200);
    const badJson = (await badSenderRes.json()) as {
      ok: boolean;
      keyValid: boolean;
      senderValid: boolean;
      activeSenders: Array<{ email: string }>;
    };
    assert.equal(badJson.keyValid, true);
    assert.equal(badJson.senderValid, false);
    assert.equal(badJson.ok, false);
    assert.equal(badJson.activeSenders[0]?.email, 'owner@gmail.com');

    const okSenderRes = await realFetch(`${baseUrl}/api/admin/settings/smtp/brevo-verify`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        brevoApiKey: 'xkeysib-integration-unit-key',
        fromEmail: 'owner@gmail.com',
      }),
    });
    assert.equal(okSenderRes.status, 200);
    const okJson = (await okSenderRes.json()) as { ok: boolean; senderValid: boolean };
    assert.equal(okJson.ok, true);
    assert.equal(okJson.senderValid, true);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('Requests and broken reports send status emails according to admin config', async () => {
  const { getAdminSmtpStatus, updateAdminSmtpConfig } = await import('../src/server/mailer.ts');
  const { resetRateLimitsForTest } = await import('../src/server/security.ts');
  resetRateLimitsForTest();
  const prevSmtp = getAdminSmtpStatus();
  const realFetch = globalThis.fetch;
  const sentEmails: Array<{ to: string[]; subject: string; html: string }> = [];

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (url === 'https://api.resend.com/emails') {
      const payload = JSON.parse(String(init?.body ?? '{}')) as {
        to?: string[];
        subject?: string;
        html?: string;
      };
      sentEmails.push({
        to: payload.to ?? [],
        subject: payload.subject ?? '',
        html: payload.html ?? '',
      });
      return new Response(JSON.stringify({ id: `req-status-mail-${sentEmails.length}` }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return realFetch(input, init);
  }) as typeof fetch;

  try {
    const adminLogin = await realFetch(`${baseUrl}/api/auth/demo-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'admin' }),
    });
    assert.equal(adminLogin.status, 200);
    const adminAuth = (await adminLogin.json()) as { token: string };

    const memberLogin = await realFetch(`${baseUrl}/api/auth/demo-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'member' }),
    });
    assert.equal(memberLogin.status, 200);
    const memberAuth = (await memberLogin.json()) as {
      token: string;
      user: { email: string };
    };

    // Configure Resend + statusNotifications via Admin API
    const saveSmtpRes = await realFetch(`${baseUrl}/api/admin/settings/smtp`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminAuth.token}`,
      },
      body: JSON.stringify({
        provider: 'resend',
        enabled: true,
        resendApiKey: 're_integration_status_test',
        fromEmail: 'noreply@example.com',
        fromName: 'StreamWall',
        statusNotifications: {
          requestsEnabled: true,
          requestStatuses: ['in_progress', 'added'],
          reportsEnabled: true,
          reportStatuses: ['resolved'],
        },
      }),
    });
    assert.equal(saveSmtpRes.status, 200);
    const saveSmtpJson = (await saveSmtpRes.json()) as {
      smtp: {
        statusNotifications?: {
          requestsEnabled: boolean;
          requestStatuses: string[];
          reportsEnabled: boolean;
          reportStatuses: string[];
        };
      };
    };
    assert.deepEqual(saveSmtpJson.smtp.statusNotifications, {
      requestsEnabled: true,
      requestStatuses: ['in_progress', 'added'],
      reportsEnabled: true,
      reportStatuses: ['resolved'],
    });

    // Member creates a content request (initial status = 'pending' -> should NOT send email)
    const createReqRes = await realFetch(`${baseUrl}/api/requests`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${memberAuth.token}`,
      },
      body: JSON.stringify({
        mediaType: 'movie',
        title: `Test Email Film ${Date.now()}`,
        year: 2025,
      }),
    });
    assert.equal(createReqRes.status, 200);
    const { request: createdReq } = (await createReqRes.json()) as { request: { id: string } };

    // Member submits a broken report (initial status = 'pending' -> should NOT send email)
    const createRepRes = await realFetch(`${baseUrl}/api/reports/broken`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${memberAuth.token}`,
      },
      body: JSON.stringify({
        itemType: 'film',
        itemId: '9524',
        itemTitle: 'Film Test Signalement',
        reason: 'Lecteur HS',
      }),
    });
    assert.equal(createRepRes.status, 200);
    const { report: createdRep } = (await createRepRes.json()) as { report: { id: string } };

    await new Promise((r) => setTimeout(r, 30));
    assert.equal(sentEmails.length, 0);

    // Admin updates request -> 'in_progress' (enabled -> sends 1 email)
    const updReqRes = await realFetch(`${baseUrl}/api/admin/requests/${createdReq.id}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminAuth.token}`,
      },
      body: JSON.stringify({ status: 'in_progress', adminNote: 'Encodage en cours' }),
    });
    assert.equal(updReqRes.status, 200);

    // Admin updates report -> 'rejected' (excluded -> sends 0 email)
    const rejRepRes = await realFetch(`${baseUrl}/api/admin/reports/${createdRep.id}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminAuth.token}`,
      },
      body: JSON.stringify({ status: 'rejected', adminNote: 'Lien vérifié OK' }),
    });
    assert.equal(rejRepRes.status, 200);

    // Admin updates report -> 'resolved' (enabled -> sends 2nd email)
    const resRepRes = await realFetch(`${baseUrl}/api/admin/reports/${createdRep.id}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminAuth.token}`,
      },
      body: JSON.stringify({ status: 'resolved', adminNote: 'Lien réparé' }),
    });
    assert.equal(resRepRes.status, 200);

    await new Promise((r) => setTimeout(r, 60));
    assert.equal(sentEmails.length, 2);
    assert.ok(sentEmails[0].to.includes(memberAuth.user.email));
    assert.ok(sentEmails[0].html.includes('En cours d’ajout'));
    assert.ok(sentEmails[1].to.includes(memberAuth.user.email));
    assert.ok(sentEmails[1].html.includes('Corrigé / Résolu'));
  } finally {
    globalThis.fetch = realFetch;
    updateAdminSmtpConfig({
      provider: prevSmtp.provider,
      enabled: prevSmtp.enabled,
      fromName: prevSmtp.fromName,
      fromEmail: prevSmtp.fromEmail,
      clearResendApiKey: true,
      statusNotifications: prevSmtp.statusNotifications,
    });
    restoreSeededDbForTest();
  }
});

test('Download analytics tracks providers and Link Protect unlock without admin leaks', async () => {
  const { encryptProtectedLink } = await import('../src/server/linkProtectService.ts');
  const { resetRateLimitsForTest } = await import('../src/server/security.ts');
  resetRateLimitsForTest();

  try {
    const adminLogin = await fetch(`${baseUrl}/api/auth/demo-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'admin' }),
    });
    assert.equal(adminLogin.status, 200);
    const adminAuth = (await adminLogin.json()) as { token: string };

    const memberLogin = await fetch(`${baseUrl}/api/auth/demo-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'member' }),
    });
    assert.equal(memberLogin.status, 200);
    const memberAuth = (await memberLogin.json()) as { token: string };

    // Non-admin cannot read download analytics report
    const forbidden = await fetch(`${baseUrl}/api/admin/analytics/downloads?period=today`, {
      headers: { Authorization: `Bearer ${memberAuth.token}` },
    });
    assert.equal(forbidden.status, 403);

    const beforeRes = await fetch(`${baseUrl}/api/admin/analytics/downloads?period=today`, {
      headers: { Authorization: `Bearer ${adminAuth.token}` },
    });
    assert.equal(beforeRes.status, 200);
    const before = (await beforeRes.json()) as {
      totalClicks: number;
      linkProtectClicks: number;
      providerClicks: number;
    };

    const uniqueFilmId = String(980000 + (Date.now() % 10000));

    // 1. Provider download tracked by member (2 clicks, same user -> 1 unique person for providers)
    for (const provider of ['uqload', 'playmogo']) {
      const trackRes = await fetch(`${baseUrl}/api/analytics/download`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${memberAuth.token}`,
        },
        body: JSON.stringify({
          channel: 'providers',
          provider,
          itemType: 'film',
          itemId: uniqueFilmId,
          title: 'Film Telechargement Test',
        }),
      });
      assert.equal(trackRes.status, 200);
    }

    // 2. Link Protect real CAPTCHA unlock tracked server-side as 'link_protect' by admin
    const protectedToken = encryptProtectedLink({
      url: 'https://1fichier.com/?testdownload123',
      filename: 'Film.Telechargement.Test.1080p.mkv',
      quality: '1080p',
      filmId: Number(uniqueFilmId),
    });
    assert.ok(protectedToken);

    const inspectRes = await fetch(
      `${baseUrl}/api/linprotect/inspect?token=${encodeURIComponent(protectedToken)}`,
      { headers: { Authorization: `Bearer ${adminAuth.token}` } }
    );
    assert.equal(inspectRes.status, 200);
    const inspectJson = (await inspectRes.json()) as {
      challenge: { captchaToken: string };
    };
    const captchaAnswer = peekCaptchaAnswerForTest(inspectJson.challenge.captchaToken);
    assert.ok(captchaAnswer);

    const unlockRes = await fetch(`${baseUrl}/api/linprotect/unlock`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminAuth.token}`,
      },
      body: JSON.stringify({
        token: protectedToken,
        humanChecked: true,
        captchaToken: inspectJson.challenge.captchaToken,
        captchaAnswer,
        meta: {
          itemType: 'film',
          itemId: uniqueFilmId,
          title: 'Film Telechargement Test',
        },
      }),
    });
    assert.equal(unlockRes.status, 200);

    const afterRes = await fetch(`${baseUrl}/api/admin/analytics/downloads?period=today`, {
      headers: { Authorization: `Bearer ${adminAuth.token}` },
    });
    assert.equal(afterRes.status, 200);
    const after = (await afterRes.json()) as {
      totalClicks: number;
      linkProtectClicks: number;
      providerClicks: number;
      topItems: Array<{
        itemId: string;
        totalClicks: number;
        linkProtectClicks: number;
        providerClicks: number;
        uniqueDownloaders: number;
        providersBreakdown: Record<string, number>;
      }>;
    };

    assert.equal(after.totalClicks - before.totalClicks, 3);
    assert.equal(after.linkProtectClicks - before.linkProtectClicks, 1);
    assert.equal(after.providerClicks - before.providerClicks, 2);

    const item = after.topItems.find((i) => i.itemId === uniqueFilmId);
    assert.ok(item);
    assert.equal(item.totalClicks, 3);
    assert.equal(item.linkProtectClicks, 1);
    assert.equal(item.providerClicks, 2);
    assert.equal(item.uniqueDownloaders, 2);
    assert.equal(item.providersBreakdown.uqload, 1);
    assert.equal(item.providersBreakdown.playmogo, 1);
  } finally {
    restoreSeededDbForTest();
  }
});

test('Admin can edit site text logo, upload a sized PNG logo file, and unsafe SVG is rejected', async () => {
  const { resetRateLimitsForTest } = await import('../src/server/security.ts');
  resetRateLimitsForTest();

  try {
    const adminLogin = await fetch(`${baseUrl}/api/auth/demo-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'admin' }),
    });
    assert.equal(adminLogin.status, 200);
    const adminAuth = (await adminLogin.json()) as { token: string };

    // 1. Update editable text logo
    const textSaveRes = await fetch(`${baseUrl}/api/admin/settings/site`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminAuth.token}`,
      },
      body: JSON.stringify({
        siteName: 'MonCineHD',
        logoMode: 'text',
        logoText: 'MonCiné HD',
        logoHeight: 36,
      }),
    });
    assert.equal(textSaveRes.status, 200);
    const textSaveJson = (await textSaveRes.json()) as {
      site: { siteName: string; logoMode: string; logoText: string; logoHeight: number };
    };
    assert.equal(textSaveJson.site.siteName, 'MonCineHD');
    assert.equal(textSaveJson.site.logoMode, 'text');
    assert.equal(textSaveJson.site.logoText, 'MonCiné HD');
    assert.equal(textSaveJson.site.logoHeight, 36);

    // 2. Reject unsafe SVG containing <script>
    const badSvgDataUrl = `data:image/svg+xml;base64,${Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'
    ).toString('base64')}`;
    const badSvgRes = await fetch(`${baseUrl}/api/admin/settings/site`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminAuth.token}`,
      },
      body: JSON.stringify({
        siteName: 'MonCineHD',
        logoMode: 'image',
        logoUploadDataUrl: badSvgDataUrl,
        logoHeight: 40,
      }),
    });
    assert.equal(badSvgRes.status, 400);

    // 3. Upload valid 1x1 PNG logo & serve at /api/site/logo
    const pngBase64 =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
    const imgSaveRes = await fetch(`${baseUrl}/api/admin/settings/site`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminAuth.token}`,
      },
      body: JSON.stringify({
        siteName: 'MonCineHD',
        logoMode: 'image',
        logoUploadDataUrl: `data:image/png;base64,${pngBase64}`,
        logoHeight: 40,
      }),
    });
    assert.equal(imgSaveRes.status, 200);
    const imgSaveJson = (await imgSaveRes.json()) as {
      site: { logoMode: string; logoUrl: string; logoHeight: number };
    };
    assert.equal(imgSaveJson.site.logoMode, 'image');
    assert.equal(imgSaveJson.site.logoHeight, 40);
    assert.ok(imgSaveJson.site.logoUrl.startsWith('/api/site/logo?v='));

    const publicSiteRes = await fetch(`${baseUrl}/api/site/config`);
    assert.equal(publicSiteRes.status, 200);
    const publicSite = (await publicSiteRes.json()) as {
      logoMode: string;
      logoUrl: string;
      logoHeight: number;
    };
    assert.equal(publicSite.logoMode, 'image');
    assert.equal(publicSite.logoHeight, 40);

    const logoFileRes = await fetch(`${baseUrl}${imgSaveJson.site.logoUrl}`);
    assert.equal(logoFileRes.status, 200);
    assert.equal(logoFileRes.headers.get('content-type'), 'image/png');
    assert.equal(logoFileRes.headers.get('x-content-type-options'), 'nosniff');
  } finally {
    restoreSeededDbForTest();
  }
});

test('Broken report tickets, individual notification delete, and editable Providers Download popup config', async () => {
  const { createNotification } = await import('../src/server/notificationsStore.ts');
  const { resetRateLimitsForTest } = await import('../src/server/security.ts');
  resetRateLimitsForTest();

  const [adminLogin, memberLogin] = await Promise.all([
    fetch(`${baseUrl}/api/auth/demo-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'admin' }),
    }),
    fetch(`${baseUrl}/api/auth/demo-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'member' }),
    }),
  ]);
  const adminAuth = (await adminLogin.json()) as { token: string; user: { id: string } };
  const memberAuth = (await memberLogin.json()) as { token: string; user: { id: string } };

  // 1. Member submits broken report -> seeded message in ticket
  const createRepRes = await fetch(`${baseUrl}/api/reports/broken`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${memberAuth.token}`,
    },
    body: JSON.stringify({
      itemType: 'film',
      itemId: '887766',
      itemTitle: 'Ticket Integration Film',
      reason: 'Son coupé',
      comment: 'Pas de son après 10 minutes.',
    }),
  });
  assert.equal(createRepRes.status, 200);
  const createdRep = (await createRepRes.json()) as {
    report: { id: string; messages: Array<{ body: string; authorRole: string }> };
  };
  assert.equal(createdRep.report.messages.length, 1);

  // Admin replies in ticket -> member receives in-app notification linking to /demandes?tab=reports
  const adminReplyRes = await fetch(
    `${baseUrl}/api/admin/reports/${encodeURIComponent(createdRep.report.id)}/messages`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminAuth.token}`,
      },
      body: JSON.stringify({ body: 'Nous venons de remplacer la piste audio.' }),
    }
  );
  assert.equal(adminReplyRes.status, 200);

  // Non-owner (admin via member endpoint) is rejected with 403
  const forbiddenReplyRes = await fetch(
    `${baseUrl}/api/reports/${encodeURIComponent(createdRep.report.id)}/messages`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminAuth.token}`,
      },
      body: JSON.stringify({ body: 'Intrusion' }),
    }
  );
  assert.equal(forbiddenReplyRes.status, 403);

  // Owner replies and fetches /api/reports/mine
  const memberReplyRes = await fetch(
    `${baseUrl}/api/reports/${encodeURIComponent(createdRep.report.id)}/messages`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${memberAuth.token}`,
      },
      body: JSON.stringify({ body: 'Parfait, ça marche maintenant !' }),
    }
  );
  assert.equal(memberReplyRes.status, 200);

  const myReportsRes = await fetch(`${baseUrl}/api/reports/mine`, {
    headers: { Authorization: `Bearer ${memberAuth.token}` },
  });
  assert.equal(myReportsRes.status, 200);
  const myReports = (await myReportsRes.json()) as {
    reports: Array<{ id: string; messages: Array<{ authorRole: string; body: string }> }>;
  };
  const foundTicket = myReports.reports.find((r) => r.id === createdRep.report.id);
  assert.ok(foundTicket);
  assert.equal(foundTicket.messages.length, 3);

  // 2. Individual notification deletion with strict ownership
  const otherUserNotif = createNotification({
    userId: adminAuth.user.id,
    kind: 'admin_announcement',
    title: 'Admin private notif',
    message: 'Do not delete',
    link: '/',
  });
  assert.ok(otherUserNotif);
  const memberNotifsRes = await fetch(`${baseUrl}/api/notifications`, {
    headers: { Authorization: `Bearer ${memberAuth.token}` },
  });
  const memberNotifs = (await memberNotifsRes.json()) as {
    notifications: Array<{ id: string; link: string }>;
  };
  const replyNotif = memberNotifs.notifications.find((n) => n.link === '/demandes?tab=reports');
  assert.ok(replyNotif);

  // Member cannot delete admin's notification
  const badDelRes = await fetch(
    `${baseUrl}/api/notifications/${encodeURIComponent(otherUserNotif.id)}`,
    {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${memberAuth.token}` },
    }
  );
  assert.equal(badDelRes.status, 404);

  // Member deletes their own reply notification
  const okDelRes = await fetch(
    `${baseUrl}/api/notifications/${encodeURIComponent(replyNotif.id)}`,
    {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${memberAuth.token}` },
    }
  );
  assert.equal(okDelRes.status, 200);
  const afterDel = (await okDelRes.json()) as { notifications: Array<{ id: string }> };
  assert.equal(
    afterDel.notifications.some((n) => n.id === replyNotif.id),
    false
  );

  // Clean up test report
  await fetch(`${baseUrl}/api/admin/reports/${encodeURIComponent(createdRep.report.id)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${adminAuth.token}` },
  });

  // 3. Editable Providers Download popup copy persists via PUT /api/admin/ads
  const adsSaveRes = await fetch(`${baseUrl}/api/admin/ads`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminAuth.token}`,
    },
    body: JSON.stringify({
      downloadSmartlink: {
        enabled: true,
        url: 'https://ads.example.com/smartlink',
        audience: 'all',
        triggerMode: 'per_item',
        cooldownMinutes: 15,
        noticeTitle: 'Alerte Téléchargement Custom',
        noticeMessage: 'Cliquez 1/2 pour ouvrir la pub puis 2/2 pour télécharger.',
        firstClickLabel: 'Ouvrir la pub',
        secondClickLabel: 'Lancer le téléchargement',
        openInNewTab: true,
      },
    }),
  });
  assert.equal(adsSaveRes.status, 200);

  const publicAdsRes = await fetch(`${baseUrl}/api/ads/config`);
  assert.equal(publicAdsRes.status, 200);
  const publicAds = (await publicAdsRes.json()) as {
    downloadSmartlink: {
      noticeTitle: string;
      noticeMessage: string;
      firstClickLabel: string;
      secondClickLabel: string;
    };
  };
  assert.equal(publicAds.downloadSmartlink.noticeTitle, 'Alerte Téléchargement Custom');
  assert.equal(
    publicAds.downloadSmartlink.noticeMessage,
    'Cliquez 1/2 pour ouvrir la pub puis 2/2 pour télécharger.'
  );
  assert.equal(publicAds.downloadSmartlink.firstClickLabel, 'Ouvrir la pub');
  assert.equal(publicAds.downloadSmartlink.secondClickLabel, 'Lancer le téléchargement');
});

test('Embed watch proxy rewrites /tvspro/ next-episode links and redirects iframe-escaped /tvspro/ navigations', async () => {
  const { resetRateLimitsForTest } = await import('../src/server/security.ts');
  resetRateLimitsForTest();

  const adminLogin = await fetch(`${baseUrl}/api/auth/demo-login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'admin' }),
  });
  const adminAuth = (await adminLogin.json()) as { token: string };

  // Save a Pro/member player template using /tvspro/{id}/{s}/{e}
  const settingsRes = await fetch(`${baseUrl}/api/admin/settings/players`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminAuth.token}`,
    },
    body: JSON.stringify({
      player_guest_film: '/film/{id}',
      player_guest_serie: '/tvs/{id}/{s}/{e}',
      player_member_film: '/film/{id}',
      player_member_serie: '/tvspro/{id}/{s}/{e}',
    }),
  });
  assert.equal(settingsRes.status, 200);

  // Get current embedProvider origin so our fetch mock matches it cleanly
  const currentAdmin = (await (
    await fetch(`${baseUrl}/api/admin/settings`, {
      headers: { Authorization: `Bearer ${adminAuth.token}` },
    })
  ).json()) as { embedProvider: string };
  const origin = currentAdmin.embedProvider.replace(/\/+$/, '');

  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const target =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (target === `${origin}/tvspro/564/1/1`) {
      return new Response(
        `<!doctype html><html><body><a href="/tvspro/564/1/2">Next</a><script src="/assets/p.js"></script><script>const u = "${origin}/tvspro/564/1/3";</script></body></html>`,
        { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
      );
    }
    if (target === `${origin}/assets/p.js`) {
      return new Response('window.nextEp = "/tvspro/564/1/2";', {
        status: 200,
        headers: { 'Content-Type': 'application/javascript' },
      });
    }
    return realFetch(input, init);
  }) as typeof fetch;

  try {
    // 1. Proxied HTML rewrites both root-relative and absolute /tvspro/ links
    const watchRes = await realFetch(`${baseUrl}/api/public/watch/tvspro/564/1/1`);
    assert.equal(watchRes.status, 200);
    const watchHtml = await watchRes.text();
    assert.ok(watchHtml.includes('href="/api/public/watch/tvspro/564/1/2"'));
    assert.ok(watchHtml.includes('"/api/public/watch/tvspro/564/1/3"'));
    assert.ok(watchHtml.includes('src="/api/embed-assets/p.js"'));

    // 2. Proxied JS asset rewrites /tvspro/ links too
    const jsRes = await realFetch(`${baseUrl}/api/embed-assets/p.js`);
    assert.equal(jsRes.status, 200);
    const jsText = await jsRes.text();
    assert.ok(jsText.includes('"/api/public/watch/tvspro/564/1/2"'));

    // 3. Direct /tvspro/564/1/2 from an iframe redirects into /api/public/watch/tvspro/564/1/2
    const redirectRes = await realFetch(`${baseUrl}/tvspro/564/1/2?autoplay=1`, {
      redirect: 'manual',
      headers: {
        'Sec-Fetch-Dest': 'iframe',
        Referer: `${baseUrl}/api/public/watch/tvspro/564/1/1`,
      },
    });
    assert.equal(redirectRes.status, 302);
    assert.equal(
      redirectRes.headers.get('location'),
      '/api/public/watch/tvspro/564/1/2?autoplay=1'
    );

    // 4. SPA route /film/564 inside an iframe (without watch referer) is NOT redirected
    const spaRes = await realFetch(`${baseUrl}/film/564`, {
      redirect: 'manual',
      headers: { 'Sec-Fetch-Dest': 'iframe' },
    });
    assert.notEqual(spaRes.status, 302);
  } finally {
    globalThis.fetch = realFetch;
    restoreSeededDbForTest();
  }
});

test('SEO: /robots.txt, /sitemap.xml, and social preview image are served cleanly', async () => {
  const robotsRes = await fetch(`${baseUrl}/robots.txt`);
  assert.equal(robotsRes.status, 200);
  assert.ok((robotsRes.headers.get('content-type') || '').includes('text/plain'));
  const robotsText = await robotsRes.text();
  assert.ok(robotsText.includes('User-agent: *'));
  assert.ok(robotsText.includes('Disallow: /admin'));
  assert.ok(robotsText.includes('Disallow: /api/'));
  assert.ok(robotsText.includes('Sitemap: '));
  assert.ok(robotsText.includes('/sitemap.xml'));

  const sitemapRes = await fetch(`${baseUrl}/sitemap.xml`);
  assert.equal(sitemapRes.status, 200);
  assert.ok((sitemapRes.headers.get('content-type') || '').includes('application/xml'));
  const sitemapXml = await sitemapRes.text();
  assert.ok(sitemapXml.startsWith('<?xml version="1.0" encoding="UTF-8"?>'));
  assert.ok(sitemapXml.includes('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'));
  assert.ok(sitemapXml.includes('<loc>'));
  assert.ok(sitemapXml.includes('/catalogue</loc>'));
  assert.ok(!sitemapXml.includes('/admin</loc>'));
  assert.ok(!sitemapXml.includes('/profil</loc>'));

  const fsMod = await import('node:fs');
  const pathMod = await import('node:path');
  assert.ok(fsMod.existsSync(pathMod.join(process.cwd(), 'public', 'og-image.jpg')));
});

test('Player proxy forwards /player/proxy/sx/sx.php cleanly with no-store and form-urlencoded support', async () => {
  const { resetRateLimitsForTest } = await import('../src/server/security.ts');
  resetRateLimitsForTest();

  const adminLogin = await fetch(`${baseUrl}/api/auth/demo-login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'admin' }),
  });
  const adminAuth = (await adminLogin.json()) as { token: string };
  const currentAdmin = (await (
    await fetch(`${baseUrl}/api/admin/settings`, {
      headers: { Authorization: `Bearer ${adminAuth.token}` },
    })
  ).json()) as { embedProvider: string };
  const origin = currentAdmin.embedProvider.replace(/\/+$/, '');

  const realFetch = globalThis.fetch;
  let capturedUrl = '';
  let capturedBody: string | undefined;
  let capturedSignal: AbortSignal | null | undefined;
  let capturedAccept: string | undefined;

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const target =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (target.startsWith(`${origin}/player/proxy/sx/sx.php`)) {
      capturedUrl = target;
      capturedSignal = init?.signal;
      capturedAccept = new Headers(init?.headers).get('accept') ?? undefined;
      return new Response(JSON.stringify({ ok: true, stream: 'https://cdn.example/master.m3u8' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      });
    }
    if (target === `${origin}/api/loader.php`) {
      capturedBody = typeof init?.body === 'string' ? init.body : undefined;
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      });
    }
    return realFetch(input, init);
  }) as typeof fetch;

  try {
    const qs =
      'url=https%3A%2F%2Ftrakx.lol%2Fvoe1%2FnewPlayer.php%3Fid%3D54296268-db91-45b4-8123-a1f9b0b55dab&tmdb=24562&type=movie';
    const res = await realFetch(`${baseUrl}/player/proxy/sx/sx.php?${qs}`, {
      headers: { Accept: 'application/json' },
    });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.equal(capturedUrl, `${origin}/player/proxy/sx/sx.php?${qs}`);
    assert.equal(capturedAccept, 'application/json');
    assert.ok(capturedSignal instanceof AbortSignal);
    assert.equal(capturedSignal.aborted, false);
    const json = (await res.json()) as { ok: boolean; stream: string };
    assert.equal(json.ok, true);

    const formRes = await realFetch(`${baseUrl}/api/loader.php`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'id=24562&type=movie',
    });
    assert.equal(formRes.status, 200);
    assert.equal(capturedBody, 'id=24562&type=movie');
  } finally {
    globalThis.fetch = realFetch;
  }
});

