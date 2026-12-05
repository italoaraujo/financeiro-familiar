import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateAuditLogInput } from './dto/create-audit-log.input';
import { FindAuditLogsDto } from './dto/find-audit-logs.dto';
import { Prisma } from '@prisma/client';

@Injectable()
export class AuditLogsService {
  private readonly logger = new Logger(AuditLogsService.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Grava um log de auditoria de forma não-bloqueante e resiliente.
   * Se ocorrer falha no banco de dados, o erro é registrado no logger e não propaga exceção.
   */
  async createLog(input: CreateAuditLogInput): Promise<void> {
    try {
      let resolvedFamilyId = input.familyId || null;
      if (!resolvedFamilyId && input.entityName && input.entityId) {
        resolvedFamilyId = await this.resolveFamilyIdFromEntity(input.entityName, input.entityId);
      }

      await this.prisma.auditLog.create({
        data: {
          userId: input.userId || null,
          familyId: resolvedFamilyId,
          entityName: input.entityName || null,
          entityId: input.entityId || null,
          action: input.action,
          method: input.method,
          endpoint: input.endpoint,
          ipAddress: input.ipAddress || null,
          userAgent: input.userAgent || null,
          statusCode: input.statusCode ?? null,
          durationMs: input.durationMs ?? null,
          oldData: input.oldData !== undefined ? input.oldData : Prisma.DbNull,
          newData: input.newData !== undefined ? input.newData : Prisma.DbNull,
          metadata: input.metadata !== undefined ? input.metadata : Prisma.DbNull,
        },
      });
    } catch (error) {
      this.logger.error(
        `Falha ao registrar log de auditoria: ${error instanceof Error ? error.message : String(error)}`,
        error instanceof Error ? error.stack : undefined,
      );
    }
  }

  /**
   * Consulta registros de auditoria com paginação e filtros opcionais.
   * Quando filtrado por familyId, aplica minimização LGPD (omite IP/User-Agent e protege lançamentos isPrivate).
   */
  async findAll(query: FindAuditLogsDto, requesterId?: string) {
    const page = Number(query.page) || 1;
    const limit = Number(query.limit) || 20;
    const skip = (page - 1) * limit;

    const where: Prisma.AuditLogWhereInput = {};

    if (query.familyId) {
      where.familyId = query.familyId;
    }

    if (query.userId) {
      where.userId = query.userId;
    }

    if (query.entityName) {
      where.entityName = {
        contains: query.entityName,
        mode: 'insensitive',
      };
    }

    if (query.action) {
      where.action = query.action;
    }

    if (query.startDate || query.endDate) {
      where.createdAt = {};
      if (query.startDate) {
        where.createdAt.gte = new Date(`${query.startDate}T00:00:00.000Z`);
      }
      if (query.endDate) {
        where.createdAt.lte = new Date(`${query.endDate}T23:59:59.999Z`);
      }
    }

    const [total, rawData] = await Promise.all([
      this.prisma.auditLog.count({ where }),
      this.prisma.auditLog.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          user: {
            select: { id: true, name: true },
          },
        },
      }),
    ]);

    const data = query.familyId
      ? rawData.map((log) => this.sanitizeForFamilyView(log, requesterId))
      : rawData;

    const totalPages = Math.ceil(total / limit) || 1;

    return {
      data,
      meta: {
        total,
        page,
        limit,
        totalPages,
      },
    };
  }

  private sanitizeForFamilyView<
    T extends {
      userId: string | null;
      ipAddress?: string | null;
      userAgent?: string | null;
      oldData?: any;
      newData?: any;
    },
  >(log: T, requesterId?: string): T {
    const isOtherUser = log.userId !== requesterId;
    const sanitizePrivateJson = (payload: any) => {
      if (payload && typeof payload === 'object' && payload.isPrivate === true && isOtherUser) {
        return { isPrivate: true, description: '[PRIVATE]' };
      }
      return payload;
    };

    return {
      ...log,
      ipAddress: null,
      userAgent: null,
      oldData: sanitizePrivateJson(log.oldData),
      newData: sanitizePrivateJson(log.newData),
    };
  }

  /**
   * Busca um log de auditoria específico pelo ID.
   */
  async findById(id: string) {
    const log = await this.prisma.auditLog.findUnique({
      where: { id },
    });

    if (!log) {
      throw new NotFoundException(`Log de auditoria com ID ${id} não encontrado`);
    }

    return log;
  }

  /**
   * Anonimiza metadados pessoais e payloads antigos de logs conforme política de retenção LGPD.
   */
  async anonymizeExpiredLogs(retentionDays: number = 180): Promise<{ anonymizedCount: number }> {
    if (!Number.isFinite(retentionDays) || retentionDays < 1) {
      throw new Error('retentionDays deve ser maior ou igual a 1');
    }

    const cutoff = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000);
    const result = await this.prisma.auditLog.updateMany({
      where: {
        createdAt: { lt: cutoff },
        OR: [
          { ipAddress: { not: null } },
          { userAgent: { not: null } },
          { oldData: { not: Prisma.DbNull } },
          { newData: { not: Prisma.DbNull } },
        ],
      },
      data: {
        ipAddress: null,
        userAgent: null,
        oldData: Prisma.DbNull,
        newData: Prisma.DbNull,
      },
    });

    return { anonymizedCount: result.count };
  }

  private async resolveFamilyIdFromEntity(
    entityName: string,
    entityId: string,
  ): Promise<string | null> {
    if (entityName === 'Family') {
      return entityId;
    }

    const delegateMap: Record<string, keyof PrismaService> = {
      Transaction: 'transaction',
      Account: 'account',
      CreditCard: 'creditCard',
      Category: 'category',
      Goal: 'goal',
      Budget: 'budget',
      tags: 'tag',
    };

    const delegateKey = delegateMap[entityName];
    if (!delegateKey) {
      return null;
    }

    const delegate = (this.prisma as any)?.[delegateKey];
    if (!delegate || typeof delegate.findUnique !== 'function') {
      return null;
    }

    const record = await delegate.findUnique({
      where: { id: entityId },
      select: { familyId: true },
    });

    return record?.familyId || null;
  }
}
