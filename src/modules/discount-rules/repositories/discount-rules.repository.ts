import { Injectable } from '@nestjs/common';
import {
  DiscountScope,
  type DiscountRule,
  type DiscountType,
  type Prisma,
} from '@prisma/client';
import { PrismaService } from '../../../core/prisma/prisma.service.js';
import type { DiscountRuleQueryDto } from '../dto/discount-rules.dto.js';

@Injectable()
export class DiscountRulesRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findMany(
    tenantId: string,
    query: DiscountRuleQueryDto,
  ): Promise<DiscountRule[]> {
    return this.prisma.discountRule.findMany({
      where: {
        tenantId,
        ...(query.activeOnly ? { isActive: true } : {}),
        ...(query.scope ? { applicableScope: query.scope } : {}),
      },
      orderBy: [{ isActive: 'desc' }, { startsAt: 'desc' }],
    });
  }

  async findActiveForNow(
    tenantId: string,
    now: Date,
    scope?: DiscountScope,
  ): Promise<DiscountRule[]> {
    return this.prisma.discountRule.findMany({
      where: {
        tenantId,
        isActive: true,
        startsAt: { lte: now },
        endsAt: { gte: now },
        ...(scope && scope !== DiscountScope.ALL
          ? { applicableScope: { in: [DiscountScope.ALL, scope] } }
          : {}),
      },
      orderBy: { endsAt: 'asc' },
    });
  }

  async findById(tenantId: string, id: string): Promise<DiscountRule | null> {
    return this.prisma.discountRule.findFirst({
      where: { id, tenantId },
    });
  }

  async findByCode(
    tenantId: string,
    code: string,
    excludeId?: string,
  ): Promise<DiscountRule | null> {
    return this.prisma.discountRule.findFirst({
      where: {
        tenantId,
        code,
        ...(excludeId ? { id: { not: excludeId } } : {}),
      },
    });
  }

  async create(data: {
    tenantId: string;
    name: string;
    code: string | null;
    type: DiscountType;
    value: number;
    startsAt: Date;
    endsAt: Date;
    isActive: boolean;
    applicableScope: DiscountScope;
  }): Promise<DiscountRule> {
    return this.prisma.discountRule.create({
      data,
    });
  }

  async update(
    tenantId: string,
    id: string,
    data: Prisma.DiscountRuleUpdateManyMutationInput,
  ): Promise<DiscountRule> {
    await this.prisma.discountRule.updateMany({
      where: { id, tenantId },
      data,
    });
    const updated = await this.findById(tenantId, id);
    if (!updated) {
      throw new Error('Regla de descuento no encontrada tras actualizacion');
    }
    return updated;
  }
}
