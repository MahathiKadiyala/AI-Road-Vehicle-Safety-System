import React, { useCallback, useEffect, useState } from 'react';
import { LogIn, LogOut, RefreshCw, ShieldCheck } from 'lucide-react';
import { StatusBadge } from '../common/StatusBadge';
import {
  fetchDamageModelStatus,
  fetchRiskModelStatus,
  getApiErrorMessage,
} from '../../services/api';
import { HealthResponse, RiskModelStatus, UserProfile } from '../../types';

interface SettingsViewProps {
  currentUser: UserProfile | null;
  health: HealthResponse | null;
  healthError: string | null;
  loadingHealth: boolean;
  onRefreshHealth: () => void;
  onOpenAuthModal: () => void;
  onLogout: () => void;
}

type ModelCheckState =
  | { kind: 'loading' }
  | { kind: 'available' }
  | { kind: 'unavailable'; label: string; message: string }
  | { kind: 'error'; message: string };

const roleLabels: Record<UserProfile['role'], string> = {
  driver: 'Citizen Driver',
  buyer: 'Vehicle Buyer',
  ambulance: 'Ambulance',
  authority: 'Road Authority',
};

function getModelState(
  status: { available: boolean; details?: string | null } | RiskModelStatus,
  label: string,
): ModelCheckState {
  if (status.available) return { kind: 'available' };
  if ('status' in status && status.status === 'TRAINING_DATA_UNAVAILABLE') {
    return {
      kind: 'unavailable',
      label: 'Training data unavailable',
      message: status.details || `${label} cannot currently make predictions.`,
    };
  }
  return {
    kind: 'unavailable',
    label: 'Model unavailable',
    message: status.details || `${label} is not currently available.`,
  };
}

function StatusLine({
  label,
  value,
  variant,
}: {
  label: string;
  value: string;
  variant: 'success' | 'warning' | 'danger' | 'info' | 'neutral';
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 py-3 last:border-0">
      <span className="text-sm font-medium text-slate-700">{label}</span>
      <StatusBadge status={value} variant={variant} />
    </div>
  );
}

