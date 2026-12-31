import {
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';
import { McpTokenPermission, McpTokenScopeMode } from '@prisma/client';

export class CreateMcpTokenDto {
  @ApiProperty({ example: 'Cursor Notebook' })
  @IsString({ message: 'Nome deve ser um texto' })
  @IsNotEmpty({ message: 'Nome do token é obrigatório' })
  @MaxLength(100, { message: 'Nome do token não pode exceder 100 caracteres' })
  name: string;

  @ApiProperty({
    enum: McpTokenPermission,
    default: McpTokenPermission.READ,
    required: false,
  })
  @IsOptional()
  @IsEnum(McpTokenPermission, { message: 'Permissão inválida' })
  permission?: McpTokenPermission;

  @ApiProperty({
    enum: McpTokenScopeMode,
    default: McpTokenScopeMode.ALL,
    required: false,
  })
  @IsOptional()
  @IsEnum(McpTokenScopeMode, { message: 'Escopo de contexto inválido' })
  scopeMode?: McpTokenScopeMode;

  @ApiProperty({
    required: false,
    description: 'Obrigatório quando scopeMode for FAMILY',
  })
  @IsOptional()
  @IsUUID('4', { message: 'ID da família inválido' })
  familyId?: string;

  @ApiProperty({
    required: false,
    example: 90,
    description: 'Dias até expiração (1 a 365). Omitido = sem expiração.',
  })
  @IsOptional()
  @IsInt({ message: 'Expiração em dias deve ser um número inteiro' })
  @Min(1, { message: 'Expiração mínima é de 1 dia' })
  @Max(365, { message: 'Expiração máxima é de 365 dias' })
  expiresInDays?: number;
}
