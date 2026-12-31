import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class ValidateResetTokenDto {
  @ApiProperty({ example: 'a1b2c3d4...', maxLength: 256 })
  @IsString({ message: 'Token deve ser um texto' })
  @IsNotEmpty({ message: 'Token é obrigatório' })
  @MaxLength(256, { message: 'Token não pode exceder 256 caracteres' })
  token: string;
}
