import { Global, Module } from '@nestjs/common';
import { AppointmentsModule } from '../appointments/appointments.module.js';
import { CopilotController } from './controllers/copilot.controller.js';
import { AgentExecutionLogRepository } from './repositories/agent-execution-log.repository.js';
import { CopilotRepository } from './repositories/copilot.repository.js';
import { CopilotOrchestratorService } from './services/copilot-orchestrator.service.js';
import { GeminiAgentService } from './services/gemini-agent.service.js';
import { CopilotToolsExecutor } from './tools/copilot-tools.executor.js';

@Global()
@Module({
  imports: [AppointmentsModule],
  controllers: [CopilotController],
  providers: [
    AgentExecutionLogRepository,
    CopilotRepository,
    GeminiAgentService,
    CopilotToolsExecutor,
    CopilotOrchestratorService,
  ],
  exports: [
    AgentExecutionLogRepository,
    CopilotRepository,
    GeminiAgentService,
    CopilotToolsExecutor,
    CopilotOrchestratorService,
  ],
})
export class CopilotModule {}
