import { IsEnum, IsNumber, IsOptional, IsString, Min, MaxLength } from 'class-validator';
import { DisputeStatus } from '@prisma/client';

export class ResolveDisputeDto {
  @IsEnum(DisputeStatus)
  status: DisputeStatus; // RESOLVED_BUYER, RESOLVED_SELLER, or CLOSED

  @IsString()
  @MaxLength(1000)
  resolutionNotes: string;

  // Only meaningful (and only applied) when status is RESOLVED_BUYER.
  @IsOptional()
  @IsNumber()
  @Min(0)
  refundAmount?: number;
}
