import { Request } from 'express';
import { McpAuthContext } from './mcp-tokens.service';

export { McpAuthContext };

export interface McpRequestMeta {
  ipAddress: string | null;
  userAgent: string | null;
}

export interface McpAuthenticatedRequest extends Request {
  mcpAuth?: McpAuthContext;
}

export function extractRequestMeta(req: any): McpRequestMeta {
  const rawForwarded = req?.headers?.['x-forwarded-for'];
  const forwardedIp =
    typeof rawForwarded === 'string'
      ? rawForwarded.split(',')[0].trim()
      : Array.isArray(rawForwarded)
        ? rawForwarded[0]?.trim()
        : null;
  const resolvedIp = req?.ip || forwardedIp || req?.socket?.remoteAddress || null;
  const ipAddress = typeof resolvedIp === 'string' ? resolvedIp.slice(0, 45) : null;
  const rawAgent = req?.headers?.['user-agent'];
  const userAgent = typeof rawAgent === 'string' ? rawAgent.slice(0, 255) : null;
  return { ipAddress, userAgent };
}

export function buildJsonRpcError(code: number, message: string) {
  return {
    jsonrpc: '2.0' as const,
    error: {
      code,
      message,
    },
    id: null,
  };
}
