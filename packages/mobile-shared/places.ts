import { apiBaseUrl } from './api';
import { fetchJson } from './api';

export type PlaceResult = {
  label: string;
  address: string;
  latitude: number;
  longitude: number;
};

// Always a deliberate, single-shot search (button tap / keyboard submit) --
// never call this per-keystroke. The API proxies to OpenStreetMap's
// Nominatim service, whose usage policy explicitly forbids autocomplete-style
// requests; see apps/api/src/places.service.ts for the full explanation.
export async function searchPlaces(query: string): Promise<PlaceResult[]> {
  const trimmed = query.trim();
  if (trimmed.length < 3) return [];
  return fetchJson<PlaceResult[]>(
    `${apiBaseUrl}/places/search?q=${encodeURIComponent(trimmed)}`,
  );
}
