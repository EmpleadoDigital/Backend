import { Injectable } from '@nestjs/common';
import { Prisma, UserRole } from '@prisma/client';
import { PrismaService } from '../../../core/prisma/prisma.service.js';

@Injectable()
export class ResourcesRepository {
  constructor(private readonly prisma: PrismaService) {}

  findTenantBasic(tenantId: string) {
    return this.prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { id: true, resourceLabel: true },
    });
  }

  findManyByTenant(
    tenantId: string,
    options: { includeInactive?: boolean; userId?: string } = {},
  ) {
    return this.prisma.resource.findMany({
      where: {
        tenantId,
        ...(options.includeInactive ? {} : { isActive: true }),
        ...(options.userId ? { userId: options.userId } : {}),
      },
      orderBy: [{ isActive: 'desc' }, { createdAt: 'asc' }],
    });
  }

  findById(tenantId: string, resourceId: string) {
    return this.prisma.resource.findFirst({
      where: { id: resourceId, tenantId },
    });
  }

  create(data: {
    tenantId: string;
    name: string;
    typeLabel: string;
    color: string;
    userId?: string | null;
    workingHoursJson: Prisma.InputJsonValue;
  }) {
    return this.prisma.resource.create({
      data: {
        tenantId: data.tenantId,
        name: data.name,
        typeLabel: data.typeLabel,
        color: data.color,
        userId: data.userId ?? null,
        workingHoursJson: data.workingHoursJson,
        isActive: true,
      },
    });
  }

  update(
    tenantId: string,
    resourceId: string,
    data: Prisma.ResourceUncheckedUpdateInput,
  ) {
    return this.prisma.resource.update({
      where: { id: resourceId, tenantId },
      data,
    });
  }

  findUserByEmail(email: string) {
    return this.prisma.user.findUnique({
      where: { email },
      select: { id: true, tenantId: true, role: true },
    });
  }

  findUserInTenant(tenantId: string, userId: string) {
    return this.prisma.user.findFirst({
      where: { id: userId, tenantId, isActive: true },
      select: { id: true, role: true },
    });
  }

  findStaffByTenant(tenantId: string) {
    return this.prisma.user.findMany({
      where: { tenantId, role: UserRole.STAFF },
      include: {
        resources: {
          where: { isActive: true },
          select: { id: true },
          take: 1,
        },
      },
      orderBy: { createdAt: 'asc' },
    });
  }

  async createStaffTransaction(params: {
    tenantId: string;
    email: string;
    passwordHash: string;
    fullName: string;
    phone?: string;
    resourceId?: string;
  }) {
    return this.prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          tenantId: params.tenantId,
          email: params.email,
          passwordHash: params.passwordHash,
          fullName: params.fullName,
          phone: params.phone ?? null,
          role: UserRole.STAFF,
          twoFactorEnabled: false,
          isActive: true,
        },
      });

      let linkedResourceId: string | null = null;
      if (params.resourceId) {
        const updated = await tx.resource.updateMany({
          where: {
            id: params.resourceId,
            tenantId: params.tenantId,
          },
          data: {
            userId: user.id,
          },
        });
        if (updated.count > 0) {
          linkedResourceId = params.resourceId;
        }
      }

      return { user, resourceId: linkedResourceId };
    });
  }
}
