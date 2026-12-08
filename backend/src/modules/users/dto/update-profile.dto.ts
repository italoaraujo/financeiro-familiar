import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsEmail, IsOptional, IsString, MaxLength, MinLength, ValidateIf } from 'class-validator';

export class UpdateProfileDto {
  @ApiPropertyOptional({ example: 'Maria Silva', maxLength: 100 })
  @IsOptional()
  @IsString({ message: 'Nome deve ser um texto' })
  @MinLength(2, { message: 'Nome deve ter pelo menos 2 caracteres' })
  @MaxLength(100, { message: 'Nome não pode exceder 100 caracteres' })
  name?: string;

  @ApiPropertyOptional({ example: 'maria@email.com', maxLength: 150 })
  @IsOptional()
  @IsEmail({}, { message: 'E-mail inválido' })
  @MaxLength(150, { message: 'E-mail não pode exceder 150 caracteres' })
  email?: string;

  @ApiPropertyOptional({ example: 'https://exemplo.com/avatar.png', maxLength: 255, nullable: true })
  @IsOptional()
  @ValidateIf((o) => o.avatarUrl !== null)
  @IsString({ message: 'URL do avatar deve ser um texto' })
  @MaxLength(255, { message: 'URL do avatar não pode exceder 255 caracteres' })
  avatarUrl?: string | null;

  @ApiPropertyOptional({
    description: 'Senha atual (obrigatória ao alterar o e-mail)',
    maxLength: 128,
  })
  @IsOptional()
  @IsString({ message: 'Senha atual deve ser um texto' })
  @MaxLength(128, { message: 'Senha atual não pode exceder 128 caracteres' })
  currentPassword?: string;
}
