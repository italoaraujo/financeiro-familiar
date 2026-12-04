import { ApiProperty } from '@nestjs/swagger';
import { IsEnum, IsNotEmpty } from 'class-validator';
import { FamilyMemberRole } from '@prisma/client';

export class UpdateMemberRoleDto {
  @ApiProperty({ enum: FamilyMemberRole, example: FamilyMemberRole.VIEWER })
  @IsEnum(FamilyMemberRole, { message: 'Papel inválido (OWNER, ADMIN, MEMBER, VIEWER)' })
  @IsNotEmpty({ message: 'Papel é obrigatório' })
  role: FamilyMemberRole;
}
