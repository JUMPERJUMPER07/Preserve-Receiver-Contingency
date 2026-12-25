import path from 'node:path';

export interface AppConfig {
  host: string;
  port: number;
  databasePath: string;
  demoMode: boolean;
  serviceApiKey: string | null;
  cookieSecure: boolean;
  sessionTtlMs: number;
  staticDir: string | null;
  loginRateLimit: { max: number; windowMs: number };
}

function bool(value: string | undefined, fallback = false): boolean {
  if (value === undefined) return fallback;
  return ['1', 'true', 'yes'].includes(value.trim().toLowerCase());
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const isProduction = env.NODE_ENV === 'production';
  return {
    host: env.HOST ?? '127.0.0.1',
    port: Number(env.PORT ?? 3000),
    databasePath: env.DATABASE_PATH ?? path.resolve('data', 'preserve.db'),
    demoMode: bool(env.DEMO_MODE),
    serviceApiKey: env.SERVICE_API_KEY?.trim() ? env.SERVICE_API_KEY.trim() : null,
    cookieSecure: bool(env.COOKIE_SECURE, isProduction),
    sessionTtlMs: Number(env.SESSION_TTL_HOURS ?? 8) * 60 * 60 * 1000,
    staticDir: env.STATIC_DIR === 'none' ? null : path.resolve(env.STATIC_DIR ?? 'dist'),
    loginRateLimit: { max: 5, windowMs: 15 * 60 * 1000 },
  };
}
