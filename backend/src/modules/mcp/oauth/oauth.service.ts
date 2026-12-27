import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import * as crypto from 'crypto';
import { McpTokenPermission, McpTokenScopeMode } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { getMcpResourceUrl, isOAuthEnabled } from '../../../common/utils/oauth.util';
import { McpAuthContext } from '../mcp.types';
import { OAuthClientsService } from './oauth-clients.service';

export const OAUTH_ACCESS_TOKEN_PREFIX = 'fmoa_';
export const OAUTH_REFRESH_TOKEN_PREFIX = 'fmor_';
export const OAUTH_AUTH_CODE_TTL_MS = 60 * 1000;
export const OAUTH_ACCESS_TOKEN_TTL_SECONDS = 3600;
export const OAUTH_REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export interface AuthorizeQueryParams {
  response_type?: string;
  client_id?: string;
  redirect_uri?: string;
  scope?: string;
  state?: string;
  code_challenge?: string;
  code_challenge_method?: string;
  resource?: string;
}

export interface AuthorizeDecisionInput extends AuthorizeQueryParams {
  approve: boolean;
  permission?: McpTokenPermission;
  scopeMode?: McpTokenScopeMode;
  familyId?: string;
}

export interface TokenRequestInput {
  grant_type?: string;
  code?: string;
  code_verifier?: string;
  redirect_uri?: string;
  client_id?: string;
  refresh_token?: string;
  resource?: string;
}

function appendQueryParams(baseUri: string, params: Record<string, string | undefined>): string {
  const url = new URL(baseUri);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') {
      url.searchParams.set(key, value);
    }
  }
  return url.toString();
}

