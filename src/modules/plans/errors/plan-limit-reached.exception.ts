import { HttpException, HttpStatus } from '@nestjs/common';
import { PlanCode } from '@prisma/client';

export interface PlanLimitReachedDetails {
  code: 'PLAN_LIMIT_REACHED';
  feature: string;
  currentPlan: PlanCode;
  requiredPlan: PlanCode;
  currentUsage: number;
  limit: number | null;
  message?: string;
}

export class PlanLimitReachedException extends HttpException {
  constructor(details: Omit<PlanLimitReachedDetails, 'code'>) {
    super(
      {
        code: 'PLAN_LIMIT_REACHED',
        ...details,
      },
      HttpStatus.FORBIDDEN,
    );
  }
}
