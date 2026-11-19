import { Body, Controller, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { OrdersService } from './orders.service';
import { UpdateSellerOrderStatusDto } from './dto/update-seller-order-status.dto';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';

@Controller('orders')
@UseGuards(JwtAuthGuard)
export class OrdersController {
  constructor(private ordersService: OrdersService) {}

  @Post('checkout')
  checkout(@CurrentUser() user: { id: string }) {
    return this.ordersService.checkout(user.id);
  }

  @Get('mine')
  findMine(@CurrentUser() user: { id: string }) {
    return this.ordersService.findMineForBuyer(user.id);
  }

  @Get('seller/mine')
  findMineForSeller(@CurrentUser() user: { id: string }) {
    return this.ordersService.findMineForSeller(user.id);
  }

  @Patch('seller/:sellerOrderId/status')
  updateSellerOrderStatus(
    @CurrentUser() user: { id: string },
    @Param('sellerOrderId') sellerOrderId: string,
    @Body() dto: UpdateSellerOrderStatusDto,
  ) {
    return this.ordersService.updateSellerOrderStatus(user.id, sellerOrderId, dto);
  }

  // Kept after the more specific routes above so ":id" doesn't swallow them.
  @Get(':id')
  findOne(@CurrentUser() user: { id: string }, @Param('id') id: string) {
    return this.ordersService.findOneForBuyer(user.id, id);
  }
}
