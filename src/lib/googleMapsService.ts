import { Loader } from '@googlemaps/js-api-loader';

export interface LatLng {
  lat: number;
  lng: number;
}

export interface RouteInfo {
  distance: string;
  duration: string;
  polyline: string;
}

export interface DistanceMatrixResult {
  distance: string;
  duration: string;
  distanceValue: number;
  durationValue: number;
}

class GoogleMapsService {
  private loader: Loader | null = null;
  private google: any = null;
  private apiKey: string = '';

  async initialize() {
    this.apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';
    
    if (!this.apiKey) {
      console.warn('Google Maps API key not found');
      return false;
    }

    if ((window as any).google?.maps) {
      this.google = (window as any).google;
      return true;
    }

    try {
      this.loader = new Loader({
        apiKey: this.apiKey,
        version: 'weekly',
        libraries: ['places', 'geometry', 'routes']
      });

      this.google = await this.loader.load();
      return true;
    } catch (error) {
      console.error('Error loading Google Maps:', error);
      return false;
    }
  }

  getGoogle() {
    return this.google || (window as any).google;
  }

  async geocodeAddress(address: string): Promise<LatLng | null> {
    const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';
    try {
      const response = await fetch(
        `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(address)}&key=${apiKey}`
      );
      const data = await response.json();
      
      if (data.status === 'OK' && data.results.length > 0) {
        const location = data.results[0].geometry.location;
        return { lat: location.lat, lng: location.lng };
      }
      return null;
    } catch (error) {
      console.error('Geocoding error:', error);
      return null;
    }
  }

  async reverseGeocode(lat: number, lng: number): Promise<string | null> {
    const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';
    try {
      const response = await fetch(
        `https://maps.googleapis.com/maps/api/geocode/json?latlng=${lat},${lng}&key=${apiKey}`
      );
      const data = await response.json();
      
      if (data.status === 'OK' && data.results.length > 0) {
        return data.results[0].formatted_address;
      }
      return null;
    } catch (error) {
      console.error('Reverse geocoding error:', error);
      return null;
    }
  }

  async getDirections(origin: LatLng, destination: LatLng): Promise<RouteInfo | null> {
    const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';
    try {
      const response = await fetch(
        `https://maps.googleapis.com/maps/api/directions/json?origin=${origin.lat},${origin.lng}&destination=${destination.lat},${destination.lng}&key=${apiKey}`
      );
      const data = await response.json();
      
      if (data.status === 'OK' && data.routes.length > 0) {
        const route = data.routes[0];
        const leg = route.legs[0];
        return {
          distance: leg.distance.text,
          duration: leg.duration.text,
          polyline: route.overview_polyline.points
        };
      }
      return null;
    } catch (error) {
      console.error('Directions error:', error);
      return null;
    }
  }

  async getComputedRoutes(origin: LatLng, destination: LatLng): Promise<any> {
    const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';
    try {
      const response = await fetch(
        'https://routes.googleapis.com/directions/v2:computeRoutes',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Goog-Api-Key': apiKey,
            'X-Goog-FieldMask': 'routes.duration,routes.distanceMeters,routes.polyline.encodedPolyline'
          },
          body: JSON.stringify({
            origin: {
              location: {
                latLng: {
                  latitude: origin.lat,
                  longitude: origin.lng
                }
              }
            },
            destination: {
              location: {
                latLng: {
                  latitude: destination.lat,
                  longitude: destination.lng
                }
              }
            },
            travelMode: 'DRIVE',
            routingPreference: 'TRAFFIC_AWARE',
            computeAlternativeRoutes: false,
            routeModifiers: {
              avoidTolls: false,
              avoidHighways: false,
              avoidFerries: false
            }
          })
        }
      );

      const data = await response.json();
      return data;
    } catch (error) {
      console.error('Routes API error:', error);
      return null;
    }
  }

  async getDistanceMatrix(origins: LatLng[], destinations: LatLng[]): Promise<DistanceMatrixResult[][]> {
    const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';
    try {
      const originsStr = origins.map(o => `${o.lat},${o.lng}`).join('|');
      const destinationsStr = destinations.map(d => `${d.lat},${d.lng}`).join('|');
      
      const response = await fetch(
        `https://maps.googleapis.com/maps/api/distancematrix/json?origins=${originsStr}&destinations=${destinationsStr}&key=${apiKey}`
      );
      const data = await response.json();
      
      if (data.status === 'OK') {
        return data.rows.map((row: any) => 
          row.elements.map((element: any) => ({
            distance: element.distance.text,
            duration: element.duration.text,
            distanceValue: element.distance.value,
            durationValue: element.duration.value
          }))
        );
      }
      return [];
    } catch (error) {
      console.error('Distance Matrix error:', error);
      return [];
    }
  }

  decodePolyline(encoded: string): LatLng[] {
    const points: LatLng[] = [];
    let index = 0;
    const len = encoded.length;
    let lat = 0;
    let lng = 0;

    while (index < len) {
      let b;
      let shift = 0;
      let result = 0;
      do {
        b = encoded.charCodeAt(index++) - 63;
        result |= (b & 0x1f) << shift;
        shift += 5;
      } while (b >= 0x20);
      const dlat = ((result & 1) ? ~(result >> 1) : (result >> 1));
      lat += dlat;

      shift = 0;
      result = 0;
      do {
        b = encoded.charCodeAt(index++) - 63;
        result |= (b & 0x1f) << shift;
        shift += 5;
      } while (b >= 0x20);
      const dlng = ((result & 1) ? ~(result >> 1) : (result >> 1));
      lng += dlng;

      points.push({ lat: lat / 1e5, lng: lng / 1e5 });
    }

    return points;
  }

  calculateDistance(point1: LatLng, point2: LatLng): number {
    const R = 6371;
    const dLat = this.toRad(point2.lat - point1.lat);
    const dLon = this.toRad(point2.lng - point1.lng);
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(this.toRad(point1.lat)) *
      Math.cos(this.toRad(point2.lat)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
  }

  private toRad(value: number): number {
    return (value * Math.PI) / 180;
  }

  createBusIcon(): string {
    return `data:image/svg+xml,${encodeURIComponent(`
      <svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="%23FFD700" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <rect x="4" y="4" width="16" height="16" rx="2" ry="2" fill="%234169E1"/>
        <path d="M4 9h16M9 9v11M15 9v11" stroke="%23FFD700"/>
        <circle cx="9" cy="19" r="1" fill="%23FFD700"/>
        <circle cx="15" cy="19" r="1" fill="%23FFD700"/>
      </svg>
    `)}`;
  }

  createHomeIcon(): string {
    return `data:image/svg+xml,${encodeURIComponent(`
      <svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="%23FF4500" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" fill="%23FF6347" stroke="%23FF4500"/>
        <polyline points="9 22 9 12 15 12 15 22" stroke="%23FF4500" fill="%23FFE4B5"/>
      </svg>
    `)}`;
  }
}

export const googleMapsService = new GoogleMapsService();
