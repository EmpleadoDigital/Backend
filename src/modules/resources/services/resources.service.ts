import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, UserRole } from '@prisma/client';
import { PasswordService } from '../../auth/services/password.service.js';
import type { AuthenticatedUser } from '../../auth/entities/authenticated-user.entity.js';
import {
  STANDARD_WEEKLY_HOURS,
  type WeeklyWorkingHours,
} from '../../onboarding/entities/business-template.entity.js';
import type {
  CreateResourceDto,
  CreateStaffUserDto,
  ResourceResponseDto,
  StaffUserResponseDto,
  UpdateResourceDto,
  UpdateResourceHoursDto,
} from '../dto/resources.dto.js';
import { ResourcesRepository } from '../repositories/resources.repository.js';

const DAYS: Array<keyof WeeklyWorkingHours> = [
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday',
];

@Injectable()
export class ResourcesService {
  constructor(
    private readonly resourcesRepository: ResourcesRepository,
    private readonly passwordService: PasswordService,
  ) {}

  async listResources(
    user: AuthenticatedUser,
    tenantId: string,
    includeInactive = false,
  ): Promise<ResourceResponseDto[]> {
    const isStaff = user.role === UserRole.STAFF;
    return this.resourcesRepository.findManyByTenant(tenantId, {
      includeInactive: isStaff ? false : includeInactive,
      userId: isStaff ? user.userId : undefined,
    });
  }

  async createResource(
    tenantId: string,
    dto: CreateResourceDto,
  ): Promise<ResourceResponseDto> {
    const tenant = await this.resourcesRepository.findTenantBasic(tenantId);
    if (!tenant) {
      throw new NotFoundException('Negocio no encontrado');
    }

    if (dto.userId) {
      const targetUser = await this.resourcesRepository.findUserInTenant(
        tenantId,
        dto.userId,
      );
      if (!targetUser) {
        throw new BadRequestException(
          'El usuario asignado no pertenece a este negocio o esta inactivo',
        );
      }
    }

    const hours = dto.workingHours ?? STANDARD_WEEKLY_HOURS;
    this.validateWorkingHours(hours);

    return this.resourcesRepository.create({
      tenantId,
      name: dto.name.trim(),
      typeLabel: dto.typeLabel?.trim() || tenant.resourceLabel,
      color: dto.color ?? '#FFC93C',
      userId: dto.userId ?? null,
      workingHoursJson: hours as unknown as Prisma.InputJsonValue,
    });
  }

  async updateResource(
    tenantId: string,
    resourceId: string,
    dto: UpdateResourceDto,
  ): Promise<ResourceResponseDto> {
    const existing = await this.resourcesRepository.findById(
      tenantId,
      resourceId,
    );
    if (!existing) {
      throw new NotFoundException('Recurso no encontrado');
    }

    if (dto.userId) {
      const targetUser = await this.resourcesRepository.findUserInTenant(
        tenantId,
        dto.userId,
      );
      if (!targetUser) {
        throw new BadRequestException(
          'El usuario asignado no pertenece a este negocio o esta inactivo',
        );
      }
    }

    return this.resourcesRepository.update(tenantId, resourceId, {
      ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
      ...(dto.typeLabel !== undefined
        ? { typeLabel: dto.typeLabel.trim() }
        : {}),
      ...(dto.color !== undefined ? { color: dto.color } : {}),
      ...(dto.userId !== undefined ? { userId: dto.userId } : {}),
      ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
    });
  }

  async updateHours(
    tenantId: string,
    resourceId: string,
    dto: UpdateResourceHoursDto,
  ): Promise<ResourceResponseDto> {
    const existing = await this.resourcesRepository.findById(
      tenantId,
      resourceId,
    );
    if (!existing) {
      throw new NotFoundException('Recurso no encontrado');
    }

    this.validateWorkingHours(dto.workingHours);

    return this.resourcesRepository.update(tenantId, resourceId, {
      workingHoursJson: dto.workingHours as unknown as Prisma.InputJsonValue,
    });
  }

  async deactivateResource(
    tenantId: string,
    resourceId: string,
  ): Promise<ResourceResponseDto> {
    const existing = await this.resourcesRepository.findById(
      tenantId,
      resourceId,
    );
    if (!existing) {
      throw new NotFoundException('Recurso no encontrado');
    }
    return this.resourcesRepository.update(tenantId, resourceId, {
      isActive: false,
    });
  }

  async listStaff(tenantId: string): Promise<StaffUserResponseDto[]> {
    const staffList = await this.resourcesRepository.findStaffByTenant(tenantId);
    return staffList.map((u) => ({
      id: u.id,
      email: u.email,
      fullName: u.fullName,
      phone: u.phone,
      role: u.role,
      isActive: u.isActive,
      resourceId: u.resources[0]?.id ?? null,
    }));
  }

  async createStaff(
    tenantId: string,
    dto: CreateStaffUserDto,
  ): Promise<StaffUserResponseDto> {
    const email = dto.email.trim().toLowerCase();
    const existingUser = await this.resourcesRepository.findUserByEmail(email);
    if (existingUser) {
      throw new ConflictException('El correo electronico ya esta registrado');
    }

    if (dto.resourceId) {
      const resource = await this.resourcesRepository.findById(
        tenantId,
        dto.resourceId,
      );
      if (!resource) {
        throw new NotFoundException('Recurso indicado no encontrado en el negocio');
      }
    }

    const passwordHash = await this.passwordService.hash(dto.password);
    const { user, resourceId } =
      await this.resourcesRepository.createStaffTransaction({
        tenantId,
        email,
        passwordHash,
        fullName: dto.fullName.trim(),
        phone: dto.phone?.trim(),
        resourceId: dto.resourceId,
      });

    return {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      phone: user.phone,
      role: user.role,
      isActive: user.isActive,
      resourceId,
    };
  }

  validateWorkingHours(hours: WeeklyWorkingHours): void {
    for (const day of DAYS) {
      const ranges = hours[day];
      if (!Array.isArray(ranges)) {
        throw new BadRequestException(`Horario faltante o invalido para '${day}'`);
      }

      const sorted = [...ranges].sort((a, b) => a.start.localeCompare(b.start));
      for (let i = 0; i < sorted.length; i++) {
        const current = sorted[i];
        if (
          !/^([01]\d|2[0-3]):[0-5]\d$/.test(current.start) ||
          !/^([01]\d|2[0-3]):[0-5]\d$/.test(current.end) ||
          current.start >= current.end
        ) {
          throw new BadRequestException(
            `Rango horario invalido en '${day}': ${current.start} - ${current.end}`,
          );
        }
        if (i > 0 && sorted[i - 1].end > current.start) {
          throw new BadRequestException(
            `Los bloques horarios de '${day}' no pueden traslaparse`,
          );
        }
      }
    }
  }
}
