import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import * as crypto from 'crypto';
import { Prisma, User } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { UpdateProfileDto } from './dto/update-profile.dto';
import { ChangePasswordDto } from './dto/change-password.dto';
import { DeleteAccountDto } from './dto/delete-account.dto';
import { evaluatePassword } from '../../common/utils/password-rules.util';

export type UserWithMemberships = Prisma.UserGetPayload<{
  include: {
    memberships: {
      include: {
        family: true;
      };
    };
  };
}>;

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  async create(data: Prisma.UserCreateInput): Promise<User> {
    return this.prisma.user.create({ data });
  }

  async findByEmail(email: string): Promise<UserWithMemberships | null> {
    return this.prisma.user.findUnique({
      where: { email: email.toLowerCase() },
      include: {
        memberships: {
          include: {
            family: true,
          },
        },
      },
    });
  }

  async findById(id: string): Promise<UserWithMemberships | null> {
    return this.prisma.user.findUnique({
      where: { id },
      include: {
        memberships: {
          include: {
            family: true,
          },
        },
      },
    });
  }

  async getProfile(userId: string) {
    const user = await this.findActiveUserOrThrow(userId);
    return this.stripSensitiveFields(user);
  }

  async updateProfile(userId: string, dto: UpdateProfileDto) {
    const user = await this.findActiveUserOrThrow(userId);

    const normalizedEmail = dto.email?.trim().toLowerCase();
    const isChangingEmail = Boolean(normalizedEmail && normalizedEmail !== user.email.toLowerCase());

    if (isChangingEmail) {
      if (!dto.currentPassword) {
        throw new BadRequestException('Informe sua senha atual para alterar o e-mail');
      }

      const passwordValid = await bcrypt.compare(dto.currentPassword, user.passwordHash);
      if (!passwordValid) {
        throw new BadRequestException('Senha atual incorreta');
      }

      const existing = await this.prisma.user.findUnique({
        where: { email: normalizedEmail! },
      });

      if (existing && existing.id !== userId) {
        throw new ConflictException('Já existe uma conta utilizando este e-mail');
      }
    }

    const trimmedName = dto.name !== undefined ? dto.name.trim() : undefined;
    if (dto.name !== undefined && trimmedName!.length < 2) {
      throw new BadRequestException('Nome deve ter pelo menos 2 caracteres');
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const updatedUser = await tx.user.update({
        where: { id: userId },
        data: {
          ...(trimmedName !== undefined ? { name: trimmedName } : {}),
          ...(isChangingEmail ? { email: normalizedEmail } : {}),
          ...(dto.avatarUrl !== undefined ? { avatarUrl: dto.avatarUrl } : {}),
        },
        include: {
          memberships: {
            include: {
              family: true,
            },
          },
        },
      });

      if (trimmedName !== undefined || dto.avatarUrl !== undefined) {
        await tx.person.updateMany({
          where: { userId, deletedAt: null },
          data: {
            ...(trimmedName !== undefined ? { name: trimmedName } : {}),
            ...(dto.avatarUrl !== undefined ? { avatarUrl: dto.avatarUrl } : {}),
          },
        });
      }

      return updatedUser;
    });

    return this.stripSensitiveFields(updated);
  }

  async changePassword(userId: string, dto: ChangePasswordDto): Promise<void> {
    const user = await this.findActiveUserOrThrow(userId);

    const currentMatches = await bcrypt.compare(dto.currentPassword, user.passwordHash);
    if (!currentMatches) {
      throw new BadRequestException('Senha atual incorreta');
    }

    if (dto.newPassword === dto.currentPassword) {
      throw new BadRequestException('A nova senha deve ser diferente da senha atual');
    }

    const evaluation = evaluatePassword(dto.newPassword, {
      email: user.email,
      name: user.name,
    });
    if (!evaluation.isValid) {
      throw new BadRequestException(
        'A nova senha não atende à política de segurança ou coincide com seu nome/e-mail',
      );
    }

    const newHash = await bcrypt.hash(dto.newPassword, 10);
    await this.prisma.user.update({
      where: { id: userId },
      data: { passwordHash: newHash },
    });
  }

  async exportUserData(userId: string) {
    const user = await this.findActiveUserOrThrow(userId);
    const profile = this.stripSensitiveFields(user);

    const [
      invitations,
      personalAccounts,
      personalCreditCards,
      personalCategories,
      personalTransactions,
      personalRecurrences,
      personalBudgets,
      personalGoals,
      personalTags,
      mcpApiKeys,
      oauthConnections,
      sharedFamilyContributions,
      auditLogs,
    ] = await Promise.all([
      this.prisma.familyInvitation.findMany({
        where: { invitedUserId: userId },
        include: { family: { select: { id: true, name: true } } },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.account.findMany({ where: { userId, familyId: null } }),
      this.prisma.creditCard.findMany({
        where: { userId, familyId: null },
        include: { invoices: true },
      }),
      this.prisma.category.findMany({ where: { userId, familyId: null } }),
      this.prisma.transaction.findMany({
        where: { userId, familyId: null },
        include: { tags: { include: { tag: true } } },
        orderBy: { transactionDate: 'desc' },
      }),
      this.prisma.recurrence.findMany({ where: { userId, familyId: null } }),
      this.prisma.budget.findMany({ where: { userId, familyId: null } }),
      this.prisma.goal.findMany({
        where: { userId, familyId: null },
        include: { deposits: true },
      }),
      this.prisma.tag.findMany({ where: { userId, familyId: null } }),
      this.prisma.mcpApiKey.findMany({
        where: { userId },
        select: {
          id: true,
          name: true,
          tokenPrefix: true,
          permission: true,
          scopeMode: true,
          familyId: true,
          lastUsedAt: true,
          expiresAt: true,
          revokedAt: true,
          createdAt: true,
        },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.oAuthConnection.findMany({
        where: { userId },
        select: {
          id: true,
          clientId: true,
          familyId: true,
          permission: true,
          scopeMode: true,
          scope: true,
          resource: true,
          lastUsedAt: true,
          revokedAt: true,
          createdAt: true,
          client: {
            select: {
              clientId: true,
              clientName: true,
            },
          },
        },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.transaction.findMany({
        where: { userId, familyId: { not: null } },
        include: { tags: { include: { tag: true } } },
        orderBy: { transactionDate: 'desc' },
      }),
      this.prisma.auditLog.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 500,
      }),
    ]);

    return {
      exportedAt: new Date().toISOString(),
      formatVersion: '1.0',
      legalBasis: 'LGPD Art. 18, V - Acesso e Portabilidade',
      profile,
      families: (profile as any).memberships || [],
      invitations,
      personalData: {
        accounts: personalAccounts,
        creditCards: personalCreditCards,
        categories: personalCategories,
        transactions: personalTransactions,
        recurrences: personalRecurrences,
        budgets: personalBudgets,
        goals: personalGoals,
        tags: personalTags,
        mcpApiKeys,
        oauthConnections,
      },
      sharedFamilyContributions,
      auditLogs,
    };
  }

  async anonymizeAndDeleteAccount(userId: string, dto: DeleteAccountDto): Promise<void> {
    const user = await this.findActiveUserOrThrow(userId);

    const passwordValid = await bcrypt.compare(dto.password, user.passwordHash);
    if (!passwordValid) {
      throw new BadRequestException('Senha incorreta');
    }

    await this.prisma.$transaction(async (tx) => {
      const ownedFamilies = await tx.family.findMany({
        where: { ownerId: userId },
        include: {
          members: {
            select: { userId: true },
          },
        },
      });

      const blockingFamilies = ownedFamilies
        .filter((f) => f.members.some((m) => m.userId !== userId))
        .map((f) => ({ id: f.id, name: f.name }));

      if (blockingFamilies.length > 0) {
        throw new ConflictException({
          message:
            'Você é proprietário de grupo(s) familiar(es) com outros membros. Transfira a titularidade ou exclua o grupo antes de encerrar sua conta.',
          blockingFamilies,
        });
      }

      const soloFamilyIds = ownedFamilies.map((f) => f.id);
      if (soloFamilyIds.length > 0) {
        await tx.transaction.deleteMany({ where: { familyId: { in: soloFamilyIds } } });
        await tx.recurrence.deleteMany({ where: { familyId: { in: soloFamilyIds } } });
        await tx.goal.deleteMany({ where: { familyId: { in: soloFamilyIds } } });
        await tx.budget.deleteMany({ where: { familyId: { in: soloFamilyIds } } });
        await tx.creditCard.deleteMany({ where: { familyId: { in: soloFamilyIds } } });
        await tx.account.deleteMany({ where: { familyId: { in: soloFamilyIds } } });
        await tx.tag.deleteMany({ where: { familyId: { in: soloFamilyIds } } });
        await tx.category.deleteMany({
          where: { familyId: { in: soloFamilyIds }, parentId: { not: null } },
        });
        await tx.category.deleteMany({
          where: { familyId: { in: soloFamilyIds }, parentId: null },
        });
        await tx.person.deleteMany({ where: { familyId: { in: soloFamilyIds } } });
        await tx.familyInvitation.deleteMany({ where: { familyId: { in: soloFamilyIds } } });
        await tx.familyMember.deleteMany({ where: { familyId: { in: soloFamilyIds } } });
        await tx.family.deleteMany({ where: { id: { in: soloFamilyIds } } });
      }

      // Remove dados estritamente pessoais (familyId: null) em ordem topológica segura
      await tx.transaction.deleteMany({ where: { userId, familyId: null } });
      await tx.recurrence.deleteMany({ where: { userId, familyId: null } });
      await tx.goal.deleteMany({ where: { userId, familyId: null } });
      await tx.budget.deleteMany({ where: { userId, familyId: null } });
      await tx.creditCard.deleteMany({ where: { userId, familyId: null } });
      await tx.account.deleteMany({ where: { userId, familyId: null } });
      await tx.tag.deleteMany({ where: { userId, familyId: null } });
      await tx.category.deleteMany({
        where: {
          userId,
          familyId: null,
          isSystemDefault: false,
          parentId: { not: null },
          transactions: { none: {} },
          recurrences: { none: {} },
          budgets: { none: {} },
        },
      });
      await tx.category.deleteMany({
        where: {
          userId,
          familyId: null,
          isSystemDefault: false,
          parentId: null,
          subcategories: { none: {} },
          transactions: { none: {} },
          recurrences: { none: {} },
          budgets: { none: {} },
        },
      });

      // Sanitiza lançamentos privados do titular em famílias compartilhadas preservando totais
      await tx.transaction.updateMany({
        where: { userId, familyId: { not: null }, isPrivate: true },
        data: {
          description: 'Lançamento Privado (Usuário excluído)',
          notes: null,
        },
      });

      await tx.userFavoriteAccount.deleteMany({ where: { userId } });
      await tx.userFavoriteCreditCard.deleteMany({ where: { userId } });
      await tx.mcpApiKey.deleteMany({ where: { userId } });
      await tx.oAuthAuthorizationCode.deleteMany({ where: { userId } });
      await tx.oAuthConnection.deleteMany({ where: { userId } });
      await tx.familyInvitation.deleteMany({
        where: { OR: [{ invitedById: userId }, { invitedUserId: userId }] },
      });
      await tx.familyMember.deleteMany({ where: { userId } });

      await tx.person.updateMany({
        where: { userId },
        data: {
          name: 'Usuário excluído',
          avatarUrl: null,
          userId: null,
        },
      });

      await tx.auditLog.updateMany({
        where: { userId },
        data: {
          userId: null,
          ipAddress: null,
          userAgent: null,
          oldData: Prisma.DbNull,
          newData: Prisma.DbNull,
        },
      });

      await tx.user.update({
        where: { id: userId },
        data: {
          name: 'Usuário excluído',
          email: `deleted_${userId}@anonymized.local`,
          passwordHash: `!${crypto.randomBytes(32).toString('hex')}`,
          avatarUrl: null,
          anonymizedAt: new Date(),
        },
      });
    });
  }

  private async findActiveUserOrThrow(userId: string) {
    const user = await this.findById(userId);
    if (!user || user.anonymizedAt) {
      throw new NotFoundException('Usuário não encontrado');
    }
    return user;
  }

  private stripSensitiveFields<T extends { passwordHash?: string }>(user: T): Omit<T, 'passwordHash'> {
    const { passwordHash: _ignored, ...safeUser } = user;
    return safeUser;
  }
}
