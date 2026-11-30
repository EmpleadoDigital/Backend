import { BusinessType } from '@prisma/client';

export interface TimeRangeSlot {
  start: string;
  end: string;
}

export type WeeklyWorkingHours = Record<
  | 'monday'
  | 'tuesday'
  | 'wednesday'
  | 'thursday'
  | 'friday'
  | 'saturday'
  | 'sunday',
  TimeRangeSlot[]
>;

export interface OnboardingServiceTemplate {
  name: string;
  description: string;
  durationMin: number;
  bufferMin: number;
  price: number;
  depositAmount: number | null;
  color: string;
}

export interface OnboardingResourceTemplate {
  name: string;
  color: string;
}

export interface BusinessTemplate {
  businessType: BusinessType;
  title: string;
  description: string;
  customerLabel: string;
  resourceLabel: string;
  defaultWorkingHours: WeeklyWorkingHours;
  defaultResources: OnboardingResourceTemplate[];
  defaultServices: OnboardingServiceTemplate[];
}

export const STANDARD_WEEKLY_HOURS: WeeklyWorkingHours = {
  monday: [{ start: '09:00', end: '19:00' }],
  tuesday: [{ start: '09:00', end: '19:00' }],
  wednesday: [{ start: '09:00', end: '19:00' }],
  thursday: [{ start: '09:00', end: '19:00' }],
  friday: [{ start: '09:00', end: '19:00' }],
  saturday: [{ start: '10:00', end: '16:00' }],
  sunday: [],
};

