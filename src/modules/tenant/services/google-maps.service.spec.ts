import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppConfigService } from '../../../core/config/app-config.service.js';
import { GoogleMapsService } from './google-maps.service.js';

describe('GoogleMapsService', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('throws ServiceUnavailableException when GOOGLE_MAPS_API_KEY is missing', async () => {
    const service = new GoogleMapsService({
      googleMapsApiKey: undefined,
    } as AppConfigService);

    await expect(
      service.resolveLocation({ address: 'Av. Reforma 222, CDMX' }),
    ).rejects.toThrow(ServiceUnavailableException);
  });

  it('normalizes address, googlePlaceId, lat and lng from Google Geocoding API', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({
        status: 'OK',
        results: [
          {
            formatted_address: 'Av. Paseo de la Reforma 222, CDMX, Mexico',
            place_id: 'ChIJ_MOCK_PLACE_ID',
            geometry: { location: { lat: 19.4285, lng: -99.1636 } },
          },
        ],
      }),
    } as Response);

    const service = new GoogleMapsService({
      googleMapsApiKey: 'AIzaTestKey',
    } as AppConfigService);

    const res = await service.resolveLocation({ address: 'Reforma 222' });

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(res).toEqual({
      address: 'Av. Paseo de la Reforma 222, CDMX, Mexico',
      googlePlaceId: 'ChIJ_MOCK_PLACE_ID',
      lat: 19.4285,
      lng: -99.1636,
    });
  });

  it('throws BadRequestException on ZERO_RESULTS', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({ status: 'ZERO_RESULTS', results: [] }),
    } as Response);

    const service = new GoogleMapsService({
      googleMapsApiKey: 'AIzaTestKey',
    } as AppConfigService);

    await expect(
      service.resolveLocation({ address: 'Direccion inexistente xyz 999' }),
    ).rejects.toThrow(BadRequestException);
  });
});
