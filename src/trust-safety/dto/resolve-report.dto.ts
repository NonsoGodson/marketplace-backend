import { IsEnum, IsString, MaxLength } from 'class-validator';
import { ReportStatus } from '@prisma/client';

export class ResolveReportDto {
  @IsEnum(ReportStatus)
  status: ReportStatus; // typically RESOLVED or DISMISSED

  @IsString()
  @MaxLength(1000)
  resolutionNotes: string;
}
