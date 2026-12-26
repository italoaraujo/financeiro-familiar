import { CanActivate, ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import { getAllowedCorsOrigins } from '../../../common/utils/cors.util';
import { isMcpEnabled } from '../../../common/utils/mcp.util';
import { buildJsonRpcError } from '../mcp.types';

@Injectable()
export class McpOriginGuard implements CanActivate {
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
        res
          .status(HttpStatus.FORBIDDEN)
          .json(buildJsonRpcError(-32000, 'Origin not allowed.'));
        return false;
      }
    }

    return true;
  }
}
