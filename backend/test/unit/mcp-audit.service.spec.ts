import { AuditAction, McpTokenPermission, McpTokenScopeMode } from '@prisma/client';
import { McpAuditService } from '../../src/modules/mcp/mcp-audit.service';
import { McpAuthContext } from '../../src/modules/mcp/mcp.types';

describe('McpAuditService', () => {
  const auth: McpAuthContext = {
    userId: 'user-1',
    tokenId: 'tok-1',
    tokenPrefix: 'fm_12345678',
    permission: McpTokenPermission.READ_WRITE,
    scopeMode: McpTokenScopeMode.FAMILY,
    familyId: 'fam-1',
  };

  let auditLogsService: { createLog: jest.Mock };
  let service: McpAuditService;

  beforeEach(() => {
    auditLogsService = { createLog: jest.fn().mockResolvedValue(undefined) };
    service = new McpAuditService(auditLogsService as any);
  });

  it('logs tool mutations with source=mcp, sanitized payload, and [PRIVATE] description masking', async () => {
    await service.logToolMutation({
      auth,
      toolName: 'create_transaction',
      action: AuditAction.CREATE,
      entityName: 'Transaction',
      entityId: 'tx-1',
      familyId: 'fam-1',
      args: {
        description: 'Presente surpresa',
        isPrivate: true,
        notes: 'detalhe pessoal',
        token: 'should-redact',
        amount: 120,
      },
      statusCode: 200,
      durationMs: 18,
      ipAddress: '203.0.113.1',
      userAgent: 'Cursor/1.0',
    });

    expect(auditLogsService.createLog).toHaveBeenCalledWith({
      userId: 'user-1',
      familyId: 'fam-1',
      entityName: 'Transaction',
      entityId: 'tx-1',
      action: AuditAction.CREATE,
      method: 'MCP',
      endpoint: '/mcp/create_transaction',
      ipAddress: '203.0.113.1',
      userAgent: 'Cursor/1.0',
      statusCode: 200,
      durationMs: 18,
      newData: {
        description: '[PRIVATE]',
        isPrivate: true,
        notes: '[REDACTED_NOTE]',
        token: '[REDACTED]',
        amount: 120,
      },
      metadata: {
        source: 'mcp',
        toolName: 'create_transaction',
        tokenId: 'tok-1',
        tokenPrefix: 'fm_12345678',
      },
    });
  });

  it('logs security failures with source=mcp and reason', async () => {
    await service.logSecurityFailure({
      reason: 'Disallowed Origin: https://evil.example',
      endpoint: '/mcp',
      statusCode: 403,
      ipAddress: '198.51.100.1',
      userAgent: 'EvilBrowser',
    });

    expect(auditLogsService.createLog).toHaveBeenCalledWith({
      userId: null,
      familyId: null,
      entityName: 'MCP',
      entityId: null,
      action: AuditAction.OTHER,
      method: 'MCP',
      endpoint: '/mcp',
      ipAddress: '198.51.100.1',
      userAgent: 'EvilBrowser',
      statusCode: 403,
      durationMs: 0,
      metadata: {
        source: 'mcp',
        reason: 'Disallowed Origin: https://evil.example',
      },
    });
  });
});
