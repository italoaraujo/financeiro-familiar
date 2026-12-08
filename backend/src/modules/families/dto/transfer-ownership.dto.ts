import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsUUID } from 'class-validator';

export class TransferOwnershipDto {
  @ApiProperty({
    example: '123e4567-e89b-12d3-a456-426614174000',
    description: 'ID do usuário membro que receberá a titularidade (OWNER) do grupo familiar',
  })
  @IsUUID('4', { message: 'ID do novo proprietário deve ser um UUID válido' })
  @IsNotEmpty({ message: 'Novo proprietário é obrigatório' })
  newOwnerUserId: string;
}
