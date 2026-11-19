import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { TrustSafetyService } from './trust-safety.service';
import { CreateReportDto } from './dto/create-report.dto';
import { ResolveReportDto } from './dto/resolve-report.dto';
import { CreateDisputeDto } from './dto/create-dispute.dto';
import { ResolveDisputeDto } from './dto/resolve-dispute.dto';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Role } from '../common/enums/role.enum';

@Controller()
@UseGuards(JwtAuthGuard)
export class TrustSafetyController {
  constructor(private trustSafetyService: TrustSafetyService) {}

  // --- Reports — any authenticated user can file one ---
  @Post('reports')
  fileReport(@CurrentUser() user: { id: string }, @Body() dto: CreateReportDto) {
    return this.trustSafetyService.fileReport(user.id, dto);
  }

  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN, Role.SUPPORT_ADMIN)
  @Get('admin/reports')
  listReports(@Query('status') status?: string) {
    return this.trustSafetyService.listReportsForAdmin(status);
  }

  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN, Role.SUPPORT_ADMIN)
  @Patch('admin/reports/:id/resolve')
  resolveReport(
    @CurrentUser() admin: { id: string },
    @Param('id') id: string,
    @Body() dto: ResolveReportDto,
  ) {
    return this.trustSafetyService.resolveReport(admin.id, id, dto);
  }

  // --- Disputes — buyer-initiated, admin-resolved ---
  @Post('disputes')
  fileDispute(@CurrentUser() user: { id: string }, @Body() dto: CreateDisputeDto) {
    return this.trustSafetyService.fileDispute(user.id, dto);
  }

  @Get('disputes/mine')
  listMine(@CurrentUser() user: { id: string }) {
    return this.trustSafetyService.listMyDisputes(user.id);
  }

  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN, Role.SUPPORT_ADMIN)
  @Get('admin/disputes')
  listDisputes(@Query('status') status?: string) {
    return this.trustSafetyService.listDisputesForAdmin(status);
  }

  // Refund authority (RESOLVED_BUYER) is restricted to full ADMIN — same
  // reasoning as user suspension: a financial action, not a support-tier one.
  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN)
  @Patch('admin/disputes/:id/resolve')
  resolveDispute(
    @CurrentUser() admin: { id: string },
    @Param('id') id: string,
    @Body() dto: ResolveDisputeDto,
  ) {
    return this.trustSafetyService.resolveDispute(admin.id, id, dto);
  }
}
