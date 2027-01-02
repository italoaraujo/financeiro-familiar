import { Injectable } from '@nestjs/common';
import { AuditAction } from '@prisma/client';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { sanitizePayload } from '../../common/utils/sanitizer.util';
import { McpAuthContext } from './mcp.types';

export interface LogMcpMutationInput {
  auth: McpAuthContext;
  toolName: string;
  action: AuditAction;
  entityName?: string | null;
  entityId?: string | null;
  familyId?: string | null;
  args?: Record<string, any>;
  statusCode: number;
  durationMs: number;
  ipAddress?: string | null;
  userAgent?: string | null;
  errorMessage?: string;
}

export interface LogMcpSecurityFailureInput {
  reason: string;
  endpoint: string;
  statusCode: number;
  ipAddress?: string | null;
  userAgent?: string | null;
  auth?: McpAuthContext;
  toolName?: string;
}

@Injectable()
export class McpAuditService {
  constructor(private readonly auditLogsService: AuditLogsService) {}

  async logToolMutation(input: LogMcpMutationInput): Promise<void> {
    const sanitizedArgs = sanitizePayload(input.args);
    if (
      sanitizedArgs &&
      typeof sanitizedArgs === 'object' &&
      sanitizedArgs.isPrivate === true
    ) {
      sanitizedArgs.description = '[PRIVATE]';
    }

    await this.auditLogsService.createLog({
      userId: input.auth.userId,
      familyId: input.familyId ?? null,
      entityName: input.entityName ?? 'Transaction',
      entityId: input.entityId ?? null,
      action: input.action,
      method: 'MCP',
      endpoint: `/mcp/${input.toolName}`,
      ipAddress: input.ipAddress ? input.ipAddress.slice(0, 45) : null,
      userAgent: input.userAgent ? input.userAgent.slice(0, 255) : null,
      statusCode: input.statusCode,
      durationMs: input.durationMs,
      newData: sanitizedArgs,
      metadata: {
        source: 'mcp',
        toolName: input.toolName,
        tokenId: input.auth.tokenId,
        tokenPrefix: input.auth.tokenPrefix,
        ...(input.errorMessage ? { errorMessage: input.errorMessage } : {}),
      },
    });
  }

  async logSecurityFailure(input: LogMcpSecurityFailureInput): Promise<void> {
    await this.auditLogsService.createLog({
      userId: input.auth?.userId ?? null,
      familyId: input.auth?.familyId ?? null,
      entityName: 'MCP',
      entityId: null,
      action: AuditAction.OTHER,
      method: 'MCP',
      endpoint: input.endpoint,
      ipAddress: input.ipAddress ? input.ipAddress.slice(0, 45) : null,
      userAgent: input.userAgent ? input.userAgent.slice(0, 255) : null,
      statusCode: input.statusCode,
      durationMs: 0,
      metadata: {
        source: 'mcp',
        reason: input.reason,
        ...(input.toolName ? { toolName: input.toolName } : {}),
        ...(input.auth
          ? { tokenId: input.auth.tokenId, tokenPrefix: input.auth.tokenPrefix }
          : {}),
      },
    });
  }
}
