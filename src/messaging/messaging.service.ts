import { ForbiddenException, Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import { StartConversationDto, SendMessageDto } from './dto/messaging.dto';

@Injectable()
export class MessagingService {
  constructor(private prisma: PrismaService) {}

  private async assertParticipant(conversationId: string, userId: string) {
    const conversation = await this.prisma.conversation.findUnique({
      where: { id: conversationId },
      include: { store: true },
    });
    if (!conversation) throw new NotFoundException('Conversation not found');
    const isBuyer = conversation.buyerId === userId;
    const isSeller = conversation.store.ownerId === userId;
    if (!isBuyer && !isSeller) throw new ForbiddenException('Not part of this conversation');
    return { conversation, isBuyer, isSeller };
  }

  // Reuses an existing thread for the same buyer+store+order/booking context
  // instead of spawning a new one every time someone hits "message seller".
  async startOrContinue(userId: string, dto: StartConversationDto) {
    const store = await this.prisma.store.findUnique({ where: { id: dto.storeId } });
    if (!store) throw new NotFoundException('Store not found');

    let conversation = await this.prisma.conversation.findFirst({
      where: {
        buyerId: userId,
        storeId: dto.storeId,
        orderId: dto.orderId ?? null,
        bookingId: dto.bookingId ?? null,
      },
    });

    if (!conversation) {
      conversation = await this.prisma.conversation.create({
        data: { buyerId: userId, storeId: dto.storeId, orderId: dto.orderId, bookingId: dto.bookingId },
      });
    } else if (conversation.blockedByBuyer || conversation.blockedBySeller) {
      throw new BadRequestException('This conversation has been blocked');
    }

    await this.prisma.message.create({
      data: { conversationId: conversation.id, senderId: userId, body: dto.message },
    });

    return this.prisma.conversation.findUnique({
      where: { id: conversation.id },
      include: { messages: { orderBy: { createdAt: 'asc' } } },
    });
  }

  async listMineAsBuyer(userId: string) {
    return this.prisma.conversation.findMany({
      where: { buyerId: userId },
      orderBy: { updatedAt: 'desc' },
      include: {
        store: { select: { businessName: true } },
        messages: { orderBy: { createdAt: 'desc' }, take: 1 },
      },
    });
  }

  async listMineAsSeller(userId: string) {
    const store = await this.prisma.store.findUnique({ where: { ownerId: userId } });
    if (!store) return [];
    return this.prisma.conversation.findMany({
      where: { storeId: store.id },
      orderBy: { updatedAt: 'desc' },
      include: {
        buyer: { select: { firstName: true, lastName: true } },
        messages: { orderBy: { createdAt: 'desc' }, take: 1 },
      },
    });
  }

  async getConversation(userId: string, conversationId: string) {
    const { conversation, isBuyer } = await this.assertParticipant(conversationId, userId);

    // Mark the other party's messages as read now that this user has opened the thread.
    await this.prisma.message.updateMany({
      where: { conversationId, senderId: { not: userId }, readAt: null },
      data: { readAt: new Date() },
    });

    return this.prisma.conversation.findUnique({
      where: { id: conversationId },
      include: { messages: { orderBy: { createdAt: 'asc' } } },
    });
  }

  async sendMessage(userId: string, conversationId: string, dto: SendMessageDto) {
    const { conversation, isBuyer, isSeller } = await this.assertParticipant(conversationId, userId);
    if ((isBuyer && conversation.blockedByBuyer) || (isSeller && conversation.blockedBySeller)) {
      throw new BadRequestException('You have blocked this conversation — unblock it to keep messaging');
    }
    if ((isBuyer && conversation.blockedBySeller) || (isSeller && conversation.blockedByBuyer)) {
      throw new BadRequestException('The other party has blocked this conversation');
    }

    await this.prisma.conversation.update({ where: { id: conversationId }, data: { updatedAt: new Date() } });
    return this.prisma.message.create({
      data: { conversationId, senderId: userId, body: dto.body, attachmentUrl: dto.attachmentUrl },
    });
  }

  async setBlocked(userId: string, conversationId: string, blocked: boolean) {
    const { isBuyer, isSeller } = await this.assertParticipant(conversationId, userId);
    return this.prisma.conversation.update({
      where: { id: conversationId },
      data: isBuyer ? { blockedByBuyer: blocked } : { blockedBySeller: blocked },
    });
  }
}
