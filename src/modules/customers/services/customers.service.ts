import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  CreateCustomerDto,
  CustomerQueryDto,
  CustomerResponseDto,
  PaginatedCustomersResponseDto,
  UpdateCustomerDto,
} from '../dto/customers.dto.js';
import { CustomersRepository } from '../repositories/customers.repository.js';
import { normalizePhoneE164 } from '../utils/phone-e164.util.js';

@Injectable()
export class CustomersService {
  constructor(private readonly customersRepository: CustomersRepository) {}

  async list(
    tenantId: string,
    query: CustomerQueryDto,
  ): Promise<PaginatedCustomersResponseDto> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;

    const { data, total } = await this.customersRepository.findManyPaginated({
      tenantId,
      search: query.search?.trim() || undefined,
      tag: query.tag?.trim().toUpperCase() || undefined,
      page,
      limit,
    });

    return { data, total, page, limit };
  }

  async getById(
    tenantId: string,
    customerId: string,
  ): Promise<CustomerResponseDto> {
    const customer = await this.customersRepository.findById(
      tenantId,
      customerId,
    );
    if (!customer) {
      throw new NotFoundException('Cliente no encontrado');
    }
    return customer;
  }

  async create(
    tenantId: string,
    dto: CreateCustomerDto,
  ): Promise<CustomerResponseDto> {
    const phone = normalizePhoneE164(dto.phone);
    const existing = await this.customersRepository.findByPhone(tenantId, phone);
    if (existing) {
      throw new ConflictException(
        'Ya existe un cliente registrado con ese numero telefonico en este negocio',
      );
    }

    return this.customersRepository.create({
      tenantId,
      fullName: dto.fullName.trim(),
      phone,
      email: dto.email?.trim().toLowerCase() ?? null,
      tags: this.normalizeTags(dto.tags),
      notes: dto.notes?.trim() ?? null,
    });
  }

  async update(
    tenantId: string,
    customerId: string,
    dto: UpdateCustomerDto,
  ): Promise<CustomerResponseDto> {
    const existing = await this.customersRepository.findById(
      tenantId,
      customerId,
    );
    if (!existing) {
      throw new NotFoundException('Cliente no encontrado');
    }

    let phone: string | undefined;
    if (dto.phone !== undefined) {
      phone = normalizePhoneE164(dto.phone);
      if (phone !== existing.phone) {
        const collision = await this.customersRepository.findByPhone(
          tenantId,
          phone,
        );
        if (collision) {
          throw new ConflictException(
            'Ya existe otro cliente con ese numero telefonico en este negocio',
          );
        }
      }
    }

    return this.customersRepository.update(tenantId, customerId, {
      ...(dto.fullName !== undefined ? { fullName: dto.fullName.trim() } : {}),
      ...(phone !== undefined ? { phone } : {}),
      ...(dto.email !== undefined
        ? { email: dto.email?.trim().toLowerCase() ?? null }
        : {}),
      ...(dto.tags !== undefined ? { tags: this.normalizeTags(dto.tags) } : {}),
      ...(dto.notes !== undefined ? { notes: dto.notes?.trim() ?? null } : {}),
    });
  }

  async remove(tenantId: string, customerId: string): Promise<{ deleted: true }> {
    const existing = await this.customersRepository.findById(
      tenantId,
      customerId,
    );
    if (!existing) {
      throw new NotFoundException('Cliente no encontrado');
    }
    await this.customersRepository.delete(tenantId, customerId);
    return { deleted: true };
  }

  private normalizeTags(tags?: string[]): string[] {
    if (!tags?.length) {
      return [];
    }
    const set = new Set(
      tags.map((t) => t.trim().toUpperCase()).filter((t) => t.length > 0),
    );
    return [...set];
  }
}
