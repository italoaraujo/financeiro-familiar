import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { McpTokenScopeMode, TransactionStatus, TransactionType } from '@prisma/client';
import { z } from 'zod';
import { PrismaService } from '../../../prisma/prisma.service';
import { FamiliesService } from '../../families/families.service';
import { AccountsService } from '../../accounts/accounts.service';
import { CreditCardsService } from '../../credit-cards/credit-cards.service';
import { TransactionsService } from '../../transactions/transactions.service';
import { CategoriesService } from '../../categories/categories.service';
import { TagsService } from '../../tags/tags.service';
import { BudgetsService } from '../../budgets/budgets.service';
import { GoalsService } from '../../goals/goals.service';
import { ReportsService } from '../../reports/reports.service';
import { McpContextValidator } from '../mcp-context.validator';
import { McpAuditService } from '../mcp-audit.service';
import { McpAuthContext, McpRequestMeta } from '../mcp.types';
import {
  extractErrorMessage,
  formatMcpError,
  formatMcpSuccess,
} from './mcp-tool-response.util';

const READ_TOOL_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

const PERIOD_MONTH_SCHEMA = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use o formato YYYY-MM')
  .optional();

@Injectable()
export class McpReadToolsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly familiesService: FamiliesService,
    private readonly accountsService: AccountsService,
    private readonly creditCardsService: CreditCardsService,
    private readonly transactionsService: TransactionsService,
    private readonly categoriesService: CategoriesService,
    private readonly tagsService: TagsService,
    private readonly budgetsService: BudgetsService,
    private readonly goalsService: GoalsService,
    private readonly reportsService: ReportsService,
    private readonly contextValidator: McpContextValidator,
    private readonly mcpAuditService: McpAuditService,
  ) {}

  register(server: McpServer, auth: McpAuthContext, reqMeta?: McpRequestMeta): void {
    const runSafely = async (toolName: string, fn: () => Promise<unknown>) => {
      try {
        const result = await fn();
        return formatMcpSuccess(result);
      } catch (error) {
        const { statusCode, message } = extractErrorMessage(error);
        if (error instanceof ForbiddenException || statusCode >= 500) {
          await this.mcpAuditService
            .logSecurityFailure({
              reason: message,
              endpoint: `/mcp/${toolName}`,
              statusCode,
              ipAddress: reqMeta?.ipAddress,
              userAgent: reqMeta?.userAgent,
              auth,
              toolName,
            })
            .catch(() => undefined);
        }
        return formatMcpError(error);
      }
    };

    server.registerTool(
      'list_families',
      {
        description: 'Lista os grupos familiares acessíveis pelo token MCP autenticado.',
        inputSchema: {},
        annotations: READ_TOOL_ANNOTATIONS,
      },
      async () =>
        runSafely('list_families', async () => {
          if (auth.scopeMode === McpTokenScopeMode.PERSONAL) {
            return [];
          }
          const memberships = await this.familiesService.getUserFamilies(auth.userId);
          if (auth.scopeMode === McpTokenScopeMode.FAMILY) {
            return memberships.filter(
              (m: any) => (m.familyId || m.family?.id) === auth.familyId,
            );
          }
          return memberships;
        }),
    );

    server.registerTool(
      'list_family_people',
      {
        description: 'Lista as pessoas cadastradas em um grupo familiar (com ou sem login).',
        inputSchema: {
          familyId: z.string().uuid().optional().describe('ID do grupo familiar (opcional se token travado em família)'),
        },
        annotations: READ_TOOL_ANNOTATIONS,
      },
      async ({ familyId }) =>
        runSafely('list_family_people', async () => {
          const effectiveFamilyId = this.contextValidator.resolveEffectiveFamilyId(auth, familyId);
          if (!effectiveFamilyId) {
            throw new BadRequestException(
              'Informe familyId para listar pessoas de um grupo familiar.',
            );
          }
          return this.familiesService.getFamilyPeople(auth.userId, effectiveFamilyId);
        }),
    );

    server.registerTool(
      'list_accounts',
      {
        description: 'Lista contas bancárias e saldos atuais do contexto autorizado.',
        inputSchema: {
          familyId: z.string().uuid().optional(),
          includeArchived: z.boolean().optional(),
        },
        annotations: READ_TOOL_ANNOTATIONS,
      },
      async ({ familyId, includeArchived }) =>
        runSafely('list_accounts', async () => {
          const effectiveFamilyId = this.contextValidator.resolveEffectiveFamilyId(auth, familyId);
          return this.accountsService.findAll(
            auth.userId,
            effectiveFamilyId,
            includeArchived ?? false,
          );
        }),
    );

    server.registerTool(
      'list_credit_cards',
      {
        description: 'Lista cartões de crédito, limites disponíveis e faturas.',
        inputSchema: {
          familyId: z.string().uuid().optional(),
          includeArchived: z.boolean().optional(),
        },
        annotations: READ_TOOL_ANNOTATIONS,
      },
      async ({ familyId, includeArchived }) =>
        runSafely('list_credit_cards', async () => {
          const effectiveFamilyId = this.contextValidator.resolveEffectiveFamilyId(auth, familyId);
          return this.creditCardsService.findAll(
            auth.userId,
            effectiveFamilyId,
            includeArchived ?? false,
          );
        }),
    );

    server.registerTool(
      'get_invoice_details',
      {
        description: 'Obtém detalhes, transações e divisão por pessoa de uma fatura de cartão.',
        inputSchema: {
          invoiceId: z.string().uuid(),
        },
        annotations: READ_TOOL_ANNOTATIONS,
      },
      async ({ invoiceId }) =>
        runSafely('get_invoice_details', async () => {
          const invoice = await this.prisma.creditCardInvoice.findUnique({
            where: { id: invoiceId },
            select: {
              id: true,
              creditCard: {
                select: {
                  familyId: true,
                },
              },
            },
          });

          if (!invoice) {
            throw new NotFoundException('Fatura não encontrada');
          }

          this.contextValidator.assertEntityFamilyAllowed(
            auth,
            invoice.creditCard?.familyId ?? null,
          );

          return this.creditCardsService.getInvoiceDetails(auth.userId, invoiceId);
        }),
    );

    server.registerTool(
      'list_transactions',
      {
        description: 'Lista transações filtradas e paginadas (limite máximo de 100 por página).',
        inputSchema: {
          familyId: z.string().uuid().optional(),
          startDate: z.string().optional(),
          endDate: z.string().optional(),
          accountId: z.string().uuid().optional(),
          creditCardId: z.string().uuid().optional(),
          categoryId: z.string().uuid().optional(),
          personId: z.string().uuid().optional(),
          tagId: z.string().optional(),
          type: z.nativeEnum(TransactionType).optional(),
          status: z.nativeEnum(TransactionStatus).optional(),
          search: z.string().optional(),
          page: z.number().int().min(1).optional(),
          limit: z.number().int().min(1).max(100).optional(),
        },
        annotations: READ_TOOL_ANNOTATIONS,
      },
      async (args) =>
        runSafely('list_transactions', async () => {
          const effectiveFamilyId = this.contextValidator.resolveEffectiveFamilyId(
            auth,
            args.familyId,
          );
          return this.transactionsService.findAll(auth.userId, {
            ...args,
            familyId: effectiveFamilyId,
            page: args.page ?? 1,
            limit: args.limit ?? 20,
          });
        }),
    );

    server.registerTool(
      'list_categories',
      {
        description: 'Lista categorias e subcategorias (padrão do sistema e do contexto).',
        inputSchema: {
          familyId: z.string().uuid().optional(),
          type: z.nativeEnum(TransactionType).optional(),
        },
        annotations: READ_TOOL_ANNOTATIONS,
      },
      async ({ familyId, type }) =>
        runSafely('list_categories', async () => {
          const effectiveFamilyId = this.contextValidator.resolveEffectiveFamilyId(auth, familyId);
          return this.categoriesService.findAll(auth.userId, effectiveFamilyId, type);
        }),
    );

    server.registerTool(
      'list_tags',
      {
        description: 'Lista tags financeiras disponíveis no contexto autorizado.',
        inputSchema: {
          familyId: z.string().uuid().optional(),
        },
        annotations: READ_TOOL_ANNOTATIONS,
      },
      async ({ familyId }) =>
        runSafely('list_tags', async () => {
          const effectiveFamilyId = this.contextValidator.resolveEffectiveFamilyId(auth, familyId);
          return this.tagsService.findAll(auth.userId, effectiveFamilyId);
        }),
    );

    server.registerTool(
      'list_budgets',
      {
        description: 'Lista orçamentos mensais por categoria e percentual consumido.',
        inputSchema: {
          periodMonth: PERIOD_MONTH_SCHEMA,
          familyId: z.string().uuid().optional(),
        },
        annotations: READ_TOOL_ANNOTATIONS,
      },
      async ({ periodMonth, familyId }) =>
        runSafely('list_budgets', async () => {
          const effectiveFamilyId = this.contextValidator.resolveEffectiveFamilyId(auth, familyId);
          return this.budgetsService.findAll(auth.userId, periodMonth, effectiveFamilyId);
        }),
    );

    server.registerTool(
      'list_goals',
      {
        description: 'Lista metas financeiras (cofrinhos) e progresso acumulado.',
        inputSchema: {
          familyId: z.string().uuid().optional(),
        },
        annotations: READ_TOOL_ANNOTATIONS,
      },
      async ({ familyId }) =>
        runSafely('list_goals', async () => {
          const effectiveFamilyId = this.contextValidator.resolveEffectiveFamilyId(auth, familyId);
          return this.goalsService.findAll(auth.userId, effectiveFamilyId);
        }),
    );

    server.registerTool(
      'get_dashboard_summary',
      {
        description: 'Obtém resumo consolidado do dashboard (saldos, receitas, despesas, faturas).',
        inputSchema: {
          periodMonth: PERIOD_MONTH_SCHEMA,
          familyId: z.string().uuid().optional(),
          tagId: z.string().optional(),
        },
        annotations: READ_TOOL_ANNOTATIONS,
      },
      async ({ periodMonth, familyId, tagId }) =>
        runSafely('get_dashboard_summary', async () => {
          const effectiveFamilyId = this.contextValidator.resolveEffectiveFamilyId(auth, familyId);
          return this.reportsService.getDashboardSummary(
            auth.userId,
            effectiveFamilyId,
            periodMonth,
            tagId,
          );
        }),
    );

    server.registerTool(
      'get_financial_reports',
      {
        description: 'Gera relatórios financeiros por categoria, por tag ou fluxo de caixa mensal.',
        inputSchema: {
          reportType: z.enum(['expenses_by_category', 'expenses_by_tag', 'cash_flow']),
          periodMonth: PERIOD_MONTH_SCHEMA,
          months: z.number().int().min(1).max(24).optional(),
          familyId: z.string().uuid().optional(),
          tagId: z.string().optional(),
        },
        annotations: READ_TOOL_ANNOTATIONS,
      },
      async ({ reportType, periodMonth, months, familyId, tagId }) =>
        runSafely('get_financial_reports', async () => {
          const effectiveFamilyId = this.contextValidator.resolveEffectiveFamilyId(auth, familyId);
          if (reportType === 'expenses_by_category') {
            return this.reportsService.getExpensesByCategory(
              auth.userId,
              effectiveFamilyId,
              periodMonth,
              tagId,
            );
          }
          if (reportType === 'expenses_by_tag') {
            return this.reportsService.getExpensesByTag(
              auth.userId,
              effectiveFamilyId,
              periodMonth,
            );
          }
          return this.reportsService.getCashFlow(
            auth.userId,
            effectiveFamilyId,
            months ?? 6,
            tagId,
          );
        }),
    );
  }
}
