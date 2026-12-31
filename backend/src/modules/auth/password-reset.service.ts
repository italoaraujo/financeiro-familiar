import {
  BadRequestException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import * as crypto from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { MailService } from '../mail/mail.service';
import { evaluatePassword } from '../../common/utils/password-rules.util';
import { maskEmail } from '../../common/utils/sanitizer.util';

export const RESET_TOKEN_TTL_MINUTES = 30;
export const RESET_TOKEN_TTL_MS = RESET_TOKEN_TTL_MINUTES * 60 * 1000;
export const RESET_COOLDOWN_MS = 60 * 1000;
export const NEUTRAL_RESET_REQUEST_MESSAGE =
  'Se o e-mail informado estiver cadastrado, você receberá um link para redefinir sua senha em instantes.';
export const INVALID_RESET_TOKEN_MESSAGE =
  'Link de recuperação inválido ou expirado. Solicite um novo link.';
export const PASSWORD_RESET_SUCCESS_MESSAGE =
  'Senha redefinida com sucesso. Faça login com sua nova senha.';

function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

@Injectable()
export class PasswordResetService {
  private readonly logger = new Logger(PasswordResetService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly mailService: MailService,
  ) {}

  isEnabled(): boolean {
    return this.mailService.isEnabled();
  }

  resolveFrontendUrl(): string {
    const explicit = (process.env.FRONTEND_URL || '').trim();
    if (explicit) {
      return explicit.replace(/\/+$/, '');
    }

    const allowedOrigins = (process.env.ALLOWED_ORIGINS || '')
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean);
    if (allowedOrigins.length > 0) {
      return allowedOrigins[0].replace(/\/+$/, '');
    }

    return 'http://localhost:3000';
  }

  async requestPasswordReset(
    email: string,
    requestedIp?: string | null,
  ): Promise<{ message: string }> {
    this.assertEnabled();

    const normalizedEmail = email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({
      where: { email: normalizedEmail },
    });

    if (!user || user.anonymizedAt) {
      return { message: NEUTRAL_RESET_REQUEST_MESSAGE };
    }

    const now = new Date();
    const latestToken = await this.prisma.passwordResetToken.findFirst({
      where: { userId: user.id },
      orderBy: { createdAt: 'desc' },
    });

    if (latestToken && now.getTime() - latestToken.createdAt.getTime() < RESET_COOLDOWN_MS) {
      return { message: NEUTRAL_RESET_REQUEST_MESSAGE };
    }

    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = hashToken(rawToken);
    const expiresAt = new Date(now.getTime() + RESET_TOKEN_TTL_MS);
    const sanitizedIp = requestedIp ? requestedIp.trim().slice(0, 45) : null;

    const createdToken = await this.prisma.$transaction(async (tx) => {
      await tx.passwordResetToken.updateMany({
        where: { userId: user.id, usedAt: null },
        data: { usedAt: now },
      });

      return tx.passwordResetToken.create({
        data: {
          userId: user.id,
          tokenHash,
          expiresAt,
          requestedIp: sanitizedIp,
        },
      });
    });

    const resetUrl = `${this.resolveFrontendUrl()}/reset-password?token=${rawToken}`;

    try {
      await this.mailService.sendPasswordResetEmail({
        to: user.email,
        userName: user.name,
        resetUrl,
        expiresInMinutes: RESET_TOKEN_TTL_MINUTES,
        idempotencyKey: `password-reset/${createdToken.id}`,
      });
    } catch (err: any) {
      this.logger.error(
        `Falha ao enviar e-mail de recuperação para ${maskEmail(user.email)}: ${err?.message ?? 'unknown error'}`,
      );
    }

    return { message: NEUTRAL_RESET_REQUEST_MESSAGE };
  }

  async validateResetToken(token: string): Promise<{ valid: boolean }> {
    this.assertEnabled();

    const tokenHash = hashToken(token);
    const record = await this.prisma.passwordResetToken.findUnique({
      where: { tokenHash },
      include: { user: true },
    });

    const valid = Boolean(
      record &&
        record.usedAt === null &&
        record.expiresAt.getTime() > Date.now() &&
        record.user &&
        !record.user.anonymizedAt,
    );

    return { valid };
  }

  async resetPassword(token: string, newPassword: string): Promise<{ message: string }> {
    this.assertEnabled();

    const now = new Date();
    const tokenHash = hashToken(token);
    const record = await this.prisma.passwordResetToken.findUnique({
      where: { tokenHash },
      include: { user: true },
    });

    if (
      !record ||
      record.usedAt !== null ||
      record.expiresAt.getTime() <= now.getTime() ||
      !record.user ||
      record.user.anonymizedAt
    ) {
      throw new BadRequestException(INVALID_RESET_TOKEN_MESSAGE);
    }

    const evaluation = evaluatePassword(newPassword, {
      email: record.user.email,
      name: record.user.name,
    });
    if (!evaluation.isValid) {
      throw new BadRequestException(
        'A nova senha não atende à política de segurança ou coincide com seu nome/e-mail',
      );
    }

    const isSamePassword = await bcrypt.compare(newPassword, record.user.passwordHash);
    if (isSamePassword) {
      throw new BadRequestException('A nova senha deve ser diferente da senha atual');
    }

    const newPasswordHash = await bcrypt.hash(newPassword, 10);

    await this.prisma.$transaction(async (tx) => {
      const consumed = await tx.passwordResetToken.updateMany({
        where: {
          id: record.id,
          usedAt: null,
          expiresAt: { gt: now },
        },
        data: { usedAt: now },
      });

      if (consumed.count !== 1) {
        throw new BadRequestException(INVALID_RESET_TOKEN_MESSAGE);
      }

      await tx.passwordResetToken.updateMany({
        where: {
          userId: record.userId,
          id: { not: record.id },
          usedAt: null,
        },
        data: { usedAt: now },
      });

      await tx.user.update({
        where: { id: record.userId },
        data: {
          passwordHash: newPasswordHash,
          tokenVersion: { increment: 1 },
        },
      });
    });

    const loginUrl = `${this.resolveFrontendUrl()}/login`;
    try {
      await this.mailService.sendPasswordChangedEmail({
        to: record.user.email,
        userName: record.user.name,
        changedAt: now,
        loginUrl,
        idempotencyKey: `password-changed/${record.id}`,
      });
    } catch (err: any) {
      this.logger.error(
        `Falha ao enviar confirmação de troca de senha para ${maskEmail(record.user.email)}: ${err?.message ?? 'unknown error'}`,
      );
    }

    return { message: PASSWORD_RESET_SUCCESS_MESSAGE };
  }

  private assertEnabled(): void {
    if (!this.isEnabled()) {
      throw new ServiceUnavailableException(
        'A recuperação de senha não está disponível nesta instância.',
      );
    }
  }
}
