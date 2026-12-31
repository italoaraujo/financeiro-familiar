import { Test, TestingModule } from '@nestjs/testing';
import { AuthService } from '../../src/modules/auth/auth.service';
import { UsersService } from '../../src/modules/users/users.service';
import { JwtService } from '@nestjs/jwt';
import { ConflictException, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import * as bcrypt from 'bcrypt';

describe('AuthService', () => {
  let authService: AuthService;
  let usersService: jest.Mocked<UsersService>;
  let jwtService: jest.Mocked<JwtService>;
  const originalEnv = process.env.DISABLE_REGISTRATION;

  afterEach(() => {
    if (originalEnv !== undefined) {
      process.env.DISABLE_REGISTRATION = originalEnv;
    } else {
      delete process.env.DISABLE_REGISTRATION;
    }
  });

  beforeEach(async () => {
    delete process.env.DISABLE_REGISTRATION;
    const mockUsersService = {
      findByEmail: jest.fn(),
      create: jest.fn(),
      findById: jest.fn(),
    };

    const mockJwtService = {
      sign: jest.fn().mockReturnValue('mocked-jwt-token'),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: UsersService, useValue: mockUsersService },
        { provide: JwtService, useValue: mockJwtService },
      ],
    }).compile();

    authService = module.get<AuthService>(AuthService);
    usersService = module.get(UsersService);
    jwtService = module.get(JwtService);
  });

  describe('register', () => {
    it('should successfully register a new user and return access token', async () => {
      const privacyAcceptedAt = new Date('2026-12-04T12:00:00.000Z');
      usersService.findByEmail.mockResolvedValue(null);
      usersService.create.mockResolvedValue({
        id: 'user-uuid-1',
        name: 'Maria Silva',
        email: 'maria@email.com',
        passwordHash: 'hashedpassword',
        avatarUrl: null,
        privacyAcceptedAt,
        anonymizedAt: null,
        tokenVersion: 0,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const result = await authService.register({
        name: 'Maria Silva',
        email: 'maria@email.com',
        password: 'password123',
        acceptedPrivacyPolicy: true,
      });

      expect(result.user.name).toBe('Maria Silva');
      expect(result.user.email).toBe('maria@email.com');
      expect(result.user.privacyAcceptedAt).toEqual(privacyAcceptedAt);
      expect(result.accessToken).toBe('mocked-jwt-token');
      expect(jwtService.sign).toHaveBeenCalledWith({
        sub: 'user-uuid-1',
        email: 'maria@email.com',
        tokenVersion: 0,
      });
      expect(usersService.create).toHaveBeenCalledWith(
        expect.objectContaining({
          name: 'Maria Silva',
          email: 'maria@email.com',
          privacyAcceptedAt: expect.any(Date),
        }),
      );
    });

    it('should throw ConflictException if email is already in use', async () => {
      usersService.findByEmail.mockResolvedValue({
        id: 'existing-id',
        name: 'Existing',
        email: 'maria@email.com',
      } as any);

      await expect(
        authService.register({
          name: 'Maria Silva',
          email: 'maria@email.com',
          password: 'password123',
          acceptedPrivacyPolicy: true,
        }),
      ).rejects.toThrow(ConflictException);
    });

    it('should throw ForbiddenException when DISABLE_REGISTRATION is true', async () => {
      process.env.DISABLE_REGISTRATION = 'true';

      await expect(
        authService.register({
          name: 'Maria Silva',
          email: 'maria@email.com',
          password: 'password123',
          acceptedPrivacyPolicy: true,
        }),
      ).rejects.toThrow(
        new ForbiddenException('O cadastro de novos usuários está desativado pelo administrador'),
      );
      expect(usersService.create).not.toHaveBeenCalled();
    });

    it('should throw ForbiddenException when DISABLE_REGISTRATION has spaces or truthy variations', async () => {
      process.env.DISABLE_REGISTRATION = '  True ';

      await expect(
        authService.register({
          name: 'Maria Silva',
          email: 'maria@email.com',
          password: 'password123',
          acceptedPrivacyPolicy: true,
        }),
      ).rejects.toThrow(ForbiddenException);

      process.env.DISABLE_REGISTRATION = '1';
      await expect(
        authService.register({
          name: 'Maria Silva',
          email: 'maria@email.com',
          password: 'password123',
          acceptedPrivacyPolicy: true,
        }),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('isRegistrationEnabled', () => {
    it('should return true by default or when set to false', () => {
      delete process.env.DISABLE_REGISTRATION;
      expect(authService.isRegistrationEnabled()).toBe(true);

      process.env.DISABLE_REGISTRATION = 'false';
      expect(authService.isRegistrationEnabled()).toBe(true);
    });

    it('should return false when DISABLE_REGISTRATION is true, 1 or yes', () => {
      process.env.DISABLE_REGISTRATION = 'true';
      expect(authService.isRegistrationEnabled()).toBe(false);

      process.env.DISABLE_REGISTRATION = '1';
      expect(authService.isRegistrationEnabled()).toBe(false);

      process.env.DISABLE_REGISTRATION = 'YES';
      expect(authService.isRegistrationEnabled()).toBe(false);
    });
  });

  describe('login', () => {
    it('should successfully authenticate user with valid credentials', async () => {
      const hashedPassword = await bcrypt.hash('password123', 10);
      usersService.findByEmail.mockResolvedValue({
        id: 'user-uuid-1',
        name: 'Maria Silva',
        email: 'maria@email.com',
        passwordHash: hashedPassword,
        avatarUrl: null,
        tokenVersion: 3,
        memberships: [],
      } as any);

      const result = await authService.login({
        email: 'maria@email.com',
        password: 'password123',
      });

      expect(result.accessToken).toBe('mocked-jwt-token');
      expect(result.user.email).toBe('maria@email.com');
      expect(jwtService.sign).toHaveBeenCalledWith({
        sub: 'user-uuid-1',
        email: 'maria@email.com',
        tokenVersion: 3,
      });
    });

    it('should throw UnauthorizedException for non-existent user', async () => {
      usersService.findByEmail.mockResolvedValue(null);

      await expect(
        authService.login({
          email: 'notfound@email.com',
          password: 'password123',
        }),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('should throw UnauthorizedException for incorrect password', async () => {
      const hashedPassword = await bcrypt.hash('correctpassword', 10);
      usersService.findByEmail.mockResolvedValue({
        id: 'user-uuid-1',
        name: 'Maria Silva',
        email: 'maria@email.com',
        passwordHash: hashedPassword,
      } as any);

      await expect(
        authService.login({
          email: 'maria@email.com',
          password: 'wrongpassword',
        }),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('should throw UnauthorizedException when user account is anonymized', async () => {
      const hashedPassword = await bcrypt.hash('password123', 10);
      usersService.findByEmail.mockResolvedValue({
        id: 'user-uuid-1',
        name: 'Usuário excluído',
        email: 'deleted_user-uuid-1@anonymized.local',
        passwordHash: hashedPassword,
        anonymizedAt: new Date(),
      } as any);

      await expect(
        authService.login({
          email: 'deleted_user-uuid-1@anonymized.local',
          password: 'password123',
        }),
      ).rejects.toThrow(UnauthorizedException);
    });
  });

  describe('getPrivacyInfo', () => {
    it('should return privacy controller metadata and retention defaults', () => {
      delete process.env.LGPD_CONTROLLER_NAME;
      delete process.env.LGPD_DPO_NAME;
      delete process.env.LGPD_DPO_EMAIL;
      delete process.env.LGPD_AUDIT_RETENTION_DAYS;
      delete process.env.LGPD_SOFT_DELETE_RETENTION_DAYS;

      expect(authService.getPrivacyInfo()).toEqual({
        controllerName: 'Administrador da Instância',
        dpoName: 'Responsável pela Instância',
        dpoEmail: null,
        auditRetentionDays: 180,
        softDeleteRetentionDays: 90,
      });
    });

    it('should read custom controller/DPO metadata and retention days from env', () => {
      process.env.LGPD_CONTROLLER_NAME = 'Família Silva';
      process.env.LGPD_DPO_NAME = 'João Silva';
      process.env.LGPD_DPO_EMAIL = 'privacidade@exemplo.com';
      process.env.LGPD_AUDIT_RETENTION_DAYS = '365';
      process.env.LGPD_SOFT_DELETE_RETENTION_DAYS = '60';

      expect(authService.getPrivacyInfo()).toEqual({
        controllerName: 'Família Silva',
        dpoName: 'João Silva',
        dpoEmail: 'privacidade@exemplo.com',
        auditRetentionDays: 365,
        softDeleteRetentionDays: 60,
      });

      delete process.env.LGPD_CONTROLLER_NAME;
      delete process.env.LGPD_DPO_NAME;
      delete process.env.LGPD_DPO_EMAIL;
      delete process.env.LGPD_AUDIT_RETENTION_DAYS;
      delete process.env.LGPD_SOFT_DELETE_RETENTION_DAYS;
    });
  });
});
