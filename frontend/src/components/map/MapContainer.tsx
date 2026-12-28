import type { NearbyHospital } from '../../types';
import { defaultPlace, placeAt } from '../../locations';
import React, { useState, useEffect, useRef } from 'react';
import { MapContainer as LeafletMap, TileLayer, Marker, Popup, useMapEvents, useMap } from 'react-leaflet';
import L from 'leaflet';
import { MapPin, ShieldAlert, Ambulance } from 'lucide-react';
import { Hazard, HazardStatus } from '../../types';
import { getHazardImageUrl } from '../../services/api';
import { StatusBadge } from '../common/StatusBadge';

interface MapContainerProps {
  initialLat?: number;
  initialLon?: number;
  initialZoom?: number;
  onLocationSelect?: (lat: number, lon: number) => void;
  hazards?: Hazard[];
  hospitals?: NearbyHospital[];
  disabled?: boolean;
  focusHazard?: Hazard | null;
  onNavigateToRisk?: (lat: number, lon: number) => void;
  onNavigateToEmergency?: (lat: number, lon: number) => void;
}

// Severity-based marker colors
const severityColors: Record<string, string> = {
  low: '#10b981',
  medium: '#f59e0b',
  high: '#f97316',
  critical: '#ef4444',
};
const hazardStatusVariants: Record<HazardStatus, 'success' | 'warning' | 'danger' | 'info' | 'neutral'> = {
  reported: 'neutral',
  verified: 'success',
  in_progress: 'info',
  resolved: 'success',
  dismissed: 'neutral',
};

// Custom modern SVG marker for Leaflet using DivIcon (avoids broken PNG bundle issues)
const createModernPin = (color: string = '#086b69') => {
  return L.divIcon({
    className: 'custom-map-pin',
    html: `
      <div style="position: relative; transform: translate(-50%, -100%);">
        <div style="
          background: ${color};
          color: white;
          width: 32px;
          height: 32px;
          border-radius: 50% 50% 50% 0;
          transform: rotate(-45deg);
          display: flex;
          align-items: center;
          justify-content: center;
          box-shadow: 0 4px 14px rgba(15,23,42,0.25);
          border: 2px solid white;
        ">
          <div style="transform: rotate(45deg); font-size: 18px; font-weight: 700;">•</div>
        </div>
      </div>
    `,
    iconSize: [32, 32],
    iconAnchor: [16, 32],
    popupAnchor: [0, -32],
  });
};

// Hazard-specific marker with severity color
const createHazardPin = (severity: string) => {
  const color = severityColors[severity] || '#f59e0b';
  return L.divIcon({
    className: 'hazard-map-pin',
    html: `
      <div style="position: relative; transform: translate(-50%, -100%);">
        <div style="
          background: ${color};
          color: white;
          width: 28px;
          height: 28px;
          border-radius: 50% 50% 50% 0;
          transform: rotate(-45deg);
          display: flex;
          align-items: center;
          justify-content: center;
          box-shadow: 0 3px 12px rgba(15,23,42,0.25);
          border: 2px solid white;
        ">
          <div style="transform: rotate(45deg); font-size: 16px; font-weight: 700;">!</div>
        </div>
      </div>
    `,
    iconSize: [28, 28],
    iconAnchor: [14, 28],
    popupAnchor: [0, -28],
  });
};

// Component to handle map clicks and user coordinate inspection
const MapClickHandler: React.FC<{ onSelect: (lat: number, lon: number) => void }> = ({ onSelect }) => {
  useMapEvents({
    click(e) {
      onSelect(e.latlng.lat, e.latlng.lng);
    },
  });
  return null;
};

// Component to programmatically fly to a position
const MapFlyTo: React.FC<{ lat: number; lon: number; zoom?: number }> = ({ lat, lon, zoom = 16 }) => {
  const map = useMap();
  useEffect(() => {
    map.flyTo([lat, lon], zoom, { duration: 0.8 });
  }, [lat, lon, zoom, map]);
  return null;
};

