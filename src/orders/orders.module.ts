import { Module } from '@nestjs/common';
import { OrdersService } from './orders.service';
import { OrdersController } from './orders.controller';
import { PaymentsController } from '../payments/payments.controller';
import { PrismaService } from '../prisma.service';
import { PaymentsModule } from '../payments/payments.module';
import { BookingsModule } from '../bookings/bookings.module';
import { FraudModule } from '../fraud/fraud.module';

@Module({
  imports: [PaymentsModule, BookingsModule, FraudModule],
  controllers: [OrdersController, PaymentsController],
  providers: [OrdersService, PrismaService],
  exports: [OrdersService],
})
export class OrdersModule {}
