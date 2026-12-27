import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { McpTokenPermission, McpTokenScopeMode } from '@prisma/client';
import { McpOriginGuard } from '../../src/modules/mcp/guards/mcp-origin.guard';
import { McpAuthGuard } from '../../src/modules/mcp/guards/mcp-auth.guard';
import { McpContextValidator } from '../../src/modules/mcp/mcp-context.validator';
import { McpAuthContext } from '../../src/modules/mcp/mcp.types';

function createHttpContext(headers: Record<string, string> = {}) {
  const req: any = { headers, ip: '127.0.0.1' };
  const res: any = {
    statusCode: 200,
    headers: {} as Record<string, string>,
    body: undefined as any,
    setHeader: jest.fn((k: string, v: string) => {
      res.headers[k] = v;
    }),
    status: jest.fn((code: number) => {
      res.statusCode = code;
      return res;
    }),
    json: jest.fn((payload: any) => {
      res.body = payload;
      return res;
    }),
  };

  const context = {
    switchToHttp: () => ({
      getRequest: () => req,
      getResponse: () => res,
    }),
  } as unknown as ExecutionContext;

  return { req, res, context };
}

describe('McpOriginGuard', () => {
  const originalEnabled = process.env.MCP_ENABLED;
  const originalOrigins = process.env.ALLOWED_ORIGINS;
  let guard: McpOriginGuard;

  beforeEach(() => {
    guard = new McpOriginGuard();
    delete process.env.MCP_ENABLED;
    process.env.ALLOWED_ORIGINS = 'http://localhost:3000,https://app.example.com';
  });

  afterEach(() => {
    if (originalEnabled === undefined) delete process.env.MCP_ENABLED;
    else process.env.MCP_ENABLED = originalEnabled;
    if (originalOrigins === undefined) delete process.env.ALLOWED_ORIGINS;
    else process.env.ALLOWED_ORIGINS = originalOrigins;
  });

  it('returns 503 JSON-RPC error when MCP_ENABLED=false', () => {
    process.env.MCP_ENABLED = 'false';
    const { context, res } = createHttpContext();

    expect(guard.canActivate(context)).toBe(false);
    expect(res.statusCode).toBe(503);
    expect(res.body).toEqual({
      jsonrpc: '2.0',
      error: { code: -32000, message: 'MCP server is disabled.' },
      id: null,
    });
  });

  it('allows requests with no Origin header (CLI/server clients)', () => {
    const { context } = createHttpContext({});
    expect(guard.canActivate(context)).toBe(true);
  });

  it('allows requests with Origin listed in ALLOWED_ORIGINS', () => {
    const { context } = createHttpContext({ origin: 'https://app.example.com' });
    expect(guard.canActivate(context)).toBe(true);
  });

  it('rejects requests with disallowed Origin with 403 JSON-RPC error', () => {
    const { context, res } = createHttpContext({ origin: 'https://evil.example' });

    expect(guard.canActivate(context)).toBe(false);
    expect(res.statusCode).toBe(403);
    expect(res.body.error.code).toBe(-32000);
  });
});

