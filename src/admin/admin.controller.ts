import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { AdminService } from './admin.service';
import { SuspendUserDto } from './dto/suspend-user.dto';
import { RefundDto } from './dto/refund.dto';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Role } from '../common/enums/role.enum';

@Controller('admin')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN, Role.SUPPORT_ADMIN)
export class AdminController {
  constructor(private adminService: AdminService) {}

  @Get('analytics/summary')
  getAnalyticsSummary(@Query('sinceDays') sinceDays?: string) {
    return this.adminService.getAnalyticsSummary(sinceDays ? parseInt(sinceDays, 10) : undefined);
  }

  @Get('users')
  listUsers(
    @Query('role') role?: string,
    @Query('status') status?: string,
    @Query('q') q?: string,
  ) {
    return this.adminService.listUsers({ role, status, q });
  }

  // Suspension is the one action here restricted to full ADMIN — a Support
  // Admin can see everything above but shouldn't unilaterally lock an account.
  @Roles(Role.ADMIN)
  @Patch('users/:id/suspend')
  suspendUser(
    @CurrentUser() admin: { id: string },
    @Param('id') id: string,
    @Body() dto: SuspendUserDto,
  ) {
    return this.adminService.suspendUser(admin.id, id, dto);
  }

  @Roles(Role.ADMIN)
  @Patch('users/:id/reactivate')
  reactivateUser(@CurrentUser() admin: { id: string }, @Param('id') id: string) {
    return this.adminService.reactivateUser(admin.id, id);
  }

  @Get('products')
  listAllProducts(@Query('status') status?: string, @Query('storeId') storeId?: string) {
    return this.adminService.listAllProducts({ status, storeId });
  }

  @Get('services')
  listAllServices(@Query('status') status?: string, @Query('storeId') storeId?: string) {
    return this.adminService.listAllServices({ status, storeId });
  }

  @Get('orders')
  listAllOrders(@Query('status') status?: string) {
    return this.adminService.listAllOrders({ status });
  }

  @Get('bookings')
  listAllBookings(@Query('status') status?: string) {
    return this.adminService.listAllBookings({ status });
  }

  @Get('reviews')
  listAllReviews(@Query('status') status?: string) {
    return this.adminService.listAllReviews({ status });
  }

  // Refunds are a financial control — full ADMIN only, same as suspension.
  @Roles(Role.ADMIN)
  @Post('orders/:id/refund')
  refundOrder(@Param('id') id: string, @Body() dto: RefundDto) {
    return this.adminService.refundOrder(id, dto.amount);
  }

  @Roles(Role.ADMIN)
  @Post('bookings/:id/refund')
  refundBooking(@Param('id') id: string, @Body() dto: RefundDto) {
    return this.adminService.refundBooking(id, dto.amount);
  }
}
