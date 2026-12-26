export interface CityMeta {
  name: string;
  lat: number;
  lng: number;
  defaultAddress: string;
  areaHint: string;
}

export const CITY_COORDS: Record<string, CityMeta> = {
  Bengaluru: {
    name: 'Bengaluru',
    lat: 12.9716,
    lng: 77.5946,
    defaultAddress: '42 MG Road, Indiranagar, Bengaluru 560038',
    areaHint: 'Indiranagar',
  },
  Mumbai: {
    name: 'Mumbai',
    lat: 19.076,
    lng: 72.8777,
    defaultAddress: '18 Linking Road, Bandra West, Mumbai 400050',
    areaHint: 'Bandra West',
  },
  Delhi: {
    name: 'Delhi',
    lat: 28.6139,
    lng: 77.209,
    defaultAddress: '11 Connaught Place, New Delhi 110001',
    areaHint: 'Connaught Place',
  },
  Hyderabad: {
    name: 'Hyderabad',
    lat: 17.385,
    lng: 78.4867,
    defaultAddress: '74 Jubilee Hills Road 36, Hyderabad 500033',
    areaHint: 'Jubilee Hills',
  },
  Pune: {
    name: 'Pune',
    lat: 18.5204,
    lng: 73.8567,
    defaultAddress: '9 Koregaon Park Lane 6, Pune 411001',
    areaHint: 'Koregaon Park',
  },
  Chennai: {
    name: 'Chennai',
    lat: 13.0827,
    lng: 80.2707,
    defaultAddress: '23 Cathedral Road, Gopalapuram, Chennai 600086',
    areaHint: 'Gopalapuram',
  },
};

export function normalizeCity(city?: string | null): string {
  if (!city) return 'Bengaluru';
  const trimmed = city.trim().toLowerCase();
  if (trimmed === 'bangalore' || trimmed === 'blr' || trimmed === 'bengaluru') return 'Bengaluru';
  if (trimmed === 'bombay' || trimmed === 'bom' || trimmed === 'mumbai') return 'Mumbai';
  if (trimmed === 'new delhi' || trimmed === 'del' || trimmed === 'delhi' || trimmed === 'ncr') return 'Delhi';
  if (trimmed === 'hyd' || trimmed === 'hyderabad') return 'Hyderabad';
  if (trimmed === 'pun' || trimmed === 'pune') return 'Pune';
  if (trimmed === 'madras' || trimmed === 'maa' || trimmed === 'chennai') return 'Chennai';
  return CITY_COORDS[city.trim()] ? city.trim() : 'Bengaluru';
}

export function getCityMeta(city?: string | null): CityMeta {
  const normalized = normalizeCity(city);
  return CITY_COORDS[normalized] ?? CITY_COORDS.Bengaluru;
}

/**
 * Great-circle Haversine distance in kilometers.
 */
export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 100) / 100;
}

/**
 * City-traffic-adjusted travel time in minutes (~22 km/h average + 3 min pickup buffer).
 * Capped reasonably between 6 and 45 minutes within city bounds.
 */
export function estimateTravelMinutes(distanceKm: number): number {
  const raw = Math.round(3 + (distanceKm / 22) * 60);
  return Math.max(6, Math.min(45, raw));
}

export function calculateEta(prepMinutes: number, distanceKm: number): {
  distance_km: number;
  travel_minutes: number;
  eta_minutes: number;
} {
  const travel_minutes = estimateTravelMinutes(distanceKm);
  return {
    distance_km: distanceKm,
    travel_minutes,
    eta_minutes: prepMinutes + travel_minutes,
  };
}

export function calculateFees(subtotal: number, distanceKm: number): {
  subtotal: number;
  delivery_fee: number;
  tax: number;
  total: number;
} {
  if (subtotal <= 0) {
    return { subtotal: 0, delivery_fee: 0, tax: 0, total: 0 };
  }
  const delivery_fee = distanceKm <= 3 ? 25 : distanceKm <= 7 ? 35 : 49;
  const tax = Math.round(subtotal * 0.05); // 5% GST on restaurant food in India
  return {
    subtotal,
    delivery_fee,
    tax,
    total: subtotal + delivery_fee + tax,
  };
}
