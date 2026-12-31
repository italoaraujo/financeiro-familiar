import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import * as crypto from 'crypto';
import { McpTokenPermission, McpTokenScopeMode } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateMcpTokenDto } from './dto/create-mcp-token.dto';

export const MCP_TOKEN_PREFIX = 'fm_';
export const MAX_ACTIVE_TOKENS_PER_USER = 20;
const TOKEN_PREFIX_DISPLAY_LENGTH = 11;

export interface McpAuthContext {
  userId: string;
  tokenId: string;
  tokenPrefix: string;
  permission: McpTokenPermission;
  scopeMode: McpTokenScopeMode;
  familyId: string | null;
}

const PUBLIC_TOKEN_SELECT = {
  id: true,
  userId: true,
  familyId: true,
  name: true,
  tokenPrefix: true,
  permission: true,
  scopeMode: true,
  lastUsedAt: true,
  expiresAt: true,
  revokedAt: true,
  createdAt: true,
  family: {
    select: {
      id: true,
      name: true,
    },
  },
} as const;

@Injectable()
export class McpTokensService {
  constructor(private readonly prisma: PrismaService) {}

  hashToken(rawToken: string): string {
    return crypto.createHash('sha256').update(rawToken.trim()).digest('hex');
  }

  async create(userId: string, dto: CreateMcpTokenDto) {
    const trimmedName = dto.name?.trim();
    if (!trimmedName) {
      throw new BadRequestException('Nome do token é obrigatório');
    }

    const permission = dto.permission ?? McpTokenPermission.READ;
    const scopeMode = dto.scopeMode ?? McpTokenScopeMode.ALL;

    if (scopeMode === McpTokenScopeMode.FAMILY) {
      if (!dto.familyId) {
        throw new BadRequestException(
          'O campo familyId é obrigatório quando scopeMode for FAMILY',
        );
      }

      const membership = await this.prisma.familyMember.findUnique({
        where: {
          familyId_userId: {
            familyId: dto.familyId,
            userId,
          },
        },
      });

      if (!membership) {
        throw new ForbiddenException('Você não é membro do grupo familiar informado');
      }
    } else if (dto.familyId) {
      throw new BadRequestException(
        'O campo familyId só pode ser informado quando scopeMode for FAMILY',
      );
    }

    const now = new Date();
    const activeCount = await this.prisma.mcpApiKey.count({
      where: {
        userId,
        revokedAt: null,
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
      },
    });

    if (activeCount >= MAX_ACTIVE_TOKENS_PER_USER) {
      throw new BadRequestException(
        `Limite máximo de ${MAX_ACTIVE_TOKENS_PER_USER} tokens MCP ativos atingido. Revogue um token antes de criar outro.`,
      );
    }

    const plainToken = `${MCP_TOKEN_PREFIX}${crypto.randomBytes(32).toString('hex')}`;
    const tokenHash = this.hashToken(plainToken);
    const tokenPrefix = plainToken.slice(0, TOKEN_PREFIX_DISPLAY_LENGTH);
    const expiresAt = dto.expiresInDays
      ? new Date(now.getTime() + dto.expiresInDays * 24 * 60 * 60 * 1000)
      : null;

    const record = await this.prisma.mcpApiKey.create({
      data: {
        userId,
        familyId: scopeMode === McpTokenScopeMode.FAMILY ? dto.familyId : null,
        name: trimmedName,
        tokenPrefix,
        tokenHash,
        permission,
        scopeMode,
        expiresAt,
      },
      select: PUBLIC_TOKEN_SELECT,
    });

    return {
      ...record,
      token: plainToken,
    };
  }

  async findAll(userId: string) {
    return this.prisma.mcpApiKey.findMany({
      where: { userId },
      select: PUBLIC_TOKEN_SELECT,
      orderBy: { createdAt: 'desc' },
    });
  }

  async revoke(userId: string, tokenId: string) {
    const existing = await this.prisma.mcpApiKey.findUnique({
      where: { id: tokenId },
      select: PUBLIC_TOKEN_SELECT,
    });

    if (!existing) {
      throw new NotFoundException('Token MCP não encontrado');
    }

    if (existing.userId !== userId) {
      throw new ForbiddenException('Acesso negado ao token MCP especificado');
    }

    if (existing.revokedAt) {
      return existing;
    }

    return this.prisma.mcpApiKey.update({
      where: { id: tokenId },
      data: { revokedAt: new Date() },
      select: PUBLIC_TOKEN_SELECT,
    });
  }

  async validateBearerToken(rawToken: string | undefined | null): Promise<McpAuthContext> {
    if (!rawToken || typeof rawToken !== 'string') {
      throw new UnauthorizedException('Token MCP ausente');
    }

    const trimmed = rawToken.trim();
    if (!trimmed.startsWith(MCP_TOKEN_PREFIX) || trimmed.length < 16) {
      throw new UnauthorizedException('Formato de token MCP inválido');
    }

    const tokenHash = this.hashToken(trimmed);
    const record = await this.prisma.mcpApiKey.findUnique({
      where: { tokenHash },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            name: true,
            anonymizedAt: true,
          },
        },
      },
    });

    if (!record || record.revokedAt) {
      throw new UnauthorizedException('Token MCP inválido ou revogado');
    }

    const now = new Date();
    if (record.expiresAt && record.expiresAt <= now) {
      throw new UnauthorizedException('Token MCP expirado');
    }

    if (!record.user || record.user.anonymizedAt) {
      throw new UnauthorizedException('Usuário não encontrado ou conta encerrada');
    }

    if (record.scopeMode === McpTokenScopeMode.FAMILY) {
      if (!record.familyId) {
        throw new UnauthorizedException('Escopo familiar do token inválido');
      }

      const membership = await this.prisma.familyMember.findUnique({
        where: {
          familyId_userId: {
            familyId: record.familyId,
            userId: record.userId,
          },
        },
      });

      if (!membership) {
        throw new UnauthorizedException('Usuário não pertence mais ao grupo familiar do token');
      }
    }

    // Atualização não-bloqueante de último uso
    this.prisma.mcpApiKey
      .update({
        where: { id: record.id },
        data: { lastUsedAt: now },
      })
      .catch(() => undefined);

    return {
      userId: record.userId,
      tokenId: record.id,
      tokenPrefix: record.tokenPrefix,
      permission: record.permission,
      scopeMode: record.scopeMode,
      familyId: record.familyId,
    };
  }
}
