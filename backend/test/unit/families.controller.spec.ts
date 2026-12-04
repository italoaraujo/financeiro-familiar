import 'reflect-metadata';
import { PATH_METADATA } from '@nestjs/common/constants';
import { Test, TestingModule } from '@nestjs/testing';
import { FamiliesController } from '../../src/modules/families/families.controller';
import { FamiliesService } from '../../src/modules/families/families.service';
import { FamilyMemberRole } from '@prisma/client';

describe('FamiliesController (LGPD Routes)', () => {
  let controller: FamiliesController;
  let familiesService: any;

  beforeEach(async () => {
    familiesService = {
      listPendingInvitations: jest.fn().mockResolvedValue([{ id: 'inv-1' }]),
      acceptInvitation: jest.fn().mockResolvedValue({ message: 'Convite aceito com sucesso' }),
      declineInvitation: jest.fn().mockResolvedValue({ message: 'Convite recusado com sucesso' }),
      inviteMember: jest.fn().mockResolvedValue({ id: 'inv-1', status: 'PENDING' }),
      listFamilyInvitations: jest.fn().mockResolvedValue([{ id: 'inv-1' }]),
      cancelInvitation: jest.fn().mockResolvedValue({ message: 'Convite cancelado com sucesso' }),
      leaveFamily: jest.fn().mockResolvedValue({ message: 'Você saiu do grupo familiar com sucesso' }),
      transferOwnership: jest.fn().mockResolvedValue({ message: 'Titularidade do grupo familiar transferida com sucesso' }),
      deleteFamily: jest.fn().mockResolvedValue({ message: 'Grupo familiar excluído com sucesso' }),
      updateMemberRole: jest.fn().mockResolvedValue({ id: 'fm-1', role: FamilyMemberRole.VIEWER }),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [FamiliesController],
      providers: [{ provide: FamiliesService, useValue: familiesService }],
    }).compile();

    controller = module.get<FamiliesController>(FamiliesController);
  });

  it('deve declarar rotas de convites pendentes do usuário antes de :id no controller', () => {
    const methodNames = Object.getOwnPropertyNames(FamiliesController.prototype);
    const pendingIdx = methodNames.indexOf('listPendingInvitations');
    const getFamilyIdx = methodNames.indexOf('getFamily');
    expect(pendingIdx).toBeGreaterThan(-1);
    expect(getFamilyIdx).toBeGreaterThan(-1);
    expect(pendingIdx).toBeLessThan(getFamilyIdx);

    const pathMeta = Reflect.getMetadata(PATH_METADATA, FamiliesController.prototype.listPendingInvitations);
    expect(pathMeta).toBe('invitations/pending');
  });

  it('GET /families/invitations/pending deve listar convites pendentes do usuário', async () => {
    const res = await controller.listPendingInvitations('user-1');
    expect(familiesService.listPendingInvitations).toHaveBeenCalledWith('user-1');
    expect(res).toEqual([{ id: 'inv-1' }]);
  });

  it('POST /families/invitations/:invitationId/accept deve aceitar convite', async () => {
    const res = await controller.acceptInvitation('user-1', 'inv-1');
    expect(familiesService.acceptInvitation).toHaveBeenCalledWith('user-1', 'inv-1');
    expect(res.message).toContain('aceito');
  });

  it('POST /families/invitations/:invitationId/decline deve recusar convite', async () => {
    const res = await controller.declineInvitation('user-1', 'inv-1');
    expect(familiesService.declineInvitation).toHaveBeenCalledWith('user-1', 'inv-1');
    expect(res.message).toContain('recusado');
  });

  it('POST /families/:id/invitations deve criar convite pendente', async () => {
    const dto = { email: 'novo@email.com', role: FamilyMemberRole.MEMBER };
    const res = await controller.inviteMember('owner-1', 'fam-1', dto);
    expect(familiesService.inviteMember).toHaveBeenCalledWith('owner-1', 'fam-1', dto);
    expect(res.status).toBe('PENDING');
  });

  it('GET e DELETE /families/:id/invitations devem listar e cancelar convites', async () => {
    const list = await controller.listFamilyInvitations('owner-1', 'fam-1');
    expect(familiesService.listFamilyInvitations).toHaveBeenCalledWith('owner-1', 'fam-1');
    expect(list).toHaveLength(1);

    const cancel = await controller.cancelInvitation('owner-1', 'fam-1', 'inv-1');
    expect(familiesService.cancelInvitation).toHaveBeenCalledWith('owner-1', 'fam-1', 'inv-1');
    expect(cancel.message).toContain('cancelado');
  });

  it('POST /families/:id/leave deve permitir saída voluntária', async () => {
    const res = await controller.leaveFamily('member-1', 'fam-1');
    expect(familiesService.leaveFamily).toHaveBeenCalledWith('member-1', 'fam-1');
    expect(res.message).toContain('saiu');
  });

  it('PATCH /families/:id/transfer-ownership e DELETE /families/:id devem delegar corretamente', async () => {
    const transfer = await controller.transferOwnership('owner-1', 'fam-1', { newOwnerUserId: 'member-2' });
    expect(familiesService.transferOwnership).toHaveBeenCalledWith('owner-1', 'fam-1', 'member-2');
    expect(transfer.message).toContain('Titularidade');

    const deleteDto = { password: 'OwnerPass@123', confirmationText: 'EXCLUIR' };
    const deleted = await controller.deleteFamily('owner-1', 'fam-1', deleteDto);
    expect(familiesService.deleteFamily).toHaveBeenCalledWith('owner-1', 'fam-1', deleteDto);
    expect(deleted.message).toContain('excluído');
  });

  it('PATCH /families/:id/members/:memberId deve atualizar papel do membro', async () => {
    const res = await controller.updateMemberRole('owner-1', 'fam-1', 'member-2', {
      role: FamilyMemberRole.VIEWER,
    });
    expect(familiesService.updateMemberRole).toHaveBeenCalledWith('owner-1', 'fam-1', 'member-2', {
      role: FamilyMemberRole.VIEWER,
    });
    expect(res.role).toBe(FamilyMemberRole.VIEWER);
  });
});
