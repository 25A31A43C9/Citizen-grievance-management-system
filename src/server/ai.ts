// src/server/ai.ts
import { GoogleGenAI } from '@google/genai';

const apiKey = process.env['GEMINI_API_KEY'];

// Standard shared client for Gemini Interactions API (gemini-helium, gemini-embedding-2)
const ai = new GoogleGenAI({
  apiKey,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

// Dedicated v1beta client for audio transcription (gemini-3.5-transcribe)
const audioAi = new GoogleGenAI({
  apiKey,
  apiVersion: 'v1beta',
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

export interface ApprovedFeedbackExample {
  id: number;
  categorySlug: string | null;
  originalDeptCode: string;
  originalDeptName: string;
  correctedDeptCode: string;
  correctedDeptName: string;
  correctedDepartmentId: number;
  correctionReason: string;
  localityType: string;
  keywords: string[];
  complaintSnippet: string;
  embeddingVector: number[] | null;
}

export interface DeptOption {
  id: number;
  code: string;
  name: string;
  jurisdictionScope: string;
}

export interface CategoryOption {
  id: number;
  slug: string;
  name: string;
  defaultDepartmentId: number | null;
}

export interface MappingOption {
  id: number;
  categoryId: number;
  departmentId: number;
  jurisdictionType: string;
  keywordPattern: string;
  priorityWeight: number;
}

export interface ImageAnalysisResult {
  visibleIssues: string[];
  summary: string;
  evidenceSufficient: boolean;
  recommendedCategorySlug: string | null;
  confidence: number | null;
  notes: string;
  status: 'completed' | 'error';
  error?: string;
}

export interface TranscriptionResult {
  originalTranscript: string;
  englishTranslation: string;
  detectedLanguage: string;
  confidenceScore: number | null;
  modelUsed: string;
  status: 'completed' | 'error';
  error?: string;
}

export interface ClassificationResult {
  status: 'completed' | 'low_confidence' | 'error';
  modelName: string;
  detectedLanguage: string;
  translatedText: string | null;
  categorySlug: string | null;
  categoryId: number | null;
  initialDepartmentCode: string | null;
  initialDepartmentId: number | null;
  recommendedDepartmentCode: string | null;
  recommendedDepartmentId: number | null;
  confidenceScore: number | null;
  priority: 'critical' | 'high' | 'medium' | 'low';
  priorityReasons: string[];
  keywords: string[];
  localityType: 'rural_village' | 'urban_municipal' | 'highway_major' | 'unknown';
  title: string;
  reasoningSummary: string;
  routingBasis: 'self_corrected_feedback' | 'jurisdiction_mapping' | 'ai_model' | 'human_review';
  appliedFeedbackIds: number[];
  matchedFeedbackDetails: Array<{
    id: number;
    similarity: number;
    fromDept: string;
    toDept: string;
    reason: string;
  }>;
  needsHumanReview: boolean;
  departmentMismatchFlag: boolean;
  departmentVerificationStatus: 'not_specified' | 'matched' | 'mismatch' | 'ai_unavailable';
  departmentVerificationNote: string | null;
  embeddingVector: number[] | null;
  error?: string;
}

export function cosineSimilarity(a: number[] | null | undefined, b: number[] | null | undefined): number {
  if (!a || !b || a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

export function haversineDistanceKm(
  lat1: number | null,
  lon1: number | null,
  lat2: number | null,
  lon2: number | null,
): number | null {
  if (lat1 === null || lon1 === null || lat2 === null || lon2 === null) return null;
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3);
}

export function keywordOverlapScore(textA: string, keywordsB: string[]): number {
  if (keywordsB.length === 0) return 0;
  const hay = textA.toLowerCase();
  const tokensA = new Set(tokenize(textA));
  let hits = 0;
  for (const kw of keywordsB) {
    const clean = kw.trim().toLowerCase();
    if (!clean) continue;
    if (clean.includes(' ')) {
      if (hay.includes(clean)) hits += 1.4;
    } else if (tokensA.has(clean) || hay.includes(clean)) {
      hits += 1;
    }
  }
  return Math.min(1, hits / Math.max(2, Math.min(keywordsB.length, 4)));
}

function ensureApiKey(): string | null {
  const k = process.env['GEMINI_API_KEY'];
  if (!k || k.trim() === '' || k === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return k;
}

export async function computeTextEmbedding(text: string): Promise<number[] | null> {
  if (!ensureApiKey()) return null;
  try {
    const result = await ai.models.embedContent({
      model: 'gemini-embedding-2',
      contents: [text.slice(0, 4000)],
    });
    const values = result.embeddings?.[0]?.values;
    if (Array.isArray(values) && values.length > 0) {
      return values;
    }
    return null;
  } catch (err) {
    console.error('Embedding generation failed:', err);
    return null;
  }
}

export async function transcribeAudioBuffer(
  buffer: Buffer,
  mimeType: string,
): Promise<TranscriptionResult> {
  if (!ensureApiKey()) {
    return {
      originalTranscript: '',
      englishTranslation: '',
      detectedLanguage: 'unknown',
      confidenceScore: null,
      modelUsed: 'gemini-3.5-transcribe',
      status: 'error',
      error: 'AI transcription service is unavailable because the API key is not configured.',
    };
  }

  try {
    const base64Audio = buffer.toString('base64');
    const cleanMime = mimeType.split(';')[0].trim().toLowerCase();
    const interaction = await audioAi.interactions.create({
      model: 'gemini-3.5-transcribe',
      input: [
        {
          type: 'audio',
          data: base64Audio,
          mime_type: cleanMime,
        },
        {
          type: 'text',
          text: 'Transcribe this citizen grievance accurately in its original spoken language (Telugu, Hindi, English, Tamil, etc.). Preserve every word faithfully.',
        },
      ],
      store: false,
    });

    const transcript = (interaction.output_text ?? '').trim();
    if (!transcript) {
      return {
        originalTranscript: '',
        englishTranslation: '',
        detectedLanguage: 'unknown',
        confidenceScore: null,
        modelUsed: 'gemini-3.5-transcribe',
        status: 'error',
        error: 'No intelligible speech was detected in the recording. Please try speaking clearly.',
      };
    }

    // Detect language and translate to English while preserving original transcript
    const langRes = await ai.interactions.create({
      model: 'gemini-helium',
      input: `Detect the language ISO code (en, te, hi, ta, kn, ml, mr, bn, or other) and provide a faithful English translation of the following citizen complaint transcript. Original:\n"${transcript}"`,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            detectedLanguage: { type: 'string' },
            englishTranslation: { type: 'string' },
          },
          required: ['detectedLanguage', 'englishTranslation'],
        },
      },
      generation_config: { thinking_level: 'low' },
    });

    let detectedLanguage = 'en';
    let englishTranslation = transcript;
    try {
      const parsed = JSON.parse(langRes.output_text?.trim() || '{}');
      if (parsed.detectedLanguage) detectedLanguage = String(parsed.detectedLanguage).toLowerCase();
      if (parsed.englishTranslation) englishTranslation = String(parsed.englishTranslation);
    } catch {
      // Keep raw transcript if secondary language pass fails parsing
    }

    return {
      originalTranscript: transcript,
      englishTranslation,
      detectedLanguage,
      confidenceScore: null,
      modelUsed: 'gemini-3.5-transcribe',
      status: 'completed',
    };
  } catch (err) {
    console.error('Audio transcription failed:', err);
    return {
      originalTranscript: '',
      englishTranslation: '',
      detectedLanguage: 'unknown',
      confidenceScore: null,
      modelUsed: 'gemini-3.5-transcribe',
      status: 'error',
      error: err instanceof Error ? err.message : 'Speech-to-text transcription failed.',
    };
  }
}

export async function analyzeComplaintImageBuffer(
  buffer: Buffer,
  mimeType: string,
  caption?: string,
): Promise<ImageAnalysisResult> {
  if (!ensureApiKey()) {
    return {
      visibleIssues: [],
      summary: '',
      evidenceSufficient: false,
      recommendedCategorySlug: null,
      confidence: null,
      notes: 'Image analysis unavailable because the AI API key is not configured.',
      status: 'error',
      error: 'AI API key not configured.',
    };
  }

  try {
    const cleanMime = mimeType.split(';')[0].trim().toLowerCase();
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction:
        'You are a careful municipal infrastructure visual analyst. Only describe issues that are genuinely visible in the photograph. If the image is blurry, dark, unrelated, or insufficient to prove a civic problem, set evidenceSufficient to false and state why. Never fabricate or overstate evidence.',
      input: [
        {
          type: 'image',
          mime_type: cleanMime,
          data: buffer.toString('base64'),
        },
        {
          type: 'text',
          text: `Inspect this citizen-submitted photograph${caption ? ` (citizen note: "${caption}")` : ''}. Identify any visible civic issues (e.g., damaged road/potholes, garbage accumulation, drainage blockage, water leakage, electrical wire hazard, broken streetlight, damaged school/bus shelter). Return valid category slug from: water-supply, electricity, roads-infrastructure, drainage-sewage, garbage-sanitation, public-health, education, transport, municipal-services, other-services.`,
        },
      ],
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            visibleIssues: { type: 'array', items: { type: 'string' } },
            summary: { type: 'string' },
            evidenceSufficient: { type: 'boolean' },
            recommendedCategorySlug: { type: 'string' },
            confidence: { type: 'number' },
            notes: { type: 'string' },
          },
          required: ['visibleIssues', 'summary', 'evidenceSufficient', 'confidence', 'notes'],
        },
      },
      generation_config: { thinking_level: 'low' },
    });

    const parsed = JSON.parse(interaction.output_text?.trim() || '{}');
    const conf = typeof parsed.confidence === 'number' ? Math.max(0, Math.min(1, parsed.confidence)) : null;

    return {
      visibleIssues: Array.isArray(parsed.visibleIssues) ? parsed.visibleIssues.map(String) : [],
      summary: String(parsed.summary ?? ''),
      evidenceSufficient: Boolean(parsed.evidenceSufficient),
      recommendedCategorySlug: parsed.recommendedCategorySlug ? String(parsed.recommendedCategorySlug) : null,
      confidence: conf,
      notes: String(parsed.notes ?? ''),
      status: 'completed',
    };
  } catch (err) {
    console.error('Image analysis failed:', err);
    return {
      visibleIssues: [],
      summary: '',
      evidenceSufficient: false,
      recommendedCategorySlug: null,
      confidence: null,
      notes: 'Image analysis failed due to an upstream error.',
      status: 'error',
      error: err instanceof Error ? err.message : 'Image analysis failed.',
    };
  }
}

