import React, { useState, useEffect, useCallback } from 'react';
import { HealthResponse, Hazard, HazardType, HazardSeverity, UserProfile } from './types';
import {
  fetchHealthStatus,
  fetchHazardReports,
  fetchCurrentUser,
  logoutUser,
  getStoredToken,
  getApiErrorMessage,
  ApiRequestError,
} from './services/api';
import { Sidebar } from './components/layout/Sidebar';
import { Header } from './components/layout/Header';
import { AuthModal } from './components/auth/AuthModal';
import { HomeView } from './components/home/HomeView';
import { MapContainer } from './components/map/MapContainer';
import { HazardReportForm } from './components/hazards/HazardReportForm';
import { HazardReportList } from './components/hazards/HazardReportList';
import { DamageDetectionView } from './components/damage/DamageDetectionView';
import { VehicleAssessmentView } from './components/vehicle/VehicleAssessmentView';
import { AccidentRiskView } from './components/risk/AccidentRiskView';
import { EmergencySupportView } from './components/emergency/EmergencySupportView';
import { AuthorityDashboardView } from './components/authority/AuthorityDashboardView';
import { SettingsView } from './components/settings/SettingsView';
import { StatusBadge } from './components/common/StatusBadge';
import {
  MapPin,
  RefreshCw,
} from 'lucide-react';

