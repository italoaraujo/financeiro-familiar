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

function sha256(val: string) {
  return crypto.createHash('sha256').update(val).digest('hex');
}

describe('MCP Streamable HTTP Stateless Integration', () => {
  let app: INestApplication;
  let baseUrl: string;
  const originalMcpEnabled = process.env.MCP_ENABLED;
  const originalOrigins = process.env.ALLOWED_ORIGINS;

  const readToken = `fm_${'1'.repeat(64)}`;
  const rwToken = `fm_${'2'.repeat(64)}`;
  const revokedToken = `fm_${'3'.repeat(64)}`;
  const expiredToken = `fm_${'4'.repeat(64)}`;

  const tokensByHash = new Map<string, any>([
    [
      sha256(readToken),
      {
        id: 'tok-read',
        userId: 'user-read',
        tokenPrefix: 'fm_11111111',
        permission: McpTokenPermission.READ,
        scopeMode: McpTokenScopeMode.ALL,
        familyId: null,
        revokedAt: null,
        expiresAt: null,
        user: { id: 'user-read', email: 'r@example.com', name: 'Reader', anonymizedAt: null },
      },
    ],
    [
      sha256(rwToken),
      {
        id: 'tok-rw',
        userId: 'user-rw',
        tokenPrefix: 'fm_22222222',
        permission: McpTokenPermission.READ_WRITE,
        scopeMode: McpTokenScopeMode.ALL,
        familyId: null,
        revokedAt: null,
        expiresAt: null,
        user: { id: 'user-rw', email: 'w@example.com', name: 'Writer', anonymizedAt: null },
      },
    ],
    [
      sha256(revokedToken),
      {
        id: 'tok-rev',
        userId: 'user-read',
        tokenPrefix: 'fm_33333333',
        permission: McpTokenPermission.READ,
        scopeMode: McpTokenScopeMode.ALL,
        familyId: null,
        revokedAt: new Date('2026-12-01T00:00:00.000Z'),
        expiresAt: null,
        user: { id: 'user-read', email: 'r@example.com', name: 'Reader', anonymizedAt: null },
      },
    ],
    [
      sha256(expiredToken),
      {
        id: 'tok-exp',
        userId: 'user-read',
        tokenPrefix: 'fm_44444444',
        permission: McpTokenPermission.READ,
        scopeMode: McpTokenScopeMode.ALL,
        familyId: null,
        revokedAt: null,
        expiresAt: new Date('2020-01-01T00:00:00.000Z'),
        user: { id: 'user-read', email: 'r@example.com', name: 'Reader', anonymizedAt: null },
      },
    ],
  ]);

  const auditLogsService = { createLog: jest.fn().mockResolvedValue(undefined) };
  const accountsService = {
    findAll: jest.fn(async (userId: string) => [
      { id: `acc-${userId}`, name: `Conta ${userId}`, currentBalance: new Prisma.Decimal('420.00') },
    ]),
  };
  const transactionsService = {
    create: jest.fn(async (userId: string, dto: any) => ({
      id: 'tx-created-1',
      userId,
      description: dto.description,
      amount: dto.amount,
    })),
    findAll: jest.fn().mockResolvedValue({ data: [], meta: { total: 0 } }),
    transfer: jest.fn(),
    update: jest.fn(),
    remove: jest.fn(),
  };

  const prismaMock = {
    mcpApiKey: {
      findUnique: jest.fn(async ({ where }: any) => tokensByHash.get(where.tokenHash) ?? null),
      update: jest.fn().mockResolvedValue({}),
    },
    familyMember: {
      findUnique: jest.fn().mockResolvedValue({ role: 'MEMBER' }),
    },
    creditCardInvoice: {
      findUnique: jest.fn().mockResolvedValue(null),
    },
    transaction: {
      findUnique: jest.fn().mockResolvedValue(null),
    },
  };

  beforeAll(async () => {
    delete process.env.MCP_ENABLED;
    process.env.ALLOWED_ORIGINS = 'http://localhost:3000';

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [McpModule],
    })
      .overrideProvider(PrismaService)
      .useValue(prismaMock)
      .overrideProvider(AuditLogsService)
      .useValue(auditLogsService)
      .overrideProvider(AccountsService)
      .useValue(accountsService)
      .overrideProvider(CreditCardsService)
      .useValue({ findAll: jest.fn().mockResolvedValue([]), getInvoiceDetails: jest.fn() })
      .overrideProvider(TransactionsService)
      .useValue(transactionsService)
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
  });

  afterAll(async () => {
    await app.close();
    if (originalMcpEnabled === undefined) delete process.env.MCP_ENABLED;
    else process.env.MCP_ENABLED = originalMcpEnabled;
    if (originalOrigins === undefined) delete process.env.ALLOWED_ORIGINS;
    else process.env.ALLOWED_ORIGINS = originalOrigins;
  });

  beforeEach(() => {
    delete process.env.MCP_ENABLED;
    jest.clearAllMocks();
  });

  async function postMcp(body: any, token?: string, extraHeaders: Record<string, string> = {}) {
    return fetch(`${baseUrl}/mcp`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...extraHeaders,
      },
      body: JSON.stringify(body),
    });
  }

  it('handles initialize statelessly with application/json and no Mcp-Session-Id header', async () => {
    const res = await postMcp(
      {
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2025-03-26',
          capabilities: {},
          clientInfo: { name: 'jest-client', version: '1.0.0' },
        },
      },
      readToken,
    );

    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('application/json');
    expect(res.headers.get('mcp-session-id')).toBeNull();
    const json = await res.json();
    expect(json.result.serverInfo.name).toBe('financeiro-familiar-mcp');
    expect(json.result.capabilities.tools).toBeDefined();
    expect(auditLogsService.createLog).not.toHaveBeenCalled();
  });

  it('exposes exactly 12 tools for READ tokens and 16 tools for READ_WRITE tokens', async () => {
    const readRes = await postMcp({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, readToken);
    expect(readRes.status).toBe(200);
    const readJson = await readRes.json();
    expect(readJson.result.tools).toHaveLength(12);
    expect(readJson.result.tools.some((t: any) => t.name === 'create_transaction')).toBe(false);

    const rwRes = await postMcp({ jsonrpc: '2.0', id: 3, method: 'tools/list' }, rwToken);
    expect(rwRes.status).toBe(200);
    const rwJson = await rwRes.json();
    expect(rwJson.result.tools).toHaveLength(16);
    expect(rwJson.result.tools.some((t: any) => t.name === 'create_transaction')).toBe(true);
    const deleteTool = rwJson.result.tools.find((t: any) => t.name === 'delete_transaction');
    expect(deleteTool.annotations.destructiveHint).toBe(true);
  });

  it('executes read and write tools via tools/call and audits writes', async () => {
    const readCall = await postMcp(
      {
        jsonrpc: '2.0',
        id: 4,
        method: 'tools/call',
        params: { name: 'list_accounts', arguments: {} },
      },
      readToken,
    );
    expect(readCall.status).toBe(200);
    const readPayload = await readCall.json();
    const parsedAccounts = JSON.parse(readPayload.result.content[0].text);
    expect(parsedAccounts).toEqual([
      { id: 'acc-user-read', name: 'Conta user-read', currentBalance: '420' },
    ]);

    const writeCall = await postMcp(
      {
        jsonrpc: '2.0',
        id: 5,
        method: 'tools/call',
        params: {
          name: 'create_transaction',
          arguments: {
            type: 'EXPENSE',
            amount: 85.5,
            description: 'Almoço',
            transactionDate: '2026-12-26',
            categoryId: '11111111-1111-4111-8111-111111111111',
            accountId: '22222222-2222-4222-8222-222222222222',
          },
        },
      },
      rwToken,
    );
    expect(writeCall.status).toBe(200);
    const writePayload = await writeCall.json();
    expect(writePayload.result.isError).toBeUndefined();
    expect(JSON.parse(writePayload.result.content[0].text).id).toBe('tx-created-1');
    expect(auditLogsService.createLog).toHaveBeenCalledWith(
      expect.objectContaining({
        method: 'MCP',
        endpoint: '/mcp/create_transaction',
        userId: 'user-rw',
        metadata: expect.objectContaining({ source: 'mcp', toolName: 'create_transaction' }),
      }),
    );
  });

  it('prevents READ token from executing write tool via tools/call', async () => {
    const res = await postMcp(
      {
        jsonrpc: '2.0',
        id: 6,
        method: 'tools/call',
        params: {
          name: 'create_transaction',
          arguments: {
            type: 'EXPENSE',
            amount: 10,
            description: 'Tentativa',
            transactionDate: '2026-12-26',
            categoryId: '11111111-1111-4111-8111-111111111111',
          },
        },
      },
      readToken,
    );

    const json = await res.json();
    const isRejected = Boolean(json.error) || Boolean(json.result?.isError);
    expect(isRejected).toBe(true);
    expect(transactionsService.create).not.toHaveBeenCalled();
  });

  it('returns 405 with Allow: POST for GET and DELETE /mcp', async () => {
    const getRes = await fetch(`${baseUrl}/mcp`, { method: 'GET' });
    expect(getRes.status).toBe(405);
    expect(getRes.headers.get('allow')).toBe('POST');
    expect((await getRes.json()).error.code).toBe(-32000);

    const delRes = await fetch(`${baseUrl}/mcp`, { method: 'DELETE' });
    expect(delRes.status).toBe(405);
    expect(delRes.headers.get('allow')).toBe('POST');
    expect((await delRes.json()).error.code).toBe(-32000);
  });

  it('rejects list_transactions when limit exceeds 100', async () => {
    const res = await postMcp(
      {
        jsonrpc: '2.0',
        id: 14,
        method: 'tools/call',
        params: {
          name: 'list_transactions',
          arguments: { limit: 101 },
        },
      },
      readToken,
    );

    const json = await res.json();
    const isRejected = Boolean(json.error) || Boolean(json.result?.isError);
    expect(isRejected).toBe(true);
    expect(transactionsService.findAll).not.toHaveBeenCalled();
  });

  it('returns 403 for disallowed Origin and 401 with WWW-Authenticate for missing/revoked/expired tokens', async () => {
    const badOrigin = await postMcp(
      { jsonrpc: '2.0', id: 7, method: 'tools/list' },
      readToken,
      { Origin: 'https://evil.example' },
    );
    expect(badOrigin.status).toBe(403);

    for (const token of [undefined, revokedToken, expiredToken]) {
      const res = await postMcp({ jsonrpc: '2.0', id: 8, method: 'tools/list' }, token);
      expect(res.status).toBe(401);
      expect(res.headers.get('www-authenticate')).toContain('Bearer realm="mcp"');
      expect(res.headers.get('www-authenticate')).toContain(
        'resource_metadata="http://localhost:3001/.well-known/oauth-protected-resource/mcp"',
      );
    }
  });

  it('returns 503 when MCP_ENABLED=false', async () => {
    process.env.MCP_ENABLED = 'false';
    const res = await postMcp({ jsonrpc: '2.0', id: 9, method: 'tools/list' }, readToken);
    expect(res.status).toBe(503);
  });

  it('isolates concurrent READ and READ_WRITE requests without cross-contamination', async () => {
    const [readListRes, rwListRes, readAccRes, rwAccRes] = await Promise.all([
      postMcp({ jsonrpc: '2.0', id: 10, method: 'tools/list' }, readToken),
      postMcp({ jsonrpc: '2.0', id: 11, method: 'tools/list' }, rwToken),
      postMcp(
        { jsonrpc: '2.0', id: 12, method: 'tools/call', params: { name: 'list_accounts', arguments: {} } },
        readToken,
      ),
      postMcp(
        { jsonrpc: '2.0', id: 13, method: 'tools/call', params: { name: 'list_accounts', arguments: {} } },
        rwToken,
      ),
    ]);

    const readList = await readListRes.json();
    const rwList = await rwListRes.json();
    const readAcc = JSON.parse((await readAccRes.json()).result.content[0].text);
    const rwAcc = JSON.parse((await rwAccRes.json()).result.content[0].text);

    expect(readList.result.tools).toHaveLength(12);
    expect(rwList.result.tools).toHaveLength(16);
    expect(readAcc[0].id).toBe('acc-user-read');
    expect(rwAcc[0].id).toBe('acc-user-rw');
  });
});
