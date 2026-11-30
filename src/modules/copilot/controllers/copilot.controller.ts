import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import { CurrentUser } from '../../../core/decorators/current-user.decorator.js';
import { Roles } from '../../../core/decorators/roles.decorator.js';
import type { AuthenticatedUser } from '../../auth/entities/authenticated-user.entity.js';
import { CheckQuota, RequiresFeature } from '../../plans/decorators/index.js';
import { PlanGuard } from '../../plans/guards/plan.guard.js';
import { CopilotChatDto, ExecuteCopilotPlanDto } from '../dto/copilot.dto.js';
import { CopilotExecutorService } from '../services/copilot-executor.service.js';
import { CopilotOrchestratorService } from '../services/copilot-orchestrator.service.js';

@ApiTags('Copilot')
@ApiBearerAuth()
@Roles(UserRole.OWNER)
@UseGuards(PlanGuard)
@RequiresFeature('copilot_basic')
@Controller('copilot')
export class CopilotController {
  constructor(
    private readonly orchestrator: CopilotOrchestratorService,
    private readonly executor: CopilotExecutorService,
  ) {}

  private requireTenantId(user: AuthenticatedUser): string {
    if (!user.tenantId) {
      throw new ForbiddenException('Se requiere un negocio asociado');
    }
    return user.tenantId;
  }

  @Get('sessions')
  @ApiOperation({ summary: 'Listar sesiones del Copiloto Gemini del negocio' })
  listSessions(@CurrentUser() user: AuthenticatedUser) {
    return this.orchestrator.listSessions(
      this.requireTenantId(user),
      user.userId,
    );
  }

  @Get('sessions/:id')
  @ApiOperation({ summary: 'Obtener historial y planes de una sesion' })
  getSession(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') sessionId: string,
  ) {
    return this.orchestrator.getSessionDetail(
      this.requireTenantId(user),
      sessionId,
    );
  }

  @Post('chat')
  @CheckQuota('ai_requests')
  @ApiOperation({
    summary:
      'Enviar orden en lenguaje natural al Copiloto Gemini y generar CopilotActionPlan',
  })
  chat(@CurrentUser() user: AuthenticatedUser, @Body() dto: CopilotChatDto) {
    return this.orchestrator.chat(
      this.requireTenantId(user),
      user.userId,
      dto,
    );
  }

  @Post('plans/:id/execute')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Autorizar y ejecutar total o parcialmente un CopilotActionPlan en 1 clic',
  })
  executePlan(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') planId: string,
    @Body() dto: ExecuteCopilotPlanDto,
  ) {
    return this.executor.executePlan(
      this.requireTenantId(user),
      user.userId,
      planId,
      dto,
    );
  }

  @Post('plans/:id/reject')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Rechazar un CopilotActionPlan pendiente' })
  rejectPlan(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') planId: string,
  ) {
    return this.executor.rejectPlan(
      this.requireTenantId(user),
      user.userId,
      planId,
    );
  }
}