function ModelStatusCard({
  title,
  state,
}: {
  title: string;
  state: ModelCheckState;
}) {
  const presentation = state.kind === 'loading'
    ? { label: 'Checking', variant: 'neutral' as const }
    : state.kind === 'available'
      ? { label: 'Available', variant: 'success' as const }
      : state.kind === 'error'
        ? { label: 'Status request failed', variant: 'danger' as const }
        : {
            label: state.label,
            variant: state.label === 'Training data unavailable' ? 'warning' as const : 'danger' as const,
          };

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-base font-semibold text-slate-900">{title}</h3>
        <StatusBadge status={presentation.label} variant={presentation.variant} />
      </div>
      {state.kind === 'unavailable' || state.kind === 'error' ? (
        <p className="mt-2 break-words text-sm leading-6 text-slate-600">{state.message}</p>
      ) : null}
    </div>
  );
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  currentUser,
  health,
  healthError,
  loadingHealth,
  onRefreshHealth,
  onOpenAuthModal,
  onLogout,
}) => {
  const [damageModel, setDamageModel] = useState<ModelCheckState>({ kind: 'loading' });
  const [riskModel, setRiskModel] = useState<ModelCheckState>({ kind: 'loading' });
  const [checkingModels, setCheckingModels] = useState(false);

  const checkModels = useCallback(async () => {
    setCheckingModels(true);
    setDamageModel({ kind: 'loading' });
    setRiskModel({ kind: 'loading' });
    const [damageResult, riskResult] = await Promise.allSettled([
      fetchDamageModelStatus(),
      fetchRiskModelStatus(),
    ]);

    if (damageResult.status === 'fulfilled') {
      const status = damageResult.value;
      setDamageModel(status.available
        ? { kind: 'available' }
        : {
            kind: 'unavailable',
            label: status.weights_present ? 'Model unavailable' : 'Model weights unavailable',
            message: status.details || 'Road damage detection is currently unavailable.',
          });
    } else {
      setDamageModel({ kind: 'error', message: getApiErrorMessage(damageResult.reason) });
    }

    if (riskResult.status === 'fulfilled') {
      setRiskModel(getModelState(riskResult.value, 'Accident risk model'));
    } else {
      setRiskModel({ kind: 'error', message: getApiErrorMessage(riskResult.reason) });
    }
    setCheckingModels(false);
  }, []);

  useEffect(() => {
    void checkModels();
  }, [checkModels]);

  const healthRequestFailed = Boolean(healthError || health?.request_error);
  const backendStatus = loadingHealth
    ? { label: 'Checking', variant: 'neutral' as const }
    : healthRequestFailed || !health
      ? { label: 'Status request failed', variant: 'danger' as const }
      : health.status.toLowerCase() === 'offline'
        ? { label: 'Backend unavailable', variant: 'danger' as const }
        : health.status.toLowerCase() === 'healthy'
          ? { label: 'Connected', variant: 'success' as const }
          : { label: 'Degraded', variant: 'warning' as const };

  const databaseStatus = loadingHealth || healthRequestFailed || !health
    ? { label: loadingHealth ? 'Checking' : 'Not checked', variant: 'neutral' as const }
    : health.database.connected
      ? { label: 'Connected', variant: 'success' as const }
      : health.database.error
        ? { label: 'Database error', variant: 'danger' as const }
        : { label: 'Disconnected', variant: 'warning' as const };
  const postgisStatus = loadingHealth || healthRequestFailed || !health || !health.database.connected
    ? { label: 'Not checked', variant: 'neutral' as const }
    : health.database.postgis_enabled
      ? { label: 'Enabled', variant: 'success' as const }
      : { label: 'Inactive', variant: 'warning' as const };

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-3xl font-bold tracking-tight text-slate-900">Settings</h1>
        <p className="mt-2 text-base text-slate-600">
          Manage your account and view application information.
        </p>
      </header>

      <section className="ui-card" aria-labelledby="account-settings-heading">
        <div className="mb-4">
          <h2 id="account-settings-heading" className="ui-section-title">Account information</h2>
        </div>
        {currentUser ? (
          <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
            <dl className="grid flex-1 grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <dt className="ui-label">Name</dt>
                <dd className="text-base font-medium text-slate-900">{currentUser.full_name || 'Not provided'}</dd>
              </div>
              <div>
                <dt className="ui-label">Email</dt>
                <dd className="break-all text-base font-medium text-slate-900">{currentUser.email}</dd>
              </div>
              <div>
                <dt className="ui-label">Role</dt>
                <dd className="text-base font-medium text-slate-900">{roleLabels[currentUser.role]}</dd>
              </div>
            </dl>
            <button type="button" className="ui-button ui-button-outline" onClick={onLogout}>
              <LogOut aria-hidden="true" className="h-4 w-4" />
              Sign out
            </button>
          </div>
        ) : (
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-base text-slate-600">You are not signed in.</p>
            <button type="button" className="ui-button ui-button-primary" onClick={onOpenAuthModal}>
              <LogIn aria-hidden="true" className="h-4 w-4" />
              Sign in
            </button>
          </div>
        )}
      </section>

      <section className="ui-card min-w-0" aria-labelledby="application-info-heading">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="application-info-heading" className="ui-section-title">Application information</h2>
            <p className="mt-1 text-sm text-slate-600">Live status from the existing backend health and model-status checks.</p>
          </div>
          <button
            type="button"
            className="ui-button ui-button-outline"
            onClick={() => {
              onRefreshHealth();
              void checkModels();
            }}
            disabled={loadingHealth || checkingModels}
          >
            <RefreshCw aria-hidden="true" className={`h-4 w-4 ${loadingHealth || checkingModels ? 'animate-spin' : ''}`} />
            Refresh status
          </button>
        </div>

        {healthRequestFailed && !loadingHealth ? (
          <div role="status" className="ui-state ui-state-error mb-4">
            {healthError || health?.request_error || 'The backend status request failed. No live backend information is available.'}
          </div>
        ) : null}

        <div className="grid min-w-0 grid-cols-1 gap-5 lg:grid-cols-2">
          <div className="min-w-0 rounded-xl border border-slate-200 bg-slate-50/60 px-4">
            <h3 className="pt-4 text-base font-semibold text-slate-900">Backend and database</h3>
            <StatusLine label="Backend/API" value={backendStatus.label} variant={backendStatus.variant} />
            <StatusLine label="Database" value={databaseStatus.label} variant={databaseStatus.variant} />
            <StatusLine label="PostGIS extension" value={postgisStatus.label} variant={postgisStatus.variant} />
            {health?.database.error && !healthRequestFailed && !loadingHealth ? (
              <p className="pb-4 text-sm text-rose-700">{health.database.error}</p>
            ) : null}
            {health && !healthRequestFailed && !loadingHealth && health.project_name ? (
              <dl className="grid grid-cols-1 gap-3 border-t border-slate-200 py-3 text-sm sm:grid-cols-2">
                <div className="min-w-0">
                  <dt className="text-slate-500">Application</dt>
                  <dd className="break-words font-medium text-slate-800">{health.project_name}</dd>
                </div>
                {health.version ? (
                  <div className="min-w-0">
                    <dt className="text-slate-500">Version</dt>
                    <dd className="font-medium text-slate-800">{health.version}</dd>
                  </div>
                ) : null}
                {health.environment ? (
                  <div className="min-w-0">
                    <dt className="text-slate-500">Environment</dt>
                    <dd className="font-medium text-slate-800">{health.environment}</dd>
                  </div>
                ) : null}
              </dl>
            ) : null}
          </div>

          <div className="min-w-0 space-y-3">
            <ModelStatusCard title="Road damage detection" state={damageModel} />
            <ModelStatusCard title="Accident risk prediction" state={riskModel} />
          </div>
        </div>
      </section>

      <section className="ui-card" aria-labelledby="safety-reference-heading">
        <div className="mb-4 flex items-center gap-2">
          <ShieldCheck aria-hidden="true" className="h-5 w-5 text-blue-700" />
          <h2 id="safety-reference-heading" className="ui-section-title">Safety references</h2>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4">
            <h3 className="font-semibold text-slate-900">Vehicle inspection guidance</h3>
            <p className="mt-2 text-sm leading-6 text-slate-600">
              Tyre tread reference: 1.6 mm. Brake lining below 3 mm indicates replacement guidance; below 2 mm is critical. Vehicles over 15 years warrant added inspection.
            </p>
            <p className="mt-2 text-xs leading-5 text-slate-500">
              Informational guidance only; this application does not certify roadworthiness or legal compliance.
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4">
            <h3 className="font-semibold text-slate-900">Emergency numbers in India</h3>
            <p className="mt-2 text-sm text-slate-700">
              <a className="font-semibold text-blue-700 hover:underline" href="tel:112">112</a>
              <span> — Emergency response</span>
            </p>
            <p className="mt-1 text-sm text-slate-700">
              <a className="font-semibold text-blue-700 hover:underline" href="tel:108">108</a>
              <span> — Ambulance</span>
            </p>
          </div>
        </div>
      </section>
    </div>
  );
};
