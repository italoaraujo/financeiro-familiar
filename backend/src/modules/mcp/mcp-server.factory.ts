import { Injectable } from '@nestjs/common';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { McpTokenPermission } from '@prisma/client';
import { getAppVersion } from '../../common/utils/version.util';
import { McpReadToolsService } from './tools/mcp-read-tools.service';
import { McpWriteToolsService } from './tools/mcp-write-tools.service';
import { McpAuthContext, McpRequestMeta } from './mcp.types';

@Injectable()
export class McpServerFactory {
  constructor(
    private readonly readToolsService: McpReadToolsService,
    private readonly writeToolsService: McpWriteToolsService,
  ) {}

  createServer(auth: McpAuthContext, reqMeta?: McpRequestMeta): McpServer {
    const server = new McpServer({
      name: 'financeiro-familiar-mcp',
      version: getAppVersion(),
    });

    this.readToolsService.register(server, auth, reqMeta);

    if (auth.permission === McpTokenPermission.READ_WRITE) {
      this.writeToolsService.register(server, auth, reqMeta);
    }

    return server;
  }
}
