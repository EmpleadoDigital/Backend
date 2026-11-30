import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { AppointmentStatus } from '@prisma/client';
import { PrismaService } from '../../../core/prisma/prisma.service.js';
import { REALTIME_EVENTS } from '../../../core/realtime/realtime-events.type.js';
import { RealtimeService } from '../../../core/realtime/realtime.service.js';
import { CalendarBridgeService } from '../../appointments/services/calendar-bridge.service.js';
import { GeminiAgentService } from '../../copilot/services/gemini-agent.service.js';
import type { InboundWhatsAppEvent } from '../entities/whatsapp.types.js';
import { MetaCloudApiService } from './meta-cloud-api.service.js';
import { WhatsAppInboundBridgeService } from './whatsapp-inbound-bridge.service.js';

@Injectable()
export class WhatsAppInboundProcessorService implements OnModuleInit {
  private readonly logger = new Logger(WhatsAppInboundProcessorService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly inboundBridge: WhatsAppInboundBridgeService,
    private readonly metaCloudApi: MetaCloudApiService,
    private readonly calendarBridge: CalendarBridgeService,
    private readonly geminiAgent: GeminiAgentService,
    private readonly realtimeService: RealtimeService,
  ) {}

  onModuleInit(): void {
    this.inboundBridge.registerInboundMessageHandler((event) =>
      this.handleInbound(event),
    );
  }

  async handleInbound(event: InboundWhatsAppEvent): Promise<void> {
    const conversation = await this.prisma.conversation.findUnique({
      where: { id: event.conversationId },
      include: {
        customer: { select: { id: true, fullName: true, phone: true } },
        tenant: {
          select: {
            id: true,
            name: true,
            addressText: true,
            latitude: true,
            longitude: true,
          },
        },
      },
    });

    if (!conversation) {
      return;
    }

    const buttonId = event.interactiveButtonId?.trim().toUpperCase() ?? null;
    if (buttonId === 'CONFIRMAR') {
      await this.handleConfirmAppointment(event, conversation);
      return;
    }
    if (buttonId === 'CANCELAR') {
      await this.handleCancelAppointment(event, conversation);
      return;
    }
    if (buttonId === 'REPROGRAMAR') {
      await this.escalateConversation(
        event,
        conversation.customer.fullName,
        'Cliente solicito reprogramar su cita desde WhatsApp',
        'Con gusto te ayudamos a reprogramar tu cita. En un momento te atendemos por este medio.',
      );
      return;
    }

    if (conversation.automationPaused) {
      return;
    }

    const upcoming = await this.findUpcomingAppointment(
      event.tenantId,
      event.customerId,
    );

    const classification = await this.geminiAgent.classifyWhatsAppInbound({
      tenantId: event.tenantId,
      businessName: conversation.tenant.name,
      customerName: conversation.customer.fullName,
      messageText: event.body,
      upcomingAppointmentSummary: upcoming
        ? `${upcoming.service.name} el ${upcoming.startAt.toISOString()}`
        : undefined,
    });

    if (classification.shouldEscalate) {
      await this.escalateConversation(
        event,
        conversation.customer.fullName,
        classification.escalationReason ??
          'Mensaje requiere atencion humana del negocio',
        null,
      );
      return;
    }

    if (classification.intent === 'CONFIRM' && upcoming) {
      await this.handleConfirmAppointment(event, conversation);
      return;
    }

    if (classification.intent === 'CANCEL' && upcoming) {
      await this.handleCancelAppointment(event, conversation);
      return;
    }

    if (classification.intent === 'RESCHEDULE') {
      await this.escalateConversation(
        event,
        conversation.customer.fullName,
        'Cliente solicito reprogramacion de cita por texto libre',
        classification.suggestedReply,
      );
      return;
    }

    if (classification.suggestedReply) {
      await this.safeSendText(
        event.tenantId,
        event.customerPhoneE164,
        classification.suggestedReply,
      );
    }
  }

