import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Service } from '@prisma/client';
import type {
  CreateServiceDto,
  ServiceResponseDto,
  UpdateServiceDto,
} from '../dto/services.dto.js';
import { ServicesRepository } from '../repositories/services.repository.js';

@Injectable()
export class ServicesService {
  constructor(private readonly servicesRepository: ServicesRepository) {}

  async list(tenantId: string, activeOnly?: boolean): Promise<ServiceResponseDto[]> {
    const services = await this.servicesRepository.findManyByTenant(
      tenantId,
      activeOnly,
    );
    return services.map((s) => this.toDto(s));
  }

  async getById(tenantId: string, serviceId: string): Promise<ServiceResponseDto> {
    const service = await this.servicesRepository.findById(tenantId, serviceId);
    if (!service) {
      throw new NotFoundException('Servicio no encontrado');
    }
    return this.toDto(service);
  }

  async create(
    tenantId: string,
    dto: CreateServiceDto,
  ): Promise<ServiceResponseDto> {
    this.validateDeposit(dto.price, dto.depositAmount);

    const created = await this.servicesRepository.create({
      tenantId,
      name: dto.name.trim(),
      description: dto.description?.trim() ?? null,
      durationMin: dto.durationMin,
      bufferMin: dto.bufferMin ?? 0,
      price: dto.price,
      depositAmount: dto.depositAmount ?? null,
      color: dto.color ?? '#2B2D31',
    });
    return this.toDto(created);
  }

  async update(
    tenantId: string,
    serviceId: string,
    dto: UpdateServiceDto,
  ): Promise<ServiceResponseDto> {
    const existing = await this.servicesRepository.findById(tenantId, serviceId);
    if (!existing) {
      throw new NotFoundException('Servicio no encontrado');
    }

    const effectivePrice = dto.price ?? Number(existing.price);
    const effectiveDeposit =
      dto.depositAmount !== undefined
        ? dto.depositAmount
        : existing.depositAmount !== null
          ? Number(existing.depositAmount)
          : null;

    this.validateDeposit(effectivePrice, effectiveDeposit);

    if (dto.isActive === false) {
      const activeCount =
        await this.servicesRepository.countActiveFutureAppointments(
          tenantId,
          serviceId,
        );
      if (activeCount > 0) {
        throw new ConflictException(
          'No se puede desactivar el servicio porque tiene citas futuras activas',
        );
      }
    }

    const updated = await this.servicesRepository.update(tenantId, serviceId, {
      ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
      ...(dto.description !== undefined
        ? { description: dto.description?.trim() ?? null }
        : {}),
      ...(dto.durationMin !== undefined ? { durationMin: dto.durationMin } : {}),
      ...(dto.bufferMin !== undefined ? { bufferMin: dto.bufferMin } : {}),
      ...(dto.price !== undefined ? { price: dto.price } : {}),
      ...(dto.depositAmount !== undefined
        ? { depositAmount: dto.depositAmount }
        : {}),
      ...(dto.color !== undefined ? { color: dto.color } : {}),
      ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
    });

    return this.toDto(updated);
  }

  async deactivate(
    tenantId: string,
    serviceId: string,
  ): Promise<ServiceResponseDto> {
    const existing = await this.servicesRepository.findById(tenantId, serviceId);
    if (!existing) {
      throw new NotFoundException('Servicio no encontrado');
    }

    const activeCount =
      await this.servicesRepository.countActiveFutureAppointments(
        tenantId,
        serviceId,
      );
    if (activeCount > 0) {
      throw new ConflictException(
        'No se puede eliminar el servicio porque tiene citas futuras activas',
      );
    }

    const updated = await this.servicesRepository.update(tenantId, serviceId, {
      isActive: false,
    });
    return this.toDto(updated);
  }

  private validateDeposit(
    price: number,
    depositAmount?: number | null,
  ): void {
    if (
      depositAmount !== undefined &&
      depositAmount !== null &&
      depositAmount > price
    ) {
      throw new BadRequestException(
        'El anticipo requerido no puede superar el precio del servicio',
      );
    }
  }

  private toDto(service: Service): ServiceResponseDto {
    return {
      id: service.id,
      tenantId: service.tenantId,
      name: service.name,
      description: service.description,
      durationMin: service.durationMin,
      bufferMin: service.bufferMin,
      price: Number(service.price),
      depositAmount:
        service.depositAmount !== null ? Number(service.depositAmount) : null,
      color: service.color,
      isActive: service.isActive,
      createdAt: service.createdAt,
      updatedAt: service.updatedAt,
    };
  }
}
