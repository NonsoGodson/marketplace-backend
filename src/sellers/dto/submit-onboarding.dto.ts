import { IsBoolean, IsEmail, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export class SubmitOnboardingDto {
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  businessName: string;

  @IsString()
  @MinLength(20, { message: 'Give buyers at least a couple of sentences about the business' })
  @MaxLength(1000)
  description: string;

  @IsEmail()
  contactEmail: string;

  @IsOptional()
  @IsString()
  contactPhone?: string;

  @IsOptional()
  @IsString()
  country?: string;

  @IsOptional()
  @IsString()
  logoUrl?: string;

  @IsOptional()
  @IsBoolean()
  offersServices?: boolean;
}