  private async handleConfirmAppointment(
    event: InboundWhatsAppEvent,
    conversation: {
      customer: { fullName: string };
      tenant: {
        name: string;
        addressText: string | null;
        latitude: unknown;
        longitude: unknown;
      };
    },
  ): Promise<void> {
    const appointment = await this.findUpcomingAppointment(
      event.tenantId,
      event.customerId,
    );
    if (!appointment) {
      await this.safeSendText(
        event.tenantId,
        event.customerPhoneE164,
        `Hola ${conversation.customer.fullName}, gracias por tu mensaje. No encontramos una cita pendiente por confirmar.`,
      );
      return;
    }

    await this.prisma.appointment.update({
      where: { id: appointment.id },
      data: { status: AppointmentStatus.CONFIRMED },
    });

    this.calendarBridge.notifyAppointmentChanged(
      event.tenantId,
      appointment.id,
      'UPDATE',
    );

    this.realtimeService.emitToTenant(
      event.tenantId,
      REALTIME_EVENTS.APPOINTMENT_UPDATED,
      {
        appointmentId: appointment.id,
        status: AppointmentStatus.CONFIRMED,
      },
    );

    await this.safeSendText(
      event.tenantId,
      event.customerPhoneE164,
      `Tu cita de ${appointment.service.name} ha quedado CONFIRMADA. Te esperamos en ${conversation.tenant.name}.`,
    );

    if (
      conversation.tenant.latitude !== null &&
      conversation.tenant.latitude !== undefined &&
      conversation.tenant.longitude !== null &&
      conversation.tenant.longitude !== undefined
    ) {
      try {
        await this.metaCloudApi.sendLocation(event.tenantId, {
          to: event.customerPhoneE164,
          latitude: Number(conversation.tenant.latitude),
          longitude: Number(conversation.tenant.longitude),
          name: conversation.tenant.name,
          address: conversation.tenant.addressText ?? undefined,
        });
      } catch (error: unknown) {
        const msg =
          error instanceof Error ? error.message : 'Error enviando pin';
        this.logger.warn(`No se pudo enviar pin de ubicacion: ${msg}`);
      }
    }
  }

  private async handleCancelAppointment(
    event: InboundWhatsAppEvent,
    conversation: { customer: { fullName: string } },
  ): Promise<void> {
    const appointment = await this.findUpcomingAppointment(
      event.tenantId,
      event.customerId,
    );
    if (!appointment) {
      return;
    }

    await this.prisma.appointment.update({
      where: { id: appointment.id },
      data: { status: AppointmentStatus.CANCELLED },
    });

    this.calendarBridge.notifyAppointmentChanged(
      event.tenantId,
      appointment.id,
      'DELETE',
    );

    this.realtimeService.emitToTenant(
      event.tenantId,
      REALTIME_EVENTS.APPOINTMENT_UPDATED,
      {
        appointmentId: appointment.id,
        status: AppointmentStatus.CANCELLED,
      },
    );

    await this.safeSendText(
      event.tenantId,
      event.customerPhoneE164,
      `Hola ${conversation.customer.fullName}, hemos cancelado tu cita de ${appointment.service.name}. Cuando gustes agendar de nuevo, escribenos por aqui.`,
    );
  }

  private async escalateConversation(
    event: InboundWhatsAppEvent,
    customerName: string,
    reason: string,
    optionalReply: string | null,
  ): Promise<void> {
    await this.prisma.conversation.update({
      where: { id: event.conversationId },
      data: {
        automationPaused: true,
        escalationReason: reason,
        unreadCount: { increment: 1 },
      },
    });

    this.realtimeService.emitToTenant(
      event.tenantId,
      REALTIME_EVENTS.ESCALATION_CREATED,
      {
        conversationId: event.conversationId,
        customerId: event.customerId,
        customerName,
        customerPhone: event.customerPhoneE164,
        reason,
        messageBody: event.body,
      },
    );

    if (optionalReply) {
      await this.safeSendText(
        event.tenantId,
        event.customerPhoneE164,
        optionalReply,
      );
    }
  }

  private async findUpcomingAppointment(
    tenantId: string,
    customerId: string,
  ) {
    const windowStart = new Date(Date.now() - 2 * 60 * 60 * 1000);
    return this.prisma.appointment.findFirst({
      where: {
        tenantId,
        customerId,
        startAt: { gte: windowStart },
        status: {
          in: [
            AppointmentStatus.SCHEDULED,
            AppointmentStatus.CONFIRMATION_SENT,
          ],
        },
      },
      include: {
        service: { select: { name: true } },
      },
      orderBy: { startAt: 'asc' },
    });
  }

  private async safeSendText(
    tenantId: string,
    to: string,
    text: string,
  ): Promise<void> {
    try {
      await this.metaCloudApi.sendText(
        tenantId,
        { to, text },
        { enforce24hWindow: true },
      );
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Error enviando texto';
      this.logger.warn(`No se pudo responder por WhatsApp a ${to}: ${msg}`);
    }
  }
}
