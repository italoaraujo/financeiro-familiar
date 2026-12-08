import { ApiProperty } from '@nestjs/swagger';
import {
  IsNotEmpty,
  IsString,
  Matches,
  MaxLength,
  MinLength,
  Validate,
} from 'class-validator';
import {
  LOWERCASE_REGEX,
  NO_WHITESPACE_REGEX,
  NUMBER_REGEX,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  SPECIAL_CHAR_REGEX,
  UPPERCASE_REGEX,
} from '../../../common/utils/password-rules.util';
import { IsNotCommonPasswordConstraint } from '../../auth/dto/register.dto';

export class ChangePasswordDto {
  @ApiProperty({ description: 'Senha atual da conta', maxLength: PASSWORD_MAX_LENGTH })
  @IsString({ message: 'Senha atual deve ser um texto' })
  @IsNotEmpty({ message: 'Senha atual é obrigatória' })
  @MaxLength(PASSWORD_MAX_LENGTH, { message: 'Senha atual não pode exceder 128 caracteres' })
  currentPassword: string;

  @ApiProperty({
    example: 'NovaSenha@Forte123',
    minLength: PASSWORD_MIN_LENGTH,
    maxLength: PASSWORD_MAX_LENGTH,
  })
  @IsString({ message: 'A nova senha deve ser um texto' })
  @MinLength(PASSWORD_MIN_LENGTH, { message: 'A senha deve ter no mínimo 8 caracteres' })
  @MaxLength(PASSWORD_MAX_LENGTH, { message: 'A senha não pode exceder 128 caracteres' })
  @Matches(UPPERCASE_REGEX, { message: 'A senha deve conter ao menos uma letra maiúscula' })
  @Matches(LOWERCASE_REGEX, { message: 'A senha deve conter ao menos uma letra minúscula' })
  @Matches(NUMBER_REGEX, { message: 'A senha deve conter ao menos um número' })
  @Matches(SPECIAL_CHAR_REGEX, { message: 'A senha deve conter ao menos um caractere especial' })
  @Matches(NO_WHITESPACE_REGEX, { message: 'A senha não pode conter espaços' })
  @Validate(IsNotCommonPasswordConstraint)
  newPassword: string;
}
