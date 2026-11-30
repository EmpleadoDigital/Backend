import {
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Post,
  Query,
} from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '../../../core/decorators/public.decorator.js';
import {
  GoogleCalendarConnectionResponseDto,
  OAuthCallbackQueryDto,
} from '../dto/google-calendar.dto.js';
import { GoogleCalendarService } from '../services/google-calendar.service.js';

@ApiTags('Google Calendar')
@Controller()
export class GoogleCalendarWebhookController {
  constructor(
    private readonly googleCalendarService: GoogleCalendarService,
  ) {}

  @Public()
  @Get('integrations/google-calendar/callback')
  @ApiOperation({
    summary:
      'Callback OAuth2 publico de Google Calendar (valida firma HMAC de state)',
  })
  @ApiOkResponse({ type: GoogleCalendarConnectionResponseDto })
  handleCallback(
    @Query() query: OAuthCallbackQueryDto,
  ): Promise<GoogleCalendarConnectionResponseDto> {
    return this.googleCalendarService.handleOAuthCallback(query);
  }

  @Public()
  @Post('webhooks/google-calendar')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Webhook Push de Google Calendar (valida X-Goog-Channel-Token)',
  })
  handleWebhook(
    @Headers('x-goog-channel-id') channelId?: string,
    @Headers('x-goog-channel-token') channelToken?: string,
    @Headers('x-goog-resource-state') resourceState?: string,
  ): Promise<{ accepted: boolean; synced: boolean }> {
    return this.googleCalendarService.handlePushWebhook({
      channelId,
      channelToken,
      resourceState,
    });
  }
}
