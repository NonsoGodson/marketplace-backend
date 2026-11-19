import { IsDateString, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';

export class CreateBookingDto {
  @IsUUID()
  serviceId: string;

  @IsDateString()
  scheduledStart: string; // ISO 8601; scheduledEnd is derived from service.durationMinutes

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  customerNotes?: string;
}
