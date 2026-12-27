import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import * as crypto from 'crypto';
import { PrismaService } from '../../../prisma/prisma.service';
import {
  isOAuthDcrEnabled,
  isOAuthEnabled,
  isValidRedirectUri,
} from '../../../common/utils/oauth.util';

export interface RegisterOAuthClientInput {
  client_name?: string;
  redirect_uris?: string[];
  grant_types?: string[];
  response_types?: string[];
  token_endpoint_auth_method?: string;
  scope?: string;
}

const SUPPORTED_GRANTS = new Set(['authorization_code', 'refresh_token']);
const SUPPORTED_RESPONSE_TYPES = new Set(['code']);

@Injectable()
export class OAuthClientsService {
  constructor(private readonly prisma: PrismaService) {}

  async registerClient(input: RegisterOAuthClientInput) {
    if (!isOAuthEnabled()) {
      throw new ServiceUnavailableException('OAuth 2.1 está desabilitado.');
    }
    if (!isOAuthDcrEnabled()) {
      throw new ForbiddenException('Dynamic Client Registration está desabilitado.');
    }

    const redirectUris = Array.isArray(input?.redirect_uris) ? input.redirect_uris : [];
    if (redirectUris.length === 0 || redirectUris.length > 20) {
      throw new BadRequestException({
        error: 'invalid_redirect_uri',
        error_description: 'Informe entre 1 e 20 redirect_uris válidas.',
      });
    }

    for (const uri of redirectUris) {
      if (!isValidRedirectUri(uri)) {
        throw new BadRequestException({
          error: 'invalid_redirect_uri',
          error_description: `redirect_uri inválida: ${uri}. Use https:// ou loopback http://localhost|127.0.0.1|[::1] sem fragmento (#).`,
        });
      }
    }

    const uniqueRedirectUris = Array.from(new Set(redirectUris));

    const requestedAuthMethod = input?.token_endpoint_auth_method ?? 'none';
    if (requestedAuthMethod !== 'none') {
      throw new BadRequestException({
        error: 'invalid_client_metadata',
        error_description: 'Apenas clientes públicos (token_endpoint_auth_method: "none") são suportados.',
      });
    }

    const grantTypes =
      Array.isArray(input?.grant_types) && input.grant_types.length > 0
        ? Array.from(new Set(input.grant_types))
        : ['authorization_code', 'refresh_token'];

    for (const grant of grantTypes) {
      if (!SUPPORTED_GRANTS.has(grant)) {
        throw new BadRequestException({
          error: 'invalid_client_metadata',
          error_description: `grant_type não suportado: ${grant}.`,
        });
      }
    }

    const responseTypes =
      Array.isArray(input?.response_types) && input.response_types.length > 0
        ? input.response_types
        : ['code'];

    for (const rt of responseTypes) {
      if (!SUPPORTED_RESPONSE_TYPES.has(rt)) {
        throw new BadRequestException({
          error: 'invalid_client_metadata',
          error_description: `response_type não suportado: ${rt}.`,
        });
      }
    }

    const rawName = (input?.client_name || 'Cliente MCP').trim();
    const clientName = (rawName.length > 0 ? rawName : 'Cliente MCP').slice(0, 150);

    const requestedScopes = (input?.scope || 'mcp:read mcp:write')
      .split(/\s+/)
      .filter((s) => s === 'mcp:read' || s === 'mcp:write');
    const scope =
      requestedScopes.length > 0
        ? Array.from(new Set(requestedScopes)).join(' ')
        : 'mcp:read mcp:write';

    const clientId = `mcp_${crypto.randomBytes(16).toString('hex')}`;

    const client = await this.prisma.oAuthClient.create({
      data: {
        clientId,
        clientName,
        redirectUris: uniqueRedirectUris,
        grantTypes,
        tokenEndpointAuthMethod: 'none',
        scope,
      },
    });

    return {
      client_id: client.clientId,
      client_name: client.clientName,
      redirect_uris: client.redirectUris,
      grant_types: client.grantTypes,
      response_types: ['code'],
      token_endpoint_auth_method: client.tokenEndpointAuthMethod,
      scope: client.scope,
      client_id_issued_at: Math.floor(client.createdAt.getTime() / 1000),
    };
  }

  async findByClientId(clientId: string) {
    if (!clientId || typeof clientId !== 'string') {
      return null;
    }
    return this.prisma.oAuthClient.findUnique({
      where: { clientId: clientId.trim() },
    });
  }
}
