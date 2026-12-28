import { MapContainer } from '../map/MapContainer';
import { CityForecastPanel } from './CityForecastPanel';
import { defaultPlace, places } from '../../locations';
import React, { useState, useEffect, useRef } from 'react';
import {
  ShieldAlert,
  Sparkles,
  AlertTriangle,
  RotateCcw,
  MapPin,
  Activity,
  Gauge,
  Ambulance,
} from 'lucide-react';
import {
  RiskModelStatus,
  HazardDensitySummary,
  RiskPredictionPayload,
  RiskPredictionResult,
} from '../../types';
import {
  ApiErrorKind,
  ApiRequestError,
  fetchRiskModelStatus,
  fetchHazardDensity,
  predictAccidentRisk,
  getApiErrorMessage,
} from '../../services/api';
import { StatusBadge } from '../common/StatusBadge';

interface AccidentRiskViewProps {
  initialLat?: number;
  initialLon?: number;
  initialVehicleScore?: number | null;
  onNavigateToEmergency?: (lat: number, lon: number) => void;
  onNavigateToMap?: (lat: number, lon: number) => void;
}

export const AccidentRiskView: React.FC<AccidentRiskViewProps> = ({
  initialLat,
  initialLon,
  initialVehicleScore,
  onNavigateToEmergency,
  onNavigateToMap,
}) => {
  // State
  const [modelStatus, setModelStatus] = useState<RiskModelStatus | null>(null);
  const [loadingStatus, setLoadingStatus] = useState<boolean>(true);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [statusErrorKind, setStatusErrorKind] = useState<ApiErrorKind | null>(null);
  const [predictionModelUnavailable, setPredictionModelUnavailable] = useState(false);

  // Form parameters
  const [latitude, setLatitude] = useState<number>(initialLat ?? defaultPlace.lat);
  const [longitude, setLongitude] = useState<number>(initialLon ?? defaultPlace.lon);
  const [roadClass, setRoadClass] = useState<string>('urban_arterial');
  const [speedLimit, setSpeedLimit] = useState<number>(50);
  const [surface, setSurface] = useState<string>('dry');
  const [lighting, setLighting] = useState<string>('daylight');
  const [weather, setWeather] = useState<string>('clear');
  const [radiusMeters, setRadiusMeters] = useState<number>(1000);
  const [vehicleSafetyScore, setVehicleSafetyScore] = useState<number | null>(initialVehicleScore ?? null);

  // Sync props when coordinates or vehicle score change
  useEffect(() => {
    if (initialLat !== undefined && initialLon !== undefined) {
      setLatitude(initialLat);
      setLongitude(initialLon);
    }
  }, [initialLat, initialLon]);

  useEffect(() => {
    if (initialVehicleScore !== undefined && initialVehicleScore !== null) {
      setVehicleSafetyScore(initialVehicleScore);
    }
  }, [initialVehicleScore]);

  // Spatial density probe state
  const [densityData, setDensityData] = useState<HazardDensitySummary | null>(null);
  const [loadingDensity, setLoadingDensity] = useState<boolean>(false);
  const [densityError, setDensityError] = useState<string | null>(null);

  // Prediction attempt state
  const [predicting, setPredicting] = useState<boolean>(false);
  const [predictError, setPredictError] = useState<string | null>(null);
  const [predictErrorKind, setPredictErrorKind] = useState<ApiErrorKind | null>(null);
  const [prediction, setPrediction] = useState<RiskPredictionResult | null>(null);
  const predictionLock = useRef(false);

  // Load model status on mount
  const loadStatus = async () => {
    setLoadingStatus(true);
    setStatusError(null);
    setStatusErrorKind(null);
    try {
      const data = await fetchRiskModelStatus();
      setModelStatus(data);
      setPredictionModelUnavailable(!data.available);
    } catch (err) {
      setModelStatus(null);
      setStatusError(getApiErrorMessage(err));
      setStatusErrorKind(err instanceof ApiRequestError ? err.kind : null);
    } finally {
      setLoadingStatus(false);
    }
  };

  useEffect(() => {
    loadStatus();
  }, []);

  // Run live spatial hazard density query using Phase 5.1 PostGIS endpoint
  const handleQuerySpatialDensity = async () => {
    if (loadingDensity) return;
    if (densityValidationError) return;
    setLoadingDensity(true);
    setDensityError(null);
    setDensityData(null);
    try {
      const data = await fetchHazardDensity(latitude, longitude, radiusMeters);
      setDensityData(data);
    } catch (err) {
      setDensityError(getApiErrorMessage(err));
    } finally {
      setLoadingDensity(false);
    }
  };

  // Submit the supplied road, environmental, and vehicle parameters for inference.
  const handlePredict = async (e: React.FormEvent) => {
    e.preventDefault();
    if (predictionLock.current || predicting || loadingStatus || isModelUnavailable) return;

    if (inputValidationError) return;

    predictionLock.current = true;
    setPredicting(true);
    setPredictError(null);
    setPredictErrorKind(null);
    setPrediction(null);

    const payload: RiskPredictionPayload = {
      latitude,
      longitude,
      road_classification: roadClass,
      speed_limit_kmh: speedLimit,
      surface_condition: surface,
      lighting_condition: lighting,
      weather_condition: weather,
      search_radius_meters: radiusMeters,
      vehicle_safety_score: vehicleSafetyScore,
    };

    try {
      const result = await predictAccidentRisk(payload);
      setPrediction(result);
      setPredictionModelUnavailable(result.status === 'model_unavailable');
    } catch (err) {
      setPredictError(getApiErrorMessage(err));
      const errorKind = err instanceof ApiRequestError ? err.kind : null;
      setPredictErrorKind(errorKind);
      if (errorKind === 'missing_model') {
        setPredictionModelUnavailable(true);
      }
    } finally {
      predictionLock.current = false;
      setPredicting(false);
    }
  };

  const inputValidationError =
    !Number.isFinite(latitude) || latitude < -90 || latitude > 90
      ? 'Enter a latitude between -90 and 90 degrees.'
      : !Number.isFinite(longitude) || longitude < -180 || longitude > 180
      ? 'Enter a longitude between -180 and 180 degrees.'
      : !Number.isFinite(speedLimit) || speedLimit < 10 || speedLimit > 160
      ? 'Enter a speed limit between 10 and 160 km/h.'
      : vehicleSafetyScore !== null && (!Number.isFinite(vehicleSafetyScore) || vehicleSafetyScore < 0 || vehicleSafetyScore > 100)
      ? 'Vehicle safety score must be between 0 and 100.'
      : !Number.isFinite(radiusMeters) || radiusMeters < 100 || radiusMeters > 5000
      ? 'Search radius must be between 100 and 5,000 m.'
      : null;

  const isModelUnavailable = predictionModelUnavailable || (modelStatus !== null && !modelStatus.available);
  const modelStateLabel = statusError
    ? statusErrorKind === 'backend_unavailable' || statusErrorKind === 'network'
      ? 'Backend unavailable'
      : 'Status check failed'
    : modelStatus && !modelStatus.available
    ? modelStatus.status === 'TRAINING_DATA_UNAVAILABLE'
      ? 'Training data unavailable'
      : 'Model unavailable'
    : predictionModelUnavailable
    ? 'Model unavailable'
    : modelStatus?.available
    ? 'Model available'
    : 'Status unknown';
  const modelStateVariant = statusError
    ? statusErrorKind === 'backend_unavailable' || statusErrorKind === 'network' ? 'danger' : 'warning'
    : isModelUnavailable ? 'danger' : 'success';
  const coordinateValidationError =
    !Number.isFinite(latitude) || latitude < -90 || latitude > 90
      ? 'Enter a latitude between -90 and 90 degrees.'
      : !Number.isFinite(longitude) || longitude < -180 || longitude > 180
      ? 'Enter a longitude between -180 and 180 degrees.'
      : null;
  const densityValidationError = coordinateValidationError
    || (!Number.isFinite(radiusMeters) || radiusMeters < 100 || radiusMeters > 5000
      ? 'Search radius must be between 100 and 5,000 m.'
      : null);

  const predictionErrorTitle = predictErrorKind === 'missing_model'
    ? 'Model unavailable'
    : predictErrorKind === 'backend_unavailable' || predictErrorKind === 'network'
    ? 'Backend unavailable'
    : 'Prediction request failed';

  if (modelStatus?.model_version === 'ka-recurrence-v1') {
    return <div className="space-y-5">
      <h1 className="ui-page-title">Crash history</h1>
      <CityForecastPanel />
      <div className="grid gap-4 lg:grid-cols-[minmax(20rem,2fr)_3fr]">
      <div className="space-y-4">
      <form className="ui-card space-y-4" onSubmit={handlePredict}>
        <h2 className="ui-section-title">Check an area</h2>
        <p className="ui-secondary">Check nearby hazard reports in Andhra Pradesh. Local crash estimates cover Karnataka only.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="ui-label">Latitude
            <input className="ui-control" type="number" required min="-90" max="90" step="any"
              disabled={predicting} value={Number.isFinite(latitude) ? latitude : ''}
              onChange={e=>{setPrediction(null);setLatitude(e.target.valueAsNumber);}} />
          </label>
          <label className="ui-label">Longitude
            <input className="ui-control" type="number" required min="-180" max="180" step="any"
              disabled={predicting} value={Number.isFinite(longitude) ? longitude : ''}
              onChange={e=>{setPrediction(null);setLongitude(e.target.valueAsNumber);}} />
          </label>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="submit" disabled={predicting || !!inputValidationError} className="ui-button ui-button-primary">
            {predicting ? 'Checking…' : 'Check area'}
          </button>
        </div>
        {predictError && <p role="alert" className="text-rose-700">{predictError}</p>}
      </form>
      {prediction && <section className="ui-card space-y-3" aria-live="polite">
        {prediction.risk_score === null ? <p>{prediction.risk_score_interpretation}</p> : <>
          <p className="text-3xl font-bold text-blue-700">{prediction.risk_score}%</p>
          <p>Estimated likelihood of two or more recorded crashes in 2024 in this roughly {prediction.features_used.grid_km ?? 1} km grid cell.</p>
          {prediction.features_used.grid_km === 2 && <p className="text-sm text-amber-800">Wider area shown because local records are missing.</p>}
          <p className="ui-secondary">2022 · {prediction.features_used.prior_year} reports &nbsp; 2023 · {prediction.features_used.recent_year} reports</p>
        </>}
        <p className="text-sm text-slate-600">Historical estimate only. Reporting is incomplete and individual trip risk is unknown.</p>
        <p className="border-t pt-3">{prediction.spatial_hazard_density.note ||
          `Active hazard reports within 1 km: ${prediction.spatial_hazard_density.total_hazards}`}</p>
      </section>}
      <a className="block text-xs underline text-slate-600" href="https://www.kaggle.com/datasets/shubham2703/karnataka-accident-dataset">Karnataka Accident Dataset · shubham2703 · CC BY-NC-SA 4.0</a>
      </div>
      <div className="relative z-0">
        <MapContainer initialLat={Math.abs(latitude) <= 90 ? latitude : initialLat} initialLon={Math.abs(longitude) <= 180 ? longitude : initialLon} disabled={predicting}
          onLocationSelect={(lat,lon) => {
            if (predicting) return;
            setPrediction(null); setLatitude(lat); setLongitude(lon);
          }}/>
      </div>
      </div>
    </div>;
  }

  return (
    <div className="space-y-6">
      <CityForecastPanel />
      {/* Header Banner */}
      <header className="ui-card space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-slate-100">
          <div>
            <h1 className="ui-page-title flex items-center gap-2.5">
              <ShieldAlert className="w-7 h-7 text-blue-600 shrink-0" />
              <span>Accident Risk Prediction</span>
            </h1>
            <p className="ui-secondary mt-1.5 max-w-2xl">
              Analyze road and environmental conditions to understand potential accident risk.
            </p>
          </div>

          <button
            type="button"
            onClick={loadStatus}
            disabled={loadingStatus}
            className="ui-button ui-button-outline"
          >
            <RotateCcw className={`w-4 h-4 ${loadingStatus ? 'animate-spin' : ''}`} />
            <span>{loadingStatus ? 'Checking status' : 'Retry status check'}</span>
          </button>
        </div>

        {loadingStatus && (
          <div className="ui-state ui-state-loading flex items-center gap-3" role="status">
            <div className="h-4 w-4 animate-spin rounded-full border-2 border-blue-600/30 border-t-blue-600" />
            <span>Checking risk-model status…</span>
          </div>
        )}

        {!loadingStatus && (
          <section aria-live="polite" className={`ui-state flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between ${
            statusError
              ? statusErrorKind === 'backend_unavailable' || statusErrorKind === 'network' ? 'ui-state-error' : 'ui-state-loading'
              : isModelUnavailable ? 'ui-state-error' : 'ui-state-success'
          }`}>
            <div className="space-y-2">
              <StatusBadge
                status={modelStateLabel}
                variant={modelStateVariant}
              />
              {statusError ? (
                <p>{statusError}</p>
              ) : modelStatus?.details ? (
                <p>{modelStatus.details}</p>
              ) : !modelStatus?.available ? (
                <p>Prediction cannot currently be performed because the model or required training data is unavailable.</p>
              ) : null}
              {isModelUnavailable && (
                <p className="font-semibold">
                  {statusError
                    ? 'Prediction remains disabled based on the last confirmed model status.'
                    : 'Prediction is disabled until a status check confirms that the model is available.'}
                </p>
              )}
            </div>

            {modelStatus && (
              <details className="shrink-0 text-sm">
                <summary className="cursor-pointer font-semibold text-slate-700">Model details</summary>
                <dl className="mt-3 grid grid-cols-1 gap-2 text-slate-600 sm:grid-cols-2">
                  {modelStatus.model_architecture && <div><dt className="font-semibold">Architecture</dt><dd>{modelStatus.model_architecture}</dd></div>}
                  {modelStatus.dataset_provenance && <div><dt className="font-semibold">Dataset provenance</dt><dd>{modelStatus.dataset_provenance}</dd></div>}
                  {modelStatus.model_version && <div><dt className="font-semibold">Model version</dt><dd>{modelStatus.model_version}</dd></div>}
                  {modelStatus.training_date && <div><dt className="font-semibold">Training date</dt><dd>{modelStatus.training_date}</dd></div>}
                  {modelStatus.missing_dependencies.length > 0 && (
                    <div className="sm:col-span-2"><dt className="font-semibold">Missing dependencies</dt><dd>{modelStatus.missing_dependencies.join(', ')}</dd></div>
                  )}
                </dl>
                {modelStatus.evaluation_metrics && Object.keys(modelStatus.evaluation_metrics).length > 0 && (
                  <div className="mt-3 border-t border-slate-200 pt-3">
                    <p className="font-semibold text-slate-700">Holdout evaluation metrics reported by the API</p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {Object.entries(modelStatus.evaluation_metrics).map(([name, value]) => (
                        typeof value === 'number' && (
                          <span key={name} className="rounded-lg border border-slate-200 bg-white px-3 py-2">
                            <span className="font-medium">{name.replace(/_/g, ' ')}: </span>
                            {name === 'accuracy' ? `${(value * 100).toFixed(1)}%` : value.toFixed(4)}
                          </span>
                        )
                      ))}
                    </div>
                    <p className="ui-secondary mt-2">These are model evaluation metrics, not real-world accident statistics.</p>
                  </div>
                )}
              </details>
            )}
          </section>
        )}
      </header>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <section className="xl:col-span-6 ui-card space-y-5">
          <div className="border-b border-slate-200 pb-4 space-y-3">
            <div>
              <h2 className="ui-section-title flex items-center gap-2">
                <MapPin className="w-5 h-5 text-blue-600" />
                <span>1. Risk prediction inputs</span>
              </h2>
              <p className="ui-secondary mt-1">
                Enter road, environment, and vehicle conditions. Required values are marked with *.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {places.filter(p => p.zoom > 6).map(place => (
                <button type="button" key={place.name} className="ui-button ui-button-outline"
                  onClick={() => { setLatitude(place.lat); setLongitude(place.lon); }}>
                  {place.name}
                </button>
              ))}

            </div>
          </div>

          <form onSubmit={handlePredict} className="space-y-5">
            {/* Coordinates */}
            <section className="space-y-3">
              <h3 className="ui-card-title">Road information</h3>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="risk-lat" className="ui-label">
                  Latitude (°) <span className="text-rose-600">*</span>
                </label>
                <input
                  id="risk-lat"
                  type="number"
                  step="any"
                  min="-90"
                  max="90"
                  value={Number.isFinite(latitude) ? latitude : ''}
                  onChange={(e) => setLatitude(e.target.value === '' ? Number.NaN : parseFloat(e.target.value))}
                  placeholder="e.g. 16.5062"
                  aria-invalid={!Number.isFinite(latitude) || latitude < -90 || latitude > 90}
                  className={`ui-control font-mono ${!Number.isFinite(latitude) || latitude < -90 || latitude > 90 ? 'border-rose-400 bg-rose-50/30' : ''}`}
                  required
                />
                {(!Number.isFinite(latitude) || latitude < -90 || latitude > 90) && (
                  <span className="ui-secondary mt-1 block text-rose-700">Allowed range: -90° to 90°</span>
                )}
              </div>
              <div>
                <label htmlFor="risk-lon" className="ui-label">
                  Longitude (°) <span className="text-rose-600">*</span>
                </label>
                <input
                  id="risk-lon"
                  type="number"
                  step="any"
                  min="-180"
                  max="180"
                  value={Number.isFinite(longitude) ? longitude : ''}
                  onChange={(e) => setLongitude(e.target.value === '' ? Number.NaN : parseFloat(e.target.value))}
                  placeholder="e.g. 80.6480"
                  aria-invalid={!Number.isFinite(longitude) || longitude < -180 || longitude > 180}
                  className={`ui-control font-mono ${!Number.isFinite(longitude) || longitude < -180 || longitude > 180 ? 'border-rose-400 bg-rose-50/30' : ''}`}
                  required
                />
                {(!Number.isFinite(longitude) || longitude < -180 || longitude > 180) && (
                  <span className="ui-secondary mt-1 block text-rose-700">Allowed range: -180° to 180°</span>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="risk-road-class" className="ui-label">
                  Road category <span className="text-rose-600">*</span>
                </label>
                <select
                  id="risk-road-class"
                  value={roadClass}
                  onChange={(e) => setRoadClass(e.target.value)}
                  className="ui-control"
                  required
                >
                  <option value="urban_arterial">Urban Arterial</option>
                  <option value="national_highway">National Highway</option>
                  <option value="state_highway">State Highway</option>
                  <option value="major_district_road">Major District Road</option>
                  <option value="rural_road">Rural Road</option>
                  <option value="other">Other</option>
                </select>
              </div>

              <div>
                <label htmlFor="risk-speed-limit" className="ui-label">
                  Speed limit (km/h) <span className="text-rose-600">*</span>
                </label>
                <input
                  id="risk-speed-limit"
                  type="number"
                  min="10"
                  max="160"
                  step="1"
                  value={Number.isFinite(speedLimit) ? speedLimit : ''}
                  onChange={(e) => setSpeedLimit(e.target.value === '' ? Number.NaN : parseInt(e.target.value, 10))}
                  placeholder="10–160"
                  aria-invalid={!Number.isFinite(speedLimit) || speedLimit < 10 || speedLimit > 160}
                  className={`ui-control font-mono ${
                    !Number.isFinite(speedLimit) || speedLimit < 10 || speedLimit > 160 ? 'border-rose-400 bg-rose-50/30' : 'border-slate-200'
                  }`}
                  required
                />
                {(!Number.isFinite(speedLimit) || speedLimit < 10 || speedLimit > 160) && (
                  <span className="ui-secondary mt-1 block text-rose-700">Allowed range: 10–160 km/h</span>
                )}
              </div>
            </div>
            </section>

            <section className="space-y-3 border-t border-slate-200 pt-4">
              <h3 className="ui-card-title">Traffic and hazard information</h3>
              <div>
              <label htmlFor="risk-search-radius" className="ui-label">Nearby hazard search radius (m) <span className="text-rose-600">*</span></label>
              <div className="flex items-center gap-3">
                <input
                  id="risk-search-radius"
                  type="range"
                  min="100"
                  max="5000"
                  step="100"
                  value={radiusMeters}
                  onChange={(e) => setRadiusMeters(parseInt(e.target.value))}
                  className="w-full accent-blue-600 cursor-pointer"
                  aria-label="Nearby hazard search radius in meters"
                />
                <span className="min-w-24 text-right font-mono text-sm font-semibold text-slate-800">
                  {radiusMeters.toLocaleString()} m
                </span>
              </div>
              </div>
            </section>

            <section className="space-y-3 border-t border-slate-200 pt-4">
              <h3 className="ui-card-title">Environmental conditions</h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label htmlFor="risk-surface" className="ui-label">
                  Road surface <span className="text-rose-600">*</span>
                </label>
                <select
                  id="risk-surface"
                  value={surface}
                  onChange={(e) => setSurface(e.target.value)}
                  className="ui-control"
                  required
                >
                  <option value="dry">Dry</option>
                  <option value="wet">Wet</option>
                  <option value="waterlogged">Waterlogged</option>
                  <option value="unpaved">Unpaved</option>
                  <option value="loose_gravel">Gravel</option>
                </select>
              </div>

              <div>
                <label htmlFor="risk-lighting" className="ui-label">
                  Lighting <span className="text-rose-600">*</span>
                </label>
                <select
                  id="risk-lighting"
                  value={lighting}
                  onChange={(e) => setLighting(e.target.value)}
                  className="ui-control"
                  required
                >
                  <option value="daylight">Daylight</option>
                  <option value="dawn_dusk">Dawn/Dusk</option>
                  <option value="night_lit">Night (Lit)</option>
                  <option value="night_unlit">Night (Unlit)</option>
                </select>
              </div>

              <div>
                <label htmlFor="risk-weather" className="ui-label">
                  Weather <span className="text-rose-600">*</span>
                </label>
                <select
                  id="risk-weather"
                  value={weather}
                  onChange={(e) => setWeather(e.target.value)}
                  className="ui-control"
                  required
                >
                  <option value="clear">Clear</option>
                  <option value="rain">Rain</option>
                  <option value="fog">Fog</option>
                  <option value="haze">Haze</option>
                  <option value="heavy_wind">Wind</option>
                </select>
              </div>
              </div>
            </section>

            {/* Vehicle Mechanical Safety Profile */}
            <section className="space-y-3 border-t border-slate-200 pt-4">
            <h3 className="ui-card-title">Vehicle safety information</h3>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
              <div className="flex justify-between items-center">
                <label htmlFor="risk-vehicle-score" className="ui-label flex items-center gap-1.5">
                  <Gauge className="w-4 h-4 text-blue-600" />
                  Vehicle safety score (0–100)
                </label>
                <span className="ui-secondary">
                  {vehicleSafetyScore !== null ? `${vehicleSafetyScore.toFixed(1)} / 100` : 'Optional'}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <input
                  id="risk-vehicle-score"
                  type="number"
                  min="0"
                  max="100"
                  step="0.5"
                  placeholder="Optional score from Vehicle Safety Assessment"
                  value={vehicleSafetyScore !== null ? vehicleSafetyScore : ''}
                  onChange={(e) => setVehicleSafetyScore(e.target.value === '' ? null : parseFloat(e.target.value))}
                  aria-invalid={vehicleSafetyScore !== null && (vehicleSafetyScore < 0 || vehicleSafetyScore > 100)}
                  className="ui-control font-mono"
                />
                {vehicleSafetyScore !== null && (
                  <button
                    type="button"
                    onClick={() => setVehicleSafetyScore(null)}
                    className="ui-button ui-button-outline"
                    title="Clear vehicle score"
                  >
                    Reset
                  </button>
                )}
              </div>
              <p className="ui-secondary">
                Optional input from a completed Vehicle Safety Assessment. Leave blank when unavailable.
              </p>
            </div>
            </section>

            {inputValidationError && (
              <div role="alert" className="ui-state ui-state-error">
                <p className="font-semibold">Invalid input</p>
                <p className="mt-1">{inputValidationError}</p>
              </div>
            )}

            <div className="pt-1">
              <button
                type="submit"
                disabled={predicting || loadingStatus || isModelUnavailable || Boolean(inputValidationError)}
                aria-busy={predicting}
                className="ui-button ui-button-primary w-full"
              >
                {predicting ? (
                  <>
                    <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />
                    <span>Analyzing conditions…</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    <span>{isModelUnavailable ? 'Prediction unavailable' : 'Predict accident risk'}</span>
                  </>
                )}
              </button>
            </div>

            {/* Cross-Workflow Navigation Actions */}
            {(onNavigateToEmergency || onNavigateToMap) && (
              <div className="pt-2 border-t border-slate-100 flex flex-col sm:flex-row gap-2.5">
                {onNavigateToMap && (
                  <button
                    type="button"
                    onClick={() => onNavigateToMap(latitude, longitude)}
                    disabled={Boolean(coordinateValidationError)}
                    className="ui-button ui-button-outline flex-1"
                  >
                    <MapPin className="w-4 h-4 text-sky-600" />
                    <span>View on Map</span>
                  </button>
                )}
                {onNavigateToEmergency && (
                  <button
                    type="button"
                    onClick={() => onNavigateToEmergency(latitude, longitude)}
                    disabled={Boolean(coordinateValidationError)}
                    className="ui-button ui-button-outline flex-1"
                  >
                    <Ambulance className="w-4 h-4 text-rose-600" />
                    <span>Locate Hospitals</span>
                  </button>
                )}
              </div>
            )}

          </form>
        </section>

        <div className="xl:col-span-6 space-y-6">
          <section aria-live="polite" className="ui-card space-y-4">
            <h2 className="ui-section-title">2. Prediction result</h2>
            {predicting ? (
              <div className="ui-state ui-state-loading flex items-center gap-3" role="status">
                <div className="h-4 w-4 animate-spin rounded-full border-2 border-blue-600/30 border-t-blue-600" />
                <span>Waiting for the prediction service…</span>
              </div>
            ) : prediction?.status === 'success' ? (
              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="ui-state">
                    <p className="ui-secondary">Risk score</p>
                    {prediction.risk_score !== null ? (
                      <p className="mt-1 font-mono text-3xl font-bold text-slate-900">
                        {prediction.risk_score.toFixed(1)}
                        <span className="ml-1 text-base font-semibold text-slate-500">/ 100</span>
                      </p>
                    ) : (
                      <p className="mt-1 font-semibold text-slate-700">No score was returned.</p>
                    )}
                  </div>
                  <div className="ui-state flex flex-col items-start justify-center gap-2">
                    <p className="ui-secondary">Risk category</p>
                    <StatusBadge
                      status={prediction.risk_tier}
                      variant={prediction.risk_tier === 'Low' ? 'success' : prediction.risk_tier === 'Medium' ? 'info' : prediction.risk_tier === 'High' ? 'warning' : prediction.risk_tier === 'Critical' ? 'danger' : 'neutral'}
                    />
                  </div>
                </div>

                {prediction.risk_score_interpretation && (
                  <div className="ui-state ui-state-success">
                    <p className="font-semibold">Prediction explanation</p>
                    <p className="mt-1">{prediction.risk_score_interpretation}</p>
                  </div>
                )}

                <details className="ui-state">
                  <summary className="cursor-pointer font-semibold text-slate-800">Prediction metadata</summary>
                  <dl className="mt-3 grid grid-cols-1 gap-3 text-sm text-slate-600 sm:grid-cols-2">
                    <div><dt className="font-semibold text-slate-800">Prediction ID</dt><dd className="break-all">{prediction.prediction_id}</dd></div>
                    <div><dt className="font-semibold text-slate-800">Model version</dt><dd>{prediction.model_version}</dd></div>
                    <div>
                      <dt className="font-semibold text-slate-800">Evaluated</dt>
                      <dd>{new Date(prediction.evaluated_at).toLocaleString()}</dd>
                    </div>
                    <div>
                      <dt className="font-semibold text-slate-800">Corridor coordinates</dt>
                      <dd>{prediction.corridor_coordinates.latitude}, {prediction.corridor_coordinates.longitude}</dd>
                    </div>
                  </dl>
                  {Object.keys(prediction.features_used).length > 0 && (
                    <div className="mt-3 border-t border-slate-200 pt-3">
                      <p className="font-semibold text-slate-800">Features used</p>
                      <dl className="mt-2 grid grid-cols-1 gap-2 text-sm sm:grid-cols-2">
                        {Object.entries(prediction.features_used).map(([name, value]) => (
                          <div key={name} className="break-words">
                            <dt className="font-medium text-slate-700">{name.replace(/_/g, ' ')}</dt>
                            <dd className="text-slate-600">{typeof value === 'object' && value !== null ? JSON.stringify(value) : String(value)}</dd>
                          </div>
                        ))}
                      </dl>
                    </div>
                  )}
                </details>
              </div>
            ) : prediction?.status === 'model_unavailable' ? (
              <div className="ui-state ui-state-error space-y-2">
                <StatusBadge status="Model unavailable" variant="danger" />
                <p className="font-semibold">The service did not perform a prediction.</p>
                {prediction.risk_score_interpretation && <p>{prediction.risk_score_interpretation}</p>}
              </div>
            ) : predictError ? (
              <div role="alert" className="ui-state ui-state-error space-y-2">
                <p className="flex items-center gap-2 font-semibold">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  {predictionErrorTitle}
                </p>
                <p>{predictError}</p>
              </div>
            ) : (
              <div className="ui-state ui-state-empty">
                <p className="font-semibold text-slate-800">No prediction has been generated</p>
                <p className="ui-secondary mt-1">Submit valid conditions to display a result returned by the prediction service.</p>
              </div>
            )}
          </section>

          <section className="ui-card space-y-4">
            <h2 className="ui-section-title">3. Risk explanation</h2>
            {prediction?.status === 'success' ? (
              <>
                <p className="ui-secondary">
                  Model attributions describe how features influenced this output; they do not prove causation.
                </p>
                {prediction.feature_contributions.length > 0 ? (
                  <ul className="grid grid-cols-1 gap-3">
                    {prediction.feature_contributions.map((factor, index) => (
                      <li key={`${factor.feature_name}-${index}`} className="ui-state">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <h3 className="ui-card-title">{factor.feature_name}</h3>
                          <StatusBadge
                            status={factor.direction === 'increases_risk' ? 'Increases risk' : 'Decreases risk'}
                            variant={factor.direction === 'increases_risk' ? 'warning' : 'success'}
                          />
                        </div>
                        {factor.description && <p className="ui-body mt-2">{factor.description}</p>}
                        <details className="mt-2 text-sm text-slate-600">
                          <summary className="cursor-pointer font-medium">Model contribution details</summary>
                          <dl className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                            <div><dt className="font-semibold">Attribution value</dt><dd className="font-mono">{factor.attribution_value.toFixed(3)}</dd></div>
                            <div>
                              <dt className="font-semibold">Feature value</dt>
                              <dd className="break-words">{typeof factor.feature_value === 'object' && factor.feature_value !== null ? JSON.stringify(factor.feature_value) : String(factor.feature_value)}</dd>
                            </div>
                          </dl>
                        </details>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="ui-state ui-state-empty">No contributing factors were returned.</div>
                )}

                {prediction.actionable_recommendations.length > 0 && (
                  <div className="ui-state ui-state-loading">
                    <h3 className="ui-card-title">Recommendations</h3>
                    <ul className="mt-2 list-disc space-y-2 pl-5">
                      {prediction.actionable_recommendations.map((recommendation, index) => (
                        <li key={`${index}-${recommendation}`}>{recommendation}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {prediction.disclaimer && <p className="ui-secondary border-t border-slate-200 pt-3">{prediction.disclaimer}</p>}
              </>
            ) : (
              <div className="ui-state ui-state-empty">
                Risk explanations and recommendations appear only when the API returns a successful prediction.
              </div>
            )}
          </section>

          <section className="ui-card space-y-4">
            <div className="flex flex-col gap-3 border-b border-slate-200 pb-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="ui-section-title flex items-center gap-2">
                  <Activity className="w-5 h-5 text-blue-600" />
                  <span>4. Nearby hazard density</span>
                </h2>
                <p className="ui-secondary mt-1">
                  Independent query of reported hazards around the selected coordinates, separate from the prediction result.
                </p>
              </div>
              <button
                type="button"
                onClick={handleQuerySpatialDensity}
                disabled={loadingDensity || Boolean(densityValidationError)}
                className="ui-button ui-button-outline shrink-0"
              >
                <Activity className={`h-4 w-4 ${loadingDensity ? 'animate-spin' : ''}`} />
                <span>{loadingDensity ? 'Checking density' : 'Check nearby density'}</span>
              </button>
            </div>

            {densityError && (
              <div role="alert" className="ui-state ui-state-error">
                <p className="font-semibold">Hazard-density request failed</p>
                <p className="mt-1">{densityError}</p>
              </div>
            )}

            {loadingDensity ? (
              <div className="ui-state ui-state-loading flex items-center gap-3" role="status">
                <div className="h-4 w-4 animate-spin rounded-full border-2 border-blue-600/30 border-t-blue-600" />
                <span>Querying reported hazards…</span>
              </div>
            ) : densityData ? (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge status={`Spatial engine: ${densityData.spatial_engine}`} variant="info" />
                  <span className="ui-secondary">
                    {densityData.radius_meters.toLocaleString()} m radius · {densityData.center_latitude}, {densityData.center_longitude}
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="ui-state">
                    <div className="ui-secondary">Nearby hazards</div>
                    <div className="text-2xl font-bold text-slate-900 mt-1 font-mono">
                      {densityData.total_hazards}
                    </div>
                  </div>

                  <div className="ui-state">
                    <div className="ui-secondary">Hazards per km²</div>
                    <div className="text-2xl font-bold text-blue-600 mt-1 font-mono">
                      {densityData.density_per_sqkm.toFixed(2)}
                    </div>
                  </div>

                  <div className="ui-state">
                    <div className="ui-secondary">Critical / high</div>
                    <div className="text-2xl font-bold text-rose-700 mt-1 font-mono">
                      {densityData.critical_and_high_count}
                    </div>
                  </div>

                  <div className="ui-state">
                    <div className="ui-secondary">Search area (km²)</div>
                    <div className="text-2xl font-bold text-slate-800 mt-1 font-mono">
                      {densityData.area_sqkm.toFixed(2)}
                    </div>
                  </div>
                </div>

                {/* Breakdown by Type & Severity */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="ui-state">
                    <h3 className="ui-card-title mb-2">By hazard type</h3>
                    {Object.keys(densityData.by_type).length > 0 ? (
                      <div className="space-y-2">
                        {Object.entries(densityData.by_type).map(([k, v]) => (
                          <div key={k} className="flex justify-between text-slate-600">
                            <span className="capitalize">{k}:</span>
                            <span className="font-bold text-slate-900">{v}</span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <span className="ui-secondary">No hazard types were returned.</span>
                    )}
                  </div>

                  <div className="ui-state">
                    <h3 className="ui-card-title mb-2">By severity</h3>
                    {Object.keys(densityData.by_severity).length > 0 ? (
                      <div className="space-y-2">
                        {Object.entries(densityData.by_severity).map(([k, v]) => (
                          <div key={k} className="flex justify-between text-slate-600">
                            <span className="capitalize">{k}:</span>
                            <span className="font-bold text-slate-900">{v}</span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <span className="ui-secondary">No severity breakdown was returned.</span>
                    )}
                  </div>
                </div>
                {(densityData.hazards_with_missing_geometry_count > 0 || densityData.advisory_notes.length > 0) && (
                  <div className="ui-state ui-state-loading space-y-2">
                    {densityData.hazards_with_missing_geometry_count > 0 && (
                      <p>{densityData.hazards_with_missing_geometry_count} reported hazards had no usable coordinates.</p>
                    )}
                    {densityData.advisory_notes.length > 0 && (
                      <ul className="list-disc space-y-1 pl-5">
                        {densityData.advisory_notes.map((note, index) => <li key={`${index}-${note}`}>{note}</li>)}
                      </ul>
                    )}
                  </div>
                )}
              </div>
            ) : densityError ? null : (
              <div className="ui-state ui-state-empty">
                <p className="font-semibold text-slate-800">No density query yet</p>
                <p className="ui-secondary mt-1">
                  Select valid coordinates and check nearby density to retrieve stored hazard information.
                </p>
                {coordinateValidationError && <p className="mt-2 text-sm text-rose-700">{coordinateValidationError}</p>}
              </div>
            )}
          </section>

        </div>
      </div>
    </div>
  );
};
