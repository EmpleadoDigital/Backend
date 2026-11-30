import { Global, Module } from '@nestjs/common';
import { AppointmentsModule } from '../appointments/appointments.module.js';
import { AgentExecutionLogRepository } from './repositories/agent-execution-log.repository.js';
import { GeminiAgentService } from './services/gemini-agent.service.js';
import { CopilotToolsExecutor } from './tools/copilot-tools.executor.js';

@Global()
@Module({
  imports: [AppointmentsModule],
  providers: [
    AgentExecutionLogRepository,
    GeminiAgentService,
    CopilotToolsExecutor,
  ],
  exports: [
    AgentExecutionLogRepository,
    GeminiAgentService,
    CopilotToolsExecutor,
  ],
})
export class CopilotModule {}
