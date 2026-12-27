import { CanActivate, ExecutionContext, HttpStatus, Injectable, Optional } from '@nestjs/common';
import { getAllowedCorsOrigins } from '../../../common/utils/cors.util';
import { isMcpEnabled } from '../../../common/utils/mcp.util';
import { McpAuditService } from '../mcp-audit.service';
import { buildJsonRpcError, extractRequestMeta } from '../mcp.types';

@Injectable()
export class McpOriginGuard implements CanActivate {
  constructor(@Optional() private readonly mcpAuditService?: McpAuditService) {}

  canActivate(context: ExecutionContext): boolean {
    const http = context.switchToHttp();
    const req = http.getRequest();
    const res = http.getResponse();

    if (!isMcpEnabled()) {
      res
        .status(HttpStatus.SERVICE_UNAVAILABLE)
        .json(buildJsonRpcError(-32000, 'MCP server is disabled.'));
      return false;
    }

    const origin = req.headers?.origin;
    if (typeof origin === 'string' && origin.trim().length > 0) {
      const normalizedOrigin = origin.trim();
      const allowedOrigins = getAllowedCorsOrigins();
      if (!allowedOrigins.includes(normalizedOrigin)) {
        const meta = extractRequestMeta(req);
        this.mcpAuditService
          ?.logSecurityFailure({
            reason: `Disallowed Origin: ${normalizedOrigin}`,
            endpoint: req.originalUrl || req.url || '/mcp',
            statusCode: HttpStatus.FORBIDDEN,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
          })
          .catch(() => undefined);

        res
          .status(HttpStatus.FORBIDDEN)
          .json(buildJsonRpcError(-32000, 'Origin not allowed.'));
        return false;
      }
    }

    return true;
  }
}