export async function classifyAndRouteComplaint(params: {
  text: string;
  addressLabel?: string | null;
  localityTypeHint?: string | null;
  citizenSelectedDepartmentId?: number | null;
  imageSummaries?: string[];
  departments: DeptOption[];
  categories: CategoryOption[];
  mappings: MappingOption[];
  approvedFeedback: ApprovedFeedbackExample[];
  preferredLanguage?: string;
}): Promise<ClassificationResult> {
  const {
    text,
    addressLabel,
    localityTypeHint,
    citizenSelectedDepartmentId = null,
    imageSummaries = [],
    departments,
    categories,
    mappings,
    approvedFeedback,
  } = params;

  const deptById = new Map(departments.map((d) => [d.id, d]));
  const deptByCode = new Map(departments.map((d) => [d.code, d]));
  const catBySlug = new Map(categories.map((c) => [c.slug, c]));

  const combinedForEmbedding = [text, addressLabel || '', ...imageSummaries].filter(Boolean).join(' | ');
  const embeddingVector = await computeTextEmbedding(combinedForEmbedding);

  // Match verified APPROVED officer corrections using semantic similarity + keyword/locality match
  const scoredFeedback = approvedFeedback
    .map((fb) => {
      const semSim =
        embeddingVector && fb.embeddingVector
          ? cosineSimilarity(embeddingVector, fb.embeddingVector)
          : 0;
      const kwScore = keywordOverlapScore(
        `${text} ${addressLabel ?? ''}`,
        [...fb.keywords, ...tokenize(fb.complaintSnippet).slice(0, 8)],
      );
      const localityMatch =
        localityTypeHint && localityTypeHint !== 'unknown' && fb.localityType === localityTypeHint
          ? 0.2
          : 0;
      const combinedScore = semSim > 0 ? Math.max(semSim, semSim * 0.72 + kwScore * 0.28 + localityMatch) : kwScore * 0.8 + localityMatch;
      return { fb, semSim, kwScore, combinedScore };
    })
    .filter((entry) => entry.combinedScore >= 0.45)
    .sort((a, b) => b.combinedScore - a.combinedScore)
    .slice(0, 3);

  if (!ensureApiKey()) {
    // Do NOT fabricate random classifications or fake confidence scores
    return {
      status: 'error',
      modelName: 'gemini-helium',
      detectedLanguage: 'unknown',
      translatedText: null,
      categorySlug: null,
      categoryId: null,
      initialDepartmentCode: null,
      initialDepartmentId: null,
      recommendedDepartmentCode: null,
      recommendedDepartmentId: null,
      confidenceScore: null,
      priority: 'medium',
      priorityReasons: ['AI analysis unavailable; assigned to manual review queue.'],
      keywords: [],
      localityType: (localityTypeHint as ClassificationResult['localityType']) || 'unknown',
      title: text.slice(0, 72) + (text.length > 72 ? '...' : ''),
      reasoningSummary: 'AI classification service could not run because GEMINI_API_KEY is not configured. Routed for manual review.',
      routingBasis: 'human_review',
      appliedFeedbackIds: [],
      matchedFeedbackDetails: [],
      needsHumanReview: true,
      departmentMismatchFlag: false,
      departmentVerificationStatus: citizenSelectedDepartmentId ? 'ai_unavailable' : 'not_specified',
      departmentVerificationNote: citizenSelectedDepartmentId
        ? 'Citizen department selection saved; AI verification unavailable because API key is not configured.'
        : null,
      embeddingVector,
      error: 'GEMINI_API_KEY is not configured on the server.',
    };
  }

  try {
    const deptCatalog = departments
      .map((d) => `- ${d.code}: ${d.name} (scope: ${d.jurisdictionScope})`)
      .join('\n');
    const catCatalog = categories.map((c) => `- ${c.slug}: ${c.name}`).join('\n');
    const mappingCatalog = mappings
      .map((m) => {
        const d = deptById.get(m.departmentId);
        const c = categories.find((x) => x.id === m.categoryId);
        return `- ${c?.slug ?? m.categoryId} + ${m.jurisdictionType} (${m.keywordPattern}) -> ${d?.code ?? m.departmentId}`;
      })
      .join('\n');

    const verifiedFeedbackPrompt =
      scoredFeedback.length > 0
        ? scoredFeedback
            .map(
              (entry, idx) =>
                `${idx + 1}. [VERIFIED CORRECTION #${entry.fb.id}, similarity=${entry.combinedScore.toFixed(2)}] Initially routed to ${entry.fb.originalDeptCode} (${entry.fb.originalDeptName}), CORRECTED by officer & APPROVED by admin to ${entry.fb.correctedDeptCode} (${entry.fb.correctedDeptName}). Locality: ${entry.fb.localityType}. Reason: ${entry.fb.correctionReason}. Past example: "${entry.fb.complaintSnippet}"`,
            )
            .join('\n')
        : 'None matched.';

    const citizenDept = citizenSelectedDepartmentId ? (deptById.get(citizenSelectedDepartmentId) ?? null) : null;

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction: `You are an authoritative government grievance classification and routing engine.
Analyze the citizen complaint faithfully without inventing population counts or unverified emergencies.
If the complaint is non-English (e.g., Telugu, Hindi, Tamil, Kannada), detect its language ISO code and translate to English while preserving meaning.
CRITICAL: If a citizen manually selected a department, DO NOT blindly trust or copy their choice. Independently analyze the complaint text, locality, and evidence first to determine the truly responsible department.
Always prioritize VERIFIED HISTORICAL OFFICER CORRECTIONS when they apply to the same issue type and jurisdiction, and explain which correction influenced your routing.
Set initialBaselineDepartmentCode to what you would pick without historical corrections, and recommendedDepartmentCode to the best final department including verified corrections and jurisdiction mappings.
Set confidenceScore honestly between 0.0 and 1.0 (use lower scores < 0.65 when jurisdiction or category is ambiguous).`,
      input: `Citizen Complaint Text:
"${text}"

Location/Address Context: ${addressLabel || 'Not provided'}
Citizen-Indicated Locality Type: ${localityTypeHint || 'unknown'}
Citizen-Selected Department (verify independently, do not trust blindly): ${citizenDept ? `${citizenDept.code} (${citizenDept.name})` : 'Not specified'}
Image Analysis Notes: ${imageSummaries.length > 0 ? imageSummaries.join(' | ') : 'No images attached'}

Available Categories:
${catCatalog}

Available Departments:
${deptCatalog}

Configured Jurisdiction Mappings:
${mappingCatalog}

Verified Historical Officer Corrections (APPROVED by Admin):
${verifiedFeedbackPrompt}`,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            title: { type: 'string', description: 'Concise 5-10 word English summary title.' },
            detectedLanguage: { type: 'string', description: 'ISO code like en, te, hi, ta, etc.' },
            translatedText: { type: 'string', description: 'English translation if non-English, else empty string.' },
            categorySlug: { type: 'string' },
            localityType: {
              type: 'string',
              description: 'One of: rural_village, urban_municipal, highway_major, unknown',
            },
            initialBaselineDepartmentCode: { type: 'string' },
            recommendedDepartmentCode: { type: 'string' },
            confidenceScore: { type: 'number' },
            priority: {
              type: 'string',
              description: 'One of: critical, high, medium, low',
            },
            priorityReasons: { type: 'array', items: { type: 'string' } },
            keywords: { type: 'array', items: { type: 'string' } },
            reasoningSummary: { type: 'string' },
            usedVerifiedFeedback: { type: 'boolean' },
          },
          required: [
            'title',
            'detectedLanguage',
            'categorySlug',
            'localityType',
            'initialBaselineDepartmentCode',
            'recommendedDepartmentCode',
            'confidenceScore',
            'priority',
            'priorityReasons',
            'keywords',
            'reasoningSummary',
            'usedVerifiedFeedback',
          ],
        },
      },
      generation_config: { thinking_level: 'low' },
    });

    const parsed = JSON.parse(interaction.output_text?.trim() || '{}');
    const matchedCat = catBySlug.get(String(parsed.categorySlug || '').trim()) ?? null;
    const initDept = deptByCode.get(String(parsed.initialBaselineDepartmentCode || '').trim()) ?? null;
    let recDept = deptByCode.get(String(parsed.recommendedDepartmentCode || '').trim()) ?? initDept;
    const rawConf = typeof parsed.confidenceScore === 'number' ? Math.max(0, Math.min(1, parsed.confidenceScore)) : 0.6;
    const validLocality = ['rural_village', 'urban_municipal', 'highway_major', 'unknown'].includes(
      parsed.localityType,
    )
      ? (parsed.localityType as ClassificationResult['localityType'])
      : (localityTypeHint as ClassificationResult['localityType']) || 'unknown';
    const validPriority = ['critical', 'high', 'medium', 'low'].includes(parsed.priority)
      ? (parsed.priority as ClassificationResult['priority'])
      : 'medium';

    // Deterministic Self-Correcting Routing safeguard:
    // If a high-similarity approved correction exists for this exact category/locality, apply it explicitly!
    const strongFeedback = scoredFeedback.find(
      (entry) =>
        entry.combinedScore >= 0.62 &&
        (entry.fb.categorySlug === null || !matchedCat || entry.fb.categorySlug === matchedCat.slug) &&
        (entry.fb.localityType === 'unknown' || validLocality === 'unknown' || entry.fb.localityType === validLocality),
    );

    let routingBasis: ClassificationResult['routingBasis'] = 'ai_model';
    const appliedFeedbackIds: number[] = [];
    const matchedFeedbackDetails: ClassificationResult['matchedFeedbackDetails'] = [];

    if (strongFeedback) {
      const fbDept = deptById.get(strongFeedback.fb.correctedDepartmentId);
      if (fbDept) {
        recDept = fbDept;
        routingBasis = 'self_corrected_feedback';
        appliedFeedbackIds.push(strongFeedback.fb.id);
        matchedFeedbackDetails.push({
          id: strongFeedback.fb.id,
          similarity: Number(strongFeedback.combinedScore.toFixed(2)),
          fromDept: strongFeedback.fb.originalDeptName,
          toDept: strongFeedback.fb.correctedDeptName,
          reason: strongFeedback.fb.correctionReason,
        });
      }
    } else if (parsed.usedVerifiedFeedback && scoredFeedback[0]) {
      routingBasis = 'self_corrected_feedback';
      appliedFeedbackIds.push(scoredFeedback[0].fb.id);
      matchedFeedbackDetails.push({
        id: scoredFeedback[0].fb.id,
        similarity: Number(scoredFeedback[0].combinedScore.toFixed(2)),
        fromDept: scoredFeedback[0].fb.originalDeptName,
        toDept: scoredFeedback[0].fb.correctedDeptName,
        reason: scoredFeedback[0].fb.correctionReason,
      });
    } else if (matchedCat) {
      // Check active jurisdiction mapping match
      const jurisMatch = mappings.find(
        (m) =>
          m.categoryId === matchedCat.id &&
          (m.jurisdictionType === validLocality || m.jurisdictionType === 'all') &&
          deptById.has(m.departmentId),
      );
      if (jurisMatch && jurisMatch.jurisdictionType !== 'all') {
        const mappedDept = deptById.get(jurisMatch.departmentId)!;
        if (!recDept || recDept.id === mappedDept.id) {
          recDept = mappedDept;
          routingBasis = 'jurisdiction_mapping';
        }
      }
    }

    const needsHumanReview = rawConf < 0.65 || !recDept;
    if (needsHumanReview && routingBasis !== 'self_corrected_feedback') {
      routingBasis = 'human_review';
    }

    const effectiveConfidence =
      routingBasis === 'self_corrected_feedback' ? Math.max(rawConf, 0.88) : rawConf;

    const reasoningParts = [String(parsed.reasoningSummary || '').trim()];
    if (matchedFeedbackDetails.length > 0) {
      const m = matchedFeedbackDetails[0];
      reasoningParts.push(
        `Self-corrected using verified officer feedback #${m.id} (${Math.round(m.similarity * 100)}% match): ${m.fromDept} → ${m.toDept}.`,
      );
    }

    // Independent verification comparing citizen-selected department vs final AI recommendation
    let departmentMismatchFlag = false;
    let departmentVerificationStatus: ClassificationResult['departmentVerificationStatus'] = 'not_specified';
    let departmentVerificationNote: string | null = null;

    if (citizenDept) {
      if (recDept && citizenDept.id === recDept.id) {
        departmentMismatchFlag = false;
        departmentVerificationStatus = 'matched';
        departmentVerificationNote = `Citizen selection (${citizenDept.name}) matches the independent AI recommendation.`;
      } else if (recDept && citizenDept.id !== recDept.id) {
        departmentMismatchFlag = true;
        departmentVerificationStatus = 'mismatch';
        departmentVerificationNote = `Mismatch detected: Citizen selected "${citizenDept.name}", but independent AI analysis recommends "${recDept.name}". ${String(parsed.reasoningSummary || '').trim()}`;
      } else {
        departmentMismatchFlag = false;
        departmentVerificationStatus = 'ai_unavailable';
        departmentVerificationNote = `AI could not confirm a department with sufficient certainty; citizen selection (${citizenDept.name}) is preserved for manual review.`;
      }
    }

    return {
      status: needsHumanReview ? 'low_confidence' : 'completed',
      modelName: 'gemini-helium',
      detectedLanguage: String(parsed.detectedLanguage || 'en').toLowerCase(),
      translatedText:
        parsed.translatedText && String(parsed.translatedText).trim() !== '' && String(parsed.detectedLanguage).toLowerCase() !== 'en'
          ? String(parsed.translatedText).trim()
          : null,
      categorySlug: matchedCat?.slug ?? null,
      categoryId: matchedCat?.id ?? null,
      initialDepartmentCode: initDept?.code ?? recDept?.code ?? null,
      initialDepartmentId: initDept?.id ?? recDept?.id ?? null,
      recommendedDepartmentCode: recDept?.code ?? null,
      recommendedDepartmentId: recDept?.id ?? null,
      confidenceScore: Number(effectiveConfidence.toFixed(2)),
      priority: validPriority,
      priorityReasons: Array.isArray(parsed.priorityReasons)
        ? parsed.priorityReasons.map(String).slice(0, 5)
        : [],
      keywords: Array.isArray(parsed.keywords) ? parsed.keywords.map(String).slice(0, 10) : [],
      localityType: validLocality,
      title: String(parsed.title || text.slice(0, 68)).trim(),
      reasoningSummary: reasoningParts.filter(Boolean).join(' '),
      routingBasis,
      appliedFeedbackIds,
      matchedFeedbackDetails,
      needsHumanReview,
      departmentMismatchFlag,
      departmentVerificationStatus,
      departmentVerificationNote,
      embeddingVector,
    };
  } catch (err) {
    console.error('Gemini classification failed:', err);
    return {
      status: 'error',
      modelName: 'gemini-helium',
      detectedLanguage: 'unknown',
      translatedText: null,
      categorySlug: null,
      categoryId: null,
      initialDepartmentCode: null,
      initialDepartmentId: null,
      recommendedDepartmentCode: null,
      recommendedDepartmentId: null,
      confidenceScore: null,
      priority: 'medium',
      priorityReasons: ['AI processing error occurred; routed to manual review.'],
      keywords: [],
      localityType: (localityTypeHint as ClassificationResult['localityType']) || 'unknown',
      title: text.slice(0, 72) + (text.length > 72 ? '...' : ''),
      reasoningSummary: 'AI classification encountered an error. The complaint is preserved and routed for human review.',
      routingBasis: 'human_review',
      appliedFeedbackIds: [],
      matchedFeedbackDetails: [],
      needsHumanReview: true,
      departmentMismatchFlag: false,
      departmentVerificationStatus: citizenSelectedDepartmentId ? 'ai_unavailable' : 'not_specified',
      departmentVerificationNote: citizenSelectedDepartmentId
        ? 'AI verification failed; citizen selection is preserved for manual officer review.'
        : null,
      embeddingVector,
      error: err instanceof Error ? err.message : 'AI classification failed.',
    };
  }
}
