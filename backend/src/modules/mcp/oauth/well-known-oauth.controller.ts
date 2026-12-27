import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import {
  getMcpPublicUrl,
  getMcpResourceUrl,
  getOAuthFrontendUrl,
  isOAuthDcrEnabled,
  isOAuthEnabled,
} from '../../../common/utils/oauth.util';

@ApiExcludeController()
@Controller('.well-known')
export class WellKnownOAuthController {
  private assertEnabled(): void {
    if (!isOAuthEnabled()) {
      throw new ServiceUnavailableException('OAuth 2.1 está desabilitado.');
    }
  }

  @Get('oauth-protected-resource')
  getProtectedResourceMetadata() {
    this.assertEnabled();
    const publicUrl = getMcpPublicUrl();
    return {
      resource: getMcpResourceUrl(publicUrl),
      authorization_servers: [publicUrl],
      scopes_supported: ['mcp:read', 'mcp:write'],
      bearer_methods_supported: ['header'],
    };
  }

  @Get('oauth-protected-resource/mcp')
  getProtectedResourceMcpMetadata() {
    return this.getProtectedResourceMetadata();
  }

  @Get('oauth-authorization-server')
  getAuthorizationServerMetadata() {
    this.assertEnabled();
    const publicUrl = getMcpPublicUrl();
    const frontendUrl = getOAuthFrontendUrl();
    return {
      issuer: publicUrl,
      authorization_endpoint: `${frontendUrl}/oauth/authorize`,
      token_endpoint: `${publicUrl}/oauth/token`,
      ...(isOAuthDcrEnabled()
        ? { registration_endpoint: `${publicUrl}/oauth/register` }
        : {}),
      revocation_endpoint: `${publicUrl}/oauth/revoke`,
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'],
      scopes_supported: ['mcp:read', 'mcp:write'],
    };
  }
}
