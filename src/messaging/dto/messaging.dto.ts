import { IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';

export class StartConversationDto {
  @IsUUID()
  storeId: string;

  @IsOptional()
  @IsUUID()
  orderId?: string;

  @IsOptional()
  @IsUUID()
  bookingId?: string;

  @IsString()
  @MaxLength(4000)
  message: string;
}

export class SendMessageDto {
  @IsString()
  @MaxLength(4000)
  body: string;

  @IsOptional()
  @IsString()
  attachmentUrl?: string;
}
