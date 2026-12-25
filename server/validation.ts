export class HttpError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

export function badRequest(message: string): HttpError {
  return new HttpError(400, 'validation_error', message);
}

export function requireObject(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw badRequest('Corpo da requisição inválido.');
  }
  return value as Record<string, unknown>;
}

export function reqString(obj: Record<string, unknown>, field: string, max = 200): string {
  const value = obj[field];
  if (typeof value !== 'string' || value.trim() === '') {
    throw badRequest(`Campo obrigatório: ${field}.`);
  }
  if (value.length > max) throw badRequest(`Campo muito longo: ${field}.`);
  return value.trim();
}

export function optString(obj: Record<string, unknown>, field: string, max = 200): string {
  const value = obj[field];
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string' || value.length > max) throw badRequest(`Campo inválido: ${field}.`);
  return value.trim();
}

export const MODALITIES = ['CT', 'MR', 'US', 'XR', 'DX', 'NM', 'MG', 'PT', 'XA', 'OT'] as const;

export function reqModality(obj: Record<string, unknown>): string {
  const modality = reqString(obj, 'modality', 4).toUpperCase();
  if (!(MODALITIES as readonly string[]).includes(modality)) {
    throw badRequest('Modalidade inválida.');
  }
  return modality;
}

export function validateUsername(username: string): string {
  const normalized = username.trim().toLowerCase().replace(/\//g, '-');
  if (!/^[a-z0-9][a-z0-9._-]{2,63}$/.test(normalized)) {
    throw badRequest('Usuário inválido (3-64 caracteres: letras, números, ponto, hífen).');
  }
  return normalized;
}

export function validatePassword(password: string): void {
  if (password.length < 10 || password.length > 256) {
    throw badRequest('A senha deve ter entre 10 e 256 caracteres.');
  }
}

export function validateDrt(drt: string): string {
  const normalized = drt.trim().toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9/-]{2,31}$/.test(normalized)) throw badRequest('DRT inválido.');
  return normalized;
}
