import { CanActivate, ExecutionContext, HttpStatus, Injectable, Optional } from '@nestjs/common';
import {
  getProtectedResourceMetadataUrl,
  isOAuthEnabled,
} from '../../../common/utils/oauth.util';
import { McpTokensService } from '../mcp-tokens.service';
import { McpAuditService } from '../mcp-audit.service';
import { OAUTH_ACCESS_TOKEN_PREFIX, OAuthService } from '../oauth/oauth.service';
import { buildJsonRpcError, extractRequestMeta, McpAuthenticatedRequest } from '../mcp.types';

@Injectable()
export class McpAuthGuard implements CanActivate {
  constructor(
    private readonly mcpTokensService: McpTokensService,
    @Optional() private readonly mcpAuditService?: McpAuditService,
    @Optional() private readonly oauthService?: OAuthService,
  ) {}

  private buildWwwAuthenticateHeader(): string {
    if (isOAuthEnabled()) {
      return `Bearer realm="mcp", resource_metadata="${getProtectedResourceMetadataUrl()}"`;
    }
    return 'Bearer realm="mcp"';
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const http = context.switchToHttp();
    const req = http.getRequest<McpAuthenticatedRequest>();
    const res = http.getResponse();

    const authHeader = req.headers?.authorization;
    const match =
      typeof authHeader === 'string' ? authHeader.match(/^Bearer\s+(.+)$/i) : null;
    const rawToken = match ? match[1].trim() : '';

    if (!rawToken) {
      const meta = extractRequestMeta(req);
      this.mcpAuditService
        ?.logSecurityFailure({
          reason: 'Missing Bearer token',
          endpoint: req.originalUrl || req.url || '/mcp',
          statusCode: HttpStatus.UNAUTHORIZED,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        })
        .catch(() => undefined);

      res.setHeader('WWW-Authenticate', this.buildWwwAuthenticateHeader());
      res
        .status(HttpStatus.UNAUTHORIZED)
        .json(buildJsonRpcError(-32001, 'Missing Bearer token.'));
      return false;
    }

    try {
      const authContext =
        rawToken.startsWith(OAUTH_ACCESS_TOKEN_PREFIX) && this.oauthService
          ? await this.oauthService.validateAccessToken(rawToken)
          : await this.mcpTokensService.validateBearerToken(rawToken);
      req.mcpAuth = authContext;
      return true;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Invalid MCP token.';
      const meta = extractRequestMeta(req);
      this.mcpAuditService
        ?.logSecurityFailure({
          reason: message,
          endpoint: req.originalUrl || req.url || '/mcp',
          statusCode: HttpStatus.UNAUTHORIZED,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        })
        .catch(() => undefined);

      res.setHeader('WWW-Authenticate', this.buildWwwAuthenticateHeader());
      res
        .status(HttpStatus.UNAUTHORIZED)
        .json(buildJsonRpcError(-32001, message));
      return false;
    }
  }
}
