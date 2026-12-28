import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  FileText,
  ImageIcon,
  Loader2,
  RefreshCw,
  ShieldAlert,
  SlidersHorizontal,
  UploadCloud,
  X,
} from 'lucide-react';
import {
  DamageDetectionItem,
  DamageDetectionResponse,
  DamageModelStatusResponse,
} from '../../types';
import {
  ApiRequestError,
  detectRoadDamage,
  fetchDamageModelStatus,
  getApiErrorMessage,
  getHazardImageUrl,
} from '../../services/api';
import { StatusBadge } from '../common/StatusBadge';

interface DamageDetectionViewProps {
  onPrefillHazard?: (data: {
    hazard_type: string;
    severity: string;
    title: string;
    description: string;
    imageFile?: File;
  }) => void;
}

const MAX_IMAGE_SIZE_BYTES = 10 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

export const DamageDetectionView: React.FC<DamageDetectionViewProps> = ({ onPrefillHazard }) => {
  const [modelStatus, setModelStatus] = useState<DamageModelStatusResponse | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [modelStatusError, setModelStatusError] = useState<string | null>(null);
  const [inferenceUnavailableMessage, setInferenceUnavailableMessage] = useState<string | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [confidenceThreshold, setConfidenceThreshold] = useState(0.25);
  const [analyzing, setAnalyzing] = useState(false);
  const [result, setResult] = useState<DamageDetectionResponse | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'annotated' | 'original'>('annotated');
  const [dragActive, setDragActive] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const isMountedRef = useRef(false);
  const statusRequestIdRef = useRef(0);

  const loadModelStatus = useCallback(async () => {
    const requestId = ++statusRequestIdRef.current;
    setLoadingStatus(true);
    setModelStatus(null);
    setModelStatusError(null);

    try {
      const data = await fetchDamageModelStatus();
      if (!isMountedRef.current || requestId !== statusRequestIdRef.current) return;
      setModelStatus(data);
      setInferenceUnavailableMessage(null);
    } catch (error: unknown) {
      if (!isMountedRef.current || requestId !== statusRequestIdRef.current) return;
      setModelStatusError(getApiErrorMessage(error));
    } finally {
      if (isMountedRef.current && requestId === statusRequestIdRef.current) {
        setLoadingStatus(false);
      }
    }
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    void loadModelStatus();
    return () => {
      isMountedRef.current = false;
      statusRequestIdRef.current += 1;
    };
  }, [loadModelStatus]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const validateAndSetImage = (file: File) => {
    if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
      setErrorMsg('Unsupported image format. Choose a JPEG, PNG, or WebP image.');
      return;
    }
    if (file.size > MAX_IMAGE_SIZE_BYTES) {
      setErrorMsg('The selected image exceeds the 10 MB limit.');
      return;
    }

    setSelectedFile(file);
    setPreviewUrl(URL.createObjectURL(file));
    setResult(null);
    setErrorMsg(null);
    setViewMode('annotated');
  };

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) validateAndSetImage(file);
    event.currentTarget.value = '';
  };

  const handleDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragActive(false);
    if (analyzing) return;
    const file = event.dataTransfer.files[0];
    if (file) validateAndSetImage(file);
  };

  const clearImage = () => {
    setSelectedFile(null);
    setPreviewUrl(null);
    setResult(null);
    setErrorMsg(null);
    setViewMode('annotated');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const modelKnownUnavailable = Boolean(
    modelStatus && (!modelStatus.available || !modelStatus.weights_present)
  ) || Boolean(inferenceUnavailableMessage);
  const analyzeDisabled =
    !selectedFile || analyzing || loadingStatus || modelKnownUnavailable;

  const handleAnalyze = async () => {
    if (analyzeDisabled || !selectedFile) return;

    setAnalyzing(true);
    setErrorMsg(null);
    setResult(null);

    try {
      const data = await detectRoadDamage(selectedFile, confidenceThreshold);
      if (!data.success) {
        setErrorMsg('The API did not return a successful detection result.');
        return;
      }
      setResult(data);
      setViewMode('annotated');
    } catch (error: unknown) {
      if (error instanceof ApiRequestError && error.kind === 'missing_model') {
        setInferenceUnavailableMessage(
          `The API reported MODEL_UNAVAILABLE. The model cannot currently perform inference. ${getApiErrorMessage(error)}`
        );
      } else {
        setErrorMsg(getApiErrorMessage(error));
      }
    } finally {
      setAnalyzing(false);
    }
  };

  const handlePrefillReport = (item?: DamageDetectionItem) => {
    if (!onPrefillHazard || !selectedFile) return;

    const detection = item || result?.detections[0];
    if (!detection) return;

    const box = detection.box;
    onPrefillHazard({
      hazard_type: detection.suggested_hazard_type,
      severity: detection.suggested_severity,
      title: `Road damage observation: ${detection.class_name} (${detection.class_code})`,
      description: `AI-assisted detection with ${Math.round(detection.confidence * 100)}% confidence. Bounding box: xmin ${box.xmin.toFixed(3)}, ymin ${box.ymin.toFixed(3)}, xmax ${box.xmax.toFixed(3)}, ymax ${box.ymax.toFixed(3)}. Please verify this observation in the field.`,
      imageFile: selectedFile,
    });
  };

  const annotatedImageUrl = result?.annotated_image_url
    ? getHazardImageUrl(result.annotated_image_url) || result.annotated_image_url
    : null;
  const resultImageUrl = viewMode === 'annotated' && annotatedImageUrl
    ? annotatedImageUrl
    : previewUrl;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1.35fr)_minmax(20rem,0.8fr)]">
        <section className="ui-card min-w-0 space-y-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-blue-200 bg-blue-50">
              <ImageIcon className="h-5 w-5 text-blue-700" aria-hidden="true" />
            </div>
            <div>
              <h2 className="ui-section-title">Road photo</h2>
              <p className="ui-secondary mt-1">Use a clear, well-lit image.</p>
            </div>
          </div>

          <div
            onDragOver={(event) => {
              event.preventDefault();
              if (!analyzing) setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={handleDrop}
            aria-label="Road image drop area"
            className={`relative flex min-h-[18rem] flex-col items-center justify-center overflow-hidden rounded-xl border-2 border-dashed p-4 text-center transition-colors sm:min-h-[24rem] ${
              dragActive
                ? 'border-blue-600 bg-blue-50'
                : 'border-slate-300 bg-slate-50 hover:border-blue-400'
            }`}
          >
            {previewUrl ? (
              <img
                src={previewUrl}
                alt="Selected road image preview"
                className="max-h-[22rem] w-full rounded-lg object-contain"
              />
            ) : (
              <div className="flex max-w-md flex-col items-center gap-3 py-8">
                <UploadCloud className="h-10 w-10 text-blue-700" aria-hidden="true" />
                <div>
                  <p className="ui-card-title">Drag and drop an image here</p>
                  <p className="ui-secondary mt-1">or choose a file from your device</p>
                </div>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={analyzing}
                  className="ui-button ui-button-primary"
                >
                  <Camera className="h-5 w-5" aria-hidden="true" />
                  Upload image
                </button>
              </div>
            )}
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={handleFileChange}
            disabled={analyzing}
            className="sr-only"
            aria-label="Upload a road image"
          />

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="ui-secondary">Supported: JPEG, PNG, WebP · Maximum 10 MB</p>
            {selectedFile && (
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={analyzing}
                  className="ui-button ui-button-outline"
                >
                  <UploadCloud className="h-5 w-5 text-blue-700" aria-hidden="true" />
                  Replace image
                </button>
                <button
                  type="button"
                  onClick={clearImage}
                  disabled={analyzing}
                  className="ui-button ui-button-ghost"
                >
                  <X className="h-5 w-5" aria-hidden="true" />
                  Remove
                </button>
              </div>
            )}
          </div>

          {selectedFile && (
            <p className="break-all text-sm font-medium text-slate-700">
              Selected: {selectedFile.name}
            </p>
          )}

          {errorMsg && (
            <div role="alert" aria-live="assertive" className="ui-state ui-state-error flex items-start gap-3">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
              <span>{errorMsg}</span>
            </div>
          )}
        </section>

        <div className="space-y-6">
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
            <strong>Experimental detector.</strong> It misses most damage. Check the photo yourself before reporting.
          </div>
          {(modelStatusError || modelKnownUnavailable || inferenceUnavailableMessage) && (
            <div role="alert" className="ui-state ui-state-error">
              <p>Photo analysis is unavailable.</p>
              <button type="button" className="ui-button ui-button-outline" disabled={loadingStatus || analyzing}
                onClick={() => void loadModelStatus()}>
                <RefreshCw size={16} /> Check again
              </button>
            </div>
          )}

          <section className="ui-card space-y-4">
            <div className="flex items-center gap-3">
              <SlidersHorizontal className="h-5 w-5 text-blue-700" aria-hidden="true" />
              <h2 className="ui-card-title">Detection settings</h2>
            </div>

            <label htmlFor="confidence-threshold" className="ui-label flex items-center justify-between gap-3">
              <span>Confidence threshold</span>
              <span className="font-mono text-blue-800">{Math.round(confidenceThreshold * 100)}%</span>
            </label>
            <input
              id="confidence-threshold"
              type="range"
              min="0.10"
              max="0.80"
              step="0.05"
              value={confidenceThreshold}
              onChange={(event) => {
                setConfidenceThreshold(Number(event.target.value));
                setResult(null);
              }}
              disabled={analyzing}
              className="!min-h-0 !rounded-none !border-0 !bg-transparent !p-0 h-2 w-full cursor-pointer accent-blue-600 disabled:cursor-not-allowed"
            />
            <div className="flex justify-between text-sm text-slate-600">
              <span>10%</span>
              <span>80%</span>
            </div>

            <button
              type="button"
              onClick={() => void handleAnalyze()}
              disabled={analyzeDisabled}
              className="ui-button ui-button-primary w-full"
            >
              {analyzing ? (
                <>
                  <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
                  Analyzing image...
                </>
              ) : (
                <>Analyze Image</>
              )}
            </button>

            {loadingStatus && (
              <p className="ui-secondary">Analysis is disabled while model availability is being checked.</p>
            )}
            {modelKnownUnavailable && !loadingStatus && (
              <p className="ui-secondary">Analysis is disabled until the model is available.</p>
            )}
            {modelStatusError && !loadingStatus && !modelKnownUnavailable && (
              <p className="ui-secondary">Availability is unknown; inference can still be attempted.</p>
            )}
          </section>
        </div>
      </div>

      <section hidden={!result} aria-labelledby="detection-results-title" className="ui-card space-y-5">
        <header className="flex items-center gap-3 border-b border-slate-100 pb-4">
          <ImageIcon className="h-5 w-5 text-blue-700" aria-hidden="true" />
          <h2 id="detection-results-title" className="ui-section-title">Detection results</h2>
        </header>

        {!result ? (
          <div className="ui-state ui-state-empty py-8">
            <p className="ui-card-title">No analysis results yet</p>
            <p className="ui-secondary mt-2">Upload an image and select Analyze Image to see returned detections.</p>
          </div>
        ) : (
          <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr] items-start">
            <details className="lg:col-span-2"><summary>Analysis details</summary>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <ResultDetail label="Detections" value={`${result.detections_count}`} />
              <ResultDetail label="Inference time" value={`${result.inference_time_ms} ms`} />
              <ResultDetail label="Image dimensions" value={`${result.image_width} × ${result.image_height}`} />
              <ResultDetail
                label="Model"
                value={`${result.model_name}${result.model_version ? ` · ${result.model_version}` : ''}`}
              />
            </div>

            </details>
            {resultImageUrl && (
              <div className="space-y-3">
                {annotatedImageUrl && (
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setViewMode('annotated')}
                      aria-pressed={viewMode === 'annotated'}
                      className={`ui-button ${viewMode === 'annotated' ? 'ui-button-primary' : 'ui-button-outline'}`}
                    >
                      Detected
                    </button>
                    <button
                      type="button"
                      onClick={() => setViewMode('original')}
                      aria-pressed={viewMode === 'original'}
                      className={`ui-button ${viewMode === 'original' ? 'ui-button-primary' : 'ui-button-outline'}`}
                    >
                      Original
                    </button>
                  </div>
                )}
                <img
                  src={resultImageUrl}
                  alt={viewMode === 'annotated' && annotatedImageUrl
                    ? 'Road damage detection annotation'
                    : 'Original road image'}
                  className="max-h-[28rem] w-full rounded-xl border border-slate-200 bg-slate-50 object-contain"
                />
              </div>
            )}

            <div className="space-y-3">
            {result.detections_count !== result.detections.length && (
              <div role="alert" className="ui-state ui-state-error">
                The API reported {result.detections_count} detections but returned {result.detections.length} detection items.
              </div>
            )}

            {result.detections.length === 0 && result.detections_count === 0 ? (
              <div className="ui-state ui-state-success flex items-center gap-3">
                <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden="true" />
                No matches at this threshold. Damage may still be present.
              </div>
            ) : (
              <div className="space-y-3">
                <h3 className="ui-card-title">Detected damage</h3>
                <div className="grid grid-cols-1 gap-4">
                  {result.detections.map((detection, index) => {
                    const boxLabel = detection.box.pixel_box
                      ? `Pixel bounds: ${detection.box.pixel_box.join(', ')}`
                      : `Normalized bounds: ${detection.box.xmin.toFixed(3)}, ${detection.box.ymin.toFixed(3)} to ${detection.box.xmax.toFixed(3)}, ${detection.box.ymax.toFixed(3)}`;

                    return (
                      <article key={`${detection.class_code}-${index}`} className="ui-card space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <StatusBadge
                            status={`${detection.class_code}: ${detection.class_name}`}
                            variant="info"
                          />
                          <span className="text-base font-semibold text-slate-800">
                            {Math.round(detection.confidence * 100)}% confidence
                          </span>
                        </div>
                        <p className="text-sm text-slate-700">
                          Suggested severity: <span className="font-semibold capitalize">{detection.suggested_severity}</span>
                        </p>
                        <details><summary>Bounds</summary>{boxLabel}</details>
                        {onPrefillHazard && (
                          <button
                            type="button"
                            onClick={() => handlePrefillReport(detection)}
                            className="ui-button ui-button-outline"
                          >
                            <FileText className="h-5 w-5 text-blue-700" aria-hidden="true" />
                            Report hazard
                          </button>
                        )}
                      </article>
                    );
                  })}
                </div>
              </div>
            )}

            {result.detections.length > 1 && onPrefillHazard && (
              <button
                type="button"
                onClick={() => handlePrefillReport()}
                className="ui-button ui-button-primary"
              >
                <FileText className="h-5 w-5" aria-hidden="true" />
                Prefill report with first detection
              </button>
            )}

            {result.disclaimer && (
              <div className="ui-state flex items-start gap-3 border-blue-200 bg-blue-50 text-blue-900">
                <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-blue-700" aria-hidden="true" />
                <p>{result.disclaimer}</p>
              </div>
            )}
            </div>
          </div>
        )}
      </section>
    </div>
  );
};

interface ResultDetailProps {
  label: string;
  value: string;
}

const ResultDetail: React.FC<ResultDetailProps> = ({ label, value }) => (
  <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
    <p className="ui-secondary">{label}</p>
    <p className="mt-1 break-words text-base font-semibold text-slate-900">{value}</p>
  </div>
);

export default DamageDetectionView;
