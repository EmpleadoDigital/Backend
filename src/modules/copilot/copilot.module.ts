import { Global, Module } from '@nestjs/common';
import { AppointmentsModule } from '../appointments/appointments.module.js';
import { PaymentsModule } from '../payments/payments.module.js';
import { WhatsAppModule } from '../whatsapp/whatsapp.module.js';
import { CopilotController } from './controllers/copilot.controller.js';
import { AgentExecutionLogRepository } from './repositories/agent-execution-log.repository.js';
import { CopilotRepository } from './repositories/copilot.repository.js';
import { CopilotExecutorService } from './services/copilot-executor.service.js';
import { CopilotOrchestratorService } from './services/copilot-orchestrator.service.js';
import { GeminiAgentService } from './services/gemini-agent.service.js';
import { CopilotToolsExecutor } from './tools/copilot-tools.executor.js';

@Global()
@Module({
  imports: [AppointmentsModule, WhatsAppModule, PaymentsModule],
  controllers: [CopilotController],
  providers: [
    AgentExecutionLogRepository,
    CopilotRepository,
    GeminiAgentService,
    CopilotToolsExecutor,
    CopilotOrchestratorService,
    CopilotExecutorService,
  ],
  exports: [
    AgentExecutionLogRepository,
    CopilotRepository,
    GeminiAgentService,
    CopilotToolsExecutor,
    CopilotOrchestratorService,
    CopilotExecutorService,
  ],
})
export class CopilotModule {}
