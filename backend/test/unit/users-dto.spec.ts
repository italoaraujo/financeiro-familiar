import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { UpdateProfileDto } from '../../src/modules/users/dto/update-profile.dto';
import { ChangePasswordDto } from '../../src/modules/users/dto/change-password.dto';
import { DeleteAccountDto } from '../../src/modules/users/dto/delete-account.dto';

describe('Users LGPD DTOs Validation', () => {
  describe('UpdateProfileDto', () => {
    it('deve aceitar payload válido com nome, e-mail, avatarUrl e currentPassword', async () => {
      const dto = plainToInstance(UpdateProfileDto, {
        name: 'Maria Souza',
        email: 'maria.souza@email.com',
        avatarUrl: 'https://example.com/avatar.png',
        currentPassword: 'CurrentPass@123',
      });

      const errors = await validate(dto);
      expect(errors).toHaveLength(0);
    });

    it('deve aceitar avatarUrl nulo e campos opcionais omitidos', async () => {
      const dto = plainToInstance(UpdateProfileDto, {
        name: 'Maria Souza',
        avatarUrl: null,
      });

      const errors = await validate(dto);
      expect(errors).toHaveLength(0);
    });

    it('deve rejeitar nome menor que 2 ou maior que 100 caracteres', async () => {
      const dtoShort = plainToInstance(UpdateProfileDto, { name: 'A' });
      expect((await validate(dtoShort)).some((e) => e.property === 'name')).toBe(true);

      const dtoLong = plainToInstance(UpdateProfileDto, { name: 'A'.repeat(101) });
      expect((await validate(dtoLong)).some((e) => e.property === 'name')).toBe(true);
    });

    it('deve rejeitar e-mail inválido ou acima de 150 caracteres', async () => {
      const dtoInvalid = plainToInstance(UpdateProfileDto, { email: 'invalido' });
      expect((await validate(dtoInvalid)).some((e) => e.property === 'email')).toBe(true);

      const dtoLong = plainToInstance(UpdateProfileDto, { email: `${'a'.repeat(145)}@email.com` });
      expect((await validate(dtoLong)).some((e) => e.property === 'email')).toBe(true);
    });
  });

  describe('ChangePasswordDto', () => {
    it('deve aceitar senha forte atendendo às regras de segurança', async () => {
      const dto = plainToInstance(ChangePasswordDto, {
        currentPassword: 'OldPassword@123',
        newPassword: 'NewStrongPass!987',
      });

      const errors = await validate(dto);
      expect(errors).toHaveLength(0);
    });

    it('deve rejeitar quando currentPassword estiver vazia', async () => {
      const dto = plainToInstance(ChangePasswordDto, {
        currentPassword: '',
        newPassword: 'NewStrongPass!987',
      });

      const errors = await validate(dto);
      expect(errors.some((e) => e.property === 'currentPassword')).toBe(true);
    });

    it('deve rejeitar newPassword fraca, com espaços ou na lista de senhas comuns', async () => {
      const weak = plainToInstance(ChangePasswordDto, {
        currentPassword: 'OldPassword@123',
        newPassword: 'weak',
      });
      expect((await validate(weak)).some((e) => e.property === 'newPassword')).toBe(true);

      const withSpaces = plainToInstance(ChangePasswordDto, {
        currentPassword: 'OldPassword@123',
        newPassword: 'New Strong@123',
      });
      expect((await validate(withSpaces)).some((e) => e.property === 'newPassword')).toBe(true);

      const common = plainToInstance(ChangePasswordDto, {
        currentPassword: 'OldPassword@123',
        newPassword: 'password123!',
      });
      expect((await validate(common)).some((e) => e.property === 'newPassword')).toBe(true);
    });
  });

  describe('DeleteAccountDto', () => {
    it('deve aceitar senha e confirmationText igual a EXCLUIR', async () => {
      const dto = plainToInstance(DeleteAccountDto, {
        password: 'MyPassword@123',
        confirmationText: 'EXCLUIR',
      });

      const errors = await validate(dto);
      expect(errors).toHaveLength(0);
    });

    it('deve rejeitar quando confirmationText não for exatamente EXCLUIR', async () => {
      const dto = plainToInstance(DeleteAccountDto, {
        password: 'MyPassword@123',
        confirmationText: 'excluir',
      });

      const errors = await validate(dto);
      const err = errors.find((e) => e.property === 'confirmationText');
      expect(err).toBeDefined();
      expect(err?.constraints?.equals).toBe('Digite EXCLUIR para confirmar o encerramento da conta');
    });

    it('deve rejeitar quando password estiver ausente', async () => {
      const dto = plainToInstance(DeleteAccountDto, {
        password: '',
        confirmationText: 'EXCLUIR',
      });

      const errors = await validate(dto);
      expect(errors.some((e) => e.property === 'password')).toBe(true);
    });
  });
});
