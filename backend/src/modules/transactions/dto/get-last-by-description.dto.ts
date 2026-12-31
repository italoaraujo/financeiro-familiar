import {
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { TransactionType } from '@prisma/client';

export class GetLastByDescriptionDto {
  @ApiProperty({
    enum: TransactionType,
    description: 'Tipo da transação (EXPENSE, INCOME, TRANSFER)',
    example: TransactionType.EXPENSE,
  })
  @IsEnum(TransactionType)
  type: TransactionType;

  @ApiProperty({
    description: 'Descrição exata selecionada no autocomplete',
    example: 'Supermercado',
    maxLength: 255,
  })
  @IsString()
  @IsNotEmpty({ message: 'Descrição é obrigatória' })
  @MaxLength(255, { message: 'Descrição não pode exceder 255 caracteres' })
  description: string;

  @ApiPropertyOptional({
    description: 'ID da família (se aplicável)',
  })
  @IsUUID('4')
  @IsOptional()
  familyId?: string;
}
