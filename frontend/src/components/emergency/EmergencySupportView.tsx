import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  Ambulance,
  AlertTriangle,
  ExternalLink,
  Info,
  Locate,
  MapPin,
  Navigation,
  Phone,
  RotateCcw,
  Search,
} from 'lucide-react';
import { NearbyHospital, NearbyHospitalsResponse } from '../../types';
import { fetchNearbyHospitals, getApiErrorMessage } from '../../services/api';
import { StatusBadge } from '../common/StatusBadge';

export interface EmergencySupportViewProps {
  initialLat?: number;
  initialLon?: number;
  onNavigateToRisk?: (lat: number, lon: number) => void;
  onNavigateToMap?: (lat: number, lon: number) => void;
}

export const EmergencySupportView: React.FC<EmergencySupportViewProps> = ({
  initialLat = 12.9716,
  initialLon = 77.5946,
  onNavigateToRisk,
  onNavigateToMap,
}) => {
  const [latitude, setLatitude] = useState(initialLat);
  const [longitude, setLongitude] = useState(initialLon);
  const [radiusKm, setRadiusKm] = useState(10);
  const [emergencyOnly, setEmergencyOnly] = useState(true);
  const [loading, setLoading] = useState(true);
  const [geoLocating, setGeoLocating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [response, setResponse] = useState<NearbyHospitalsResponse | null>(null);
  const searchInFlight = useRef(false);

  useEffect(() => {
    setLatitude(initialLat);
    setLongitude(initialLon);
  }, [initialLat, initialLon]);

  const executeSearch = async (lat: number, lon: number, radius: number, emergency: boolean) => {
    if (searchInFlight.current) return;
    if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lon) || lon < -180 || lon > 180) {
      setResponse(null);
      setError('Enter valid latitude and longitude coordinates before searching.');
      return;
    }

    searchInFlight.current = true;
    setLoading(true);
    setError(null);
    setResponse(null);
    try {
      const data = await fetchNearbyHospitals(lat, lon, radius * 1000, emergency);
      setResponse(data);
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      searchInFlight.current = false;
      setLoading(false);
    }
  };

  const handleUseCurrentLocation = () => {
    if (!navigator.geolocation) {
      setError('Location access is not supported by this browser. You can enter coordinates manually.');
      return;
    }

    setGeoLocating(true);
    setError(null);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setGeoLocating(false);
        const lat = Number(position.coords.latitude.toFixed(4));
        const lon = Number(position.coords.longitude.toFixed(4));
        setLatitude(lat);
        setLongitude(lon);
        void executeSearch(lat, lon, radiusKm, emergencyOnly);
      },
      (positionError) => {
        setGeoLocating(false);
        const message = positionError.code === positionError.PERMISSION_DENIED
          ? 'Location permission was denied. Allow location access in your browser or enter coordinates manually.'
          : positionError.code === positionError.TIMEOUT
            ? 'The location request timed out. Try again or enter coordinates manually.'
            : 'Your current location could not be determined. Try again or enter coordinates manually.';
        setError(message);
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
    );
  };

  useEffect(() => {
    void executeSearch(initialLat, initialLon, 10, true);
  }, []);

  const handleSearch = () => {
    void executeSearch(latitude, longitude, radiusKm, emergencyOnly);
  };

  const handleLatitudeChange = (value: string) => {
    setLatitude(value === '' ? 0 : Number(value));
    setError(null);
  };

  const handleLongitudeChange = (value: string) => {
    setLongitude(value === '' ? 0 : Number(value));
    setError(null);
  };

  return (
    <div className="space-y-6">
      <header>
        <h1 className="ui-page-title">Emergency Support</h1>
        <p className="ui-secondary mt-1">
          Find nearby hospitals and access emergency contact information.
        </p>
      </header>

      <section aria-label="Emergency contact numbers" className="grid gap-4 sm:grid-cols-2">
        <a
          href="tel:112"
          aria-label="Call 112, emergency response"
          className="ui-card group flex items-center justify-between gap-4 border-l-4 border-l-rose-500 p-5 transition-colors hover:border-rose-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
        >
          <div className="flex items-center gap-4">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-rose-50 text-rose-700">
              <Phone className="h-6 w-6" aria-hidden="true" />
            </span>
            <span>
              <span className="ui-secondary block">Emergency response</span>
              <span className="mt-1 block font-mono text-3xl font-bold tracking-wide text-slate-950">112</span>
            </span>
          </div>
          <Phone className="h-5 w-5 shrink-0 text-rose-600" aria-hidden="true" />
        </a>
        <a
          href="tel:108"
          aria-label="Call 108, ambulance"
          className="ui-card group flex items-center justify-between gap-4 border-l-4 border-l-amber-500 p-5 transition-colors hover:border-amber-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
        >
          <div className="flex items-center gap-4">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-700">
              <Ambulance className="h-6 w-6" aria-hidden="true" />
            </span>
            <span>
              <span className="ui-secondary block">Ambulance</span>
              <span className="mt-1 block font-mono text-3xl font-bold tracking-wide text-slate-950">108</span>
            </span>
          </div>
          <Phone className="h-5 w-5 shrink-0 text-amber-700" aria-hidden="true" />
        </a>
      </section>

      <section className="ui-page-section space-y-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h2 className="ui-section-title">Find nearby hospitals</h2>
            <p className="ui-secondary mt-1">
              Allow location access when prompted. If you prefer not to share your location, enter coordinates below.
            </p>
          </div>
          <button
            type="button"
            onClick={handleUseCurrentLocation}
            disabled={geoLocating || loading}
            className="ui-button ui-button-outline shrink-0"
          >
            {geoLocating ? (
              <RotateCcw className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Locate className="h-4 w-4" aria-hidden="true" />
            )}
            <span>{geoLocating ? 'Getting location…' : 'Use my current location'}</span>
          </button>
        </div>

        <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_minmax(15rem,0.8fr)]">
          <div className="space-y-4">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <p className="ui-label">Search center</p>
              <p className="font-mono text-base font-semibold text-slate-800">
                {latitude.toFixed(4)}, {longitude.toFixed(4)}
              </p>
            </div>

            <details className="rounded-xl border border-slate-200 px-4 py-3">
              <summary className="cursor-pointer text-sm font-semibold text-slate-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-600">
                Enter coordinates manually
              </summary>
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="emergency-lat" className="ui-label">Latitude</label>
                  <input
                    id="emergency-lat"
                    type="number"
                    min="-90"
                    max="90"
                    step="0.0001"
                    value={latitude}
                    onChange={(event) => handleLatitudeChange(event.currentTarget.value)}
                    className="ui-control font-mono"
                  />
                </div>
                <div>
                  <label htmlFor="emergency-lon" className="ui-label">Longitude</label>
                  <input
                    id="emergency-lon"
                    type="number"
                    min="-180"
                    max="180"
                    step="0.0001"
                    value={longitude}
                    onChange={(event) => handleLongitudeChange(event.currentTarget.value)}
                    className="ui-control font-mono"
                  />
                </div>
              </div>
            </details>
          </div>

          <div className="space-y-4">
            <div>
              <label htmlFor="emergency-radius" className="ui-label flex items-center justify-between">
                <span>Search radius</span>
                <span className="font-mono text-blue-700">{radiusKm} km</span>
              </label>
              <input
                id="emergency-radius"
                type="range"
                min="1"
                max="50"
                step="1"
                value={radiusKm}
                aria-valuetext={`${radiusKm} kilometers`}
                onChange={(event) => setRadiusKm(Number(event.currentTarget.value))}
                className="mt-2 w-full accent-blue-600"
              />
              <p className="ui-secondary mt-1">Choose a radius from 1 to 50 km.</p>
            </div>

            <label htmlFor="emergency-only" className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 p-3">
              <input
                id="emergency-only"
                type="checkbox"
                checked={emergencyOnly}
                onChange={(event) => setEmergencyOnly(event.currentTarget.checked)}
                className="mt-1 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
              />
              <span>
                <span className="block text-sm font-semibold text-slate-800">Emergency services only</span>
                <span className="ui-secondary mt-0.5 block">Filter using the service information returned by the hospital directory.</span>
              </span>
            </label>
          </div>
        </div>

        <div className="flex flex-col gap-3 border-t border-slate-200 pt-4 sm:flex-row sm:items-center">
          <button
            type="button"
            onClick={handleSearch}
            disabled={loading || geoLocating}
            className="ui-button ui-button-primary w-full sm:w-auto"
          >
            {loading ? (
              <RotateCcw className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Search className="h-4 w-4" aria-hidden="true" />
            )}
            <span>{loading ? 'Searching nearby hospitals…' : 'Search nearby hospitals'}</span>
          </button>
          {onNavigateToMap && (
            <button
              type="button"
              onClick={() => onNavigateToMap(latitude, longitude)}
              className="ui-button ui-button-outline w-full sm:w-auto"
            >
              <MapPin className="h-4 w-4" aria-hidden="true" />
              <span>View search area on map</span>
            </button>
          )}
          {onNavigateToRisk && (
            <button
              type="button"
              onClick={() => onNavigateToRisk(latitude, longitude)}
              className="ui-button ui-button-ghost w-full sm:ml-auto sm:w-auto"
            >
              <Activity className="h-4 w-4" aria-hidden="true" />
              <span>Assess road risk here</span>
            </button>
          )}
        </div>

        {error && (
          <div role="alert" className="ui-state ui-state-error flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
              <div>
                <p className="font-semibold">Unable to complete the request</p>
                <p className="mt-1">{error}</p>
              </div>
            </div>
            <button type="button" onClick={handleSearch} className="ui-button ui-button-outline shrink-0">
              <Search className="h-4 w-4" aria-hidden="true" />
              Search these coordinates
            </button>
          </div>
        )}
      </section>

      <section aria-labelledby="hospital-results-heading" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="hospital-results-heading" className="ui-section-title">Nearby hospitals</h2>
          {response && !loading && !error && (
            <StatusBadge status={`${response.total_found} found`} variant="info" />
          )}
        </div>

        {loading && (
          <div role="status" className="ui-state ui-state-loading flex items-center gap-3">
            <RotateCcw className="h-5 w-5 animate-spin" aria-hidden="true" />
            <span>Searching for hospitals near the selected location…</span>
          </div>
        )}

        {response && !loading && !error && (
          <>
            <div className="flex flex-col gap-1 rounded-xl border border-slate-200 bg-white px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="ui-secondary">
                Search center: <span className="font-mono text-slate-700">{response.center_latitude.toFixed(4)}, {response.center_longitude.toFixed(4)}</span>
                <span className="mx-2 text-slate-400">·</span>
                {response.search_radius_meters / 1000} km radius
              </p>
              <p className="ui-secondary">Distances are straight-line estimates.</p>
            </div>

            {response.total_found === 0 || response.hospitals.length === 0 ? (
              <div className="ui-state ui-state-empty space-y-2">
                <p className="ui-card-title">No hospitals returned for this search.</p>
                <p className="ui-secondary">
                  Try a larger search radius or turn off the emergency-services filter.
                </p>
              </div>
            ) : (
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {response.hospitals.map((hospital: NearbyHospital) => (
                  <HospitalCard
                    key={hospital.id}
                    hospital={hospital}
                    onNavigateToMap={onNavigateToMap}
                    onNavigateToRisk={onNavigateToRisk}
                  />
                ))}
              </div>
            )}

            {(response.disclaimer || response.advisory_notes.length > 0) && (
              <details className="ui-card">
                <summary className="flex cursor-pointer items-center gap-2 font-semibold text-slate-800">
                  <Info className="h-4 w-4 text-blue-600" aria-hidden="true" />
                  Search guidance
                </summary>
                <div className="ui-secondary mt-3 space-y-2">
                  {response.disclaimer && <p>{response.disclaimer}</p>}
                  {response.advisory_notes.length > 0 && (
                    <ul className="list-disc space-y-1 pl-5">
                      {response.advisory_notes.map((note, index) => <li key={`${index}-${note}`}>{note}</li>)}
                    </ul>
                  )}
                </div>
              </details>
            )}
          </>
        )}
      </section>
    </div>
  );
};

