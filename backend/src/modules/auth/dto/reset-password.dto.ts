import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class ResetPasswordDto {
  @ApiProperty({ example: 'a1b2c3d4...', maxLength: 256 })
  @IsString({ message: 'Token deve ser um texto' })
  @IsNotEmpty({ message: 'Token é obrigatório' })
  @MaxLength(256, { message: 'Token não pode exceder 256 caracteres' })
  token: string;

  @ApiProperty({ example: 'NovaSenha@Forte123', maxLength: 128 })
  @IsString({ message: 'A nova senha deve ser um texto' })
  @IsNotEmpty({ message: 'A nova senha é obrigatória' })
  @MaxLength(128, { message: 'A nova senha não pode exceder 128 caracteres' })
  newPassword: string;
}
