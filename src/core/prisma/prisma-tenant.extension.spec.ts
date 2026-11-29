import { ForbiddenException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import {
  applyTenantIsolationToArgs,
  isTenantModel,
} from './prisma-tenant.extension.js';

describe('PrismaTenantExtension', () => {
  it('correctly identifies tenant models', () => {
    expect(isTenantModel('Customer')).toBe(true);
    expect(isTenantModel('customer')).toBe(true);
    expect(isTenantModel('Appointment')).toBe(true);
    expect(isTenantModel('User')).toBe(false); // Global model
    expect(isTenantModel('Tenant')).toBe(false);
    expect(isTenantModel('Plan')).toBe(false);
  });

  it('injects tenantId into findMany where clause', () => {
    const isolated = applyTenantIsolationToArgs(
      'findMany',
      { where: { phone: '5551234' } },
      'tenant-abc',
    );

    expect(isolated.where).toEqual({
      phone: '5551234',
      tenantId: 'tenant-abc',
    });
  });

  it('allows query when requested tenantId matches active context', () => {
    const isolated = applyTenantIsolationToArgs(
      'findFirst',
      { where: { tenantId: 'tenant-abc', id: '1' } },
      'tenant-abc',
    );

    expect(isolated.where.tenantId).toBe('tenant-abc');
  });

  it('throws ForbiddenException when query targets a different tenantId', () => {
    expect(() =>
      applyTenantIsolationToArgs(
        'findMany',
        { where: { tenantId: 'tenant-other' } },
        'tenant-abc',
      ),
    ).toThrow(ForbiddenException);
  });

  it('injects tenantId into create data', () => {
    const isolated = applyTenantIsolationToArgs(
      'create',
      { data: { name: 'Servicio Corte', price: 150 } },
      'tenant-abc',
    );

    expect(isolated.data.tenantId).toBe('tenant-abc');
  });

  it('injects tenantId into createMany array data', () => {
    const isolated = applyTenantIsolationToArgs(
      'createMany',
      { data: [{ name: 'A' }, { name: 'B' }] },
      'tenant-abc',
    );

    expect(isolated.data).toEqual([
      { name: 'A', tenantId: 'tenant-abc' },
      { name: 'B', tenantId: 'tenant-abc' },
    ]);
  });

  it('injects tenantId into upsert where, create and update', () => {
    const isolated = applyTenantIsolationToArgs(
      'upsert',
      { where: { id: 'cust-1' }, create: { name: 'A' }, update: { name: 'B' } },
      'tenant-abc',
    );

    expect(isolated.where.tenantId).toBe('tenant-abc');
    expect(isolated.create.tenantId).toBe('tenant-abc');
    expect(isolated.update.tenantId).toBe('tenant-abc');
  });
});
