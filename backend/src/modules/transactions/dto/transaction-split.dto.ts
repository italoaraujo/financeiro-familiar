import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsNumber, IsOptional, IsUUID, Max, Min } from 'class-validator';

export class TransactionSplitItemDto {
  @ApiProperty({ description: 'ID da pessoa participante do rateio' })
  @IsUUID('4', { message: 'ID da pessoa inválido' })
  @IsNotEmpty({ message: 'ID da pessoa é obrigatório' })
  personId: string;

  @ApiProperty({ required: false, example: 75.5, description: 'Valor fixo da cota (modo FIXED)' })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 }, { message: 'Valor da cota deve ter no máximo 2 casas decimais' })
  @Min(0.01, { message: 'Valor da cota deve ser no mínimo R$ 0,01' })
  amount?: number;

  @ApiProperty({
    required: false,
    example: 50,
    description: 'Percentual da cota (modo PERCENTAGE)',
  })
  @IsOptional()
  @IsNumber(
    { maxDecimalPlaces: 2 },
    { message: 'Percentual da cota deve ter no máximo 2 casas decimais' },
  )
  @Min(0.01, { message: 'Percentual da cota deve ser no mínimo 0,01%' })
  @Max(99.99, { message: 'Percentual da cota deve ser no máximo 99,99%' })
  percentage?: number;
}
