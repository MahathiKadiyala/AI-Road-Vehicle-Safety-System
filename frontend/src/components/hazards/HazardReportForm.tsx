import React, { useState, useRef, useCallback, useEffect } from 'react';
import { HazardType, HazardSeverity } from '../../types';
import { createHazardReport, getApiErrorMessage } from '../../services/api';
import {
  Camera,
  Send,
  X,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  MapPin,
  ImageIcon,
} from 'lucide-react';

interface HazardReportFormProps {
  selectedLat: number;
  selectedLon: number;
  onReportCreated: () => void;
  onRequestLocation: () => void;
  prefill?: {
    title?: string;
    description?: string;
    hazard_type?: HazardType;
    severity?: HazardSeverity;
    imageFile?: File;
  } | null;
}

const HAZARD_TYPES: { value: HazardType; label: string }[] = [
  { value: 'pothole', label: 'Pothole' },
  { value: 'crack', label: 'Crack' },
  { value: 'debris', label: 'Debris' },
  { value: 'waterlogging', label: 'Waterlogging' },
  { value: 'obstacle', label: 'Obstacle' },
  { value: 'other', label: 'Other' },
];

const SEVERITY_LEVELS: { value: HazardSeverity; label: string; color: string }[] = [
  { value: 'low', label: 'Low', color: 'text-emerald-700 border-emerald-300 bg-emerald-50 font-semibold' },
  { value: 'medium', label: 'Medium', color: 'text-amber-800 border-amber-300 bg-amber-50 font-semibold' },
  { value: 'high', label: 'High', color: 'text-orange-800 border-orange-300 bg-orange-50 font-semibold' },
  { value: 'critical', label: 'Critical', color: 'text-rose-700 border-rose-300 bg-rose-50 font-semibold' },
];

