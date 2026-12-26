import React, { useEffect, useState } from 'react';
import { Hazard, HazardSeverity, HazardType, UserProfile, HazardStatus } from '../../types';
import { getApiErrorMessage, getHazardImageUrl, updateHazardStatus } from '../../services/api';
import {
  AlertTriangle,
  Ambulance,
  CheckCircle2,
  FileWarning,
  MapPin,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import { StatusBadge } from '../common/StatusBadge';

interface HazardReportListProps {
  hazards: Hazard[];
  loading: boolean;
  error?: string | null;
  currentUser?: UserProfile | null;
  myReportsOnly?: boolean;
  onToggleMyReports?: (val: boolean) => void;
  onSelectHazard?: (hazard: Hazard) => void;
  onNavigateToRisk?: (lat: number, lon: number) => void;
  onNavigateToEmergency?: (lat: number, lon: number) => void;
  onHazardUpdated?: (updated: Hazard) => void;
  onRefreshHazards?: () => void;
  enablePagination?: boolean;
}

const HAZARD_TYPE_LABELS: Record<HazardType, string> = {
  pothole: 'Pothole',
  crack: 'Crack',
  debris: 'Debris',
  waterlogging: 'Waterlogging',
  obstacle: 'Obstacle',
  other: 'Other',
};

const STATUS_LABELS: Record<HazardStatus, string> = {
  reported: 'Reported',
  verified: 'Verified',
  in_progress: 'In progress',
  resolved: 'Resolved',
  dismissed: 'Dismissed',
};

const STATUS_VARIANTS: Record<HazardStatus, 'success' | 'warning' | 'danger' | 'info' | 'neutral'> = {
  reported: 'neutral',
  verified: 'info',
  in_progress: 'warning',
  resolved: 'success',
  dismissed: 'danger',
};

const SEVERITY_VARIANTS: Record<HazardSeverity, 'success' | 'warning' | 'danger'> = {
  low: 'success',
  medium: 'warning',
  high: 'danger',
  critical: 'danger',
};

const HAZARD_TYPES: { value: HazardType; label: string }[] = [
  { value: 'pothole', label: HAZARD_TYPE_LABELS.pothole },
  { value: 'crack', label: HAZARD_TYPE_LABELS.crack },
  { value: 'debris', label: HAZARD_TYPE_LABELS.debris },
  { value: 'waterlogging', label: HAZARD_TYPE_LABELS.waterlogging },
  { value: 'obstacle', label: HAZARD_TYPE_LABELS.obstacle },
  { value: 'other', label: HAZARD_TYPE_LABELS.other },
];

const HAZARD_STATUSES: { value: HazardStatus; label: string }[] = [
  { value: 'reported', label: STATUS_LABELS.reported },
  { value: 'verified', label: STATUS_LABELS.verified },
  { value: 'in_progress', label: STATUS_LABELS.in_progress },
  { value: 'resolved', label: STATUS_LABELS.resolved },
  { value: 'dismissed', label: STATUS_LABELS.dismissed },
];

function formatReportedDate(dateString: string): string {
  const date = new Date(dateString);
  if (Number.isNaN(date.getTime())) return 'Date unavailable';
  return date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

export const HazardReportList: React.FC<HazardReportListProps> = ({
  hazards,
  loading,
  error = null,
  currentUser,
  myReportsOnly = false,
  onToggleMyReports,
  onSelectHazard,
  onNavigateToRisk,
  onNavigateToEmergency,
  onHazardUpdated,
  onRefreshHazards,
  enablePagination = false,
}) => {
  const isAuthority = currentUser?.role === 'authority';
  const [searchTerm, setSearchTerm] = useState('');
  const [typeFilter, setTypeFilter] = useState<HazardType | 'all'>('all');
  const [statusFilter, setStatusFilter] = useState<HazardStatus | 'all'>('all');
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [successId, setSuccessId] = useState<string | null>(null);
  const [errorMap, setErrorMap] = useState<Record<string, string>>({});
  const [hazardPage, setHazardPage] = useState(0);
  const [hazardPageSize, setHazardPageSize] = useState(10);

  useEffect(() => {
    if (!successId) return;
    const timeoutId = window.setTimeout(() => setSuccessId(null), 2500);
    return () => window.clearTimeout(timeoutId);
  }, [successId]);

  const handleStatusChange = async (hazardId: string, newStatus: HazardStatus) => {
    if (updatingId === hazardId) return;
    setUpdatingId(hazardId);
    setErrorMap((prev) => {
      const copy = { ...prev };
      delete copy[hazardId];
      return copy;
    });

    try {
      const updated = await updateHazardStatus(hazardId, newStatus);
      onHazardUpdated?.(updated);
      setSuccessId(hazardId);
    } catch (err) {
      setErrorMap((prev) => ({
        ...prev,
        [hazardId]: getApiErrorMessage(err),
      }));
    } finally {
      setUpdatingId(null);
    }
  };

  const normalizedSearch = searchTerm.trim().toLocaleLowerCase();
  const filteredHazards = hazards.filter((hazard) => {
    if (typeFilter !== 'all' && hazard.hazard_type !== typeFilter) return false;
    if (statusFilter !== 'all' && hazard.status !== statusFilter) return false;
    if (!normalizedSearch) return true;

    const typeLabel = HAZARD_TYPE_LABELS[hazard.hazard_type] || 'Other';
    const statusLabel = STATUS_LABELS[hazard.status] || 'Reported';
    const searchableText = [
      hazard.title,
      typeLabel,
      hazard.severity,
      statusLabel,
      hazard.latitude,
      hazard.longitude,
      hazard.source,
    ].join(' ').toLocaleLowerCase();

    return searchableText.includes(normalizedSearch);
  });

  const filtersActive = Boolean(normalizedSearch) || typeFilter !== 'all' || statusFilter !== 'all';
  const pageCount = Math.max(1, Math.ceil(filteredHazards.length / hazardPageSize));
  const visibleHazards = enablePagination
    ? filteredHazards.slice(hazardPage * hazardPageSize, (hazardPage + 1) * hazardPageSize)
    : filteredHazards;

  useEffect(() => {
    setHazardPage(0);
  }, [searchTerm, typeFilter, statusFilter, hazardPageSize]);

  useEffect(() => {
    setHazardPage((page) => Math.min(page, pageCount - 1));
  }, [pageCount]);

  const clearFilters = () => {
    setSearchTerm('');
    setTypeFilter('all');
    setStatusFilter('all');
  };

  return (
    <section className="ui-card min-w-0 space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-blue-200 bg-blue-50">
            <FileWarning className="h-5 w-5 text-blue-700" aria-hidden="true" />
          </div>
          <div>
            <h2 className="ui-card-title">Reported Hazards</h2>
            {isAuthority && (
              <span className="mt-1 inline-flex items-center gap-1.5 text-sm font-medium text-blue-800">
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                Authority review controls
              </span>
            )}
          </div>
        </div>
        <span className="ui-secondary" aria-live="polite">
          {loading
            ? 'Loading reports'
            : error
            ? 'Refresh failed'
            : `${filteredHazards.length} report${filteredHazards.length === 1 ? '' : 's'}`}
        </span>
      </header>

      <div className="space-y-4">
        <label htmlFor="hazard-search" className="ui-label">Search reports</label>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-500" aria-hidden="true" />
          <input
            id="hazard-search"
            type="search"
            value={searchTerm}
            onChange={(event) => setSearchTerm(event.target.value)}
            placeholder="Search title, type, location, or status"
            className="ui-control pl-10"
          />
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <label className="min-w-[10rem] flex-1">
            <span className="ui-label">Hazard type</span>
            <select
              value={typeFilter}
              onChange={(event) => setTypeFilter(event.target.value as HazardType | 'all')}
              className="ui-control"
            >
              <option value="all">All types</option>
              {HAZARD_TYPES.map(({ value, label }) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
          </label>

          {isAuthority && (
            <label className="min-w-[10rem] flex-1">
              <span className="ui-label">Report status</span>
              <select
                value={statusFilter}
                onChange={(event) => setStatusFilter(event.target.value as HazardStatus | 'all')}
                className="ui-control"
              >
                <option value="all">All statuses</option>
                {HAZARD_STATUSES.map(({ value, label }) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
            </label>
          )}

          {currentUser && onToggleMyReports && (
            <div className="flex flex-wrap gap-2" role="group" aria-label="Report scope">
              <button
                type="button"
                onClick={() => onToggleMyReports(false)}
                aria-pressed={!myReportsOnly}
                className={`ui-button ${!myReportsOnly ? 'ui-button-primary' : 'ui-button-outline'}`}
              >
                All reports
              </button>
              <button
                type="button"
                onClick={() => onToggleMyReports(true)}
                aria-pressed={myReportsOnly}
                className={`ui-button ${myReportsOnly ? 'ui-button-primary' : 'ui-button-outline'}`}
              >
                My reports
              </button>
            </div>
          )}

          {onRefreshHazards && (
            <button
              type="button"
              onClick={onRefreshHazards}
              disabled={loading}
              className="ui-button ui-button-outline"
              aria-label="Refresh hazard reports"
            >
              <RotateCcw className={`h-5 w-5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>Refresh</span>
            </button>
          )}

          {filtersActive && (
            <button type="button" onClick={clearFilters} className="ui-button ui-button-ghost">
              <X className="h-5 w-5" aria-hidden="true" />
              Clear filters
            </button>
          )}
        </div>
      </div>

      {error && (
        <div role="alert" className="ui-state ui-state-error">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <p className="font-semibold">Could not load hazard reports.</p>
              <p className="mt-1 break-words">{error}</p>
            </div>
            {onRefreshHazards && (
              <button
                type="button"
                onClick={onRefreshHazards}
                disabled={loading}
                className="ui-button ui-button-outline shrink-0"
              >
                Try again
              </button>
            )}
          </div>
        </div>
      )}

      {loading ? (
        <div role="status" aria-live="polite" className="ui-state ui-state-loading flex items-center justify-center gap-3">
          <RotateCcw className="h-5 w-5 animate-spin text-blue-700" aria-hidden="true" />
          <span>Loading hazard reports...</span>
        </div>
      ) : filteredHazards.length === 0 && !error ? (
        <div className="ui-state ui-state-empty px-5 py-10">
          <AlertTriangle className="mx-auto mb-3 h-8 w-8 text-slate-500" aria-hidden="true" />
          <p className="ui-card-title">
            {hazards.length === 0 ? 'No hazard reports yet' : 'No matching reports'}
          </p>
          <p className="ui-secondary mx-auto mt-2 max-w-md">
            {hazards.length === 0
              ? 'Use the report form to submit the first hazard observation.'
              : 'Try a different search or filter, or clear filters to see all reports.'}
          </p>
          {hazards.length > 0 && filtersActive && (
            <button type="button" onClick={clearFilters} className="ui-button ui-button-outline mt-4">
              Clear filters
            </button>
          )}
        </div>
      ) : filteredHazards.length > 0 ? (
        <>
          <div className="max-h-[38rem] divide-y divide-slate-200 overflow-y-auto rounded-xl border border-slate-200">
            {visibleHazards.map((hazard) => {
            const imageUrl = getHazardImageUrl(hazard.image_url);
            const isUpdating = updatingId === hazard.id;
            const isSuccess = successId === hazard.id;
            const statusError = errorMap[hazard.id];
            const typeLabel = HAZARD_TYPE_LABELS[hazard.hazard_type] || 'Other';
            const statusLabel = STATUS_LABELS[hazard.status] || 'Reported';
            const statusVariant = STATUS_VARIANTS[hazard.status] || 'neutral';
            const severityVariant = SEVERITY_VARIANTS[hazard.severity] || 'warning';

            return (
              <article key={hazard.id} className="space-y-4 bg-white p-4 sm:p-5">
                <div className="flex min-w-0 items-start gap-4">
                  {imageUrl ? (
                    <img
                      src={imageUrl}
                      alt=""
                      className="h-14 w-14 shrink-0 rounded-lg border border-slate-200 object-cover"
                    />
                  ) : (
                    <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50">
                      <AlertTriangle className="h-6 w-6 text-slate-500" aria-hidden="true" />
                    </div>
                  )}

                  <div className="min-w-0 flex-1 space-y-2">
                    {onSelectHazard ? (
                      <button
                        type="button"
                        onClick={() => onSelectHazard(hazard)}
                        className="min-h-11 max-w-full break-words text-left text-lg font-semibold text-slate-900 underline-offset-2 hover:text-blue-700 hover:underline"
                        title="View this report on the map"
                      >
                        {hazard.title}
                      </button>
                    ) : (
                      <h3 className="ui-card-title break-words">{hazard.title}</h3>
                    )}

                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-full border border-blue-200 bg-blue-50 px-3 py-1 text-sm font-semibold text-blue-800">
                        {typeLabel}
                      </span>
                      <StatusBadge
                        status={`${hazard.severity.charAt(0).toUpperCase()}${hazard.severity.slice(1)} severity`}
                        variant={severityVariant}
                      />
                      <StatusBadge
                        status={statusLabel}
                        variant={statusVariant}
                      />
                    </div>

                    <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm text-slate-600">
                      <span className="inline-flex items-center gap-2">
                        <MapPin className="h-4 w-4 shrink-0 text-blue-600" aria-hidden="true" />
                        <span className="font-mono">
                          {hazard.latitude.toFixed(5)}, {hazard.longitude.toFixed(5)}
                        </span>
                      </span>
                      <time dateTime={hazard.created_at}>
                        Reported {formatReportedDate(hazard.created_at)}
                      </time>
                      {imageUrl && (
                        <span className="inline-flex items-center gap-1.5">
                          Photo attached
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  {onSelectHazard && (
                    <button
                      type="button"
                      onClick={() => onSelectHazard(hazard)}
                      className="ui-button ui-button-primary"
                      aria-label={`View ${hazard.title} on map`}
                    >
                      <MapPin className="h-5 w-5" aria-hidden="true" />
                      View on Map
                    </button>
                  )}
                  {onNavigateToRisk && (
                    <button
                      type="button"
                      onClick={() => onNavigateToRisk(hazard.latitude, hazard.longitude)}
                      className="ui-button ui-button-outline"
                      aria-label={`Assess corridor risk near ${hazard.title}`}
                    >
                      <ShieldAlert className="h-5 w-5 text-blue-700" aria-hidden="true" />
                      Assess risk
                    </button>
                  )}
                  {onNavigateToEmergency && (
                    <button
                      type="button"
                      onClick={() => onNavigateToEmergency(hazard.latitude, hazard.longitude)}
                      className="ui-button ui-button-outline"
                      aria-label={`Find emergency support near ${hazard.title}`}
                    >
                      <Ambulance className="h-5 w-5 text-blue-700" aria-hidden="true" />
                      Emergency support
                    </button>
                  )}
                </div>

                {isAuthority && (
                  <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:flex-row sm:items-end">
                    <label className="min-w-0 flex-1">
                      <span className="ui-label">Update report status</span>
                      <select
                        value={hazard.status}
                        disabled={isUpdating}
                        onChange={(event) => handleStatusChange(hazard.id, event.target.value as HazardStatus)}
                        className="ui-control"
                        aria-label={`Update status for ${hazard.title}`}
                      >
                        <option value="reported">Reported</option>
                        <option value="verified">Verified</option>
                        <option value="in_progress">In progress</option>
                        <option value="resolved">Resolved</option>
                        <option value="dismissed">Dismissed</option>
                      </select>
                    </label>

                    {isUpdating && (
                      <span role="status" className="ui-secondary inline-flex items-center gap-2">
                        <RotateCcw className="h-4 w-4 animate-spin text-blue-700" aria-hidden="true" />
                        Saving status...
                      </span>
                    )}
                    {isSuccess && (
                      <span role="status" className="inline-flex items-center gap-2 text-sm font-semibold text-emerald-800">
                        <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
                        Status saved
                      </span>
                    )}
                    {statusError && (
                      <span role="alert" className="break-words text-sm font-medium text-rose-800">
                        {statusError}
                      </span>
                    )}
                  </div>
                )}
              </article>
            );
            })}
          </div>
          {enablePagination && filteredHazards.length > 0 && (
            <div className="flex flex-col gap-3 border-t border-slate-200 pt-4 sm:flex-row sm:items-center sm:justify-between">
              <label className="flex items-center gap-2">
                <span className="ui-secondary">Rows per page</span>
                <select
                  value={hazardPageSize}
                  onChange={(event) => setHazardPageSize(Number(event.currentTarget.value))}
                  className="ui-control w-auto"
                  aria-label="Hazard reports per page"
                >
                  {[10, 20, 50].map((size) => <option key={size} value={size}>{size}</option>)}
                </select>
              </label>
              <p className="ui-secondary">
                Showing {hazardPage * hazardPageSize + 1}–{Math.min((hazardPage + 1) * hazardPageSize, filteredHazards.length)} of {filteredHazards.length} matches in the loaded set
              </p>
              <nav aria-label="Hazard report pages" className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={hazardPage === 0 || loading}
                  onClick={() => setHazardPage((page) => Math.max(0, page - 1))}
                  className="ui-button ui-button-outline"
                >
                  Previous
                </button>
                <span className="ui-secondary whitespace-nowrap">Page {hazardPage + 1} of {pageCount}</span>
                <button
                  type="button"
                  disabled={hazardPage + 1 >= pageCount || loading}
                  onClick={() => setHazardPage((page) => Math.min(pageCount - 1, page + 1))}
                  className="ui-button ui-button-outline"
                >
                  Next
                </button>
              </nav>
            </div>
          )}
        </>
      ) : null}
    </section>
  );
};

export default HazardReportList;