describe('McpAuthGuard', () => {
  const originalOAuth = process.env.OAUTH_ENABLED;
  const originalPublic = process.env.MCP_PUBLIC_URL;
  let guard: McpAuthGuard;
  let tokensService: { validateBearerToken: jest.Mock };
  let oauthService: { validateAccessToken: jest.Mock };

  beforeEach(() => {
    delete process.env.OAUTH_ENABLED;
    process.env.MCP_PUBLIC_URL = 'http://localhost:3001';
    tokensService = { validateBearerToken: jest.fn() };
    oauthService = { validateAccessToken: jest.fn() };
    guard = new McpAuthGuard(tokensService as any, undefined, oauthService as any);
  });

  afterEach(() => {
    if (originalOAuth === undefined) delete process.env.OAUTH_ENABLED;
    else process.env.OAUTH_ENABLED = originalOAuth;
    if (originalPublic === undefined) delete process.env.MCP_PUBLIC_URL;
    else process.env.MCP_PUBLIC_URL = originalPublic;
  });

  it('rejects missing Authorization header with 401 and WWW-Authenticate including resource_metadata', async () => {
    const { context, res } = createHttpContext({});

    const allowed = await guard.canActivate(context);

    expect(allowed).toBe(false);
    expect(res.statusCode).toBe(401);
    expect(res.headers['WWW-Authenticate']).toBe(
      'Bearer realm="mcp", resource_metadata="http://localhost:3001/.well-known/oauth-protected-resource/mcp"',
    );
    expect(res.body.error.code).toBe(-32001);
  });

  it('omits resource_metadata from WWW-Authenticate when OAUTH_ENABLED=false', async () => {
    process.env.OAUTH_ENABLED = 'false';
    const { context, res } = createHttpContext({});

    await guard.canActivate(context);
    expect(res.headers['WWW-Authenticate']).toBe('Bearer realm="mcp"');
  });

  it('rejects invalid token with 401 and WWW-Authenticate', async () => {
    tokensService.validateBearerToken.mockRejectedValue(new Error('Token MCP expirado'));
    const { context, res } = createHttpContext({
      authorization: `Bearer fm_${'b'.repeat(64)}`,
    });

    const allowed = await guard.canActivate(context);

    expect(allowed).toBe(false);
    expect(res.statusCode).toBe(401);
    expect(res.headers['WWW-Authenticate']).toContain('Bearer realm="mcp"');
    expect(res.body.error.message).toBe('Token MCP expirado');
  });

  it('routes fm_ tokens to McpTokensService and fmoa_ tokens to OAuthService', async () => {
    const patCtx: McpAuthContext = {
      userId: 'u1',
      tokenId: 't1',
      tokenPrefix: 'fm_bbbbbbbb',
      permission: McpTokenPermission.READ,
      scopeMode: McpTokenScopeMode.ALL,
      familyId: null,
    };
    tokensService.validateBearerToken.mockResolvedValue(patCtx);
    const patReq = createHttpContext({
      authorization: `Bearer fm_${'b'.repeat(64)}`,
    });
    expect(await guard.canActivate(patReq.context)).toBe(true);
    expect(patReq.req.mcpAuth).toEqual(patCtx);
    expect(oauthService.validateAccessToken).not.toHaveBeenCalled();

    const oauthCtx: McpAuthContext = {
      userId: 'u2',
      tokenId: 'conn-1',
      tokenPrefix: 'fmoa_ccccccc',
      permission: McpTokenPermission.READ_WRITE,
      scopeMode: McpTokenScopeMode.FAMILY,
      familyId: 'fam-A',
    };
    oauthService.validateAccessToken.mockResolvedValue(oauthCtx);
    const oaReq = createHttpContext({
      authorization: `Bearer fmoa_${'c'.repeat(64)}`,
    });
    expect(await guard.canActivate(oaReq.context)).toBe(true);
    expect(oaReq.req.mcpAuth).toEqual(oauthCtx);
  });
});

describe('McpContextValidator', () => {
  const validator = new McpContextValidator();

  const allAuth: McpAuthContext = {
    userId: 'u1',
    tokenId: 't1',
    tokenPrefix: 'fm_1',
    permission: McpTokenPermission.READ_WRITE,
    scopeMode: McpTokenScopeMode.ALL,
    familyId: null,
  };
  const personalAuth: McpAuthContext = {
    ...allAuth,
    permission: McpTokenPermission.READ,
    scopeMode: McpTokenScopeMode.PERSONAL,
  };
  const familyAuth: McpAuthContext = {
    ...allAuth,
    scopeMode: McpTokenScopeMode.FAMILY,
    familyId: 'fam-A',
  };

  it('resolves familyId accurately for ALL, PERSONAL, and FAMILY tokens', () => {
    expect(validator.resolveEffectiveFamilyId(allAuth)).toBeUndefined();
    expect(validator.resolveEffectiveFamilyId(allAuth, 'fam-X')).toBe('fam-X');

    expect(validator.resolveEffectiveFamilyId(personalAuth)).toBeUndefined();
    expect(() => validator.resolveEffectiveFamilyId(personalAuth, 'fam-A')).toThrow(
      ForbiddenException,
    );

    expect(validator.resolveEffectiveFamilyId(familyAuth)).toBe('fam-A');
    expect(validator.resolveEffectiveFamilyId(familyAuth, 'fam-A')).toBe('fam-A');
    expect(() => validator.resolveEffectiveFamilyId(familyAuth, 'fam-B')).toThrow(
      ForbiddenException,
    );
  });

  it('enforces entity-level family checks across scope modes', () => {
    expect(() => validator.assertEntityFamilyAllowed(allAuth, 'fam-Z')).not.toThrow();
    expect(() => validator.assertEntityFamilyAllowed(allAuth, null)).not.toThrow();

    expect(() => validator.assertEntityFamilyAllowed(personalAuth, null)).not.toThrow();
    expect(() => validator.assertEntityFamilyAllowed(personalAuth, 'fam-A')).toThrow(
      ForbiddenException,
    );

    expect(() => validator.assertEntityFamilyAllowed(familyAuth, 'fam-A')).not.toThrow();
    expect(() => validator.assertEntityFamilyAllowed(familyAuth, null)).toThrow(
      ForbiddenException,
    );
    expect(() => validator.assertEntityFamilyAllowed(familyAuth, 'fam-B')).toThrow(
      ForbiddenException,
    );
  });

  it('blocks READ tokens in assertWritePermission and allows READ_WRITE', () => {
    expect(() => validator.assertWritePermission(personalAuth)).toThrow(ForbiddenException);
    expect(() => validator.assertWritePermission(allAuth)).not.toThrow();
  });
});
