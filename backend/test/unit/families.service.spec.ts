import { Test, TestingModule } from '@nestjs/testing';
import { Logger } from '@nestjs/common';
import { ForbiddenException, NotFoundException, BadRequestException, ConflictException } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { FamiliesService } from '../../src/modules/families/families.service';
import { PrismaService } from '../../src/prisma/prisma.service';
import { UsersService } from '../../src/modules/users/users.service';
import { MailService } from '../../src/modules/mail/mail.service';
import { FamilyInvitationStatus, FamilyMemberRole } from '@prisma/client';

describe('FamiliesService', () => {
  let service: FamiliesService;
  let prisma: any;
  let usersService: any;
  let mailService: any;

  beforeEach(async () => {
    prisma = {
      $transaction: jest.fn((cb) => cb(prisma)),
      family: {
        create: jest.fn(),
        findUnique: jest.fn(),
        update: jest.fn(),
        delete: jest.fn(),
      },
      familyMember: {
        create: jest.fn(),
        findMany: jest.fn(),
        findUnique: jest.fn(),
        update: jest.fn(),
        delete: jest.fn(),
        deleteMany: jest.fn(),
      },
      familyInvitation: {
        create: jest.fn(),
        findFirst: jest.fn(),
        findUnique: jest.fn(),
        findMany: jest.fn(),
        update: jest.fn(),
        deleteMany: jest.fn(),
      },
      user: {
        findUnique: jest.fn(),
      },
      person: {
        create: jest.fn(),
        findMany: jest.fn(),
        findFirst: jest.fn(),
        findUnique: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn(),
        delete: jest.fn(),
        deleteMany: jest.fn(),
      },
      transaction: {
        updateMany: jest.fn(),
        deleteMany: jest.fn(),
      },
      recurrence: { deleteMany: jest.fn() },
      goal: { deleteMany: jest.fn() },
      budget: { deleteMany: jest.fn() },
      creditCard: { deleteMany: jest.fn() },
      account: { deleteMany: jest.fn() },
      tag: { deleteMany: jest.fn() },
      category: { deleteMany: jest.fn() },
    };

    usersService = {
      findByEmail: jest.fn(),
    };

    mailService = {
      isEnabled: jest.fn().mockReturnValue(true),
      sendFamilyInvitationEmail: jest.fn().mockResolvedValue({ id: 're_inv_1', driver: 'resend' }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        FamiliesService,
        { provide: PrismaService, useValue: prisma },
        { provide: UsersService, useValue: usersService },
        { provide: MailService, useValue: mailService },
      ],
    }).compile();

    service = module.get<FamiliesService>(FamiliesService);
  });

  describe('create', () => {
    it('should create family and assign creator as OWNER', async () => {
      const createdFamily = { id: 'family-1', name: 'Família Silva', ownerId: 'user-1' };
      prisma.family.create.mockResolvedValue(createdFamily);
      prisma.user.findUnique.mockResolvedValue({ id: 'user-1', name: 'Carlos Silva' });
      prisma.familyMember.create.mockResolvedValue({
        id: 'member-1',
        familyId: 'family-1',
        userId: 'user-1',
        role: FamilyMemberRole.OWNER,
      });

      const result = await service.create('user-1', { name: 'Família Silva' });

      expect(result.id).toBe('family-1');
      expect(prisma.family.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ name: 'Família Silva', ownerId: 'user-1' }),
      });
      expect(prisma.familyMember.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ familyId: 'family-1', userId: 'user-1', role: 'OWNER' }),
      });
      expect(prisma.person.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ familyId: 'family-1', userId: 'user-1', name: 'Carlos Silva' }),
      });
    });
  });

  describe('inviteMember & addMember', () => {
    it('should throw ForbiddenException if requester is not OWNER or ADMIN', async () => {
      prisma.familyMember.findUnique.mockResolvedValueOnce({
        role: FamilyMemberRole.VIEWER,
      });

      await expect(
        service.addMember('viewer-id', 'family-1', {
          email: 'new@email.com',
          role: FamilyMemberRole.MEMBER,
        }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should throw BadRequestException with uniform message if target user is not registered or anonymized', async () => {
      prisma.familyMember.findUnique.mockResolvedValueOnce({
        role: FamilyMemberRole.OWNER,
      });
      usersService.findByEmail.mockResolvedValue(null);

      await expect(
        service.inviteMember('owner-id', 'family-1', {
          email: 'notregistered@email.com',
          role: FamilyMemberRole.MEMBER,
        }),
      ).rejects.toThrow(
        new BadRequestException('Não foi possível enviar o convite para o e-mail informado. Verifique os dados fornecidos.'),
      );

      prisma.familyMember.findUnique.mockResolvedValueOnce({ role: FamilyMemberRole.OWNER });
      usersService.findByEmail.mockResolvedValue({
        id: 'anon-id',
        email: 'deleted_anon@anonymized.local',
        anonymizedAt: new Date(),
      });
      await expect(
        service.inviteMember('owner-id', 'family-1', {
          email: 'deleted_anon@anonymized.local',
          role: FamilyMemberRole.MEMBER,
        }),
      ).rejects.toThrow(
        new BadRequestException('Não foi possível enviar o convite para o e-mail informado. Verifique os dados fornecidos.'),
      );
    });

    it('should throw BadRequestException with uniform message if target user is already a member or has pending invite', async () => {
      prisma.familyMember.findUnique
        .mockResolvedValueOnce({ role: FamilyMemberRole.OWNER })
        .mockResolvedValueOnce({ id: 'existing-member-id' });
      usersService.findByEmail.mockResolvedValue({ id: 'target-user-id', email: 'already@email.com', anonymizedAt: null });

      await expect(
        service.inviteMember('owner-id', 'family-1', {
          email: 'already@email.com',
          role: FamilyMemberRole.MEMBER,
        }),
      ).rejects.toThrow(
        new BadRequestException('Não foi possível enviar o convite para o e-mail informado. Verifique os dados fornecidos.'),
      );

      prisma.familyMember.findUnique
        .mockResolvedValueOnce({ role: FamilyMemberRole.OWNER })
        .mockResolvedValueOnce(null);
      prisma.familyInvitation.findFirst.mockResolvedValueOnce({ id: 'inv-pending', status: FamilyInvitationStatus.PENDING });
      await expect(
        service.inviteMember('owner-id', 'family-1', {
          email: 'already@email.com',
          role: FamilyMemberRole.MEMBER,
        }),
      ).rejects.toThrow(
        new BadRequestException('Não foi possível enviar o convite para o e-mail informado. Verifique os dados fornecidos.'),
      );
    });

    it('should throw BadRequestException if attempting to invite member with OWNER role', async () => {
      prisma.familyMember.findUnique.mockResolvedValueOnce({
        role: FamilyMemberRole.OWNER,
      });

      await expect(
        service.inviteMember('owner-id', 'family-1', {
          email: 'new@email.com',
          role: FamilyMemberRole.OWNER,
        }),
      ).rejects.toThrow(
        new BadRequestException('Não é permitido adicionar novos membros com o papel de OWNER. O papel OWNER é exclusivo do proprietário da família.'),
      );
    });

    it('should create a PENDING invitation without inserting FamilyMember directly and send invitation email', async () => {
      const originalFrontendUrl = process.env.FRONTEND_URL;
      process.env.FRONTEND_URL = 'https://financas.italoaraujo.dev/';

      try {
        prisma.familyMember.findUnique
          .mockResolvedValueOnce({ role: FamilyMemberRole.OWNER })
          .mockResolvedValueOnce(null);
        usersService.findByEmail.mockResolvedValue({
          id: 'target-user-id',
          name: 'Convidado',
          email: 'convidado@email.com',
          anonymizedAt: null,
        });
        prisma.familyInvitation.findFirst.mockResolvedValueOnce(null);
        prisma.familyInvitation.create.mockResolvedValueOnce({
          id: 'inv-1',
          familyId: 'family-1',
          role: FamilyMemberRole.MEMBER,
          status: FamilyInvitationStatus.PENDING,
          createdAt: new Date(),
          invitedUser: { id: 'target-user-id', name: 'Convidado', email: 'convidado@email.com' },
          family: { id: 'family-1', name: 'Família Silva' },
          invitedBy: { id: 'owner-id', name: 'Carlos' },
        });

        const result = await service.addMember('owner-id', 'family-1', {
          email: 'convidado@email.com',
          role: FamilyMemberRole.MEMBER,
        });

        expect(result.status).toBe(FamilyInvitationStatus.PENDING);
        expect(prisma.familyMember.create).not.toHaveBeenCalled();
        expect(mailService.sendFamilyInvitationEmail).toHaveBeenCalledWith({
          to: 'convidado@email.com',
          invitedUserName: 'Convidado',
          inviterName: 'Carlos',
          familyName: 'Família Silva',
          role: FamilyMemberRole.MEMBER,
          acceptUrl: 'https://financas.italoaraujo.dev/family',
          idempotencyKey: 'family-invitation/inv-1',
        });
      } finally {
        if (originalFrontendUrl !== undefined) {
          process.env.FRONTEND_URL = originalFrontendUrl;
        } else {
          delete process.env.FRONTEND_URL;
        }
      }
    });

    it('should skip sending email when mailService is disabled and still return PENDING invitation', async () => {
      mailService.isEnabled.mockReturnValue(false);
      prisma.familyMember.findUnique
        .mockResolvedValueOnce({ role: FamilyMemberRole.OWNER })
        .mockResolvedValueOnce(null);
      usersService.findByEmail.mockResolvedValue({
        id: 'target-user-id',
        name: 'Convidado',
        email: 'convidado@email.com',
        anonymizedAt: null,
      });
      prisma.familyInvitation.findFirst.mockResolvedValueOnce(null);
      prisma.familyInvitation.create.mockResolvedValueOnce({
        id: 'inv-2',
        familyId: 'family-1',
        role: FamilyMemberRole.VIEWER,
        status: FamilyInvitationStatus.PENDING,
        createdAt: new Date(),
        invitedUser: { id: 'target-user-id', name: 'Convidado', email: 'convidado@email.com' },
        family: { id: 'family-1', name: 'Família Silva' },
        invitedBy: { id: 'owner-id', name: 'Carlos' },
      });

      const result = await service.inviteMember('owner-id', 'family-1', {
        email: 'convidado@email.com',
        role: FamilyMemberRole.VIEWER,
      });

      expect(result.status).toBe(FamilyInvitationStatus.PENDING);
      expect(mailService.sendFamilyInvitationEmail).not.toHaveBeenCalled();
    });

    it('should not fail inviteMember if email sending rejects and must log masked recipient', async () => {
      const errorSpy = jest.spyOn(Logger.prototype, 'error').mockImplementation();
      mailService.sendFamilyInvitationEmail.mockRejectedValueOnce(new Error('Resend error'));
      prisma.familyMember.findUnique
        .mockResolvedValueOnce({ role: FamilyMemberRole.OWNER })
        .mockResolvedValueOnce(null);
      usersService.findByEmail.mockResolvedValue({
        id: 'target-user-id',
        name: 'Convidado',
        email: 'convidado@email.com',
        anonymizedAt: null,
      });
      prisma.familyInvitation.findFirst.mockResolvedValueOnce(null);
      prisma.familyInvitation.create.mockResolvedValueOnce({
        id: 'inv-3',
        familyId: 'family-1',
        role: FamilyMemberRole.ADMIN,
        status: FamilyInvitationStatus.PENDING,
        createdAt: new Date(),
        invitedUser: { id: 'target-user-id', name: 'Convidado', email: 'convidado@email.com' },
        family: { id: 'family-1', name: 'Família Silva' },
        invitedBy: { id: 'owner-id', name: 'Carlos' },
      });

      try {
        const result = await service.inviteMember('owner-id', 'family-1', {
          email: 'convidado@email.com',
          role: FamilyMemberRole.ADMIN,
        });

        expect(result.status).toBe(FamilyInvitationStatus.PENDING);
        const logs = errorSpy.mock.calls.flat().map(String).join('\n');
        expect(logs).toContain('c***@email.com');
        expect(logs).not.toContain('convidado@email.com');
      } finally {
        errorSpy.mockRestore();
      }
    });
  });

  describe('invitation acceptance, decline and cancellation', () => {
    it('should accept PENDING invitation and create FamilyMember and Person atomically', async () => {
      prisma.familyInvitation.findUnique.mockResolvedValueOnce({
        id: 'inv-1',
        familyId: 'family-1',
        invitedUserId: 'user-2',
        role: FamilyMemberRole.MEMBER,
        status: FamilyInvitationStatus.PENDING,
        invitedUser: { id: 'user-2', name: 'Ana', avatarUrl: null },
      });
      prisma.familyMember.findUnique.mockResolvedValueOnce(null);
      prisma.person.findFirst.mockResolvedValueOnce(null);

      const result = await service.acceptInvitation('user-2', 'inv-1');

      expect(result.message).toContain('aceito');
      expect(prisma.familyInvitation.update).toHaveBeenCalledWith({
        where: { id: 'inv-1' },
        data: { status: FamilyInvitationStatus.ACCEPTED, respondedAt: expect.any(Date) },
      });
      expect(prisma.familyMember.create).toHaveBeenCalledWith({
        data: { familyId: 'family-1', userId: 'user-2', role: FamilyMemberRole.MEMBER },
      });
      expect(prisma.person.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ familyId: 'family-1', userId: 'user-2', name: 'Ana' }),
        }),
      );
    });

    it('should decline PENDING invitation and reject cancelled/non-pending invitations', async () => {
      prisma.familyInvitation.findUnique.mockResolvedValueOnce({
        id: 'inv-1',
        invitedUserId: 'user-2',
        status: FamilyInvitationStatus.PENDING,
      });

      const declined = await service.declineInvitation('user-2', 'inv-1');
      expect(declined.message).toContain('recusado');
      expect(prisma.familyInvitation.update).toHaveBeenCalledWith({
        where: { id: 'inv-1' },
        data: { status: FamilyInvitationStatus.DECLINED, respondedAt: expect.any(Date) },
      });

      prisma.familyInvitation.findUnique.mockResolvedValueOnce({
        id: 'inv-2',
        invitedUserId: 'user-2',
        status: FamilyInvitationStatus.CANCELLED,
      });
      await expect(service.acceptInvitation('user-2', 'inv-2')).rejects.toThrow(BadRequestException);
    });

    it('should allow OWNER/ADMIN to cancel a PENDING invitation', async () => {
      prisma.familyMember.findUnique.mockResolvedValueOnce({ role: FamilyMemberRole.ADMIN });
      prisma.familyInvitation.findUnique.mockResolvedValueOnce({
        id: 'inv-1',
        familyId: 'family-1',
        status: FamilyInvitationStatus.PENDING,
      });

      const res = await service.cancelInvitation('admin-id', 'family-1', 'inv-1');
      expect(res.message).toContain('cancelado');
      expect(prisma.familyInvitation.update).toHaveBeenCalledWith({
        where: { id: 'inv-1' },
        data: { status: FamilyInvitationStatus.CANCELLED, respondedAt: expect.any(Date) },
      });
    });
  });

  describe('leaveFamily, transferOwnership and deleteFamily', () => {
    it('should allow non-OWNER member to leave family and unlink Person.userId', async () => {
      prisma.familyMember.findUnique.mockResolvedValueOnce({
        familyId: 'family-1',
        userId: 'member-id',
        role: FamilyMemberRole.MEMBER,
      });

      const res = await service.leaveFamily('member-id', 'family-1');

      expect(res.message).toContain('saiu');
      expect(prisma.familyMember.delete).toHaveBeenCalledWith({
        where: { familyId_userId: { familyId: 'family-1', userId: 'member-id' } },
      });
      expect(prisma.person.updateMany).toHaveBeenCalledWith({
        where: { familyId: 'family-1', userId: 'member-id' },
        data: { userId: null },
      });
    });

    it('should reject leaveFamily when requester is OWNER', async () => {
      prisma.familyMember.findUnique.mockResolvedValueOnce({
        familyId: 'family-1',
        userId: 'owner-id',
        role: FamilyMemberRole.OWNER,
      });

      await expect(service.leaveFamily('owner-id', 'family-1')).rejects.toThrow(BadRequestException);
    });

    it('should allow OWNER to transfer ownership to another active member', async () => {
      prisma.familyMember.findUnique
        .mockResolvedValueOnce({ familyId: 'family-1', userId: 'owner-id', role: FamilyMemberRole.OWNER })
        .mockResolvedValueOnce({ familyId: 'family-1', userId: 'member-2', role: FamilyMemberRole.MEMBER });

      const res = await service.transferOwnership('owner-id', 'family-1', 'member-2');

      expect(res.message).toContain('Titularidade');
      expect(prisma.family.update).toHaveBeenCalledWith({
        where: { id: 'family-1' },
        data: { ownerId: 'member-2' },
      });
      expect(prisma.familyMember.update).toHaveBeenCalledWith({
        where: { familyId_userId: { familyId: 'family-1', userId: 'member-2' } },
        data: { role: FamilyMemberRole.OWNER },
      });
      expect(prisma.familyMember.update).toHaveBeenCalledWith({
        where: { familyId_userId: { familyId: 'family-1', userId: 'owner-id' } },
        data: { role: FamilyMemberRole.ADMIN },
      });
    });

    it('should reject deleteFamily with BadRequestException on wrong password, ConflictException when other members exist, and allow solo OWNER delete', async () => {
      const passwordHash = await bcrypt.hash('OwnerPass@123', 10);

      prisma.familyMember.findUnique.mockResolvedValueOnce({ role: FamilyMemberRole.OWNER });
      prisma.user.findUnique.mockResolvedValueOnce({ passwordHash, anonymizedAt: null });

      await expect(
        service.deleteFamily('owner-id', 'family-1', {
          password: 'WrongPassword@123',
          confirmationText: 'EXCLUIR',
        }),
      ).rejects.toThrow(BadRequestException);

      prisma.familyMember.findUnique.mockResolvedValueOnce({ role: FamilyMemberRole.OWNER });
      prisma.user.findUnique.mockResolvedValueOnce({ passwordHash, anonymizedAt: null });
      prisma.family.findUnique.mockResolvedValueOnce({
        id: 'family-1',
        members: [{ userId: 'owner-id' }, { userId: 'member-2' }],
      });

      await expect(
        service.deleteFamily('owner-id', 'family-1', {
          password: 'OwnerPass@123',
          confirmationText: 'EXCLUIR',
        }),
      ).rejects.toThrow(ConflictException);

      prisma.familyMember.findUnique.mockResolvedValueOnce({ role: FamilyMemberRole.OWNER });
      prisma.user.findUnique.mockResolvedValueOnce({ passwordHash, anonymizedAt: null });
      prisma.family.findUnique.mockResolvedValueOnce({
        id: 'family-1',
        members: [{ userId: 'owner-id' }],
      });

      const deleted = await service.deleteFamily('owner-id', 'family-1', {
        password: 'OwnerPass@123',
        confirmationText: 'EXCLUIR',
      });
      expect(deleted.message).toContain('excluído');
      expect(prisma.transaction.deleteMany).toHaveBeenCalledWith({ where: { familyId: 'family-1' } });
      expect(prisma.family.delete).toHaveBeenCalledWith({ where: { id: 'family-1' } });
    });
  });

  describe('updateMemberRole', () => {
    it('should allow OWNER to update a member role between ADMIN, MEMBER and VIEWER', async () => {
      prisma.familyMember.findUnique
        .mockResolvedValueOnce({ role: FamilyMemberRole.OWNER, userId: 'owner-id' })
        .mockResolvedValueOnce({ role: FamilyMemberRole.MEMBER, userId: 'member-id' });
      prisma.familyMember.update.mockResolvedValueOnce({
        id: 'fm-1',
        role: FamilyMemberRole.VIEWER,
        user: { id: 'member-id', name: 'Ana', email: 'ana@email.com', avatarUrl: null },
      });

      const updated = await service.updateMemberRole('owner-id', 'family-1', 'member-id', {
        role: FamilyMemberRole.VIEWER,
      });

      expect(updated.role).toBe(FamilyMemberRole.VIEWER);
      expect(prisma.familyMember.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { familyId_userId: { familyId: 'family-1', userId: 'member-id' } },
          data: { role: FamilyMemberRole.VIEWER },
        }),
      );
    });

    it('should block assigning OWNER role or modifying OWNER/ADMIN without OWNER privilege', async () => {
      prisma.familyMember.findUnique.mockResolvedValueOnce({ role: FamilyMemberRole.OWNER });
      await expect(
        service.updateMemberRole('owner-id', 'family-1', 'member-id', {
          role: FamilyMemberRole.OWNER,
        }),
      ).rejects.toThrow(BadRequestException);

      prisma.familyMember.findUnique
        .mockResolvedValueOnce({ role: FamilyMemberRole.ADMIN, userId: 'admin-1' })
        .mockResolvedValueOnce({ role: FamilyMemberRole.MEMBER, userId: 'member-1' });
      await expect(
        service.updateMemberRole('admin-1', 'family-1', 'member-1', {
          role: FamilyMemberRole.ADMIN,
        }),
      ).rejects.toThrow(ForbiddenException);

      prisma.familyMember.findUnique
        .mockResolvedValueOnce({ role: FamilyMemberRole.ADMIN, userId: 'admin-1' })
        .mockResolvedValueOnce({ role: FamilyMemberRole.OWNER, userId: 'owner-1' });
      await expect(
        service.updateMemberRole('admin-1', 'family-1', 'owner-1', {
          role: FamilyMemberRole.MEMBER,
        }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('removeMember', () => {
    it('should throw ForbiddenException if requester is not OWNER or ADMIN', async () => {
      prisma.familyMember.findUnique.mockResolvedValueOnce({
        role: FamilyMemberRole.MEMBER,
      });

      await expect(
        service.removeMember('member-id', 'family-1', 'target-id'),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should throw NotFoundException if target member is not found in family', async () => {
      prisma.familyMember.findUnique
        .mockResolvedValueOnce({ role: FamilyMemberRole.ADMIN, userId: 'admin-id' })
        .mockResolvedValueOnce(null);

      await expect(
        service.removeMember('admin-id', 'family-1', 'nonexistent-id'),
      ).rejects.toThrow(NotFoundException);
    });

    it('should throw BadRequestException if target member is OWNER', async () => {
      prisma.familyMember.findUnique
        .mockResolvedValueOnce({ role: FamilyMemberRole.ADMIN, userId: 'admin-id' })
        .mockResolvedValueOnce({ role: FamilyMemberRole.OWNER, userId: 'owner-id' });

      await expect(
        service.removeMember('admin-id', 'family-1', 'owner-id'),
      ).rejects.toThrow(BadRequestException);
    });

    it('should throw ForbiddenException if requester is ADMIN attempting to remove another ADMIN', async () => {
      prisma.familyMember.findUnique
        .mockResolvedValueOnce({ role: FamilyMemberRole.ADMIN, userId: 'admin-1' })
        .mockResolvedValueOnce({ role: FamilyMemberRole.ADMIN, userId: 'admin-2' });

      await expect(
        service.removeMember('admin-1', 'family-1', 'admin-2'),
      ).rejects.toThrow(
        new ForbiddenException('Apenas o proprietário da família pode remover outros administradores'),
      );
    });

    it('should allow OWNER to remove an ADMIN', async () => {
      prisma.familyMember.findUnique
        .mockResolvedValueOnce({ role: FamilyMemberRole.OWNER, userId: 'owner-id' })
        .mockResolvedValueOnce({ role: FamilyMemberRole.ADMIN, userId: 'admin-id' });
      prisma.familyMember.delete.mockResolvedValueOnce({} as any);

      const result = await service.removeMember('owner-id', 'family-1', 'admin-id');
      expect(result.message).toContain('sucesso');
      expect(prisma.familyMember.delete).toHaveBeenCalledWith({
        where: { familyId_userId: { familyId: 'family-1', userId: 'admin-id' } },
      });
    });

    it('should allow an ADMIN to remove a regular MEMBER', async () => {
      prisma.familyMember.findUnique
        .mockResolvedValueOnce({ role: FamilyMemberRole.ADMIN, userId: 'admin-id' })
        .mockResolvedValueOnce({ role: FamilyMemberRole.MEMBER, userId: 'member-id' });
      prisma.familyMember.delete.mockResolvedValueOnce({} as any);

      const result = await service.removeMember('admin-id', 'family-1', 'member-id');
      expect(result.message).toContain('sucesso');
      expect(prisma.familyMember.delete).toHaveBeenCalledWith({
        where: { familyId_userId: { familyId: 'family-1', userId: 'member-id' } },
      });
    });
  });

  describe('createPerson', () => {
    it('should successfully create a non-login person in the family', async () => {
      prisma.familyMember.findUnique.mockResolvedValueOnce({
        role: FamilyMemberRole.OWNER,
      });
      prisma.person.create.mockResolvedValueOnce({
        id: 'person-1',
        familyId: 'family-1',
        name: 'Filho Pedro',
        color: '#3b82f6',
      });

      const result = await service.createPerson('owner-id', 'family-1', {
        name: 'Filho Pedro',
        color: '#3b82f6',
      });

      expect(result.id).toBe('person-1');
      expect(prisma.person.create).toHaveBeenCalledWith({
        data: {
          familyId: 'family-1',
          name: 'Filho Pedro',
          color: '#3b82f6',
          avatarUrl: undefined,
        },
      });
    });

    it('should throw BadRequestException if name is empty', async () => {
      prisma.familyMember.findUnique.mockResolvedValueOnce({
        role: FamilyMemberRole.ADMIN,
      });

      await expect(
        service.createPerson('admin-id', 'family-1', {
          name: '   ',
        }),
      ).rejects.toThrow();
    });

    it('should throw ForbiddenException if requester is VIEWER', async () => {
      prisma.familyMember.findUnique.mockResolvedValueOnce({
        role: FamilyMemberRole.VIEWER,
      });

      await expect(
        service.createPerson('viewer-id', 'family-1', {
          name: 'Sobrinho',
        }),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('getFamilyPeople', () => {
    it('should list all family people and sync missing login members', async () => {
      prisma.familyMember.findUnique.mockResolvedValueOnce({
        role: FamilyMemberRole.MEMBER,
      });
      prisma.familyMember.findMany.mockResolvedValueOnce([
        { userId: 'user-1', role: FamilyMemberRole.OWNER, user: { name: 'Pai' } },
        { userId: 'user-2', role: FamilyMemberRole.MEMBER, user: { name: 'Mãe' } },
      ]);
      prisma.person.findMany
        .mockResolvedValueOnce([
          { id: 'person-1', userId: 'user-1', name: 'Pai', color: '#10b981' },
        ])
        .mockResolvedValueOnce([
          { id: 'person-1', userId: 'user-1', name: 'Pai', color: '#10b981' },
          { id: 'person-2', userId: 'user-2', name: 'Mãe', color: '#3b82f6' },
          { id: 'person-3', userId: null, name: 'Filho Pedro', color: '#8b5cf6' },
        ]);

      const result = await service.getFamilyPeople('user-1', 'family-1');

      expect(result).toHaveLength(3);
      expect(prisma.person.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ name: 'Mãe', userId: 'user-2' }),
        }),
      );
    });
  });

  describe('removePerson', () => {
    it('should throw BadRequestException if person is linked to a user account', async () => {
      prisma.familyMember.findUnique.mockResolvedValueOnce({
        role: FamilyMemberRole.OWNER,
      });
      prisma.person.findUnique.mockResolvedValueOnce({
        id: 'person-1',
        familyId: 'family-1',
        userId: 'user-1',
        name: 'Carlos',
      });

      await expect(
        service.removePerson('owner-id', 'family-1', 'person-1'),
      ).rejects.toThrow();
    });

    it('should successfully soft delete a non-login person while preserving transaction bindings', async () => {
      prisma.familyMember.findUnique.mockResolvedValueOnce({
        role: FamilyMemberRole.OWNER,
      });
      prisma.person.findUnique.mockResolvedValueOnce({
        id: 'person-child',
        familyId: 'family-1',
        userId: null,
        name: 'Pedro',
        deletedAt: null,
      });
      prisma.person.update.mockResolvedValueOnce({ id: 'person-child' });

      const result = await service.removePerson('owner-id', 'family-1', 'person-child');

      expect(result.message).toContain('sucesso');
      expect(prisma.transaction.updateMany).not.toHaveBeenCalled();
      expect(prisma.person.delete).not.toHaveBeenCalled();
      expect(prisma.person.update).toHaveBeenCalledWith({
        where: { id: 'person-child' },
        data: { deletedAt: expect.any(Date) },
      });
    });

    it('should throw NotFoundException if person is already deleted', async () => {
      prisma.familyMember.findUnique.mockResolvedValueOnce({
        role: FamilyMemberRole.OWNER,
      });
      prisma.person.findUnique.mockResolvedValueOnce({
        id: 'person-child',
        familyId: 'family-1',
        userId: null,
        name: 'Pedro',
        deletedAt: new Date(),
      });

      await expect(
        service.removePerson('owner-id', 'family-1', 'person-child'),
      ).rejects.toThrow(NotFoundException);
    });
  });
});