@Injectable()
export class OAuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clientsService: OAuthClientsService,
  ) {}

  hashValue(raw: string): string {
    return crypto.createHash('sha256').update(raw.trim()).digest('hex');
  }

  computeS256Challenge(verifier: string): string {
    return crypto.createHash('sha256').update(verifier).digest('base64url');
  }

  verifyPkceS256(verifier: string, expectedChallenge: string): boolean {
    if (!verifier || !expectedChallenge) {
      return false;
    }
    const actual = Buffer.from(this.computeS256Challenge(verifier), 'utf8');
    const expected = Buffer.from(expectedChallenge, 'utf8');
    if (actual.length !== expected.length) {
      return false;
    }
    return crypto.timingSafeEqual(actual, expected);
  }

  private assertEnabled(): void {
    if (!isOAuthEnabled()) {
      throw new ServiceUnavailableException('OAuth 2.1 está desabilitado.');
    }
  }

  private normalizeResource(resource?: string): string | null {
    if (!resource || !resource.trim()) {
      return null;
    }
    const normalized = resource.trim().replace(/\/+$/, '');
    const expected = getMcpResourceUrl().replace(/\/+$/, '');
    if (normalized !== expected) {
      throw new BadRequestException({
        error: 'invalid_target',
        error_description: `Recurso inválido. Esperado: ${expected}`,
      });
    }
    return expected;
  }

  private parseRequestedScopes(rawScope?: string): {
    scopes: string[];
    requestedPermission: McpTokenPermission;
    scopeString: string;
  } {
    const tokens = (rawScope || 'mcp:read')
      .split(/\s+/)
      .map((s) => s.trim())
      .filter((s) => s.length > 0);

    const valid = new Set<string>();
    for (const token of tokens) {
      if (token === 'mcp:read' || token === 'mcp:write') {
        valid.add(token);
      }
    }
    if (valid.size === 0) {
      valid.add('mcp:read');
    }
    if (valid.has('mcp:write')) {
      valid.add('mcp:read');
    }
    const scopes = Array.from(valid).sort();
    const requestedPermission = valid.has('mcp:write')
      ? McpTokenPermission.READ_WRITE
      : McpTokenPermission.READ;

    return {
      scopes,
      requestedPermission,
      scopeString: scopes.join(' '),
    };
  }

  async getAuthorizeInfo(query: AuthorizeQueryParams) {
    this.assertEnabled();

    if (query.response_type !== 'code') {
      throw new BadRequestException({
        error: 'unsupported_response_type',
        error_description: 'Apenas response_type=code é suportado.',
      });
    }

    if (!query.client_id) {
      throw new BadRequestException({
        error: 'invalid_request',
        error_description: 'client_id é obrigatório.',
      });
    }

    const client = await this.clientsService.findByClientId(query.client_id);
    if (!client) {
      throw new BadRequestException({
        error: 'invalid_client',
        error_description: 'Cliente OAuth não encontrado.',
      });
    }

    if (!query.redirect_uri || !client.redirectUris.includes(query.redirect_uri)) {
      throw new BadRequestException({
        error: 'invalid_redirect_uri',
        error_description: 'redirect_uri não corresponde a nenhuma URI registrada para este cliente.',
      });
    }

    if (!query.code_challenge || query.code_challenge.length < 43) {
      throw new BadRequestException({
        error: 'invalid_request',
        error_description: 'code_challenge PKCE válido é obrigatório.',
      });
    }

    if (query.code_challenge_method !== 'S256') {
      throw new BadRequestException({
        error: 'invalid_request',
        error_description: 'code_challenge_method deve ser S256.',
      });
    }

    const resource = this.normalizeResource(query.resource);
    const { scopes, requestedPermission, scopeString } = this.parseRequestedScopes(query.scope);

    return {
      clientId: client.clientId,
      clientName: client.clientName,
      redirectUri: query.redirect_uri,
      state: query.state || null,
      codeChallenge: query.code_challenge,
      codeChallengeMethod: 'S256' as const,
      resource,
      requestedScopes: scopes,
      requestedScopeString: scopeString,
      requestedPermission,
    };
  }

  async handleAuthorizeDecision(userId: string, dto: AuthorizeDecisionInput) {
    const info = await this.getAuthorizeInfo(dto);

    if (!dto.approve) {
      return {
        redirectUrl: appendQueryParams(info.redirectUri, {
          error: 'access_denied',
          state: info.state ?? undefined,
        }),
      };
    }

    // Permite downgrade (READ_WRITE -> READ), nunca escalação
    let grantedPermission = dto.permission ?? info.requestedPermission;
    if (
      info.requestedPermission === McpTokenPermission.READ &&
      grantedPermission === McpTokenPermission.READ_WRITE
    ) {
      grantedPermission = McpTokenPermission.READ;
    }

    const grantedScope =
      grantedPermission === McpTokenPermission.READ_WRITE
        ? 'mcp:read mcp:write'
        : 'mcp:read';

    const scopeMode = dto.scopeMode ?? McpTokenScopeMode.ALL;
    let familyId: string | null = null;

    if (scopeMode === McpTokenScopeMode.FAMILY) {
      if (!dto.familyId) {
        throw new BadRequestException('O campo familyId é obrigatório quando scopeMode for FAMILY.');
      }
      const member = await this.prisma.familyMember.findUnique({
        where: {
          familyId_userId: { familyId: dto.familyId, userId },
        },
      });
      if (!member) {
        throw new ForbiddenException('Você não é membro do grupo familiar informado.');
      }
      familyId = dto.familyId;
    } else if (dto.familyId) {
      throw new BadRequestException('familyId só pode ser informado quando scopeMode for FAMILY.');
    }

    const plainCode = `fmac_${crypto.randomBytes(32).toString('hex')}`;
    const codeHash = this.hashValue(plainCode);
    const expiresAt = new Date(Date.now() + OAUTH_AUTH_CODE_TTL_MS);

    await this.prisma.oAuthAuthorizationCode.create({
      data: {
        codeHash,
        clientId: info.clientId,
        userId,
        familyId,
        redirectUri: info.redirectUri,
        codeChallenge: info.codeChallenge,
        codeChallengeMethod: 'S256',
        scope: grantedScope,
        permission: grantedPermission,
        scopeMode,
        resource: info.resource,
        expiresAt,
      },
    });

    return {
      redirectUrl: appendQueryParams(info.redirectUri, {
        code: plainCode,
        state: info.state ?? undefined,
      }),
    };
  }

  async exchangeToken(body: TokenRequestInput) {
    this.assertEnabled();

    if (body?.grant_type === 'authorization_code') {
      return this.exchangeAuthorizationCode(body);
    }
    if (body?.grant_type === 'refresh_token') {
      return this.exchangeRefreshToken(body);
    }

    throw new BadRequestException({
      error: 'unsupported_grant_type',
      error_description: 'Use grant_type=authorization_code ou refresh_token.',
    });
  }

  private async exchangeAuthorizationCode(body: TokenRequestInput) {
    if (!body.code || !body.code_verifier || !body.redirect_uri || !body.client_id) {
      throw new BadRequestException({
        error: 'invalid_request',
        error_description: 'code, code_verifier, redirect_uri e client_id são obrigatórios.',
      });
    }

    const codeHash = this.hashValue(body.code);
    const now = new Date();
    const record = await this.prisma.oAuthAuthorizationCode.findUnique({
      where: { codeHash },
    });

    if (!record) {
      throw new BadRequestException({
        error: 'invalid_grant',
        error_description: 'Código de autorização inválido.',
      });
    }

    // Reuso de authorization code: revoga conexão associada se existir
    if (record.usedAt) {
      if (record.connectionId) {
        await this.revokeConnectionInternal(record.connectionId, now);
      }
      throw new BadRequestException({
        error: 'invalid_grant',
        error_description: 'Código de autorização já utilizado.',
      });
    }

    if (record.expiresAt <= now) {
      throw new BadRequestException({
        error: 'invalid_grant',
        error_description: 'Código de autorização expirado.',
      });
    }

    if (record.clientId !== body.client_id || record.redirectUri !== body.redirect_uri) {
      throw new BadRequestException({
        error: 'invalid_grant',
        error_description: 'client_id ou redirect_uri não correspondem à autorização.',
      });
    }

    if (body.resource) {
      const normalized = this.normalizeResource(body.resource);
      if (record.resource && normalized !== record.resource) {
        throw new BadRequestException({
          error: 'invalid_grant',
          error_description: 'resource não corresponde ao código de autorização.',
        });
      }
    }

    if (!this.verifyPkceS256(body.code_verifier, record.codeChallenge)) {
      throw new BadRequestException({
        error: 'invalid_grant',
        error_description: 'Falha na validação PKCE S256.',
      });
    }

    const accessToken = `${OAUTH_ACCESS_TOKEN_PREFIX}${crypto.randomBytes(32).toString('hex')}`;
    const refreshToken = `${OAUTH_REFRESH_TOKEN_PREFIX}${crypto.randomBytes(32).toString('hex')}`;
    const accessTokenExpiresAt = new Date(now.getTime() + OAUTH_ACCESS_TOKEN_TTL_SECONDS * 1000);
    const refreshTokenExpiresAt = new Date(now.getTime() + OAUTH_REFRESH_TOKEN_TTL_MS);

    await this.prisma.$transaction(async (tx) => {
      const connection = await tx.oAuthConnection.create({
        data: {
          userId: record.userId,
          clientId: record.clientId,
          familyId: record.familyId,
          permission: record.permission,
          scopeMode: record.scopeMode,
          scope: record.scope,
          resource: record.resource,
          lastUsedAt: now,
        },
      });

      await tx.oAuthAuthorizationCode.update({
        where: { id: record.id },
        data: {
          usedAt: now,
          connectionId: connection.id,
        },
      });

      await tx.oAuthToken.create({
        data: {
          connectionId: connection.id,
          accessTokenHash: this.hashValue(accessToken),
          accessTokenPrefix: accessToken.slice(0, 13),
          accessTokenExpiresAt,
          refreshTokenHash: this.hashValue(refreshToken),
          refreshTokenExpiresAt,
        },
      });

      await tx.oAuthClient.update({
        where: { clientId: record.clientId },
        data: { lastUsedAt: now },
      });
    });

    return {
      access_token: accessToken,
      token_type: 'Bearer',
      expires_in: OAUTH_ACCESS_TOKEN_TTL_SECONDS,
      refresh_token: refreshToken,
      scope: record.scope,
    };
  }

  private async exchangeRefreshToken(body: TokenRequestInput) {
    if (!body.refresh_token) {
      throw new BadRequestException({
        error: 'invalid_request',
        error_description: 'refresh_token é obrigatório.',
      });
    }

    const refreshTokenHash = this.hashValue(body.refresh_token);
    const now = new Date();
    const tokenRecord = await this.prisma.oAuthToken.findUnique({
      where: { refreshTokenHash },
      include: { connection: true },
    });

    if (!tokenRecord || !tokenRecord.connection) {
      throw new BadRequestException({
        error: 'invalid_grant',
        error_description: 'Refresh token inválido.',
      });
    }

    // Detecção de reuso de refresh token já rotacionado
    if (tokenRecord.rotatedAt) {
      await this.revokeConnectionInternal(tokenRecord.connectionId, now);
      throw new BadRequestException({
        error: 'invalid_grant',
        error_description: 'Reuso de refresh token detectado. Conexão revogada por segurança.',
      });
    }

    if (
      tokenRecord.revokedAt ||
      tokenRecord.connection.revokedAt ||
      tokenRecord.refreshTokenExpiresAt <= now
    ) {
      throw new BadRequestException({
        error: 'invalid_grant',
        error_description: 'Refresh token revogado ou expirado.',
      });
    }

    if (body.client_id && body.client_id !== tokenRecord.connection.clientId) {
      throw new BadRequestException({
        error: 'invalid_grant',
        error_description: 'client_id não corresponde à conexão.',
      });
    }

    const newAccessToken = `${OAUTH_ACCESS_TOKEN_PREFIX}${crypto.randomBytes(32).toString('hex')}`;
    const newRefreshToken = `${OAUTH_REFRESH_TOKEN_PREFIX}${crypto.randomBytes(32).toString('hex')}`;
    const accessTokenExpiresAt = new Date(now.getTime() + OAUTH_ACCESS_TOKEN_TTL_SECONDS * 1000);
    const refreshTokenExpiresAt = new Date(now.getTime() + OAUTH_REFRESH_TOKEN_TTL_MS);

    await this.prisma.$transaction(async (tx) => {
      await tx.oAuthToken.update({
        where: { id: tokenRecord.id },
        data: { rotatedAt: now },
      });

      await tx.oAuthToken.create({
        data: {
          connectionId: tokenRecord.connectionId,
          accessTokenHash: this.hashValue(newAccessToken),
          accessTokenPrefix: newAccessToken.slice(0, 13),
          accessTokenExpiresAt,
          refreshTokenHash: this.hashValue(newRefreshToken),
          refreshTokenExpiresAt,
        },
      });

      await tx.oAuthConnection.update({
        where: { id: tokenRecord.connectionId },
        data: { lastUsedAt: now },
      });
    });

    return {
      access_token: newAccessToken,
      token_type: 'Bearer',
      expires_in: OAUTH_ACCESS_TOKEN_TTL_SECONDS,
      refresh_token: newRefreshToken,
      scope: tokenRecord.connection.scope,
    };
  }

  async revokeToken(rawToken: string | undefined) {
    this.assertEnabled();
    if (!rawToken || typeof rawToken !== 'string') {
      return { revoked: true };
    }

    const hash = this.hashValue(rawToken);
    const now = new Date();
    const match = await this.prisma.oAuthToken.findFirst({
      where: {
        OR: [{ accessTokenHash: hash }, { refreshTokenHash: hash }],
      },
      select: { connectionId: true },
    });

    if (match) {
      await this.revokeConnectionInternal(match.connectionId, now);
    }

    return { revoked: true };
  }

  async validateAccessToken(rawToken: string): Promise<McpAuthContext> {
    this.assertEnabled();
    const trimmed = (rawToken || '').trim();
    if (!trimmed.startsWith(OAUTH_ACCESS_TOKEN_PREFIX) || trimmed.length < 20) {
      throw new UnauthorizedException('Formato de access token OAuth inválido.');
    }

    const accessTokenHash = this.hashValue(trimmed);
    const now = new Date();
    const record = await this.prisma.oAuthToken.findUnique({
      where: { accessTokenHash },
      include: {
        connection: {
          include: {
            user: {
              select: {
                id: true,
                anonymizedAt: true,
              },
            },
          },
        },
      },
    });

    if (
      !record ||
      record.revokedAt ||
      record.rotatedAt ||
      !record.connection ||
      record.connection.revokedAt
    ) {
      throw new UnauthorizedException('Access token OAuth inválido ou revogado.');
    }

    if (record.accessTokenExpiresAt <= now) {
      throw new UnauthorizedException('Access token OAuth expirado.');
    }

    if (!record.connection.user || record.connection.user.anonymizedAt) {
      throw new UnauthorizedException('Usuário não encontrado ou conta encerrada.');
    }

    if (record.connection.scopeMode === McpTokenScopeMode.FAMILY) {
      if (!record.connection.familyId) {
        throw new UnauthorizedException('Escopo familiar da conexão OAuth inválido.');
      }
      const member = await this.prisma.familyMember.findUnique({
        where: {
          familyId_userId: {
            familyId: record.connection.familyId,
            userId: record.connection.userId,
          },
        },
      });
      if (!member) {
        throw new UnauthorizedException('Usuário não pertence mais ao grupo familiar autorizado.');
      }
    }

    this.prisma.oAuthConnection
      .update({
        where: { id: record.connectionId },
        data: { lastUsedAt: now },
      })
      .catch(() => undefined);

    return {
      userId: record.connection.userId,
      tokenId: record.connectionId,
      tokenPrefix: record.accessTokenPrefix,
      permission: record.connection.permission,
      scopeMode: record.connection.scopeMode,
      familyId: record.connection.familyId,
    };
  }

  async listConnections(userId: string) {
    return this.prisma.oAuthConnection.findMany({
      where: { userId },
      select: {
        id: true,
        clientId: true,
        familyId: true,
        permission: true,
        scopeMode: true,
        scope: true,
        resource: true,
        lastUsedAt: true,
        revokedAt: true,
        createdAt: true,
        client: {
          select: {
            clientId: true,
            clientName: true,
          },
        },
        family: {
          select: {
            id: true,
            name: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async revokeConnection(userId: string, connectionId: string) {
    const existing = await this.prisma.oAuthConnection.findUnique({
      where: { id: connectionId },
      select: { id: true, userId: true, revokedAt: true },
    });

    if (!existing) {
      throw new NotFoundException('Conexão OAuth não encontrada.');
    }
    if (existing.userId !== userId) {
      throw new ForbiddenException('Acesso negado à conexão OAuth especificada.');
    }

    if (!existing.revokedAt) {
      await this.revokeConnectionInternal(connectionId, new Date());
    }

    return { revoked: true, id: connectionId };
  }

  private async revokeConnectionInternal(connectionId: string, now: Date) {
    await this.prisma.$transaction(async (tx) => {
      await tx.oAuthConnection.update({
        where: { id: connectionId },
        data: { revokedAt: now },
      });
      await tx.oAuthToken.updateMany({
        where: { connectionId, revokedAt: null },
        data: { revokedAt: now },
      });
    });
  }
}
