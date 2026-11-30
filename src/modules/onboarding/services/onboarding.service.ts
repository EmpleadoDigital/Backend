import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PlanCode } from '@prisma/client';
import { PlanLimitReachedException } from '../../plans/errors/plan-limit-reached.exception.js';
import type {
  CompleteOnboardingDto,
  CompleteOnboardingResponseDto,
} from '../dto/onboarding.dto.js';
import {
  BUSINESS_TEMPLATES,
  type BusinessTemplate,
  type WeeklyWorkingHours,
} from '../entities/business-template.entity.js';
import { OnboardingRepository } from '../repositories/onboarding.repository.js';

const WEEK_DAYS: Array<keyof WeeklyWorkingHours> = [
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday',
];

@Injectable()
export class OnboardingService {
  constructor(private readonly onboardingRepository: OnboardingRepository) {}

  getTemplates(): BusinessTemplate[] {
    return BUSINESS_TEMPLATES;
  }

  async completeOnboarding(
    tenantId: string,
    dto: CompleteOnboardingDto,
  ): Promise<CompleteOnboardingResponseDto> {
    const tenant = await this.onboardingRepository.findTenantById(tenantId);
    if (!tenant) {
      throw new NotFoundException('Negocio no encontrado');
    }

    if (tenant.onboardingCompleted) {
      throw new ConflictException('El onboarding inicial ya fue completado');
    }

    const template = BUSINESS_TEMPLATES.find(
      (item) => item.businessType === dto.businessType,
    );
    if (!template) {
      throw new BadRequestException('Plantilla de giro no valida');
    }

    const customerLabel = dto.customerLabel?.trim() || template.customerLabel;
    const resourceLabel = dto.resourceLabel?.trim() || template.resourceLabel;
    const workingHours = dto.workingHours ?? template.defaultWorkingHours;
    this.validateWorkingHours(workingHours);

    const resourcesToCreate = (dto.resources ?? template.defaultResources).map(
      (res) => ({
        name: res.name.trim(),
        color: res.color ?? '#FFC93C',
      }),
    );

    const servicesToCreate = (dto.services ?? template.defaultServices).map(
      (srv) => {
        if (
          srv.depositAmount !== undefined &&
          srv.depositAmount !== null &&
          srv.depositAmount > srv.price
        ) {
          throw new BadRequestException(
            `El anticipo de '${srv.name}' no puede ser mayor al precio`,
          );
        }
        return {
          name: srv.name.trim(),
          description: srv.description?.trim() ?? '',
          durationMin: srv.durationMin,
          bufferMin: srv.bufferMin ?? 0,
          price: srv.price,
          depositAmount: srv.depositAmount ?? null,
          color: srv.color ?? '#2B2D31',
        };
      },
    );

    const plan = tenant.subscription?.plan;
    if (plan) {
      const totalAfter = tenant._count.resources + resourcesToCreate.length;
      if (totalAfter > plan.maxResources) {
        const requiredPlan =
          plan.code === PlanCode.FREE ? PlanCode.BASIC : PlanCode.PRO;
        throw new PlanLimitReachedException({
          feature: 'resources',
          currentPlan: plan.code,
          requiredPlan,
          currentUsage: totalAfter,
          limit: plan.maxResources,
          message: `El plan ${plan.code} permite hasta ${plan.maxResources} recursos iniciales`,
        });
      }
    }

    const result = await this.onboardingRepository.completeOnboardingTransaction(
      {
        tenantId,
        businessType: dto.businessType,
        customerLabel,
        resourceLabel,
        workingHours,
        resources: resourcesToCreate,
        services: servicesToCreate,
      },
    );

    return {
      tenantId: result.tenant.id,
      businessType: result.tenant.businessType,
      customerLabel: result.tenant.customerLabel,
      resourceLabel: result.tenant.resourceLabel,
      onboardingCompleted: result.tenant.onboardingCompleted,
      resourcesCreated: result.resourcesCreated,
      servicesCreated: result.servicesCreated,
    };
  }

  private validateWorkingHours(hours: WeeklyWorkingHours): void {
    for (const day of WEEK_DAYS) {
      const slots = hours[day];
      if (!Array.isArray(slots)) {
        throw new BadRequestException(`Horario invalido para el dia '${day}'`);
      }
      for (const slot of slots) {
        if (
          !/^([01]\d|2[0-3]):[0-5]\d$/.test(slot.start) ||
          !/^([01]\d|2[0-3]):[0-5]\d$/.test(slot.end) ||
          slot.start >= slot.end
        ) {
          throw new BadRequestException(
            `Rango horario invalido en '${day}': ${slot.start} - ${slot.end}`,
          );
        }
      }
    }
  }
}
