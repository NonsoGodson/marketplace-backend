import { Module } from '@nestjs/common';
import { TrustSafetyService } from './trust-safety.service';
import { TrustSafetyController } from './trust-safety.controller';
import { PrismaService } from '../prisma.service';
import { OrdersModule } from '../orders/orders.module';
import { BookingsModule } from '../bookings/bookings.module';

@Module({
  imports: [OrdersModule, BookingsModule],
  controllers: [TrustSafetyController],
  providers: [TrustSafetyService, PrismaService],
})
export class TrustSafetyModule {}
