import { useState, type ChangeEvent, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Camera,
  CheckCircle2,
  GitBranch,
  ImagePlus,
  Loader2,
  MapPin,
  Mic,
  Navigation,
  Trash2,
  Type,
  ArrowRight,
  AlertTriangle,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { emitDataUpdated } from '../lib/events.ts';
import { sortDepartmentsByCivicOrder } from '../lib/workUpdates.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { VoiceRecorder, type VoiceResultPayload } from '../components/VoiceRecorder.tsx';
import { CameraCaptureModal } from '../components/CameraCaptureModal.tsx';
import { LeafletMap } from '../components/LeafletMap.tsx';
import { formatLanguage, PriorityText, RoutingBasisText } from '../components/StatusText.tsx';

type Channel = 'text' | 'voice' | 'image' | 'camera';

interface AttachedImage {
  file: File;
  previewUrl: string;
  caption: string;
  source: 'upload' | 'camera';
  analysis?: {
    summary: string;
    evidenceSufficient: boolean;
    visibleIssues: string[];
    confidence: number | null;
    error?: string;
  };
  analyzing?: boolean;
}

interface SubmissionOutcome {
  complaint: {
    id: number;
    referenceNumber: string;
    title: string;
    status: string;
    priority: string;
    confidenceScore: number | null;
    routingBasis: string;
    needsHumanReview: boolean;
  };
  aiSummary: {
    detectedLanguage: string;
    translatedText: string | null;
    categoryName: string | null;
    departmentName: string | null;
    citizenSelectedDepartmentId?: number | null;
    citizenSelectedDepartmentName?: string | null;
    departmentMismatchFlag?: boolean;
    departmentVerificationStatus?: 'matched' | 'mismatch' | 'ai_unavailable' | 'not_specified';
    departmentVerificationNote?: string | null;
    priorityReasons: string[];
    reasoningSummary: string;
    matchedFeedbackDetails: Array<{
      id: number;
      similarity: number;
      fromDept: string;
      toDept: string;
      reason: string;
    }>;
    error?: string;
  };
  duplicateGroup: {
    groupId: number;
    matchedRef: string;
    similarity: number;
  } | null;
}

export function CitizenSubmitPage() {
  const navigate = useNavigate();
  const { departments } = useAuth();
  const orderedDepartments = sortDepartmentsByCivicOrder(departments);
  const [channel, setChannel] = useState<Channel>('text');
  const [description, setDescription] = useState('');
  const [preferredLanguage, setPreferredLanguage] = useState('en');
  const [citizenSelectedDepartmentId, setCitizenSelectedDepartmentId] = useState('');
  const [localityType, setLocalityType] = useState<'rural_village' | 'urban_municipal' | 'highway_major' | 'unknown'>('rural_village');
  const [wardOrVillage, setWardOrVillage] = useState('');
  const [addressLabel, setAddressLabel] = useState('');
  const [coords, setCoords] = useState<[number, number] | null>(null);
  const [geoStatus, setGeoStatus] = useState<string | null>(null);
  const [images, setImages] = useState<AttachedImage[]>([]);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [voiceData, setVoiceData] = useState<VoiceResultPayload | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<SubmissionOutcome | null>(null);

  const handleUseGps = () => {
    setGeoStatus(null);
    if (!navigator.geolocation) {
      setGeoStatus('Geolocation is not supported by this browser. Enter address manually.');
      return;
    }
    setGeoStatus('Requesting GPS coordinates...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        setCoords([lat, lng]);
        setGeoStatus(`Location pinned at ${lat}, ${lng}`);
      },
      () => {
        setGeoStatus('Location permission denied. You can click on the map or enter an address manually.');
      },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };

  const runImagePreviewAnalysis = async (idx: number, file: File, caption: string) => {
    setImages((prev) => prev.map((img, i) => (i === idx ? { ...img, analyzing: true } : img)));
    try {
      const fd = new FormData();
      fd.append('image', file);
      if (caption) fd.append('caption', caption);
      const data = await apiRequest<{
        summary: string;
        evidenceSufficient: boolean;
        visibleIssues: string[];
        confidence: number | null;
        error?: string;
      }>('/api/ai/analyze-image', { method: 'POST', body: fd });
      setImages((prev) => prev.map((img, i) => (i === idx ? { ...img, analyzing: false, analysis: data } : img)));
    } catch (err) {
      setImages((prev) =>
        prev.map((img, i) =>
          i === idx
            ? {
                ...img,
                analyzing: false,
                analysis: {
                  summary: '',
                  evidenceSufficient: false,
                  visibleIssues: [],
                  confidence: null,
                  error: err instanceof Error ? err.message : 'Preview failed',
                },
              }
            : img,
        ),
      );
    }
  };

  const handleFileUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0) return;
    const allowed = new Set(['image/jpeg', 'image/png', 'image/webp']);
    const next: AttachedImage[] = [];
    for (const file of files.slice(0, Math.max(0, 4 - images.length))) {
      if (!allowed.has(file.type)) {
        setError('Only JPG, PNG, and WEBP image files are supported.');
        continue;
      }
      if (file.size > 10 * 1024 * 1024) {
        setError('Each image must be under 10 MB.');
        continue;
      }
      next.push({
        file,
        previewUrl: URL.createObjectURL(file),
        caption: '',
        source: 'upload',
      });
    }
    if (next.length > 0) {
      setError(null);
      const startIndex = images.length;
      setImages((prev) => [...prev, ...next]);
      next.forEach((item, offset) => {
        void runImagePreviewAnalysis(startIndex + offset, item.file, item.caption);
      });
    }
    e.target.value = '';
  };

  const handleCameraCapture = (file: File, previewUrl: string) => {
    const idx = images.length;
    setImages((prev) => [...prev, { file, previewUrl, caption: '', source: 'camera' }]);
    setChannel('camera');
    void runImagePreviewAnalysis(idx, file, '');
  };

  const handleVoiceTranscribed = (payload: VoiceResultPayload) => {
    setVoiceData(payload);
    setDescription(payload.originalTranscript);
    if (payload.detectedLanguage && payload.detectedLanguage !== 'unknown') {
      setPreferredLanguage(payload.detectedLanguage);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (description.trim().length < 5) {
      setError('Please enter or record a description of your complaint (at least 5 characters).');
      return;
    }

    setSubmitting(true);
    try {
      const fd = new FormData();
      fd.append('description', description.trim());
      fd.append('submissionChannel', channel);
      fd.append('preferredLanguage', preferredLanguage);
      fd.append('localityType', localityType);
      if (citizenSelectedDepartmentId) {
        fd.append('citizenSelectedDepartmentId', citizenSelectedDepartmentId);
      }
      if (wardOrVillage.trim()) fd.append('wardOrVillage', wardOrVillage.trim());
      if (addressLabel.trim()) fd.append('addressLabel', addressLabel.trim());
      if (coords) {
        fd.append('latitude', String(coords[0]));
        fd.append('longitude', String(coords[1]));
      }
      if (voiceData) {
        fd.append('audio', voiceData.audioFile);
        fd.append('transcriptionId', String(voiceData.transcriptionId));
      }

      const captions: string[] = [];
      for (const img of images) {
        if (img.source === 'camera') {
          fd.append('cameraImages', img.file);
        } else {
          fd.append('images', img.file);
        }
        captions.push(img.caption);
      }
      fd.append('imageCaptions', JSON.stringify(captions));

      const result = await apiRequest<SubmissionOutcome>('/api/complaints', {
        method: 'POST',
        body: fd,
      });
      emitDataUpdated();
      setOutcome(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit grievance.');
    } finally {
      setSubmitting(false);
    }
  };

  if (outcome) {
    return (
      <div className="max-w-3xl mx-auto space-y-6">
        <div className="rounded-xl border border-slate-200 bg-white p-6 sm:p-8 space-y-6">
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-1">
              <div className="inline-flex items-center gap-2 text-teal-700 text-xs font-semibold">
                <CheckCircle2 className="h-4 w-4" />
                <span>Grievance recorded and processed</span>
              </div>
              <h2 className="font-display text-2xl font-bold text-navy-900">
                {outcome.complaint.title}
              </h2>
              <p className="font-mono text-xs text-slate-600 tabular-nums">
                Reference: {outcome.complaint.referenceNumber} · Language:{' '}
                {formatLanguage(outcome.aiSummary.detectedLanguage)}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 py-5 border-y border-slate-200 text-sm">
            <div>
              <p className="text-xs text-slate-500 mb-1">Assigned Department</p>
              <p className="font-semibold text-navy-900">
                {outcome.aiSummary.departmentName ?? 'Manual Review Queue'}
              </p>
              <div className="mt-1">
                <RoutingBasisText basis={outcome.complaint.routingBasis} />
              </div>
            </div>
            <div>
              <p className="text-xs text-slate-500 mb-1">Category & Priority</p>
              <p className="font-semibold text-slate-900">
                {outcome.aiSummary.categoryName ?? 'Pending triage'}
              </p>
              <div className="mt-1">
                <PriorityText priority={outcome.complaint.priority} />
              </div>
            </div>
            <div>
              <p className="text-xs text-slate-500 mb-1">AI Confidence</p>
              <p className="font-mono text-lg font-semibold text-navy-900 tabular-nums">
                {outcome.complaint.confidenceScore !== null
                  ? `${Math.round(outcome.complaint.confidenceScore * 100)}%`
                  : 'Manual'}
              </p>
              {outcome.complaint.needsHumanReview && (
                <p className="text-xs text-amber-700 mt-0.5">Routed for human review</p>
              )}
            </div>
          </div>

          {outcome.aiSummary.departmentVerificationStatus === 'mismatch' && (
            <div className="rounded-lg border border-amber-300 bg-amber-50/80 p-4 space-y-2 text-xs text-amber-950">
              <div className="flex items-center gap-2 font-semibold text-amber-900">
                <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0" />
                <span>Department Mismatch Flagged for Officer Review</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div>
                  <p className="text-[11px] text-amber-800">Your Selected Department</p>
                  <p className="font-semibold text-slate-900">
                    {outcome.aiSummary.citizenSelectedDepartmentName ?? 'Not specified'}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-amber-800">AI-Recommended Department</p>
                  <p className="font-semibold text-navy-900">
                    {outcome.aiSummary.departmentName ?? 'Manual Review Queue'}
                  </p>
                </div>
              </div>
              {outcome.aiSummary.departmentVerificationNote && (
                <p className="text-amber-900 leading-relaxed">
                  {outcome.aiSummary.departmentVerificationNote}
                </p>
              )}
              <p className="text-[11px] text-amber-800">
                Both selections are preserved in the audit trail. An authorized officer can review and adjust routing if needed.
              </p>
            </div>
          )}

          {outcome.aiSummary.departmentVerificationStatus === 'matched' && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-4 flex items-start gap-2.5 text-xs text-emerald-900">
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-emerald-700" />
              <p>
                <strong>Department Verified:</strong> Your selected department (
                <strong>{outcome.aiSummary.citizenSelectedDepartmentName}</strong>) matches the independent AI recommendation. Proceeding with normal routing.
              </p>
            </div>
          )}

          {outcome.aiSummary.departmentVerificationStatus === 'ai_unavailable' &&
            outcome.aiSummary.citizenSelectedDepartmentName && (
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs text-slate-700">
                <strong>Citizen Selection Recorded:</strong>{' '}
                {outcome.aiSummary.citizenSelectedDepartmentName}. Automated AI verification was unavailable, so this complaint is flagged for manual officer review.
              </div>
            )}

          {outcome.aiSummary.matchedFeedbackDetails.length > 0 && (
            <div className="rounded-lg border border-teal-200 bg-teal-50/60 p-4 space-y-1.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-teal-800">
                <GitBranch className="h-4 w-4" />
                <span>Self-Correcting Routing Rule Applied</span>
              </div>
              {outcome.aiSummary.matchedFeedbackDetails.map((fb) => (
                <p key={fb.id} className="text-xs text-teal-900 leading-relaxed">
                  Verified officer feedback #{fb.id} ({Math.round(fb.similarity * 100)}% semantic match) redirected routing from{' '}
                  <strong>{fb.fromDept}</strong> to <strong>{fb.toDept}</strong>. Reason: {fb.reason}
                </p>
              ))}
            </div>
          )}

          {outcome.duplicateGroup && (
            <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-4 flex items-start gap-2.5 text-xs text-amber-900">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-700" />
              <p>
                Possible duplicate detected ({Math.round(outcome.duplicateGroup.similarity * 100)}% similarity with{' '}
                <strong className="font-mono">{outcome.duplicateGroup.matchedRef}</strong>). Your complaint is preserved independently and grouped for administrator verification.
              </p>
            </div>
          )}

          <div className="space-y-2 text-xs text-slate-700">
            <p className="font-semibold text-slate-900">AI Classification Explanation</p>
            <p className="leading-relaxed">{outcome.aiSummary.reasoningSummary}</p>
            {outcome.aiSummary.priorityReasons.length > 0 && (
              <p className="text-slate-600">
                Priority factors: {outcome.aiSummary.priorityReasons.join(' · ')}
              </p>
            )}
            {outcome.aiSummary.error && (
              <p className="text-red-700 font-medium">AI note: {outcome.aiSummary.error}</p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => navigate(`/complaints/${outcome.complaint.id}`)}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold rounded-lg bg-navy-900 text-white hover:bg-navy-800"
            >
              <span>Track Full Dossier</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setOutcome(null);
                setDescription('');
                setCitizenSelectedDepartmentId('');
                setImages([]);
                setVoiceData(null);
              }}
              className="px-5 py-2.5 text-xs font-semibold rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50"
            >
              File Another Grievance
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div className="space-y-1">
        <h2 className="font-display text-2xl font-bold text-navy-900">File a citizen grievance</h2>
        <p className="text-sm text-slate-600">
          Choose text, voice recording, image upload, or live camera. Original input is always preserved alongside AI translation and routing analysis.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-200">
        {/* Submission channel tabs */}
        <div className="p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit">
            {(
              [
                { id: 'text', label: 'Text', icon: Type },
                { id: 'voice', label: 'Voice', icon: Mic },
                { id: 'image', label: 'Image Upload', icon: ImagePlus },
                { id: 'camera', label: 'Camera', icon: Camera },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setChannel(tab.id);
                    if (tab.id === 'camera') setCameraOpen(true);
                  }}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    channel === tab.id
                      ? 'bg-white text-navy-900 shadow-xs'
                      : 'text-slate-600 hover:text-navy-900'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          {channel === 'voice' && <VoiceRecorder onTranscribed={handleVoiceTranscribed} />}

          {/* Text description */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2">
              <label htmlFor="grievance-desc" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Complaint Description (original language preserved)
              </label>
              <textarea
                id="grievance-desc"
                rows={4}
                required
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Example: Our village road is damaged near the gram panchayat office with deep potholes. (Or write in Telugu / Hindi / Tamil)"
                className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-teal-600 focus:ring-1 focus:ring-teal-600"
              />
            </div>

            <div className="space-y-4">
              <div>
                <label htmlFor="dept-type" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Department Type
                </label>
                <select
                  id="dept-type"
                  value={citizenSelectedDepartmentId}
                  onChange={(e) => setCitizenSelectedDepartmentId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 bg-white focus:outline-none focus:border-teal-600"
                >
                  <option value="">Select department (or let AI decide)</option>
                  {orderedDepartments.map((d) => (
                    <option key={d.id} value={String(d.id)}>
                      {d.name}
                    </option>
                  ))}
                </select>
                <p className="text-[11px] text-slate-500 mt-1">
                  AI independently verifies your choice and flags any mismatch for officer review.
                </p>
              </div>
              <div>
                <label htmlFor="pref-lang" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Preferred Language
                </label>
                <select
                  id="pref-lang"
                  value={preferredLanguage}
                  onChange={(e) => setPreferredLanguage(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 bg-white focus:outline-none focus:border-teal-600"
                >
                  <option value="en">English</option>
                  <option value="te">Telugu (తెలుగు)</option>
                  <option value="hi">Hindi (हिन्दी)</option>
                  <option value="ta">Tamil (தமிழ்)</option>
                  <option value="kn">Kannada (ಕನ್ನಡ)</option>
                  <option value="ml">Malayalam (മലയാളം)</option>
                </select>
              </div>
              <div>
                <label htmlFor="locality-type" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Area / Jurisdiction Type
                </label>
                <select
                  id="locality-type"
                  value={localityType}
                  onChange={(e) =>
                    setLocalityType(
                      e.target.value as 'rural_village' | 'urban_municipal' | 'highway_major' | 'unknown',
                    )
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 bg-white focus:outline-none focus:border-teal-600"
                >
                  <option value="rural_village">Rural / Village (Gram Panchayat)</option>
                  <option value="urban_municipal">Urban / Municipal Ward</option>
                  <option value="highway_major">Major Road / Highway</option>
                  <option value="unknown">Not sure</option>
                </select>
              </div>
            </div>
          </div>
        </div>

        {/* Evidence attachments */}
        <div className="p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-navy-900">Photographic evidence (optional)</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                JPG, PNG, or WEBP up to 10 MB each. Max 4 images. Visual analysis inspects visible evidence honestly.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <label className="cursor-pointer inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0">
                <ImagePlus className="h-3.5 w-3.5" />
                <span>Upload Image</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  multiple
                  onChange={handleFileUpload}
                  className="hidden"
                />
              </label>
              <button
                type="button"
                onClick={() => setCameraOpen(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                <Camera className="h-3.5 w-3.5" />
                <span>Open Camera</span>
              </button>
            </div>
          </div>

          {images.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {images.map((img, idx) => (
                <div key={img.previewUrl} className="rounded-lg border border-slate-200 p-3 flex gap-3">
                  <img
                    src={img.previewUrl}
                    alt={`Attachment ${idx + 1}`}
                    className="h-24 w-24 object-cover rounded-md shrink-0 bg-slate-100"
                  />
                  <div className="flex-1 min-w-0 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-slate-700 capitalize">
                        {img.source} photo {idx + 1}
                      </span>
                      <button
                        type="button"
                        onClick={() => setImages((prev) => prev.filter((_, i) => i !== idx))}
                        className="text-slate-400 hover:text-red-700"
                        aria-label="Remove photo"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <input
                      type="text"
                      value={img.caption}
                      onChange={(e) =>
                        setImages((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, caption: e.target.value } : x)),
                        )
                      }
                      placeholder="Add short caption..."
                      className="w-full rounded border border-slate-300 px-2.5 py-1 text-xs"
                    />
                    {img.analyzing ? (
                      <p className="text-[11px] text-teal-700 inline-flex items-center gap-1">
                        <Loader2 className="h-3 w-3 animate-spin" /> Checking visible evidence...
                      </p>
                    ) : img.analysis?.summary ? (
                      <p className="text-[11px] text-slate-600 line-clamp-2">
                        {img.analysis.evidenceSufficient ? 'Evidence detected: ' : 'Limited evidence: '}
                        {img.analysis.summary}
                      </p>
                    ) : img.analysis?.error ? (
                      <p className="text-[11px] text-amber-700">{img.analysis.error}</p>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Location intelligence */}
        <div className="p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-navy-900">Complaint location (optional GPS)</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Use GPS, click directly on the map, or enter a ward/village landmark manually. Private residential addresses are never shown publicly.
              </p>
            </div>
            <button
              type="button"
              onClick={handleUseGps}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <Navigation className="h-3.5 w-3.5" />
              <span>Use My GPS</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="ward-village" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Ward or Village Name
              </label>
              <input
                id="ward-village"
                type="text"
                value={wardOrVillage}
                onChange={(e) => setWardOrVillage(e.target.value)}
                placeholder="e.g., Kothapally GP or Ward 14"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:outline-none focus:border-teal-600"
              />
            </div>
            <div>
              <label htmlFor="address-label" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Public Landmark / Street
              </label>
              <input
                id="address-label"
                type="text"
                value={addressLabel}
                onChange={(e) => setAddressLabel(e.target.value)}
                placeholder="e.g., Near Gram Panchayat Office"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:outline-none focus:border-teal-600"
              />
            </div>
          </div>

          {geoStatus && (
            <p className="text-xs text-slate-600 inline-flex items-center gap-1.5">
              <MapPin className="h-3.5 w-3.5 text-teal-700" />
              <span>{geoStatus}</span>
            </p>
          )}

          <LeafletMap
            selectable
            selectedPosition={coords}
            onSelectPosition={(lat, lng) => {
              setCoords([lat, lng]);
              setGeoStatus(`Pinned at ${lat}, ${lng}`);
            }}
            heightClass="h-56"
          />
        </div>

        {/* Submit bar */}
        <div className="p-5 sm:p-6 bg-slate-50 flex flex-wrap items-center justify-between gap-4 rounded-b-xl">
          <div className="text-xs text-slate-600">
            {error ? (
              <span className="text-red-700 font-medium">{error}</span>
            ) : (
              'Submission runs language detection, semantic duplicate check, priority scoring, and self-correcting routing.'
            )}
          </div>
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center gap-2 px-6 py-2.5 text-sm font-semibold rounded-lg bg-navy-900 text-white hover:bg-navy-800 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
          >
            {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
            <span>{submitting ? 'Analyzing & Routing...' : 'Submit Grievance'}</span>
          </button>
        </div>
      </form>

      <CameraCaptureModal
        open={cameraOpen}
        onClose={() => setCameraOpen(false)}
        onCapture={handleCameraCapture}
      />
    </div>
  );
}
