import { Injectable, NotFoundException } from '@nestjs/common';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import {
  AuditAction,
  SplitMode,
  TransactionStatus,
  TransactionType,
} from '@prisma/client';
import { z } from 'zod';
import { PrismaService } from '../../../prisma/prisma.service';
import { TransactionsService } from '../../transactions/transactions.service';
import { McpContextValidator } from '../mcp-context.validator';
import { McpAuditService } from '../mcp-audit.service';
import { McpAuthContext, McpRequestMeta } from '../mcp.types';
import {
  extractErrorMessage,
  formatMcpError,
  formatMcpSuccess,
} from './mcp-tool-response.util';

const SPLIT_ITEM_SCHEMA = z.object({
  personId: z.string().uuid(),
  amount: z.number().min(0.01).optional(),
  percentage: z.number().min(0.01).max(99.99).optional(),
});

const TIME_SCHEMA = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use o formato HH:mm')
  .optional();

@Injectable()
export class McpWriteToolsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly transactionsService: TransactionsService,
    private readonly contextValidator: McpContextValidator,
    private readonly mcpAuditService: McpAuditService,
  ) {}

  register(server: McpServer, auth: McpAuthContext, reqMeta?: McpRequestMeta): void {
    const runAuditedMutation = async <T>(
      toolName: string,
      action: AuditAction,
      args: Record<string, any>,
      resolveMeta: (result?: T) => { entityId?: string | null; familyId?: string | null },
      fn: () => Promise<T>,
    ) => {
      const startTime = Date.now();
      try {
        this.contextValidator.assertWritePermission(auth);
        const result = await fn();
        const resolved = resolveMeta(result);

        await this.mcpAuditService
          .logToolMutation({
            auth,
            toolName,
            action,
            entityName: 'Transaction',
            entityId: resolved.entityId ?? null,
            familyId: resolved.familyId ?? null,
            args,
            statusCode: 200,
            durationMs: Date.now() - startTime,
            ipAddress: reqMeta?.ipAddress,
            userAgent: reqMeta?.userAgent,
          })
          .catch(() => undefined);

        return formatMcpSuccess(result);
      } catch (error) {
        const { statusCode, message } = extractErrorMessage(error);
        const resolved = resolveMeta(undefined);

        await this.mcpAuditService
          .logToolMutation({
            auth,
            toolName,
            action,
            entityName: 'Transaction',
            entityId: resolved.entityId ?? null,
            familyId: resolved.familyId ?? null,
            args,
            statusCode,
            durationMs: Date.now() - startTime,
            ipAddress: reqMeta?.ipAddress,
            userAgent: reqMeta?.userAgent,
            errorMessage: message,
          })
          .catch(() => undefined);

        return formatMcpError(error);
      }
    };

    server.registerTool(
      'create_transaction',
      {
        description:
          'Cria uma receita ou despesa (em conta ou cartão, à vista ou parcelada até 72x, com tags, pessoa ou rateio).',
        inputSchema: {
          type: z.enum([TransactionType.INCOME, TransactionType.EXPENSE]),
          amount: z.number().min(0.01),
          description: z.string().min(1).max(255),
          transactionDate: z.string().min(10),
          transactionTime: TIME_SCHEMA,
          categoryId: z.string().uuid(),
          accountId: z.string().uuid().optional(),
          creditCardId: z.string().uuid().optional(),
          totalInstallments: z.number().int().min(1).max(72).optional(),
          isPrivate: z.boolean().optional(),
          status: z.nativeEnum(TransactionStatus).optional(),
          notes: z.string().max(1000).optional(),
          tags: z.array(z.string().max(50)).optional(),
          familyId: z.string().uuid().optional(),
          personId: z.string().uuid().optional(),
          splitMode: z.nativeEnum(SplitMode).optional(),
          splits: z.array(SPLIT_ITEM_SCHEMA).min(2).max(50).optional(),
        },
        annotations: {
          readOnlyHint: false,
          destructiveHint: false,
          idempotentHint: false,
          openWorldHint: false,
        },
      },
      async (args) => {
        let effectiveFamilyId: string | undefined = args.familyId;
        return runAuditedMutation(
          'create_transaction',
          AuditAction.CREATE,
          args,
          (res: any) => ({
            entityId: res?.id ?? (Array.isArray(res) ? res[0]?.id : null),
            familyId: effectiveFamilyId ?? auth.familyId ?? null,
          }),
          async () => {
            effectiveFamilyId = this.contextValidator.resolveEffectiveFamilyId(
              auth,
              args.familyId,
            );
            return this.transactionsService.create(auth.userId, {
              ...args,
              familyId: effectiveFamilyId,
            });
          },
        );
      },
    );

    server.registerTool(
      'create_transfer',
      {
        description: 'Realiza uma transferência atômica entre duas contas bancárias.',
        inputSchema: {
          sourceAccountId: z.string().uuid(),
          destinationAccountId: z.string().uuid(),
          amount: z.number().min(0.01),
          description: z.string().min(1).max(255),
          transactionDate: z.string().min(10),
          transactionTime: TIME_SCHEMA,
          familyId: z.string().uuid().optional(),
        },
        annotations: {
          readOnlyHint: false,
          destructiveHint: false,
          idempotentHint: false,
          openWorldHint: false,
        },
      },
      async (args) => {
        let effectiveFamilyId: string | undefined = args.familyId;
        return runAuditedMutation(
          'create_transfer',
          AuditAction.CREATE,
          args,
          (res: any) => ({
            entityId: res?.id ?? null,
            familyId: effectiveFamilyId ?? auth.familyId ?? null,
          }),
          async () => {
            effectiveFamilyId = this.contextValidator.resolveEffectiveFamilyId(
              auth,
              args.familyId,
            );
            return this.transactionsService.transfer(auth.userId, {
              ...args,
              familyId: effectiveFamilyId,
            });
          },
        );
      },
    );

    server.registerTool(
      'update_transaction',
      {
        description:
          'Atualiza apenas descrição, tags, pessoa ou rateio de um lançamento existente (demais campos financeiros permanecem imutáveis).',
        inputSchema: {
          transactionId: z.string().uuid(),
          description: z.string().min(1).max(255).optional(),
          tags: z.array(z.string().max(50)).optional(),
          personId: z.string().uuid().nullable().optional(),
          splitMode: z.nativeEnum(SplitMode).nullable().optional(),
          splits: z.array(SPLIT_ITEM_SCHEMA).min(2).max(50).nullable().optional(),
        },
        annotations: {
          readOnlyHint: false,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: false,
        },
      },
      async (args) => {
        let targetFamilyId: string | null = auth.familyId ?? null;
        return runAuditedMutation(
          'update_transaction',
          AuditAction.UPDATE,
          args,
          () => ({
            entityId: args.transactionId,
            familyId: targetFamilyId,
          }),
          async () => {
            const existing = await this.prisma.transaction.findUnique({
              where: { id: args.transactionId },
              select: { id: true, familyId: true, deletedAt: true },
            });

            if (!existing || existing.deletedAt) {
              throw new NotFoundException('Transação não encontrada');
            }

            targetFamilyId = existing.familyId;
            this.contextValidator.assertEntityFamilyAllowed(auth, existing.familyId);

            const { transactionId, ...dto } = args;
            return this.transactionsService.update(auth.userId, transactionId, dto);
          },
        );
      },
    );

    server.registerTool(
      'delete_transaction',
      {
        description:
          'Exclui (soft delete) uma transação com estorno automático de saldo, respeitando bloqueio de faturas pagas/fechadas.',
        inputSchema: {
          transactionId: z.string().uuid(),
        },
        annotations: {
          readOnlyHint: false,
          destructiveHint: true,
          idempotentHint: false,
          openWorldHint: false,
        },
      },
      async (args) => {
        let targetFamilyId: string | null = auth.familyId ?? null;
        return runAuditedMutation(
          'delete_transaction',
          AuditAction.DELETE,
          args,
          () => ({
            entityId: args.transactionId,
            familyId: targetFamilyId,
          }),
          async () => {
            const existing = await this.prisma.transaction.findUnique({
              where: { id: args.transactionId },
              select: { id: true, familyId: true, deletedAt: true },
            });

            if (!existing || existing.deletedAt) {
              throw new NotFoundException('Transação não encontrada');
            }

            targetFamilyId = existing.familyId;
            this.contextValidator.assertEntityFamilyAllowed(auth, existing.familyId);

            return this.transactionsService.remove(auth.userId, args.transactionId);
          },
        );
      },
    );
  }
}
