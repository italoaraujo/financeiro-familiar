import { CanActivate, ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import { McpTokensService } from '../mcp-tokens.service';
import { buildJsonRpcError, McpAuthenticatedRequest } from '../mcp.types';

@Injectable()
export class McpAuthGuard implements CanActivate {
  constructor(private readonly mcpTokensService: McpTokensService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const http = context.switchToHttp();
    const req = http.getRequest<McpAuthenticatedRequest>();
    const res = http.getResponse();

    const authHeader = req.headers?.authorization;
    const match =
      typeof authHeader === 'string' ? authHeader.match(/^Bearer\s+(.+)$/i) : null;
    const rawToken = match ? match[1].trim() : '';

    if (!rawToken) {
      res.setHeader('WWW-Authenticate', 'Bearer realm="mcp"');
      res
        .status(HttpStatus.UNAUTHORIZED)
        .json(buildJsonRpcError(-32001, 'Missing Bearer token.'));
      return false;
    }

    try {
      const authContext = await this.mcpTokensService.validateBearerToken(rawToken);
      req.mcpAuth = authContext;
      return true;
    } catch (error) {
      res.setHeader('WWW-Authenticate', 'Bearer realm="mcp"');
      res
        .status(HttpStatus.UNAUTHORIZED)
        .json(
          buildJsonRpcError(
            -32001,
            error instanceof Error ? error.message : 'Invalid MCP token.',
          ),
        );
      return false;
    }
  }
}
