import type { BusinessType } from '@prisma/client';

export interface GeocodedLocation {
  address: string;
  googlePlaceId: string;
  lat: number;
  lng: number;
}

export interface TenantProfileView {
  id: string;
  name: string;
  slug: string;
  businessType: BusinessType;
  customerLabel: string;
  resourceLabel: string;
  address: string | null;
  googlePlaceId: string | null;
  lat: number | null;
  lng: number | null;
  arrivalNotes: string | null;
  hasBankClabe: boolean;
  bankClabeMasked: string | null;
  logoUrl: string | null;
  onboardingCompleted: boolean;
  isActive: boolean;
  updatedAt: Date;
}
