import { Controller, Get, NotFoundException, Param } from '@nestjs/common';
import { StoresService } from './stores.service';

@Controller('stores')
export class StoresController {
  constructor(private storesService: StoresService) {}

  @Get(':slug')
  async findBySlug(@Param('slug') slug: string) {
    const store = await this.storesService.findPublicBySlug(slug);
    if (!store) throw new NotFoundException('Store not found');
    return store;
  }
}
