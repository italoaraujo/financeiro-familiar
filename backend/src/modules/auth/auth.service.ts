import { ConflictException, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { UsersService } from '../users/users.service';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';

@Injectable()
export class AuthService {
  constructor(
    private readonly usersService: UsersService,
    private readonly jwtService: JwtService,
  ) {}

  isRegistrationEnabled(): boolean {
    const disableRegistration = (process.env.DISABLE_REGISTRATION || '').trim().toLowerCase();
    return disableRegistration !== 'true' && disableRegistration !== '1' && disableRegistration !== 'yes';
  }

  getPrivacyInfo() {
    const controllerName =
      (process.env.LGPD_CONTROLLER_NAME || '').trim() || 'Administrador da Instância';
    const dpoName =
      (process.env.LGPD_DPO_NAME || '').trim() || 'Responsável pela Instância';
    const dpoEmail = (process.env.LGPD_DPO_EMAIL || '').trim() || null;
    const auditRetentionDays = Number(process.env.LGPD_AUDIT_RETENTION_DAYS) || 180;
    const softDeleteRetentionDays = Number(process.env.LGPD_SOFT_DELETE_RETENTION_DAYS) || 90;

    return {
      controllerName,
      dpoName,
      dpoEmail,
      auditRetentionDays,
      softDeleteRetentionDays,
    };
  }

  async register(dto: RegisterDto) {
    if (!this.isRegistrationEnabled()) {
      throw new ForbiddenException('O cadastro de novos usuários está desativado pelo administrador');
    }

    const existing = await this.usersService.findByEmail(dto.email);
    if (existing) {
      throw new ConflictException('Já existe um usuário cadastrado com este e-mail');
    }

    const passwordHash = await bcrypt.hash(dto.password, 10);
    const user = await this.usersService.create({
      name: dto.name,
      email: dto.email.toLowerCase(),
      passwordHash,
      privacyAcceptedAt: new Date(),
    });

    const token = this.generateToken(user.id, user.email, user.tokenVersion ?? 0);

    return {
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        avatarUrl: user.avatarUrl,
        privacyAcceptedAt: user.privacyAcceptedAt,
      },
      accessToken: token,
    };
  }

  async login(dto: LoginDto) {
    const user = await this.usersService.findByEmail(dto.email);
    if (!user || user.anonymizedAt) {
      throw new UnauthorizedException('E-mail ou senha incorretos');
    }

    const isMatch = await bcrypt.compare(dto.password, user.passwordHash);
    if (!isMatch) {
      throw new UnauthorizedException('E-mail ou senha incorretos');
    }

    const token = this.generateToken(user.id, user.email, user.tokenVersion ?? 0);

    return {
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        avatarUrl: user.avatarUrl,
        memberships: (user as any).memberships || [],
      },
      accessToken: token,
    };
  }

  private generateToken(userId: string, email: string, tokenVersion = 0): string {
    return this.jwtService.sign({
      sub: userId,
      email,
      tokenVersion,
    });
  }
}
