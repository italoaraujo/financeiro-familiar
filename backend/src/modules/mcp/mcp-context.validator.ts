import { ForbiddenException, Injectable } from '@nestjs/common';
import { McpTokenPermission, McpTokenScopeMode } from '@prisma/client';
import { McpAuthContext } from './mcp.types';

@Injectable()
export class McpContextValidator {
  resolveEffectiveFamilyId(
    auth: McpAuthContext,
    requestedFamilyId?: string | null,
  ): string | undefined {
    const normalized = requestedFamilyId?.trim() || undefined;

    if (auth.scopeMode === McpTokenScopeMode.ALL) {
      return normalized;
    }

    if (auth.scopeMode === McpTokenScopeMode.PERSONAL) {
      if (normalized) {
        throw new ForbiddenException(
          'Este token está restrito ao contexto pessoal e não pode acessar grupos familiares.',
        );
      }
      return undefined;
    }

    if (auth.scopeMode === McpTokenScopeMode.FAMILY) {
      if (!auth.familyId) {
        throw new ForbiddenException('Token familiar sem grupo associado.');
      }
      if (normalized && normalized !== auth.familyId) {
        throw new ForbiddenException(
          'Este token está restrito a outro grupo familiar.',
        );
      }
      return auth.familyId;
    }

    throw new ForbiddenException('Escopo de token inválido.');
  }

  assertEntityFamilyAllowed(
    auth: McpAuthContext,
    entityFamilyId: string | null | undefined,
  ): void {
    if (auth.scopeMode === McpTokenScopeMode.ALL) {
      return;
    }

    if (auth.scopeMode === McpTokenScopeMode.PERSONAL) {
      if (entityFamilyId !== null && entityFamilyId !== undefined) {
        throw new ForbiddenException(
          'Este token está restrito ao contexto pessoal e não pode acessar registros familiares.',
        );
      }
      return;
    }

    if (auth.scopeMode === McpTokenScopeMode.FAMILY) {
      if (!auth.familyId || entityFamilyId !== auth.familyId) {
        throw new ForbiddenException(
          'Este token não possui permissão para acessar registros fora do grupo familiar autorizado.',
        );
      }
    }
  }

  assertWritePermission(auth: McpAuthContext): void {
    if (auth.permission !== McpTokenPermission.READ_WRITE) {
      throw new ForbiddenException(
        'Este token possui apenas permissão de leitura (READ).',
      );
    }
  }
}
