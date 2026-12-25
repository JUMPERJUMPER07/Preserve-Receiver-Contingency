import type {
  AuditEntry, DicomStudy, SessionUser, SystemStatus, WorklistItem,
} from '../shared/types';

let csrfToken: string | null = null;

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body) headers.set('Content-Type', 'application/json');
  if (init.method && init.method !== 'GET' && csrfToken) {
    headers.set('X-CSRF-Token', csrfToken);
  }
  let response: Response;
  try {
    response = await fetch(path, { ...init, headers, credentials: 'same-origin' });
  } catch {
    throw new ApiError(0, 'network_error', 'Sem conexão com o servidor. Verifique se o backend está no ar.');
  }
  const data = (await response.json().catch(() => ({}))) as any;
  if (!response.ok) {
    throw new ApiError(response.status, data?.error?.code ?? 'error',
      data?.error?.message ?? 'Erro inesperado. Tente novamente.');
  }
  return data as T;
}

const post = <T>(path: string, body: unknown = {}) =>
  request<T>(path, { method: 'POST', body: JSON.stringify(body) });

export const api = {
  bootstrap: () => request<{ needsSetup: boolean; demoMode: boolean }>('/api/auth/bootstrap'),
  health: () => request<{ status: string; demoMode: boolean }>('/api/health'),
  async register(drt: string, password: string) {
    const data = await post<{ user: SessionUser; csrfToken: string }>('/api/auth/register', { drt, password });
    csrfToken = data.csrfToken;
    return data.user;
  },
  async login(username: string, password: string) {
    const data = await post<{ user: SessionUser; csrfToken: string }>('/api/auth/login', { username, password });
    csrfToken = data.csrfToken;
    return data.user;
  },
  async me() {
    const data = await request<{ user: SessionUser; csrfToken: string }>('/api/auth/me');
    csrfToken = data.csrfToken;
    return data.user;
  },
  async logout() {
    try { await post('/api/auth/logout'); } finally { csrfToken = null; }
  },
  studies: () => request<{ studies: DicomStudy[] }>('/api/studies'),
  worklist: () => request<{ worklist: WorklistItem[] }>('/api/worklist'),
  audit: () => request<{ entries: AuditEntry[] }>('/api/audit'),
  systemStatus: () => request<SystemStatus>('/api/system/status'),
  users: () => request<{ users: SessionUser[] }>('/api/users'),
  createUser: (input: { drt: string; password: string; role: 'admin' | 'tech' }) =>
    post<{ user: SessionUser }>('/api/users', input),
  link: (studyId: string, worklistId: string, confirmMismatch: boolean) =>
    post<{ study: DicomStudy; worklistItem: WorklistItem; mismatches: string[] }>(
      '/api/links', { studyId, worklistId, confirmMismatch }),
  auditPrivacy: (enabled: boolean) => post('/api/audit/privacy', { enabled }),
  auditStudyView: (studyId: string) => post('/api/audit/study-view', { studyId }),
};
