import { ForbiddenException } from '@nestjs/common';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import {
  AuditAction,
  McpTokenPermission,
  McpTokenScopeMode,
  TransactionType,
} from '@prisma/client';
import { McpWriteToolsService } from '../../src/modules/mcp/tools/mcp-write-tools.service';
import { McpContextValidator } from '../../src/modules/mcp/mcp-context.validator';
import { McpAuthContext } from '../../src/modules/mcp/mcp.types';

describe('McpWriteToolsService', () => {
  let service: McpWriteToolsService;
  let prisma: any;
  let transactionsService: any;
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

  const rwAuth: McpAuthContext = {
    userId: 'user-1',
    tokenId: 'tok-rw',
    tokenPrefix: 'fm_rw123456',
    permission: McpTokenPermission.READ_WRITE,
    scopeMode: McpTokenScopeMode.FAMILY,
    familyId: 'fam-A',
  };

  beforeEach(() => {
    prisma = { transaction: { findUnique: jest.fn() } };
    transactionsService = {
      create: jest.fn().mockResolvedValue({ id: 'tx-new' }),
      transfer: jest.fn().mockResolvedValue({ id: 'tx-tr' }),
      update: jest.fn().mockResolvedValue({ id: 'tx-upd', description: 'Novo' }),
      remove: jest.fn().mockResolvedValue({ message: 'Transação removida' }),
    };
    mcpAuditService = {
      logToolMutation: jest.fn().mockResolvedValue(undefined),
    };

    service = new McpWriteToolsService(
      prisma,
      transactionsService,
      new McpContextValidator(),
      mcpAuditService,
    );
  });

  it('registers all 4 write tools with destructiveHint=true on delete_transaction', () => {
    const server = createFakeServer();
    service.register(server, rwAuth);

    expect(Array.from(capturedTools.keys())).toEqual([
      'create_transaction',
      'create_transfer',
      'update_transaction',
      'delete_transaction',
    ]);
    expect(capturedTools.get('delete_transaction')!.config.annotations).toEqual({
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: false,
    });
    expect(capturedTools.get('update_transaction')!.config.annotations.idempotentHint).toBe(true);
    expect(capturedTools.get('create_transaction')!.config.annotations.readOnlyHint).toBe(false);
  });

  it('blocks READ tokens defensively inside write handlers and audits the failure', async () => {
    const server = createFakeServer();
    service.register(server, { ...rwAuth, permission: McpTokenPermission.READ });

    const res = await capturedTools.get('create_transaction')!.handler({
      type: TransactionType.EXPENSE,
      amount: 50,
      description: 'Café',
      transactionDate: '2026-12-26',
      categoryId: 'cat-1',
    });

    expect(res.isError).toBe(true);
    expect(transactionsService.create).not.toHaveBeenCalled();
    expect(mcpAuditService.logToolMutation).toHaveBeenCalledWith(
      expect.objectContaining({
        toolName: 'create_transaction',
        action: AuditAction.CREATE,
        statusCode: 403,
      }),
    );
  });

  it('creates transaction with resolved familyId and audits success', async () => {
    const server = createFakeServer();
    service.register(server, rwAuth, { ipAddress: '10.0.0.1', userAgent: 'Agent/1' });

    const res = await capturedTools.get('create_transaction')!.handler({
      type: TransactionType.EXPENSE,
      amount: 100,
      description: 'Mercado',
      transactionDate: '2026-12-26',
      categoryId: 'cat-1',
      accountId: 'acc-1',
    });

    expect(res.isError).toBeUndefined();
    expect(transactionsService.create).toHaveBeenCalledWith(
      'user-1',
      expect.objectContaining({ familyId: 'fam-A', description: 'Mercado' }),
    );
    expect(mcpAuditService.logToolMutation).toHaveBeenCalledWith(
      expect.objectContaining({
        toolName: 'create_transaction',
        action: AuditAction.CREATE,
        entityId: 'tx-new',
        familyId: 'fam-A',
        statusCode: 200,
        ipAddress: '10.0.0.1',
        userAgent: 'Agent/1',
      }),
    );
  });

  it('blocks update_transaction and delete_transaction across disallowed family scope', async () => {
    const server = createFakeServer();
    service.register(server, rwAuth);

    prisma.transaction.findUnique.mockResolvedValue({
      id: 'tx-other',
      familyId: 'fam-B',
      deletedAt: null,
    });

    const updRes = await capturedTools.get('update_transaction')!.handler({
      transactionId: 'tx-other',
      description: 'Hack',
    });
    expect(updRes.isError).toBe(true);
    expect(transactionsService.update).not.toHaveBeenCalled();

    const delRes = await capturedTools.get('delete_transaction')!.handler({
      transactionId: 'tx-other',
    });
    expect(delRes.isError).toBe(true);
    expect(transactionsService.remove).not.toHaveBeenCalled();
  });

  it('propagates VIEWER ForbiddenException from TransactionsService and audits failure', async () => {
    const server = createFakeServer();
    service.register(server, rwAuth);
    transactionsService.transfer.mockRejectedValue(
      new ForbiddenException('Membros com perfil de apenas visualização não podem realizar alterações'),
    );

    const res = await capturedTools.get('create_transfer')!.handler({
      sourceAccountId: 'acc-1',
      destinationAccountId: 'acc-2',
      amount: 50,
      description: 'Teste',
      transactionDate: '2026-12-26',
    });

    expect(res.isError).toBe(true);
    expect(res.content[0].text).toContain('visualização');
    expect(mcpAuditService.logToolMutation).toHaveBeenCalledWith(
      expect.objectContaining({
        toolName: 'create_transfer',
        statusCode: 403,
        errorMessage: expect.stringContaining('visualização'),
      }),
    );
  });

  it('updates and deletes allowed transactions and audits UPDATE/DELETE', async () => {
    const server = createFakeServer();
    service.register(server, rwAuth);
    prisma.transaction.findUnique.mockResolvedValue({
      id: 'tx-ok',
      familyId: 'fam-A',
      deletedAt: null,
    });

    const updRes = await capturedTools.get('update_transaction')!.handler({
      transactionId: 'tx-ok',
      description: 'Novo',
      tags: ['casa'],
    });
    expect(updRes.isError).toBeUndefined();
    expect(transactionsService.update).toHaveBeenCalledWith('user-1', 'tx-ok', {
      description: 'Novo',
      tags: ['casa'],
    });
    expect(mcpAuditService.logToolMutation).toHaveBeenCalledWith(
      expect.objectContaining({ toolName: 'update_transaction', action: AuditAction.UPDATE, statusCode: 200 }),
    );

    const delRes = await capturedTools.get('delete_transaction')!.handler({
      transactionId: 'tx-ok',
    });
    expect(delRes.isError).toBeUndefined();
    expect(transactionsService.remove).toHaveBeenCalledWith('user-1', 'tx-ok');
    expect(mcpAuditService.logToolMutation).toHaveBeenCalledWith(
      expect.objectContaining({ toolName: 'delete_transaction', action: AuditAction.DELETE, statusCode: 200 }),
    );
  });
});
