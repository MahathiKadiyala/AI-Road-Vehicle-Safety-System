import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Car,
  Shield,
  AlertTriangle,
  Info,
  Calendar,
  ChevronRight,
  BookOpen,
  Sliders,
  FileText,
  History,
  RefreshCw,
  Eye,
} from 'lucide-react';
import {
  VehicleAssessmentResult,
  VehicleStandardsResponse,
} from '../../types';
import {
  assessVehicle,
  fetchVehicleStandards,
  fetchVehicleAssessments,
  getApiErrorMessage,
} from '../../services/api';
import { StatusBadge } from '../common/StatusBadge';

interface VehicleAssessmentViewProps {
  onApplyToRisk?: (score: number) => void;
}

export const VehicleAssessmentView: React.FC<VehicleAssessmentViewProps> = ({ onApplyToRisk }) => {
  // Vehicle identification inputs
  const [vehicleMake, setVehicleMake] = useState<string>('');
  const [vehicleModel, setVehicleModel] = useState<string>('');
  const [odometerKm, setOdometerKm] = useState<number | ''>('');

  // Form input state
  const [vehicleCategory, setVehicleCategory] = useState<string>('');
  const [vehicleAge, setVehicleAge] = useState<number | ''>('');
  const [serviceRecordsCount, setServiceRecordsCount] = useState<number | ''>('');
  const [pastAccidentsCount, setPastAccidentsCount] = useState<number | ''>('');

  // Physical wear inputs remain unknown until the user supplies measurements.
  const [tyreTreadMm, setTyreTreadMm] = useState<number | null>(null);
  const [brakePadMm, setBrakePadMm] = useState<number | null>(null);
  const [showAdvancedWear, setShowAdvancedWear] = useState<boolean>(true);

  // Document status
  const [pucValid, setPucValid] = useState<boolean | null>(null);
  const [insuranceValid, setInsuranceValid] = useState<boolean | null>(null);
  const [fitnessValid, setFitnessValid] = useState<boolean | null>(null);

  // Disclaimer acknowledgement
  const [disclaimerAck, setDisclaimerAck] = useState<boolean>(false);

  // Assessment result & API state
  const [loading, setLoading] = useState<boolean>(false);
  const [inspection, setInspection] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<VehicleAssessmentResult | null>(null);

  // Standards registry drawer
  const [standards, setStandards] = useState<VehicleStandardsResponse | null>(null);
  const [standardsError, setStandardsError] = useState<string | null>(null);
  const [showStandardsModal, setShowStandardsModal] = useState<boolean>(false);

  // Assessment history state
  const [history, setHistory] = useState<VehicleAssessmentResult[]>([]);
  const [loadingHistory, setLoadingHistory] = useState<boolean>(true);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [historyTotal, setHistoryTotal] = useState<number>(0);
  const [historyRiskFilter, setHistoryRiskFilter] = useState<string>('');
  const submissionLock = useRef(false);

  const loadHistory = useCallback(async () => {
    setLoadingHistory(true);
    setHistoryError(null);
    try {
      const data = await fetchVehicleAssessments({
        limit: 10,
        risk_tier: historyRiskFilter || undefined,
      });
      setHistory(data.items);
      setHistoryTotal(data.total);
    } catch (err) {
      setHistoryError(getApiErrorMessage(err));
    } finally {
      setLoadingHistory(false);
    }
  }, [historyRiskFilter]);

  // Load reference standards and saved assessments; never create a sample assessment.
  useEffect(() => {
    let isMounted = true;
    async function init() {
      try {
        const std = await fetchVehicleStandards();
        if (isMounted) setStandards(std);
      } catch (err) {
        if (isMounted) setStandardsError(getApiErrorMessage(err));
      }

      if (isMounted) await loadHistory();
    }

    init();
    return () => {
      isMounted = false;
    };
  }, [loadHistory]);

  const handleAssess = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (submissionLock.current || loading) return;
    setErrorMsg(null);

    // Validate inputs
    if (!vehicleMake.trim()) {
      setErrorMsg('Please enter the vehicle make / manufacturer.');
      return;
    }
    if (!vehicleModel.trim()) {
      setErrorMsg('Please enter the vehicle model.');
      return;
    }
    if (odometerKm === '' || !Number.isFinite(odometerKm) || odometerKm < 0) {
      setErrorMsg('Odometer mileage must be a valid non-negative number.');
      return;
    }
    if (vehicleAge === '' || !Number.isInteger(vehicleAge) || vehicleAge < 0 || vehicleAge > 40) {
      setErrorMsg('Vehicle age must be between 0 and 40 years.');
      return;
    }
    if (!vehicleCategory) {
      setErrorMsg('Please select a vehicle category.');
      return;
    }
    if (
      serviceRecordsCount === '' ||
      !Number.isInteger(serviceRecordsCount) ||
      serviceRecordsCount < 0
    ) {
      setErrorMsg('Enter a valid non-negative service-record count.');
      return;
    }
    if (
      pastAccidentsCount === '' ||
      !Number.isInteger(pastAccidentsCount) ||
      pastAccidentsCount < 0
    ) {
      setErrorMsg('Enter a valid non-negative accident count.');
      return;
    }
    if (!inspection) {
      setInspection(true);
      window.scrollTo(0,0);
      return;
    }
    if (!disclaimerAck) {
      setErrorMsg('Mandatory Disclaimer: Please acknowledge that this assessment is a preliminary estimate and not an official inspection.');
      return;
    }

    submissionLock.current = true;
    setLoading(true);
    try {
      const calculatedYear = Math.max(1980, new Date().getFullYear() - Number(vehicleAge));
      const res = await assessVehicle({
        make: vehicleMake.trim(),
        model: vehicleModel.trim(),
        year: calculatedYear,
        odometer_km: odometerKm,
        vehicle_category: vehicleCategory,
        tyre_tread_depth_mm: tyreTreadMm,
        brake_pad_thickness_mm: brakePadMm,
        service_records_count: serviceRecordsCount,
        past_accidents_count: pastAccidentsCount,
        puc_valid: pucValid,
        insurance_valid: insuranceValid,
        fitness_certificate_valid: fitnessValid,
        disclaimer_acknowledged: disclaimerAck,
      });
      setResult(res);
      // Refresh assessment history to include the new submission
      loadHistory();
    } catch (err) {
      setErrorMsg(getApiErrorMessage(err));
    } finally {
      submissionLock.current = false;
      setLoading(false);
    }
  };

  const handleSelectHistoryItem = (item: VehicleAssessmentResult) => {
    setResult(item);
    setVehicleMake(item.make);
    setVehicleModel(item.model);
    const currentYr = new Date().getFullYear();
    if (item.year) {
      setVehicleAge(Math.max(0, currentYr - item.year));
    }
    setOdometerKm(item.odometer_km);
    setServiceRecordsCount(item.service_records_count);
    setPastAccidentsCount(item.past_accidents_count);
    if (item.vehicle_category) {
      setVehicleCategory(item.vehicle_category);
    }
    setTyreTreadMm(item.tyre_tread_depth_mm ?? null);
    setBrakePadMm(item.brake_pad_thickness_mm ?? null);
    setPucValid(item.puc_valid ?? null);
    setInsuranceValid(item.insurance_valid ?? null);
    setFitnessValid(item.fitness_certificate_valid ?? null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Helper values for display
  const score = result ? Math.round(result.preliminary_score) : 0;
  const statutoryCount = result?.statutory_violations?.length ?? 0;
  const advisoryCount = result?.advisory_warnings?.length ?? 0;
  const unverifiedCount = result?.missing_unverified_attributes?.length ?? 0;

  // SVG Gauge Calculations
  const radius = 38;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference - (score / 100) * circumference;

  return (
    <div className="space-y-6">
      <h1 className="ui-page-title flex items-center gap-3"><Car/>Vehicle check</h1>
      <ol className="steps">
        {['Vehicle details','Safety inspection','Results'].map((step,i) =>
          <li key={step} aria-current={(result ? 2 : inspection ? 1 : 0) === i ? 'step' : undefined}>
            <span>{i+1}</span>{step}
          </li>)}
      </ol>
      <div className="space-y-5">
        <div className="ui-card space-y-5">
          <form onSubmit={handleAssess} className="space-y-4">
            <fieldset disabled={inspection} hidden={inspection} className="space-y-4 min-w-0">
            {/* Make & Model Inputs */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="veh-make" className="ui-label">
                  Vehicle Make <span className="text-rose-500">*</span>
                </label>
                <input
                  id="veh-make"
                  type="text"
                  value={vehicleMake}
                  onChange={(e) => setVehicleMake(e.target.value)}
                  placeholder="e.g. Maruti Suzuki, Tata"
                  className="ui-control"
                  required
                />
              </div>

              <div>
                <label htmlFor="veh-model" className="ui-label">
                  Vehicle Model <span className="text-rose-500">*</span>
                </label>
                <input
                  id="veh-model"
                  type="text"
                  value={vehicleModel}
                  onChange={(e) => setVehicleModel(e.target.value)}
                  placeholder="e.g. Swift VXi, Nexon"
                  className="ui-control"
                  required
                />
              </div>
            </div>

            {/* Row 2: Category & Age */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="veh-category" className="ui-label">
                  Vehicle Category <span className="text-rose-500">*</span>
                </label>
                <select
                  id="veh-category"
                  value={vehicleCategory}
                  onChange={(e) => setVehicleCategory(e.target.value)}
                  className="ui-control"
                  required
                >
                  <option value="">Select vehicle category</option>
                  <option value="M1_passenger_car">Passenger Car (M1)</option>
                  <option value="L_two_three_wheeler">Two/Three-Wheeler (L)</option>
                  <option value="commercial_transport">Commercial Transport</option>
                </select>
              </div>

              <div>
                <label htmlFor="veh-age" className="ui-label">
                  Vehicle Age (years) <span className="text-rose-500">*</span>
                </label>
                <input
                  id="veh-age"
                  type="number"
                  min="0"
                  max="40"
                  value={vehicleAge}
                  onChange={(e) => setVehicleAge(e.target.value === '' ? '' : Number(e.target.value))}
                  className="ui-control font-mono"
                  required
                />
                <p className="ui-secondary mt-1">Vehicles over 15 years old receive the existing age-related warning.</p>
              </div>
            </div>

            {/* User-reported maintenance and incident history */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="veh-service-records" className="ui-label">
                  Service Records <span className="text-rose-500">*</span>
                </label>
                <input
                  id="veh-service-records"
                  type="number"
                  min="0"
                  step="1"
                  value={serviceRecordsCount}
                  onChange={(e) => setServiceRecordsCount(e.target.value === '' ? '' : Number(e.target.value))}
                  placeholder="Enter a count"
                  className="ui-control font-mono"
                  required
                />
              </div>

              <div>
                <label htmlFor="veh-accidents" className="ui-label">
                  Past Accidents <span className="text-rose-500">*</span>
                </label>
                <input
                  id="veh-accidents"
                  type="number"
                  min="0"
                  step="1"
                  value={pastAccidentsCount}
                  onChange={(e) => setPastAccidentsCount(e.target.value === '' ? '' : Number(e.target.value))}
                  placeholder="Enter a count"
                  className="ui-control font-mono"
                  required
                />
              </div>
            </div>

            {/* Odometer Mileage */}
            <div>
              <label htmlFor="veh-odometer" className="ui-label">
                Odometer Mileage (km) <span className="text-rose-500">*</span>
              </label>
              <input
                id="veh-odometer"
                type="number"
                min="0"
                max="1000000"
                value={odometerKm}
                onChange={(e) => setOdometerKm(e.target.value === '' ? '' : Number(e.target.value))}
                placeholder="Enter odometer reading"
                className="ui-control font-mono"
                required
              />
            </div>

            <button className="ui-button ui-button-primary" type="submit">Continue</button>
            </fieldset>
            {inspection && <section className="space-y-3">
              <button type="button" disabled={loading} className="ui-button ui-button-outline"
                onClick={()=>{setInspection(false);setErrorMsg(null);setResult(null);}}>Back to vehicle details</button>
              <div>
                <h3 className="ui-card-title">Safety inspection</h3>
                <p className="ui-secondary mt-1">Enter measured values when available. Document statuses are self-reported and are not independently verified.</p>
              </div>

            {/* Key Document Status Section */}
            <div>
              <p className="ui-label">Document status</p>
              <div className="grid grid-cols-3 gap-2.5">
                {/* PUC Certificate */}
                <button
                  type="button"
                  aria-label={`Set PUC certificate status: ${pucValid === null ? 'not provided' : pucValid ? 'reported valid' : 'reported expired'}`}
                  onClick={() => setPucValid(pucValid === null ? true : pucValid ? false : null)}
                  className="min-h-12 p-3 bg-white border border-slate-200 rounded-xl text-left space-y-1 hover:border-blue-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 cursor-pointer"
                >
                  <span className="text-sm font-semibold text-slate-700 block truncate">
                    PUC Certificate
                  </span>
                  <div className="flex items-center gap-1.5">
                    <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${pucValid === null ? 'bg-slate-300' : pucValid ? 'bg-emerald-500' : 'bg-rose-500'}`} />
                    <span className="text-sm font-bold text-slate-800">
                      {pucValid === null ? 'Not provided' : pucValid ? 'Reported valid' : 'Reported expired'}
                    </span>
                  </div>
                  <span className="text-xs text-slate-500 block">
                    {pucValid === null ? 'Click to report status' : 'Self-reported · Not verified'}
                  </span>
                </button>

                {/* Insurance */}
                <button
                  type="button"
                  aria-label={`Set insurance status: ${insuranceValid === null ? 'not provided' : insuranceValid ? 'reported valid' : 'reported expired'}`}
                  onClick={() => setInsuranceValid(insuranceValid === null ? true : insuranceValid ? false : null)}
                  className="min-h-12 p-3 bg-white border border-slate-200 rounded-xl text-left space-y-1 hover:border-blue-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 cursor-pointer"
                >
                  <span className="text-sm font-semibold text-slate-700 block truncate">
                    Insurance
                  </span>
                  <div className="flex items-center gap-1.5">
                    <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${insuranceValid === null ? 'bg-slate-300' : insuranceValid ? 'bg-emerald-500' : 'bg-rose-500'}`} />
                    <span className="text-sm font-bold text-slate-800">
                      {insuranceValid === null ? 'Not provided' : insuranceValid ? 'Reported valid' : 'Reported expired'}
                    </span>
                  </div>
                  <span className="text-xs text-slate-500 block">
                    {insuranceValid === null ? 'Click to report status' : 'Self-reported · Not verified'}
                  </span>
                </button>

                {/* Fitness Certificate */}
                <button
                  type="button"
                  aria-label={`Set fitness certificate status: ${fitnessValid === null ? 'not provided' : fitnessValid ? 'reported valid' : 'reported expired'}`}
                  onClick={() => setFitnessValid(fitnessValid === true ? false : fitnessValid === false ? null : true)}
                  className="min-h-12 p-3 bg-white border border-slate-200 rounded-xl text-left space-y-1 hover:border-blue-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 cursor-pointer"
                >
                  <span className="text-sm font-semibold text-slate-700 block truncate">
                    Fitness Certificate
                  </span>
                  <div className="flex items-center gap-1.5">
                    <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${fitnessValid === true ? 'bg-emerald-500' : fitnessValid === false ? 'bg-rose-500' : 'bg-slate-300'}`} />
                    <span className="text-sm font-bold text-slate-600">
                      {fitnessValid === true ? 'Reported valid' : fitnessValid === false ? 'Reported expired' : 'Not provided'}
                    </span>
                  </div>
                  <span className="text-xs text-slate-500 block">
                    {fitnessValid === null ? 'Click to report status' : 'Self-reported · Not verified'}
                  </span>
                </button>
              </div>
            </div>

            {/* Optional Measured Wear Inputs Toggle */}
            <div>
              <button
                type="button"
                onClick={() => setShowAdvancedWear(!showAdvancedWear)}
                className="ui-button ui-button-outline"
              >
                <Sliders className="w-4 h-4" />
                <span>{showAdvancedWear ? 'Hide measured wear fields' : 'Show measured wear fields'}</span>
              </button>

              {showAdvancedWear && (
                <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
                  <div>
                    <label htmlFor="veh-tyre-tread" className="ui-label">
                      Tyre tread depth (mm)
                    </label>
                    <div className="mb-1 flex justify-end">
                      <span className="font-mono font-bold text-blue-700">
                        {tyreTreadMm === null ? 'Not measured' : `${tyreTreadMm.toFixed(1)} mm`}
                      </span>
                    </div>
                    <input
                      id="veh-tyre-tread"
                      type="number"
                      min="0"
                      max="20"
                      step="0.1"
                      value={tyreTreadMm ?? ''}
                      onChange={(e) => setTyreTreadMm(e.target.value === '' ? null : Number(e.target.value))}
                      placeholder="Leave blank if unknown"
                      className="ui-control"
                    />
                    <p className="ui-secondary mt-1">Leave blank if unknown. Reference: 1.6 mm for passenger cars; category-specific standards may differ.</p>
                  </div>

                  <div>
                    <label htmlFor="veh-brake-thickness" className="ui-label">
                      Brake lining thickness (mm)
                    </label>
                    <div className="mb-1 flex justify-end">
                      <span className="font-mono font-bold text-blue-700">
                        {brakePadMm === null ? 'Not measured' : `${brakePadMm.toFixed(1)} mm`}
                      </span>
                    </div>
                    <input
                      id="veh-brake-thickness"
                      type="number"
                      min="0"
                      max="25"
                      step="0.1"
                      value={brakePadMm ?? ''}
                      onChange={(e) => setBrakePadMm(e.target.value === '' ? null : Number(e.target.value))}
                      placeholder="Leave blank if unknown"
                      className="ui-control"
                    />
                    <p className="ui-secondary mt-1">Below 2 mm is critical; below 3 mm indicates a replacement recommendation.</p>
                  </div>
                </div>
              )}
            </div>

            {/* Error Message */}
            {errorMsg && (
              <div role="alert" className="ui-state ui-state-error flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            {/* Disclaimer Checkbox */}
            <label className="flex items-start gap-2.5 cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={disclaimerAck}
                onChange={(e) => setDisclaimerAck(e.target.checked)}
                className="mt-1 w-4 h-4 rounded text-blue-600 border-slate-300 focus:ring-blue-500"
              />
              <span className="ui-secondary">
                I acknowledge that this assessment is a preliminary, rule-based analysis based on my provided information and not an official inspection or certification.
              </span>
            </label>

            {/* Assess Vehicle Primary Button */}
            <button
              type="submit"
              disabled={loading}
              aria-busy={loading}
              className="ui-button ui-button-primary w-full"
            >
              {loading ? (
                <>
                  <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  <span>Evaluating Vehicle...</span>
                </>
              ) : (
                <>
                  <Shield className="w-5 h-5" />
                  <span>Assess Vehicle Safety</span>
                </>
              )}
            </button>
            </section>}
            {!inspection && errorMsg && <p role="alert" className="ui-state ui-state-error">{errorMsg}</p>}
          </form>

          {/* Standards & Guidelines Accordion Toggle */}
          <div className="pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setShowStandardsModal(!showStandardsModal)}
              className="w-full flex items-center justify-between text-xs sm:text-sm font-semibold text-slate-700 hover:text-blue-600 py-2 transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-2">
                <BookOpen className="w-4 h-4 text-slate-400" />
                <span>Standards & Guidelines</span>
              </div>
              <ChevronRight className={`w-4 h-4 text-slate-400 transition-transform ${showStandardsModal ? 'rotate-90' : ''}`} />
            </button>

            {showStandardsModal && standardsError && (
              <div role="alert" className="mt-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-800">
                <p className="font-semibold">Vehicle standards could not be loaded.</p>
                <p className="mt-1">{standardsError}</p>
              </div>
            )}

            {showStandardsModal && standards && (
              <div className="mt-2.5 rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2.5 text-sm text-slate-700">
                <p className="font-semibold text-slate-900">
                  Safety reference guidance
                </p>
                <ul className="space-y-2 list-disc pl-4">
                  <li><strong className="text-slate-700">CMVR Rule 95(3)(iv):</strong> Min tyre depth 1.6 mm (M1 cars) / 0.8 mm (2W/3W).</li>
                  <li><strong className="text-slate-700">AIS-061:</strong> Below 2 mm is critical; below 3 mm indicates a replacement recommendation.</li>
                  <li><strong className="text-slate-700">CMVR Rule 115(7):</strong> Mandatory Pollution Under Control (PUC) certificate.</li>
                  <li><strong className="text-slate-700">MVA 1988 Sec 146:</strong> Mandatory Third-Party Motor Insurance.</li>
                  <li><strong className="text-slate-700">CMVR Rule 62:</strong> Mandatory fitness certificate for transport/commercial vehicles.</li>
                </ul>
                <div className="ui-secondary border-t border-slate-200 pt-2">
                  Registry version: {standards.version}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right Column: Assessment Result Card */}
        <div hidden={!result} id="assessment-result-panel" className="2xl:col-span-7 ui-card space-y-5">
          {result ? (
            <>
          {/* Header Row */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-4">
            <h2 className="ui-section-title flex items-center gap-2">
              <Shield className="w-5 h-5 text-blue-600" />
              <span>3. Assessment result</span>
            </h2>
            <div className="flex flex-wrap items-center gap-3 text-sm text-slate-500">
              <span>Assessment ID: {result.id.slice(0, 13)}</span>
              <span className="hidden sm:inline">|</span>
              <span className="flex items-center gap-1">
                <Calendar className="w-3.5 h-3.5" />
                <span>{new Date(result.created_at).toLocaleDateString('en-GB', {
                  day: '2-digit',
                  month: 'short',
                  year: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                })}</span>
              </span>
            </div>
          </div>

          {/* Metric Overview Row (Gauge + Tier + Counters) */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-center">
            {/* SVG Circular Score Gauge */}
            <div className="md:col-span-3 flex flex-col items-center justify-center rounded-xl bg-slate-50 p-4">
              <div className="relative w-28 h-28 flex items-center justify-center">
                <svg className="w-full h-full transform -rotate-90" viewBox="0 0 90 90">
                  <circle
                    cx="45"
                    cy="45"
                    r={radius}
                    stroke="currentColor"
                    strokeWidth="8"
                    className="text-slate-100"
                    fill="transparent"
                  />
                  <circle
                    cx="45"
                    cy="45"
                    r={radius}
                    stroke="currentColor"
                    strokeWidth="8"
                    strokeDasharray={circumference}
                    strokeDashoffset={strokeDashoffset}
                    strokeLinecap="round"
                    className={`transition-all duration-700 ease-out ${
                      score >= 80 ? 'text-emerald-500' : score >= 60 ? 'text-blue-500' : score >= 40 ? 'text-amber-500' : 'text-rose-500'
                    }`}
                    fill="transparent"
                  />
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                  <span className="text-2xl font-black text-slate-900 tracking-tight leading-none font-mono">
                    {result.preliminary_score.toFixed(1)}
                  </span>
                  <span className="text-xs text-slate-500 uppercase font-semibold mt-0.5">
                    / 100
                  </span>
                </div>
              </div>
              <span className="text-sm font-semibold text-slate-700 mt-1">Preliminary score</span>
            </div>

            {/* Risk Tier Badge & Description */}
            <div className="md:col-span-4 space-y-2 py-2 md:px-4 text-center md:text-left">
              <StatusBadge
                status={`${result.risk_tier} risk`}
                variant={result.risk_tier === 'Low' ? 'success' : result.risk_tier === 'Moderate' ? 'info' : result.risk_tier === 'High' ? 'warning' : 'danger'}
              />
              <p className="ui-body">
                {result.make} {result.model} ({result.year})
              </p>
            </div>

            {/* Violation / Advisory Counts */}
            <div className="md:col-span-5 grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="flex items-center justify-between gap-2 text-sm">
                <span className="font-mono font-bold text-rose-700">{statutoryCount}</span>
                <span className="ui-secondary">Statutory violations</span>
              </div>
              <div className="flex items-center justify-between gap-2 text-sm">
                <span className="font-mono font-bold text-amber-700">{advisoryCount}</span>
                <span className="ui-secondary">Advisories</span>
              </div>
              <div className="flex items-center justify-between gap-2 text-sm">
                <span className="font-mono font-bold text-slate-700">{unverifiedCount}</span>
                <span className="ui-secondary">Unverified items</span>
              </div>
            </div>
          </div>

          {/* Key Findings Section */}
          <div className="space-y-3 pt-1">
            <h3 className="ui-card-title flex items-center gap-2">
              <FileText className="w-4 h-4 text-blue-600" />
              <span>Key Findings</span>
            </h3>

            {result.critical_warnings.length > 0 && (
              <div className="ui-state ui-state-error space-y-2">
                <p className="font-semibold">Critical warnings</p>
                <ul className="list-disc space-y-1 pl-5">
                  {result.critical_warnings.map((warning, idx) => <li key={`critical-${idx}`}>{warning}</li>)}
                </ul>
              </div>
            )}

            {/* Statutory Violations */}
            {result.statutory_violations.length > 0 && (
              result.statutory_violations.map((violation, idx) => (
                <div key={`viol-${idx}`} className="ui-state ui-state-error flex items-start gap-2.5">
                  <div className="flex items-center gap-2.5">
                    <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0" />
                    <span>{violation}</span>
                  </div>
                </div>
              ))
            )}

            {/* Advisory Warnings */}
            {result.advisory_warnings.length > 0 && (
              result.advisory_warnings.map((advisory, idx) => (
                <div key={`adv-${idx}`} className="ui-state ui-state-loading flex items-start gap-2.5">
                  <div className="flex items-center gap-2.5">
                    <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
                    <span>{advisory}</span>
                  </div>
                </div>
              ))
            )}

            {result.statutory_violations.length === 0 && (
              <div className="ui-state flex items-start gap-2.5">
                <div className="flex items-center gap-2.5">
                  <Info className="w-4 h-4 text-slate-500 shrink-0" />
                  <span>No statutory violations were returned. This is not a certification; unreported items remain unverified.</span>
                </div>
              </div>
            )}
          </div>

          {(result.missing_unverified_attributes.length > 0 || result.data_completeness || result.document_verification_source) && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {result.missing_unverified_attributes.length > 0 && (
                <div className="ui-state ui-state-loading md:col-span-2">
                  <p className="font-semibold">Unverified or missing information</p>
                  <ul className="mt-1 list-disc space-y-1 pl-5">
                    {result.missing_unverified_attributes.map((attribute, idx) => <li key={`unverified-${idx}`}>{attribute}</li>)}
                  </ul>
                </div>
              )}
              {result.data_completeness && (
                <div className="ui-state">
                  <p className="ui-secondary">Data completeness</p>
                  <p className="mt-1 font-semibold text-slate-800">{result.data_completeness}</p>
                </div>
              )}
              {result.document_verification_source && (
                <div className="ui-state">
                  <p className="ui-secondary">Document verification source</p>
                  <p className="mt-1 font-semibold text-slate-800">{result.document_verification_source}</p>
                </div>
              )}
            </div>
          )}

          {/* Parameter Audit */}
          <div className="space-y-3 pt-1">
            <h3 className="ui-card-title flex items-center gap-2">
              <Shield className="w-4 h-4 text-blue-600" />
              <span>Inspection findings</span>
            </h3>

            {result.parameter_breakdown.length > 0 ? (
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
                {result.parameter_breakdown.map((item, idx) => (
                  <article key={`${item.parameter}-${idx}`} className="ui-state space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <h4 className="font-semibold text-slate-900">{item.parameter}</h4>
                        <p className="ui-secondary mt-1">
                          Measured: <span className="font-medium text-slate-700">{String(item.measured_value)}</span>
                        </p>
                      </div>
                      <StatusBadge
                        status={item.status}
                        variant={item.status === 'compliant' ? 'success' : item.status === 'warning' ? 'warning' : item.status === 'violation' ? 'danger' : 'neutral'}
                      />
                    </div>
                    {item.finding && <p className="ui-body">{item.finding}</p>}
                    {item.recommendation && (
                      <div className="rounded-lg bg-blue-50 p-3 text-sm text-blue-900">
                        <span className="font-semibold">Recommendation: </span>{item.recommendation}
                      </div>
                    )}
                    <div className="flex flex-wrap justify-between gap-2 border-t border-slate-200 pt-2 text-sm text-slate-600">
                      <span>{item.statutory_reference}</span>
                      <span>{item.is_statutory ? 'Statutory' : 'Advisory'} · Deduction: {item.deduction_applied}</span>
                    </div>
                  </article>
                ))}
              </div>
            ) : (
              <div className="ui-state ui-state-empty">No parameter audit details were returned for this assessment.</div>
            )}
          </div>

          {/* Optional Action: Link vehicle profile to corridor risk */}
          {onApplyToRisk && (
            <button
              type="button"
              onClick={() => onApplyToRisk(score)}
              className="ui-button ui-button-outline w-full"
            >
              <span>Assess Corridor Risk with this Vehicle Profile ({score}/100)</span>
              <ChevronRight className="w-4 h-4 text-blue-600" />
            </button>
          )}

          {/* Important Notice Footer Box */}
          <div className="ui-state ui-state-loading flex items-start gap-3">
            <Info className="w-5 h-5 text-blue-600 shrink-0 mt-0.5" />
            <div className="space-y-0.5 leading-relaxed">
              <span className="font-bold block text-sm">Important Notice</span>
              <p className="ui-body">
                {result.disclaimer_text}
              </p>
              <p className="ui-secondary">
                This preliminary rule-based assessment is not an official inspection, certification, or legal approval.
              </p>
              {result.legal_disclaimer_version && (
                <p className="ui-secondary">Disclaimer version: {result.legal_disclaimer_version}</p>
              )}
            </div>
          </div>
            </>
          ) : (
            <div className="ui-state ui-state-empty flex flex-col items-center justify-center px-6 py-8">
              <div className="w-11 h-11 rounded-xl bg-blue-50 border border-blue-100 flex items-center justify-center mb-3">
                <Shield className="w-7 h-7 text-blue-600" />
              </div>
              <h3 className="ui-card-title">Assessment result</h3>
              <p className="ui-secondary mt-2 max-w-md">
                Submit the inspection details to view the returned assessment. Unknown measurements and document statuses remain unverified.
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Assessment History Section */}
      <div className="ui-card space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="ui-section-title flex items-center gap-2">
              <History className="w-5 h-5 text-blue-600" />
              <span>Assessment History</span>
              <StatusBadge status={historyError ? 'Unavailable' : `${historyTotal} records`} variant={historyError ? 'danger' : 'info'} />
            </h2>
            <p className="ui-secondary mt-1">
              Previously recorded vehicle safety audits and compliance assessments
            </p>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap">
            <select
              value={historyRiskFilter}
              onChange={(e) => setHistoryRiskFilter(e.target.value)}
              className="ui-control w-full sm:w-auto"
            >
              <option value="">All Risk Tiers</option>
              <option value="Low">Low Risk</option>
              <option value="Moderate">Moderate Risk</option>
              <option value="High">High Risk</option>
              <option value="Critical">Critical Risk</option>
            </select>

            <button
              type="button"
              onClick={() => loadHistory()}
              disabled={loadingHistory}
              className="ui-button ui-button-outline"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-slate-500 ${loadingHistory ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {/* History Table or Empty State */}
        {loadingHistory ? (
          <div className="ui-state ui-state-loading flex items-center justify-center gap-2">
            <div className="w-4 h-4 border-2 border-blue-600/30 border-t-blue-600 rounded-full animate-spin" />
            <span>Loading assessment history...</span>
          </div>
        ) : historyError ? (
          <div role="alert" className="ui-state ui-state-error text-center">
            <p className="font-semibold">Assessment history could not be loaded.</p>
            <p className="mt-1">{historyError}</p>
          </div>
        ) : history.length === 0 ? (
          <div className="ui-state ui-state-empty space-y-1">
            <Car className="w-8 h-8 text-slate-400 mx-auto mb-2" />
            <p className="font-semibold text-slate-800">No vehicle assessments recorded yet</p>
            <p className="ui-secondary">
              Submit an evaluation above to record a persistent audit entry in the database.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="ui-table w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-600 font-bold uppercase tracking-wider">
                  <th className="py-3 px-3.5">Assessment Date</th>
                  <th className="py-3 px-3.5">Vehicle</th>
                  <th className="py-3 px-3.5">Odometer</th>
                  <th className="py-3 px-3.5 text-center">Safety Score</th>
                  <th className="py-3 px-3.5">Risk Classification</th>
                  <th className="py-3 px-3.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-slate-700">
                {history.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3 px-3.5 text-sm text-slate-600">
                      {new Date(item.created_at).toLocaleDateString('en-GB', {
                        day: '2-digit',
                        month: 'short',
                        year: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </td>
                    <td className="py-3 px-3.5 font-medium text-slate-900">
                      <span>{item.year} {item.make} {item.model}</span>
                      <span className="ui-secondary block font-normal">
                        {item.vehicle_category?.replace(/_/g, ' ')}
                      </span>
                    </td>
                    <td className="py-3 px-3.5 font-mono text-slate-600">
                      {item.odometer_km.toLocaleString()} km
                    </td>
                    <td className="py-3 px-3.5 text-center font-bold">
                      <span className={`rounded-full border px-2.5 py-1 text-sm font-mono ${
                        item.preliminary_score >= 80
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          : item.preliminary_score >= 60
                          ? 'bg-blue-50 text-blue-700 border border-blue-200'
                          : item.preliminary_score >= 40
                          ? 'bg-amber-50 text-amber-700 border border-amber-200'
                          : 'bg-rose-50 text-rose-700 border border-rose-200'
                      }`}>
                        {item.preliminary_score.toFixed(1)} / 100
                      </span>
                    </td>
                    <td className="py-3 px-3.5">
                      <StatusBadge
                        status={`${item.risk_tier} risk`}
                        variant={item.risk_tier === 'Low' ? 'success' : item.risk_tier === 'Moderate' ? 'info' : item.risk_tier === 'High' ? 'warning' : 'danger'}
                      />
                    </td>
                    <td className="py-3 px-3.5 text-right">
                      <button
                        type="button"
                        onClick={() => handleSelectHistoryItem(item)}
                        className="ui-button ui-button-outline"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>View Result</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

export default VehicleAssessmentView;
