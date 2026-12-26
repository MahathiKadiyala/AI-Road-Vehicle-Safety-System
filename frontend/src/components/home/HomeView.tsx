import React, { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Ambulance,
  Camera,
  Car,
  Database,
  ExternalLink,
  Map,
  MapPin,
  RotateCcw,
  Shield,
  ShieldCheck,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { HealthResponse, Hazard } from '../../types';
import { fetchDamageModelStatus, fetchRiskModelStatus, getApiErrorMessage } from '../../services/api';
import { StatusBadge } from '../common/StatusBadge';
import { MapContainer } from '../map/MapContainer';

type ModelStatusView =
  | { kind: 'loading' }
  | { kind: 'available' }
  | { kind: 'unavailable'; label: string; message: string }
  | { kind: 'error'; message: string };

interface HomeViewProps {
  onNavigate: (tab: string) => void;
  health: HealthResponse | null;
  loadingHealth: boolean;
  onRefreshHealth: () => void;
  hazards: Hazard[];
  hazardsError?: string | null;
  selectedCoord: { lat: number; lon: number };
  onLocationSelect?: (lat: number, lon: number) => void;
  onNavigateToRisk?: (lat: number, lon: number) => void;
  onNavigateToEmergency?: (lat: number, lon: number) => void;
  isAuthority?: boolean;
}

interface Feature {
  id: string;
  title: string;
  description: string;
  icon: LucideIcon;
}

const features: Feature[] = [
  {
    id: 'hazards',
    title: 'Hazard reports',
    description: 'Submit geotagged observations with optional photo evidence.',
    icon: AlertTriangle,
  },
  {
    id: 'damage',
    title: 'Road damage detection',
    description: 'Review AI-assisted road-surface damage detections.',
    icon: Camera,
  },
  {
    id: 'vehicle',
    title: 'Vehicle safety',
    description: 'Assess vehicle condition against applicable standards.',
    icon: Car,
  },
  {
    id: 'risk',
    title: 'Accident risk',
    description: 'Assess risk factors around a selected road location.',
    icon: Activity,
  },
  {
    id: 'map',
    title: 'Safety map',
    description: 'Explore reported hazards and nearby road conditions.',
    icon: Map,
  },
  {
    id: 'emergency',
    title: 'Emergency support',
    description: 'Locate hospitals and access emergency support details.',
    icon: Ambulance,
  },
];

export const HomeView: React.FC<HomeViewProps> = ({
  onNavigate,
  health,
  loadingHealth,
  onRefreshHealth,
  hazards,
  hazardsError = null,
  selectedCoord,
  onLocationSelect,
  onNavigateToRisk,
  onNavigateToEmergency,
  isAuthority = false,
}) => {
  const [damageModelStatus, setDamageModelStatus] = useState<ModelStatusView>({ kind: 'loading' });
  const [riskModelStatus, setRiskModelStatus] = useState<ModelStatusView>({ kind: 'loading' });

  useEffect(() => {
    let isMounted = true;

    async function checkModels(): Promise<void> {
      const [damageResult, riskResult] = await Promise.allSettled([
        fetchDamageModelStatus(),
        fetchRiskModelStatus(),
      ]);

      if (!isMounted) return;

      if (damageResult.status === 'fulfilled') {
        const status = damageResult.value;
        setDamageModelStatus(status.available
          ? { kind: 'available' }
          : {
              kind: 'unavailable',
              label: status.weights_present ? 'Model unavailable' : 'Model weights missing',
              message: status.details || 'The road-damage model is not available.',
            });
      } else {
        setDamageModelStatus({ kind: 'error', message: getApiErrorMessage(damageResult.reason) });
      }

      if (riskResult.status === 'fulfilled') {
        const status = riskResult.value;
        setRiskModelStatus(status.available
          ? { kind: 'available' }
          : {
              kind: 'unavailable',
              label: status.status === 'TRAINING_DATA_UNAVAILABLE'
                ? 'Training data unavailable'
                : 'Model unavailable',
              message: status.details,
            });
      } else {
        setRiskModelStatus({ kind: 'error', message: getApiErrorMessage(riskResult.reason) });
      }
    }

    checkModels();
    return () => {
      isMounted = false;
    };
  }, []);

  const healthRequestFailed = Boolean(health?.request_error);
  const backendUnavailable =
    !healthRequestFailed && health?.status.toLowerCase() === 'offline';

  const apiStatus = loadingHealth
    ? { label: 'Checking', variant: 'neutral' as const }
    : healthRequestFailed
    ? { label: 'Status request failed', variant: 'danger' as const }
    : backendUnavailable
    ? { label: 'Backend unavailable', variant: 'danger' as const }
    : health?.status === 'healthy'
    ? { label: 'Healthy', variant: 'success' as const }
    : health
    ? { label: 'Degraded', variant: 'warning' as const }
    : { label: 'Status request failed', variant: 'danger' as const };

  const databaseStatus = loadingHealth
    ? { label: 'Checking', variant: 'neutral' as const }
    : healthRequestFailed || backendUnavailable
    ? { label: 'Not checked', variant: 'neutral' as const }
    : health?.database.connected
    ? { label: 'Connected', variant: 'success' as const }
    : health?.database.error
    ? { label: 'Database error', variant: 'danger' as const }
    : health
    ? { label: 'Disconnected', variant: 'warning' as const }
    : { label: 'Unknown', variant: 'neutral' as const };

  const postgisStatus = loadingHealth
    ? { label: 'Checking', variant: 'neutral' as const }
    : healthRequestFailed || backendUnavailable || !health || !health.database.connected
    ? { label: 'Not checked', variant: 'neutral' as const }
    : health.database.postgis_enabled
    ? { label: 'Enabled', variant: 'success' as const }
    : { label: 'Inactive', variant: 'warning' as const };

  const getModelPresentation = (status: ModelStatusView) => {
    if (status.kind === 'loading') {
      return { label: 'Checking', variant: 'neutral' as const, detail: 'Checking model status.' };
    }
    if (status.kind === 'available') {
      return { label: 'Available', variant: 'success' as const, detail: null };
    }
    if (status.kind === 'error') {
      return { label: 'Status request failed', variant: 'danger' as const, detail: status.message };
    }
    return {
      label: status.label,
      variant: status.label === 'Training data unavailable' ? 'warning' as const : 'danger' as const,
      detail: status.message,
    };
  };

  const damagePresentation = getModelPresentation(damageModelStatus);
  const riskPresentation = getModelPresentation(riskModelStatus);

  return (
    <div className="space-y-8">
      {hazardsError && (
        <div role="alert" className="ui-state ui-state-error">
          <p className="font-semibold">Hazard reports could not be loaded.</p>
          <p className="mt-1">{hazardsError}</p>
        </div>
      )}

      <section className="ui-card space-y-3 sm:p-8">
        <div className="inline-flex items-center gap-2 rounded-full border border-blue-200 bg-blue-50 px-3 py-1 text-sm font-semibold text-blue-800">
          <Shield className="h-4 w-4" aria-hidden="true" />
          <span>AI-Powered Road and Vehicle Safety System</span>
        </div>
        <h1 className="ui-page-title">Road &amp; Vehicle Safety Dashboard</h1>
        <p className="ui-body max-w-3xl">
          Detect road damage, assess vehicle safety, predict accident risk, and find emergency support.
        </p>
      </section>

      <section aria-labelledby="quick-actions-title" className="space-y-4">
        <h2 id="quick-actions-title" className="ui-section-title">Quick actions</h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <button
            type="button"
            onClick={() => onNavigate('hazards')}
            className="ui-button ui-button-primary w-full justify-start gap-3 text-left"
          >
            <AlertTriangle className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span>Report a Road Hazard</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('damage')}
            className="ui-button ui-button-outline w-full justify-start gap-3 text-left"
          >
            <Camera className="h-5 w-5 shrink-0 text-blue-600" aria-hidden="true" />
            <span>Detect Road Damage</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('vehicle')}
            className="ui-button ui-button-outline w-full justify-start gap-3 text-left"
          >
            <Car className="h-5 w-5 shrink-0 text-blue-600" aria-hidden="true" />
            <span>Assess Vehicle Safety</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('risk')}
            className="ui-button ui-button-outline w-full justify-start gap-3 text-left"
          >
            <Activity className="h-5 w-5 shrink-0 text-blue-600" aria-hidden="true" />
            <span>Predict Accident Risk</span>
          </button>
        </div>
        {isAuthority && (
          <button
            type="button"
            onClick={() => onNavigate('authority')}
            className="ui-button ui-button-secondary"
          >
            <ShieldCheck className="h-5 w-5" aria-hidden="true" />
            Authority Console
          </button>
        )}
      </section>

      <section aria-labelledby="system-status-title" className="ui-card space-y-5">
        <div className="flex flex-col gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <Database className="h-5 w-5 text-blue-600" aria-hidden="true" />
            <h2 id="system-status-title" className="ui-section-title">System status</h2>
          </div>
          <button
            type="button"
            onClick={onRefreshHealth}
            disabled={loadingHealth}
            className="ui-button ui-button-outline self-start sm:self-auto"
          >
            <RotateCcw className={`h-4 w-4 ${loadingHealth ? 'animate-spin' : ''}`} aria-hidden="true" />
            Refresh status
          </button>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <StatusItem
            icon={Activity}
            label="Backend / API"
            status={apiStatus.label}
            variant={apiStatus.variant}
            detail={healthRequestFailed
              ? `Health status request failed: ${health?.request_error}`
              : backendUnavailable
              ? 'The health endpoint reports that the backend is unavailable.'
              : health && !loadingHealth
              ? health.status
              : 'Health status is being checked.'}
          />
          <StatusItem
            icon={Database}
            label="Database"
            status={databaseStatus.label}
            variant={databaseStatus.variant}
            detail={loadingHealth
              ? 'Checking the database connection.'
              : healthRequestFailed
              ? 'Database status is unknown because the health request failed.'
              : backendUnavailable
              ? 'Database status could not be checked because the backend is unavailable.'
              : health?.database.error
              || health?.database.server_version?.split(' on ')[0]
              || (health ? 'Database status from the health endpoint.' : 'Database status is unavailable.')}
          />
          <StatusItem
            icon={Map}
            label="PostGIS"
            status={postgisStatus.label}
            variant={postgisStatus.variant}
            detail={loadingHealth
              ? 'Checking spatial extension status.'
              : healthRequestFailed
              ? 'Spatial extension status could not be checked because the health request failed.'
              : backendUnavailable
              ? 'Spatial extension status could not be checked because the backend is unavailable.'
              : health?.database.postgis_version
              || (health ? 'Spatial extension status from the health endpoint.' : 'Spatial extension status is unavailable.')}
          />
          <StatusItem
            icon={Camera}
            label="Road-damage model"
            status={damagePresentation.label}
            variant={damagePresentation.variant}
            detail={damagePresentation.detail}
          />
          <StatusItem
            icon={Activity}
            label="Accident-risk model"
            status={riskPresentation.label}
            variant={riskPresentation.variant}
            detail={riskPresentation.detail}
          />
        </div>
      </section>

      <section aria-labelledby="capabilities-title" className="space-y-4">
        <h2 id="capabilities-title" className="ui-section-title">What you can do</h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {features.map(({ id, title, description, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => onNavigate(id)}
              className="ui-card group flex h-full w-full cursor-pointer flex-col items-start gap-3 text-left transition-colors hover:border-blue-300"
            >
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-blue-700">
                <Icon className="h-5 w-5" aria-hidden="true" />
              </span>
              <span className="ui-card-title group-hover:text-blue-700">{title}</span>
              <span className="ui-secondary">{description}</span>
            </button>
          ))}
        </div>
      </section>

      <section aria-labelledby="map-preview-title" className="ui-card space-y-4">
        <div className="flex flex-col gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <MapPin className="mt-1 h-5 w-5 shrink-0 text-blue-600" aria-hidden="true" />
            <div>
              <h2 id="map-preview-title" className="ui-section-title">Map preview</h2>
              <p className="ui-secondary mt-1">Explore reported hazards around the selected location.</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('map')}
            className="ui-button ui-button-outline self-start sm:self-auto"
          >
            Open full map
            <ExternalLink className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <div className="[&>div]:!h-64 overflow-hidden rounded-xl border border-slate-200 md:[&>div]:!h-72">
          <MapContainer
            initialLat={selectedCoord.lat}
            initialLon={selectedCoord.lon}
            onLocationSelect={onLocationSelect}
            hazards={hazards}
            onNavigateToRisk={onNavigateToRisk}
            onNavigateToEmergency={onNavigateToEmergency}
          />
        </div>
      </section>
    </div>
  );
};

interface StatusItemProps {
  icon: LucideIcon;
  label: string;
  status: string;
  variant: 'success' | 'warning' | 'danger' | 'info' | 'neutral';
  detail?: string | null;
}

const StatusItem: React.FC<StatusItemProps> = ({ icon: Icon, label, status, variant, detail }) => (
  <div className="flex min-w-0 flex-col gap-2 rounded-xl border border-slate-200 bg-slate-50 p-4">
    <div className="flex items-center gap-2">
      <Icon className="h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
      <h3 className="ui-card-title">{label}</h3>
    </div>
    <StatusBadge status={status} variant={variant} />
    {detail && <p className="ui-secondary break-words">{detail}</p>}
  </div>
);

export default HomeView;
