import { SetMetadata } from '@nestjs/common';
import type { PlanFeatureKey } from '../types/plan-features.type.js';

export const REQUIRES_FEATURE_KEY = 'requires_feature';
export const RequiresFeature = (feature: PlanFeatureKey) =>
  SetMetadata(REQUIRES_FEATURE_KEY, feature);
