import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { AppModule } from './app.module';

async function bootstrap() {
  // rawBody: true keeps the unparsed request bytes on req.rawBody — payment
  // webhook signatures are computed over those exact bytes, so re-serialized
  // JSON would never match.
  const app = await NestFactory.create(AppModule, { rawBody: true });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true, // strips unknown fields — first line of input-validation defense
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  // Behind the hosting platform's proxy, trust one hop so req.ip is the real
  // client (X-Forwarded-For). Without this the rate limiter would count every
  // user as the proxy's single address.
  app.getHttpAdapter().getInstance().set('trust proxy', 1);

  app.enableCors({ origin: process.env.CORS_ORIGIN?.split(',') ?? '*' });

  const port = process.env.PORT ?? 3000;
  await app.listen(port);
  console.log(`Marketplace API listening on port ${port}`);
}
bootstrap();
