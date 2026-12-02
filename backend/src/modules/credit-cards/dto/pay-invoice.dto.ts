import { IsDateString, IsNotEmpty, IsNumber, IsOptional, IsString, IsUUID, Matches, Min } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class PayInvoiceDto {
  @ApiProperty({ description: 'ID da conta bancária de onde o valor será debitado' })
  @IsUUID('4', { message: 'ID da conta bancária inválido' })
  @IsNotEmpty({ message: 'Conta bancária de pagamento é obrigatória' })
  accountId: string;

  @ApiProperty({ example: 1250.50, required: false, description: 'Valor a ser pago. Se omitido, paga o valor total da fatura.' })
  @IsNumber({}, { message: 'Valor deve ser numérico' })
  @Min(0.01, { message: 'Valor deve ser maior que zero' })
  @IsOptional()
  amount?: number;

  @ApiProperty({ required: false, example: '2026-12-02', description: 'Data do pagamento no formato YYYY-MM-DD' })
  @IsDateString({}, { message: 'Data de pagamento inválida (formato YYYY-MM-DD)' })
  @IsOptional()
  paymentDate?: string;

  @ApiProperty({ required: false, example: '14:30', description: 'Horário do pagamento no formato HH:mm' })
  @IsOptional()
  @IsString()
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/, { message: 'Horário deve estar no formato HH:mm (ex: 14:30)' })
  paymentTime?: string;
}
