import { Injectable } from '@nestjs/common';
import {
  AppointmentStatus,
  CampaignSource,
  CampaignStatus,
  PromotionSegment,
} from '@prisma/client';
import { PrismaService } from '../../../core/prisma/prisma.service.js';

export interface AudienceCustomerItem {
  id: string;
  fullName: string;
  phone: string;
  email: string | null;
  tags: string[];
  appointmentsCount: number;
  lastAppointmentAt: Date | null;
}

@Injectable()
export class PromotionsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async listCampaigns(tenantId: string) {
    const campaigns = await this.prisma.promotionCampaign.findMany({
      where: { tenantId },
      include: {
        discountRule: {
          select: {
            id: true,
            name: true,
            code: true,
            type: true,
            value: true,
            startsAt: true,
            endsAt: true,
            isActive: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });

    const recoveredCount = await this.prisma.appointment.count({
      where: {
        tenantId,
        recoveredFromSlot: true,
        status: { not: AppointmentStatus.CANCELLED },
      },
    });

    return campaigns.map((c) => ({
      ...c,
      discountRule: c.discountRule
        ? { ...c.discountRule, value: Number(c.discountRule.value) }
        : null,
      tenantRecoveredAppointments: recoveredCount,
    }));
  }

  async findById(tenantId: string, id: string) {
    return this.prisma.promotionCampaign.findFirst({
      where: { id, tenantId },
      include: { discountRule: true },
    });
  }

  async createCampaign(data: {
    tenantId: string;
    title: string;
    messageTemplate: string;
    discountRuleId?: string | null;
    targetSegment: PromotionSegment;
    slotStart?: Date | null;
    slotEnd?: Date | null;
    source: CampaignSource;
  }) {
    return this.prisma.promotionCampaign.create({
      data: {
        tenantId: data.tenantId,
        title: data.title,
        messageTemplate: data.messageTemplate,
        discountRuleId: data.discountRuleId ?? null,
        targetSegment: data.targetSegment,
        slotStart: data.slotStart ?? null,
        slotEnd: data.slotEnd ?? null,
        source: data.source,
        status: CampaignStatus.DRAFT,
      },
      include: { discountRule: true },
    });
  }

  async markCampaignSent(params: {
    id: string;
    recipientsCount: number;
    bookingsConverted: number;
  }) {
    return this.prisma.promotionCampaign.update({
      where: { id: params.id },
      data: {
        status: CampaignStatus.SENT,
        recipientsCount: params.recipientsCount,
        bookingsConverted: params.bookingsConverted,
        sentAt: new Date(),
      },
      include: { discountRule: true },
    });
  }

  async countRecoveredAppointmentsSince(
    tenantId: string,
    since?: Date | null,
  ): Promise<number> {
    return this.prisma.appointment.count({
      where: {
        tenantId,
        recoveredFromSlot: true,
        status: { not: AppointmentStatus.CANCELLED },
        ...(since ? { createdAt: { gte: since } } : {}),
      },
    });
  }

  async previewAudience(
    tenantId: string,
    filters: {
      segment: PromotionSegment;
      tag?: string;
      inactiveDays?: number;
      minAppointments?: number;
      customerIds?: string[];
    },
  ): Promise<AudienceCustomerItem[]> {
    const customers = await this.prisma.customer.findMany({
      where: {
        tenantId,
        ...(filters.customerIds && filters.customerIds.length > 0
          ? { id: { in: filters.customerIds } }
          : {}),
        ...(filters.tag?.trim()
          ? { tags: { has: filters.tag.trim() } }
          : {}),
      },
      include: {
        appointments: {
          where: { status: { not: AppointmentStatus.CANCELLED } },
          select: { startAt: true },
          orderBy: { startAt: 'desc' },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 250,
    });

    const inactiveDays = filters.inactiveDays ?? 30;
    const minAppointments = filters.minAppointments ?? 2;
    const cutoff = new Date(Date.now() - inactiveDays * 24 * 60 * 60 * 1000);

    const mapped: AudienceCustomerItem[] = customers.map((c) => ({
      id: c.id,
      fullName: c.fullName,
      phone: c.phone,
      email: c.email,
      tags: c.tags,
      appointmentsCount: c.appointments.length,
      lastAppointmentAt: c.appointments[0]?.startAt ?? null,
    }));

    switch (filters.segment) {
      case PromotionSegment.FREQUENT:
        return mapped.filter((c) => c.appointmentsCount >= minAppointments);
      case PromotionSegment.INACTIVE:
        return mapped.filter(
          (c) => !c.lastAppointmentAt || c.lastAppointmentAt < cutoff,
        );
      case PromotionSegment.CUSTOM:
        if (!filters.customerIds || filters.customerIds.length === 0) {
          return [];
        }
        return mapped;
      case PromotionSegment.ALL:
      default:
        return mapped;
    }
  }
}
