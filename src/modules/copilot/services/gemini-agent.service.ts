import {
  BadGatewayException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { GoogleGenAI, type Content, type Part } from '@google/genai';
import { AppConfigService } from '../../../core/config/app-config.service.js';
import { AgentExecutionLogRepository } from '../repositories/agent-execution-log.repository.js';
import type {
  CopilotToolCallRecord,
  GeminiAgentRunOptions,
  GeminiAgentRunResult,
  WhatsAppInboundClassification,
} from '../types/copilot.types.js';

const MAX_TOOL_ITERATIONS = 6;
const GEMINI_TIMEOUT_MS = 35_000;

@Injectable()
export class GeminiAgentService {
  private readonly logger = new Logger(GeminiAgentService.name);

  constructor(
    private readonly appConfig: AppConfigService,
    private readonly executionLogRepo: AgentExecutionLogRepository,
  ) {}

  private createClient(): GoogleGenAI {
    const apiKey = this.appConfig.geminiApiKey;
    if (!apiKey) {
      throw new ServiceUnavailableException(
        'GEMINI_API_KEY no esta configurada en el entorno',
      );
    }
    return new GoogleGenAI({ apiKey });
  }

  async runWithTools(
    options: GeminiAgentRunOptions,
  ): Promise<GeminiAgentRunResult & { logId: string }> {
    const ai = this.createClient();
    const model = this.appConfig.geminiModel || 'gemini-2.5-flash';
    const toolsCalled: CopilotToolCallRecord[] = [];
    let inputTokens = 0;
    let outputTokens = 0;

    const contents: Content[] = [
      {
        role: 'user',
        parts: [{ text: options.userPrompt }],
      },
    ];

    let finalText = '';

    for (let iteration = 0; iteration < MAX_TOOL_ITERATIONS; iteration++) {
      const response = await this.generateWithRetryAndFallback(ai, model, {
        contents,
        systemInstruction: options.systemInstruction,
        toolDeclarations: options.toolDeclarations,
        responseMimeType: options.responseMimeType,
      });

      inputTokens += response.usageMetadata?.promptTokenCount ?? 0;
      outputTokens += response.usageMetadata?.candidatesTokenCount ?? 0;

      const functionCalls = response.functionCalls;
      if (!functionCalls || functionCalls.length === 0) {
        finalText = response.text ?? '';
        break;
      }

      if (!options.executeTool) {
        finalText = response.text ?? '';
        break;
      }

      const modelParts = response.candidates?.[0]?.content?.parts;
      if (modelParts && modelParts.length > 0) {
        contents.push({ role: 'model', parts: modelParts });
      }

      const responseParts: Part[] = [];
      for (const call of functionCalls) {
        const toolName = call.name ?? 'unknown_tool';
        const args = (call.args as Record<string, unknown>) ?? {};
        let toolResult: unknown;

        try {
          toolResult = await options.executeTool(toolName, args);
          toolsCalled.push({
            name: toolName,
            args,
            resultSummary: 'ok',
          });
        } catch (error: unknown) {
          const msg =
            error instanceof Error ? error.message : 'Error ejecutando tool';
          toolResult = { error: msg };
          toolsCalled.push({
            name: toolName,
            args,
            resultSummary: `error: ${msg}`,
          });
        }

        responseParts.push({
          functionResponse: {
            name: toolName,
            response: { result: toolResult },
          },
        });
      }

      contents.push({ role: 'user', parts: responseParts });
    }

    const parsedJson = this.tryParseJson(finalText);

    const log = await this.executionLogRepo.recordExecution({
      tenantId: options.tenantId,
      planId: options.planId,
      model,
      toolsCalled,
      inputTokens,
      outputTokens,
      executionResult: parsedJson ?? { rawText: finalText.slice(0, 2000) },
      incrementQuota: options.incrementQuota ?? true,
    });

    return {
      text: finalText,
      parsedJson,
      toolsCalled,
      inputTokens,
      outputTokens,
      model,
      logId: log.id,
    };
  }

  async classifyWhatsAppInbound(params: {
    tenantId: string;
    businessName: string;
    customerName: string;
    messageText: string;
    upcomingAppointmentSummary?: string;
  }): Promise<WhatsAppInboundClassification> {
    const systemInstruction = [
      'Eres un clasificador NLU para mensajes entrantes de WhatsApp de un negocio local.',
      'Responde UNICAMENTE en JSON valido con las claves:',
      'intent ("CONFIRM" | "CANCEL" | "RESCHEDULE" | "COMPLAINT" | "HUMAN_HANDOFF" | "QUESTION" | "OTHER"),',
      'confidence (numero entre 0 y 1),',
      'shouldEscalate (booleano),',
      'escalationReason (string o null),',
      'suggestedReply (string corto y cordial en espanol o null).',
      'Reglas: si hay queja, molestia, peticion explicita de hablar con humano/persona/dueno, o confidence < 0.72, marca shouldEscalate=true.',
    ].join(' ');

    const userPrompt = [
      `Negocio: ${params.businessName}`,
      `Cliente: ${params.customerName}`,
      params.upcomingAppointmentSummary
        ? `Proxima cita: ${params.upcomingAppointmentSummary}`
        : 'Sin cita proxima registrada.',
      `Mensaje recibido: "${params.messageText}"`,
    ].join('\n');

    try {
      const result = await this.runWithTools({
        tenantId: params.tenantId,
        systemInstruction,
        userPrompt,
        responseMimeType: 'application/json',
        incrementQuota: false,
      });

      const data = result.parsedJson;
      if (!data) {
        return {
          intent: 'OTHER',
          confidence: 0.4,
          shouldEscalate: true,
          escalationReason: 'No se pudo interpretar la respuesta del modelo',
          suggestedReply: null,
        };
      }

      const confidence =
        typeof data.confidence === 'number' ? data.confidence : 0.5;
      const shouldEscalate =
        Boolean(data.shouldEscalate) || confidence < 0.72;

      return {
        intent: (data.intent as WhatsAppInboundClassification['intent']) ?? 'OTHER',
        confidence,
        shouldEscalate,
        escalationReason:
          typeof data.escalationReason === 'string'
            ? data.escalationReason
            : shouldEscalate
              ? 'Baja confianza o solicitud de atencion humana'
              : null,
        suggestedReply:
          typeof data.suggestedReply === 'string' ? data.suggestedReply : null,
      };
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Error desconocido';
      this.logger.warn(`Fallo clasificacion NLU con Gemini: ${msg}`);
      return {
        intent: 'OTHER',
        confidence: 0,
        shouldEscalate: true,
        escalationReason: 'Error al consultar NLU; escalado a atencion humana',
        suggestedReply: null,
      };
    }
  }

  private async generateWithRetryAndFallback(
    ai: GoogleGenAI,
    primaryModel: string,
    params: {
      contents: Content[];
      systemInstruction: string;
      toolDeclarations?: GeminiAgentRunOptions['toolDeclarations'];
      responseMimeType?: string;
    },
  ) {
    const modelsToTry =
      primaryModel === 'gemini-2.5-flash'
        ? [primaryModel, primaryModel]
        : [primaryModel, primaryModel, 'gemini-2.5-flash'];

    let lastError: unknown;
    for (let idx = 0; idx < modelsToTry.length; idx++) {
      const candidateModel = modelsToTry[idx];
      try {
        return await this.callWithTimeout(
          ai.models.generateContent({
            model: candidateModel,
            contents: params.contents,
            config: {
              systemInstruction: params.systemInstruction,
              ...(params.toolDeclarations && params.toolDeclarations.length > 0
                ? {
                    tools: [{ functionDeclarations: params.toolDeclarations }],
                  }
                : {}),
              ...(params.responseMimeType
                ? { responseMimeType: params.responseMimeType }
                : {}),
            },
          }),
        );
      } catch (error: unknown) {
        lastError = error;
        const msg = error instanceof Error ? error.message : String(error);
        const isTransient503 =
          msg.includes('503') ||
          msg.includes('UNAVAILABLE') ||
          msg.toLowerCase().includes('high demand');

        if (!isTransient503 || idx === modelsToTry.length - 1) {
          if (isTransient503) {
            throw new ServiceUnavailableException(
              'Google Gemini esta experimentando alta demanda temporalmente (503). Intenta de nuevo en unos segundos.',
            );
          }
          throw error;
        }

        this.logger.warn(
          `Gemini ${candidateModel} devolvio 503; reintentando (${idx + 1}/${modelsToTry.length - 1})...`,
        );
        await new Promise((resolve) => setTimeout(resolve, 1200));
      }
    }

    throw lastError;
  }

  private async callWithTimeout<T>(promise: Promise<T>): Promise<T> {
    let timer: NodeJS.Timeout | undefined;
    try {
      return await Promise.race([
        promise,
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            reject(
              new BadGatewayException(
                'Tiempo de espera agotado al consultar Google Gemini API',
              ),
            );
          }, GEMINI_TIMEOUT_MS);
        }),
      ]);
    } catch (error: unknown) {
      if (error instanceof BadGatewayException || error instanceof ServiceUnavailableException) {
        throw error;
      }
      const msg =
        error instanceof Error ? error.message : 'Error en Google Gemini API';
      throw new BadGatewayException(`Error al consultar Google Gemini: ${msg}`);
    } finally {
      if (timer) {
        clearTimeout(timer);
      }
    }
  }

  private tryParseJson(raw: string): Record<string, unknown> | null {
    const cleaned = raw
      .trim()
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();

    if (!cleaned) {
      return null;
    }

    try {
      const parsed: unknown = JSON.parse(cleaned);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
      return null;
    } catch {
      return null;
    }
  }
}
