import {
  BadRequestException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';

export type PlaceResult = {
  label: string;
  address: string;
  latitude: number;
  longitude: number;
};

type NominatimResult = {
  display_name?: unknown;
  lat?: unknown;
  lon?: unknown;
};

type CacheEntry = {
  expiresAt: number;
  results: PlaceResult[];
};

const CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_CACHE_ENTRIES = 200;
const MIN_REQUEST_GAP_MS = 1100;

// Nominatim's usage policy (https://operations.osmfoundation.org/policies/nominatim/)
// caps the public instance at roughly one request per second across an
// entire application and explicitly forbids calling it on every keystroke
// ("auto-complete ... you must not implement such a service on the client
// side"). This service is only ever called from an explicit search action
// (a button tap / keyboard submit) in the apps, never per-keystroke, and
// serializes + caches requests here so the combined traffic from every
// user of the app still respects that single shared rate limit.
@Injectable()
export class PlacesService {
  private readonly logger = new Logger(PlacesService.name);
  private readonly cache = new Map<string, CacheEntry>();
  private lastRequestAt = 0;
  private queue: Promise<unknown> = Promise.resolve();

  async search(rawQuery: string): Promise<PlaceResult[]> {
    const query = rawQuery.trim();
    if (query.length < 3) {
      throw new BadRequestException('Enter at least 3 characters to search for an address.');
    }

    const cacheKey = query.toLowerCase();
    const cached = this.cache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.results;
    }

    const results = await this.enqueue(() => this.fetchFromNominatim(query));
    this.storeInCache(cacheKey, results);
    return results;
  }

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = this.queue.then(() => this.throttle()).then(task);
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async throttle(): Promise<void> {
    const wait = this.lastRequestAt + MIN_REQUEST_GAP_MS - Date.now();
    if (wait > 0) {
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
    this.lastRequestAt = Date.now();
  }

  private async fetchFromNominatim(query: string): Promise<PlaceResult[]> {
    const url = new URL('https://nominatim.openstreetmap.org/search');
    url.searchParams.set('format', 'jsonv2');
    url.searchParams.set('q', query);
    url.searchParams.set('limit', '5');
    url.searchParams.set('countrycodes', 'in');

    let response: Response;
    try {
      response = await fetch(url, {
        headers: {
          // Nominatim's policy requires a clear, identifying User-Agent.
          'User-Agent': 'TaskPlatformApp/1.0 (+https://taskbookingapp-admin.onrender.com)',
          'Accept-Language': 'en',
        },
        signal: AbortSignal.timeout(10_000),
      });
    } catch (error) {
      this.logger.error(
        'Could not reach the address search service.',
        error instanceof Error ? error.stack : String(error),
      );
      throw new ServiceUnavailableException(
        'Address search is temporarily unavailable. Please try again.',
      );
    }

    if (!response.ok) {
      const body = await response.text().catch(() => '');
      this.logger.error(
        `Address search failed with HTTP ${response.status}: ${body.slice(0, 300)}`,
      );
      throw new ServiceUnavailableException(
        'Address search is temporarily unavailable. Please try again.',
      );
    }

    let payload: unknown;
    try {
      payload = await response.json();
    } catch (error) {
      this.logger.error(
        'Address search returned an unreadable response.',
        error instanceof Error ? error.stack : String(error),
      );
      throw new ServiceUnavailableException(
        'Address search is temporarily unavailable. Please try again.',
      );
    }
    if (!Array.isArray(payload)) {
      this.logger.error('Address search returned an unexpected response shape.');
      throw new ServiceUnavailableException(
        'Address search is temporarily unavailable. Please try again.',
      );
    }

    return (payload as NominatimResult[])
      .map((item) => {
        const label = typeof item.display_name === 'string' ? item.display_name : '';
        const latitude = Number(item.lat);
        const longitude = Number(item.lon);
        if (!label || !Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
        return { label, address: label, latitude, longitude };
      })
      .filter((item): item is PlaceResult => item !== null);
  }

  private storeInCache(key: string, results: PlaceResult[]): void {
    if (this.cache.size >= MAX_CACHE_ENTRIES) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey !== undefined) this.cache.delete(oldestKey);
    }
    this.cache.set(key, { results, expiresAt: Date.now() + CACHE_TTL_MS });
  }
}