interface HospitalCardProps {
  hospital: NearbyHospital;
  onNavigateToMap?: (lat: number, lon: number) => void;
  onNavigateToRisk?: (lat: number, lon: number) => void;
}

const HospitalCard: React.FC<HospitalCardProps> = ({ hospital, onNavigateToMap, onNavigateToRisk }) => {
  const directionsUrl = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(
    `${hospital.latitude},${hospital.longitude}`
  )}`;

  return (
    <article className="ui-card flex h-full flex-col gap-4 p-5">
      <header className="space-y-2">
        <div className="flex items-start justify-between gap-3">
          <h3 className="ui-card-title break-words">{hospital.name}</h3>
          {hospital.is_verified_facility && (
            <StatusBadge status="Verified" variant="success" />
          )}
        </div>
        <p className="ui-secondary">{hospital.facility_type}</p>
      </header>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <StatusBadge
          status={hospital.has_emergency_service ? 'Emergency service listed' : 'Emergency service not listed'}
          variant={hospital.has_emergency_service ? 'info' : 'neutral'}
        />
        <div className="text-right">
          <p className="font-mono text-lg font-semibold text-slate-900">
            {hospital.straight_line_distance_km} km
          </p>
          <p className="ui-secondary">straight-line distance</p>
        </div>
      </div>

      <div className="ui-secondary flex-1 space-y-3">
        {hospital.address && (
          <p className="flex items-start gap-2">
            <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
            <span>{hospital.address}</span>
          </p>
        )}
        {hospital.contact_phone && (
          <p className="flex items-start gap-2">
            <Phone className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
            <span>{hospital.contact_phone}</span>
          </p>
        )}
        {hospital.total_beds_reference != null && (
          <p>
            Reference bed count: {hospital.total_beds_reference} · not live availability
          </p>
        )}
      </div>

      <div className="flex flex-wrap gap-2 border-t border-slate-200 pt-4">
        {onNavigateToMap && (
          <button
            type="button"
            onClick={() => onNavigateToMap(hospital.latitude, hospital.longitude)}
            className="ui-button ui-button-outline flex-1"
          >
            <MapPin className="h-4 w-4" aria-hidden="true" />
            View on map
          </button>
        )}
        {onNavigateToRisk && (
          <button
            type="button"
            onClick={() => onNavigateToRisk(hospital.latitude, hospital.longitude)}
            className="ui-button ui-button-ghost flex-1"
          >
            <Activity className="h-4 w-4" aria-hidden="true" />
            Assess risk
          </button>
        )}
        <a
          href={directionsUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="ui-button ui-button-outline flex-1"
        >
          <Navigation className="h-4 w-4" aria-hidden="true" />
          Directions
          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
        </a>
        {hospital.contact_phone && (
          <a href={`tel:${hospital.contact_phone}`} className="ui-button ui-button-primary flex-1">
            <Phone className="h-4 w-4" aria-hidden="true" />
            Call
          </a>
        )}
      </div>
    </article>
  );
};

export default EmergencySupportView;
