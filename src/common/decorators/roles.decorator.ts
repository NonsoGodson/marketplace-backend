import { SetMetadata } from '@nestjs/common';
import { Role } from '../enums/role.enum';

export const ROLES_KEY = 'roles';

/**
 * Attach allowed roles to a route handler, e.g.
 *   @Roles(Role.ADMIN, Role.SUPPORT_ADMIN)
 * Combine with RolesGuard, which reads this metadata.
 */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);
