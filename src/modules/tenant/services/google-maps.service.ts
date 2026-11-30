import {
  BadRequestException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { AppConfigService } from '../../../core/config/app-config.service.js';
import type { GeocodedLocation } from '../entities/tenant-profile.entity.js';

interface GoogleGeocodeApiResponse {
  status: string;
  error_message?: string;
  results?: Array<{
    formatted_address: string;
    place_id: string;
    geometry: {
      location: {
        lat: number;
        lng: number;
      };
    };
  }>;
}

@Injectable()
export class GoogleMapsService {
  private readonly logger = new Logger(GoogleMapsService.name);

  constructor(private readonly appConfig: AppConfigService) {}

  isConfigured(): boolean {
    return Boolean(this.appConfig.googleMapsApiKey);
  }

  async resolveLocation(input: {
    address?: string;
    googlePlaceId?: string;
  }): Promise<GeocodedLocation> {
    const apiKey = this.appConfig.googleMapsApiKey;
    if (!apiKey) {
      throw new ServiceUnavailableException(
        'GOOGLE_MAPS_API_KEY no esta configurada en el servidor',
      );
    }

    const params = new URLSearchParams({
      key: apiKey,
      language: 'es',
    });

    if (input.googlePlaceId) {
      params.set('place_id', input.googlePlaceId);
    } else if (input.address) {
      params.set('address', input.address);
    } else {
      throw new BadRequestException(
        'Debes proporcionar address o googlePlaceId para geocodificar',
      );
    }

    const url = `https://maps.googleapis.com/maps/api/geocode/json?${params.toString()}`;

    let response: Response;
    try {
      response = await fetch(url, {
        method: 'GET',
        signal: AbortSignal.timeout(8000),
      });
    } catch (error) {
      this.logger.error(
        `Google Maps Geocoding request failed: ${error instanceof Error ? error.message : 'unknown'}`,
      );
      throw new ServiceUnavailableException(
        'No fue posible contactar a Google Maps Platform',
      );
    }

    if (!response.ok) {
      throw new ServiceUnavailableException(
        `Google Maps Platform respondio con estado HTTP ${response.status}`,
      );
    }

    const payload = (await response.json()) as GoogleGeocodeApiResponse;
    if (payload.status === 'ZERO_RESULTS' || !payload.results?.length) {
      throw new BadRequestException(
        'No se encontro la ubicacion especificada en Google Maps',
      );
    }

    if (payload.status !== 'OK') {
      this.logger.warn(
        `Google Maps Geocoding status=${payload.status}: ${payload.error_message ?? 'no detail'}`,
      );
      throw new BadRequestException(
        `Google Maps no pudo validar la direccion (${payload.status})`,
      );
    }

    const best = payload.results[0];
    return {
      address: best.formatted_address,
      googlePlaceId: best.place_id,
      lat: best.geometry.location.lat,
      lng: best.geometry.location.lng,
    };
  }

  buildGoogleMapsUrl(lat: number, lng: number, googlePlaceId?: string | null): string {
    const base = `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
    return googlePlaceId
      ? `${base}&query_place_id=${encodeURIComponent(googlePlaceId)}`
      : base;
  }
}
