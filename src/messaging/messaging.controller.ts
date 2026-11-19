import { Body, Controller, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { MessagingService } from './messaging.service';
import { StartConversationDto, SendMessageDto } from './dto/messaging.dto';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';

@Controller('messaging')
@UseGuards(JwtAuthGuard)
export class MessagingController {
  constructor(private messagingService: MessagingService) {}

  @Post('conversations')
  start(@CurrentUser() user: { id: string }, @Body() dto: StartConversationDto) {
    return this.messagingService.startOrContinue(user.id, dto);
  }

  @Get('conversations')
  listMineAsBuyer(@CurrentUser() user: { id: string }) {
    return this.messagingService.listMineAsBuyer(user.id);
  }

  @Get('conversations/seller')
  listMineAsSeller(@CurrentUser() user: { id: string }) {
    return this.messagingService.listMineAsSeller(user.id);
  }

  @Get('conversations/:id')
  getConversation(@CurrentUser() user: { id: string }, @Param('id') id: string) {
    return this.messagingService.getConversation(user.id, id);
  }

  @Post('conversations/:id/messages')
  sendMessage(
    @CurrentUser() user: { id: string },
    @Param('id') id: string,
    @Body() dto: SendMessageDto,
  ) {
    return this.messagingService.sendMessage(user.id, id, dto);
  }

  @Patch('conversations/:id/block')
  block(@CurrentUser() user: { id: string }, @Param('id') id: string) {
    return this.messagingService.setBlocked(user.id, id, true);
  }

  @Patch('conversations/:id/unblock')
  unblock(@CurrentUser() user: { id: string }, @Param('id') id: string) {
    return this.messagingService.setBlocked(user.id, id, false);
  }
}
