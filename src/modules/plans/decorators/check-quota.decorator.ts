import { SetMetadata } from '@nestjs/common';
import type { PlanQuotaKey } from '../types/plan-features.type.js';

export const CHECK_QUOTA_KEY = 'check_quota';
export const CheckQuota = (quota: PlanQuotaKey) =>
  SetMetadata(CHECK_QUOTA_KEY, quota);
