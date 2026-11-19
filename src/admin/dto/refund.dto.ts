import { IsNumber, IsOptional, Min } from 'class-validator';

export class RefundDto {
  // Omit for a full refund.
  @IsOptional()
  @IsNumber()
  @Min(0)
  amount?: number;
}
