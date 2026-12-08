import { Test, TestingModule } from '@nestjs/testing';
import { UsersController } from '../../src/modules/users/users.controller';
import { UsersService } from '../../src/modules/users/users.service';
import { TokenBlacklistService } from '../../src/modules/auth/token-blacklist.service';

describe('UsersController', () => {
  let controller: UsersController;
  let usersService: any;
  let blacklistService: any;

  beforeEach(async () => {
    usersService = {
      getProfile: jest.fn().mockResolvedValue({ id: 'user-1', name: 'Maria', email: 'maria@email.com' }),
      updateProfile: jest.fn().mockResolvedValue({ id: 'user-1', name: 'Maria Atualizada', email: 'maria@email.com' }),
      changePassword: jest.fn().mockResolvedValue(undefined),
      exportUserData: jest.fn().mockResolvedValue({ formatVersion: '1.0', profile: { id: 'user-1' } }),
      anonymizeAndDeleteAccount: jest.fn().mockResolvedValue(undefined),
    };

    blacklistService = {
      add: jest.fn().mockResolvedValue(undefined),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [UsersController],
      providers: [
        { provide: UsersService, useValue: usersService },
        { provide: TokenBlacklistService, useValue: blacklistService },
      ],
    }).compile();

    controller = module.get<UsersController>(UsersController);
  });

  it('GET /users/me deve retornar perfil do usuário autenticado', async () => {
    const result = await controller.getProfile('user-1');

    expect(usersService.getProfile).toHaveBeenCalledWith('user-1');
    expect(result).toEqual({ id: 'user-1', name: 'Maria', email: 'maria@email.com' });
  });

  it('PATCH /users/me deve atualizar dados do perfil', async () => {
    const dto = { name: 'Maria Atualizada' };
    const result = await controller.updateProfile('user-1', dto);

    expect(usersService.updateProfile).toHaveBeenCalledWith('user-1', dto);
    expect(result.name).toBe('Maria Atualizada');
  });

  it('PATCH /users/me/password deve alterar a senha e revogar o token atual', async () => {
    const dto = { currentPassword: 'OldPassword@1', newPassword: 'NewStrongPassword@2' };
    const req = { headers: { authorization: 'Bearer jwt.token.value' } };

    const result = await controller.changePassword('user-1', dto, req);

    expect(usersService.changePassword).toHaveBeenCalledWith('user-1', dto);
    expect(blacklistService.add).toHaveBeenCalledWith('jwt.token.value');
    expect(result).toEqual({ message: 'Senha alterada com sucesso. Faça login novamente.' });
  });

  it('GET /users/me/export deve retornar o pacote JSON completo de portabilidade', async () => {
    const result = await controller.exportData('user-1');

    expect(usersService.exportUserData).toHaveBeenCalledWith('user-1');
    expect(result).toEqual({ formatVersion: '1.0', profile: { id: 'user-1' } });
  });

  it('DELETE /users/me deve anonimizar/excluir conta e revogar o token atual', async () => {
    const dto = { password: 'Password@123', confirmationText: 'EXCLUIR' };
    const req = { headers: { authorization: 'Bearer active.jwt.token' } };

    const result = await controller.deleteAccount('user-1', dto, req);

    expect(usersService.anonymizeAndDeleteAccount).toHaveBeenCalledWith('user-1', dto);
    expect(blacklistService.add).toHaveBeenCalledWith('active.jwt.token');
    expect(result).toEqual({
      message: 'Sua conta foi encerrada e seus dados pessoais foram eliminados/anonimizados com sucesso.',
    });
  });
});
