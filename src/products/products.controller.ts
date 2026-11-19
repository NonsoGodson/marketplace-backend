import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ProductsService } from './products.service';
import { CreateProductDto } from './dto/create-product.dto';
import { UpdateProductDto, UpdateProductStatusDto } from './dto/update-product.dto';
import { SearchProductsDto } from './dto/search-products.dto';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Role } from '../common/enums/role.enum';

@Controller('products')
export class ProductsController {
  constructor(private productsService: ProductsService) {}

  // Public search/listing — the buyer-facing discovery endpoint.
  @Get()
  search(@Query() dto: SearchProductsDto) {
    return this.productsService.search(dto);
  }

  // Seller's own listings (any status), for their dashboard — must come
  // before ':slug' so "mine" isn't parsed as a slug.
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SELLER, Role.BUYER_SELLER, Role.ADMIN)
  @Get('mine')
  findMine(@CurrentUser() user: { id: string }) {
    return this.productsService.findMineForSeller(user.id);
  }

  @Get(':slug')
  findBySlug(@Param('slug') slug: string) {
    return this.productsService.findBySlug(slug);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SELLER, Role.BUYER_SELLER, Role.ADMIN)
  @Post()
  create(@CurrentUser() user: { id: string }, @Body() dto: CreateProductDto) {
    return this.productsService.create(user.id, dto);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SELLER, Role.BUYER_SELLER, Role.ADMIN, Role.SUPPORT_ADMIN)
  @Patch(':id')
  update(
    @Param('id') id: string,
    @CurrentUser() user: { id: string; role: Role },
    @Body() dto: UpdateProductDto,
  ) {
    return this.productsService.update(id, user.id, user.role, dto);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SELLER, Role.BUYER_SELLER, Role.ADMIN, Role.SUPPORT_ADMIN)
  @Patch(':id/status')
  updateStatus(
    @Param('id') id: string,
    @CurrentUser() user: { id: string; role: Role },
    @Body() dto: UpdateProductStatusDto,
  ) {
    return this.productsService.updateStatus(id, user.id, user.role, dto);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SELLER, Role.BUYER_SELLER, Role.ADMIN, Role.SUPPORT_ADMIN)
  @Delete(':id')
  remove(@Param('id') id: string, @CurrentUser() user: { id: string; role: Role }) {
    return this.productsService.remove(id, user.id, user.role);
  }
}
