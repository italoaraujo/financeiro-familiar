import { Test, TestingModule } from '@nestjs/testing';
import { McpTokenPermission, McpTokenScopeMode } from '@prisma/client';
import { McpTokensController } from '../../src/modules/mcp/mcp-tokens.controller';
import { McpTokensService } from '../../src/modules/mcp/mcp-tokens.service';

describe('McpTokensController', () => {
  let controller: McpTokensController;
  let service: {
    create: jest.Mock;
    findAll: jest.Mock;
    revoke: jest.Mock;
  };
  const originalMcpEnabled = process.env.MCP_ENABLED;

  beforeEach(async () => {
    service = {
      create: jest.fn(),
      findAll: jest.fn(),
      revoke: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [McpTokensController],
      providers: [{ provide: McpTokensService, useValue: service }],
    }).compile();

    controller = module.get<McpTokensController>(McpTokensController);
  });

  afterEach(() => {
    if (originalMcpEnabled === undefined) {
      delete process.env.MCP_ENABLED;
    } else {
      process.env.MCP_ENABLED = originalMcpEnabled;
    }
  });

  it('returns MCP server status reflecting MCP_ENABLED', () => {
    delete process.env.MCP_ENABLED;
    expect(controller.getStatus()).toEqual({
      enabled: true,
      endpointPath: '/mcp',
      transport: 'streamable-http',
      stateless: true,
    });

    process.env.MCP_ENABLED = 'false';
    expect(controller.getStatus().enabled).toBe(false);
  });

  it('delegates createToken to McpTokensService with authenticated userId', async () => {
    const dto = {
      name: 'Claude Code',
      permission: McpTokenPermission.READ_WRITE,
      scopeMode: McpTokenScopeMode.PERSONAL,
    };
    const created = { id: 'tok-1', name: 'Claude Code', token: 'fm_abc' };
    service.create.mockResolvedValue(created);

    const res = await controller.createToken('user-1', dto);

    expect(res).toBe(created);
    expect(service.create).toHaveBeenCalledWith('user-1', dto);
  });

  it('delegates listTokens to McpTokensService', async () => {
    const tokens = [{ id: 'tok-1', name: 'Cursor' }];
    service.findAll.mockResolvedValue(tokens);

    const res = await controller.listTokens('user-1');

    expect(res).toBe(tokens);
    expect(service.findAll).toHaveBeenCalledWith('user-1');
  });

  it('delegates revokeToken to McpTokensService', async () => {
    const revoked = { id: '11111111-1111-4111-8111-111111111111', revokedAt: new Date() };
    service.revoke.mockResolvedValue(revoked);

    const res = await controller.revokeToken(
      'user-1',
      '11111111-1111-4111-8111-111111111111',
    );

    expect(res).toBe(revoked);
    expect(service.revoke).toHaveBeenCalledWith(
      'user-1',
      '11111111-1111-4111-8111-111111111111',
    );
  });

  it('configures @Throttle(10, 60000) metadata on createToken', () => {
    const proto = McpTokensController.prototype.createToken;
    expect(Reflect.getMetadata('THROTTLER:LIMITdefault', proto)).toBe(10);
    expect(Reflect.getMetadata('THROTTLER:TTLdefault', proto)).toBe(60000);
  });
});
