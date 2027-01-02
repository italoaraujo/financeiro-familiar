/**
 * Indica se o servidor MCP remoto está habilitado com base em MCP_ENABLED.
 * Padrão: habilitado (true). Valores falsy explícitos: 'false', '0', 'no', 'off'.
 */
export function isMcpEnabled(envValue: string | undefined = process.env.MCP_ENABLED): boolean {
  if (envValue === undefined || envValue === null) {
    return true;
  }
  const normalized = envValue.trim().toLowerCase();
  if (normalized === '') {
    return true;
  }
  return !['false', '0', 'no', 'off'].includes(normalized);
}
