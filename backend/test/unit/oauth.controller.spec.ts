import { ServiceUnavailableException } from '@nestjs/common';
import { WellKnownOAuthController } from '../../src/modules/mcp/oauth/well-known-oauth.controller';
import { OAuthController } from '../../src/modules/mcp/oauth/oauth.controller';

describe('WellKnownOAuthController', () => {
  const saved = {
    OAUTH_ENABLED: process.env.OAUTH_ENABLED,
    OAUTH_DCR_ENABLED: process.env.OAUTH_DCR_ENABLED,
    MCP_PUBLIC_URL: process.env.MCP_PUBLIC_URL,
    OAUTH_FRONTEND_URL: process.env.OAUTH_FRONTEND_URL,
  };
  let controller: WellKnownOAuthController;

  beforeEach(() => {
    controller = new WellKnownOAuthController();
    delete process.env.OAUTH_ENABLED;
    delete process.env.OAUTH_DCR_ENABLED;
    process.env.MCP_PUBLIC_URL = 'https://api.example.com';
    process.env.OAUTH_FRONTEND_URL = 'https://app.example.com';
  });

  afterEach(() => {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  it('returns RFC 9728 protected resource metadata on both root and /mcp routes', () => {
    const expected = {
      resource: 'https://api.example.com/mcp',
      authorization_servers: ['https://api.example.com'],
      scopes_supported: ['mcp:read', 'mcp:write'],
      bearer_methods_supported: ['header'],
    };
    expect(controller.getProtectedResourceMetadata()).toEqual(expected);
    expect(controller.getProtectedResourceMcpMetadata()).toEqual(expected);
  });

  it('returns RFC 8414 authorization server metadata and hides registration_endpoint when DCR is disabled', () => {
    const withDcr = controller.getAuthorizationServerMetadata();
    expect(withDcr.issuer).toBe('https://api.example.com');
    expect(withDcr.authorization_endpoint).toBe('https://app.example.com/oauth/authorize');
    expect(withDcr.token_endpoint).toBe('https://api.example.com/oauth/token');
    expect(withDcr.registration_endpoint).toBe('https://api.example.com/oauth/register');
    expect(withDcr.revocation_endpoint).toBe('https://api.example.com/oauth/revoke');
    expect(withDcr.code_challenge_methods_supported).toEqual(['S256']);
    expect(withDcr.token_endpoint_auth_methods_supported).toEqual(['none']);

    process.env.OAUTH_DCR_ENABLED = 'false';
    const withoutDcr = controller.getAuthorizationServerMetadata();
    expect(withoutDcr.registration_endpoint).toBeUndefined();
  });

  it('returns 503 when OAUTH_ENABLED=false', () => {
    process.env.OAUTH_ENABLED = 'false';
    expect(() => controller.getProtectedResourceMetadata()).toThrow(ServiceUnavailableException);
    expect(() => controller.getAuthorizationServerMetadata()).toThrow(ServiceUnavailableException);
  });
});

describe('OAuthController', () => {
  it('delegates register, authorize, token (with no-store), revoke, and connections', async () => {
    const clientsService = {
      registerClient: jest.fn().mockResolvedValue({ client_id: 'mcp_1' }),
    };
    const oauthService = {
      getAuthorizeInfo: jest.fn().mockResolvedValue({ clientName: 'Test' }),
      handleAuthorizeDecision: jest.fn().mockResolvedValue({ redirectUrl: 'https://cb' }),
      exchangeToken: jest.fn().mockResolvedValue({ access_token: 'fmoa_1' }),
      revokeToken: jest.fn().mockResolvedValue({ revoked: true }),
      listConnections: jest.fn().mockResolvedValue([{ id: 'c1' }]),
      revokeConnection: jest.fn().mockResolvedValue({ revoked: true, id: 'c1' }),
    };
    const controller = new OAuthController(clientsService as any, oauthService as any);
    const res = { setHeader: jest.fn() };

    expect(await controller.register({ body: { redirect_uris: ['https://cb'] } } as any)).toEqual({
      client_id: 'mcp_1',
    });
    expect(await controller.getAuthorizeInfo({ client_id: 'mcp_1' })).toEqual({
      clientName: 'Test',
    });
    expect(await controller.handleAuthorizeDecision('u1', { body: { approve: true } } as any)).toEqual({
      redirectUrl: 'https://cb',
    });
    expect(await controller.token({ body: { grant_type: 'authorization_code' } } as any, res as any)).toEqual({
      access_token: 'fmoa_1',
    });
    expect(res.setHeader).toHaveBeenCalledWith('Cache-Control', 'no-store');
    expect(res.setHeader).toHaveBeenCalledWith('Pragma', 'no-cache');
    expect(await controller.revoke({ body: { token: 'fmoa_1' } } as any)).toEqual({ revoked: true });
    expect(await controller.listConnections('u1')).toEqual([{ id: 'c1' }]);
    expect(await controller.revokeConnection('u1', 'c1')).toEqual({ revoked: true, id: 'c1' });
  });

  it('applies @Throttle limits on register, token, and revoke endpoints', () => {
    expect(Reflect.getMetadata('THROTTLER:LIMITdefault', OAuthController.prototype.register)).toBe(10);
    expect(Reflect.getMetadata('THROTTLER:LIMITdefault', OAuthController.prototype.token)).toBe(20);
    expect(Reflect.getMetadata('THROTTLER:LIMITdefault', OAuthController.prototype.revoke)).toBe(20);
  });
});