export const BUSINESS_TEMPLATES: BusinessTemplate[] = [
  {
    businessType: BusinessType.BARBERSHOP,
    title: 'Barberia',
    description: 'Agenda por barbero o silla con cortes, barba y rituales.',
    customerLabel: 'Cliente',
    resourceLabel: 'Barbero',
    defaultWorkingHours: STANDARD_WEEKLY_HOURS,
    defaultResources: [{ name: 'Barbero Principal', color: '#FFC93C' }],
    defaultServices: [
      {
        name: 'Corte de cabello',
        description: 'Corte clasico o moderno con lavado',
        durationMin: 30,
        bufferMin: 5,
        price: 200,
        depositAmount: null,
        color: '#2B2D31',
      },
      {
        name: 'Arreglo de barba',
        description: 'Perfilado y toalla caliente',
        durationMin: 20,
        bufferMin: 5,
        price: 150,
        depositAmount: null,
        color: '#FFC93C',
      },
    ],
  },
  {
    businessType: BusinessType.SALON,
    title: 'Estetica / Salon de Belleza',
    description: 'Gestion de estilistas, tintes, cortes y tratamientos.',
    customerLabel: 'Cliente',
    resourceLabel: 'Estilista',
    defaultWorkingHours: STANDARD_WEEKLY_HOURS,
    defaultResources: [{ name: 'Estilista Principal', color: '#FFC93C' }],
    defaultServices: [
      {
        name: 'Corte y peinado',
        description: 'Diseno de corte y estilizado',
        durationMin: 45,
        bufferMin: 10,
        price: 350,
        depositAmount: null,
        color: '#2B2D31',
      },
      {
        name: 'Tinte completo',
        description: 'Coloracion y sellado capilar',
        durationMin: 90,
        bufferMin: 15,
        price: 950,
        depositAmount: 250,
        color: '#FFC93C',
      },
    ],
  },
  {
    businessType: BusinessType.CLINIC,
    title: 'Consultorio Medico / Dental',
    description: 'Control de pacientes, doctores, consultas y procedimientos.',
    customerLabel: 'Paciente',
    resourceLabel: 'Doctor',
    defaultWorkingHours: {
      ...STANDARD_WEEKLY_HOURS,
      saturday: [{ start: '09:00', end: '14:00' }],
    },
    defaultResources: [{ name: 'Consultorio 1', color: '#2B2D31' }],
    defaultServices: [
      {
        name: 'Consulta general',
        description: 'Valoracion clinica inicial o seguimiento',
        durationMin: 30,
        bufferMin: 10,
        price: 500,
        depositAmount: 150,
        color: '#2B2D31',
      },
      {
        name: 'Limpieza dental',
        description: 'Profilaxis y revision preventiva',
        durationMin: 45,
        bufferMin: 10,
        price: 750,
        depositAmount: 200,
        color: '#FFC93C',
      },
    ],
  },
  {
    businessType: BusinessType.RESTAURANT,
    title: 'Restaurante con Reservacion',
    description: 'Reservacion de mesas, zonas o terraza por comensal.',
    customerLabel: 'Comensal',
    resourceLabel: 'Mesa',
    defaultWorkingHours: {
      monday: [{ start: '13:00', end: '22:00' }],
      tuesday: [{ start: '13:00', end: '22:00' }],
      wednesday: [{ start: '13:00', end: '22:00' }],
      thursday: [{ start: '13:00', end: '23:00' }],
      friday: [{ start: '13:00', end: '23:30' }],
      saturday: [{ start: '13:00', end: '23:30' }],
      sunday: [{ start: '13:00', end: '20:00' }],
    },
    defaultResources: [{ name: 'Mesa Salon 1', color: '#FFC93C' }],
    defaultServices: [
      {
        name: 'Mesa para 2 personas',
        description: 'Reservacion estandar en salon o terraza',
        durationMin: 90,
        bufferMin: 15,
        price: 0,
        depositAmount: null,
        color: '#2B2D31',
      },
      {
        name: 'Mesa familiar',
        description: 'Mesa para 4 a 6 comensales',
        durationMin: 120,
        bufferMin: 15,
        price: 0,
        depositAmount: 300,
        color: '#FFC93C',
      },
    ],
  },
  {
    businessType: BusinessType.HOTEL,
    title: 'Pequeno Hotel / Posada',
    description: 'Gestion de habitaciones, cabanas y estancias por huesped.',
    customerLabel: 'Huesped',
    resourceLabel: 'Habitacion',
    defaultWorkingHours: {
      monday: [{ start: '08:00', end: '22:00' }],
      tuesday: [{ start: '08:00', end: '22:00' }],
      wednesday: [{ start: '08:00', end: '22:00' }],
      thursday: [{ start: '08:00', end: '22:00' }],
      friday: [{ start: '08:00', end: '22:00' }],
      saturday: [{ start: '08:00', end: '22:00' }],
      sunday: [{ start: '08:00', end: '22:00' }],
    },
    defaultResources: [{ name: 'Habitacion Sencilla 1', color: '#2B2D31' }],
    defaultServices: [
      {
        name: 'Estancia por noche',
        description: 'Reservacion estandar de habitacion',
        durationMin: 720,
        bufferMin: 60,
        price: 1200,
        depositAmount: 400,
        color: '#2B2D31',
      },
    ],
  },
  {
    businessType: BusinessType.SPA,
    title: 'Spa y Bienestar',
    description: 'Agenda por cabina o terapeuta para masajes y faciales.',
    customerLabel: 'Cliente',
    resourceLabel: 'Cabina',
    defaultWorkingHours: STANDARD_WEEKLY_HOURS,
    defaultResources: [{ name: 'Cabina Armonia', color: '#FFC93C' }],
    defaultServices: [
      {
        name: 'Masaje relajante',
        description: 'Sesiones de 60 minutos de cuerpo completo',
        durationMin: 60,
        bufferMin: 15,
        price: 650,
        depositAmount: 200,
        color: '#FFC93C',
      },
    ],
  },
  {
    businessType: BusinessType.OTHER,
    title: 'Otro giro basado en citas',
    description: 'Configuracion libre de etiquetas, horarios y servicios.',
    customerLabel: 'Cliente',
    resourceLabel: 'Especialista',
    defaultWorkingHours: STANDARD_WEEKLY_HOURS,
    defaultResources: [{ name: 'Recurso 1', color: '#2B2D31' }],
    defaultServices: [
      {
        name: 'Cita de atencion',
        description: 'Servicio base configurable',
        durationMin: 45,
        bufferMin: 0,
        price: 300,
        depositAmount: null,
        color: '#2B2D31',
      },
    ],
  },
];