export const MapResizeHandler: React.FC = () => {
  const map = useMap();

  useEffect(() => {
    const mapContainer = map.getContainer();
    const invalidateSize = () => map.invalidateSize({ pan: false });

    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(invalidateSize);
      observer.observe(mapContainer);
      return () => observer.disconnect();
    }

    window.addEventListener('resize', invalidateSize);
    return () => window.removeEventListener('resize', invalidateSize);
  }, [map]);

  return null;
};

const hospitalIcon = L.divIcon({
  className: 'rounded-full bg-red-700 text-white text-center font-bold border-2 border-white shadow',
  html: '<span style="line-height:24px">H</span>', iconSize: [28,28],
});

function FollowPoint({lat, lon}: {lat:number; lon:number}) {
  const map = useMap();
  useEffect(() => {
    if (map.getBounds().contains([lat,lon])) return;
    const id = window.setTimeout(() => map.setView([lat,lon], 13, {animate:false}), 450);
    return () => window.clearTimeout(id);
  }, [lat,lon,map]);
  return null;
}

export const MapContainer: React.FC<MapContainerProps> = ({
  initialLat = defaultPlace.lat,
  initialLon = defaultPlace.lon,
  initialZoom = placeAt(initialLat, initialLon)?.zoom ?? 13,
  onLocationSelect,
  hazards = [], hospitals = [], disabled = false,
  focusHazard,
  onNavigateToRisk,
  onNavigateToEmergency,
}) => {
  const [clickedCoord, setClickedCoord] = useState<{ lat: number; lon: number } | null>({
    lat: initialLat,
    lon: initialLon,
  });
  useEffect(() => {
    setClickedCoord({lat: initialLat, lon: initialLon});
  }, [initialLat, initialLon]);
  const hazardMarkers = useRef<Record<string, L.Marker | null>>({});

  useEffect(() => {
    if (focusHazard) {
      hazardMarkers.current[focusHazard.id]?.openPopup();
    }
  }, [focusHazard]);

  const handleMapClick = (lat: number, lon: number) => {
    if (disabled) return;
    setClickedCoord({ lat, lon });
    if (onLocationSelect) {
      onLocationSelect(lat, lon);
    }
  };

  const selectedLocationIcon = createModernPin('#086b69');

  return (
    <div
      className="relative w-full overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm"
      style={{ height: 'clamp(22rem, 68vh, 46rem)' }}
    >
      <LeafletMap
        center={[initialLat, initialLon]}
        zoom={initialZoom}
        scrollWheelZoom={true}
        className="w-full h-full"
      >
        <MapResizeHandler />
        {!focusHazard && <FollowPoint lat={initialLat} lon={initialLon} />}
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors'
          url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
          maxZoom={19}
        />

        <MapClickHandler onSelect={handleMapClick} />

        {/* Fly to focused hazard if set */}
        {focusHazard && (
          <MapFlyTo lat={focusHazard.latitude} lon={focusHazard.longitude} />
        )}

        {/* Selected location marker */}
        {clickedCoord && (
          <Marker position={[clickedCoord.lat, clickedCoord.lon]} icon={selectedLocationIcon}>
            <Popup>
              <div className="space-y-3">
                <h3 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                  <MapPin className="h-4 w-4 text-blue-600" />
                  Selected map location
                </h3>
                <p className="font-mono text-sm text-slate-700">
                  {clickedCoord.lat.toFixed(5)}, {clickedCoord.lon.toFixed(5)}
                </p>
                {(onNavigateToRisk || onNavigateToEmergency) && (
                  <div className="border-t border-slate-200 pt-3 flex flex-col gap-2">
                    {onNavigateToRisk && (
                      <button
                        type="button"
                        onClick={() => onNavigateToRisk(clickedCoord.lat, clickedCoord.lon)}
                        className="ui-button ui-button-outline w-full"
                      >
                        <ShieldAlert className="h-4 w-4 text-blue-600" />
                        <span>Crash history</span>
                      </button>
                    )}
                    {onNavigateToEmergency && (
                      <button
                        type="button"
                        onClick={() => onNavigateToEmergency(clickedCoord.lat, clickedCoord.lon)}
                        className="ui-button ui-button-outline w-full"
                      >
                        <Ambulance className="h-4 w-4 text-rose-600" />
                        <span>Find Hospitals Near Pin</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            </Popup>
          </Marker>
        )}

        {/* Hazard report markers from backend */}
        {hospitals.map(h => (
          <Marker key={h.id} position={[h.latitude,h.longitude]} icon={hospitalIcon}>
            <Popup>{h.name}</Popup>
          </Marker>
        ))}
        {hazards.map((hazard) => {
          const hazardPin = createHazardPin(hazard.severity);
          const imageUrl = getHazardImageUrl(hazard.image_url);

          return (
            <Marker
              key={hazard.id}
              ref={(marker) => {
                hazardMarkers.current[hazard.id] = marker;
              }}
              position={[hazard.latitude, hazard.longitude]}
              icon={hazardPin}
            >
              <Popup maxWidth={320} minWidth={220}>
                <div className="space-y-3" style={{ minWidth: '200px' }}>
                  <div className="space-y-2">
                    <h3 className="text-base font-semibold text-slate-900">{hazard.title}</h3>
                    <p className="ui-secondary capitalize">{hazard.hazard_type.replace(/_/g, ' ')}</p>
                    <div className="flex flex-wrap gap-2">
                      <StatusBadge
                        status={`${hazard.severity} severity`}
                        variant={hazard.severity === 'critical' ? 'danger' : hazard.severity === 'high' || hazard.severity === 'medium' ? 'warning' : 'success'}
                      />
                      <StatusBadge
                        status={hazard.status.replace(/_/g, ' ')}
                        variant={hazardStatusVariants[hazard.status]}
                      />
                    </div>
                  </div>

                  {hazard.description && (
                    <p className="ui-body">
                      {hazard.description}
                    </p>
                  )}

                  {imageUrl && (
                    <div className="rounded-lg overflow-hidden border border-slate-200 bg-slate-50">
                      <img
                        src={imageUrl}
                        alt={hazard.title}
                        className="w-full h-32 object-cover"
                        onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }}
                      />
                    </div>
                  )}

                  <div className="border-t border-slate-200 pt-3 space-y-2">
                    <div className="ui-secondary">Location</div>
                    <div className="font-mono text-sm text-slate-700">
                      {hazard.latitude.toFixed(5)}, {hazard.longitude.toFixed(5)}
                    </div>
                    <div className="ui-secondary">
                      Reported {new Date(hazard.created_at).toLocaleString()}
                    </div>
                  </div>

                  <div className="ui-secondary border-t border-slate-200 pt-2">
                    User-submitted observation; status is shown as reported by the system.
                  </div>

                  {(onNavigateToRisk || onNavigateToEmergency) && (
                    <div className="border-t border-slate-200 pt-3 flex flex-col gap-2">
                      {onNavigateToRisk && (
                        <button
                          type="button"
                          onClick={() => onNavigateToRisk(hazard.latitude, hazard.longitude)}
                          className="ui-button ui-button-outline w-full"
                        >
                          <ShieldAlert className="h-4 w-4 text-blue-600" />
                          <span>Assess Corridor Risk</span>
                        </button>
                      )}
                      {onNavigateToEmergency && (
                        <button
                          type="button"
                          onClick={() => onNavigateToEmergency(hazard.latitude, hazard.longitude)}
                          className="ui-button ui-button-outline w-full"
                        >
                          <Ambulance className="h-4 w-4 text-rose-600" />
                          <span>Locate Nearby Hospitals</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </Popup>
            </Marker>
          );
        })}
      </LeafletMap>
    </div>
  );
};
