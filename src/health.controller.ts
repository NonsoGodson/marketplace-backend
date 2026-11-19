import { Controller, Get } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';

// Lightweight liveness check for the hosting platform (Railway/Render) — it
// deliberately does not touch the database, so a slow database wake-up can't
// make the platform think the app itself is down.
@SkipThrottle()
@Controller('health')
export class HealthController {
  @Get()
  check() {
    return { status: 'ok' };
  }
}
