import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../core/prisma/prisma.service.js';

@Injectable()
export class CustomersRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findManyPaginated(params: {
    tenantId: string;
    search?: string;
    tag?: string;
    page: number;
    limit: number;
  }) {
    const where: Prisma.CustomerWhereInput = {
      tenantId: params.tenantId,
      ...(params.tag ? { tags: { has: params.tag } } : {}),
      ...(params.search
        ? {
            OR: [
              { fullName: { contains: params.search, mode: 'insensitive' } },
              { phone: { contains: params.search, mode: 'insensitive' } },
              { email: { contains: params.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [data, total] = await this.prisma.$transaction([
      this.prisma.customer.findMany({
        where,
        orderBy: [{ lastVisitAt: 'desc' }, { fullName: 'asc' }],
        skip: (params.page - 1) * params.limit,
        take: params.limit,
      }),
      this.prisma.customer.count({ where }),
    ]);

    return { data, total };
  }

  findById(tenantId: string, customerId: string) {
    return this.prisma.customer.findFirst({
      where: { id: customerId, tenantId },
    });
  }

  findByPhone(tenantId: string, phone: string) {
    return this.prisma.customer.findUnique({
      where: {
        tenantId_phone: { tenantId, phone },
      },
    });
  }

  create(data: {
    tenantId: string;
    fullName: string;
    phone: string;
    email: string | null;
    tags: string[];
    notes: string | null;
  }) {
    return this.prisma.customer.create({
      data,
    });
  }

  update(
    tenantId: string,
    customerId: string,
    data: Prisma.CustomerUncheckedUpdateInput,
  ) {
    return this.prisma.customer.update({
      where: { id: customerId, tenantId },
      data,
    });
  }

  delete(tenantId: string, customerId: string) {
    return this.prisma.customer.delete({
      where: { id: customerId, tenantId },
    });
  }

  async findTimelineData(tenantId: string, customerId: string) {
    const customer = await this.findById(tenantId, customerId);
    if (!customer) {
      return null;
    }

    const [appointments, sales, payments] = await Promise.all([
      this.prisma.appointment.findMany({
        where: { tenantId, customerId },
        include: {
          service: { select: { id: true, name: true } },
          resource: { select: { id: true, name: true } },
        },
        orderBy: { startAt: 'desc' },
      }),
      this.prisma.sale.findMany({
        where: { tenantId, customerId },
        include: {
          items: {
            include: {
              product: { select: { id: true, name: true } },
            },
          },
        },
        orderBy: { soldAt: 'desc' },
      }),
      this.prisma.paymentRecord.findMany({
        where: { tenantId, customerId },
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    return { customer, appointments, sales, payments };
  }
}
