import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../../prisma/prisma.service';
import { UsersService } from '../users/users.service';
import { MailService } from '../mail/mail.service';
import { resolveFrontendUrl } from '../mail/mail.types';
import { maskEmail } from '../../common/utils/sanitizer.util';
import { CreateFamilyDto } from './dto/create-family.dto';
import { AddMemberDto } from './dto/add-member.dto';
import { CreatePersonDto } from './dto/create-person.dto';
import { DeleteFamilyDto } from './dto/delete-family.dto';
import { UpdateMemberRoleDto } from './dto/update-member-role.dto';
import { FamilyInvitationStatus, FamilyMemberRole } from '@prisma/client';

@Injectable()
export class FamiliesService {
  private readonly logger = new Logger(FamiliesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly usersService: UsersService,
    @Optional() private readonly mailService?: MailService,
  ) {}

  async create(userId: string, dto: CreateFamilyDto) {
    return this.prisma.$transaction(async (tx) => {
      const family = await tx.family.create({
        data: {
          name: dto.name,
          description: dto.description,
          ownerId: userId,
        },
      });

      await tx.familyMember.create({
        data: {
          familyId: family.id,
          userId,
          role: FamilyMemberRole.OWNER,
        },
      });

      const ownerUser = await tx.user.findUnique({ where: { id: userId } });
      await tx.person.create({
        data: {
          familyId: family.id,
          userId,
          name: ownerUser?.name || 'Titular',
          color: '#10b981',
        },
      });

      return family;
    });
  }

  async getUserFamilies(userId: string) {
    const memberships = await this.prisma.familyMember.findMany({
      where: { userId },
      include: {
        family: {
          include: {
            members: {
              include: {
                user: {
                  select: { id: true, name: true, email: true, avatarUrl: true },
                },
              },
            },
          },
        },
      },
    });

    return memberships.map((m) => ({
      role: m.role,
      joinedAt: m.joinedAt,
      family: m.family,
    }));
  }

  async getFamily(userId: string, familyId: string) {
    const member = await this.prisma.familyMember.findUnique({
      where: {
        familyId_userId: { familyId, userId },
      },
      include: {
        family: {
          include: {
            members: {
              include: {
                user: {
                  select: { id: true, name: true, email: true, avatarUrl: true },
                },
              },
            },
          },
        },
      },
    });

    if (!member) {
      throw new ForbiddenException('Acesso negado: você não pertence a este grupo familiar');
    }

    return {
      role: member.role,
      family: member.family,
    };
  }

  async inviteMember(userId: string, familyId: string, dto: AddMemberDto) {
    const requester = await this.prisma.familyMember.findUnique({
      where: {
        familyId_userId: { familyId, userId },
      },
    });

    if (!requester || (requester.role !== FamilyMemberRole.OWNER && requester.role !== FamilyMemberRole.ADMIN)) {
      throw new ForbiddenException('Apenas administradores podem convidar novos membros');
    }

    if (dto.role === FamilyMemberRole.OWNER) {
      throw new BadRequestException('Não é permitido adicionar novos membros com o papel de OWNER. O papel OWNER é exclusivo do proprietário da família.');
    }

    const uniformError =
      'Não foi possível enviar o convite para o e-mail informado. Verifique os dados fornecidos.';

    const targetUser = await this.usersService.findByEmail(dto.email);
    if (!targetUser || targetUser.anonymizedAt) {
      throw new BadRequestException(uniformError);
    }

    const existingMember = await this.prisma.familyMember.findUnique({
      where: {
        familyId_userId: { familyId, userId: targetUser.id },
      },
    });

    if (existingMember) {
      throw new BadRequestException(uniformError);
    }

    const existingPending = await this.prisma.familyInvitation.findFirst({
      where: {
        familyId,
        invitedUserId: targetUser.id,
        status: FamilyInvitationStatus.PENDING,
      },
    });

    if (existingPending) {
      throw new BadRequestException(uniformError);
    }

    const invitation = await this.prisma.familyInvitation.create({
      data: {
        familyId,
        invitedById: userId,
        invitedUserId: targetUser.id,
        role: dto.role,
        status: FamilyInvitationStatus.PENDING,
      },
      include: {
        invitedUser: {
          select: { id: true, name: true, email: true },
        },
        family: {
          select: { id: true, name: true },
        },
        invitedBy: {
          select: { id: true, name: true },
        },
      },
    });

    if (this.mailService?.isEnabled()) {
      const acceptUrl = `${resolveFrontendUrl()}/family`;
      try {
        await this.mailService.sendFamilyInvitationEmail({
          to: targetUser.email,
          invitedUserName: targetUser.name,
          inviterName: invitation.invitedBy?.name || 'Um administrador',
          familyName: invitation.family?.name || 'Grupo Familiar',
          role: invitation.role,
          acceptUrl,
          idempotencyKey: `family-invitation/${invitation.id}`,
        });
      } catch (err: any) {
        this.logger.error(
          `Falha ao enviar e-mail de convite familiar para ${maskEmail(targetUser.email)}: ${err?.message ?? 'erro desconhecido'}`,
        );
      }
    }

    return invitation;
  }

