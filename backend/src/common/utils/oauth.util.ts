import { getAllowedCorsOrigins } from './cors.util';

const FALSY_VALUES = new Set(['false', '0', 'no', 'off']);

function isEnvEnabled(envValue: string | undefined): boolean {
  if (envValue === undefined || envValue === null) {
    return true;
  }
  const normalized = envValue.trim().toLowerCase();
  if (normalized === '') {
    return true;
  }
  return !FALSY_VALUES.has(normalized);
}

function normalizeBaseUrl(rawUrl: string | undefined, fallback: string): string {
  const candidate = (rawUrl || '').trim();
  const base = candidate.length > 0 ? candidate : fallback;
  return base.replace(/\/+$/, '');
}

export function isOAuthEnabled(envValue: string | undefined = process.env.OAUTH_ENABLED): boolean {
  return isEnvEnabled(envValue);
}

export function isOAuthDcrEnabled(
  envValue: string | undefined = process.env.OAUTH_DCR_ENABLED,
): boolean {
  return isEnvEnabled(envValue);
}

export function getMcpPublicUrl(envValue: string | undefined = process.env.MCP_PUBLIC_URL): string {
  return normalizeBaseUrl(envValue, 'http://localhost:3001');
}

export function getOAuthFrontendUrl(
  envValue: string | undefined = process.env.OAUTH_FRONTEND_URL,
): string {
  if (envValue && envValue.trim().length > 0) {
    return normalizeBaseUrl(envValue, 'http://localhost:3000');
  }
  const allowed = getAllowedCorsOrigins();
  return normalizeBaseUrl(allowed[0], 'http://localhost:3000');
}

export function getMcpResourceUrl(publicUrl?: string): string {
  return `${getMcpPublicUrl(publicUrl)}/mcp`;
}

export function getProtectedResourceMetadataUrl(publicUrl?: string): string {
  return `${getMcpPublicUrl(publicUrl)}/.well-known/oauth-protected-resource/mcp`;
}

export function isValidRedirectUri(uri: string): boolean {
  if (typeof uri !== 'string') {
    return false;
  }
  const trimmed = uri.trim();
  if (!trimmed || trimmed !== uri || trimmed.includes('#')) {
    return false;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }

  if (parsed.hash) {
    return false;
  }

  if (parsed.protocol === 'https:') {
    return true;
  }

  if (parsed.protocol === 'http:') {
    const host = parsed.hostname.toLowerCase();
    return host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host === '::1';
  }

  return false;
}
