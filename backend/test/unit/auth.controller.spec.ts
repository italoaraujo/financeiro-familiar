import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import { AuthController } from '../../src/modules/auth/auth.controller';
import {
  INVALID_RESET_TOKEN_MESSAGE,
  NEUTRAL_RESET_REQUEST_MESSAGE,
  PASSWORD_RESET_SUCCESS_MESSAGE,
} from '../../src/modules/auth/password-reset.service';

describe('AuthController (PWD-01, PWD-04, PWD-07, PWD-09)', () => {
  let authService: any;
  let blacklistService: any;
  let passwordResetService: any;
  let controller: AuthController;

  beforeEach(() => {
    authService = {
      isRegistrationEnabled: jest.fn().mockReturnValue(true),
    };
    blacklistService = {
      add: jest.fn(),
    };
    passwordResetService = {
      isEnabled: jest.fn().mockReturnValue(true),
      requestPasswordReset: jest.fn().mockResolvedValue({ message: NEUTRAL_RESET_REQUEST_MESSAGE }),
      validateResetToken: jest.fn().mockResolvedValue({ valid: true }),
      resetPassword: jest.fn().mockResolvedValue({ message: PASSWORD_RESET_SUCCESS_MESSAGE }),
    };

    controller = new AuthController(authService, blacklistService, passwordResetService);
  });

  describe('getStatus', () => {
    it('returns registrationEnabled and passwordResetEnabled from services', async () => {
      await expect(controller.getStatus()).resolves.toEqual({
        registrationEnabled: true,
        passwordResetEnabled: true,
      });

      passwordResetService.isEnabled.mockReturnValue(false);
      await expect(controller.getStatus()).resolves.toEqual({
        registrationEnabled: true,
        passwordResetEnabled: false,
      });
    });

    it('returns passwordResetEnabled: false when optional PasswordResetService is omitted', async () => {
      const legacyController = new AuthController(authService, blacklistService);
      await expect(legacyController.getStatus()).resolves.toEqual({
        registrationEnabled: true,
        passwordResetEnabled: false,
      });
    });
  });

  describe('forgotPassword', () => {
    it('delegates email and client IP (preferring x-forwarded-for) to service', async () => {
      const result = await controller.forgotPassword(
        { email: 'maria@example.com' },
        {
          headers: { 'x-forwarded-for': '203.0.113.10, 10.0.0.1' },
          ip: '127.0.0.1',
        },
      );

      expect(result).toEqual({ message: NEUTRAL_RESET_REQUEST_MESSAGE });
      expect(passwordResetService.requestPasswordReset).toHaveBeenCalledWith(
        'maria@example.com',
        '203.0.113.10',
      );
    });

    it('propagates 503 ServiceUnavailableException when feature is disabled', async () => {
      passwordResetService.requestPasswordReset.mockRejectedValue(
        new ServiceUnavailableException('disabled'),
      );

      await expect(
        controller.forgotPassword({ email: 'maria@example.com' }, { ip: '127.0.0.1' }),
      ).rejects.toThrow(ServiceUnavailableException);
    });

    it('throws 503 when optional PasswordResetService is not injected', async () => {
      const legacyController = new AuthController(authService, blacklistService);
      await expect(
        legacyController.forgotPassword({ email: 'maria@example.com' }, { ip: '127.0.0.1' }),
      ).rejects.toThrow(ServiceUnavailableException);
    });
  });

  describe('validateResetToken', () => {
    it('returns { valid } from service', async () => {
      await expect(controller.validateResetToken({ token: 'abc' })).resolves.toEqual({
        valid: true,
      });
      expect(passwordResetService.validateResetToken).toHaveBeenCalledWith('abc');
    });

    it('propagates 503 when feature is disabled', async () => {
      passwordResetService.validateResetToken.mockRejectedValue(
        new ServiceUnavailableException('disabled'),
      );

      await expect(controller.validateResetToken({ token: 'abc' })).rejects.toThrow(
        ServiceUnavailableException,
      );
    });
  });

  describe('resetPassword', () => {
    it('returns success message on valid reset', async () => {
      await expect(
        controller.resetPassword({ token: 'abc', newPassword: 'UltraStrong!Pass99' }),
      ).resolves.toEqual({ message: PASSWORD_RESET_SUCCESS_MESSAGE });
      expect(passwordResetService.resetPassword).toHaveBeenCalledWith(
        'abc',
        'UltraStrong!Pass99',
      );
    });

    it('propagates 400 BadRequestException and 503 ServiceUnavailableException', async () => {
      passwordResetService.resetPassword.mockRejectedValueOnce(
        new BadRequestException(INVALID_RESET_TOKEN_MESSAGE),
      );
      await expect(
        controller.resetPassword({ token: 'bad', newPassword: 'UltraStrong!Pass99' }),
      ).rejects.toThrow(BadRequestException);

      passwordResetService.resetPassword.mockRejectedValueOnce(
        new ServiceUnavailableException('disabled'),
      );
      await expect(
        controller.resetPassword({ token: 'abc', newPassword: 'UltraStrong!Pass99' }),
      ).rejects.toThrow(ServiceUnavailableException);
    });
  });
});
