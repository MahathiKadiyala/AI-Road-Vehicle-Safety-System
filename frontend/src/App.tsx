import React, { useState, useEffect, useCallback, useRef } from 'react';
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
import { RoutePlanner } from './components/map/RoutePlanner';
import { HazardReportForm } from './components/hazards/HazardReportForm';
import { HazardReportList } from './components/hazards/HazardReportList';
import { DamageDetectionView } from './components/damage/DamageDetectionView';
import { VehicleAssessmentView } from './components/vehicle/VehicleAssessmentView';
import { AccidentRiskView } from './components/risk/AccidentRiskView';
import { EmergencySupportView } from './components/emergency/EmergencySupportView';
import { AuthorityDashboardView } from './components/authority/AuthorityDashboardView';
import { SettingsView } from './components/settings/SettingsView';
import { defaultPlace, placeAt } from './locations';
import {
  Plus,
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
  const [selectedCoord, setSelectedCoord] = useState<{ lat: number; lon: number }>(defaultPlace);
  const [areaKey, setAreaKey] = useState(0);
  const [showReports, setShowReports] = useState(false);
  const [severity, setSeverity] = useState('');
  const [kind, setKind] = useState('');
  const zoom = placeAt(selectedCoord.lat, selectedCoord.lon)?.zoom ?? 13;

  useEffect(() => {
    window.scrollTo(0, 0);
    if (activeTab !== 'hazards') setShowReports(false);
    if (activeTab !== 'map') setFocusHazard(null);
  }, [activeTab]);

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

  const personalScope = !!currentUser && activeTab === 'hazards' && showReports && myReportsOnly;
  const hazardRequest = useRef(0);
  const loadHazards = useCallback(async () => {
    const request = ++hazardRequest.current;
    setLoadingHazards(true);
    setHazardsError(null);
    try {
      const data = await fetchHazardReports({ limit: 100, my_reports: personalScope });
      if (request === hazardRequest.current) setHazards(data);
    } catch (err) {
      if (request === hazardRequest.current) setHazardsError(getApiErrorMessage(err));
    } finally {
      if (request === hazardRequest.current) setLoadingHazards(false);
    }
  }, [personalScope]);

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

    const healthInterval = setInterval(() => {
      if (!document.hidden) checkHealth();
    }, 30000);
    return () => {
      clearInterval(healthInterval);
    };
  }, [checkHealth]);

  useEffect(() => {
    setHazards([]);
    const refresh = () => { if (!document.hidden) loadHazards(); };
    refresh();
    document.addEventListener('visibilitychange', refresh);
    const hazardInterval = setInterval(refresh, 15000);
    return () => {
      hazardRequest.current++;
      clearInterval(hazardInterval);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [loadHazards, currentUser?.id]);

  const handleAuthSuccess = (user: UserProfile) => {
    setCurrentUser(user);
    setAuthError(null);
    setMyReportsOnly(false);
  };

  const handleLogout = () => {
    logoutUser();
    hazardRequest.current++;
    setHazards([]);
    setMyReportsOnly(false);
    setVehicleScore(null);
    setHazardPrefill(null);
    if (activeTab === 'authority') setActiveTab('home');
    setCurrentUser(null);
    setAuthError(null);
  };

  const handleSelectHazard = useCallback((hazard: Hazard) => {
    setKind(''); setSeverity('');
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
    setShowReports(false);
  };

  const handleHazardUpdated = (updated: Hazard) => {
    setHazards((prev) => prev.map((h) => (h.id === updated.id ? updated : h)));
  };

  return (
    <div className="min-h-screen flex bg-[var(--ui-canvas)] text-slate-900 antialiased font-sans">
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
      <div className="flex-1 flex flex-col min-w-0">
        <Header
          onToggleMobileMenu={() => setMobileOpen(!mobileOpen)}
          point={selectedCoord}
          emergency={activeTab === 'emergency'}
          onEmergency={() => setActiveTab('emergency')}
          onPlace={p => {
            setFocusHazard(null);
            setSelectedCoord(p);
            setAreaKey(k => k + 1);
          }}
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
          {activeTab === 'routes' ? (
            <><h1 className="ui-page-title">Plan a route</h1>
            <RoutePlanner key={areaKey} start={[selectedCoord.lat, selectedCoord.lon]} /></>
          ) : activeTab === 'authority' ? (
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
              <h1 className="ui-page-title">Hazard reports</h1>
              <div className="flex gap-6 border-b border-stone-300">
                {['New report', 'Reported hazards'].map((label,i) =>
                  <button key={label} className="report-tab" aria-pressed={showReports === !!i}
                    onClick={() => setShowReports(!!i)}>{label}</button>)}
              </div>
              <div className={showReports ? 'hidden' : 'grid gap-5 lg:grid-cols-2 items-start'}>
                <HazardReportForm
                  selectedLat={selectedCoord.lat}
                  selectedLon={selectedCoord.lon}
                  onReportCreated={loadHazards}
                  onRequestLocation={() => document.getElementById('report-map')?.scrollIntoView({block:'center'})}
                  prefill={hazardPrefill}
                />
                {!showReports && <div id="report-map" className="relative z-0 lg:sticky lg:top-24">
                  <MapContainer key={areaKey} initialLat={selectedCoord.lat} initialLon={selectedCoord.lon}
                    initialZoom={zoom} onLocationSelect={(lat,lon) => setSelectedCoord({lat,lon})}/>
                </div>}
              </div>
              <div hidden={!showReports}>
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
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h1 className="ui-page-title">Hazard map</h1>
                <button className="ui-button ui-button-primary" onClick={() => setActiveTab('hazards')}><Plus size={18}/>Report hazard</button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select aria-label="Hazard type" value={kind} onChange={e=>setKind(e.target.value)}>
                  <option value="">All types</option>
                  {['pothole','crack','debris','waterlogging','obstacle','other'].map(t=><option key={t} value={t}>{t[0].toUpperCase()+t.slice(1)}</option>)}
                </select>
                <select aria-label="Severity" value={severity} onChange={e=>setSeverity(e.target.value)}>
                  <option value="">Severity</option>
                  {['low','medium','high','critical'].map(t=><option key={t} value={t}>{t[0].toUpperCase()+t.slice(1)}</option>)}
                </select>
                <button className="ui-button ui-button-outline" disabled={loadingHazards} onClick={()=>loadHazards()} aria-label="Refresh hazards"><RefreshCw size={18}/></button>
                <span className="ui-secondary">{selectedCoord.lat.toFixed(5)}, {selectedCoord.lon.toFixed(5)}</span>
              </div>
              {hazardsError && <p role="alert" className="ui-state-error">{hazardsError}</p>}
              <div className="relative z-0">
              <MapContainer key={areaKey} initialZoom={zoom}
                initialLat={selectedCoord.lat}
                initialLon={selectedCoord.lon}
                onLocationSelect={(lat, lon) => setSelectedCoord({ lat, lon })}
                hazards={hazards.filter(h => (!kind || h.hazard_type === kind) && (!severity || h.severity === severity))}
                focusHazard={focusHazard}
                onNavigateToRisk={handleNavigateToRisk}
                onNavigateToEmergency={handleNavigateToEmergency}
              />
            </div>
            </div>
          ) : activeTab === 'risk' ? (
            <AccidentRiskView key={areaKey}
              initialLat={selectedCoord.lat}
              initialLon={selectedCoord.lon}
              initialVehicleScore={vehicleScore}
              onNavigateToEmergency={handleNavigateToEmergency}
              onNavigateToMap={handleNavigateToMap}
            />
          ) : activeTab === 'emergency' ? (
            <EmergencySupportView key={areaKey}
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
            <HomeView key={areaKey}
              onNavigate={setActiveTab}
              hazards={hazards}
              hazardsError={hazardsError}
              selectedCoord={selectedCoord}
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
