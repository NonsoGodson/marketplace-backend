import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ROLES_KEY } from '../decorators/roles.decorator';
import { Role } from '../enums/role.enum';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredRoles = this.reflector.getAllAndOverride<Role[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!requiredRoles || requiredRoles.length === 0) return true;

    const { user } = context.switchToHttp().getRequest();
    if (!user) return false;

    // BUYER_SELLER satisfies checks for either BUYER or SELLER-only routes.
    if (user.role === Role.BUYER_SELLER) {
      return requiredRoles.some((r) => r === Role.BUYER || r === Role.SELLER || r === Role.BUYER_SELLER);
    }

    return requiredRoles.includes(user.role);
  }
}
