import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { SellersService } from './sellers.service';
import { SubmitOnboardingDto } from './dto/submit-onboarding.dto';
import { RejectOnboardingDto, RegisterPayoutAccountDto } from './dto/review-onboarding.dto';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Role } from '../common/enums/role.enum';

@Controller('sellers')
@UseGuards(JwtAuthGuard) // every endpoint here requires at least a logged-in user
export class SellersController {
  constructor(private sellersService: SellersService) {}

  @Get('me')
  getMyStore(@CurrentUser() user: { id: string }) {
    return this.sellersService.getMyStore(user.id);
  }

  @Get('dashboard/summary')
  getDashboardSummary(@CurrentUser() user: { id: string }) {
    return this.sellersService.getDashboardSummary(user.id);
  }

  @Get('dashboard/calendar')
  getDashboardCalendar(
    @CurrentUser() user: { id: string },
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.sellersService.getDashboardCalendar(user.id, from, to);
  }

  // Any authenticated buyer can apply to become a seller — no separate account needed.
  @Post('onboarding')
  submit(@CurrentUser() user: { id: string }, @Body() dto: SubmitOnboardingDto) {
    return this.sellersService.submit(user.id, dto);
  }

  @Patch('me')
  updateProfile(@CurrentUser() user: { id: string }, @Body() dto: Partial<SubmitOnboardingDto>) {
    return this.sellersService.updateProfile(user.id, dto);
  }

  @Post('me/payout-account')
  registerPayoutAccount(
    @CurrentUser() user: { id: string },
    @Body() dto: RegisterPayoutAccountDto,
  ) {
    return this.sellersService.registerPayoutAccount(user.id, dto);
  }

  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN, Role.SUPPORT_ADMIN)
  @Get('onboarding/pending')
  listPending() {
    return this.sellersService.listPendingForAdmin();
  }

  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN, Role.SUPPORT_ADMIN)
  @Post('onboarding/:storeId/approve')
  approve(@Param('storeId') storeId: string, @CurrentUser() admin: { id: string }) {
    return this.sellersService.approve(storeId, admin.id);
  }

  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN, Role.SUPPORT_ADMIN)
  @Post('onboarding/:storeId/reject')
  reject(
    @Param('storeId') storeId: string,
    @CurrentUser() admin: { id: string },
    @Body() dto: RejectOnboardingDto,
  ) {
    return this.sellersService.reject(storeId, admin.id, dto);
  }
}
