import { PartialType, OmitType } from '@nestjs/mapped-types';
import { IsEnum } from 'class-validator';
import { ProductStatus } from '@prisma/client';
import { CreateProductDto } from './create-product.dto';

export class UpdateProductDto extends PartialType(
  OmitType(CreateProductDto, ['images', 'variants'] as const),
) {}

export class UpdateProductStatusDto {
  @IsEnum(ProductStatus)
  status: ProductStatus;
}
