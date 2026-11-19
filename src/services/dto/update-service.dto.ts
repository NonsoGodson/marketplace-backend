import { PartialType, OmitType } from '@nestjs/mapped-types';
import { IsEnum } from 'class-validator';
import { ServiceStatus } from '@prisma/client';
import { CreateServiceDto } from './create-service.dto';

export class UpdateServiceDto extends PartialType(
  OmitType(CreateServiceDto, ['images', 'availability'] as const),
) {}

export class UpdateServiceStatusDto {
  @IsEnum(ServiceStatus)
  status: ServiceStatus;
}
