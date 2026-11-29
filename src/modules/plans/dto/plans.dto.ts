import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PlanCode } from '@prisma/client';

export class PlanDefinitionDto {
  @ApiProperty()
  id: string;

  @ApiProperty({ enum: PlanCode })
  code: PlanCode;

  @ApiProperty()
  name: string;

  @ApiProperty({ example: 400.0 })
  monthlyPriceMxn: number;

  @ApiProperty({ example: 300.0 })
  setupFeeMxn: number;

  @ApiProperty({ example: 1 })
  maxUsers: number;

  @ApiProperty({ example: 3 })
  maxResources: number;

  @ApiPropertyOptional({ example: 300, nullable: true })
  maxAppointmentsMonth: number | null;

  @ApiPropertyOptional({ example: 100, nullable: true })
  maxCustomers: number | null;

  @ApiPropertyOptional({ example: 150, nullable: true })
  maxProducts: number | null;

  @ApiProperty({ example: 150 })
  maxAiRequestsMonth: number;

  @ApiProperty({
    type: 'object',
    additionalProperties: true,
    example: {
      whatsapp_automation: true,
      copilot_basic: true,
      google_calendar: true,
    },
  })
  features: Record<string, boolean>;
}

export class PlanQuotaUsageItemDto {
  @ApiProperty({ example: 12 })
  currentUsage: number;

  @ApiPropertyOptional({ example: 100, nullable: true })
  limit: number | null;

  @ApiProperty({ example: false })
  isExceeded: boolean;

  @ApiPropertyOptional({ example: 12.0, nullable: true })
  percentage: number | null;
}

export class QuotasUsageSummaryDto {
  @ApiProperty({ type: PlanQuotaUsageItemDto })
  resources: PlanQuotaUsageItemDto;

  @ApiProperty({ type: PlanQuotaUsageItemDto })
  customers: PlanQuotaUsageItemDto;

  @ApiProperty({ type: PlanQuotaUsageItemDto })
  products: PlanQuotaUsageItemDto;

  @ApiProperty({ type: PlanQuotaUsageItemDto })
  appointmentsMonth: PlanQuotaUsageItemDto;

  @ApiProperty({ type: PlanQuotaUsageItemDto })
  aiRequestsMonth: PlanQuotaUsageItemDto;

  @ApiProperty({ type: PlanQuotaUsageItemDto })
  users: PlanQuotaUsageItemDto;
}

export class PlanSummaryDto {
  @ApiProperty({ enum: PlanCode })
  code: PlanCode;

  @ApiProperty()
  name: string;
}

export class PlanUsageResponseDto {
  @ApiProperty()
  tenantId: string;

  @ApiProperty({ type: PlanSummaryDto })
  plan: PlanSummaryDto;

  @ApiProperty()
  currentPeriodStart: Date;

  @ApiProperty()
  currentPeriodEnd: Date;

  @ApiProperty({ type: QuotasUsageSummaryDto })
  quotas: QuotasUsageSummaryDto;

  @ApiProperty({
    type: 'object',
    additionalProperties: true,
    example: {
      whatsapp_automation: true,
      copilot_basic: true,
      copilot_full: false,
    },
  })
  features: Record<string, boolean>;
}
