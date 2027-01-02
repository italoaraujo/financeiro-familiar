import { EventEmitter } from 'events';
import { McpTokenPermission, McpTokenScopeMode } from '@prisma/client';
import { McpServerFactory } from '../../src/modules/mcp/mcp-server.factory';
import { McpController } from '../../src/modules/mcp/mcp.controller';
import { McpAuthContext } from '../../src/modules/mcp/mcp.types';

const mockHandleRequest = jest.fn().mockResolvedValue(undefined);
const mockTransportClose = jest.fn().mockResolvedValue(undefined);
const mockTransportCtor = jest.fn();

jest.mock('@modelcontextprotocol/sdk/server/streamableHttp.js', () => ({
  StreamableHTTPServerTransport: class {
    constructor(opts: any) {
      mockTransportCtor(opts);
    }
    handleRequest = mockHandleRequest;
    close = mockTransportClose;
  },
}));

describe('McpServerFactory & McpController', () => {
  const baseAuth: McpAuthContext = {
    userId: 'user-1',
    tokenId: 'tok-1',
    tokenPrefix: 'fm_12345678',
    permission: McpTokenPermission.READ,
    scopeMode: McpTokenScopeMode.ALL,
    familyId: null,
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('registers only read tools for READ token and both read+write tools for READ_WRITE token', () => {
    const readToolsService = { register: jest.fn() };
    const writeToolsService = { register: jest.fn() };
    const factory = new McpServerFactory(
      readToolsService as any,
      writeToolsService as any,
    );

    const readServer = factory.createServer(baseAuth);
    expect(readServer).toBeDefined();
    expect(readToolsService.register).toHaveBeenCalledTimes(1);
    expect(writeToolsService.register).not.toHaveBeenCalled();

    const rwServer = factory.createServer({
      ...baseAuth,
      permission: McpTokenPermission.READ_WRITE,
    });
    expect(rwServer).toBeDefined();
    expect(readToolsService.register).toHaveBeenCalledTimes(2);
    expect(writeToolsService.register).toHaveBeenCalledTimes(1);
  });

  it('handles POST /mcp statelessly, disables sessions, enables JSON response, and cleans up on close', async () => {
    const fakeServer = {
      connect: jest.fn().mockResolvedValue(undefined),
      close: jest.fn().mockResolvedValue(undefined),
    };
    const factory = { createServer: jest.fn().mockReturnValue(fakeServer) };
    const controller = new McpController(factory as any);

    const req: any = {
      mcpAuth: baseAuth,
      headers: { 'user-agent': 'TestClient' },
      ip: '127.0.0.1',
      body: { jsonrpc: '2.0', method: 'initialize', id: 1 },
    };
    const res: any = Object.assign(new EventEmitter(), {
      headersSent: false,
      statusCode: 200,
      setHeader: jest.fn(),
      status: jest.fn().mockReturnThis(),
      json: jest.fn().mockReturnThis(),
    });

    await controller.handlePost(req, res);

    expect(factory.createServer).toHaveBeenCalledWith(baseAuth, {
      ipAddress: '127.0.0.1',
      userAgent: 'TestClient',
    });
    expect(mockTransportCtor).toHaveBeenCalledWith({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    expect(fakeServer.connect).toHaveBeenCalledTimes(1);
    expect(mockHandleRequest).toHaveBeenCalledWith(req, res, req.body);

    res.emit('close');
    expect(mockTransportClose).toHaveBeenCalledTimes(1);
    expect(fakeServer.close).toHaveBeenCalledTimes(1);
  });

  it('returns HTTP 500 JSON-RPC -32603 on unexpected error when headers not sent', async () => {
    const fakeServer = {
      connect: jest.fn().mockRejectedValue(new Error('boom')),
      close: jest.fn().mockResolvedValue(undefined),
    };
    const factory = { createServer: jest.fn().mockReturnValue(fakeServer) };
    const controller = new McpController(factory as any);

    const req: any = { mcpAuth: baseAuth, headers: {}, ip: '127.0.0.1', body: {} };
    const res: any = Object.assign(new EventEmitter(), {
      headersSent: false,
      setHeader: jest.fn(),
      status: jest.fn().mockReturnThis(),
      json: jest.fn().mockReturnThis(),
    });

    await controller.handlePost(req, res);

    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({
      jsonrpc: '2.0',
      error: { code: -32603, message: 'Internal server error.' },
      id: null,
    });
  });

  it('returns HTTP 405 with Allow: POST for GET and DELETE /mcp', () => {
    const controller = new McpController({} as any);
    const createRes = () => ({
      headers: {} as Record<string, string>,
      statusCode: 200,
      body: undefined as any,
      setHeader: jest.fn(function (this: any, k: string, v: string) {
        this.headers[k] = v;
      }),
      status: jest.fn(function (this: any, code: number) {
        this.statusCode = code;
        return this;
      }),
      json: jest.fn(function (this: any, payload: any) {
        this.body = payload;
        return this;
      }),
    });

    const getRes = createRes();
    controller.handleGet(getRes as any);
    expect(getRes.statusCode).toBe(405);
    expect(getRes.headers.Allow).toBe('POST');
    expect(getRes.body.error.code).toBe(-32000);

    const delRes = createRes();
    controller.handleDelete(delRes as any);
    expect(delRes.statusCode).toBe(405);
    expect(delRes.headers.Allow).toBe('POST');
    expect(delRes.body.error.code).toBe(-32000);
  });
});
