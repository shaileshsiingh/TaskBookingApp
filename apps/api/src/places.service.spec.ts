import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import { PlacesService } from './places.service.js';

describe('PlacesService', () => {
  let service: PlacesService;
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockReset();
    service = new PlacesService();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('rejects searches shorter than 3 characters without calling Nominatim', async () => {
    await expect(service.search('MG')).rejects.toBeInstanceOf(BadRequestException);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('searches Nominatim with a required User-Agent and maps the response', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify([
          { display_name: 'MG Road, Bengaluru, Karnataka, India', lat: '12.9757', lon: '77.6049' },
        ]),
        { status: 200 },
      ),
    );

    const results = await service.search('MG Road Bengaluru');

    expect(results).toEqual([
      {
        label: 'MG Road, Bengaluru, Karnataka, India',
        address: 'MG Road, Bengaluru, Karnataka, India',
        latitude: 12.9757,
        longitude: 77.6049,
      },
    ]);
    const [requestUrl, requestInit] = fetchMock.mock.calls[0];
    if (!(requestUrl instanceof URL)) throw new Error('Expected a URL request.');
    expect(requestUrl.origin + requestUrl.pathname).toBe(
      'https://nominatim.openstreetmap.org/search',
    );
    expect(requestUrl.searchParams.get('q')).toBe('MG Road Bengaluru');
    expect(requestUrl.searchParams.get('countrycodes')).toBe('in');
    const headers = requestInit?.headers as Record<string, string>;
    expect(headers['User-Agent']).toContain('TaskPlatformApp');
  });

  it('caches results so an identical query does not hit Nominatim twice', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify([{ display_name: 'Koramangala, Bengaluru', lat: '12.93', lon: '77.62' }]),
        { status: 200 },
      ),
    );

    await service.search('Koramangala Bengaluru');
    await service.search('koramangala bengaluru');

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('surfaces a clear error instead of silently returning no results when Nominatim is unreachable', async () => {
    fetchMock.mockRejectedValueOnce(new Error('network down'));

    await expect(service.search('Indiranagar Bengaluru')).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });

  it('surfaces a clear error when Nominatim rejects the request (e.g. blocking the server IP)', async () => {
    fetchMock.mockResolvedValueOnce(new Response('blocked', { status: 403 }));

    await expect(service.search('Indiranagar Bengaluru')).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });

  it('drops malformed results instead of surfacing invalid coordinates', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify([
          { display_name: 'Whitefield, Bengaluru', lat: 'not-a-number', lon: '77.75' },
          { display_name: '', lat: '12.97', lon: '77.75' },
        ]),
        { status: 200 },
      ),
    );

    await expect(service.search('Whitefield Bengaluru')).resolves.toEqual([]);
  });
});
