import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  APIProvider,
  AdvancedMarker,
  Map as GoogleMap,
  Pin,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import type { MapMouseEvent } from '@vis.gl/react-google-maps';
import {
  Check,
  Crosshair,
  Loader2,
  MapPin,
  Navigation,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { DeviceLocation } from '../types/jarvis';
import {
  dispatchMapsQuotaExceeded,
  fetchGoogleMapsApiKey,
  formatCoordinates,
  pickLocationFromDevice,
  reverseGeocodeCoords,
} from '../lib/deviceLocation';

export type LocationPickerTarget =
  | 'device'
  | 'weather'
  | 'commuteHome'
  | 'commuteWork'
  | 'commuteOrigin'
  | 'commuteDest';

interface DeviceLocationModalProps {
  open: boolean;
  target: LocationPickerTarget;
  currentLocation: DeviceLocation | null;
  onClose: () => void;
  onConfirmLocation: (location: DeviceLocation, target: LocationPickerTarget) => void;
  onClearDeviceLocation: () => void;
}

const DEFAULT_CENTER = { lat: 37.7749, lng: -122.4194 };

function MapViewportSync({
  center,
  zoom,
}: {
  center: { lat: number; lng: number } | null;
  zoom: number;
}) {
  const map = useMap();
  useEffect(() => {
    if (!map || !center) return;
    map.panTo(center);
    map.setZoom(zoom);
  }, [map, center, zoom]);
  return null;
}

function PlacesSearchControl({
  onSelectPlace,
}: {
  onSelectPlace: (loc: DeviceLocation) => void;
}) {
  const placesLib = useMapsLibrary('places');
  const sessionTokenRef = useRef<google.maps.places.AutocompleteSessionToken | null>(null);
  const [query, setQuery] = useState('');
  const [suggestions, setSuggestions] = useState<google.maps.places.AutocompleteSuggestion[]>([]);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    if (!placesLib) return;
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setSuggestions([]);
      return;
    }

    const timer = window.setTimeout(async () => {
      try {
        setSearching(true);
        const { AutocompleteSessionToken, AutocompleteSuggestion } = placesLib;
        if (!sessionTokenRef.current) {
          sessionTokenRef.current = new AutocompleteSessionToken();
        }
        const res = await AutocompleteSuggestion.fetchAutocompleteSuggestions({
          input: trimmed,
          sessionToken: sessionTokenRef.current,
        });
        setSuggestions(res?.suggestions ?? []);
      } catch (err) {
        const msg = String(err ?? '');
        if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('OVER_QUERY_LIMIT') || msg.includes('429')) {
          dispatchMapsQuotaExceeded();
        }
        setSuggestions([]);
      } finally {
        setSearching(false);
      }
    }, 250);

    return () => window.clearTimeout(timer);
  }, [placesLib, query]);

  const handleSelectSuggestion = useCallback(
    async (suggestion: google.maps.places.AutocompleteSuggestion) => {
      if (!placesLib || !suggestion.placePrediction) return;
      try {
        const place = suggestion.placePrediction.toPlace();
        await place.fetchFields({
          fields: ['displayName', 'formattedAddress', 'location', 'addressComponents'],
        });
        const lat = place.location?.lat();
        const lng = place.location?.lng();
        if (typeof lat !== 'number' || typeof lng !== 'number') return;

        const formattedAddress =
          place.formattedAddress ||
          place.displayName ||
          suggestion.placePrediction.text?.text ||
          formatCoordinates(lat, lng);

        const cityComponent = place.addressComponents?.find(
          (c) =>
            c.types.includes('locality') ||
            c.types.includes('postal_town') ||
            c.types.includes('administrative_area_level_1'),
        );
        const city =
          cityComponent?.longText ||
          place.displayName ||
          formattedAddress.split(',')[0].trim();

        onSelectPlace({
          lat,
          lng,
          formattedAddress,
          city,
          source: 'search',
          placeId: place.id ?? undefined,
          updatedAt: new Date().toISOString(),
        });
        setQuery('');
        setSuggestions([]);
        sessionTokenRef.current = null;
      } catch (err) {
        const msg = String(err ?? '');
        if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('OVER_QUERY_LIMIT') || msg.includes('429')) {
          dispatchMapsQuotaExceeded();
        }
      }
    },
    [placesLib, onSelectPlace],
  );

  return (
    <div className="relative">
      <div className="relative flex items-center">
        <Search className="w-4 h-4 text-slate-400 absolute left-3 pointer-events-none" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search address, landmark, or city..."
          className="w-full h-10 pl-9 pr-9 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
        />
        {searching && (
          <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-500 absolute right-3" />
        )}
      </div>

      {suggestions.length > 0 && (
        <ul className="absolute z-20 mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg divide-y divide-slate-100 dark:divide-slate-800 max-h-52 overflow-y-auto">
          {suggestions.map((suggestion, idx) => (
            <li key={suggestion.placePrediction?.placeId ?? idx}>
              <button
                type="button"
                onClick={() => void handleSelectSuggestion(suggestion)}
                className="w-full text-left px-3 py-2.5 text-xs text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2"
              >
                <MapPin className="w-3.5 h-3.5 text-sky-500 shrink-0" />
                <span className="truncate">{suggestion.placePrediction?.text?.text}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const TARGET_TITLES: Record<LocationPickerTarget, string> = {
  device: 'Device Location',
  weather: 'Weather Location',
  commuteHome: 'Home Address',
  commuteWork: 'Work Address',
  commuteOrigin: 'Commute Origin',
  commuteDest: 'Commute Destination',
};

export const DeviceLocationModal: React.FC<DeviceLocationModalProps> = ({
  open,
  target,
  currentLocation,
  onClose,
  onConfirmLocation,
  onClearDeviceLocation,
}) => {
  const [apiKey, setApiKey] = useState<string>('');
  const [keyLoading, setKeyLoading] = useState(true);
  const [draftLocation, setDraftLocation] = useState<DeviceLocation | null>(currentLocation);
  const [mapCenter, setMapCenter] = useState<{ lat: number; lng: number } | null>(
    currentLocation ? { lat: currentLocation.lat, lng: currentLocation.lng } : null,
  );
  const [mapZoom, setMapZoom] = useState<number>(currentLocation ? 15 : 11);
  const [detectingGps, setDetectingGps] = useState(false);
  const [geocodingPin, setGeocodingPin] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setDraftLocation(currentLocation);
    if (currentLocation) {
      setMapCenter({ lat: currentLocation.lat, lng: currentLocation.lng });
      setMapZoom(15);
    }
    setError(null);
    let cancelled = false;
    setKeyLoading(true);
    fetchGoogleMapsApiKey().then((key) => {
      if (!cancelled) {
        setApiKey(key);
        setKeyLoading(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [open, currentLocation]);

  const handleDetectDeviceGps = async () => {
    setDetectingGps(true);
    setError(null);
    try {
      const loc = await pickLocationFromDevice();
      setDraftLocation(loc);
      setMapCenter({ lat: loc.lat, lng: loc.lng });
      setMapZoom(16);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to detect device location.');
    } finally {
      setDetectingGps(false);
    }
  };

  const handleMapClick = async (ev: MapMouseEvent) => {
    const latLng = ev.detail?.latLng;
    if (!latLng) return;
    const { lat, lng } = latLng;
    setGeocodingPin(true);
    setError(null);
    setDraftLocation({
      lat,
      lng,
      formattedAddress: formatCoordinates(lat, lng),
      city: formatCoordinates(lat, lng),
      source: 'map-pin',
      updatedAt: new Date().toISOString(),
    });
    try {
      const geo = await reverseGeocodeCoords(lat, lng);
      setDraftLocation({
        lat,
        lng,
        formattedAddress: geo.formattedAddress,
        city: geo.city,
        placeId: geo.placeId,
        source: 'map-pin',
        updatedAt: new Date().toISOString(),
      });
    } finally {
      setGeocodingPin(false);
    }
  };

  const handlePlaceSelect = useCallback((loc: DeviceLocation) => {
    setDraftLocation(loc);
    setMapCenter({ lat: loc.lat, lng: loc.lng });
    setMapZoom(16);
    setError(null);
  }, []);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-40 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Pick Location From Device"
    >
      <div className="w-full max-w-2xl rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 inline-flex items-center gap-2">
              <Navigation className="w-4 h-4 text-sky-500 shrink-0" />
              Pick {TARGET_TITLES[target]}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Detect live GPS from your device, search a place, or tap the map to drop a pin
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close location picker"
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 overflow-y-auto">
          {/* Primary Device GPS Trigger */}
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={detectingGps}
              onClick={() => void handleDetectDeviceGps()}
              className="px-4 py-2.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-medium inline-flex items-center gap-2 disabled:opacity-50"
            >
              {detectingGps ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Crosshair className="w-4 h-4" />
              )}
              {detectingGps ? 'Detecting Device GPS...' : 'Use My Device Location (GPS)'}
            </button>

            {currentLocation && (
              <button
                type="button"
                onClick={() => {
                  onClearDeviceLocation();
                  setDraftLocation(null);
                }}
                className="px-3 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Clear Saved Location
              </button>
            )}
          </div>

          {error && (
            <div className="p-3 rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/50 text-xs text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}

          {/* Interactive Google Map + Search */}
          {keyLoading ? (
            <div className="h-[320px] rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex items-center justify-center gap-2 text-xs text-slate-500">
              <Loader2 className="w-4 h-4 animate-spin text-sky-500" />
              Loading interactive map...
            </div>
          ) : apiKey ? (
            <APIProvider apiKey={apiKey} libraries={['marker', 'places']}>
              <div className="space-y-3">
                <PlacesSearchControl onSelectPlace={handlePlaceSelect} />
                <div className="h-[320px] w-full rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-950">
                  <GoogleMap
                    mapId="DEMO_MAP_ID"
                    defaultCenter={
                      draftLocation
                        ? { lat: draftLocation.lat, lng: draftLocation.lng }
                        : DEFAULT_CENTER
                    }
                    defaultZoom={draftLocation ? 15 : 11}
                    gestureHandling="greedy"
                    streetViewControl={false}
                    mapTypeControl={false}
                    internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
                    onClick={(ev) => void handleMapClick(ev)}
                    style={{ width: '100%', height: '100%' }}
                  >
                    <MapViewportSync center={mapCenter} zoom={mapZoom} />
                    {draftLocation && (
                      <AdvancedMarker
                        position={{ lat: draftLocation.lat, lng: draftLocation.lng }}
                        title={draftLocation.formattedAddress}
                      >
                        <Pin
                          background="#0284c7"
                          borderColor="#0369a1"
                          glyphColor="#ffffff"
                        />
                      </AdvancedMarker>
                    )}
                  </GoogleMap>
                </div>
              </div>
            </APIProvider>
          ) : (
            <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs text-slate-600 dark:text-slate-400">
              Google Maps preview is currently unavailable, but live device GPS detection above works directly via your device hardware.
            </div>
          )}

          {/* Selected Location Details */}
          <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 inline-flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-sky-500" />
                Selected Location
              </span>
              {geocodingPin && (
                <span className="text-xs text-slate-500 inline-flex items-center gap-1">
                  <Loader2 className="w-3 h-3 animate-spin" />
                  Resolving address...
                </span>
              )}
            </div>
            {draftLocation ? (
              <>
                <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                  {draftLocation.formattedAddress}
                </div>
                <div className="text-xs font-mono-tabular text-slate-500 dark:text-slate-400">
                  {formatCoordinates(draftLocation.lat, draftLocation.lng)}
                  {draftLocation.accuracyMeters ? ` · ±${draftLocation.accuracyMeters} m GPS` : ''}
                  {` · Source: ${draftLocation.source === 'gps' ? 'Device GPS' : draftLocation.source === 'search' ? 'Place Search' : 'Map Pin'}`}
                </div>
              </>
            ) : (
              <div className="text-xs text-slate-500 dark:text-slate-400">
                No location selected yet. Click "Use My Device Location (GPS)" or tap anywhere on the map.
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 bg-slate-50/70 dark:bg-slate-950/60">
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            Location is only captured on your request and can be cleared anytime.
          </span>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!draftLocation || geocodingPin}
              onClick={() => {
                if (!draftLocation) return;
                onConfirmLocation(draftLocation, target);
                onClose();
              }}
              className="px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-40"
            >
              <Check className="w-3.5 h-3.5" />
              Use This Location
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
