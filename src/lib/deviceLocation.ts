import type { DeviceLocation } from '../types/jarvis';

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

export function formatCoordinates(lat: number, lng: number): string {
  return `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
}

export function isLocationExpired(loc: DeviceLocation | null): boolean {
  if (!loc?.updatedAt) return false;
  const ts = Date.parse(loc.updatedAt);
  if (!Number.isFinite(ts)) return false;
  return Date.now() - ts > THIRTY_DAYS_MS;
}

export function dispatchMapsQuotaExceeded(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
  }
}

export async function fetchGoogleMapsApiKey(): Promise<string> {
  const viteKey = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined)?.trim();
  if (viteKey) return viteKey;
  try {
    const res = await fetch('/api/maps/config');
    if (!res.ok) return '';
    const data = await res.json();
    return typeof data?.apiKey === 'string' ? data.apiKey.trim() : '';
  } catch {
    return '';
  }
}

export interface GpsPositionResult {
  lat: number;
  lng: number;
  accuracyMeters: number;
}

export function requestDeviceGpsLocation(): Promise<GpsPositionResult> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      reject(new Error('Device geolocation is not supported in this browser.'));
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracyMeters: Math.round(pos.coords.accuracy || 0),
        });
      },
      (err) => {
        switch (err.code) {
          case err.PERMISSION_DENIED:
            reject(
              new Error(
                'Location permission was denied. Allow location access in your browser or device settings and try again.',
              ),
            );
            break;
          case err.POSITION_UNAVAILABLE:
            reject(new Error('Device GPS position is currently unavailable. Try moving near a window or checking location services.'));
            break;
          case err.TIMEOUT:
            reject(new Error('Device location request timed out. Please try again.'));
            break;
          default:
            reject(new Error(err.message || 'Unable to read location from your device.'));
        }
      },
      {
        enableHighAccuracy: true,
        timeout: 12000,
        maximumAge: 60000,
      },
    );
  });
}

export async function reverseGeocodeCoords(
  lat: number,
  lng: number,
): Promise<{ formattedAddress: string; city: string; placeId?: string }> {
  const fallback = formatCoordinates(lat, lng);
  try {
    const res = await fetch(
      `/api/maps/reverse-geocode?lat=${encodeURIComponent(String(lat))}&lng=${encodeURIComponent(String(lng))}`,
    );
    const data = await res.json().catch(() => ({}));
    if (res.status === 429 || data?.quotaExceeded || data?.error?.status === 'RESOURCE_EXHAUSTED') {
      dispatchMapsQuotaExceeded();
      return { formattedAddress: fallback, city: fallback };
    }
    if (!res.ok) {
      return { formattedAddress: fallback, city: fallback };
    }
    return {
      formattedAddress:
        typeof data?.formattedAddress === 'string' && data.formattedAddress.trim()
          ? data.formattedAddress.trim()
          : fallback,
      city:
        typeof data?.city === 'string' && data.city.trim()
          ? data.city.trim()
          : fallback,
      placeId: typeof data?.placeId === 'string' ? data.placeId : undefined,
    };
  } catch {
    return { formattedAddress: fallback, city: fallback };
  }
}

export async function pickLocationFromDevice(): Promise<DeviceLocation> {
  const gps = await requestDeviceGpsLocation();
  const geo = await reverseGeocodeCoords(gps.lat, gps.lng);
  return {
    lat: gps.lat,
    lng: gps.lng,
    formattedAddress: geo.formattedAddress,
    city: geo.city,
    accuracyMeters: gps.accuracyMeters,
    source: 'gps',
    placeId: geo.placeId,
    updatedAt: new Date().toISOString(),
  };
}
