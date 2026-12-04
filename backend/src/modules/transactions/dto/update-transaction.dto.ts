import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ApiProperty } from '@nestjs/swagger';
import { SplitMode } from '@prisma/client';
import { TransactionSplitItemDto } from './transaction-split.dto';

export class UpdateTransactionDto {
  @ApiProperty({ required: false, example: 'Compras atualizadas no mercado' })
  @IsOptional()
  @IsString({ message: 'Descrição deve ser um texto' })
  @IsNotEmpty({ message: 'Descrição não pode ser vazia' })
  @MaxLength(255, { message: 'Descrição não pode exceder 255 caracteres' })
  description?: string;

  @ApiProperty({
    required: false,
    type: [String],
    description: 'Tags para categorização transversal',
  })
  @IsOptional()
  @IsArray({ message: 'Tags deve ser uma lista de textos' })
  @IsString({ each: true, message: 'Cada tag deve ser um texto' })
  @MaxLength(50, { each: true, message: 'Cada tag não pode exceder 50 caracteres' })
  tags?: string[];

  @ApiProperty({
    required: false,
    nullable: true,
    description: 'Pessoa da família atribuída ao lançamento (null para limpar)',
  })
  @IsOptional()
  @ValidateIf((_, v) => v !== undefined && v !== null)
  @IsUUID('4', { message: 'ID da pessoa inválido' })
  personId?: string | null;

  @ApiProperty({
    enum: SplitMode,
    required: false,
    nullable: true,
    description: 'Modo de divisão entre pessoas (null para limpar)',
  })
  @IsOptional()
  @ValidateIf((_, v) => v !== undefined && v !== null)
  @IsEnum(SplitMode, { message: 'Modo de rateio inválido' })
  splitMode?: SplitMode | null;

  @ApiProperty({
    required: false,
    nullable: true,
    type: [TransactionSplitItemDto],
    description: 'Lista de participantes do rateio (null para limpar)',
  })
  @IsOptional()
  @ValidateIf((_, v) => v !== undefined && v !== null)
  @IsArray({ message: 'Rateio deve ser uma lista de participantes' })
  @ArrayMinSize(2, { message: 'O rateio deve conter no mínimo 2 pessoas' })
  @ArrayMaxSize(50, { message: 'O rateio deve conter no máximo 50 pessoas' })
  @ValidateNested({ each: true })
  @Type(() => TransactionSplitItemDto)
  splits?: TransactionSplitItemDto[] | null;
}
