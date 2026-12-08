import { ApiProperty } from '@nestjs/swagger';
import { Equals, IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { PASSWORD_MAX_LENGTH } from '../../../common/utils/password-rules.util';

export class DeleteFamilyDto {
  @ApiProperty({ description: 'Senha atual do proprietário para confirmar a exclusão do grupo' })
  @IsString({ message: 'Senha deve ser um texto' })
  @IsNotEmpty({ message: 'Senha é obrigatória' })
  @MaxLength(PASSWORD_MAX_LENGTH, { message: 'Senha não pode exceder 128 caracteres' })
  password: string;

  @ApiProperty({ example: 'EXCLUIR', description: 'Palavra de confirmação obrigatória' })
  @IsString({ message: 'Texto de confirmação deve ser um texto' })
  @Equals('EXCLUIR', { message: 'Digite EXCLUIR para confirmar a exclusão do grupo' })
  confirmationText: string;
}