  async addMember(userId: string, familyId: string, dto: AddMemberDto) {
    return this.inviteMember(userId, familyId, dto);
  }

  async listFamilyInvitations(userId: string, familyId: string) {
    await this.verifyFamilyAdmin(userId, familyId);

    return this.prisma.familyInvitation.findMany({
      where: {
        familyId,
        status: FamilyInvitationStatus.PENDING,
      },
      include: {
        invitedUser: {
          select: { id: true, name: true, email: true },
        },
        invitedBy: {
          select: { id: true, name: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async cancelInvitation(userId: string, familyId: string, invitationId: string) {
    await this.verifyFamilyAdmin(userId, familyId);

    const invitation = await this.prisma.familyInvitation.findUnique({
      where: { id: invitationId },
    });

    if (!invitation || invitation.familyId !== familyId) {
      throw new NotFoundException('Convite não encontrado');
    }

    if (invitation.status !== FamilyInvitationStatus.PENDING) {
      throw new BadRequestException('Apenas convites pendentes podem ser cancelados');
    }

    await this.prisma.familyInvitation.update({
      where: { id: invitationId },
      data: {
        status: FamilyInvitationStatus.CANCELLED,
        respondedAt: new Date(),
      },
    });

    return { message: 'Convite cancelado com sucesso' };
  }

  async listPendingInvitations(userId: string) {
    return this.prisma.familyInvitation.findMany({
      where: {
        invitedUserId: userId,
        status: FamilyInvitationStatus.PENDING,
      },
      include: {
        family: {
          select: { id: true, name: true, description: true },
        },
        invitedBy: {
          select: { id: true, name: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async acceptInvitation(userId: string, invitationId: string) {
    const invitation = await this.prisma.familyInvitation.findUnique({
      where: { id: invitationId },
      include: {
        invitedUser: {
          select: { id: true, name: true, avatarUrl: true },
        },
      },
    });

    if (!invitation || invitation.invitedUserId !== userId) {
      throw new NotFoundException('Convite não encontrado');
    }

    if (invitation.status !== FamilyInvitationStatus.PENDING) {
      throw new BadRequestException('Este convite não está mais pendente');
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.familyInvitation.update({
        where: { id: invitationId },
        data: {
          status: FamilyInvitationStatus.ACCEPTED,
          respondedAt: new Date(),
        },
      });

      const existingMember = await tx.familyMember.findUnique({
        where: {
          familyId_userId: { familyId: invitation.familyId, userId },
        },
      });

      if (!existingMember) {
        await tx.familyMember.create({
          data: {
            familyId: invitation.familyId,
            userId,
            role: invitation.role,
          },
        });
      }

      const existingPerson = await tx.person.findFirst({
        where: { familyId: invitation.familyId, userId },
      });

      if (!existingPerson) {
        await tx.person.create({
          data: {
            familyId: invitation.familyId,
            userId,
            name: invitation.invitedUser?.name || 'Membro',
            color: '#3b82f6',
            avatarUrl: invitation.invitedUser?.avatarUrl || null,
          },
        });
      } else if (existingPerson.deletedAt) {
        await tx.person.update({
          where: { id: existingPerson.id },
          data: { deletedAt: null },
        });
      }
    });

    return { message: 'Convite aceito com sucesso' };
  }

  async declineInvitation(userId: string, invitationId: string) {
    const invitation = await this.prisma.familyInvitation.findUnique({
      where: { id: invitationId },
    });

    if (!invitation || invitation.invitedUserId !== userId) {
      throw new NotFoundException('Convite não encontrado');
    }

    if (invitation.status !== FamilyInvitationStatus.PENDING) {
      throw new BadRequestException('Este convite não está mais pendente');
    }

    await this.prisma.familyInvitation.update({
      where: { id: invitationId },
      data: {
        status: FamilyInvitationStatus.DECLINED,
        respondedAt: new Date(),
      },
    });

    return { message: 'Convite recusado com sucesso' };
  }

  async leaveFamily(userId: string, familyId: string) {
    const member = await this.prisma.familyMember.findUnique({
      where: {
        familyId_userId: { familyId, userId },
      },
    });

    if (!member) {
      throw new NotFoundException('Você não faz parte deste grupo familiar');
    }

    if (member.role === FamilyMemberRole.OWNER) {
      throw new BadRequestException(
        'O proprietário não pode sair da família sem transferir a titularidade ou excluir o grupo.',
      );
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.familyMember.delete({
        where: {
          familyId_userId: { familyId, userId },
        },
      });

      await tx.person.updateMany({
        where: { familyId, userId },
        data: { userId: null },
      });
    });

    return { message: 'Você saiu do grupo familiar com sucesso' };
  }

  async transferOwnership(userId: string, familyId: string, newOwnerUserId: string) {
    const requester = await this.prisma.familyMember.findUnique({
      where: {
        familyId_userId: { familyId, userId },
      },
    });

    if (!requester || requester.role !== FamilyMemberRole.OWNER) {
      throw new ForbiddenException('Apenas o proprietário atual pode transferir a titularidade da família');
    }

    if (newOwnerUserId === userId) {
      throw new BadRequestException('Você já é o proprietário deste grupo familiar');
    }

    const targetMember = await this.prisma.familyMember.findUnique({
      where: {
        familyId_userId: { familyId, userId: newOwnerUserId },
      },
    });

    if (!targetMember) {
      throw new NotFoundException('O usuário selecionado não é membro deste grupo familiar');
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.family.update({
        where: { id: familyId },
        data: { ownerId: newOwnerUserId },
      });

      await tx.familyMember.update({
        where: {
          familyId_userId: { familyId, userId: newOwnerUserId },
        },
        data: { role: FamilyMemberRole.OWNER },
      });

      await tx.familyMember.update({
        where: {
          familyId_userId: { familyId, userId },
        },
        data: { role: FamilyMemberRole.ADMIN },
      });
    });

    return { message: 'Titularidade do grupo familiar transferida com sucesso' };
  }

  async deleteFamily(userId: string, familyId: string, dto: DeleteFamilyDto) {
    const requester = await this.prisma.familyMember.findUnique({
      where: {
        familyId_userId: { familyId, userId },
      },
    });

    if (!requester || requester.role !== FamilyMemberRole.OWNER) {
      throw new ForbiddenException('Apenas o proprietário pode excluir o grupo familiar');
    }

    const ownerUser = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { passwordHash: true, anonymizedAt: true },
    });

    if (!ownerUser || ownerUser.anonymizedAt) {
      throw new NotFoundException('Usuário não encontrado');
    }

    const passwordValid = await bcrypt.compare(dto.password, ownerUser.passwordHash);
    if (!passwordValid) {
      throw new BadRequestException('Senha incorreta');
    }

    const family = await this.prisma.family.findUnique({
      where: { id: familyId },
      include: {
        members: {
          select: { userId: true },
        },
      },
    });

    if (!family) {
      throw new NotFoundException('Grupo familiar não encontrado');
    }

    if (family.members.some((m) => m.userId !== userId)) {
      throw new ConflictException(
        'Não é possível excluir um grupo familiar que possui outros membros ativos. Remova os membros ou transfira a titularidade primeiro.',
      );
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.transaction.deleteMany({ where: { familyId } });
      await tx.recurrence.deleteMany({ where: { familyId } });
      await tx.goal.deleteMany({ where: { familyId } });
      await tx.budget.deleteMany({ where: { familyId } });
      await tx.creditCard.deleteMany({ where: { familyId } });
      await tx.account.deleteMany({ where: { familyId } });
      await tx.tag.deleteMany({ where: { familyId } });
      await tx.category.deleteMany({ where: { familyId, parentId: { not: null } } });
      await tx.category.deleteMany({ where: { familyId, parentId: null } });
      await tx.person.deleteMany({ where: { familyId } });
      await tx.familyInvitation.deleteMany({ where: { familyId } });
      await tx.familyMember.deleteMany({ where: { familyId } });
      await tx.family.delete({ where: { id: familyId } });
    });

    return { message: 'Grupo familiar excluído com sucesso' };
  }

  async updateMemberRole(
    userId: string,
    familyId: string,
    targetUserId: string,
    dto: UpdateMemberRoleDto,
  ) {
    const requester = await this.prisma.familyMember.findUnique({
      where: {
        familyId_userId: { familyId, userId },
      },
    });

    if (!requester || (requester.role !== FamilyMemberRole.OWNER && requester.role !== FamilyMemberRole.ADMIN)) {
      throw new ForbiddenException('Apenas administradores podem alterar o papel de membros');
    }

    if (dto.role === FamilyMemberRole.OWNER) {
      throw new BadRequestException(
        'Não é permitido atribuir o papel de OWNER por aqui. Utilize a transferência de titularidade.',
      );
    }

    const targetMember = await this.prisma.familyMember.findUnique({
      where: {
        familyId_userId: { familyId, userId: targetUserId },
      },
    });

    if (!targetMember) {
      throw new NotFoundException('Membro não encontrado no grupo familiar');
    }

    if (targetMember.role === FamilyMemberRole.OWNER) {
      throw new BadRequestException('Não é possível alterar o papel do proprietário da família');
    }

    if (targetMember.role === FamilyMemberRole.ADMIN && requester.role !== FamilyMemberRole.OWNER) {
      throw new ForbiddenException('Apenas o proprietário da família pode alterar o papel de outros administradores');
    }

    if (dto.role === FamilyMemberRole.ADMIN && requester.role !== FamilyMemberRole.OWNER) {
      throw new ForbiddenException('Apenas o proprietário da família pode promover membros a administrador');
    }

    return this.prisma.familyMember.update({
      where: {
        familyId_userId: { familyId, userId: targetUserId },
      },
      data: { role: dto.role },
      include: {
        user: {
          select: { id: true, name: true, email: true, avatarUrl: true },
        },
      },
    });
  }

  async removeMember(userId: string, familyId: string, targetUserId: string) {
    const requester = await this.prisma.familyMember.findUnique({
      where: {
        familyId_userId: { familyId, userId },
      },
    });

    if (!requester || (requester.role !== FamilyMemberRole.OWNER && requester.role !== FamilyMemberRole.ADMIN)) {
      throw new ForbiddenException('Apenas administradores podem remover membros');
    }

    const targetMember = await this.prisma.familyMember.findUnique({
      where: {
        familyId_userId: { familyId, userId: targetUserId },
      },
    });

    if (!targetMember) {
      throw new NotFoundException('Membro não encontrado no grupo familiar');
    }

    if (targetMember.role === FamilyMemberRole.OWNER) {
      throw new BadRequestException('Não é possível remover o proprietário da família');
    }

    if (targetMember.role === FamilyMemberRole.ADMIN && requester.role !== FamilyMemberRole.OWNER && requester.userId !== targetUserId) {
      throw new ForbiddenException('Apenas o proprietário da família pode remover outros administradores');
    }

    await this.prisma.familyMember.delete({
      where: {
        familyId_userId: { familyId, userId: targetUserId },
      },
    });

    return { message: 'Membro removido com sucesso' };
  }

  async createPerson(userId: string, familyId: string, dto: CreatePersonDto) {
    await this.verifyFamilyAdmin(userId, familyId);

    const trimmedName = dto.name?.trim();
    if (!trimmedName) {
      throw new BadRequestException('Nome da pessoa é obrigatório');
    }

    return this.prisma.person.create({
      data: {
        familyId,
        name: trimmedName,
        color: dto.color || '#8b5cf6',
        avatarUrl: dto.avatarUrl,
      },
    });
  }

  async getFamilyPeople(userId: string, familyId: string) {
    await this.verifyFamilyAccess(userId, familyId);

    // Auto-sincronização de membros com login que ainda não possuem Person vinculada
    const members = await this.prisma.familyMember.findMany({
      where: { familyId },
      include: { user: true },
    });

    const existingPeople = await this.prisma.person.findMany({
      where: { familyId, deletedAt: null },
    });

    const existingUserIds = new Set(existingPeople.map((p) => p.userId).filter(Boolean));

    for (const m of members) {
      if (!existingUserIds.has(m.userId)) {
        const personForUser = await this.prisma.person.findFirst({
          where: { familyId, userId: m.userId },
        });

        if (!personForUser) {
          await this.prisma.person.create({
            data: {
              familyId,
              userId: m.userId,
              name: m.user.name,
              color: m.role === FamilyMemberRole.OWNER ? '#10b981' : '#3b82f6',
              avatarUrl: m.user.avatarUrl,
            },
          });
        } else if (personForUser.deletedAt) {
          await this.prisma.person.update({
            where: { id: personForUser.id },
            data: { deletedAt: null },
          });
        }
      }
    }

    return this.prisma.person.findMany({
      where: { familyId, deletedAt: null },
      include: {
        user: {
          select: { id: true, name: true, email: true, avatarUrl: true },
        },
      },
      orderBy: { createdAt: 'asc' },
    });
  }

  async updatePerson(
    userId: string,
    familyId: string,
    personId: string,
    dto: Partial<CreatePersonDto>,
  ) {
    await this.verifyFamilyAdmin(userId, familyId);

    const person = await this.prisma.person.findUnique({
      where: { id: personId },
    });

    if (!person || person.familyId !== familyId || person.deletedAt) {
      throw new NotFoundException('Pessoa não encontrada neste grupo familiar');
    }

    return this.prisma.person.update({
      where: { id: personId },
      data: {
        name: dto.name?.trim() || person.name,
        color: dto.color ?? person.color,
        avatarUrl: dto.avatarUrl ?? person.avatarUrl,
      },
    });
  }

  async removePerson(userId: string, familyId: string, personId: string) {
    await this.verifyFamilyAdmin(userId, familyId);

    const person = await this.prisma.person.findUnique({
      where: { id: personId },
    });

    if (!person || person.familyId !== familyId || person.deletedAt) {
      throw new NotFoundException('Pessoa não encontrada neste grupo familiar');
    }

    if (person.userId) {
      throw new BadRequestException(
        'Não é possível remover diretamente uma pessoa vinculada a uma conta de usuário. Remova o membro da família.',
      );
    }

    await this.prisma.person.update({
      where: { id: personId },
      data: { deletedAt: new Date() },
    });

    return { message: 'Pessoa removida da família com sucesso' };
  }

  private async verifyFamilyAccess(userId: string, familyId: string) {
    const member = await this.prisma.familyMember.findUnique({
      where: {
        familyId_userId: { familyId, userId },
      },
    });

    if (!member) {
      throw new ForbiddenException('Acesso negado ao grupo familiar');
    }
    return member;
  }

  private async verifyFamilyAdmin(userId: string, familyId: string) {
    const member = await this.verifyFamilyAccess(userId, familyId);
    if (member.role !== FamilyMemberRole.OWNER && member.role !== FamilyMemberRole.ADMIN) {
      throw new ForbiddenException('Apenas administradores podem gerenciar pessoas da família');
    }
    return member;
  }
}
