import { Module } from '@nestjs/common';
import { FraudCheckService } from './fraud-check.service';

@Module({
  providers: [FraudCheckService],
  exports: [FraudCheckService],
})
export class FraudModule {}
