import { IsBoolean, IsEnum, IsInt, IsOptional, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';
import { CategoryType } from '@prisma/client';

export class CreateCategoryDto {
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  name: string;

  // Admin can pass a slug explicitly (e.g. for SEO-tuned URLs); if omitted,
  // the service derives one from name.
  @IsOptional()
  @IsString()
  slug?: string;

  @IsOptional()
  @IsUUID()
  parentId?: string;

  // PRODUCT or SERVICE. Only meaningful for top-level categories: a
  // subcategory always inherits its parent's type (a mismatch is rejected).
  // Defaults to PRODUCT for a top-level category when omitted.
  @IsOptional()
  @IsEnum(CategoryType)
  type?: CategoryType;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @IsOptional()
  @IsString()
  iconUrl?: string;

  @IsOptional()
  @IsInt()
  sortOrder?: number;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
