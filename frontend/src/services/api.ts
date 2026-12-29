import {
  HealthResponse,
  HealthState,
  Hazard,
  HazardStatus,
  DamageDetectionResponse,
  DamageModelStatusResponse,
  VehicleAssessmentPayload,
  VehicleAssessmentResult,
  VehicleAssessmentListResponse,
  VehicleListParams,
  VehicleStandardsResponse,
  RiskModelStatus,
  RiskPredictionPayload,
  RiskPredictionResult,
  HazardDensitySummary,
  NearbyHospital,
  NearbyHospitalsResponse,
  UserProfile,
  UserRole,
  UserListResponse,
  AuthTokenResponse,
  LoginPayload,
  RegisterPayload,
} from '../types';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://127.0.0.1:8000';
const DEFAULT_REQUEST_TIMEOUT_MS = 8000;

export type RoutePoint = [number, number]; // latitude, longitude
export interface RouteComparison {
  is_mock: boolean;
  comparison_note?: string | null;
  corridor_width_meters: number;
  routes: Array<{
    route_id: string;
    is_mock: boolean;
    distance_meters: number;
    estimated_duration_seconds: number;
    road_features?: { sharp_bends: number; junctions: number; road_classes: string[] } | null;
    assessment?: {
      points: number; rank: number; report_points: number; road_points: number;
      rain_mm: number | null; rain_points: number;
    } | null;
    geometry: { coordinates: [number, number][] };
    historical_crash_areas?: Array<{
      area_id: string;
      locality: string;
      bounds: [number, number, number, number];
      study_years: string;
      source: string;
    }>;
    hazard_evidence: {
      state: 'available' | 'unavailable';
      returned_count: number | null;
      has_more: boolean | null;
      missing_geometry_count: number | null;
      hazards: Array<{ id: string; title: string; latitude: number; longitude: number; severity: string }> | null;
    };
  }>;
}

export async function compareRoutes(from: RoutePoint, to: RoutePoint, weather = false): Promise<RouteComparison> {
  const point = ([latitude, longitude]: RoutePoint) => ({ latitude, longitude });
  const response = await resilientFetch(`${API_BASE_URL}/api/v1/routes/analyze`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ origin: point(from), destination: point(to), alternative_count: 3,
      ...(weather ? { include_weather: true } : {}) }),
    timeoutMs: 20000,
  });
  if (!response.ok) throw await makeApiRequestError(response, 'Could not load routes.');
  return response.json();
}
export const TOKEN_STORAGE_KEY = 'roadsafety_auth_token';

export type ApiErrorKind =
  | 'authentication'
  | 'backend_unavailable'
  | 'inference'
  | 'missing_model'
  | 'network'
  | 'request';

export class ApiRequestError extends Error {
  constructor(
    message: string,
    public readonly kind: ApiErrorKind,
    public readonly status?: number
  ) {
    super(message);
    this.name = 'ApiRequestError';
  }
}

function getResponseDetailMessage(payload: unknown, fallback: string): string {
  if (!payload || typeof payload !== 'object') return fallback;

  const detail = (payload as Record<string, unknown>).detail;
  if (typeof detail === 'string') return detail;
  if (Array.isArray(detail)) {
    const messages = detail.map((item) => {
      if (typeof item === 'string') return item;
      if (item && typeof item === 'object' && typeof (item as Record<string, unknown>).msg === 'string') {
        return (item as Record<string, string>).msg;
      }
      return '';
    }).filter(Boolean);
    return messages.length > 0 ? messages.join(' ') : fallback;
  }
  if (detail && typeof detail === 'object') {
    const detailObject = detail as Record<string, unknown>;
    if (typeof detailObject.message === 'string') return detailObject.message;
    if (typeof detailObject.details === 'string') return detailObject.details;
  }

  return fallback;
}

async function makeApiRequestError(
  response: Response,
  fallback: string,
  context?: 'inference'
): Promise<ApiRequestError> {
  const payload = await response.json().catch(() => null);
  const detail = payload && typeof payload === 'object'
    ? (payload as Record<string, unknown>).detail
    : null;
  const detailError = detail && typeof detail === 'object'
    ? (detail as Record<string, unknown>).error
    : null;

  let kind: ApiErrorKind = 'request';
  if (response.status === 401 || response.status === 403) {
    kind = 'authentication';
  } else if (detailError === 'MODEL_UNAVAILABLE') {
    kind = 'missing_model';
  } else if (response.status === 502 || response.status === 503 || response.status === 504) {
    kind = 'backend_unavailable';
  } else if (context === 'inference' && response.status >= 500) {
    kind = 'inference';
  } else if (response.status >= 500) {
    kind = 'backend_unavailable';
  }

  return new ApiRequestError(
    getResponseDetailMessage(payload, `${fallback} (HTTP ${response.status})`),
    kind,
    response.status
  );
}

