import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ApiProperty } from '@nestjs/swagger';
import { SplitMode, TransactionStatus, TransactionType } from '@prisma/client';
import { TransactionSplitItemDto } from './transaction-split.dto';

export class CreateTransactionDto {
  @ApiProperty({ enum: TransactionType, example: TransactionType.EXPENSE })
  @IsEnum(TransactionType, { message: 'Tipo de transação inválido' })
  @IsNotEmpty({ message: 'Tipo de transação é obrigatório' })
  type: TransactionType;

  @ApiProperty({ example: 150.75 })
  @IsNumber({}, { message: 'Valor deve ser numérico' })
  @Min(0.01, { message: 'Valor deve ser maior que zero' })
  amount: number;

  @ApiProperty({ example: 'Compras da semana no mercado' })
  @IsString()
  @IsNotEmpty({ message: 'Descrição é obrigatória' })
  @MaxLength(255, { message: 'Descrição não pode exceder 255 caracteres' })
  description: string;

  @ApiProperty({ example: '2026-09-01' })
  @IsDateString({}, { message: 'Data inválida (formato YYYY-MM-DD)' })
  @IsNotEmpty({ message: 'Data é obrigatória' })
  transactionDate: string;

  @ApiProperty({ required: false, example: '14:30', description: 'Horário do lançamento no formato HH:mm' })
  @IsOptional()
  @IsString()
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/, { message: 'Horário deve estar no formato HH:mm (ex: 14:30)' })
  transactionTime?: string;

  @ApiProperty({ required: false })
  @IsUUID('4', { message: 'Categoria inválida' })
  @IsNotEmpty({ message: 'Categoria é obrigatória' })
  categoryId: string;

  @ApiProperty({ required: false, description: 'Conta de débito/crédito' })
  @IsUUID('4')
  @IsOptional()
  accountId?: string;

  @ApiProperty({ required: false, description: 'Cartão de crédito para compras em cartão' })
  @IsUUID('4')
  @IsOptional()
  creditCardId?: string;

  @ApiProperty({ required: false, description: 'Conta de destino em caso de transferência' })
  @IsUUID('4')
  @IsOptional()
  destinationAccountId?: string;

  @ApiProperty({ required: false, default: 1, description: 'Número total de parcelas (ex: 3 para 3x)' })
  @IsInt({ message: 'Número de parcelas deve ser inteiro' })
  @Min(1, { message: 'Mínimo de 1 parcela' })
  @Max(72, { message: 'O parcelamento máximo permitido é de 72 vezes' })
  @IsOptional()
  totalInstallments?: number;

  @ApiProperty({ required: false, default: false })
  @IsBoolean()
  @IsOptional()
  isPrivate?: boolean;

  @ApiProperty({ enum: TransactionStatus, default: TransactionStatus.COMPLETED, required: false })
  @IsEnum(TransactionStatus)
  @IsOptional()
  status?: TransactionStatus;

  @ApiProperty({ required: false })
  @IsString()
  @MaxLength(1000, { message: 'Observações não podem exceder 1000 caracteres' })
  @IsOptional()
  notes?: string;

  @ApiProperty({ required: false })
  @IsUUID('4')
  @IsOptional()
  familyId?: string;

  @ApiProperty({ required: false, description: 'Pessoa da família responsável pelo lançamento' })
  @IsUUID('4', { message: 'ID da pessoa inválido' })
  @IsOptional()
  personId?: string;

  @ApiProperty({ enum: SplitMode, required: false, description: 'Modo de divisão entre pessoas' })
  @IsEnum(SplitMode, { message: 'Modo de rateio inválido' })
  @IsOptional()
  splitMode?: SplitMode;

  @ApiProperty({
    required: false,
    type: [TransactionSplitItemDto],
    description: 'Lista de participantes e valores/percentuais do rateio',
  })
  @IsOptional()
  @IsArray({ message: 'Rateio deve ser uma lista de participantes' })
  @ArrayMinSize(2, { message: 'O rateio deve conter no mínimo 2 pessoas' })
  @ArrayMaxSize(50, { message: 'O rateio deve conter no máximo 50 pessoas' })
  @ValidateNested({ each: true })
  @Type(() => TransactionSplitItemDto)
  splits?: TransactionSplitItemDto[];

  @ApiProperty({ required: false, type: [String], description: 'Tags para categorização transversal' })
  @IsArray({ message: 'Tags deve ser uma lista de textos' })
  @IsString({ each: true, message: 'Cada tag deve ser um texto' })
  @MaxLength(50, { each: true, message: 'Cada tag não pode exceder 50 caracteres' })
  @IsOptional()
  tags?: string[];
}
