import {
  Controller,
  Delete,
  Get,
  HttpStatus,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Response } from 'express';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { ApiExcludeController } from '@nestjs/swagger';
import { McpOriginGuard } from './guards/mcp-origin.guard';
import { McpAuthGuard } from './guards/mcp-auth.guard';
import { McpServerFactory } from './mcp-server.factory';
import {
  buildJsonRpcError,
  extractRequestMeta,
  McpAuthenticatedRequest,
} from './mcp.types';

@ApiExcludeController()
@Controller('mcp')
export class McpController {
  constructor(private readonly mcpServerFactory: McpServerFactory) {}

  @Post()
  @UseGuards(McpOriginGuard, McpAuthGuard)
  async handlePost(
    @Req() req: McpAuthenticatedRequest,
    @Res() res: Response,
  ): Promise<void> {
    const auth = req.mcpAuth;
    if (!auth) {
      res.setHeader('WWW-Authenticate', 'Bearer realm="mcp"');
      res
        .status(HttpStatus.UNAUTHORIZED)
        .json(buildJsonRpcError(-32001, 'Missing MCP authentication context.'));
      return;
    }

    const reqMeta = extractRequestMeta(req);
    const server = this.mcpServerFactory.createServer(auth, reqMeta);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });

    let closed = false;
    const cleanup = () => {
      if (closed) return;
      closed = true;
      transport.close().catch(() => undefined);
      server.close().catch(() => undefined);
    };

    res.on('close', cleanup);

    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (error) {
      cleanup();
      if (!res.headersSent) {
        res
          .status(HttpStatus.INTERNAL_SERVER_ERROR)
          .json(buildJsonRpcError(-32603, 'Internal server error.'));
      }
    }
  }

  @Get()
  @UseGuards(McpOriginGuard)
  handleGet(@Res() res: Response): void {
    res.setHeader('Allow', 'POST');
    res
      .status(HttpStatus.METHOD_NOT_ALLOWED)
      .json(buildJsonRpcError(-32000, 'Method not allowed in stateless mode.'));
  }

  @Delete()
  @UseGuards(McpOriginGuard)
  handleDelete(@Res() res: Response): void {
    res.setHeader('Allow', 'POST');
    res
      .status(HttpStatus.METHOD_NOT_ALLOWED)
      .json(buildJsonRpcError(-32000, 'Method not allowed in stateless mode.'));
  }
}
