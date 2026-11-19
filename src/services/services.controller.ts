import { Body, Controller, Delete, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ServicesService } from './services.service';
import { CreateServiceDto } from './dto/create-service.dto';
import { UpdateServiceDto, UpdateServiceStatusDto } from './dto/update-service.dto';
import { ServiceAvailabilityDto } from './dto/service-availability.dto';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Role } from '../common/enums/role.enum';

@Controller('services')
export class ServicesController {
  constructor(private servicesService: ServicesService) {}

  @Get()
  search(
    @Query('categoryId') categoryId?: string,
    @Query('storeId') storeId?: string,
    @Query('q') q?: string,
    @Query('locationType') locationType?: string,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
  ) {
    return this.servicesService.search({
      categoryId,
      storeId,
      q,
      locationType,
      limit: limit ? parseInt(limit, 10) : undefined,
      offset: offset ? parseInt(offset, 10) : undefined,
    });
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SELLER, Role.BUYER_SELLER, Role.ADMIN)
  @Get('mine')
  findMine(@CurrentUser() user: { id: string }) {
    return this.servicesService.findMineForSeller(user.id);
  }

  @Get(':slug')
  findBySlug(@Param('slug') slug: string) {
    return this.servicesService.findBySlug(slug);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SELLER, Role.BUYER_SELLER, Role.ADMIN)
  @Post()
  create(@CurrentUser() user: { id: string }, @Body() dto: CreateServiceDto) {
    return this.servicesService.create(user.id, dto);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SELLER, Role.BUYER_SELLER, Role.ADMIN, Role.SUPPORT_ADMIN)
  @Patch(':id')
  update(
    @Param('id') id: string,
    @CurrentUser() user: { id: string; role: Role },
    @Body() dto: UpdateServiceDto,
  ) {
    return this.servicesService.update(id, user.id, user.role, dto);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SELLER, Role.BUYER_SELLER, Role.ADMIN, Role.SUPPORT_ADMIN)
  @Patch(':id/status')
  updateStatus(
    @Param('id') id: string,
    @CurrentUser() user: { id: string; role: Role },
    @Body() dto: UpdateServiceStatusDto,
  ) {
    return this.servicesService.updateStatus(id, user.id, user.role, dto);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SELLER, Role.BUYER_SELLER, Role.ADMIN, Role.SUPPORT_ADMIN)
  @Patch(':id/availability')
  replaceAvailability(
    @Param('id') id: string,
    @CurrentUser() user: { id: string; role: Role },
    @Body() body: { slots: ServiceAvailabilityDto[] },
  ) {
    return this.servicesService.replaceAvailability(id, user.id, user.role, body.slots);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SELLER, Role.BUYER_SELLER, Role.ADMIN, Role.SUPPORT_ADMIN)
  @Delete(':id')
  remove(@Param('id') id: string, @CurrentUser() user: { id: string; role: Role }) {
    return this.servicesService.remove(id, user.id, user.role);
  }
}