export function getApiErrorMessage(error: unknown): string {
  if (!(error instanceof ApiRequestError)) {
    return error instanceof Error ? error.message : 'The request failed unexpectedly.';
  }

  const prefix: Record<ApiErrorKind, string> = {
    authentication: 'Authentication or permission error',
    backend_unavailable: 'Backend unavailable',
    inference: 'Model inference failed',
    missing_model: 'Model weights unavailable',
    network: 'Network error',
    request: 'Request failed',
  };
  return `${prefix[error.kind]}: ${error.message}`;
}

export function getStoredToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string): void {
  try {
    localStorage.setItem(TOKEN_STORAGE_KEY, token);
  } catch {}
}

export function clearStoredToken(): void {
  try {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {}
}

export interface RequestOptions extends RequestInit {
  timeoutMs?: number;
  retries?: number;
}

/**
 * Resilient fetch wrapper with explicit timeout cancellation, auth token injection,
 * and bounded retries for safe, idempotent HTTP GET requests.
 */
export async function resilientFetch(url: string, options: RequestOptions = {}): Promise<Response> {
  const {
    timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS,
    retries = 0,
    ...fetchOptions
  } = options;

  const headers = new Headers(fetchOptions.headers || {});
  const token = getStoredToken();
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  let lastError: unknown = null;
  const isIdempotent = !fetchOptions.method || fetchOptions.method.toUpperCase() === 'GET';
  const maxAttempts = isIdempotent ? Math.min(retries + 1, 2) : 1;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(url, {
        ...fetchOptions,
        headers,
        signal: controller.signal,
      });
      clearTimeout(timeoutId);
      if (response.status === 401 && token && !url.includes('/auth/login')) {
        clearStoredToken();
      }
      return response;
    } catch (err: unknown) {
      clearTimeout(timeoutId);
      lastError = err;
      const isTimeout = err instanceof Error && err.name === 'AbortError';

      if (attempt < maxAttempts - 1 && isIdempotent) {
        await new Promise((resolve) => setTimeout(resolve, 400));
        continue;
      }

      if (isTimeout) {
        throw new ApiRequestError(
          `Request timed out after ${timeoutMs / 1000}s. Check your connection and try again.`,
          'network'
        );
      }
      if (err instanceof TypeError) {
        throw new ApiRequestError('Could not connect to the API server. Check your network connection.', 'network');
      }
      throw err;
    }
  }

  throw lastError || new ApiRequestError('Network request failed.', 'network');
}

export function computeHealthState(health: HealthResponse | null, loading: boolean): HealthState {
  if (loading && !health) {
    return 'connecting';
  }
  if (!health) {
    return 'offline';
  }
  if (health.status === 'healthy') {
    return 'healthy';
  }
  if (health.database.connected && !health.database.postgis_enabled) {
    return 'degraded_postgis';
  }
  if (!health.database.connected && health.status !== 'offline') {
    return 'degraded_db';
  }
  if (health.status === 'offline') {
    return 'offline';
  }
  return 'degraded_db';
}

export async function fetchHealthStatus(): Promise<HealthResponse> {
  try {
    const response = await resilientFetch(`${API_BASE_URL}/health`, {
      method: 'GET',
      headers: {
        'Accept': 'application/json',
      },
      timeoutMs: DEFAULT_REQUEST_TIMEOUT_MS,
      retries: 0,
    });

    if (!response.ok) {
      throw await makeApiRequestError(response, 'Health check failed');
    }

    return await response.json();
  } catch (error: unknown) {
    const requestError = getApiErrorMessage(error);
    return {
      status: 'offline',
      project_name: '',
      version: '',
      environment: '',
      database: {
        connected: false,
        postgis_enabled: false,
        error: requestError,
      },
      timestamp: '',
      request_error: requestError,
    };
  }
}

// ── Phase 2: Hazard Reporting API ──────────────────────────────────────────

export interface CreateHazardPayload {
  title: string;
  description?: string;
  hazard_type: string;
  severity: string;
  latitude: number;
  longitude: number;
  image?: File | null;
}

