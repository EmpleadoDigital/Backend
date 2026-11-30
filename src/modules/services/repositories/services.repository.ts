import { Injectable } from '@nestjs/common';
import { AppointmentStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../../../core/prisma/prisma.service.js';

@Injectable()
export class ServicesRepository {
  constructor(private readonly prisma: PrismaService) {}

  findManyByTenant(tenantId: string, activeFilter?: boolean) {
    return this.prisma.service.findMany({
      where: {
        tenantId,
        ...(activeFilter !== undefined ? { isActive: activeFilter } : {}),
      },
      orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
    });
  }

  findById(tenantId: string, serviceId: string) {
    return this.prisma.service.findFirst({
      where: { id: serviceId, tenantId },
    });
  }

  create(data: {
    tenantId: string;
    name: string;
    description: string | null;
    durationMin: number;
    bufferMin: number;
    price: number;
    depositAmount: number | null;
    color: string;
  }) {
    return this.prisma.service.create({
      data: {
        tenantId: data.tenantId,
        name: data.name,
        description: data.description,
        durationMin: data.durationMin,
        bufferMin: data.bufferMin,
        price: data.price,
        depositAmount: data.depositAmount,
        color: data.color,
        isActive: true,
      },
    });
  }

  update(
    tenantId: string,
    serviceId: string,
    data: Prisma.ServiceUncheckedUpdateInput,
  ) {
    return this.prisma.service.update({
      where: { id: serviceId, tenantId },
      data,
    });
  }

  countActiveFutureAppointments(tenantId: string, serviceId: string) {
    return this.prisma.appointment.count({
      where: {
        tenantId,
        serviceId,
        startAt: { gte: new Date() },
        status: {
          in: [
            AppointmentStatus.SCHEDULED,
            AppointmentStatus.CONFIRMATION_SENT,
            AppointmentStatus.CONFIRMED,
          ],
        },
      },
    });
  }
}
