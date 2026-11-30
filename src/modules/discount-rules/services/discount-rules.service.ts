import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  DiscountScope,
  DiscountType,
  type DiscountRule,
} from '@prisma/client';
import type {
  CreateDiscountRuleDto,
  DiscountRuleQueryDto,
  DiscountRuleResponseDto,
  UpdateDiscountRuleDto,
} from '../dto/discount-rules.dto.js';
import { DiscountRulesRepository } from '../repositories/discount-rules.repository.js';

@Injectable()
export class DiscountRulesService {
  constructor(
    private readonly discountRulesRepository: DiscountRulesRepository,
  ) {}

  async list(
    tenantId: string,
    query: DiscountRuleQueryDto,
  ): Promise<DiscountRuleResponseDto[]> {
    const items = await this.discountRulesRepository.findMany(tenantId, query);
    return items.map((item) => this.mapRule(item));
  }

  async findActiveRulesForNow(
    tenantId: string,
    scope?: DiscountScope,
    now = new Date(),
  ): Promise<DiscountRuleResponseDto[]> {
    const items = await this.discountRulesRepository.findActiveForNow(
      tenantId,
      now,
      scope,
    );
    return items.map((item) => this.mapRule(item));
  }

  async getById(
    tenantId: string,
    id: string,
  ): Promise<DiscountRuleResponseDto> {
    const rule = await this.discountRulesRepository.findById(tenantId, id);
    if (!rule) {
      throw new NotFoundException('Regla de descuento no encontrada');
    }
    return this.mapRule(rule);
  }

  async create(
    tenantId: string,
    dto: CreateDiscountRuleDto,
  ): Promise<DiscountRuleResponseDto> {
    const startsAt = new Date(dto.startsAt);
    const endsAt = new Date(dto.endsAt);
    this.validateRuleConsistency(dto.type, dto.value, startsAt, endsAt);

    const normalizedCode = dto.code?.trim().toUpperCase() || null;
    if (normalizedCode) {
      const duplicate = await this.discountRulesRepository.findByCode(
        tenantId,
        normalizedCode,
      );
      if (duplicate) {
        throw new ConflictException(
          `Ya existe una regla de descuento con el codigo '${normalizedCode}'`,
        );
      }
    }

    const created = await this.discountRulesRepository.create({
      tenantId,
      name: dto.name.trim(),
      code: normalizedCode,
      type: dto.type,
      value: dto.value,
      startsAt,
      endsAt,
      isActive: dto.isActive ?? true,
      applicableScope: dto.applicableScope ?? DiscountScope.ALL,
    });

    return this.mapRule(created);
  }

  async update(
    tenantId: string,
    id: string,
    dto: UpdateDiscountRuleDto,
  ): Promise<DiscountRuleResponseDto> {
    const existing = await this.discountRulesRepository.findById(tenantId, id);
    if (!existing) {
      throw new NotFoundException('Regla de descuento no encontrada');
    }

    const nextType = dto.type ?? existing.type;
    const nextValue = dto.value ?? Number(existing.value);
    const nextStartsAt = dto.startsAt
      ? new Date(dto.startsAt)
      : existing.startsAt;
    const nextEndsAt = dto.endsAt ? new Date(dto.endsAt) : existing.endsAt;

    this.validateRuleConsistency(nextType, nextValue, nextStartsAt, nextEndsAt);

    let normalizedCode: string | null | undefined;
    if (dto.code !== undefined) {
      normalizedCode = dto.code?.trim().toUpperCase() || null;
      if (normalizedCode) {
        const duplicate = await this.discountRulesRepository.findByCode(
          tenantId,
          normalizedCode,
          id,
        );
        if (duplicate) {
          throw new ConflictException(
            `Ya existe otra regla de descuento con el codigo '${normalizedCode}'`,
          );
        }
      }
    }

    const updated = await this.discountRulesRepository.update(tenantId, id, {
      ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
      ...(normalizedCode !== undefined ? { code: normalizedCode } : {}),
      ...(dto.type !== undefined ? { type: dto.type } : {}),
      ...(dto.value !== undefined ? { value: dto.value } : {}),
      ...(dto.startsAt !== undefined ? { startsAt: nextStartsAt } : {}),
      ...(dto.endsAt !== undefined ? { endsAt: nextEndsAt } : {}),
      ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
      ...(dto.applicableScope !== undefined
        ? { applicableScope: dto.applicableScope }
        : {}),
    });

    return this.mapRule(updated);
  }