export interface HazardListParams {
  hazard_type?: string;
  severity?: string;
  status?: string;
  my_reports?: boolean;
  skip?: number;
  limit?: number;
}

/**
 * Submit a new hazard report (multipart/form-data for image support).
 */
export async function createHazardReport(payload: CreateHazardPayload): Promise<Hazard> {
  const formData = new FormData();
  formData.append('title', payload.title);
  formData.append('hazard_type', payload.hazard_type);
  formData.append('severity', payload.severity);
  formData.append('latitude', String(payload.latitude));
  formData.append('longitude', String(payload.longitude));

  if (payload.description) {
    formData.append('description', payload.description);
  }

  if (payload.image) {
    formData.append('image', payload.image);
  }

  const response = await resilientFetch(`${API_BASE_URL}/api/v1/hazards`, {
    method: 'POST',
    body: formData,
    timeoutMs: 15000,
  });

  if (!response.ok) {
    throw await makeApiRequestError(response, 'Could not create hazard report');
  }

  return await response.json();
}

/**
 * Fetch all hazard reports with optional filtering.
 */
export async function fetchHazardReports(params?: HazardListParams): Promise<Hazard[]> {
  const searchParams = new URLSearchParams();

  if (params?.hazard_type) searchParams.set('hazard_type', params.hazard_type);
  if (params?.severity) searchParams.set('severity', params.severity);
  if (params?.status) searchParams.set('status', params.status);
  if (params?.my_reports) searchParams.set('my_reports', 'true');
  if (params?.skip !== undefined) searchParams.set('skip', String(params.skip));
  if (params?.limit !== undefined) searchParams.set('limit', String(params.limit));

  const qs = searchParams.toString();
  const url = `${API_BASE_URL}/api/v1/hazards${qs ? `?${qs}` : ''}`;

  const response = await resilientFetch(url, {
    method: 'GET',
    headers: { 'Accept': 'application/json' },
    retries: 1,
  });

  if (!response.ok) {
    throw await makeApiRequestError(response, 'Failed to fetch hazard reports');
  }

  return await response.json();
}

/**
 * Fetch a single hazard report by ID.
 */
export async function fetchHazardById(id: string): Promise<Hazard> {
  const response = await resilientFetch(`${API_BASE_URL}/api/v1/hazards/${id}`, {
    method: 'GET',
    headers: { 'Accept': 'application/json' },
    retries: 1,
  });

  if (!response.ok) {
    throw await makeApiRequestError(response, 'Failed to fetch hazard report');
  }

  return await response.json();
}

/**
 * Update the verification or resolution status of a hazard report (Authority only).
 */
export async function updateHazardStatus(hazardId: string, status: HazardStatus): Promise<Hazard> {
  const response = await resilientFetch(`${API_BASE_URL}/api/v1/hazards/${hazardId}/status`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      'Accept': 'application/json',
    },
    body: JSON.stringify({ status }),
    timeoutMs: 10000,
  });

  if (!response.ok) {
    throw await makeApiRequestError(response, 'Failed to update hazard status');
  }

  return await response.json();
}

/**
 * Build a full URL for a hazard image path.
 */
export function getHazardImageUrl(imageUrl: string | null | undefined): string | null {
  if (!imageUrl) return null;
  // If already absolute, return as-is
  if (imageUrl.startsWith('http')) return imageUrl;
  return `${API_BASE_URL}${imageUrl}`;
}

// ── Phase 3: Road-Damage AI Detection API ───────────────────────────────────

/**
 * Fetch operational status and availability of the Road Damage YOLO model.
 */
export async function fetchDamageModelStatus(): Promise<DamageModelStatusResponse> {
  const response = await resilientFetch(`${API_BASE_URL}/api/v1/damage/status`, {
    method: 'GET',
    headers: { 'Accept': 'application/json' },
    retries: 1,
  });

  if (!response.ok) {
    throw await makeApiRequestError(response, 'Failed to query road-damage model status');
  }

  return await response.json();
}

/**
 * Upload a road image for distress detection (cracks D00/D10/D20, potholes D40).
 */
export async function detectRoadDamage(
  file: File,
  confidenceThreshold: number = 0.25
): Promise<DamageDetectionResponse> {
  const formData = new FormData();
  formData.append('image', file);
  formData.append('confidence_threshold', String(confidenceThreshold));

  const response = await resilientFetch(`${API_BASE_URL}/api/v1/damage/detect`, {
    method: 'POST',
    body: formData,
    timeoutMs: 30000,
  });

  if (!response.ok) {
    throw await makeApiRequestError(response, 'Road damage detection failed', 'inference');
  }

  return await response.json();
}

