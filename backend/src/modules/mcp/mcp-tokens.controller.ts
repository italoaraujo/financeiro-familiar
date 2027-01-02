import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { GetUser } from '../../common/decorators/get-user.decorator';
import { isMcpEnabled } from '../../common/utils/mcp.util';
import { McpTokensService } from './mcp-tokens.service';
import { CreateMcpTokenDto } from './dto/create-mcp-token.dto';

@ApiTags('MCP')
@Controller('mcp')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class McpTokensController {
  constructor(private readonly mcpTokensService: McpTokensService) {}

  @Get('status')
  @ApiOperation({ summary: 'Consultar status do servidor MCP remoto' })
  getStatus() {
    return {
      enabled: isMcpEnabled(),
      endpointPath: '/mcp',
      transport: 'streamable-http',
      stateless: true,
    };
  }

  @Post('tokens')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @ApiOperation({ summary: 'Criar Personal Access Token para clientes MCP remotos' })
  @ApiResponse({ status: 201, description: 'Token criado; segredo exibido uma única vez' })
  async createToken(
    @GetUser('id') userId: string,
    @Body() dto: CreateMcpTokenDto,
  ) {
    return this.mcpTokensService.create(userId, dto);
  }

  @Get('tokens')
  @ApiOperation({ summary: 'Listar tokens MCP do usuário autenticado' })
  async listTokens(@GetUser('id') userId: string) {
    return this.mcpTokensService.findAll(userId);
  }

  @Delete('tokens/:id')
  @ApiOperation({ summary: 'Revogar token MCP do usuário autenticado' })
  async revokeToken(
    @GetUser('id') userId: string,
    @Param('id', new ParseUUIDPipe({ version: '4' })) tokenId: string,
  ) {
    return this.mcpTokensService.revoke(userId, tokenId);
  }
}
