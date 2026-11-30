import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { PrismaClient } from '@prisma/client';
import { createClient } from '@supabase/supabase-js';

const prisma = new PrismaClient();

async function cleanSupabaseStorage(tenantIds) {
  if (
    process.env.STORAGE_DRIVER !== 'supabase' ||
    !process.env.SUPABASE_URL ||
    !process.env.SUPABASE_SERVICE_ROLE_KEY ||
    tenantIds.length === 0
  ) {
    return 0;
  }

  const bucket = process.env.SUPABASE_STORAGE_BUCKET || 'private-assets';
  const supabase = createClient(
    process.env.SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY,
  );
  const folders = ['logos', 'products', 'media', 'postman'];
  const pathsToRemove = [];

  for (const tenantId of tenantIds) {
    for (const folder of folders) {
      const prefix = `${tenantId}/${folder}`;
      const { data, error } = await supabase.storage
        .from(bucket)
        .list(prefix, { limit: 100 });
      if (error || !Array.isArray(data) || data.length === 0) {
        continue;
      }
      for (const obj of data) {
        if (obj.name && obj.id) {
          pathsToRemove.push(`${prefix}/${obj.name}`);
        }
      }
    }
  }

  if (pathsToRemove.length === 0) {
    return 0;
  }

  const { error } = await supabase.storage.from(bucket).remove(pathsToRemove);
  if (error) {
    console.warn(`Aviso al limpiar Supabase Storage: ${error.message}`);
    return 0;
  }
  return pathsToRemove.length;
}

function cleanLocalStorage(tenantIds) {
  const baseDir = path.resolve(process.env.STORAGE_LOCAL_DIR || './uploads');
  let removedDirs = 0;
  for (const tenantId of tenantIds) {
    const dir = path.join(baseDir, path.basename(tenantId));
    if (fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
      removedDirs++;
    }
  }
  return removedDirs;
}

async function main() {
  const tenants = await prisma.tenant.findMany({
    where: { name: { startsWith: 'PM-Test' } },
    select: { id: true, name: true },
  });
  const tenantIds = tenants.map((t) => t.id);

  const summary = await prisma.$transaction(async (tx) => {
    let deletedSaleItems = 0;
    let deletedPayments = 0;
    let deletedSales = 0;
    let deletedAppointments = 0;
    let deletedTenants = 0;

    if (tenantIds.length > 0) {
      deletedSaleItems = (
        await tx.saleItem.deleteMany({
          where: { sale: { tenantId: { in: tenantIds } } },
        })
      ).count;
      deletedPayments = (
        await tx.paymentRecord.deleteMany({
          where: { tenantId: { in: tenantIds } },
        })
      ).count;
      deletedSales = (
        await tx.sale.deleteMany({
          where: { tenantId: { in: tenantIds } },
        })
      ).count;
      deletedAppointments = (
        await tx.appointment.deleteMany({
          where: { tenantId: { in: tenantIds } },
        })
      ).count;
      deletedTenants = (
        await tx.tenant.deleteMany({
          where: { id: { in: tenantIds } },
        })
      ).count;
    }

    const strayResources = await tx.resource.deleteMany({
      where: { name: { startsWith: 'PM-Staff-' } },
    });

    const strayUsers = await tx.user.deleteMany({
      where: {
        email: { endsWith: '@test.local' },
        OR: [
          { email: { startsWith: 'pm.' } },
          { email: { startsWith: 'pm2fa.' } },
          { email: { startsWith: 'pmlock.' } },
          { email: { startsWith: 'pmb.' } },
          { email: { startsWith: 'pmstaff.' } },
        ],
      },
    });

    return {
      tenants: deletedTenants,
      saleItems: deletedSaleItems,
      payments: deletedPayments,
      sales: deletedSales,
      appointments: deletedAppointments,
      strayResources: strayResources.count,
      strayUsers: strayUsers.count,
    };
  },
  { maxWait: 10000, timeout: 30000 },
  );

  const removedStorageObjects = await cleanSupabaseStorage(tenantIds);
  const removedLocalDirs = cleanLocalStorage(tenantIds);

  console.log('Limpieza Postman completada:');
  console.log(
    JSON.stringify(
      {
        ...summary,
        removedStorageObjects,
        removedLocalDirs,
      },
      null,
      2,
    ),
  );
}

main()
  .catch((err) => {
    console.error('Error en limpieza Postman:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
