import {
  IsArray,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ServicePricingModel, ServiceLocationType } from '@prisma/client';
import { ServiceAvailabilityDto } from './service-availability.dto';

export class CreateServiceDto {
  @IsUUID()
  categoryId: string;

  @IsString()
  @MinLength(3)
  title: string;

  @IsString()
  @MinLength(10)
  description: string;

  @IsEnum(ServicePricingModel)
  pricingModel: ServicePricingModel;

  @IsNumber()
  @Min(0)
  price: number;

  @IsOptional()
  @IsString()
  currency?: string;

  @IsEnum(ServiceLocationType)
  locationType: ServiceLocationType;

  @IsOptional()
  @IsString()
  location?: string;

  @IsInt()
  @Min(5, { message: 'Duration must be at least 5 minutes' })
  durationMinutes: number;

  @IsOptional()
  @IsString()
  requirements?: string;

  @IsOptional()
  @IsString()
  cancellationPolicy?: string;

  @IsOptional()
  @IsArray()
  images?: string[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ServiceAvailabilityDto)
  availability?: ServiceAvailabilityDto[];
}