// ── Phase 4: Vehicle Safety Assessment API ─────────────────────────────────

/**
 * Fetch verified statutory and technical vehicle safety standards registry.
 */
export async function fetchVehicleStandards(): Promise<VehicleStandardsResponse> {
  const response = await resilientFetch(`${API_BASE_URL}/api/v1/vehicles/standards`, {
    method: 'GET',
    headers: { 'Accept': 'application/json' },
    retries: 1,
  });

  if (!response.ok) {
    throw await makeApiRequestError(response, 'Failed to load vehicle safety standards');
  }

  return await response.json();
}

/**
 * Submit vehicle parameters for deterministic safety and statutory compliance evaluation.
 */
export async function assessVehicle(
  payload: VehicleAssessmentPayload
): Promise<VehicleAssessmentResult> {
  const response = await resilientFetch(`${API_BASE_URL}/api/v1/vehicles/assess`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Accept': 'application/json',
    },
    body: JSON.stringify(payload),
    timeoutMs: 12000,
  });

  if (!response.ok) {
    throw await makeApiRequestError(response, 'Vehicle assessment failed');
  }

  return await response.json();
}

/**
 * Retrieve a previously persisted vehicle safety assessment by ID.
 */
export async function fetchVehicleAssessmentById(
  id: string
): Promise<VehicleAssessmentResult> {
  const response = await resilientFetch(`${API_BASE_URL}/api/v1/vehicles/${id}`, {
    method: 'GET',
    headers: { 'Accept': 'application/json' },
    retries: 1,
  });

  if (!response.ok) {
    throw await makeApiRequestError(response, `Failed to load vehicle assessment ${id}`);
  }

  return await response.json();
}

/**
 * Fetch paginated list of previous vehicle assessments.
 */
export async function fetchVehicleAssessments(
  params?: VehicleListParams
): Promise<VehicleAssessmentListResponse> {
  const searchParams = new URLSearchParams();
  if (params?.skip !== undefined) searchParams.set('skip', String(params.skip));
  if (params?.limit !== undefined) searchParams.set('limit', String(params.limit));
  if (params?.risk_tier) searchParams.set('risk_tier', params.risk_tier);
  if (params?.make) searchParams.set('make', params.make);

  const qs = searchParams.toString();
  const url = `${API_BASE_URL}/api/v1/vehicles${qs ? `?${qs}` : ''}`;

  const response = await resilientFetch(url, {
    method: 'GET',
    headers: { 'Accept': 'application/json' },
    retries: 1,
  });

  if (!response.ok) {
    throw await makeApiRequestError(response, 'Failed to load vehicle assessments');
  }

  return await response.json();
}


// ── Phase 5: Accident-Risk Prediction & Spatial Density API ────────────────

/**
 * Fetch real nearby hazard density from PostGIS spatial service.
 */
export async function fetchHazardDensity(
  latitude: number,
  longitude: number,
  radiusMeters: number = 1000
): Promise<HazardDensitySummary> {
  const params = new URLSearchParams({
    latitude: latitude.toString(),
    longitude: longitude.toString(),
    radius_meters: radiusMeters.toString(),
  });

  const response = await resilientFetch(`${API_BASE_URL}/api/v1/hazards/density?${params.toString()}`, {
    method: 'GET',
    headers: { 'Accept': 'application/json' },
    retries: 1,
  });

  if (!response.ok) {
    throw await makeApiRequestError(response, 'Failed to fetch hazard density');
  }

  return await response.json();
}

/**
 * Query operational status and data provenance of the accident risk model.
 */
export async function fetchRiskModelStatus(): Promise<RiskModelStatus> {
  const response = await resilientFetch(`${API_BASE_URL}/api/v1/risk/status`, {
    method: 'GET',
    headers: { 'Accept': 'application/json' },
    retries: 1,
  });

  if (!response.ok) {
    throw await makeApiRequestError(response, 'Failed to query accident-risk model status');
  }

  return await response.json();
}

/**
 * Request road-segment accident risk prediction.
 */
export async function predictAccidentRisk(
  payload: RiskPredictionPayload
): Promise<RiskPredictionResult> {
  const response = await resilientFetch(`${API_BASE_URL}/api/v1/risk/predict`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Accept': 'application/json',
    },
    body: JSON.stringify(payload),
    timeoutMs: 15000,
  });

  if (!response.ok) {
    throw await makeApiRequestError(response, 'Accident-risk prediction failed', 'inference');
  }

  return await response.json();
}


