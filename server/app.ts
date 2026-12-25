import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { AppConfig } from './config.js';
import { Db } from './db.js';
import { seedDemoData } from './demo.js';
import {
  hashPassword, hashToken, randomToken, safeEqual, setSecurityHeaders,
  verifyPassword, RateLimiter,
} from './security.js';
import {
  HttpError, badRequest, optString, reqModality, reqString, requireObject,
  validateDrt, validatePassword, validateUsername,
} from './validation.js';
import type { DicomStudy, SessionUser, WorklistItem } from '../shared/types.js';

const COOKIE_NAME = 'prc_session';
const MAX_BODY = 256 * 1024;
const VERSION = '1.0.0';

interface AuthContext { user: SessionUser; csrfToken: string; tokenHash: string }

export interface App {
  server: Server;
  db: Db;
  config: AppConfig;
  close: () => Promise<void>;
}

export function createApp(config: AppConfig): App {
  const db = new Db(config.databasePath);
  if (config.demoMode) seedDemoData(db);
  const loginLimiter = new RateLimiter(config.loginRateLimit.max, config.loginRateLimit.windowMs);
  const ingestLimiter = new RateLimiter(120, 60 * 1000);
  const sseClients = new Set<ServerResponse>();

  function broadcast(event: string, data: unknown): void {
    const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const client of sseClients) {
      try { client.write(payload); } catch { sseClients.delete(client); }
    }
  }

  function json(res: ServerResponse, status: number, body: unknown): void {
    const text = JSON.stringify(body);
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': Buffer.byteLength(text),
      'Cache-Control': 'no-store',
    });
    res.end(text);
  }

  function fail(res: ServerResponse, err: unknown): void {
    if (err instanceof HttpError) {
      json(res, err.status, { error: { code: err.code, message: err.message } });
      return;
    }
    console.error('[preserve] erro interno:', err);
    json(res, 500, { error: { code: 'internal_error', message: 'Erro interno. Tente novamente.' } });
  }

  async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
    const contentType = req.headers['content-type'] ?? '';
    if (!contentType.includes('application/json')) {
      throw new HttpError(415, 'unsupported_media_type', 'Envie JSON (Content-Type: application/json).');
    }
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req) {
      size += (chunk as Buffer).length;
      if (size > MAX_BODY) throw new HttpError(413, 'payload_too_large', 'Requisição muito grande.');
      chunks.push(chunk as Buffer);
    }
    if (size === 0) return {};
    try {
      return requireObject(JSON.parse(Buffer.concat(chunks).toString('utf8')));
    } catch (err) {
      if (err instanceof HttpError) throw err;
      throw badRequest('JSON inválido.');
    }
  }

  function parseCookies(req: IncomingMessage): Map<string, string> {
    const map = new Map<string, string>();
    for (const part of (req.headers.cookie ?? '').split(';')) {
      const [name, ...rest] = part.trim().split('=');
      if (name) map.set(name, decodeURIComponent(rest.join('=')));
    }
    return map;
  }

  function sessionCookie(token: string, maxAgeSeconds: number): string {
    const parts = [
      `${COOKIE_NAME}=${encodeURIComponent(token)}`,
      'Path=/', 'HttpOnly', 'SameSite=Strict', `Max-Age=${maxAgeSeconds}`,
    ];
    if (config.cookieSecure) parts.push('Secure');
    return parts.join('; ');
  }

  function authenticate(req: IncomingMessage): AuthContext {
    const token = parseCookies(req).get(COOKIE_NAME);
    if (!token) throw new HttpError(401, 'unauthenticated', 'Sessão não encontrada. Faça login.');
    const tokenHash = hashToken(token);
    const session = db.findSession(tokenHash);
    if (!session || new Date(session.expiresAt).getTime() < Date.now()) {
      if (session) db.deleteSession(tokenHash);
      throw new HttpError(401, 'session_expired', 'Sessão expirada. Faça login novamente.');
    }
    db.touchSession(tokenHash);
    return { user: session.user, csrfToken: session.csrfToken, tokenHash };
  }

  function requireCsrf(req: IncomingMessage, auth: AuthContext): void {
    const origin = req.headers.origin;
    if (origin) {
      try {
        if (new URL(origin).host !== req.headers.host) {
          throw new HttpError(403, 'csrf_failed', 'Origem não permitida.');
        }
      } catch (err) {
        if (err instanceof HttpError) throw err;
        throw new HttpError(403, 'csrf_failed', 'Origem inválida.');
      }
    }
    const token = req.headers['x-csrf-token'];
    if (typeof token !== 'string' || !safeEqual(token, auth.csrfToken)) {
      throw new HttpError(403, 'csrf_failed', 'Token CSRF ausente ou inválido.');
    }
  }

  function requireServiceKey(req: IncomingMessage): void {
    if (!config.serviceApiKey) {
      throw new HttpError(503, 'integration_not_configured',
        'Integração não configurada: defina SERVICE_API_KEY no servidor.');
    }
    const key = req.headers['x-api-key'];
    if (typeof key !== 'string' || !safeEqual(key, config.serviceApiKey)) {
      throw new HttpError(401, 'invalid_api_key', 'API key de serviço inválida.');
    }
  }

  async function startSession(res: ServerResponse, user: SessionUser): Promise<string> {
    const token = randomToken();
    const csrfToken = randomToken();
    const now = new Date();
    db.createSession({
      tokenHash: hashToken(token), userId: user.id, csrfToken,
      createdAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + config.sessionTtlMs).toISOString(),
      lastSeenAt: now.toISOString(),
    });
    res.setHeader('Set-Cookie', sessionCookie(token, Math.floor(config.sessionTtlMs / 1000)));
    return csrfToken;
  }

  function parseStudy(body: Record<string, unknown>, source: string): DicomStudy {
    const uid = reqString(body, 'studyInstanceUID', 128);
    if (!/^[0-9.]+$/.test(uid)) throw badRequest('StudyInstanceUID inválido.');
    return {
      id: randomUUID(),
      patientName: reqString(body, 'patientName', 120),
      patientId: reqString(body, 'patientId', 64),
      birthDate: optString(body, 'birthDate', 20),
      modality: reqModality(body),
      studyDate: optString(body, 'studyDate', 20),
      accessionNumber: optString(body, 'accessionNumber', 64),
      description: optString(body, 'description', 200),
      studyInstanceUID: uid,
      receivedAt: optString(body, 'receivedAt', 40) || new Date().toLocaleTimeString('pt-BR'),
      status: 'received',
      source,
    };
  }

  function parseWorklistItem(body: Record<string, unknown>, source: string): WorklistItem & { externalId?: string } {
    const status = optString(body, 'status', 20) || 'scheduled';
    if (!['scheduled', 'arrived', 'in-progress'].includes(status)) {
      throw badRequest('Status de worklist inválido para importação.');
    }
    return {
      id: randomUUID(),
      externalId: optString(body, 'externalId', 128) || undefined,
      patientName: reqString(body, 'patientName', 120),
      patientId: reqString(body, 'patientId', 64),
      birthDate: optString(body, 'birthDate', 20),
      modality: reqModality(body),
      scheduledTime: optString(body, 'scheduledTime', 40),
      accessionNumber: optString(body, 'accessionNumber', 64),
      procedure: optString(body, 'procedure', 200),
      status: status as WorklistItem['status'],
      source,
    };
  }

  const MIME: Record<string, string> = {
    '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml',
    '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2',
  };

  async function serveStatic(req: IncomingMessage, res: ServerResponse, urlPath: string): Promise<boolean> {
    if (!config.staticDir || !existsSync(config.staticDir)) return false;
    const relative = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
    const filePath = path.resolve(config.staticDir, relative);
    if (!filePath.startsWith(path.resolve(config.staticDir))) return false;
    const target = existsSync(filePath) && !filePath.endsWith('/') ? filePath
      : path.join(config.staticDir, 'index.html');
    if (!existsSync(target)) return false;
    const content = await readFile(target);
    const isIndex = target.endsWith('index.html');
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(target)] ?? 'application/octet-stream',
      'Cache-Control': isIndex ? 'no-store' : 'public, max-age=31536000, immutable',
    });
    res.end(req.method === 'HEAD' ? undefined : content);
    return true;
  }

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    setSecurityHeaders(res);
    const url = new URL(req.url ?? '/', 'http://localhost');
    const route = `${req.method} ${url.pathname}`;
    const ip = req.socket.remoteAddress ?? 'unknown';

    try {
      // ── Público ──────────────────────────────────────────────
      if (route === 'GET /api/health') {
        return json(res, 200, { status: 'ok', version: VERSION, demoMode: config.demoMode });
      }
      if (route === 'GET /api/auth/bootstrap') {
        return json(res, 200, { needsSetup: db.countUsers() === 0, demoMode: config.demoMode });
      }

      if (route === 'POST /api/auth/register') {
        const body = await readJson(req);
        if (db.countUsers() > 0) {
          throw new HttpError(403, 'registration_closed',
            'Cadastro fechado: peça ao administrador para criar seu usuário.');
        }
        const drt = validateDrt(reqString(body, 'drt', 32));
        const username = validateUsername(optString(body, 'username', 64) || drt);
        const password = reqString(body, 'password', 256);
        validatePassword(password);
        const user = db.createUser({
          username, drt, role: 'admin', passwordHash: await hashPassword(password),
        });
        db.audit(username, 'auth.register_admin', 'Primeiro usuário criado como administrador.');
        const csrfToken = await startSession(res, user);
        return json(res, 201, { user: publicUser(user), csrfToken });
      }

      if (route === 'POST /api/auth/login') {
        const body = await readJson(req);
        const username = validateUsername(reqString(body, 'username', 64));
        const password = reqString(body, 'password', 256);
        const limitKey = `${ip}:${username}`;
        if (!loginLimiter.check(limitKey)) {
          db.audit(username, 'auth.login_rate_limited', `IP ${ip}`);
          throw new HttpError(429, 'rate_limited', 'Muitas tentativas. Aguarde alguns minutos.');
        }
        const user = db.findUserByUsername(username);
        const ok = user ? await verifyPassword(password, user.passwordHash)
          : await verifyPassword(password, DUMMY_HASH);
        if (!user || !ok) {
          db.audit(username, 'auth.login_failed', `IP ${ip}`);
          throw new HttpError(401, 'invalid_credentials', 'Usuário ou senha inválidos.');
        }
        loginLimiter.reset(limitKey);
        db.deleteExpiredSessions();
        db.audit(username, 'auth.login', `DRT ${user.drt}`);
        const csrfToken = await startSession(res, user);
        return json(res, 200, { user: publicUser(user), csrfToken });
      }

      // ── Integrações (API key de serviço) ─────────────────────
      if (route === 'POST /api/integrations/studies') {
        requireServiceKey(req);
        if (!ingestLimiter.check(`ingest:${ip}`)) {
          throw new HttpError(429, 'rate_limited', 'Limite de ingestão atingido.');
        }
        const study = parseStudy(await readJson(req), 'pacs-webhook');
        const existing = db.findStudyByUid(study.studyInstanceUID);
        if (existing) return json(res, 200, { study: existing, duplicate: true });
        db.insertStudy(study);
        db.audit('integration:pacs', 'study.ingest', `UID ${study.studyInstanceUID} (${study.modality})`);
        broadcast('study.created', { id: study.id });
        return json(res, 201, { study });
      }

      if (route === 'POST /api/integrations/worklist') {
        requireServiceKey(req);
        if (!ingestLimiter.check(`ingest:${ip}`)) {
          throw new HttpError(429, 'rate_limited', 'Limite de importação atingido.');
        }
        const body = await readJson(req);
        const items = body.items;
        if (!Array.isArray(items) || items.length === 0 || items.length > 500) {
          throw badRequest('Envie { items: [...] } com 1 a 500 itens.');
        }
        const saved = items.map((raw) =>
          db.upsertWorklist(parseWorklistItem(requireObject(raw), 'ris-import')));
        db.audit('integration:ris', 'worklist.import', `${saved.length} item(ns) importado(s).`);
        broadcast('worklist.updated', { count: saved.length });
        return json(res, 200, { imported: saved.length, items: saved });
      }

      // ── Autenticado ──────────────────────────────────────────
      if (url.pathname.startsWith('/api/')) {
        const auth = authenticate(req);
        const mutation = req.method !== 'GET' && req.method !== 'HEAD';
        if (mutation) requireCsrf(req, auth);

        switch (route) {
          case 'GET /api/auth/me':
            return json(res, 200, { user: auth.user, csrfToken: auth.csrfToken });

          case 'POST /api/auth/logout': {
            db.deleteSession(auth.tokenHash);
            db.audit(auth.user.username, 'auth.logout', '');
            res.setHeader('Set-Cookie', sessionCookie('', 0));
            return json(res, 200, { ok: true });
          }

          case 'GET /api/system/status':
            return json(res, 200, {
              demoMode: config.demoMode,
              integrations: {
                pacsWebhook: config.serviceApiKey ? 'configured' : 'not_configured',
                risImport: config.serviceApiKey ? 'configured' : 'not_configured',
                dicomCStore: 'not_implemented',
              },
              counts: db.counts(),
            });

          case 'GET /api/studies':
            return json(res, 200, { studies: db.listStudies() });

          case 'GET /api/worklist':
            return json(res, 200, { worklist: db.listWorklist() });

          case 'GET /api/audit':
            return json(res, 200, { entries: db.listAudit() });

          case 'GET /api/users': {
            requireAdmin(auth);
            return json(res, 200, { users: db.listUsers() });
          }

          case 'POST /api/users': {
            requireAdmin(auth);
            const body = await readJson(req);
            const drt = validateDrt(reqString(body, 'drt', 32));
            const username = validateUsername(optString(body, 'username', 64) || drt);
            const password = reqString(body, 'password', 256);
            validatePassword(password);
            const role = optString(body, 'role', 10) || 'tech';
            if (role !== 'admin' && role !== 'tech') throw badRequest('Papel inválido.');
            if (db.findUserByUsername(username)) {
              throw new HttpError(409, 'username_taken', 'Usuário já existe.');
            }
            const user = db.createUser({
              username, drt, role, passwordHash: await hashPassword(password),
            });
            db.audit(auth.user.username, 'user.create', `${username} (${role})`);
            return json(res, 201, { user: publicUser(user) });
          }

          case 'POST /api/studies': {
            const study = parseStudy(await readJson(req), 'manual');
            if (db.findStudyByUid(study.studyInstanceUID)) {
              throw new HttpError(409, 'duplicate_study', 'Estudo com este UID já existe.');
            }
            db.insertStudy(study);
            db.audit(auth.user.username, 'study.create_manual', `UID ${study.studyInstanceUID}`);
            broadcast('study.created', { id: study.id });
            return json(res, 201, { study });
          }

          case 'POST /api/worklist': {
            const item = db.upsertWorklist(parseWorklistItem(await readJson(req), 'manual'));
            db.audit(auth.user.username, 'worklist.create_manual', `Accession ${item.accessionNumber}`);
            broadcast('worklist.updated', { count: 1 });
            return json(res, 201, { item });
          }

          case 'POST /api/links': {
            const body = await readJson(req);
            const studyId = reqString(body, 'studyId', 64);
            const worklistId = reqString(body, 'worklistId', 64);
            const confirmMismatch = body.confirmMismatch === true;
            const study = db.findStudy(studyId);
            const item = db.findWorklist(worklistId);
            if (!study) throw new HttpError(404, 'study_not_found', 'Estudo não encontrado.');
            if (!item) throw new HttpError(404, 'worklist_not_found', 'Item de worklist não encontrado.');
            if (study.status === 'archived' || study.linkedWorklistId) {
              throw new HttpError(409, 'study_already_linked', 'Este estudo já foi vinculado.');
            }
            if (item.status === 'completed') {
              throw new HttpError(409, 'worklist_completed', 'Este item já foi vinculado.');
            }
            const mismatches: string[] = [];
            if (study.modality !== item.modality) mismatches.push('modalidade');
            if (study.patientId !== item.patientId) mismatches.push('patientId');
            if (study.birthDate && item.birthDate && study.birthDate !== item.birthDate) {
              mismatches.push('data de nascimento');
            }
            if (mismatches.length > 0 && !confirmMismatch) {
              throw new HttpError(422, 'link_mismatch',
                `Divergência em: ${mismatches.join(', ')}. Confirme explicitamente para vincular.`);
            }
            db.linkStudyToWorklist(study.id, item.id, study.studyInstanceUID);
            db.audit(auth.user.username, 'link.create',
              `Estudo UID ${study.studyInstanceUID} vinculado ao accession ${item.accessionNumber}` +
              (mismatches.length ? ` (divergência confirmada: ${mismatches.join(', ')})` : ''));
            broadcast('link.created', { studyId: study.id, worklistId: item.id });
            return json(res, 200, {
              study: db.findStudy(study.id), worklistItem: db.findWorklist(item.id), mismatches,
            });
          }

          case 'POST /api/audit/privacy': {
            const body = await readJson(req);
            const enabled = body.enabled === true;
            db.audit(auth.user.username, 'privacy.toggle',
              `Máscara de dados sensíveis ${enabled ? 'ativada' : 'desativada'}.`);
            return json(res, 200, { ok: true });
          }

          case 'POST /api/audit/study-view': {
            const body = await readJson(req);
            const study = db.findStudy(reqString(body, 'studyId', 64));
            if (!study) throw new HttpError(404, 'study_not_found', 'Estudo não encontrado.');
            db.audit(auth.user.username, 'study.view', `UID ${study.studyInstanceUID}`);
            return json(res, 200, { ok: true });
          }

          case 'GET /api/events': {
            if (sseClients.size >= 100) {
              throw new HttpError(503, 'too_many_clients', 'Muitas conexões em tempo real.');
            }
            res.writeHead(200, {
              'Content-Type': 'text/event-stream',
              'Cache-Control': 'no-store',
              Connection: 'keep-alive',
            });
            res.write('event: connected\ndata: {}\n\n');
            sseClients.add(res);
            const heartbeat = setInterval(() => {
              try { res.write(': heartbeat\n\n'); } catch { /* fechado */ }
            }, 25000);
            req.on('close', () => {
              clearInterval(heartbeat);
              sseClients.delete(res);
            });
            return;
          }

          default:
            throw new HttpError(404, 'not_found', 'Rota não encontrada.');
        }
      }

      if (req.method === 'GET' || req.method === 'HEAD') {
        if (await serveStatic(req, res, url.pathname)) return;
      }
      throw new HttpError(404, 'not_found', 'Rota não encontrada.');
    } catch (err) {
      if (!res.headersSent) fail(res, err);
      else res.end();
    }
  }

  function requireAdmin(auth: AuthContext): void {
    if (auth.user.role !== 'admin') {
      throw new HttpError(403, 'forbidden', 'Apenas administradores podem fazer isso.');
    }
  }

  const server = createServer((req, res) => { void handle(req, res); });
  server.headersTimeout = 15000;
  server.requestTimeout = 30000;

  return {
    server, db, config,
    close: () => new Promise<void>((resolve) => {
      for (const client of sseClients) client.end();
      server.close(() => { db.close(); resolve(); });
    }),
  };
}

function publicUser(user: SessionUser): SessionUser {
  return { id: user.id, username: user.username, drt: user.drt, role: user.role };
}

// Hash válido de senha aleatória: iguala o tempo de resposta quando o
// usuário não existe, evitando enumeração de usuários por timing.
const DUMMY_HASH = 'scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA==$' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==';
