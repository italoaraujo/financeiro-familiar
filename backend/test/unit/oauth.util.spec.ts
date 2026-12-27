import {
  getMcpPublicUrl,
  getMcpResourceUrl,
  getOAuthFrontendUrl,
  getProtectedResourceMetadataUrl,
  isOAuthDcrEnabled,
  isOAuthEnabled,
  isValidRedirectUri,
} from '../../src/common/utils/oauth.util';

describe('oauth.util', () => {
  const saved = {
    OAUTH_ENABLED: process.env.OAUTH_ENABLED,
    OAUTH_DCR_ENABLED: process.env.OAUTH_DCR_ENABLED,
    MCP_PUBLIC_URL: process.env.MCP_PUBLIC_URL,
    OAUTH_FRONTEND_URL: process.env.OAUTH_FRONTEND_URL,
    ALLOWED_ORIGINS: process.env.ALLOWED_ORIGINS,
  };

  afterEach(() => {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  it('defaults OAUTH_ENABLED and OAUTH_DCR_ENABLED to true and respects falsy values', () => {
    delete process.env.OAUTH_ENABLED;
    delete process.env.OAUTH_DCR_ENABLED;
    expect(isOAuthEnabled()).toBe(true);
    expect(isOAuthDcrEnabled()).toBe(true);
    expect(isOAuthEnabled('false')).toBe(false);
    expect(isOAuthEnabled('0')).toBe(false);
    expect(isOAuthDcrEnabled('OFF')).toBe(false);
    expect(isOAuthDcrEnabled('no')).toBe(false);
  });

  it('resolves and normalizes public, frontend, resource, and metadata URLs', () => {
    delete process.env.MCP_PUBLIC_URL;
    delete process.env.OAUTH_FRONTEND_URL;
    process.env.ALLOWED_ORIGINS = 'https://app.example.com,http://localhost:3000';

    expect(getMcpPublicUrl()).toBe('http://localhost:3001');
    expect(getMcpResourceUrl()).toBe('http://localhost:3001/mcp');
    expect(getProtectedResourceMetadataUrl()).toBe(
      'http://localhost:3001/.well-known/oauth-protected-resource/mcp',
    );
    expect(getOAuthFrontendUrl()).toBe('https://app.example.com');

    expect(getMcpPublicUrl('https://api.example.com///')).toBe('https://api.example.com');
    expect(getOAuthFrontendUrl('https://web.example.com/')).toBe('https://web.example.com');
  });

  it('validates redirect URIs allowing only https or loopback http without fragments', () => {
    expect(isValidRedirectUri('https://claude.ai/api/mcp/auth_callback')).toBe(true);
    expect(isValidRedirectUri('http://localhost:3000/callback')).toBe(true);
    expect(isValidRedirectUri('http://127.0.0.1:8080/cb')).toBe(true);
    expect(isValidRedirectUri('http://[::1]:5173/cb')).toBe(true);

    expect(isValidRedirectUri('http://evil.example.com/cb')).toBe(false);
    expect(isValidRedirectUri('https://claude.ai/cb#frag')).toBe(false);
    expect(isValidRedirectUri('javascript:alert(1)')).toBe(false);
    expect(isValidRedirectUri(' https://claude.ai/cb')).toBe(false);
    expect(isValidRedirectUri('not-a-url')).toBe(false);
  });
});
