import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Optional,
  Post,
  Req,
  ServiceUnavailableException,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { AuthService } from './auth.service';
import { TokenBlacklistService } from './token-blacklist.service';
import { PasswordResetService } from './password-reset.service';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import { ForgotPasswordDto } from './dto/forgot-password.dto';
import { ValidateResetTokenDto } from './dto/validate-reset-token.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { GetUser } from '../../common/decorators/get-user.decorator';

function extractClientIp(req: any): string | null {
  const forwarded = req?.headers?.['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  if (Array.isArray(forwarded) && forwarded.length > 0 && typeof forwarded[0] === 'string') {
    return forwarded[0].trim();
  }
  return typeof req?.ip === 'string' ? req.ip : null;
}

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly blacklistService: TokenBlacklistService,
    @Optional() private readonly passwordResetService?: PasswordResetService,
  ) {}

  @Get('status')
  @ApiOperation({ summary: 'Obter status público das funcionalidades de autenticação' })
  @ApiResponse({ status: 200, description: 'Status retornado com sucesso' })
  async getStatus() {
    return {
      registrationEnabled: this.authService.isRegistrationEnabled(),
      passwordResetEnabled: this.passwordResetService?.isEnabled() ?? false,
    };
  }

  @Get('privacy-info')
  @ApiOperation({ summary: 'Obter informações públicas do controlador, DPO e retenção (LGPD)' })
  @ApiResponse({ status: 200, description: 'Informações de privacidade retornadas com sucesso' })
  async getPrivacyInfo() {
    return this.authService.getPrivacyInfo();
  }

  @Post('register')
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @ApiOperation({ summary: 'Cadastrar novo usuário' })
  @ApiResponse({ status: 201, description: 'Usuário registrado com sucesso' })
  @ApiResponse({ status: 409, description: 'E-mail já existente' })
  @ApiResponse({ status: 429, description: 'Limite de requisições excedido' })
  async register(@Body() dto: RegisterDto) {
    return this.authService.register(dto);
  }

  @Post('login')
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Autenticar usuário e obter token JWT' })
  @ApiResponse({ status: 200, description: 'Autenticação bem-sucedida' })
  @ApiResponse({ status: 401, description: 'Credenciais inválidas' })
  @ApiResponse({ status: 429, description: 'Limite de requisições excedido' })
  async login(@Body() dto: LoginDto) {
    return this.authService.login(dto);
  }

  @Post('forgot-password')
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Solicitar link de recuperação de senha por e-mail' })
  @ApiResponse({ status: 200, description: 'Mensagem neutra de confirmação' })
  @ApiResponse({ status: 429, description: 'Limite de requisições excedido' })
  @ApiResponse({ status: 503, description: 'Recuperação de senha desabilitada' })
  async forgotPassword(@Body() dto: ForgotPasswordDto, @Req() req: any) {
    return this.getPasswordResetServiceOrThrow().requestPasswordReset(
      dto.email,
      extractClientIp(req),
    );
  }

  @Post('reset-password/validate')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Validar token de recuperação de senha' })
  @ApiResponse({ status: 200, description: 'Resultado booleano de validade do token' })
  @ApiResponse({ status: 429, description: 'Limite de requisições excedido' })
  @ApiResponse({ status: 503, description: 'Recuperação de senha desabilitada' })
  async validateResetToken(@Body() dto: ValidateResetTokenDto) {
    return this.getPasswordResetServiceOrThrow().validateResetToken(dto.token);
  }

  @Post('reset-password')
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Redefinir senha utilizando token de uso único' })
  @ApiResponse({ status: 200, description: 'Senha redefinida com sucesso' })
  @ApiResponse({ status: 400, description: 'Token inválido/expirado ou senha inválida' })
  @ApiResponse({ status: 429, description: 'Limite de requisições excedido' })
  @ApiResponse({ status: 503, description: 'Recuperação de senha desabilitada' })
  async resetPassword(@Body() dto: ResetPasswordDto) {
    return this.getPasswordResetServiceOrThrow().resetPassword(dto.token, dto.newPassword);
  }

  private getPasswordResetServiceOrThrow(): PasswordResetService {
    if (!this.passwordResetService) {
      throw new ServiceUnavailableException(
        'A recuperação de senha não está disponível nesta instância.',
      );
    }
    return this.passwordResetService;
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Obter dados do usuário logado' })
  async getProfile(@GetUser() user: any) {
    return user;
  }

  @Post('logout')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Encerrar sessão e revogar token atual' })
  @ApiResponse({ status: 200, description: 'Sessão encerrada com sucesso' })
  @ApiResponse({ status: 401, description: 'Não autorizado' })
  async logout(@Req() req: any) {
    const authHeader = req.headers?.authorization;
    if (authHeader) {
      const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : authHeader.trim();
      await this.blacklistService.add(token);
    }
    return { message: 'Sessão encerrada com sucesso' };
  }
}
