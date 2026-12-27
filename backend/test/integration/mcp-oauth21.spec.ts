import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import * as crypto from 'crypto';
import { McpTokenPermission, McpTokenScopeMode, Prisma } from '@prisma/client';
import { McpModule } from '../../src/modules/mcp/mcp.module';
import { PrismaService } from '../../src/prisma/prisma.service';
import { AccountsService } from '../../src/modules/accounts/accounts.service';
import { CreditCardsService } from '../../src/modules/credit-cards/credit-cards.service';
import { TransactionsService } from '../../src/modules/transactions/transactions.service';
import { CategoriesService } from '../../src/modules/categories/categories.service';
import { TagsService } from '../../src/modules/tags/tags.service';
import { BudgetsService } from '../../src/modules/budgets/budgets.service';
import { GoalsService } from '../../src/modules/goals/goals.service';
import { ReportsService } from '../../src/modules/reports/reports.service';
import { FamiliesService } from '../../src/modules/families/families.service';
import { AuditLogsService } from '../../src/modules/audit-logs/audit-logs.service';
import { OAuthService } from '../../src/modules/mcp/oauth/oauth.service';

function sha256(val: string) {
  return crypto.createHash('sha256').update(val).digest('hex');
}

describe('OAuth 2.1 + MCP Streamable HTTP End-to-End Integration', () => {
  let app: INestApplication;
  let baseUrl: string;
  let oauthService: OAuthService;

  const saved = {
    OAUTH_ENABLED: process.env.OAUTH_ENABLED,
    OAUTH_DCR_ENABLED: process.env.OAUTH_DCR_ENABLED,
    MCP_PUBLIC_URL: process.env.MCP_PUBLIC_URL,
    OAUTH_FRONTEND_URL: process.env.OAUTH_FRONTEND_URL,
  };

  const patToken = `fm_${'9'.repeat(64)}`;
  const clients = new Map<string, any>();
  const codes = new Map<string, any>();
  const connections = new Map<string, any>();
  const tokens = new Map<string, any>();
  let seq = 1;

  const nextId = (prefix: string) => `${prefix}-${seq++}`;

  const prismaMock: any = {
    $transaction: jest.fn(async (cb: any) => cb(prismaMock)),
    mcpApiKey: {
      findUnique: jest.fn(async ({ where }: any) => {
        if (where.tokenHash === sha256(patToken)) {
          return {
            id: 'pat-1',
            userId: 'user-pat',
            tokenPrefix: 'fm_99999999',
            permission: McpTokenPermission.READ,
            scopeMode: McpTokenScopeMode.ALL,
            familyId: null,
            revokedAt: null,
            expiresAt: null,
            user: { id: 'user-pat', email: 'pat@example.com', name: 'PAT User', anonymizedAt: null },
          };
        }
        return null;
      }),
      update: jest.fn().mockResolvedValue({}),
    },
    oAuthClient: {
      create: jest.fn(async ({ data }: any) => {
        const row = { id: nextId('cl'), ...data, createdAt: new Date() };
        clients.set(row.clientId, row);
        return row;
      }),
      findUnique: jest.fn(async ({ where }: any) => clients.get(where.clientId) ?? null),
      update: jest.fn(async ({ where, data }: any) => {
        const row = clients.get(where.clientId);
        if (row) Object.assign(row, data);
        return row;
      }),
    },
    oAuthAuthorizationCode: {
      create: jest.fn(async ({ data }: any) => {
        const row = { id: nextId('cd'), usedAt: null, connectionId: null, ...data, createdAt: new Date() };
        codes.set(row.codeHash, row);
        return row;
      }),
      findUnique: jest.fn(async ({ where }: any) => codes.get(where.codeHash) ?? null),
      update: jest.fn(async ({ where, data }: any) => {
        for (const row of codes.values()) {
          if (row.id === where.id) {
            Object.assign(row, data);
            return row;
          }
        }
        return null;
      }),
    },
    oAuthConnection: {
      create: jest.fn(async ({ data }: any) => {
        const row = { id: nextId('cn'), revokedAt: null, ...data, createdAt: new Date() };
        connections.set(row.id, row);
        return row;
      }),
      findUnique: jest.fn(async ({ where }: any) => connections.get(where.id) ?? null),
      update: jest.fn(async ({ where, data }: any) => {
        const row = connections.get(where.id);
        if (row) Object.assign(row, data);
        return row;
      }),
    },
    oAuthToken: {
      create: jest.fn(async ({ data }: any) => {
        const row = { id: nextId('tk'), rotatedAt: null, revokedAt: null, ...data, createdAt: new Date() };
        tokens.set(row.id, row);
        return row;
      }),
      findUnique: jest.fn(async ({ where }: any) => {
        for (const row of tokens.values()) {
          if (
            (where.accessTokenHash && row.accessTokenHash === where.accessTokenHash) ||
            (where.refreshTokenHash && row.refreshTokenHash === where.refreshTokenHash)
          ) {
            const conn = connections.get(row.connectionId);
            return {
              ...row,
              connection: conn
                ? { ...conn, user: { id: conn.userId, anonymizedAt: null } }
                : null,
            };
          }
        }
        return null;
      }),
      findFirst: jest.fn(async ({ where }: any) => {
        const hashes = (where.OR || []).map((c: any) => c.accessTokenHash || c.refreshTokenHash);
        for (const row of tokens.values()) {
          if (hashes.includes(row.accessTokenHash) || hashes.includes(row.refreshTokenHash)) {
            return { connectionId: row.connectionId };
          }
        }
        return null;
      }),
      update: jest.fn(async ({ where, data }: any) => {
        const row = tokens.get(where.id);
        if (row) Object.assign(row, data);
        return row;
      }),
      updateMany: jest.fn(async ({ where, data }: any) => {
        for (const row of tokens.values()) {
          if (row.connectionId === where.connectionId && row.revokedAt === null) {
            Object.assign(row, data);
          }
        }
        return { count: 1 };
      }),
    },
    familyMember: {
      findUnique: jest.fn().mockResolvedValue({ role: 'MEMBER' }),
    },
  };

  beforeAll(async () => {
    delete process.env.OAUTH_ENABLED;
    delete process.env.OAUTH_DCR_ENABLED;
    process.env.OAUTH_FRONTEND_URL = 'http://localhost:3000';

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [McpModule],
    })
      .overrideProvider(PrismaService)
      .useValue(prismaMock)
      .overrideProvider(AuditLogsService)
      .useValue({ createLog: jest.fn().mockResolvedValue(undefined) })
      .overrideProvider(AccountsService)
      .useValue({
        findAll: jest.fn(async (userId: string) => [
          { id: `acc-${userId}`, currentBalance: new Prisma.Decimal('100.00') },
        ]),
      })
      .overrideProvider(CreditCardsService)
      .useValue({ findAll: jest.fn().mockResolvedValue([]), getInvoiceDetails: jest.fn() })
      .overrideProvider(TransactionsService)
      .useValue({ findAll: jest.fn().mockResolvedValue({ data: [] }) })
      .overrideProvider(CategoriesService)
      .useValue({ findAll: jest.fn().mockResolvedValue([]) })
      .overrideProvider(TagsService)
      .useValue({ findAll: jest.fn().mockResolvedValue([]) })
      .overrideProvider(BudgetsService)
      .useValue({ findAll: jest.fn().mockResolvedValue([]) })
      .overrideProvider(GoalsService)
      .useValue({ findAll: jest.fn().mockResolvedValue([]) })
      .overrideProvider(ReportsService)
      .useValue({
        getDashboardSummary: jest.fn().mockResolvedValue({}),
        getExpensesByCategory: jest.fn().mockResolvedValue([]),
        getExpensesByTag: jest.fn().mockResolvedValue([]),
        getCashFlow: jest.fn().mockResolvedValue([]),
      })
      .overrideProvider(FamiliesService)
      .useValue({ getUserFamilies: jest.fn().mockResolvedValue([]), getFamilyPeople: jest.fn().mockResolvedValue([]) })
      .compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        transform: true,
        forbidNonWhitelisted: true,
      }),
    );
    await app.listen(0, '127.0.0.1');
    const addr = app.getHttpServer().address();
    baseUrl = `http://127.0.0.1:${addr.port}`;
    process.env.MCP_PUBLIC_URL = baseUrl;
    oauthService = moduleFixture.get<OAuthService>(OAuthService);
  });

  afterAll(async () => {
    await app.close();
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  it('completes full OAuth 2.1 lifecycle: 401 discovery -> DCR -> PKCE S256 -> /mcp -> refresh rotation -> reuse revokes -> PAT still works', async () => {
    // 1. Unauthenticated /mcp returns 401 with RFC 9728 resource_metadata
    const unauth = await fetch(`${baseUrl}/mcp`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    });
    expect(unauth.status).toBe(401);
    expect(unauth.headers.get('www-authenticate')).toContain(
      `resource_metadata="${baseUrl}/.well-known/oauth-protected-resource/mcp"`,
    );

    // 2. Discovery metadata (RFC 9728 + RFC 8414)
    const prm = await (await fetch(`${baseUrl}/.well-known/oauth-protected-resource/mcp`)).json();
    expect(prm.resource).toBe(`${baseUrl}/mcp`);
    expect(prm.scopes_supported).toEqual(['mcp:read', 'mcp:write']);

    const asm = await (await fetch(`${baseUrl}/.well-known/oauth-authorization-server`)).json();
    expect(asm.issuer).toBe(baseUrl);
    expect(asm.code_challenge_methods_supported).toEqual(['S256']);

    // 3. DCR (RFC 7591)
    const regRes = await fetch(`${baseUrl}/oauth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_name: 'Antigravity OAuth Test',
        redirect_uris: ['http://127.0.0.1:4444/callback'],
      }),
    });
    expect(regRes.status).toBe(201);
    const registered = await regRes.json();
    expect(registered.client_id).toMatch(/^mcp_/);

    // 4. Authorize approval (simulating authenticated consent screen decision)
    const verifier = crypto.randomBytes(32).toString('base64url');
    const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
    const { redirectUrl } = await oauthService.handleAuthorizeDecision('user-oauth', {
      approve: true,
      response_type: 'code',
      client_id: registered.client_id,
      redirect_uri: 'http://127.0.0.1:4444/callback',
      code_challenge: challenge,
      code_challenge_method: 'S256',
      scope: 'mcp:read mcp:write',
      state: 'st-123',
      resource: `${baseUrl}/mcp`,
    });
    const parsedRedirect = new URL(redirectUrl);
    const code = parsedRedirect.searchParams.get('code')!;
    expect(parsedRedirect.searchParams.get('state')).toBe('st-123');
    expect(code).toMatch(/^fmac_/);

    // 5. Exchange code via form-urlencoded POST /oauth/token
    const form = new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      code_verifier: verifier,
      redirect_uri: 'http://127.0.0.1:4444/callback',
      client_id: registered.client_id,
      resource: `${baseUrl}/mcp`,
    });
    const tokRes = await fetch(`${baseUrl}/oauth/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
    });
    expect(tokRes.status).toBe(200);
    expect(tokRes.headers.get('cache-control')).toBe('no-store');
    const tokJson = await tokRes.json();
    expect(tokJson.access_token).toMatch(/^fmoa_/);
    expect(tokJson.refresh_token).toMatch(/^fmor_/);

    // 6. Call POST /mcp with OAuth access token (16 tools for READ_WRITE)
    const mcpListRes = await fetch(`${baseUrl}/mcp`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Authorization: `Bearer ${tokJson.access_token}`,
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }),
    });
    expect(mcpListRes.status).toBe(200);
    const mcpListJson = await mcpListRes.json();
    expect(mcpListJson.result.tools).toHaveLength(16);

    // 7. Refresh token rotation
    const rotRes = await fetch(`${baseUrl}/oauth/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        grant_type: 'refresh_token',
        refresh_token: tokJson.refresh_token,
      }),
    });
    expect(rotRes.status).toBe(200);
    const rotJson = await rotRes.json();
    expect(rotJson.access_token).not.toBe(tokJson.access_token);
    expect(rotJson.refresh_token).not.toBe(tokJson.refresh_token);

    // 8. Reusing the old rotated refresh token revokes the entire connection
    const reuseRes = await fetch(`${baseUrl}/oauth/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        grant_type: 'refresh_token',
        refresh_token: tokJson.refresh_token,
      }),
    });
    expect(reuseRes.status).toBe(400);

    // New access token must now be rejected with 401 because connection was revoked
    const afterReuse = await fetch(`${baseUrl}/mcp`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Authorization: `Bearer ${rotJson.access_token}`,
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/list' }),
    });
    expect(afterReuse.status).toBe(401);

    // 9. Existing PAT (fm_...) continues working unaffected
    const patRes = await fetch(`${baseUrl}/mcp`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Authorization: `Bearer ${patToken}`,
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 4, method: 'tools/list' }),
    });
    expect(patRes.status).toBe(200);
    const patJson = await patRes.json();
    expect(patJson.result.tools).toHaveLength(12);
  });
});
