import {
  Body,
  Controller,
  Delete,
  forwardRef,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Inject,
  Patch,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { GetUser } from '../../common/decorators/get-user.decorator';
import { UsersService } from './users.service';
import { UpdateProfileDto } from './dto/update-profile.dto';
import { ChangePasswordDto } from './dto/change-password.dto';
import { DeleteAccountDto } from './dto/delete-account.dto';
import { TokenBlacklistService } from '../auth/token-blacklist.service';

@ApiTags('Users')
@Controller('users')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class UsersController {
  constructor(
    private readonly usersService: UsersService,
    @Inject(forwardRef(() => TokenBlacklistService))
    private readonly blacklistService: TokenBlacklistService,
  ) {}

  @Get('me')
  @ApiOperation({ summary: 'Obter dados cadastrais do titular autenticado (LGPD Art. 18, I e II)' })
  @ApiResponse({ status: 200, description: 'Perfil retornado com sucesso' })
  async getProfile(@GetUser('id') userId: string) {
    return this.usersService.getProfile(userId);
  }

  @Patch('me')
  @ApiOperation({ summary: 'Atualizar dados cadastrais do titular (LGPD Art. 18, III)' })
  @ApiResponse({ status: 200, description: 'Perfil atualizado com sucesso' })
  async updateProfile(
    @GetUser('id') userId: string,
    @Body() dto: UpdateProfileDto,
  ) {
    return this.usersService.updateProfile(userId, dto);
  }

  @Patch('me/password')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Alterar senha do titular e revogar sessão atual' })
  @ApiResponse({ status: 200, description: 'Senha alterada com sucesso' })
  async changePassword(
    @GetUser('id') userId: string,
    @Body() dto: ChangePasswordDto,
    @Req() req: any,
  ) {
    await this.usersService.changePassword(userId, dto);
    await this.revokeRequestToken(req);
    return { message: 'Senha alterada com sucesso. Faça login novamente.' };
  }

  @Get('me/export')
  @Throttle({ default: { limit: 3, ttl: 60000 } })
  @Header('Content-Type', 'application/json; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="meus-dados-lgpd.json"')
  @ApiOperation({ summary: 'Exportar todos os dados pessoais em JSON (LGPD Art. 18, V - Portabilidade)' })
  @ApiResponse({ status: 200, description: 'Pacote JSON exportado com sucesso' })
  async exportData(@GetUser('id') userId: string) {
    return this.usersService.exportUserData(userId);
  }

  @Delete('me')
  @Throttle({ default: { limit: 3, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Encerrar conta com eliminação/anonimização de dados (LGPD Art. 18, VI)' })
  @ApiResponse({ status: 200, description: 'Conta encerrada com sucesso' })
  @ApiResponse({ status: 409, description: 'Titularidade de família com outros membros impede exclusão' })
  async deleteAccount(
    @GetUser('id') userId: string,
    @Body() dto: DeleteAccountDto,
    @Req() req: any,
  ) {
    await this.usersService.anonymizeAndDeleteAccount(userId, dto);
    await this.revokeRequestToken(req);
    return {
      message: 'Sua conta foi encerrada e seus dados pessoais foram eliminados/anonimizados com sucesso.',
    };
  }

  private async revokeRequestToken(req: any): Promise<void> {
    const authHeader = req?.headers?.authorization;
    if (authHeader) {
      const token = authHeader.startsWith('Bearer ')
        ? authHeader.slice(7).trim()
        : authHeader.trim();
      if (token) {
        await this.blacklistService.add(token);
      }
    }
  }
}
