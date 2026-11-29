import {
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { CurrentUser } from '../../../core/decorators/current-user.decorator.js';
import { SecuritySessionDto } from '../dto/two-factor.dto.js';
import type { AuthenticatedUser } from '../entities/authenticated-user.entity.js';
import { TwoFactorService } from '../services/two-factor.service.js';

@ApiTags('Security')
@Controller('security')
export class SecurityController {
  constructor(private readonly twoFactorService: TwoFactorService) {}

  @Get('sessions')
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Lista las sesiones activas (Refresh Tokens vigentes) del usuario autenticado',
  })
  @ApiOkResponse({ type: [SecuritySessionDto] })
  @ApiUnauthorizedResponse({ description: 'No autenticado' })
  listSessions(
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<SecuritySessionDto[]> {
    return this.twoFactorService.listSessions(user);
  }

  @Delete('sessions/:id')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Revoca una sesion activa especifica por su ID',
  })
  @ApiOkResponse({ description: 'Sesion revocada exitosamente' })
  revokeSession(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') sessionId: string,
  ): Promise<{ success: boolean; revokedCount: number }> {
    return this.twoFactorService.revokeSession(user, sessionId);
  }

  @Delete('sessions')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Revoca todas las sesiones activas del usuario',
  })
  @ApiOkResponse({ description: 'Todas las sesiones revocadas exitosamente' })
  revokeAllSessions(
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<{ success: boolean; revokedCount: number }> {
    return this.twoFactorService.revokeAllSessions(user);
  }
}