export const App: React.FC = () => {
  const [activeTab, setActiveTab] = useState<string>('home');
  const [mobileOpen, setMobileOpen] = useState<boolean>(false);

  // Authentication State
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState<boolean>(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [loadingHealth, setLoadingHealth] = useState<boolean>(true);
  const [selectedCoord, setSelectedCoord] = useState<{ lat: number; lon: number }>({
    lat: 12.9716,
    lon: 77.5946
  });

  // Cross-workflow state
  const [vehicleScore, setVehicleScore] = useState<number | null>(null);

  // Phase 2: Hazard reporting state
  const [hazards, setHazards] = useState<Hazard[]>([]);
  const [loadingHazards, setLoadingHazards] = useState<boolean>(false);
  const [hazardsError, setHazardsError] = useState<string | null>(null);
  const [focusHazard, setFocusHazard] = useState<Hazard | null>(null);
  const [myReportsOnly, setMyReportsOnly] = useState<boolean>(false);

  // Phase 3: AI Detection prefill state for handoff to citizen report form
  const [hazardPrefill, setHazardPrefill] = useState<{
    title: string;
    description: string;
    hazard_type: HazardType;
    severity: HazardSeverity;
    imageFile?: File;
  } | null>(null);

  const checkHealth = useCallback(async () => {
    setLoadingHealth(true);
    setHealthError(null);
    try {
      const data = await fetchHealthStatus();
      setHealth(data);
      setHealthError(data.request_error || null);
    } catch (err) {
      setHealthError(getApiErrorMessage(err));
      console.warn('Health check request error:', err);
    } finally {
      setLoadingHealth(false);
    }
  }, []);

  const loadHazards = useCallback(async (onlyMyReports?: boolean) => {
    setLoadingHazards(true);
    setHazardsError(null);
    const filterMy = onlyMyReports !== undefined ? onlyMyReports : myReportsOnly;
    try {
      const data = await fetchHazardReports({ limit: 100, my_reports: filterMy });
      setHazards(data);
    } catch (err) {
      setHazardsError(getApiErrorMessage(err));
    } finally {
      setLoadingHazards(false);
    }
  }, [myReportsOnly]);

  const handleToggleMyReports = (val: boolean) => {
    setMyReportsOnly(val);
  };

  useEffect(() => {
    checkHealth();

    // Check for existing authenticated session
    if (getStoredToken()) {
      fetchCurrentUser()
        .then((user) => {
          setCurrentUser(user);
          setAuthError(null);
        })
        .catch((err) => {
          if (err instanceof ApiRequestError && err.status === 401) {
            logoutUser();
          }
          setCurrentUser(null);
          setAuthError(getApiErrorMessage(err));
        });
    }

    const healthInterval = setInterval(checkHealth, 30000);
    return () => {
      clearInterval(healthInterval);
    };
  }, [checkHealth]);

  useEffect(() => {
    loadHazards();
    const hazardInterval = setInterval(() => loadHazards(), 15000);
    return () => clearInterval(hazardInterval);
  }, [loadHazards]);

  const handleAuthSuccess = (user: UserProfile) => {
    setCurrentUser(user);
    setAuthError(null);
    loadHazards();
  };

  const handleLogout = () => {
    logoutUser();
    setCurrentUser(null);
    setAuthError(null);
    loadHazards();
  };

  const handleSelectHazard = useCallback((hazard: Hazard) => {
    setFocusHazard(hazard);
    setSelectedCoord({ lat: hazard.latitude, lon: hazard.longitude });
    setActiveTab('map');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleNavigateToRisk = useCallback((lat: number, lon: number, score?: number) => {
    setSelectedCoord({ lat, lon });
    if (score !== undefined) {
      setVehicleScore(score);
    }
    setActiveTab('risk');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleNavigateToEmergency = useCallback((lat: number, lon: number) => {
    setSelectedCoord({ lat, lon });
    setActiveTab('emergency');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleNavigateToMap = useCallback((lat: number, lon: number) => {
    setSelectedCoord({ lat, lon });
    setActiveTab('map');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handlePrefillHazard = (data: {
    hazard_type: string;
    severity: string;
    title: string;
    description: string;
    imageFile?: File;
  }) => {
    setHazardPrefill({
      hazard_type: data.hazard_type as HazardType,
      severity: data.severity as HazardSeverity,
      title: data.title,
      description: data.description,
      imageFile: data.imageFile,
    });
    setActiveTab('hazards');
    setTimeout(() => {
      window.scrollTo({ top: 600, behavior: 'smooth' });
    }, 100);
  };

  const handleHazardUpdated = (updated: Hazard) => {
    setHazards((prev) => prev.map((h) => (h.id === updated.id ? updated : h)));
  };

  const tabTitles: Record<string, string> = {
    home: 'System Overview & Quick Launch',
    authority: 'Authority Console & Governance',
    hazards: 'Citizen Hazard Reporting & Log',
    damage: 'AI Road Damage Detection',
    vehicle: 'Vehicle Safety Assessment',
    map: 'Spatial Map & Hazard Density',
    risk: 'Corridor Accident-Risk Intelligence',
    emergency: 'Emergency Support & Trauma Hospitals',
    settings: 'System Configuration & Benchmarks',
  };

  return (
    <div className="min-h-screen flex bg-[#f8fafc] text-slate-900 antialiased font-sans">
      {/* Approved Vertical Left Sidebar */}
      <Sidebar
        activeTab={activeTab}
        onTabChange={setActiveTab}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
        onOpenSettings={() => setActiveTab('settings')}
        isAuthority={currentUser?.role === 'authority'}
      />

      {/* Main App Canvas */}
      <div className="flex-1 flex flex-col min-w-0 overflow-x-hidden">
        <Header
          onToggleMobileMenu={() => setMobileOpen(!mobileOpen)}
          health={health}
          activeTabTitle={tabTitles[activeTab] || 'Safety Portal'}
          currentUser={currentUser}
          onOpenAuthModal={() => setAuthModalOpen(true)}
          onLogout={handleLogout}
        />

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto space-y-6">
          {authError && (
            <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
              <p className="font-semibold">Could not restore the signed-in session.</p>
              <p className="mt-1 text-xs">{authError}</p>
            </div>
          )}

          {/* View Dispatcher */}
          {activeTab === 'authority' ? (
            <AuthorityDashboardView
              currentUser={currentUser}
              hazards={hazards}
              loadingHazards={loadingHazards}
              hazardsError={hazardsError}
              onRefreshHazards={() => loadHazards()}
              onHazardUpdated={handleHazardUpdated}
              onSelectHazard={handleSelectHazard}
              onNavigateToRisk={handleNavigateToRisk}
              onNavigateToEmergency={handleNavigateToEmergency}
              onOpenAuthModal={() => setAuthModalOpen(true)}
            />
          ) : activeTab === 'vehicle' ? (
            <VehicleAssessmentView
              key={currentUser?.id || 'anonymous'}
              onApplyToRisk={(score) => handleNavigateToRisk(selectedCoord.lat, selectedCoord.lon, score)}
            />
          ) : activeTab === 'damage' ? (
            <DamageDetectionView onPrefillHazard={handlePrefillHazard} />
          ) : activeTab === 'hazards' ? (
            <div className="space-y-6">
              <header className="space-y-2">
                <h1 className="ui-page-title">Road Hazard Management</h1>
                <p className="ui-body">Report, monitor, and manage road hazards.</p>
              </header>

              <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-2">
                <HazardReportForm
                  selectedLat={selectedCoord.lat}
                  selectedLon={selectedCoord.lon}
                  onReportCreated={loadHazards}
                  onRequestLocation={() => setActiveTab('map')}
                  prefill={hazardPrefill}
                />
                <HazardReportList
                  hazards={hazards}
                  loading={loadingHazards}
                  error={hazardsError}
                  currentUser={currentUser}
                  myReportsOnly={myReportsOnly}
                  onToggleMyReports={handleToggleMyReports}
                  onSelectHazard={handleSelectHazard}
                  onNavigateToRisk={handleNavigateToRisk}
                  onNavigateToEmergency={handleNavigateToEmergency}
                  onHazardUpdated={handleHazardUpdated}
                  onRefreshHazards={() => loadHazards()}
                />
              </div>
            </div>
          ) : activeTab === 'map' ? (
            <div className="space-y-4">
              <header>
                <h1 className="ui-page-title flex items-center gap-2">
                  <MapPin className="h-7 w-7 shrink-0 text-blue-600" aria-hidden="true" />
                  <span>Road Safety Map</span>
                </h1>
                <p className="ui-secondary mt-1">
                  Explore reported hazards and nearby road-safety information.
                </p>
              </header>

              <section className="ui-card space-y-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h2 className="ui-card-title">Map controls</h2>
                    <p className="ui-secondary mt-1">
                      Selected point: <span className="font-mono text-slate-700">{selectedCoord.lat.toFixed(5)}, {selectedCoord.lon.toFixed(5)}</span>
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <StatusBadge status={`${hazards.length} markers loaded`} variant="info" />
                    <button
                      type="button"
                      onClick={() => loadHazards()}
                      disabled={loadingHazards}
                      className="ui-button ui-button-outline"
                    >
                      <RefreshCw className={`h-4 w-4 ${loadingHazards ? 'animate-spin' : ''}`} aria-hidden="true" />
                      <span>{loadingHazards ? 'Refreshing hazards' : 'Refresh hazards'}</span>
                    </button>
                  </div>
                </div>

                {loadingHazards && (
                  <div className="ui-state ui-state-loading flex items-center gap-3" role="status">
                    <span className="h-4 w-4 animate-spin rounded-full border-2 border-blue-600/30 border-t-blue-600" />
                    <span>Loading reported hazard markers…</span>
                  </div>
                )}
                {hazardsError && (
                  <div role="alert" className="ui-state ui-state-error">
                    <p className="font-semibold">Hazard markers could not be refreshed.</p>
                    <p className="mt-1">{hazardsError}</p>
                  </div>
                )}
                {!loadingHazards && !hazardsError && hazards.length === 0 && (
                  <div className="ui-state ui-state-empty">
                    No hazard markers were returned. The map is still available for selecting a location.
                  </div>
                )}
              </section>

              <MapContainer
                initialLat={selectedCoord.lat}
                initialLon={selectedCoord.lon}
                onLocationSelect={(lat, lon) => setSelectedCoord({ lat, lon })}
                hazards={hazards}
                focusHazard={focusHazard}
                onNavigateToRisk={handleNavigateToRisk}
                onNavigateToEmergency={handleNavigateToEmergency}
              />
            </div>
          ) : activeTab === 'risk' ? (
            <AccidentRiskView
              initialLat={selectedCoord.lat}
              initialLon={selectedCoord.lon}
              initialVehicleScore={vehicleScore}
              onNavigateToEmergency={handleNavigateToEmergency}
              onNavigateToMap={handleNavigateToMap}
            />
          ) : activeTab === 'emergency' ? (
            <EmergencySupportView
              initialLat={selectedCoord.lat}
              initialLon={selectedCoord.lon}
              onNavigateToRisk={handleNavigateToRisk}
              onNavigateToMap={handleNavigateToMap}
            />
          ) : activeTab === 'settings' ? (
            <SettingsView
              currentUser={currentUser}
              health={health}
              healthError={healthError}
              loadingHealth={loadingHealth}
              onRefreshHealth={checkHealth}
              onOpenAuthModal={() => setAuthModalOpen(true)}
              onLogout={handleLogout}
            />
          ) : (
            /* Home / Dashboard Overview */
            <HomeView
              onNavigate={setActiveTab}
              health={health}
              loadingHealth={loadingHealth}
              onRefreshHealth={checkHealth}
              hazards={hazards}
              hazardsError={hazardsError}
              selectedCoord={selectedCoord}
              onLocationSelect={(lat, lon) => setSelectedCoord({ lat, lon })}
              onNavigateToRisk={handleNavigateToRisk}
              onNavigateToEmergency={handleNavigateToEmergency}
              isAuthority={currentUser?.role === 'authority'}
            />
          )}
        </main>
      </div>

      {/* Authentication Dialog */}
      <AuthModal
        isOpen={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onAuthSuccess={handleAuthSuccess}
      />
    </div>
  );
};

export default App;
