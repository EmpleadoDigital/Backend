import { Injectable } from '@nestjs/common';
import { BusinessType, Prisma } from '@prisma/client';
import { PrismaService } from '../../../core/prisma/prisma.service.js';
import type {
  OnboardingResourceTemplate,
  OnboardingServiceTemplate,
  WeeklyWorkingHours,
} from '../entities/business-template.entity.js';

export interface CompleteOnboardingTxParams {
  tenantId: string;
  businessType: BusinessType;
  customerLabel: string;
  resourceLabel: string;
  workingHours: WeeklyWorkingHours;
  resources: OnboardingResourceTemplate[];
  services: OnboardingServiceTemplate[];
}

@Injectable()
export class OnboardingRepository {
  constructor(private readonly prisma: PrismaService) {}

  findTenantById(tenantId: string) {
    return this.prisma.tenant.findUnique({
      where: { id: tenantId },
      include: {
        subscription: {
          include: { plan: true },
        },
        _count: {
          select: {
            resources: { where: { isActive: true } },
            services: { where: { isActive: true } },
          },
        },
      },
    });
  }

  async completeOnboardingTransaction(params: CompleteOnboardingTxParams) {
    return this.prisma.$transaction(async (tx) => {
      const updatedTenant = await tx.tenant.update({
        where: { id: params.tenantId },
        data: {
          businessType: params.businessType,
          customerLabel: params.customerLabel,
          resourceLabel: params.resourceLabel,
          onboardingCompleted: true,
        },
      });

      const workingHoursJson = params.workingHours as unknown as Prisma.InputJsonValue;

      await tx.resource.createMany({
        data: params.resources.map((res) => ({
          tenantId: params.tenantId,
          name: res.name,
          typeLabel: params.resourceLabel,
          color: res.color,
          workingHoursJson,
          isActive: true,
        })),
      });

      await tx.service.createMany({
        data: params.services.map((srv) => ({
          tenantId: params.tenantId,
          name: srv.name,
          description: srv.description,
          durationMin: srv.durationMin,
          bufferMin: srv.bufferMin,
          price: srv.price,
          depositAmount: srv.depositAmount,
          color: srv.color,
          isActive: true,
        })),
      });

      return {
        tenant: updatedTenant,
        resourcesCreated: params.resources.length,
        servicesCreated: params.services.length,
      };
    });
  }
}
