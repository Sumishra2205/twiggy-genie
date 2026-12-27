export interface TwiggyCityCoord {
  name: string;
  lat: number;
  lng: number;
}

export const TWIGGY_CITY_COORDS: TwiggyCityCoord[] = [
  { name: 'Bengaluru', lat: 12.9716, lng: 77.5946 },
  { name: 'Mumbai', lat: 19.076, lng: 72.8777 },
  { name: 'Delhi', lat: 28.6139, lng: 77.209 },
  { name: 'Hyderabad', lat: 17.385, lng: 78.4867 },
  { name: 'Chennai', lat: 13.0827, lng: 80.2707 },
  { name: 'Pune', lat: 18.5204, lng: 73.8567 },
];

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function findNearestTwiggyCity(lat: number, lng: number): string {
  let best = TWIGGY_CITY_COORDS[0];
  let bestDist = Infinity;
  for (const c of TWIGGY_CITY_COORDS) {
    const d = haversineKm(lat, lng, c.lat, c.lng);
    if (d < bestDist) {
      bestDist = d;
      best = c;
    }
  }
  return best.name;
}

export interface DetectedLocation {
  lat: number;
  lng: number;
  city: string;
  address: string;
  areaLabel: string;
}

async function reverseGeocode(lat: number, lng: number): Promise<{ address: string; areaLabel: string } | null> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const url = `https://nominatim.openstreetmap.org/reverse?format=json&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lng)}`;
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    const data = (await res.json()) as {
      display_name?: string;
      address?: {
        road?: string;
        neighbourhood?: string;
        suburb?: string;
        city_district?: string;
        town?: string;
        city?: string;
        state_district?: string;
      };
    };
    const addr = data.address || {};
    const areaParts = [addr.road, addr.neighbourhood || addr.suburb || addr.city_district || addr.town].filter(Boolean) as string[];
    const areaLabel =
      addr.neighbourhood ||
      addr.suburb ||
      addr.road ||
      addr.city_district ||
      addr.town ||
      (data.display_name ? data.display_name.split(',')[0].trim() : '');
    const readable =
      areaParts.length > 0
        ? areaParts.join(', ')
        : data.display_name
          ? data.display_name
              .split(',')
              .slice(0, 2)
              .map((s) => s.trim())
              .filter(Boolean)
              .join(', ')
          : '';
    if (!readable) return null;
    return { address: readable, areaLabel: areaLabel || readable };
  } catch {
    return null;
  }
}

export function detectCurrentLocation(): Promise<DetectedLocation> {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator) || !navigator.geolocation) {
      reject(new Error('Browser geolocation is unavailable.'));
      return;
    }

    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(5));
        const lng = Number(pos.coords.longitude.toFixed(5));
        const city = findNearestTwiggyCity(lat, lng);
        const geo = await reverseGeocode(lat, lng);
        const fallback = `${lat.toFixed(3)}, ${lng.toFixed(3)}`;
        resolve({
          lat,
          lng,
          city,
          address: geo?.address || `GPS (${fallback})`,
          areaLabel: geo?.areaLabel || fallback,
        });
      },
      (err) => {
        const msg =
          err.code === err.PERMISSION_DENIED
            ? 'Location permission denied — using your saved city.'
            : err.code === err.TIMEOUT
              ? 'Location request timed out — using your saved city.'
              : err.message || 'Could not detect location — using your saved city.';
        reject(new Error(msg));
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  });
}
