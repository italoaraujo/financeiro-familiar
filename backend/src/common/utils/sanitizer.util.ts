const SENSITIVE_KEYS = new Set([
  'password',
  'passwordhash',
  'currentpassword',
  'newpassword',
  'confirmpassword',
  'token',
  'accesstoken',
  'refreshtoken',
  'code',
  'codeverifier',
  'clientsecret',
  'secret',
  'apikey',
  'authorization',
  'creditcardnumber',
  'cvv',
  'pin',
]);

const PERSONAL_IDENTITY_KEYS = new Set(['name', 'avatarurl']);

export interface SanitizeOptions {
  redactPersonalFields?: boolean;
}

/**
 * Mascara endereço de e-mail preservando apenas o primeiro caractere local e o domínio.
 */
export function maskEmail(value: string): string {
  if (typeof value !== 'string') {
    return '[REDACTED_EMAIL]';
  }
  const trimmed = value.trim();
  const atIndex = trimmed.indexOf('@');
  if (atIndex <= 0 || atIndex === trimmed.length - 1) {
    return '[REDACTED_EMAIL]';
  }
  const local = trimmed.slice(0, atIndex);
  const domain = trimmed.slice(atIndex + 1);
  if (!domain || domain.includes('@')) {
    return '[REDACTED_EMAIL]';
  }
  return `${local[0]}***@${domain}`;
}

/**
 * Sanitiza recursivamente objetos e arrays substituindo dados sensíveis por [REDACTED].
 * Mascara PII (e-mail, notas e campos pessoais em endpoints de conta/auth) para conformidade LGPD.
 */
export function sanitizePayload(
  payload: any,
  options?: SanitizeOptions,
  seen = new WeakSet(),
): any {
  if (payload === null || payload === undefined) {
    return payload;
  }

  if (typeof payload !== 'object') {
    return payload;
  }

  // Tratamento de referências circulares
  if (seen.has(payload)) {
    return '[CIRCULAR]';
  }
  seen.add(payload);

  if (Array.isArray(payload)) {
    return payload.map((item) => sanitizePayload(item, options, seen));
  }

  const sanitized: Record<string, any> = {};

  for (const [key, value] of Object.entries(payload)) {
    const normalizedKey = key.toLowerCase().replace(/[-_]/g, '');

    if (SENSITIVE_KEYS.has(normalizedKey)) {
      sanitized[key] = '[REDACTED]';
    } else if (normalizedKey === 'email') {
      sanitized[key] = typeof value === 'string' ? maskEmail(value) : '[REDACTED_EMAIL]';
    } else if (normalizedKey === 'notes') {
      sanitized[key] = '[REDACTED_NOTE]';
    } else if (options?.redactPersonalFields && PERSONAL_IDENTITY_KEYS.has(normalizedKey)) {
      sanitized[key] = '[REDACTED_PII]';
    } else if (typeof value === 'object' && value !== null) {
      sanitized[key] = sanitizePayload(value, options, seen);
    } else {
      sanitized[key] = value;
    }
  }

  return sanitized;
}
