import { IsEmail, IsIn, IsOptional, IsString, MinLength } from 'class-validator';
import { Role } from '../../common/enums/role.enum';

// Self-registration is intentionally limited to BUYER/SELLER — ADMIN and
// SUPPORT_ADMIN must never be reachable through a public endpoint. Use
// `npm run seed:admin` (see README) to create the first admin account.
const SELF_REGISTERABLE_ROLES = [Role.BUYER, Role.SELLER];

export class RegisterDto {
  @IsEmail()
  email: string;

  @IsString()
  @MinLength(8, { message: 'Password must be at least 8 characters' })
  password: string;

  @IsString()
  firstName: string;

  @IsString()
  lastName: string;

  @IsOptional()
  @IsIn(SELF_REGISTERABLE_ROLES)
  role?: Role;
}
