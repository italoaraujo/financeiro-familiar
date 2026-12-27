import {
  BadRequestException,
  ForbiddenException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { OAuthClientsService } from '../../src/modules/mcp/oauth/oauth-clients.service';

describe('OAuthClientsService (DCR RFC 7591)', () => {
  const originalOAuth = process.env.OAUTH_ENABLED;
  const originalDcr = process.env.OAUTH_DCR_ENABLED;

  let prisma: any;
  let service: OAuthClientsService;

  beforeEach(() => {
    delete process.env.OAUTH_ENABLED;
    delete process.env.OAUTH_DCR_ENABLED;
    prisma = {
      oAuthClient: {
        create: jest.fn(async ({ data }: any) => ({
          id: 'row-1',
          ...data,
          createdAt: new Date('2026-12-26T22:00:00.000Z'),
        })),
        findUnique: jest.fn(),
      },
    };
    service = new OAuthClientsService(prisma);
  });

  afterEach(() => {
    if (originalOAuth === undefined) delete process.env.OAUTH_ENABLED;
    else process.env.OAUTH_ENABLED = originalOAuth;
    if (originalDcr === undefined) delete process.env.OAUTH_DCR_ENABLED;
    else process.env.OAUTH_DCR_ENABLED = originalDcr;
  });

  it('registers a public OAuth client with validated redirect_uris and returns RFC 7591 metadata', async () => {
    const res = await service.registerClient({
      client_name: 'Claude Web',
      redirect_uris: [
        'https://claude.ai/api/mcp/auth_callback',
        'http://127.0.0.1:4321/callback',
      ],
      scope: 'mcp:read mcp:write invalid:scope',
    });

    expect(res.client_id).toMatch(/^mcp_[0-9a-f]{32}$/);
    expect(res.client_name).toBe('Claude Web');
    expect(res.token_endpoint_auth_method).toBe('none');
    expect(res.scope).toBe('mcp:read mcp:write');
    expect(res.response_types).toEqual(['code']);
    expect(res.redirect_uris).toEqual([
      'https://claude.ai/api/mcp/auth_callback',
      'http://127.0.0.1:4321/callback',
    ]);
    expect(res.client_id_issued_at).toBe(Math.floor(new Date('2026-12-26T22:00:00.000Z').getTime() / 1000));
  });

  it('rejects DCR when OAUTH_ENABLED=false (503) or OAUTH_DCR_ENABLED=false (403)', async () => {
    process.env.OAUTH_ENABLED = 'false';
    await expect(
      service.registerClient({ redirect_uris: ['https://claude.ai/cb'] }),
    ).rejects.toThrow(ServiceUnavailableException);

    delete process.env.OAUTH_ENABLED;
    process.env.OAUTH_DCR_ENABLED = 'false';
    await expect(
      service.registerClient({ redirect_uris: ['https://claude.ai/cb'] }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('rejects invalid redirect_uris, confidential auth methods, and unsupported grants', async () => {
    await expect(service.registerClient({ redirect_uris: [] })).rejects.toThrow(BadRequestException);
    await expect(
      service.registerClient({ redirect_uris: ['http://evil.example/cb'] }),
    ).rejects.toThrow(BadRequestException);
    await expect(
      service.registerClient({ redirect_uris: ['https://claude.ai/cb#frag'] }),
    ).rejects.toThrow(BadRequestException);
    await expect(
      service.registerClient({
        redirect_uris: ['https://claude.ai/cb'],
        token_endpoint_auth_method: 'client_secret_post',
      }),
    ).rejects.toThrow(BadRequestException);
    await expect(
      service.registerClient({
        redirect_uris: ['https://claude.ai/cb'],
        grant_types: ['implicit'],
      }),
    ).rejects.toThrow(BadRequestException);
  });
});
