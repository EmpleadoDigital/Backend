import { Global, Module } from '@nestjs/common';
import { AgentExecutionLogRepository } from './repositories/agent-execution-log.repository.js';
import { GeminiAgentService } from './services/gemini-agent.service.js';

@Global()
@Module({
  providers: [AgentExecutionLogRepository, GeminiAgentService],
  exports: [AgentExecutionLogRepository, GeminiAgentService],
})
export class CopilotModule {}
