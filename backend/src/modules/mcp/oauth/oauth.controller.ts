import {
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Request, Response } from 'express';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard';
import { GetUser } from '../../../common/decorators/get-user.decorator';
import { OAuthClientsService } from './oauth-clients.service';
import { OAuthService } from './oauth.service';

@ApiTags('OAuth 2.1 (MCP)')
@Controller('oauth')
export class OAuthController {
  constructor(
    private readonly clientsService: OAuthClientsService,
    private readonly oauthService: OAuthService,
  ) {}

  @Post('register')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Dynamic Client Registration (RFC 7591)' })
  async register(@Req() req: Request) {
    return this.clientsService.registerClient(req.body || {});
  }

  @Get('authorize/info')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Validar parâmetros OAuth e exibir detalhes na tela de consentimento' })
  async getAuthorizeInfo(@Query() query: Record<string, string | undefined>) {
    return this.oauthService.getAuthorizeInfo(query);
  }

  @Post('authorize/decision')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Aprovar ou negar autorização OAuth 2.1 na tela de consentimento' })
  async handleAuthorizeDecision(
    @GetUser('id') userId: string,
    @Req() req: Request,
  ) {
    return this.oauthService.handleAuthorizeDecision(userId, req.body || {});
  }

  @Post('token')
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Trocar authorization_code (+PKCE S256) ou refresh_token por tokens' })
  async token(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Pragma', 'no-cache');
    return this.oauthService.exchangeToken(req.body || {});
  }

  @Post('revoke')
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Revogar token OAuth 2.1 (RFC 7009)' })
  async revoke(@Req() req: Request) {
    const rawToken = req.body?.token;
    return this.oauthService.revokeToken(rawToken);
  }

  @Get('connections')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Listar aplicativos OAuth conectados do usuário autenticado' })
  async listConnections(@GetUser('id') userId: string) {
    return this.oauthService.listConnections(userId);
  }

  @Delete('connections/:id')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Desconectar/revogar uma conexão OAuth do usuário autenticado' })
  async revokeConnection(
    @GetUser('id') userId: string,
    @Param('id', new ParseUUIDPipe({ version: '4' })) connectionId: string,
  ) {
    return this.oauthService.revokeConnection(userId, connectionId);
  }
}
