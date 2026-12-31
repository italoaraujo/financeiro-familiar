import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { UsersService } from '../users/users.service';
import { validateJwtSecret } from './auth.module';
import { TokenBlacklistService } from './token-blacklist.service';

export interface JwtPayload {
  sub: string;
  email: string;
  tokenVersion?: number;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  private readonly blacklistService: TokenBlacklistService;

  constructor(
    private readonly usersService: UsersService,
    blacklistService?: TokenBlacklistService,
  ) {
    const jwtSecret = validateJwtSecret();
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: jwtSecret,
      passReqToCallback: true,
    });
    this.blacklistService = blacklistService || new TokenBlacklistService();
  }

  async validate(req: any, payload: JwtPayload) {
    const token = ExtractJwt.fromAuthHeaderAsBearerToken()(req);
    if (token && (await this.blacklistService.isBlacklisted(token))) {
      throw new UnauthorizedException('Token revogado. Faça login novamente.');
    }

    const user = await this.usersService.findById(payload.sub);
    if (!user || user.anonymizedAt) {
      throw new UnauthorizedException('Usuário não encontrado ou sessão expirada');
    }

    if ((payload.tokenVersion ?? 0) !== (user.tokenVersion ?? 0)) {
      throw new UnauthorizedException(
        'Sessão expirada após alteração de senha. Faça login novamente.',
      );
    }

    const { passwordHash, ...result } = user;
    return result;
  }
}