export const HazardReportForm: React.FC<HazardReportFormProps> = ({
  selectedLat,
  selectedLon,
  onReportCreated,
  onRequestLocation,
  prefill,
}) => {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [hazardType, setHazardType] = useState<HazardType>('pothole');
  const [severity, setSeverity] = useState<HazardSeverity>('medium');
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const submissionLock = useRef(false);

  useEffect(() => {
    if (!success) return;
    const timeoutId = window.setTimeout(() => setSuccess(false), 4000);
    return () => window.clearTimeout(timeoutId);
  }, [success]);

  // Sync prefilled data if provided (e.g. from AI Road Damage detection)
  React.useEffect(() => {
    if (prefill) {
      if (prefill.title) setTitle(prefill.title);
      if (prefill.description) setDescription(prefill.description);
      if (prefill.hazard_type) setHazardType(prefill.hazard_type);
      if (prefill.severity) setSeverity(prefill.severity);
      if (prefill.imageFile) {
        setImageFile(prefill.imageFile);
        setImagePreview(URL.createObjectURL(prefill.imageFile));
      }
    }
  }, [prefill]);

  const handleImageSelect = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Client-side file type check
    const allowed = ['image/jpeg', 'image/png', 'image/webp'];
    if (!allowed.includes(file.type)) {
      setError('Please select a JPEG, PNG, or WebP image.');
      return;
    }

    // Client-side size check (10 MB)
    if (file.size > 10 * 1024 * 1024) {
      setError('Image must be under 10 MB.');
      return;
    }

    setImageFile(file);
    setError(null);

    // Generate preview
    const reader = new FileReader();
    reader.onloadend = () => {
      setImagePreview(reader.result as string);
    };
    reader.readAsDataURL(file);
  }, []);

  const clearImage = useCallback(() => {
    setImageFile(null);
    setImagePreview(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  }, []);

  const resetForm = useCallback(() => {
    setTitle('');
    setDescription('');
    setHazardType('pothole');
    setSeverity('medium');
    clearImage();
    setError(null);
    setSuccess(false);
  }, [clearImage]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submissionLock.current) return;
    setError(null);
    setSuccess(false);

    // Client-side validation
    if (!title.trim()) {
      setError('Title is required.');
      return;
    }
    if (selectedLat === 0 && selectedLon === 0) {
      setError('Please click the map to select a location for this hazard.');
      return;
    }

    submissionLock.current = true;
    setSubmitting(true);
    try {
      await createHazardReport({
        title: title.trim(),
        description: description.trim() || undefined,
        hazard_type: hazardType,
        severity,
        latitude: selectedLat,
        longitude: selectedLon,
        image: imageFile,
      });
      resetForm();
      setSuccess(true);
      onReportCreated();
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      submissionLock.current = false;
      setSubmitting(false);
    }
  };

  return (
    <section className="ui-card">
      <header className="mb-5 flex items-center gap-3 border-b border-slate-100 pb-4">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-blue-200 bg-blue-50">
          <AlertTriangle className="h-5 w-5 text-blue-700" aria-hidden="true" />
        </div>
        <div>
          <h2 className="ui-card-title">Report a Hazard</h2>
          <p className="ui-secondary mt-1">Fields marked * are required.</p>
        </div>
      </header>

      <form onSubmit={handleSubmit} className="space-y-5" aria-busy={submitting}>
        <section aria-labelledby="hazard-location-label" className="space-y-2">
          <h3 id="hazard-location-label" className="ui-label">
            Location <span className="text-rose-700">*</span>
          </h3>
          <div className="flex flex-col gap-3 sm:flex-row">
            <div className="ui-control flex min-w-0 flex-1 items-center gap-2 bg-slate-50">
              <MapPin className="h-5 w-5 shrink-0 text-blue-600" aria-hidden="true" />
              <span className="min-w-0">
                <span className="block text-sm text-slate-600">Selected map coordinates</span>
                <span className="block break-all font-mono text-base font-semibold text-slate-900">
                  {selectedLat.toFixed(5)}, {selectedLon.toFixed(5)}
                </span>
              </span>
            </div>
            <button
              type="button"
              onClick={onRequestLocation}
              className="ui-button ui-button-outline shrink-0"
            >
              <MapPin className="h-5 w-5 text-blue-600" aria-hidden="true" />
              Choose on map
            </button>
          </div>
          <p className="ui-secondary">
            Choose the map location first. Select a point on the Map page, then return here to complete the report.
          </p>
        </section>

        <div>
          <label htmlFor="hazard-title" className="ui-label">
            Hazard title <span className="text-rose-700">*</span>
          </label>
          <input
            id="hazard-title"
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={150}
            required
            placeholder="For example, deep pothole near the junction"
            className="ui-control"
          />
        </div>

        <fieldset className="space-y-2">
          <legend className="ui-label">
            Hazard type <span className="text-rose-700">*</span>
          </legend>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3" role="group" aria-label="Hazard type">
            {HAZARD_TYPES.map((ht) => (
              <button
                key={ht.value}
                type="button"
                aria-pressed={hazardType === ht.value}
                onClick={() => setHazardType(ht.value)}
                className={`ui-button ui-button-outline w-full justify-center px-2 text-sm ${
                  hazardType === ht.value ? 'border-blue-600 bg-blue-50 text-blue-800' : ''
                }`}
              >
                {ht.label}
              </button>
            ))}
          </div>
        </fieldset>

        <fieldset className="space-y-2">
          <legend className="ui-label">
            Severity <span className="text-rose-700">*</span>
          </legend>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="group" aria-label="Severity">
            {SEVERITY_LEVELS.map((sv) => (
              <button
                key={sv.value}
                type="button"
                aria-pressed={severity === sv.value}
                onClick={() => setSeverity(sv.value)}
                className={`ui-button w-full justify-center border px-2 text-sm ${
                  severity === sv.value
                    ? sv.color
                    : 'border-slate-300 bg-white text-slate-700 hover:border-blue-400 hover:bg-blue-50'
                }`}
              >
                {sv.label}
              </button>
            ))}
          </div>
        </fieldset>

        <div>
          <label htmlFor="hazard-desc" className="ui-label">
            Description <span className="font-normal text-slate-500">(optional)</span>
          </label>
          <textarea
            id="hazard-desc"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={3}
            placeholder="Add nearby landmarks or details that could help locate the hazard."
            className="ui-control ui-textarea"
          />
        </div>

        <div className="space-y-2">
          <label htmlFor="hazard-photo" className="ui-label">
            Photo evidence <span className="font-normal text-slate-500">(optional)</span>
          </label>
          <p className="ui-secondary">JPEG, PNG, or WebP. Maximum file size: 10 MB.</p>

          {imagePreview ? (
            <div className="relative overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
              <img src={imagePreview} alt="Hazard photo preview" className="h-44 w-full object-cover" />
              <button
                type="button"
                onClick={clearImage}
                aria-label="Remove selected photo"
                className="ui-button ui-button-ghost ui-button-icon absolute right-2 top-2 bg-white"
              >
                <X className="h-5 w-5" />
              </button>
              <div className="flex items-center gap-2 border-t border-slate-200 bg-white px-3 py-2 text-sm text-slate-700">
                <ImageIcon className="h-4 w-4 shrink-0 text-blue-600" aria-hidden="true" />
                <span className="min-w-0 break-all">
                  {imageFile?.name} · {((imageFile?.size || 0) / 1024).toFixed(0)} KB
                </span>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="ui-button ui-button-outline min-h-28 w-full flex-col border-dashed py-5"
            >
              <Camera className="h-6 w-6 text-blue-600" aria-hidden="true" />
              <span>Add a photo</span>
            </button>
          )}

          <input
            id="hazard-photo"
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={handleImageSelect}
            className="sr-only"
          />
        </div>

        {error && (
          <div role="alert" aria-live="assertive" className="ui-state ui-state-error flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        {success && (
          <div role="status" aria-live="polite" className="ui-state ui-state-success flex items-center gap-2">
            <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span>Hazard report submitted successfully.</span>
          </div>
        )}

        <button
          type="submit"
          disabled={submitting || !title.trim()}
          className="ui-button ui-button-primary w-full"
        >
          {submitting ? (
            <>
              <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
              <span>Submitting report...</span>
            </>
          ) : (
            <>
              <Send className="h-5 w-5" aria-hidden="true" />
              <span>Submit Hazard Report</span>
            </>
          )}
        </button>

        <p className="ui-secondary text-center">
          Reports are citizen observations and are not AI-verified findings.
        </p>
      </form>
    </section>
  );
};