  async deactivate(
    tenantId: string,
    id: string,
  ): Promise<DiscountRuleResponseDto> {
    const existing = await this.discountRulesRepository.findById(tenantId, id);
    if (!existing) {
      throw new NotFoundException('Regla de descuento no encontrada');
    }

    const updated = await this.discountRulesRepository.update(tenantId, id, {
      isActive: false,
    });
    return this.mapRule(updated);
  }

  async validateRuleForNow(
    tenantId: string,
    ruleId: string,
    scope?: DiscountScope,
    now = new Date(),
  ): Promise<DiscountRuleResponseDto> {
    const rule = await this.discountRulesRepository.findById(tenantId, ruleId);
    if (!rule) {
      throw new NotFoundException('Regla de descuento no encontrada');
    }

    if (!rule.isActive) {
      throw new BadRequestException('La regla de descuento esta desactivada');
    }

    if (now < rule.startsAt) {
      throw new BadRequestException(
        'La regla de descuento aun no inicia su vigencia',
      );
    }

    if (now > rule.endsAt) {
      throw new BadRequestException('La regla de descuento ya expiro');
    }

    const numericValue = Number(rule.value);
    if (
      rule.type === DiscountType.PERCENTAGE &&
      (numericValue <= 0 || numericValue > 100)
    ) {
      throw new BadRequestException(
        'El porcentaje de descuento debe estar en el rango (0, 100]',
      );
    }
    if (rule.type === DiscountType.FIXED && numericValue <= 0) {
      throw new BadRequestException(
        'El monto fijo de descuento debe ser mayor a 0',
      );
    }

    if (
      scope &&
      scope !== DiscountScope.ALL &&
      rule.applicableScope !== DiscountScope.ALL &&
      rule.applicableScope !== scope
    ) {
      throw new BadRequestException(
        `La regla solo aplica al alcance ${rule.applicableScope}`,
      );
    }

    return this.mapRule(rule);
  }

  calculateDiscountAmount(
    rule: Pick<DiscountRuleResponseDto, 'type' | 'value'>,
    subtotal: number,
  ): number {
    if (subtotal <= 0) {
      return 0;
    }
    const rawDiscount =
      rule.type === DiscountType.PERCENTAGE
        ? subtotal * (rule.value / 100)
        : rule.value;
    return Number(Math.min(subtotal, Math.max(0, rawDiscount)).toFixed(2));
  }

  private validateRuleConsistency(
    type: DiscountType,
    value: number,
    startsAt: Date,
    endsAt: Date,
  ): void {
    if (endsAt <= startsAt) {
      throw new BadRequestException(
        'La fecha de fin debe ser posterior a la fecha de inicio',
      );
    }
    if (type === DiscountType.PERCENTAGE && (value <= 0 || value > 100)) {
      throw new BadRequestException(
        'Para tipo PERCENTAGE el valor debe ser mayor que 0 y menor o igual a 100',
      );
    }
    if (type === DiscountType.FIXED && value <= 0) {
      throw new BadRequestException(
        'Para tipo FIXED el valor debe ser mayor que 0',
      );
    }
  }

  private mapRule(rule: DiscountRule): DiscountRuleResponseDto {
    return {
      id: rule.id,
      tenantId: rule.tenantId,
      name: rule.name,
      code: rule.code,
      type: rule.type,
      value: Number(rule.value),
      startsAt: rule.startsAt,
      endsAt: rule.endsAt,
      isActive: rule.isActive,
      applicableScope: rule.applicableScope,
      createdAt: rule.createdAt,
      updatedAt: rule.updatedAt,
    };
  }
}
