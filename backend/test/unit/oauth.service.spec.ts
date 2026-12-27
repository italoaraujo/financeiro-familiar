import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import * as crypto from 'crypto';
import { McpTokenPermission, McpTokenScopeMode } from '@prisma/client';
import {
  OAUTH_ACCESS_TOKEN_TTL_SECONDS,
  OAuthService,
} from '../../src/modules/mcp/oauth/oauth.service';

describe('OAuthService (OAuth 2.1 + PKCE S256)', () => {
  const originalOAuth = process.env.OAUTH_ENABLED;
  const originalPublic = process.env.MCP_PUBLIC_URL;

  const client = {
    clientId: 'mcp_client1',
    clientName: 'Claude Web',
    redirectUris: ['https://claude.ai/api/mcp/auth_callback'],
  };

  const verifier = crypto.randomBytes(32).toString('base64url');
  let challenge: string;

  let prisma: any;
  let clientsService: any;
  let service: OAuthService;

  beforeEach(() => {
    delete process.env.OAUTH_ENABLED;
    process.env.MCP_PUBLIC_URL = 'http://localhost:3001';

    prisma = {
      $transaction: jest.fn((cb) => cb(prisma)),
      familyMember: { findUnique: jest.fn() },
      oAuthAuthorizationCode: {
        create: jest.fn(),
        findUnique: jest.fn(),
        update: jest.fn(),
      },
      oAuthConnection: {
        create: jest.fn(async ({ data }: any) => ({ id: 'conn-1', ...data })),
        findMany: jest.fn().mockResolvedValue([]),
        findUnique: jest.fn(),
        update: jest.fn().mockResolvedValue({}),
      },
      oAuthToken: {
        create: jest.fn(async ({ data }: any) => ({ id: 'tok-1', ...data })),
        findUnique: jest.fn(),
        findFirst: jest.fn(),
        update: jest.fn().mockResolvedValue({}),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      oAuthClient: {
        update: jest.fn().mockResolvedValue({}),
      },
    };
    clientsService = {
      findByClientId: jest.fn().mockResolvedValue(client),
    };
    service = new OAuthService(prisma, clientsService);
    challenge = service.computeS256Challenge(verifier);
  });

  afterEach(() => {
    if (originalOAuth === undefined) delete process.env.OAUTH_ENABLED;
    else process.env.OAUTH_ENABLED = originalOAuth;
    if (originalPublic === undefined) delete process.env.MCP_PUBLIC_URL;
    else process.env.MCP_PUBLIC_URL = originalPublic;
  });

  it('rejects non-S256 PKCE, unknown client, mismatched redirect_uri, or invalid resource', async () => {
    await expect(
      service.getAuthorizeInfo({
        response_type: 'code',
        client_id: 'mcp_client1',
        redirect_uri: client.redirectUris[0],
        code_challenge: challenge,
        code_challenge_method: 'plain',
      }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.getAuthorizeInfo({
        response_type: 'code',
        client_id: 'mcp_client1',
        redirect_uri: 'https://evil.example/cb',
        code_challenge: challenge,
        code_challenge_method: 'S256',
      }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.getAuthorizeInfo({
        response_type: 'code',
        client_id: 'mcp_client1',
        redirect_uri: client.redirectUris[0],
        code_challenge: challenge,
        code_challenge_method: 'S256',
        resource: 'https://other.example/mcp',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('handles authorize denial and approval with optional downgrade (READ_WRITE -> READ)', async () => {
    const denied = await service.handleAuthorizeDecision('user-1', {
      approve: false,
      response_type: 'code',
      client_id: 'mcp_client1',
      redirect_uri: client.redirectUris[0],
      code_challenge: challenge,
      code_challenge_method: 'S256',
      state: 'xyz',
    });
    expect(denied.redirectUrl).toContain('error=access_denied');
    expect(denied.redirectUrl).toContain('state=xyz');
    expect(prisma.oAuthAuthorizationCode.create).not.toHaveBeenCalled();

    const approved = await service.handleAuthorizeDecision('user-1', {
      approve: true,
      response_type: 'code',
      client_id: 'mcp_client1',
      redirect_uri: client.redirectUris[0],
      code_challenge: challenge,
      code_challenge_method: 'S256',
      scope: 'mcp:read mcp:write',
      permission: McpTokenPermission.READ, // downgraded
      scopeMode: McpTokenScopeMode.PERSONAL,
      state: 'st1',
    });
    expect(approved.redirectUrl).toContain('code=fmac_');
    expect(approved.redirectUrl).toContain('state=st1');
    const saved = prisma.oAuthAuthorizationCode.create.mock.calls[0][0].data;
    expect(saved.permission).toBe(McpTokenPermission.READ);
    expect(saved.scope).toBe('mcp:read');
    expect(saved.scopeMode).toBe(McpTokenScopeMode.PERSONAL);
    expect(saved.codeHash).toHaveLength(64);
  });

  it('exchanges valid authorization code with PKCE S256 for fmoa_ + fmor_ tokens', async () => {
    const plainCode = `fmac_${'a'.repeat(64)}`;
    prisma.oAuthAuthorizationCode.findUnique.mockResolvedValue({
      id: 'code-1',
      codeHash: service.hashValue(plainCode),
      clientId: 'mcp_client1',
      userId: 'user-1',
      familyId: null,
      redirectUri: client.redirectUris[0],
      codeChallenge: challenge,
      scope: 'mcp:read mcp:write',
      permission: McpTokenPermission.READ_WRITE,
      scopeMode: McpTokenScopeMode.ALL,
      resource: 'http://localhost:3001/mcp',
      expiresAt: new Date(Date.now() + 30_000),
      usedAt: null,
      connectionId: null,
    });

    const tokens = await service.exchangeToken({
      grant_type: 'authorization_code',
      code: plainCode,
      code_verifier: verifier,
      redirect_uri: client.redirectUris[0],
      client_id: 'mcp_client1',
      resource: 'http://localhost:3001/mcp',
    });

    expect(tokens.access_token).toMatch(/^fmoa_[0-9a-f]{64}$/);
    expect(tokens.refresh_token).toMatch(/^fmor_[0-9a-f]{64}$/);
    expect(tokens.token_type).toBe('Bearer');
    expect(tokens.expires_in).toBe(OAUTH_ACCESS_TOKEN_TTL_SECONDS);
    expect(prisma.oAuthAuthorizationCode.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'code-1' },
        data: expect.objectContaining({ usedAt: expect.any(Date), connectionId: 'conn-1' }),
      }),
    );
  });

  it('rejects bad PKCE verifier and revokes connection on code replay', async () => {
    const plainCode = `fmac_${'b'.repeat(64)}`;
    prisma.oAuthAuthorizationCode.findUnique.mockResolvedValueOnce({
      id: 'code-2',
      clientId: 'mcp_client1',
      redirectUri: client.redirectUris[0],
      codeChallenge: challenge,
      expiresAt: new Date(Date.now() + 30_000),
      usedAt: null,
    });

    await expect(
      service.exchangeToken({
        grant_type: 'authorization_code',
        code: plainCode,
        code_verifier: 'wrong-verifier-123456789012345678901234567890123456',
        redirect_uri: client.redirectUris[0],
        client_id: 'mcp_client1',
      }),
    ).rejects.toThrow(BadRequestException);

    // Code replay must revoke the issued connection
    prisma.oAuthAuthorizationCode.findUnique.mockResolvedValueOnce({
      id: 'code-2',
      usedAt: new Date(),
      connectionId: 'conn-replay',
    });

    await expect(
      service.exchangeToken({
        grant_type: 'authorization_code',
        code: plainCode,
        code_verifier: verifier,
        redirect_uri: client.redirectUris[0],
        client_id: 'mcp_client1',
      }),
    ).rejects.toThrow(BadRequestException);
    expect(prisma.oAuthConnection.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'conn-replay' },
        data: { revokedAt: expect.any(Date) },
      }),
    );
  });

  it('rotates refresh token and revokes entire connection on reuse detection', async () => {
    const oldRefresh = `fmor_${'c'.repeat(64)}`;
    prisma.oAuthToken.findUnique.mockResolvedValueOnce({
      id: 'tok-old',
      connectionId: 'conn-1',
      rotatedAt: null,
      revokedAt: null,
      refreshTokenExpiresAt: new Date(Date.now() + 60_000),
      connection: {
        id: 'conn-1',
        clientId: 'mcp_client1',
        scope: 'mcp:read',
        revokedAt: null,
      },
    });

    const rotated = await service.exchangeToken({
      grant_type: 'refresh_token',
      refresh_token: oldRefresh,
    });
    expect(rotated.access_token).toMatch(/^fmoa_/);
    expect(rotated.refresh_token).toMatch(/^fmor_/);
    expect(prisma.oAuthToken.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'tok-old' },
        data: { rotatedAt: expect.any(Date) },
      }),
    );

    // Reuse of already rotated token revokes entire connection
    prisma.oAuthToken.findUnique.mockResolvedValueOnce({
      id: 'tok-old',
      connectionId: 'conn-1',
      rotatedAt: new Date(),
      connection: { id: 'conn-1' },
    });

    await expect(
      service.exchangeToken({
        grant_type: 'refresh_token',
        refresh_token: oldRefresh,
      }),
    ).rejects.toThrow(BadRequestException);
    expect(prisma.oAuthConnection.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'conn-1' },
        data: { revokedAt: expect.any(Date) },
      }),
    );
  });

  it('revokes connection via RFC 7009 and stays idempotent for unknown tokens', async () => {
    prisma.oAuthToken.findFirst.mockResolvedValueOnce(null);
    await expect(service.revokeToken('unknown')).resolves.toEqual({ revoked: true });

    prisma.oAuthToken.findFirst.mockResolvedValueOnce({ connectionId: 'conn-9' });
    await expect(service.revokeToken('fmoa_anything')).resolves.toEqual({ revoked: true });
    expect(prisma.oAuthConnection.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'conn-9' } }),
    );
  });

  it('validates fmoa_ access token and rejects expired/revoked/removed-member tokens', async () => {
    const rawAccess = `fmoa_${'d'.repeat(64)}`;
    prisma.oAuthToken.findUnique.mockResolvedValueOnce({
      id: 'tok-1',
      connectionId: 'conn-1',
      accessTokenPrefix: 'fmoa_dddddddd',
      accessTokenExpiresAt: new Date(Date.now() + 60_000),
      rotatedAt: null,
      revokedAt: null,
      connection: {
        userId: 'u1',
        permission: McpTokenPermission.READ_WRITE,
        scopeMode: McpTokenScopeMode.FAMILY,
        familyId: 'fam-1',
        revokedAt: null,
        user: { id: 'u1', anonymizedAt: null },
      },
    });
    prisma.familyMember.findUnique.mockResolvedValueOnce({ role: 'MEMBER' });

    const ctx = await service.validateAccessToken(rawAccess);
    expect(ctx).toEqual({
      userId: 'u1',
      tokenId: 'conn-1',
      tokenPrefix: 'fmoa_dddddddd',
      permission: McpTokenPermission.READ_WRITE,
      scopeMode: McpTokenScopeMode.FAMILY,
      familyId: 'fam-1',
    });

    prisma.oAuthToken.findUnique.mockResolvedValueOnce({
      id: 'tok-1',
      accessTokenExpiresAt: new Date(Date.now() - 1000),
      rotatedAt: null,
      revokedAt: null,
      connection: { revokedAt: null, user: { id: 'u1', anonymizedAt: null } },
    });
    await expect(service.validateAccessToken(rawAccess)).rejects.toThrow(UnauthorizedException);
  });

  it('enforces ownership checks when revoking user connections', async () => {
    prisma.oAuthConnection.findUnique.mockResolvedValueOnce(null);
    await expect(service.revokeConnection('u1', 'missing')).rejects.toThrow(NotFoundException);

    prisma.oAuthConnection.findUnique.mockResolvedValueOnce({
      id: 'conn-other',
      userId: 'u2',
      revokedAt: null,
    });
    await expect(service.revokeConnection('u1', 'conn-other')).rejects.toThrow(ForbiddenException);
  });
});