// ── Phase 5.3: Hospital & Emergency Proximity API ─────────────────────────

/**
 * Fetch verified hospitals and trauma centers within a given radius.
 */
export async function fetchNearbyHospitals(
  latitude: number,
  longitude: number,
  radiusMeters: number = 10000,
  emergencyOnly: boolean = false,
  limit: number = 20
): Promise<NearbyHospitalsResponse> {
  const params = new URLSearchParams({
    latitude: String(latitude),
    longitude: String(longitude),
    radius_meters: String(radiusMeters),
    emergency_only: String(emergencyOnly),
    limit: String(limit),
  });

  const response = await resilientFetch(`${API_BASE_URL}/api/v1/hospitals/nearby?${params.toString()}`, {
    method: 'GET',
    headers: { 'Accept': 'application/json' },
    retries: 1,
  });

  if (!response.ok) {
    throw await makeApiRequestError(response, 'Failed to fetch nearby hospitals');
  }

  return await response.json();
}

/**
 * Fetch a single hospital facility by its ID.
 */
export async function fetchHospitalById(id: string): Promise<NearbyHospital> {
  const response = await resilientFetch(`${API_BASE_URL}/api/v1/hospitals/${id}`, {
    method: 'GET',
    headers: { 'Accept': 'application/json' },
    retries: 1,
  });

  if (!response.ok) {
    throw await makeApiRequestError(response, 'Failed to fetch hospital');
  }

  return await response.json();
}

// ── Authentication API ──────────────────────────────────────────────────────

/**
 * Register a new user account and persist issued token in localStorage.
 */
export async function registerUser(payload: RegisterPayload): Promise<AuthTokenResponse> {
  const response = await resilientFetch(`${API_BASE_URL}/api/v1/auth/register`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Accept': 'application/json',
    },
    body: JSON.stringify(payload),
    timeoutMs: 12000,
  });

  if (!response.ok) {
    throw await makeApiRequestError(response, 'Registration failed');
  }

  const data: AuthTokenResponse = await response.json();
  if (data?.access_token) {
    setStoredToken(data.access_token);
  }
  return data;
}

/**
 * Sign in user and persist token in localStorage.
 */
export async function loginUser(payload: LoginPayload): Promise<AuthTokenResponse> {
  const response = await resilientFetch(`${API_BASE_URL}/api/v1/auth/login`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Accept': 'application/json',
    },
    body: JSON.stringify(payload),
    timeoutMs: 12000,
  });

  if (!response.ok) {
    throw await makeApiRequestError(response, 'Authentication failed');
  }

  const data: AuthTokenResponse = await response.json();
  if (data?.access_token) {
    setStoredToken(data.access_token);
  }
  return data;
}

/**
 * Query profile of currently authenticated user using stored Bearer token.
 */
export async function fetchCurrentUser(): Promise<UserProfile> {
  const response = await resilientFetch(`${API_BASE_URL}/api/v1/auth/me`, {
    method: 'GET',
    headers: { 'Accept': 'application/json' },
    retries: 0,
  });

  if (!response.ok) {
    throw await makeApiRequestError(response, 'Could not verify the current user session');
  }

  return await response.json();
}

/**
 * Retrieve registered users with pagination (Authority only).
 */
export async function fetchUsers(skip = 0, limit = 50, role?: UserRole): Promise<UserListResponse> {
  let url = `${API_BASE_URL}/api/v1/auth/users?skip=${skip}&limit=${limit}`;
  if (role) {
    url += `&role=${encodeURIComponent(role)}`;
  }

  const response = await resilientFetch(url, {
    method: 'GET',
    headers: { 'Accept': 'application/json' },
    retries: 1,
  });

  if (!response.ok) {
    throw await makeApiRequestError(response, 'Failed to fetch users list');
  }

  return await response.json();
}

/**
 * Assign an updated or privileged role to a user (Authority only).
 */
export async function updateUserRole(userId: string, role: UserRole): Promise<UserProfile> {
  const response = await resilientFetch(`${API_BASE_URL}/api/v1/auth/users/${userId}/role`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      'Accept': 'application/json',
    },
    body: JSON.stringify({ role }),
    timeoutMs: 10000,
  });

  if (!response.ok) {
    throw await makeApiRequestError(response, 'Failed to update user role');
  }

  return await response.json();
}

/**
 * Clear stored token on user sign out.
 */
export function logoutUser(): void {
  clearStoredToken();
}
