import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createApp } from '../dist-server/server/app.js';

const dir = mkdtempSync(path.join(tmpdir(), 'preserve-test-'));
const app = createApp({
  host: '127.0.0.1', port: 0,
  databasePath: path.join(dir, 'test.db'),
  demoMode: true,
  serviceApiKey: 'test-service-key-123456',
  cookieSecure: false,
  sessionTtlMs: 60 * 60 * 1000,
  staticDir: null,
  loginRateLimit: { max: 5, windowMs: 15 * 60 * 1000 },
});
let base;
let cookie = '';
let csrf = '';

before(async () => {
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${app.server.address().port}`;
});
after(async () => { await app.close(); });

async function call(method, route, { body, headers = {}, useAuth = true } = {}) {
  const res = await fetch(base + route, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(useAuth && cookie ? { Cookie: cookie } : {}),
      ...(useAuth && csrf && method !== 'GET' ? { 'X-CSRF-Token': csrf } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const setCookie = res.headers.get('set-cookie');
  if (setCookie) cookie = setCookie.split(';')[0];
  const data = await res.json().catch(() => ({}));
  if (data.csrfToken) csrf = data.csrfToken;
  return { status: res.status, data, headers: res.headers };
}

test('health e bootstrap (demo, precisa setup)', async () => {
  const health = await call('GET', '/api/health', { useAuth: false });
  assert.equal(health.status, 200);
  assert.equal(health.data.demoMode, true);
  assert.match(health.headers.get('content-security-policy'), /default-src 'self'/);
  const boot = await call('GET', '/api/auth/bootstrap', { useAuth: false });
  assert.equal(boot.data.needsSetup, true);
});

test('rota protegida sem sessão é recusada', async () => {
  const res = await call('GET', '/api/studies', { useAuth: false });
  assert.equal(res.status, 401);
});

test('primeiro cadastro vira admin e abre sessão httpOnly', async () => {
  const res = await call('POST', '/api/auth/register',
    { body: { drt: '12345/SP', password: 'senha-forte-123' }, useAuth: false });
  assert.equal(res.status, 201);
  assert.equal(res.data.user.role, 'admin');
  assert.match(res.headers.get('set-cookie'), /HttpOnly/);
  assert.match(res.headers.get('set-cookie'), /SameSite=Strict/);
});

test('cadastro público fecha depois do admin', async () => {
  const res = await call('POST', '/api/auth/register',
    { body: { drt: '99999/SP', password: 'outra-senha-123' }, useAuth: false });
  assert.equal(res.status, 403);
});

test('mutação sem CSRF é recusada', async () => {
  const res = await fetch(base + '/api/audit/privacy', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({ enabled: false }),
  });
  assert.equal(res.status, 403);
});

test('demo semeia estudos e worklist; vínculo funciona e audita', async () => {
  const studies = await call('GET', '/api/studies');
  const worklist = await call('GET', '/api/worklist');
  assert.ok(studies.data.studies.length >= 4);
  assert.ok(worklist.data.worklist.length >= 4);
  const study = studies.data.studies[0];
  const item = worklist.data.worklist.find((w) => w.accessionNumber === study.accessionNumber);
  assert.ok(item);
  const link = await call('POST', '/api/links', { body: { studyId: study.id, worklistId: item.id } });
  assert.equal(link.status, 200);
  assert.equal(link.data.worklistItem.status, 'completed');
  const again = await call('POST', '/api/links', { body: { studyId: study.id, worklistId: item.id } });
  assert.equal(again.status, 409);
  const audit = await call('GET', '/api/audit');
  assert.ok(audit.data.entries.some((e) => e.action === 'link.create'));
});

test('ingestão sem API key é recusada; com API key entra', async () => {
  const payload = {
    patientName: 'TESTE, Integracao', patientId: 'T-1', modality: 'CT',
    studyInstanceUID: '1.2.3.4.999', accessionNumber: 'ACC-TEST-1', description: 'CT Teste',
  };
  const denied = await call('POST', '/api/integrations/studies', { body: payload, useAuth: false });
  assert.equal(denied.status, 401);
  const ok = await call('POST', '/api/integrations/studies', {
    body: payload, useAuth: false, headers: { 'x-api-key': 'test-service-key-123456' },
  });
  assert.equal(ok.status, 201);
  const dup = await call('POST', '/api/integrations/studies', {
    body: payload, useAuth: false, headers: { 'x-api-key': 'test-service-key-123456' },
  });
  assert.equal(dup.data.duplicate, true);
});

test('importação RIS com API key', async () => {
  const res = await call('POST', '/api/integrations/worklist', {
    body: { items: [{
      externalId: 'ris-1', patientName: 'TESTE, Ris', patientId: 'T-2', modality: 'MR',
      accessionNumber: 'ACC-RIS-1', procedure: 'RM Teste', scheduledTime: '2026-01-01 09:00',
    }] },
    useAuth: false, headers: { 'x-api-key': 'test-service-key-123456' },
  });
  assert.equal(res.status, 200);
  assert.equal(res.data.imported, 1);
});

test('logout invalida a sessão', async () => {
  const out = await call('POST', '/api/auth/logout', { body: {} });
  assert.equal(out.status, 200);
  const me = await call('GET', '/api/auth/me');
  assert.equal(me.status, 401);
});

test('senha errada não entra e rate limit bloqueia', async () => {
  cookie = ''; csrf = '';
  let last;
  for (let i = 0; i < 6; i++) {
    last = await call('POST', '/api/auth/login',
      { body: { username: '12345-sp', password: 'senha-errada-123' }, useAuth: false });
  }
  assert.equal(last.status, 429);
});
