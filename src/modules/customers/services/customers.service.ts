import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AppointmentStatus } from '@prisma/client';
import type {
  CreateCustomerDto,
  CustomerQueryDto,
  CustomerResponseDto,
  CustomerTimelineEventDto,
  CustomerTimelineResponseDto,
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

  async getTimeline(
    tenantId: string,
    customerId: string,
  ): Promise<CustomerTimelineResponseDto> {
    const data = await this.customersRepository.findTimelineData(
      tenantId,
      customerId,
    );
    if (!data) {
      throw new NotFoundException('Cliente no encontrado');
    }

    let pendingBalance = 0;
    let appointmentsPaid = 0;
    let completedAppointments = 0;
    let noShows = 0;

    const timeline: CustomerTimelineEventDto[] = [];

    for (const appt of data.appointments) {
      const priceTotal = Number(appt.priceTotal);
      const amountPaid = Number(appt.amountPaid);

      if (appt.status !== AppointmentStatus.CANCELLED) {
        appointmentsPaid += amountPaid;
        if (priceTotal > amountPaid) {
          pendingBalance += priceTotal - amountPaid;
        }
      }
      if (appt.status === AppointmentStatus.COMPLETED) {
        completedAppointments++;
      } else if (appt.status === AppointmentStatus.NO_SHOW) {
        noShows++;
      }

      timeline.push({
        kind: 'APPOINTMENT',
        id: appt.id,
        occurredAt: appt.startAt,
        title: `${appt.service.name} (${appt.resource.name})`,
        status: appt.status,
        amount: priceTotal,
        metadata: {
          paymentStatus: appt.paymentStatus,
          amountPaid,
          endAt: appt.endAt,
        },
      });
    }

    let standaloneSalesTotal = 0;
    for (const sale of data.sales) {
      const saleTotal = Number(sale.total);
      if (!sale.appointmentId) {
        standaloneSalesTotal += saleTotal;
      }

      timeline.push({
        kind: 'SALE',
        id: sale.id,
        occurredAt: sale.soldAt,
        title: `Venta (${sale.items.length} articulos)`,
        status: sale.paymentMethod,
        amount: saleTotal,
        metadata: {
          appointmentId: sale.appointmentId,
          items: sale.items.map((item) => ({
            productName: item.product.name,
            quantity: item.quantity,
            lineTotal: Number(item.lineTotal),
          })),
        },
      });
    }

    for (const payment of data.payments) {
      timeline.push({
        kind: 'PAYMENT',
        id: payment.id,
        occurredAt: payment.paidAt ?? payment.createdAt,
        title: `Pago ${payment.provider}`,
        status: payment.status,
        amount: Number(payment.amount),
        metadata: {
          currency: payment.currency,
          appointmentId: payment.appointmentId,
          saleId: payment.saleId,
        },
      });
    }

    timeline.sort((a, b) => b.occurredAt.getTime() - a.occurredAt.getTime());

    const resolvedCount = completedAppointments + noShows;
    const attendanceRate =
      resolvedCount > 0
        ? Number(((completedAppointments / resolvedCount) * 100).toFixed(1))
        : 0;

    return {
      customer: data.customer,
      summary: {
        totalSpent: Number((appointmentsPaid + standaloneSalesTotal).toFixed(2)),
        pendingBalance: Number(pendingBalance.toFixed(2)),
        totalAppointments: data.appointments.length,
        completedAppointments,
        noShows,
        attendanceRate,
      },
      timeline,
    };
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
