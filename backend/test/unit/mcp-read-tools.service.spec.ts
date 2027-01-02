import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { McpTokenPermission, McpTokenScopeMode, Prisma } from '@prisma/client';
import { McpReadToolsService } from '../../src/modules/mcp/tools/mcp-read-tools.service';
import { McpContextValidator } from '../../src/modules/mcp/mcp-context.validator';
import { McpAuthContext } from '../../src/modules/mcp/mcp.types';

const EXPECTED_READ_TOOLS = [
  'list_families',
  'list_family_people',
  'list_accounts',
  'list_credit_cards',
  'get_invoice_details',
  'list_transactions',
  'list_categories',
  'list_tags',
  'list_budgets',
  'list_goals',
  'get_dashboard_summary',
  'get_financial_reports',
];

describe('McpReadToolsService', () => {
  let service: McpReadToolsService;
  let prisma: any;
  let familiesService: any;
  let accountsService: any;
  let creditCardsService: any;
  let transactionsService: any;
  let categoriesService: any;
  let tagsService: any;
  let budgetsService: any;
  let goalsService: any;
  let reportsService: any;
  let mcpAuditService: any;

  const capturedTools = new Map<string, { config: any; handler: Function }>();

  function createFakeServer() {
    capturedTools.clear();
    return {
      registerTool: jest.fn((name: string, config: any, handler: Function) => {
        capturedTools.set(name, { config, handler });
      }),
    } as unknown as McpServer;
  }

  const allAuth: McpAuthContext = {
    userId: 'user-1',
    tokenId: 'tok-1',
    tokenPrefix: 'fm_12345678',
    permission: McpTokenPermission.READ,
    scopeMode: McpTokenScopeMode.ALL,
    familyId: null,
  };

  beforeEach(() => {
    prisma = { creditCardInvoice: { findUnique: jest.fn() } };
    familiesService = {
      getUserFamilies: jest.fn().mockResolvedValue([
        { familyId: 'fam-A', family: { id: 'fam-A', name: 'A' } },
        { familyId: 'fam-B', family: { id: 'fam-B', name: 'B' } },
      ]),
      getFamilyPeople: jest.fn().mockResolvedValue([{ id: 'p-1', name: 'Alice' }]),
    };
    accountsService = {
      findAll: jest.fn().mockResolvedValue([
        { id: 'acc-1', name: 'Conta 1', currentBalance: new Prisma.Decimal('150.50') },
      ]),
    };
    creditCardsService = {
      findAll: jest.fn().mockResolvedValue([{ id: 'cc-1', name: 'Nubank' }]),
      getInvoiceDetails: jest.fn().mockResolvedValue({ id: 'inv-1', remainingAmount: 100 }),
    };
    transactionsService = {
      findAll: jest.fn().mockResolvedValue({ data: [], meta: { total: 0 } }),
    };
    categoriesService = { findAll: jest.fn().mockResolvedValue([]) };
    tagsService = { findAll: jest.fn().mockResolvedValue([]) };
    budgetsService = { findAll: jest.fn().mockResolvedValue([]) };
    goalsService = { findAll: jest.fn().mockResolvedValue([]) };
    reportsService = {
      getDashboardSummary: jest.fn().mockResolvedValue({ periodMonth: '2026-12' }),
      getExpensesByCategory: jest.fn().mockResolvedValue([{ name: 'Alimentação' }]),
      getExpensesByTag: jest.fn().mockResolvedValue([{ name: 'viagem' }]),
      getCashFlow: jest.fn().mockResolvedValue([{ month: '2026-12' }]),
    };
    mcpAuditService = {
      logSecurityFailure: jest.fn().mockResolvedValue(undefined),
    };

    service = new McpReadToolsService(
      prisma,
      familiesService,
      accountsService,
      creditCardsService,
      transactionsService,
      categoriesService,
      tagsService,
      budgetsService,
      goalsService,
      reportsService,
      new McpContextValidator(),
      mcpAuditService,
    );
  });

  it('registers exactly the 12 read tools with readOnlyHint=true, destructiveHint=false, idempotentHint=true', () => {
    const server = createFakeServer();
    service.register(server, allAuth);

    expect(Array.from(capturedTools.keys())).toEqual(EXPECTED_READ_TOOLS);
    for (const toolName of EXPECTED_READ_TOOLS) {
      const { config } = capturedTools.get(toolName)!;
      expect(config.annotations).toEqual({
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      });
    }
  });

  it('filters list_families for PERSONAL and FAMILY scopes', async () => {
    const personalServer = createFakeServer();
    service.register(personalServer, { ...allAuth, scopeMode: McpTokenScopeMode.PERSONAL });
    const personalRes = await capturedTools.get('list_families')!.handler({});
    expect(JSON.parse(personalRes.content[0].text)).toEqual([]);

    const familyServer = createFakeServer();
    service.register(familyServer, {
      ...allAuth,
      scopeMode: McpTokenScopeMode.FAMILY,
      familyId: 'fam-A',
    });
    const familyRes = await capturedTools.get('list_families')!.handler({});
    expect(JSON.parse(familyRes.content[0].text)).toEqual([
      { familyId: 'fam-A', family: { id: 'fam-A', name: 'A' } },
    ]);
  });

  it('blocks familyId in PERSONAL scope and returns isError=true while auditing', async () => {
    const server = createFakeServer();
    service.register(server, { ...allAuth, scopeMode: McpTokenScopeMode.PERSONAL });

    const res = await capturedTools.get('list_accounts')!.handler({ familyId: 'fam-A' });

    expect(res.isError).toBe(true);
    expect(accountsService.findAll).not.toHaveBeenCalled();
    expect(mcpAuditService.logSecurityFailure).toHaveBeenCalledWith(
      expect.objectContaining({
        toolName: 'list_accounts',
        statusCode: 403,
      }),
    );
  });

  it('defaults familyId to token.familyId when omitted in FAMILY scope and rejects other family', async () => {
    const server = createFakeServer();
    service.register(server, {
      ...allAuth,
      scopeMode: McpTokenScopeMode.FAMILY,
      familyId: 'fam-A',
    });

    const okRes = await capturedTools.get('list_accounts')!.handler({});
    expect(accountsService.findAll).toHaveBeenCalledWith('user-1', 'fam-A', false);
    expect(JSON.parse(okRes.content[0].text)[0].currentBalance).toBe('150.5');

    const badRes = await capturedTools.get('list_accounts')!.handler({ familyId: 'fam-B' });
    expect(badRes.isError).toBe(true);
  });

  it('checks creditCard.familyId before calling getInvoiceDetails', async () => {
    const server = createFakeServer();
    service.register(server, {
      ...allAuth,
      scopeMode: McpTokenScopeMode.FAMILY,
      familyId: 'fam-A',
    });

    prisma.creditCardInvoice.findUnique.mockResolvedValueOnce({
      id: 'inv-other',
      creditCard: { familyId: 'fam-B' },
    });
    const denied = await capturedTools.get('get_invoice_details')!.handler({ invoiceId: 'inv-other' });
    expect(denied.isError).toBe(true);
    expect(creditCardsService.getInvoiceDetails).not.toHaveBeenCalled();

    prisma.creditCardInvoice.findUnique.mockResolvedValueOnce({
      id: 'inv-ok',
      creditCard: { familyId: 'fam-A' },
    });
    const allowed = await capturedTools.get('get_invoice_details')!.handler({ invoiceId: 'inv-ok' });
    expect(allowed.isError).toBeUndefined();
    expect(creditCardsService.getInvoiceDetails).toHaveBeenCalledWith('user-1', 'inv-ok');
  });

  it('defaults list_transactions pagination to page=1, limit=20', async () => {
    const server = createFakeServer();
    service.register(server, allAuth);

    await capturedTools.get('list_transactions')!.handler({});

    expect(transactionsService.findAll).toHaveBeenCalledWith(
      'user-1',
      expect.objectContaining({ page: 1, limit: 20 }),
    );
  });

  it('routes get_financial_reports to the requested report method', async () => {
    const server = createFakeServer();
    service.register(server, allAuth);

    await capturedTools.get('get_financial_reports')!.handler({
      reportType: 'expenses_by_category',
      periodMonth: '2026-12',
    });
    expect(reportsService.getExpensesByCategory).toHaveBeenCalledWith(
      'user-1',
      undefined,
      '2026-12',
      undefined,
    );

    await capturedTools.get('get_financial_reports')!.handler({
      reportType: 'expenses_by_tag',
      periodMonth: '2026-12',
    });
    expect(reportsService.getExpensesByTag).toHaveBeenCalledWith('user-1', undefined, '2026-12');

    await capturedTools.get('get_financial_reports')!.handler({
      reportType: 'cash_flow',
      months: 12,
    });
    expect(reportsService.getCashFlow).toHaveBeenCalledWith('user-1', undefined, 12, undefined);
  });

  it('requires familyId for list_family_people when token is not locked to a family', async () => {
    const server = createFakeServer();
    service.register(server, allAuth);

    const res = await capturedTools.get('list_family_people')!.handler({});
    expect(res.isError).toBe(true);
    expect(familiesService.getFamilyPeople).not.toHaveBeenCalled();
  });
});
