import { Type, type FunctionDeclaration } from '@google/genai';

export const COPILOT_TOOL_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: 'getAppointmentsByDate',
    description:
      'Consulta las citas reales del negocio en una fecha o rango de fechas (ISO YYYY-MM-DD). Solo lectura.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        date: {
          type: Type.STRING,
          description: 'Fecha objetivo en formato YYYY-MM-DD (ej. 2026-12-01)',
        },
        status: {
          type: Type.STRING,
          description:
            'Filtro opcional de estado: SCHEDULED, CONFIRMATION_SENT, CONFIRMED, COMPLETED, CANCELLED',
        },
      },
      required: ['date'],
    },
  },
  {
    name: 'detectFreeSlots',
    description:
      'Detecta espacios libres disponibles en la agenda del negocio para una fecha dada (YYYY-MM-DD).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        date: {
          type: Type.STRING,
          description: 'Fecha en formato YYYY-MM-DD',
        },
        resourceId: {
          type: Type.STRING,
          description: 'ID opcional del recurso o colaborador',
        },
      },
      required: ['date'],
    },
  },
  {
    name: 'getPendingPayments',
    description:
      'Consulta citas o adeudos con saldo pendiente de pago del negocio (requiere Plan Pro).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        limit: {
          type: Type.NUMBER,
          description: 'Maximo de registros a retornar (por defecto 20)',
        },
      },
    },
  },
  {
    name: 'getActiveDiscountRules',
    description:
      'Consulta las reglas de descuento vigentes y activas configuradas por el negocio en Prisma.',
    parameters: {
      type: Type.OBJECT,
      properties: {},
    },
  },
  {
    name: 'getFrequentCustomers',
    description:
      'Consulta clientes frecuentes o inactivos del negocio con su telefono WhatsApp para segmentacion.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        segment: {
          type: Type.STRING,
          description: 'Segmento opcional: ALL, FREQUENT, INACTIVE_30D, VIP',
        },
        limit: {
          type: Type.NUMBER,
          description: 'Maximo de clientes a retornar (por defecto 20)',
        },
      },
    },
  },
  {
    name: 'getBusinessLocation',
    description:
      'Obtiene la ubicacion oficial del negocio (nombre, direccion, latitud y longitud para pin de Google Maps).',
    parameters: {
      type: Type.OBJECT,
      properties: {},
    },
  },
];
