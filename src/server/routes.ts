// src/server/routes.ts
import { Router, type Response } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  aiPredictions,
  auditLogs,
  citizenFeedback,
  citizenProfiles,
  complaintCategories,
  complaintMedia,
  complaints,
  complaintStatusHistory,
  departmentMappings,
  departments,
  duplicateGroupMembers,
  duplicateGroups,
  escalationRecords,
  escalationRules,
  notifications,
  officers,
  officerWorkUpdates,
  resolutionRecords,
  routingFeedback,
  users,
  voiceTranscriptions,
} from '../db/schema.ts';
import { requireAuth, requireRole, type AuthRequest } from '../middleware/auth.ts';
import {
  analyzeComplaintImageBuffer,
  classifyAndRouteComplaint,
  computeTextEmbedding,
  cosineSimilarity,
  haversineDistanceKm,
  transcribeAudioBuffer,
  type ApprovedFeedbackExample,
} from './ai.ts';
import {
  MAX_AUDIO_BYTES,
  MAX_IMAGE_BYTES,
  resolveSafeUploadPath,
  saveUploadedBuffer,
} from './media.ts';
import { runEscalationSweep } from './escalation.ts';

const router = Router();

const memoryUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: Math.max(MAX_IMAGE_BYTES, MAX_AUDIO_BYTES),
    files: 6,
  },
});

function handleDbError(res: Response, err: unknown, fallback = 'Database operation failed.'): void {
  console.error(fallback, err);
  res.status(500).json({ error: fallback });
}

function generateReferenceNumber(): string {
  const year = new Date().getFullYear();
  const suffix = String(Math.floor(10000 + Math.random() * 89999));
  return `CRV-${year}-${suffix}`;
}

async function loadApprovedFeedbackExamples(): Promise<ApprovedFeedbackExample[]> {
  const allDepts = await db.select().from(departments);
  const deptMap = new Map(allDepts.map((d) => [d.id, d]));
  const allCats = await db.select().from(complaintCategories);
  const catMap = new Map(allCats.map((c) => [c.id, c]));

  const rows = await db
    .select()
    .from(routingFeedback)
    .where(eq(routingFeedback.approvalStatus, 'approved'))
    .orderBy(desc(routingFeedback.reviewedAt));

  return rows.map((r) => ({
    id: r.id,
    categorySlug: r.categoryId ? (catMap.get(r.categoryId)?.slug ?? null) : null,
    originalDeptCode: deptMap.get(r.originalDepartmentId)?.code ?? 'UNKNOWN',
    originalDeptName: deptMap.get(r.originalDepartmentId)?.name ?? 'Unknown Department',
    correctedDeptCode: deptMap.get(r.correctedDepartmentId)?.code ?? 'UNKNOWN',
    correctedDeptName: deptMap.get(r.correctedDepartmentId)?.name ?? 'Unknown Department',
    correctedDepartmentId: r.correctedDepartmentId,
    correctionReason: r.correctionReason,
    localityType: r.localityType,
    keywords: r.keywords ?? [],
    complaintSnippet: r.complaintSnippet,
    embeddingVector: r.embeddingVector ?? null,
  }));
}

async function canAccessComplaint(
  req: AuthRequest,
  complaint: typeof complaints.$inferSelect,
): Promise<boolean> {
  const user = req.appUser!;
  if (user.role === 'admin') return true;
  if (complaint.citizenId === user.id) return true;
  if (user.role === 'officer' && user.officerProfile) {
    return (
      complaint.assignedDepartmentId === user.officerProfile.departmentId ||
      complaint.assignedOfficerId === user.officerProfile.id
    );
  }
  return false;
}

// ============================================================
// AUTH & PROFILE
// ============================================================
router.get('/auth/me', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = req.appUser!;
    const unreadNotifs = await db
      .select({ id: notifications.id })
      .from(notifications)
      .where(and(eq(notifications.userId, user.id), eq(notifications.isRead, false)));

    const profileRows = await db
      .select()
      .from(citizenProfiles)
      .where(eq(citizenProfiles.userId, user.id))
      .limit(1);

    res.json({
      user,
      effectiveRole: req.effectiveRole,
      unreadNotifications: unreadNotifs.length,
      citizenProfile: profileRows[0] ?? null,
    });
  } catch (err) {
    handleDbError(res, err, 'Failed to load profile.');
  }
});

router.patch('/auth/profile', requireAuth, async (req: AuthRequest, res) => {
  const schema = z.object({
    fullName: z.string().min(2).max(120).optional(),
    preferredLanguage: z.enum(['en', 'te', 'hi', 'ta', 'kn', 'ml', 'mr', 'bn']).optional(),
    phone: z.string().max(30).optional().nullable(),
    defaultWard: z.string().max(100).optional().nullable(),
    defaultLocality: z.string().max(120).optional().nullable(),
    localityType: z.enum(['rural_village', 'urban_municipal', 'highway_major']).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid profile details.' });
    return;
  }

  try {
    const user = req.appUser!;
    const d = parsed.data;
    if (d.fullName || d.preferredLanguage || d.phone !== undefined) {
      await db
        .update(users)
        .set({
          ...(d.fullName ? { fullName: d.fullName } : {}),
          ...(d.preferredLanguage ? { preferredLanguage: d.preferredLanguage } : {}),
          ...(d.phone !== undefined ? { phone: d.phone } : {}),
          updatedAt: new Date(),
        })
        .where(eq(users.id, user.id));
    }
    if (d.preferredLanguage || d.defaultWard !== undefined || d.defaultLocality !== undefined || d.localityType) {
      await db
        .insert(citizenProfiles)
        .values({
          userId: user.id,
          preferredLanguage: d.preferredLanguage ?? user.preferredLanguage,
          defaultWard: d.defaultWard ?? null,
          defaultLocality: d.defaultLocality ?? null,
          localityType: d.localityType ?? 'urban_municipal',
        })
        .onConflictDoUpdate({
          target: citizenProfiles.userId,
          set: {
            ...(d.preferredLanguage ? { preferredLanguage: d.preferredLanguage } : {}),
            ...(d.defaultWard !== undefined ? { defaultWard: d.defaultWard } : {}),
            ...(d.defaultLocality !== undefined ? { defaultLocality: d.defaultLocality } : {}),
            ...(d.localityType ? { localityType: d.localityType } : {}),
            updatedAt: new Date(),
          },
        });
    }
    res.json({ ok: true });
  } catch (err) {
    handleDbError(res, err, 'Failed to update profile.');
  }
});

// ============================================================
// REFERENCE DATA
// ============================================================
router.get('/reference', requireAuth, async (_req, res) => {
  try {
    const [deptRows, catRows, mappingRows, ruleRows] = await Promise.all([
      db.select().from(departments).orderBy(departments.name),
      db.select().from(complaintCategories).orderBy(complaintCategories.name),
      db.select().from(departmentMappings).orderBy(desc(departmentMappings.priorityWeight)),
      db.select().from(escalationRules).orderBy(escalationRules.slaHours),
    ]);
    res.json({
      departments: deptRows,
      categories: catRows,
      mappings: mappingRows,
      escalationRules: ruleRows,
    });
  } catch (err) {
    handleDbError(res, err, 'Failed to load reference data.');
  }
});

// ============================================================
// AI ENDPOINTS (VOICE TRANSCRIPTION, IMAGE PREVIEW, ROUTING SIMULATOR)
// ============================================================
router.post('/ai/transcribe', requireAuth, memoryUpload.single('audio'), async (req: AuthRequest, res) => {
  try {
    if (!req.file) {
      res.status(400).json({ error: 'No audio recording file received.' });
      return;
    }

    const saved = saveUploadedBuffer(req.file.buffer, req.file.mimetype, 'audio');
    const result = await transcribeAudioBuffer(req.file.buffer, saved.normalizedMime);

    const [inserted] = await db
      .insert(voiceTranscriptions)
      .values({
        detectedLanguage: result.detectedLanguage,
        originalTranscript: result.originalTranscript || '',
        englishTranslation: result.englishTranslation || null,
        confidenceScore: result.confidenceScore,
        modelUsed: result.modelUsed,
        status: result.status,
        errorMessage: result.error ?? null,
      })
      .returning();

    res.json({
      transcriptionId: inserted.id,
      storedFileName: saved.storedFileName,
      mimeType: saved.normalizedMime,
      fileSize: req.file.size,
      ...result,
    });
  } catch (err) {
    console.error('Voice transcription route error:', err);
    res.status(400).json({ error: err instanceof Error ? err.message : 'Voice upload failed.' });
  }
});

router.post('/ai/analyze-image', requireAuth, memoryUpload.single('image'), async (req: AuthRequest, res) => {
  try {
    if (!req.file) {
      res.status(400).json({ error: 'No image file received.' });
      return;
    }
    const caption = typeof req.body?.caption === 'string' ? req.body.caption.slice(0, 300) : undefined;
    const result = await analyzeComplaintImageBuffer(req.file.buffer, req.file.mimetype, caption);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Image analysis failed.' });
  }
});

// Live dry-run simulator for judges to test AI Self-Correcting Routing before/after approval
router.post('/routing/simulate', requireAuth, async (req: AuthRequest, res) => {
  const schema = z.object({
    text: z.string().min(5).max(2000),
    localityType: z.enum(['rural_village', 'urban_municipal', 'highway_major', 'unknown']).optional(),
    addressLabel: z.string().max(200).optional(),
    citizenSelectedDepartmentId: z.number().int().positive().nullable().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please provide a complaint description (min 5 characters).' });
    return;
  }
  try {
    const [deptRows, catRows, mappingRows, approvedFb] = await Promise.all([
      db.select().from(departments).where(eq(departments.isActive, true)),
      db.select().from(complaintCategories).where(eq(complaintCategories.isActive, true)),
      db.select().from(departmentMappings).where(eq(departmentMappings.isActive, true)),
      loadApprovedFeedbackExamples(),
    ]);

    const validCitizenDeptId =
      parsed.data.citizenSelectedDepartmentId &&
      deptRows.some((d) => d.id === parsed.data.citizenSelectedDepartmentId)
        ? parsed.data.citizenSelectedDepartmentId
        : null;

    const result = await classifyAndRouteComplaint({
      text: parsed.data.text,
      addressLabel: parsed.data.addressLabel ?? null,
      localityTypeHint: parsed.data.localityType ?? 'unknown',
      citizenSelectedDepartmentId: validCitizenDeptId,
      departments: deptRows,
      categories: catRows,
      mappings: mappingRows,
      approvedFeedback: approvedFb,
    });

    const deptById = new Map(deptRows.map((d) => [d.id, d]));
    const catById = new Map(catRows.map((c) => [c.id, c]));

    res.json({
      ...result,
      embeddingVector: undefined,
      categoryName: result.categoryId ? (catById.get(result.categoryId)?.name ?? null) : null,
      initialDepartmentName: result.initialDepartmentId
        ? (deptById.get(result.initialDepartmentId)?.name ?? null)
        : null,
      recommendedDepartmentName: result.recommendedDepartmentId
        ? (deptById.get(result.recommendedDepartmentId)?.name ?? null)
        : null,
      citizenSelectedDepartmentId: validCitizenDeptId,
      citizenSelectedDepartmentName: validCitizenDeptId
        ? (deptById.get(validCitizenDeptId)?.name ?? null)
        : null,
      approvedFeedbackCountEvaluated: approvedFb.length,
    });
  } catch (err) {
    handleDbError(res, err, 'Routing simulation failed.');
  }
});

// ============================================================
// COMPLAINTS SUBMISSION & FULL 12-STEP AI PIPELINE
// ============================================================
router.post(
  '/complaints',
  requireAuth,
  memoryUpload.fields([
    { name: 'images', maxCount: 4 },
    { name: 'cameraImages', maxCount: 2 },
    { name: 'audio', maxCount: 1 },
  ]),
  async (req: AuthRequest, res) => {
    try {
      const user = req.appUser!;
      const rawText = String(req.body?.description ?? '').trim();
      if (rawText.length < 5) {
        res.status(400).json({ error: 'Please describe your grievance (at least 5 characters).' });
        return;
      }

      const submissionChannel = ['text', 'voice', 'image', 'camera'].includes(req.body?.submissionChannel)
        ? (req.body.submissionChannel as 'text' | 'voice' | 'image' | 'camera')
        : 'text';
      const addressLabel = req.body?.addressLabel ? String(req.body.addressLabel).slice(0, 240) : null;
      const wardOrVillage = req.body?.wardOrVillage ? String(req.body.wardOrVillage).slice(0, 120) : null;
      const localityType = ['rural_village', 'urban_municipal', 'highway_major', 'unknown'].includes(
        req.body?.localityType,
      )
        ? String(req.body.localityType)
        : 'unknown';
      const preferredLanguage = req.body?.preferredLanguage
        ? String(req.body.preferredLanguage).slice(0, 10)
        : user.preferredLanguage;
      const latVal = req.body?.latitude ? Number(req.body.latitude) : null;
      const lonVal = req.body?.longitude ? Number(req.body.longitude) : null;
      const latitude = latVal !== null && Number.isFinite(latVal) ? latVal : null;
      const longitude = lonVal !== null && Number.isFinite(lonVal) ? lonVal : null;
      const transcriptionId = req.body?.transcriptionId ? Number(req.body.transcriptionId) : null;
      const rawCitizenDeptId = req.body?.citizenSelectedDepartmentId
        ? Number(req.body.citizenSelectedDepartmentId)
        : null;
      const citizenSelectedDepartmentIdInput =
        rawCitizenDeptId !== null && Number.isInteger(rawCitizenDeptId) && rawCitizenDeptId > 0
          ? rawCitizenDeptId
          : null;
      const imageCaptionsRaw = req.body?.imageCaptions;
      let imageCaptions: string[] = [];
      if (typeof imageCaptionsRaw === 'string') {
        try {
          const parsedCap = JSON.parse(imageCaptionsRaw);
          if (Array.isArray(parsedCap)) imageCaptions = parsedCap.map(String);
        } catch {
          imageCaptions = [imageCaptionsRaw];
        }
      }

      const filesMap = (req.files ?? {}) as Record<string, Express.Multer.File[]>;
      const imageFiles = [...(filesMap['images'] ?? []), ...(filesMap['cameraImages'] ?? [])];
      const audioFiles = filesMap['audio'] ?? [];

      // Step 4/5: Analyze uploaded images with Gemini Vision (honest evidence reporting)
      const savedMediaRecords: Array<{
        mediaType: 'image' | 'camera' | 'audio';
        fileName: string;
        storedPath: string;
        mimeType: string;
        fileSize: number;
        caption: string | null;
        aiAnalysis: Record<string, unknown> | null;
        aiConfidence: number | null;
      }> = [];
      const imageSummaries: string[] = [];

      const cameraCount = (filesMap['cameraImages'] ?? []).length;
      const regularCount = (filesMap['images'] ?? []).length;

      for (let i = 0; i < imageFiles.length; i++) {
        const f = imageFiles[i];
        const isCam = i >= regularCount && cameraCount > 0;
        const caption = imageCaptions[i] || null;
        const saved = saveUploadedBuffer(f.buffer, f.mimetype, 'image');
        const analysis = await analyzeComplaintImageBuffer(f.buffer, saved.normalizedMime, caption ?? undefined);
        if (analysis.summary) {
          imageSummaries.push(
            `[Image ${i + 1}: ${analysis.evidenceSufficient ? 'evidence visible' : 'limited evidence'}] ${analysis.summary}`,
          );
        }
        savedMediaRecords.push({
          mediaType: isCam ? 'camera' : 'image',
          fileName: f.originalname || saved.storedFileName,
          storedPath: saved.storedFileName,
          mimeType: saved.normalizedMime,
          fileSize: f.size,
          caption,
          aiAnalysis: {
            visibleIssues: analysis.visibleIssues,
            summary: analysis.summary,
            evidenceSufficient: analysis.evidenceSufficient,
            recommendedCategorySlug: analysis.recommendedCategorySlug,
            notes: analysis.notes,
            ...(analysis.error ? { error: analysis.error } : {}),
          },
          aiConfidence: analysis.confidence,
        });
      }

      for (const af of audioFiles) {
        const saved = saveUploadedBuffer(af.buffer, af.mimetype, 'audio');
        savedMediaRecords.push({
          mediaType: 'audio',
          fileName: af.originalname || saved.storedFileName,
          storedPath: saved.storedFileName,
          mimeType: saved.normalizedMime,
          fileSize: af.size,
          caption: 'Original citizen voice recording',
          aiAnalysis: null,
          aiConfidence: null,
        });
      }

      // Load active departments, categories, mappings, escalation rules, AND approved self-correction feedback
      const [deptRows, catRows, mappingRows, ruleRows, approvedFb] = await Promise.all([
        db.select().from(departments).where(eq(departments.isActive, true)),
        db.select().from(complaintCategories).where(eq(complaintCategories.isActive, true)),
        db.select().from(departmentMappings).where(eq(departmentMappings.isActive, true)),
        db.select().from(escalationRules),
        loadApprovedFeedbackExamples(),
      ]);

      const validCitizenSelectedDept =
        citizenSelectedDepartmentIdInput !== null &&
        deptRows.some((d) => d.id === citizenSelectedDepartmentIdInput)
          ? citizenSelectedDepartmentIdInput
          : null;

      // Steps 6-11: Execute multilingual classification, self-correcting routing, priority, embedding
      const aiResult = await classifyAndRouteComplaint({
        text: rawText,
        addressLabel,
        localityTypeHint: localityType,
        imageSummaries,
        citizenSelectedDepartmentId: validCitizenSelectedDept,
        departments: deptRows,
        categories: catRows,
        mappings: mappingRows,
        approvedFeedback: approvedFb,
        preferredLanguage,
      });

      // Pick matching officer by department & jurisdiction when available
      let assignedOfficerId: number | null = null;
      if (aiResult.recommendedDepartmentId) {
        const deptOfficers = await db
          .select()
          .from(officers)
          .where(eq(officers.departmentId, aiResult.recommendedDepartmentId));
        const exactOfficer = deptOfficers.find(
          (o) => o.jurisdictionType === aiResult.localityType || o.jurisdictionType === 'all',
        );
        assignedOfficerId = exactOfficer?.id ?? deptOfficers[0]?.id ?? null;
      }

      const rule = ruleRows.find((r) => r.priority === aiResult.priority);
      const slaHours = rule?.slaHours ?? 72;
      const slaDeadlineAt = new Date(Date.now() + slaHours * 3600 * 1000);
      const initialStatus = aiResult.needsHumanReview ? 'under_review' : 'assigned';

      // Create unique complaint record
      const referenceNumber = generateReferenceNumber();
      const [created] = await db
        .insert(complaints)
        .values({
          referenceNumber,
          citizenId: user.id,
          title: aiResult.title,
          originalText: rawText,
          originalLanguage: aiResult.detectedLanguage !== 'unknown' ? aiResult.detectedLanguage : preferredLanguage,
          translatedText: aiResult.translatedText,
          categoryId: aiResult.categoryId,
          citizenSelectedDepartmentId: validCitizenSelectedDept,
          departmentMismatchFlag: aiResult.departmentMismatchFlag,
          departmentVerificationStatus: aiResult.departmentVerificationStatus,
          departmentVerificationNote: aiResult.departmentVerificationNote,
          initialAiDepartmentId: aiResult.initialDepartmentId,
          assignedDepartmentId: aiResult.recommendedDepartmentId,
          assignedOfficerId,
          submissionChannel,
          status: initialStatus,
          priority: aiResult.priority,
          priorityReasons: aiResult.priorityReasons,
          confidenceScore: aiResult.confidenceScore,
          routingBasis: aiResult.routingBasis,
          aiRoutingVerifiedStatus: 'unverified',
          appliedFeedbackId: aiResult.appliedFeedbackIds[0] ?? null,
          needsHumanReview: aiResult.needsHumanReview || aiResult.departmentMismatchFlag,
          aiStatus: aiResult.status,
          aiError: aiResult.error ?? null,
          slaDeadlineAt,
          assignedAt: aiResult.recommendedDepartmentId ? new Date() : null,
          addressLabel,
          localityType: aiResult.localityType,
          wardOrVillage,
          latitude,
          longitude,
          isDemo: false,
        })
        .returning();

      // Persist media rows
      const insertedMediaIds: number[] = [];
      for (const m of savedMediaRecords) {
        const [mRow] = await db
          .insert(complaintMedia)
          .values({
            complaintId: created.id,
            mediaType: m.mediaType,
            fileName: m.fileName,
            storedPath: m.storedPath,
            mimeType: m.mimeType,
            fileSize: m.fileSize,
            caption: m.caption,
            aiAnalysis: m.aiAnalysis,
            aiConfidence: m.aiConfidence,
            uploadedByUserId: user.id,
          })
          .returning();
        insertedMediaIds.push(mRow.id);
      }

      // Link voice transcription if submitted via voice
      if (transcriptionId && Number.isFinite(transcriptionId)) {
        const audioMediaId = savedMediaRecords.findIndex((m) => m.mediaType === 'audio');
        await db
          .update(voiceTranscriptions)
          .set({
            complaintId: created.id,
            ...(audioMediaId >= 0 ? { mediaId: insertedMediaIds[audioMediaId] } : {}),
          })
          .where(eq(voiceTranscriptions.id, transcriptionId));
      }

      // Save AI prediction audit record
      await db.insert(aiPredictions).values({
        complaintId: created.id,
        modelName: aiResult.modelName,
        detectedLanguage: aiResult.detectedLanguage,
        translatedText: aiResult.translatedText,
        predictedCategoryId: aiResult.categoryId,
        predictedDepartmentId: aiResult.initialDepartmentId,
        confidenceScore: aiResult.confidenceScore,
        priorityRecommendation: aiResult.priority,
        priorityReasons: aiResult.priorityReasons,
        keywords: aiResult.keywords,
        reasoningSummary: aiResult.reasoningSummary,
        routingBasis: aiResult.routingBasis,
        appliedFeedbackIds: aiResult.appliedFeedbackIds,
        embeddingVector: aiResult.embeddingVector,
        rawStatus: aiResult.status,
        errorMessage: aiResult.error ?? null,
      });

      // Increment timesApplied for any approved feedback that actively improved this routing
      for (const fbId of aiResult.appliedFeedbackIds) {
        const currentFb = await db
          .select({ timesApplied: routingFeedback.timesApplied })
          .from(routingFeedback)
          .where(eq(routingFeedback.id, fbId))
          .limit(1);
        if (currentFb[0]) {
          await db
            .update(routingFeedback)
            .set({ timesApplied: currentFb[0].timesApplied + 1 })
            .where(eq(routingFeedback.id, fbId));
        }
      }

      // Step 9: Semantic + Geospatial Duplicate Detection
      let duplicateGroupCreated: { groupId: number; matchedRef: string; similarity: number } | null = null;
      if (aiResult.embeddingVector && aiResult.categoryId) {
        const recentPreds = await db
          .select({
            complaintId: aiPredictions.complaintId,
            embeddingVector: aiPredictions.embeddingVector,
          })
          .from(aiPredictions)
          .innerJoin(complaints, eq(complaints.id, aiPredictions.complaintId))
          .where(eq(complaints.categoryId, aiResult.categoryId))
          .orderBy(desc(aiPredictions.createdAt))
          .limit(40);

        let bestMatch: { complaintId: number; sim: number; distKm: number | null } | null = null;
        for (const p of recentPreds) {
          if (p.complaintId === created.id || !p.embeddingVector) continue;
          const sim = cosineSimilarity(aiResult.embeddingVector, p.embeddingVector);
          if (sim >= 0.78) {
            const other = await db
              .select({
                id: complaints.id,
                latitude: complaints.latitude,
                longitude: complaints.longitude,
                referenceNumber: complaints.referenceNumber,
              })
              .from(complaints)
              .where(eq(complaints.id, p.complaintId))
              .limit(1);
            if (!other[0]) continue;
            const distKm = haversineDistanceKm(latitude, longitude, other[0].latitude, other[0].longitude);
            const passesGeo = distKm === null || distKm <= 2.5;
            if (passesGeo && (!bestMatch || sim > bestMatch.sim)) {
              bestMatch = { complaintId: other[0].id, sim, distKm };
            }
          }
        }

        if (bestMatch) {
          const existingMembership = await db
            .select()
            .from(duplicateGroupMembers)
            .where(eq(duplicateGroupMembers.complaintId, bestMatch.complaintId))
            .limit(1);

          let groupId: number;
          if (existingMembership[0]) {
            groupId = existingMembership[0].groupId;
          } else {
            const canonical = await db
              .select()
              .from(complaints)
              .where(eq(complaints.id, bestMatch.complaintId))
              .limit(1);
            const [newGroup] = await db
              .insert(duplicateGroups)
              .values({
                canonicalComplaintId: bestMatch.complaintId,
                categoryId: aiResult.categoryId,
                title: canonical[0]?.title ?? created.title,
                summary: `Semantic match (${Math.round(bestMatch.sim * 100)}%) detected automatically across related citizen submissions.`,
                similarityScore: Number(bestMatch.sim.toFixed(2)),
                confirmationStatus: 'pending',
              })
              .returning();
            groupId = newGroup.id;
            await db
              .insert(duplicateGroupMembers)
              .values({
                groupId,
                complaintId: bestMatch.complaintId,
                similarityScore: 1.0,
                distanceKm: 0,
                isCanonical: true,
              })
              .onConflictDoNothing();
          }

          await db
            .insert(duplicateGroupMembers)
            .values({
              groupId,
              complaintId: created.id,
              similarityScore: Number(bestMatch.sim.toFixed(2)),
              distanceKm: bestMatch.distKm !== null ? Number(bestMatch.distKm.toFixed(3)) : null,
              isCanonical: false,
            })
            .onConflictDoNothing();

          const matchedRow = await db
            .select({ ref: complaints.referenceNumber })
            .from(complaints)
            .where(eq(complaints.id, bestMatch.complaintId))
            .limit(1);

          duplicateGroupCreated = {
            groupId,
            matchedRef: matchedRow[0]?.ref ?? '',
            similarity: Number(bestMatch.sim.toFixed(2)),
          };
        }
      }

      // Status history & notifications & audit log
      const assignedDeptName = deptRows.find((d) => d.id === aiResult.recommendedDepartmentId)?.name;
      const citizenSelectedDeptName = validCitizenSelectedDept
        ? (deptRows.find((d) => d.id === validCitizenSelectedDept)?.name ?? null)
        : null;
      const mismatchSuffix = aiResult.departmentMismatchFlag && aiResult.departmentVerificationNote
        ? ` Department mismatch flagged: ${aiResult.departmentVerificationNote}`
        : '';

      await db.insert(complaintStatusHistory).values({
        complaintId: created.id,
        previousStatus: null,
        newStatus: initialStatus,
        newDepartmentId: aiResult.recommendedDepartmentId,
        changedByUserId: user.id,
        note: (aiResult.needsHumanReview
          ? 'Flagged for human review due to low confidence or unavailable AI analysis.'
          : aiResult.routingBasis === 'self_corrected_feedback'
            ? `Self-corrected routing applied verified officer feedback to assign ${assignedDeptName}.`
            : `Routed to ${assignedDeptName ?? 'manual review'} (${aiResult.routingBasis}).`) + mismatchSuffix,
      });

      await db.insert(notifications).values({
        userId: user.id,
        complaintId: created.id,
        title: `Grievance registered: ${referenceNumber}`,
        message: aiResult.departmentMismatchFlag && citizenSelectedDeptName && assignedDeptName
          ? `You selected ${citizenSelectedDeptName}, while AI analysis recommends ${assignedDeptName}. An authorized officer will review the routing.`
          : assignedDeptName
            ? `Your complaint has been routed to ${assignedDeptName}.`
            : 'Your complaint is queued for administrative review.',
        notificationType: 'submission',
      });

      if (assignedOfficerId) {
        const officerRow = await db
          .select({ userId: officers.userId })
          .from(officers)
          .where(eq(officers.id, assignedOfficerId))
          .limit(1);
        if (officerRow[0]) {
          await db.insert(notifications).values({
            userId: officerRow[0].userId,
            complaintId: created.id,
            title: aiResult.departmentMismatchFlag
              ? `Department mismatch review: ${referenceNumber}`
              : `New assigned complaint: ${referenceNumber}`,
            message: `${created.title} (${created.priority} priority)`,
            notificationType: 'assignment',
          });
        }
      }

      await db.insert(auditLogs).values({
        actorUserId: user.id,
        actorRole: user.role,
        action: 'COMPLAINT_SUBMITTED',
        entityType: 'complaint',
        entityId: referenceNumber,
        details: {
          channel: submissionChannel,
          routingBasis: aiResult.routingBasis,
          appliedFeedbackIds: aiResult.appliedFeedbackIds,
          confidenceScore: aiResult.confidenceScore,
          mediaCount: insertedMediaIds.length,
          citizenSelectedDepartmentId: validCitizenSelectedDept,
          departmentVerificationStatus: aiResult.departmentVerificationStatus,
          departmentMismatchFlag: aiResult.departmentMismatchFlag,
        },
      });

      res.status(201).json({
        complaint: {
          ...created,
          citizenSelectedDepartmentName: citizenSelectedDeptName,
          assignedDepartmentName: assignedDeptName ?? null,
          initialAiDepartmentName: aiResult.initialDepartmentId
            ? (deptRows.find((d) => d.id === aiResult.initialDepartmentId)?.name ?? null)
            : null,
        },
        aiSummary: {
          ...aiResult,
          embeddingVector: undefined,
          departmentName: assignedDeptName ?? null,
          citizenSelectedDepartmentId: validCitizenSelectedDept,
          citizenSelectedDepartmentName: citizenSelectedDeptName,
          categoryName: catRows.find((c) => c.id === aiResult.categoryId)?.name ?? null,
        },
        duplicateGroup: duplicateGroupCreated,
      });
    } catch (err) {
      console.error('Complaint creation error:', err);
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to submit complaint.',
      });
    }
  },
);

// ============================================================
// LIST & DETAIL COMPLAINTS (STRICT RBAC)
// ============================================================
router.get('/complaints', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = req.appUser!;
    const effective = req.effectiveRole ?? user.role;
    const statusFilter = typeof req.query['status'] === 'string' ? req.query['status'] : '';
    const priorityFilter = typeof req.query['priority'] === 'string' ? req.query['priority'] : '';
    const deptFilter = req.query['departmentId'] ? Number(req.query['departmentId']) : null;
    const overdueOnly = req.query['overdue'] === 'true';
    const search = typeof req.query['search'] === 'string' ? req.query['search'].trim().toLowerCase() : '';

    const [deptRows, catRows, userRows, officerRows] = await Promise.all([
      db.select().from(departments),
      db.select().from(complaintCategories),
      db.select({ id: users.id, fullName: users.fullName, email: users.email, role: users.role }).from(users),
      db.select().from(officers),
    ]);
    const deptMap = new Map(deptRows.map((d) => [d.id, d]));
    const catMap = new Map(catRows.map((c) => [c.id, c]));
    const userMap = new Map(userRows.map((u) => [u.id, u]));
    const officerMap = new Map(officerRows.map((o) => [o.id, o]));

    let rows = await db.select().from(complaints).orderBy(desc(complaints.createdAt)).limit(300);

    // Role isolation
    if (effective === 'citizen') {
      rows = rows.filter((c) => c.citizenId === user.id);
    } else if (effective === 'officer') {
      if (user.role === 'officer' && user.officerProfile) {
        rows = rows.filter(
          (c) =>
            c.assignedDepartmentId === user.officerProfile!.departmentId ||
            c.assignedOfficerId === user.officerProfile!.id,
        );
      } else if (user.role === 'admin') {
        // Admin previewing Officer view can inspect optionally filtered department queue
        if (deptFilter) {
          rows = rows.filter((c) => c.assignedDepartmentId === deptFilter);
        }
      }
    }

    if (statusFilter && statusFilter !== 'all') {
      rows = rows.filter((c) => c.status === statusFilter);
    }
    if (priorityFilter && priorityFilter !== 'all') {
      rows = rows.filter((c) => c.priority === priorityFilter);
    }
    if (deptFilter && Number.isFinite(deptFilter) && effective === 'admin') {
      rows = rows.filter((c) => c.assignedDepartmentId === deptFilter);
    }
    if (overdueOnly) {
      rows = rows.filter((c) => c.isOverdue);
    }
    if (search) {
      rows = rows.filter(
        (c) =>
          c.referenceNumber.toLowerCase().includes(search) ||
          c.title.toLowerCase().includes(search) ||
          c.originalText.toLowerCase().includes(search) ||
          (c.wardOrVillage ?? '').toLowerCase().includes(search),
      );
    }

    const complaintIds = rows.map((c) => c.id);
    const workUpdateRows =
      complaintIds.length > 0
        ? await db
            .select()
            .from(officerWorkUpdates)
            .where(inArray(officerWorkUpdates.complaintId, complaintIds))
            .orderBy(desc(officerWorkUpdates.createdAt))
        : [];

    const updatesByComplaint = new Map<number, Array<typeof officerWorkUpdates.$inferSelect>>();
    for (const u of workUpdateRows) {
      if (effective === 'citizen' && !u.visibleToCitizen) continue;
      if (!updatesByComplaint.has(u.complaintId)) updatesByComplaint.set(u.complaintId, []);
      updatesByComplaint.get(u.complaintId)!.push(u);
    }

    res.json({
      complaints: rows.map((c) => {
        const assignedOfficer = c.assignedOfficerId ? officerMap.get(c.assignedOfficerId) : null;
        const updates = updatesByComplaint.get(c.id) ?? [];
        const latest = updates[0] ?? null;
        return {
          ...c,
          categoryName: c.categoryId ? (catMap.get(c.categoryId)?.name ?? null) : null,
          citizenSelectedDepartmentName: c.citizenSelectedDepartmentId
            ? (deptMap.get(c.citizenSelectedDepartmentId)?.name ?? null)
            : null,
          assignedDepartmentName: c.assignedDepartmentId
            ? (deptMap.get(c.assignedDepartmentId)?.name ?? null)
            : null,
          initialAiDepartmentName: c.initialAiDepartmentId
            ? (deptMap.get(c.initialAiDepartmentId)?.name ?? null)
            : null,
          citizenName: userMap.get(c.citizenId)?.fullName ?? 'Citizen',
          assignedOfficerName: assignedOfficer
            ? (userMap.get(assignedOfficer.userId)?.fullName ?? assignedOfficer.employeeCode)
            : null,
          remarksCount: updates.length,
          latestRemark: latest
            ? {
                id: latest.id,
                complaintId: latest.complaintId,
                updateCategory: latest.updateCategory,
                delayReason: latest.delayReason,
                remarks: latest.remarks,
                assignedPersonnelName: latest.assignedPersonnelName,
                assignedPersonnelDesignation: latest.assignedPersonnelDesignation,
                assignedTeam: latest.assignedTeam,
                expectedCompletionDate: latest.expectedCompletionDate,
                visibleToCitizen: latest.visibleToCitizen,
                createdAt: latest.createdAt,
                authorName: userMap.get(latest.authorUserId)?.fullName ?? 'Officer',
                authorRole: userMap.get(latest.authorUserId)?.role ?? 'officer',
              }
            : null,
        };
      }),
    });
  } catch (err) {
    handleDbError(res, err, 'Failed to load complaints.');
  }
});

router.get('/complaints/:id', requireAuth, async (req: AuthRequest, res) => {
  const id = Number(req.params['id']);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: 'Invalid complaint ID.' });
    return;
  }

  try {
    const [complaint] = await db.select().from(complaints).where(eq(complaints.id, id)).limit(1);
    if (!complaint) {
      res.status(404).json({ error: 'Complaint not found.' });
      return;
    }

    if (!(await canAccessComplaint(req, complaint))) {
      res.status(403).json({ error: 'You do not have access to this complaint.' });
      return;
    }

    const [
      deptRows,
      catRows,
      mediaRows,
      voiceRows,
      predRows,
      historyRows,
      fbRows,
      resRows,
      citFbRows,
      escRows,
      dupMemberRows,
      userRows,
      officerRows,
      workUpdateRows,
    ] = await Promise.all([
      db.select().from(departments),
      db.select().from(complaintCategories),
      db.select().from(complaintMedia).where(eq(complaintMedia.complaintId, id)),
      db.select().from(voiceTranscriptions).where(eq(voiceTranscriptions.complaintId, id)),
      db.select().from(aiPredictions).where(eq(aiPredictions.complaintId, id)).orderBy(desc(aiPredictions.createdAt)),
      db
        .select()
        .from(complaintStatusHistory)
        .where(eq(complaintStatusHistory.complaintId, id))
        .orderBy(desc(complaintStatusHistory.createdAt)),
      db.select().from(routingFeedback).where(eq(routingFeedback.complaintId, id)).orderBy(desc(routingFeedback.createdAt)),
      db.select().from(resolutionRecords).where(eq(resolutionRecords.complaintId, id)).orderBy(desc(resolutionRecords.markedResolvedAt)),
      db.select().from(citizenFeedback).where(eq(citizenFeedback.complaintId, id)).orderBy(desc(citizenFeedback.createdAt)),
      db.select().from(escalationRecords).where(eq(escalationRecords.complaintId, id)).orderBy(desc(escalationRecords.escalatedAt)),
      db.select().from(duplicateGroupMembers).where(eq(duplicateGroupMembers.complaintId, id)),
      db.select({ id: users.id, fullName: users.fullName, role: users.role }).from(users),
      db.select().from(officers),
      db.select().from(officerWorkUpdates).where(eq(officerWorkUpdates.complaintId, id)).orderBy(desc(officerWorkUpdates.createdAt)),
    ]);

    const deptMap = new Map(deptRows.map((d) => [d.id, d]));
    const catMap = new Map(catRows.map((c) => [c.id, c]));
    const userMap = new Map(userRows.map((u) => [u.id, u]));
    const officerMap = new Map(officerRows.map((o) => [o.id, o]));

    // Related duplicate complaints if part of a group
    let duplicateInfo: {
      group: typeof duplicateGroups.$inferSelect;
      members: Array<{ id: number; referenceNumber: string; title: string; similarityScore: number; distanceKm: number | null; isCanonical: boolean }>;
    } | null = null;

    if (dupMemberRows[0]) {
      const [group] = await db
        .select()
        .from(duplicateGroups)
        .where(eq(duplicateGroups.id, dupMemberRows[0].groupId))
        .limit(1);
      if (group) {
        const members = await db
          .select()
          .from(duplicateGroupMembers)
          .where(eq(duplicateGroupMembers.groupId, group.id));
        const memberIds = members.map((m) => m.complaintId);
        const relComplaints =
          memberIds.length > 0
            ? await db
                .select({ id: complaints.id, referenceNumber: complaints.referenceNumber, title: complaints.title })
                .from(complaints)
                .where(inArray(complaints.id, memberIds))
            : [];
        const relMap = new Map(relComplaints.map((r) => [r.id, r]));
        duplicateInfo = {
          group,
          members: members.map((m) => ({
            id: m.complaintId,
            referenceNumber: relMap.get(m.complaintId)?.referenceNumber ?? `#${m.complaintId}`,
            title: relMap.get(m.complaintId)?.title ?? '',
            similarityScore: m.similarityScore,
            distanceKm: m.distanceKm,
            isCanonical: m.isCanonical,
          })),
        };
      }
    }

    // Lookup applied feedback rule details if self-corrected
    let appliedFeedback = null;
    if (complaint.appliedFeedbackId) {
      const [afb] = await db
        .select()
        .from(routingFeedback)
        .where(eq(routingFeedback.id, complaint.appliedFeedbackId))
        .limit(1);
      if (afb) {
        appliedFeedback = {
          id: afb.id,
          originalDepartmentName: deptMap.get(afb.originalDepartmentId)?.name ?? 'Unknown',
          correctedDepartmentName: deptMap.get(afb.correctedDepartmentId)?.name ?? 'Unknown',
          correctionReason: afb.correctionReason,
          complaintSnippet: afb.complaintSnippet,
        };
      }
    }

    const effectiveRole = req.effectiveRole ?? req.appUser!.role;
    const isCitizenView = effectiveRole === 'citizen' || req.appUser!.role === 'citizen';
    const filteredWorkUpdates = workUpdateRows
      .filter((w) => (!isCitizenView ? true : w.visibleToCitizen))
      .map((w) => ({
        ...w,
        authorName: userMap.get(w.authorUserId)?.fullName ?? 'Officer',
        authorRole: userMap.get(w.authorUserId)?.role ?? 'officer',
        officerName: w.officerId
          ? (userMap.get(officerMap.get(w.officerId)?.userId ?? -1)?.fullName ?? 'Officer')
          : (userMap.get(w.authorUserId)?.fullName ?? 'Officer'),
      }));

    res.json({
      complaint: {
        ...complaint,
        categoryName: complaint.categoryId ? (catMap.get(complaint.categoryId)?.name ?? null) : null,
        citizenSelectedDepartmentName: complaint.citizenSelectedDepartmentId
          ? (deptMap.get(complaint.citizenSelectedDepartmentId)?.name ?? null)
          : null,
        assignedDepartmentName: complaint.assignedDepartmentId
          ? (deptMap.get(complaint.assignedDepartmentId)?.name ?? null)
          : null,
        initialAiDepartmentName: complaint.initialAiDepartmentId
          ? (deptMap.get(complaint.initialAiDepartmentId)?.name ?? null)
          : null,
        citizenName: userMap.get(complaint.citizenId)?.fullName ?? 'Citizen',
      },
      media: mediaRows.map((m) => ({
        ...m,
        url: `/api/media/${m.id}`,
      })),
      voiceTranscriptions: voiceRows,
      aiPredictions: predRows.map((p) => ({
        ...p,
        embeddingVector: undefined,
        predictedCategoryName: p.predictedCategoryId ? (catMap.get(p.predictedCategoryId)?.name ?? null) : null,
        predictedDepartmentName: p.predictedDepartmentId ? (deptMap.get(p.predictedDepartmentId)?.name ?? null) : null,
      })),
      statusHistory: historyRows.map((h) => ({
        ...h,
        previousDepartmentName: h.previousDepartmentId ? (deptMap.get(h.previousDepartmentId)?.name ?? null) : null,
        newDepartmentName: h.newDepartmentId ? (deptMap.get(h.newDepartmentId)?.name ?? null) : null,
        changedByName: h.changedByUserId ? (userMap.get(h.changedByUserId)?.fullName ?? 'System') : 'System',
      })),
      routingFeedback: fbRows.map((f) => ({
        ...f,
        embeddingVector: undefined,
        originalDepartmentName: deptMap.get(f.originalDepartmentId)?.name ?? 'Unknown',
        correctedDepartmentName: deptMap.get(f.correctedDepartmentId)?.name ?? 'Unknown',
        officerName: userMap.get(officerMap.get(f.officerId)?.userId ?? -1)?.fullName ?? 'Officer',
      })),
      appliedFeedback,
      workUpdates: filteredWorkUpdates,
      resolutions: resRows.map((r) => ({
        ...r,
        officerName: userMap.get(officerMap.get(r.officerId)?.userId ?? -1)?.fullName ?? 'Officer',
      })),
      citizenFeedback: citFbRows,
      escalations: escRows,
      duplicateInfo,
    });
  } catch (err) {
    handleDbError(res, err, 'Failed to load complaint details.');
  }
});

// Secure authorized media streaming
router.get('/media/:id', requireAuth, async (req: AuthRequest, res) => {
  const mediaId = Number(req.params['id']);
  if (!Number.isInteger(mediaId)) {
    res.status(400).json({ error: 'Invalid media ID.' });
    return;
  }
  try {
    const [media] = await db.select().from(complaintMedia).where(eq(complaintMedia.id, mediaId)).limit(1);
    if (!media) {
      res.status(404).json({ error: 'Media not found.' });
      return;
    }
    const [complaint] = await db
      .select()
      .from(complaints)
      .where(eq(complaints.id, media.complaintId))
      .limit(1);
    if (!complaint || !(await canAccessComplaint(req, complaint))) {
      res.status(403).json({ error: 'Unauthorized media access.' });
      return;
    }
    const safePath = resolveSafeUploadPath(media.storedPath);
    if (!safePath) {
      res.status(404).json({ error: 'Media file missing on storage.' });
      return;
    }
    res.setHeader('Content-Type', media.mimeType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.sendFile(safePath);
  } catch (err) {
    handleDbError(res, err, 'Failed to serve media.');
  }
});

// ============================================================
// OFFICER ACTIONS: STATUS, ACCEPT ROUTING, CORRECT ROUTING, RESOLVE
// ============================================================
router.patch('/complaints/:id/status', requireAuth, requireRole('officer', 'admin'), async (req: AuthRequest, res) => {
  const id = Number(req.params['id']);
  const schema = z.object({
    status: z.enum(['under_review', 'assigned', 'in_progress', 'escalated']),
    note: z.string().max(600).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!Number.isInteger(id) || !parsed.success) {
    res.status(400).json({ error: 'Invalid status update payload.' });
    return;
  }

  try {
    const [complaint] = await db.select().from(complaints).where(eq(complaints.id, id)).limit(1);
    if (!complaint) {
      res.status(404).json({ error: 'Complaint not found.' });
      return;
    }
    if (
      req.appUser!.role === 'officer' &&
      req.appUser!.officerProfile?.departmentId !== complaint.assignedDepartmentId
    ) {
      res.status(403).json({ error: 'Not authorized for this department complaint.' });
      return;
    }

    await db
      .update(complaints)
      .set({ status: parsed.data.status, updatedAt: new Date() })
      .where(eq(complaints.id, id));

    await db.insert(complaintStatusHistory).values({
      complaintId: id,
      previousStatus: complaint.status,
      newStatus: parsed.data.status,
      previousDepartmentId: complaint.assignedDepartmentId,
      newDepartmentId: complaint.assignedDepartmentId,
      changedByUserId: req.appUser!.id,
      note: parsed.data.note || `Status updated to ${parsed.data.status.replace(/_/g, ' ')}.`,
    });

    await db.insert(notifications).values({
      userId: complaint.citizenId,
      complaintId: id,
      title: `Update on ${complaint.referenceNumber}`,
      message: `Status changed to ${parsed.data.status.replace(/_/g, ' ')}. ${parsed.data.note ?? ''}`.trim(),
      notificationType: 'status',
    });

    await db.insert(auditLogs).values({
      actorUserId: req.appUser!.id,
      actorRole: req.appUser!.role,
      action: 'COMPLAINT_STATUS_UPDATED',
      entityType: 'complaint',
      entityId: complaint.referenceNumber,
      details: { from: complaint.status, to: parsed.data.status },
    });

    res.json({ ok: true });
  } catch (err) {
    handleDbError(res, err, 'Failed to update status.');
  }
});

// Officer Remarks / Work Progress Updates (append-only, NEVER auto-changes complaint status!)
router.get('/complaints/:id/remarks', requireAuth, async (req: AuthRequest, res) => {
  const id = Number(req.params['id']);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: 'Invalid complaint ID.' });
    return;
  }
  try {
    const [complaint] = await db.select().from(complaints).where(eq(complaints.id, id)).limit(1);
    if (!complaint) {
      res.status(404).json({ error: 'Complaint not found.' });
      return;
    }
    if (!(await canAccessComplaint(req, complaint))) {
      res.status(403).json({ error: 'You do not have access to remarks for this complaint.' });
      return;
    }
    const [rows, userRows, officerRows] = await Promise.all([
      db
        .select()
        .from(officerWorkUpdates)
        .where(eq(officerWorkUpdates.complaintId, id))
        .orderBy(desc(officerWorkUpdates.createdAt)),
      db.select({ id: users.id, fullName: users.fullName, role: users.role }).from(users),
      db.select({ id: officers.id, userId: officers.userId }).from(officers),
    ]);
    const userMap = new Map(userRows.map((u) => [u.id, u]));
    const officerMap = new Map(officerRows.map((o) => [o.id, o]));
    const effectiveRole = req.effectiveRole ?? req.appUser!.role;
    const isCitizenView = effectiveRole === 'citizen' || req.appUser!.role === 'citizen';

    res.json({
      remarks: rows
        .filter((w) => (!isCitizenView ? true : w.visibleToCitizen))
        .map((w) => ({
          ...w,
          authorName: userMap.get(w.authorUserId)?.fullName ?? 'Officer',
          authorRole: userMap.get(w.authorUserId)?.role ?? 'officer',
          officerName: w.officerId
            ? (userMap.get(officerMap.get(w.officerId)?.userId ?? -1)?.fullName ?? 'Officer')
            : (userMap.get(w.authorUserId)?.fullName ?? 'Officer'),
        })),
    });
  } catch (err) {
    handleDbError(res, err, 'Failed to load work progress remarks.');
  }
});

router.post('/complaints/:id/remarks', requireAuth, requireRole('officer', 'admin'), async (req: AuthRequest, res) => {
  const id = Number(req.params['id']);
  const schema = z.object({
    updateCategory: z.enum(['work_completed', 'work_not_completed', 'delay_reason', 'progress_update']),
    delayReason: z.string().max(240).optional().nullable(),
    remarks: z.string().min(5).max(2000),
    assignedPersonnelName: z.string().max(140).optional().nullable(),
    assignedPersonnelDesignation: z.string().max(140).optional().nullable(),
    assignedTeam: z.string().max(140).optional().nullable(),
    expectedCompletionDate: z.string().max(40).optional().nullable(),
    visibleToCitizen: z.boolean().default(true),
  });
  const parsed = schema.safeParse(req.body);
  if (!Number.isInteger(id) || !parsed.success) {
    res.status(400).json({ error: 'Please provide valid remark details (minimum 5 characters in remarks).' });
    return;
  }

  try {
    const user = req.appUser!;
    const [complaint] = await db.select().from(complaints).where(eq(complaints.id, id)).limit(1);
    if (!complaint) {
      res.status(404).json({ error: 'Complaint not found.' });
      return;
    }
    if (
      user.role === 'officer' &&
      user.officerProfile?.departmentId !== complaint.assignedDepartmentId &&
      user.officerProfile?.id !== complaint.assignedOfficerId
    ) {
      res.status(403).json({ error: 'Not authorized to add remarks for this department complaint.' });
      return;
    }

    let expectedDate: Date | null = null;
    if (parsed.data.expectedCompletionDate && parsed.data.expectedCompletionDate.trim() !== '') {
      const d = new Date(parsed.data.expectedCompletionDate);
      if (Number.isNaN(d.getTime())) {
        res.status(400).json({ error: 'Invalid expected completion date.' });
        return;
      }
      expectedDate = d;
    }

    let officerId = user.officerProfile?.id ?? complaint.assignedOfficerId;
    if (!officerId) {
      const anyOfficer = await db.select({ id: officers.id }).from(officers).limit(1);
      officerId = anyOfficer[0]?.id ?? null;
    }
    if (!officerId) {
      res.status(400).json({ error: 'No officer profile exists to attribute this work update.' });
      return;
    }

    const [createdRemark] = await db
      .insert(officerWorkUpdates)
      .values({
        complaintId: id,
        officerId,
        authorUserId: user.id,
        updateCategory: parsed.data.updateCategory,
        delayReason: parsed.data.delayReason?.trim() || null,
        remarks: parsed.data.remarks.trim(),
        assignedPersonnelName: parsed.data.assignedPersonnelName?.trim() || null,
        assignedPersonnelDesignation: parsed.data.assignedPersonnelDesignation?.trim() || null,
        assignedTeam: parsed.data.assignedTeam?.trim() || null,
        expectedCompletionDate: expectedDate,
        visibleToCitizen: parsed.data.visibleToCitizen,
      })
      .returning();

    // Update complaint updatedAt ONLY — NEVER change status automatically!
    await db
      .update(complaints)
      .set({ updatedAt: new Date() })
      .where(eq(complaints.id, id));

    if (parsed.data.visibleToCitizen) {
      const categoryLabel = parsed.data.updateCategory.replace(/_/g, ' ');
      await db.insert(notifications).values({
        userId: complaint.citizenId,
        complaintId: id,
        title: `Work progress update: ${complaint.referenceNumber}`,
        message: `[${categoryLabel}] ${parsed.data.remarks.trim().slice(0, 180)}`,
        notificationType: 'progress_update',
      });
    }

    await db.insert(auditLogs).values({
      actorUserId: user.id,
      actorRole: user.role,
      action: 'OFFICER_WORK_UPDATE_ADDED',
      entityType: 'officer_work_update',
      entityId: String(createdRemark.id),
      details: {
        complaintRef: complaint.referenceNumber,
        updateCategory: createdRemark.updateCategory,
        visibleToCitizen: createdRemark.visibleToCitizen,
        statusUnchanged: complaint.status,
      },
    });

    res.status(201).json({
      remark: {
        ...createdRemark,
        authorName: user.fullName,
        authorRole: user.role,
        officerName: user.fullName,
      },
    });
  } catch (err) {
    handleDbError(res, err, 'Failed to save work progress remark.');
  }
});

// Explicit priority adjustment (recomputes SLA deadline live)
router.patch('/complaints/:id/priority', requireAuth, requireRole('officer', 'admin'), async (req: AuthRequest, res) => {
  const id = Number(req.params['id']);
  const schema = z.object({
    priority: z.enum(['critical', 'high', 'medium', 'low']),
    reason: z.string().max(400).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!Number.isInteger(id) || !parsed.success) {
    res.status(400).json({ error: 'Invalid priority update payload.' });
    return;
  }
  try {
    const user = req.appUser!;
    const [complaint] = await db.select().from(complaints).where(eq(complaints.id, id)).limit(1);
    if (!complaint) {
      res.status(404).json({ error: 'Complaint not found.' });
      return;
    }
    if (
      user.role === 'officer' &&
      user.officerProfile?.departmentId !== complaint.assignedDepartmentId &&
      user.officerProfile?.id !== complaint.assignedOfficerId
    ) {
      res.status(403).json({ error: 'Not authorized for this department complaint.' });
      return;
    }

    const [rule] = await db
      .select()
      .from(escalationRules)
      .where(eq(escalationRules.priority, parsed.data.priority))
      .limit(1);
    const slaHours = rule?.slaHours ?? (parsed.data.priority === 'critical' ? 12 : parsed.data.priority === 'high' ? 24 : parsed.data.priority === 'medium' ? 72 : 120);
    const nextDeadline = new Date(new Date(complaint.createdAt).getTime() + slaHours * 3600 * 1000);
    const activeStatuses = ['submitted', 'under_review', 'assigned', 'in_progress', 'reopened', 'escalated'];
    const isNowOverdue = activeStatuses.includes(complaint.status) && nextDeadline.getTime() < Date.now();

    const [updated] = await db
      .update(complaints)
      .set({
        priority: parsed.data.priority,
        slaDeadlineAt: nextDeadline,
        isOverdue: isNowOverdue,
        updatedAt: new Date(),
      })
      .where(eq(complaints.id, id))
      .returning();

    await db.insert(complaintStatusHistory).values({
      complaintId: id,
      previousStatus: complaint.status,
      newStatus: complaint.status,
      previousDepartmentId: complaint.assignedDepartmentId,
      newDepartmentId: complaint.assignedDepartmentId,
      changedByUserId: user.id,
      note: `Priority changed from ${complaint.priority} to ${parsed.data.priority}.${parsed.data.reason ? ` Reason: ${parsed.data.reason.trim()}` : ''}`,
    });

    await db.insert(auditLogs).values({
      actorUserId: user.id,
      actorRole: user.role,
      action: 'COMPLAINT_PRIORITY_UPDATED',
      entityType: 'complaint',
      entityId: complaint.referenceNumber,
      details: { from: complaint.priority, to: parsed.data.priority },
    });

    res.json({ complaint: updated });
  } catch (err) {
    handleDbError(res, err, 'Failed to update priority.');
  }
});

router.post('/complaints/:id/accept-routing', requireAuth, requireRole('officer', 'admin'), async (req: AuthRequest, res) => {
  const id = Number(req.params['id']);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: 'Invalid complaint ID.' });
    return;
  }
  try {
    const user = req.appUser!;
    const [complaint] = await db.select().from(complaints).where(eq(complaints.id, id)).limit(1);
    if (!complaint) {
      res.status(404).json({ error: 'Complaint not found.' });
      return;
    }
    if (
      user.role === 'officer' &&
      user.officerProfile?.departmentId !== complaint.assignedDepartmentId &&
      user.officerProfile?.id !== complaint.assignedOfficerId
    ) {
      res.status(403).json({ error: 'Not authorized for this department complaint.' });
      return;
    }

    const nextStatus =
      complaint.status === 'submitted' || complaint.status === 'under_review'
        ? 'in_progress'
        : complaint.status;

    const nextVerifiedStatus =
      complaint.routingBasis === 'officer_corrected' || complaint.aiRoutingVerifiedStatus === 'corrected'
        ? 'corrected'
        : 'confirmed_correct';

    await db
      .update(complaints)
      .set({
        status: nextStatus,
        aiRoutingVerifiedStatus: nextVerifiedStatus,
        needsHumanReview: false,
        updatedAt: new Date(),
      })
      .where(eq(complaints.id, id));

    await db.insert(complaintStatusHistory).values({
      complaintId: id,
      previousStatus: complaint.status,
      newStatus: nextStatus,
      previousDepartmentId: complaint.assignedDepartmentId,
      newDepartmentId: complaint.assignedDepartmentId,
      changedByUserId: user.id,
      note: 'Officer accepted the AI department recommendation and verified routing accuracy.',
    });

    await db.insert(auditLogs).values({
      actorUserId: user.id,
      actorRole: user.role,
      action: 'AI_ROUTING_ACCEPTED',
      entityType: 'complaint',
      entityId: complaint.referenceNumber,
      details: { aiRoutingVerifiedStatus: nextVerifiedStatus },
    });

    res.json({ ok: true, status: nextStatus, aiRoutingVerifiedStatus: nextVerifiedStatus });
  } catch (err) {
    handleDbError(res, err, 'Failed to accept routing.');
  }
});

// CORE INNOVATION: Officer submits AI Self-Correcting Routing Correction!
router.post('/complaints/:id/correct-routing', requireAuth, requireRole('officer', 'admin'), async (req: AuthRequest, res) => {
  const id = Number(req.params['id']);
  const schema = z.object({
    correctedDepartmentId: z.number().int().positive(),
    correctionReason: z.string().min(8).max(1000),
  });
  const parsed = schema.safeParse(req.body);
  if (!Number.isInteger(id) || !parsed.success) {
    res.status(400).json({
      error: 'Please select a valid target department and provide a clear correction reason (min 8 characters).',
    });
    return;
  }

  try {
    const user = req.appUser!;
    const [complaint] = await db.select().from(complaints).where(eq(complaints.id, id)).limit(1);
    if (!complaint) {
      res.status(404).json({ error: 'Complaint not found.' });
      return;
    }

    if (
      user.role === 'officer' &&
      user.officerProfile?.departmentId !== complaint.assignedDepartmentId &&
      user.officerProfile?.id !== complaint.assignedOfficerId
    ) {
      res.status(403).json({ error: 'Not authorized to re-route this department complaint.' });
      return;
    }

    const originalDeptId = complaint.assignedDepartmentId ?? complaint.initialAiDepartmentId;
    if (!originalDeptId) {
      res.status(400).json({ error: 'Original department is missing on this complaint.' });
      return;
    }
    if (parsed.data.correctedDepartmentId === originalDeptId) {
      res.status(400).json({ error: 'Please select a different department from the current assignment.' });
      return;
    }

    const [targetDept] = await db
      .select()
      .from(departments)
      .where(eq(departments.id, parsed.data.correctedDepartmentId))
      .limit(1);
    if (!targetDept) {
      res.status(404).json({ error: 'Target department not found.' });
      return;
    }

    // Ensure officer record exists for FK (if admin corrects directly, attach first officer or create admin profile)
    let officerId = user.officerProfile?.id ?? null;
    if (!officerId) {
      const anyOfficer = await db.select({ id: officers.id }).from(officers).limit(1);
      if (anyOfficer[0]) {
        officerId = anyOfficer[0].id;
      } else {
        res.status(400).json({ error: 'No officer profile exists to attribute this correction.' });
        return;
      }
    }

    const [pred] = await db
      .select()
      .from(aiPredictions)
      .where(eq(aiPredictions.complaintId, id))
      .orderBy(desc(aiPredictions.createdAt))
      .limit(1);

    // Save routing_feedback as PENDING — never auto-train on unverified corrections!
    const [feedback] = await db
      .insert(routingFeedback)
      .values({
        complaintId: id,
        categoryId: complaint.categoryId,
        originalDepartmentId: originalDeptId,
        correctedDepartmentId: targetDept.id,
        officerId,
        correctionReason: parsed.data.correctionReason.trim(),
        confidenceBefore: complaint.confidenceScore,
        confidenceAfter: null,
        approvalStatus: 'pending',
        localityType: complaint.localityType,
        keywords: pred?.keywords ?? [],
        complaintSnippet: complaint.originalText.slice(0, 300),
        embeddingVector: pred?.embeddingVector ?? null,
      })
      .returning();

    // Pick new officer in corrected department
    const targetOfficers = await db
      .select()
      .from(officers)
      .where(eq(officers.departmentId, targetDept.id));
    const nextOfficerId = targetOfficers[0]?.id ?? null;

    // Update complaint routing WITHOUT overwriting initialAiDepartmentId or citizenSelectedDepartmentId!
    await db
      .update(complaints)
      .set({
        assignedDepartmentId: targetDept.id,
        assignedOfficerId: nextOfficerId,
        routingBasis: 'officer_corrected',
        aiRoutingVerifiedStatus: 'corrected',
        needsHumanReview: false,
        status: 'assigned',
        assignedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(complaints.id, id));

    await db.insert(complaintStatusHistory).values({
      complaintId: id,
      previousStatus: complaint.status,
      newStatus: 'assigned',
      previousDepartmentId: originalDeptId,
      newDepartmentId: targetDept.id,
      changedByUserId: user.id,
      note: `Routing corrected to ${targetDept.name}. Reason: ${parsed.data.correctionReason.trim()} (Pending admin approval for AI learning.)`,
    });

    await db.insert(notifications).values({
      userId: complaint.citizenId,
      complaintId: id,
      title: `Department updated: ${complaint.referenceNumber}`,
      message: `Your complaint has been re-routed to ${targetDept.name} for appropriate jurisdiction action.`,
      notificationType: 'routing_correction',
    });

    await db.insert(auditLogs).values({
      actorUserId: user.id,
      actorRole: user.role,
      action: 'ROUTING_CORRECTION_SUBMITTED',
      entityType: 'routing_feedback',
      entityId: String(feedback.id),
      details: {
        complaintRef: complaint.referenceNumber,
        fromDeptId: originalDeptId,
        toDeptId: targetDept.id,
        reason: parsed.data.correctionReason.trim(),
      },
    });

    res.status(201).json({
      feedback: { ...feedback, embeddingVector: undefined },
      updatedDepartmentName: targetDept.name,
    });
  } catch (err) {
    handleDbError(res, err, 'Failed to submit routing correction.');
  }
});

// Officer resolves complaint (moves to resolved_pending_verification — NEVER closes without citizen confirmation!)
router.post(
  '/complaints/:id/resolve',
  requireAuth,
  requireRole('officer', 'admin'),
  memoryUpload.array('evidence', 3),
  async (req: AuthRequest, res) => {
    const id = Number(req.params['id']);
    const resolutionNotes = String(req.body?.resolutionNotes ?? '').trim();
    if (!Number.isInteger(id) || resolutionNotes.length < 8) {
      res.status(400).json({ error: 'Please provide clear resolution notes (minimum 8 characters).' });
      return;
    }

    try {
      const user = req.appUser!;
      const [complaint] = await db.select().from(complaints).where(eq(complaints.id, id)).limit(1);
      if (!complaint) {
        res.status(404).json({ error: 'Complaint not found.' });
        return;
      }

      let officerId = user.officerProfile?.id ?? complaint.assignedOfficerId;
      if (!officerId) {
        const anyOfficer = await db.select({ id: officers.id }).from(officers).limit(1);
        officerId = anyOfficer[0]?.id ?? null;
      }
      if (!officerId) {
        res.status(400).json({ error: 'No officer record available.' });
        return;
      }

      const evidenceIds: number[] = [];
      const files = (req.files as Express.Multer.File[]) ?? [];
      for (const f of files) {
        const saved = saveUploadedBuffer(f.buffer, f.mimetype, 'image');
        const [mRow] = await db
          .insert(complaintMedia)
          .values({
            complaintId: id,
            mediaType: 'resolution_evidence',
            fileName: f.originalname || saved.storedFileName,
            storedPath: saved.storedFileName,
            mimeType: saved.normalizedMime,
            fileSize: f.size,
            caption: 'Officer resolution evidence photograph',
            uploadedByUserId: user.id,
          })
          .returning();
        evidenceIds.push(mRow.id);
      }

      const [resRecord] = await db
        .insert(resolutionRecords)
        .values({
          complaintId: id,
          officerId,
          resolutionNotes,
          evidenceMediaIds: evidenceIds,
          verificationStatus: 'pending',
        })
        .returning();

      await db
        .update(complaints)
        .set({
          status: 'resolved_pending_verification',
          resolvedAt: new Date(),
          isOverdue: false,
          updatedAt: new Date(),
        })
        .where(eq(complaints.id, id));

      await db
        .update(escalationRecords)
        .set({ status: 'resolved', resolvedAt: new Date() })
        .where(and(eq(escalationRecords.complaintId, id), eq(escalationRecords.status, 'active')));

      await db.insert(complaintStatusHistory).values({
        complaintId: id,
        previousStatus: complaint.status,
        newStatus: 'resolved_pending_verification',
        previousDepartmentId: complaint.assignedDepartmentId,
        newDepartmentId: complaint.assignedDepartmentId,
        changedByUserId: user.id,
        note: `Marked resolved by officer; awaiting citizen verification. Notes: ${resolutionNotes}`,
      });

      await db.insert(notifications).values({
        userId: complaint.citizenId,
        complaintId: id,
        title: `Please confirm resolution: ${complaint.referenceNumber}`,
        message: 'An officer marked your grievance resolved. Please confirm Yes or No to close or reopen.',
        notificationType: 'verification',
      });

      res.status(201).json({ resolution: resRecord });
    } catch (err) {
      handleDbError(res, err, 'Failed to submit resolution.');
    }
  },
);

// Citizen verifies resolution (Yes -> close, No -> reopen with reason)
router.post('/complaints/:id/verify', requireAuth, async (req: AuthRequest, res) => {
  const id = Number(req.params['id']);
  const schema = z.object({
    isResolved: z.boolean(),
    rating: z.number().int().min(1).max(5).optional(),
    reopenReason: z.string().max(600).optional(),
    comment: z.string().max(600).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!Number.isInteger(id) || !parsed.success) {
    res.status(400).json({ error: 'Invalid verification submission.' });
    return;
  }

  try {
    const user = req.appUser!;
    const [complaint] = await db.select().from(complaints).where(eq(complaints.id, id)).limit(1);
    if (!complaint) {
      res.status(404).json({ error: 'Complaint not found.' });
      return;
    }
    if (complaint.citizenId !== user.id && user.role !== 'admin') {
      res.status(403).json({ error: 'Only the reporting citizen can verify resolution.' });
      return;
    }
    if (!parsed.data.isResolved && (!parsed.data.reopenReason || parsed.data.reopenReason.trim().length < 5)) {
      res.status(400).json({ error: 'Please explain why the issue is not resolved so it can be reopened.' });
      return;
    }

    const [latestRes] = await db
      .select()
      .from(resolutionRecords)
      .where(eq(resolutionRecords.complaintId, id))
      .orderBy(desc(resolutionRecords.markedResolvedAt))
      .limit(1);

    await db.insert(citizenFeedback).values({
      complaintId: id,
      resolutionRecordId: latestRes?.id ?? null,
      citizenId: complaint.citizenId,
      isResolved: parsed.data.isResolved,
      rating: parsed.data.rating ?? null,
      reopenReason: parsed.data.reopenReason?.trim() ?? null,
      comment: parsed.data.comment?.trim() ?? null,
    });

    if (latestRes) {
      await db
        .update(resolutionRecords)
        .set({
          verificationStatus: parsed.data.isResolved ? 'confirmed' : 'rejected',
          citizenVerifiedAt: new Date(),
        })
        .where(eq(resolutionRecords.id, latestRes.id));
    }

    const nextStatus = parsed.data.isResolved ? 'closed' : 'reopened';
    await db
      .update(complaints)
      .set({
        status: nextStatus,
        ...(parsed.data.isResolved
          ? { closedAt: new Date() }
          : { reopenCount: complaint.reopenCount + 1, slaDeadlineAt: new Date(Date.now() + 24 * 3600 * 1000) }),
        updatedAt: new Date(),
      })
      .where(eq(complaints.id, id));

    await db.insert(complaintStatusHistory).values({
      complaintId: id,
      previousStatus: complaint.status,
      newStatus: nextStatus,
      previousDepartmentId: complaint.assignedDepartmentId,
      newDepartmentId: complaint.assignedDepartmentId,
      changedByUserId: user.id,
      note: parsed.data.isResolved
        ? 'Citizen verified the issue is resolved. Complaint closed.'
        : `Citizen rejected resolution and reopened complaint. Reason: ${parsed.data.reopenReason?.trim()}`,
    });

    if (complaint.assignedOfficerId) {
      const off = await db
        .select({ userId: officers.userId })
        .from(officers)
        .where(eq(officers.id, complaint.assignedOfficerId))
        .limit(1);
      if (off[0]) {
        await db.insert(notifications).values({
          userId: off[0].userId,
          complaintId: id,
          title: parsed.data.isResolved
            ? `Resolution confirmed: ${complaint.referenceNumber}`
            : `Complaint reopened: ${complaint.referenceNumber}`,
          message: parsed.data.isResolved
            ? 'The citizen confirmed the issue has been resolved.'
            : `Reopen reason: ${parsed.data.reopenReason?.trim()}`,
          notificationType: 'verification',
        });
      }
    }

    res.json({ ok: true, status: nextStatus });
  } catch (err) {
    handleDbError(res, err, 'Failed to record verification.');
  }
});

// ============================================================
// SELF-CORRECTING ROUTING FEEDBACK & ANALYTICS
// ============================================================
router.get('/routing/feedback', requireAuth, requireRole('officer', 'admin'), async (_req, res) => {
  try {
    const [fbRows, deptRows, catRows, compRows, offRows, userRows] = await Promise.all([
      db.select().from(routingFeedback).orderBy(desc(routingFeedback.createdAt)),
      db.select().from(departments),
      db.select().from(complaintCategories),
      db.select({ id: complaints.id, referenceNumber: complaints.referenceNumber, title: complaints.title }).from(complaints),
      db.select().from(officers),
      db.select({ id: users.id, fullName: users.fullName }).from(users),
    ]);
    const deptMap = new Map(deptRows.map((d) => [d.id, d]));
    const catMap = new Map(catRows.map((c) => [c.id, c]));
    const compMap = new Map(compRows.map((c) => [c.id, c]));
    const offMap = new Map(offRows.map((o) => [o.id, o]));
    const userMap = new Map(userRows.map((u) => [u.id, u]));

    res.json({
      feedback: fbRows.map((f) => ({
        ...f,
        embeddingVector: undefined,
        hasEmbedding: Array.isArray(f.embeddingVector) && f.embeddingVector.length > 0,
        complaintRef: compMap.get(f.complaintId)?.referenceNumber ?? `#${f.complaintId}`,
        complaintTitle: compMap.get(f.complaintId)?.title ?? '',
        categoryName: f.categoryId ? (catMap.get(f.categoryId)?.name ?? 'General') : 'General',
        originalDepartmentName: deptMap.get(f.originalDepartmentId)?.name ?? 'Unknown',
        correctedDepartmentName: deptMap.get(f.correctedDepartmentId)?.name ?? 'Unknown',
        officerName: userMap.get(offMap.get(f.officerId)?.userId ?? -1)?.fullName ?? 'Officer',
      })),
    });
  } catch (err) {
    handleDbError(res, err, 'Failed to load routing feedback.');
  }
});

// Admin approves/rejects officer routing correction for AI Self-Correction learning!
router.post('/routing/feedback/:id/review', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  const id = Number(req.params['id']);
  const schema = z.object({
    decision: z.enum(['approved', 'rejected']),
    adminNote: z.string().max(600).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!Number.isInteger(id) || !parsed.success) {
    res.status(400).json({ error: 'Invalid review decision.' });
    return;
  }

  try {
    const [fb] = await db.select().from(routingFeedback).where(eq(routingFeedback.id, id)).limit(1);
    if (!fb) {
      res.status(404).json({ error: 'Routing feedback record not found.' });
      return;
    }

    let embeddingVector = fb.embeddingVector;
    // Generate embedding when approving if missing so future semantic lookups immediately match it
    if (parsed.data.decision === 'approved' && (!embeddingVector || embeddingVector.length === 0)) {
      embeddingVector = await computeTextEmbedding(`${fb.complaintSnippet} ${fb.keywords.join(' ')}`);
    }

    const [updated] = await db
      .update(routingFeedback)
      .set({
        approvalStatus: parsed.data.decision,
        reviewedByUserId: req.appUser!.id,
        reviewedAt: new Date(),
        adminNote: parsed.data.adminNote?.trim() ?? null,
        confidenceAfter: parsed.data.decision === 'approved' ? 0.92 : fb.confidenceAfter,
        embeddingVector,
      })
      .where(eq(routingFeedback.id, id))
      .returning();

    await db.insert(auditLogs).values({
      actorUserId: req.appUser!.id,
      actorRole: req.appUser!.role,
      action:
        parsed.data.decision === 'approved'
          ? 'ROUTING_FEEDBACK_APPROVED_FOR_AI'
          : 'ROUTING_FEEDBACK_REJECTED',
      entityType: 'routing_feedback',
      entityId: String(id),
      details: {
        complaintId: fb.complaintId,
        decision: parsed.data.decision,
        hasEmbedding: Boolean(embeddingVector && embeddingVector.length > 0),
      },
    });

    res.json({
      feedback: {
        ...updated,
        embeddingVector: undefined,
        hasEmbedding: Boolean(updated.embeddingVector && updated.embeddingVector.length > 0),
      },
    });
  } catch (err) {
    handleDbError(res, err, 'Failed to review routing feedback.');
  }
});

router.get('/routing/analytics', requireAuth, requireRole('officer', 'admin'), async (_req, res) => {
  try {
    const [allComplaints, fbRows, deptRows, catRows] = await Promise.all([
      db.select().from(complaints),
      db.select().from(routingFeedback),
      db.select().from(departments),
      db.select().from(complaintCategories),
    ]);

    const deptMap = new Map(deptRows.map((d) => [d.id, d]));
    const catMap = new Map(catRows.map((c) => [c.id, c]));

    const totalRecommendations = allComplaints.length;
    const correctedCases = fbRows.length;
    const approvedCount = fbRows.filter((f) => f.approvalStatus === 'approved').length;
    const pendingCount = fbRows.filter((f) => f.approvalStatus === 'pending').length;
    const rejectedCount = fbRows.filter((f) => f.approvalStatus === 'rejected').length;
    const selfCorrectedAppliedCount = allComplaints.filter(
      (c) => c.routingBasis === 'self_corrected_feedback',
    ).length;
    const totalTimesRuleApplied = fbRows.reduce((acc, f) => acc + f.timesApplied, 0);

    const confirmedCorrectCount = allComplaints.filter(
      (c) => c.aiRoutingVerifiedStatus === 'confirmed_correct',
    ).length;
    const correctedVerifiedCount = allComplaints.filter(
      (c) => c.aiRoutingVerifiedStatus === 'corrected',
    ).length;
    const verifiedRoutingTotal = confirmedCorrectCount + correctedVerifiedCount;
    const unverifiedRoutingCount = Math.max(0, totalRecommendations - verifiedRoutingTotal);
    const routingAccuracyPercentage =
      verifiedRoutingTotal > 0
        ? Number(((confirmedCorrectCount / verifiedRoutingTotal) * 100).toFixed(1))
        : null;
    const incorrectRoutingPercentage =
      verifiedRoutingTotal > 0
        ? Number(((correctedVerifiedCount / verifiedRoutingTotal) * 100).toFixed(1))
        : 0;

    // Department-wise correction statistics
    const deptStatsMap = new Map<string, { department: string; misroutedFrom: number; correctedTo: number }>();
    for (const f of fbRows) {
      const fromName = deptMap.get(f.originalDepartmentId)?.name ?? 'Unknown';
      const toName = deptMap.get(f.correctedDepartmentId)?.name ?? 'Unknown';
      if (!deptStatsMap.has(fromName)) {
        deptStatsMap.set(fromName, { department: fromName, misroutedFrom: 0, correctedTo: 0 });
      }
      if (!deptStatsMap.has(toName)) {
        deptStatsMap.set(toName, { department: toName, misroutedFrom: 0, correctedTo: 0 });
      }
      deptStatsMap.get(fromName)!.misroutedFrom += 1;
      deptStatsMap.get(toName)!.correctedTo += 1;
    }

    // Most frequently misrouted categories
    const catStatsMap = new Map<string, number>();
    for (const f of fbRows) {
      const cname = f.categoryId ? (catMap.get(f.categoryId)?.name ?? 'General') : 'General';
      catStatsMap.set(cname, (catStatsMap.get(cname) ?? 0) + 1);
    }

    res.json({
      totalRecommendations,
      correctedCases,
      confirmedCorrectCount,
      correctedVerifiedCount,
      verifiedRoutingTotal,
      unverifiedRoutingCount,
      approvedCount,
      pendingCount,
      rejectedCount,
      incorrectRoutingPercentage,
      routingAccuracyPercentage,
      routingAccuracyState: verifiedRoutingTotal > 0 ? 'verified' : 'insufficient_data',
      selfCorrectedAppliedCount,
      totalTimesRuleApplied,
      departmentStats: Array.from(deptStatsMap.values()),
      misroutedCategories: Array.from(catStatsMap.entries()).map(([category, count]) => ({
        category,
        count,
      })),
      lastUpdatedAt: new Date().toISOString(),
    });
  } catch (err) {
    handleDbError(res, err, 'Failed to load routing analytics.');
  }
});

// ============================================================
// DUPLICATE COMPLAINT GROUPS
// ============================================================
router.get('/duplicates', requireAuth, requireRole('officer', 'admin'), async (_req, res) => {
  try {
    const [groups, members, compRows, catRows] = await Promise.all([
      db.select().from(duplicateGroups).orderBy(desc(duplicateGroups.createdAt)),
      db.select().from(duplicateGroupMembers),
      db.select().from(complaints),
      db.select().from(complaintCategories),
    ]);
    const compMap = new Map(compRows.map((c) => [c.id, c]));
    const catMap = new Map(catRows.map((c) => [c.id, c]));

    res.json({
      groups: groups.map((g) => ({
        ...g,
        categoryName: g.categoryId ? (catMap.get(g.categoryId)?.name ?? 'General') : 'General',
        members: members
          .filter((m) => m.groupId === g.id)
          .map((m) => {
            const c = compMap.get(m.complaintId);
            return {
              ...m,
              referenceNumber: c?.referenceNumber ?? `#${m.complaintId}`,
              title: c?.title ?? '',
              originalLanguage: c?.originalLanguage ?? 'en',
              originalText: c?.originalText ?? '',
              translatedText: c?.translatedText ?? null,
              status: c?.status ?? 'submitted',
              wardOrVillage: c?.wardOrVillage ?? null,
              isDemo: c?.isDemo ?? false,
            };
          }),
      })),
    });
  } catch (err) {
    handleDbError(res, err, 'Failed to load duplicate groups.');
  }
});

router.post('/duplicates/:id/review', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  const id = Number(req.params['id']);
  const schema = z.object({ decision: z.enum(['confirmed', 'rejected']) });
  const parsed = schema.safeParse(req.body);
  if (!Number.isInteger(id) || !parsed.success) {
    res.status(400).json({ error: 'Invalid duplicate review decision.' });
    return;
  }
  try {
    await db
      .update(duplicateGroups)
      .set({
        confirmationStatus: parsed.data.decision,
        reviewedByUserId: req.appUser!.id,
        updatedAt: new Date(),
      })
      .where(eq(duplicateGroups.id, id));
    await db.insert(auditLogs).values({
      actorUserId: req.appUser!.id,
      actorRole: req.appUser!.role,
      action: `DUPLICATE_GROUP_${parsed.data.decision.toUpperCase()}`,
      entityType: 'duplicate_group',
      entityId: String(id),
      details: { decision: parsed.data.decision },
    });
    res.json({ ok: true });
  } catch (err) {
    handleDbError(res, err, 'Failed to review duplicate group.');
  }
});

// ============================================================
// NOTIFICATIONS
// ============================================================
router.get('/notifications', requireAuth, async (req: AuthRequest, res) => {
  try {
    const rows = await db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, req.appUser!.id))
      .orderBy(desc(notifications.createdAt))
      .limit(50);
    res.json({ notifications: rows });
  } catch (err) {
    handleDbError(res, err, 'Failed to load notifications.');
  }
});

router.post('/notifications/:id/read', requireAuth, async (req: AuthRequest, res) => {
  const id = Number(req.params['id']);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: 'Invalid notification ID.' });
    return;
  }
  try {
    await db
      .update(notifications)
      .set({ isRead: true })
      .where(and(eq(notifications.id, id), eq(notifications.userId, req.appUser!.id)));
    res.json({ ok: true });
  } catch (err) {
    handleDbError(res, err, 'Failed to mark notification read.');
  }
});

router.post('/notifications/read-all', requireAuth, async (req: AuthRequest, res) => {
  try {
    await db
      .update(notifications)
      .set({ isRead: true })
      .where(eq(notifications.userId, req.appUser!.id));
    res.json({ ok: true });
  } catch (err) {
    handleDbError(res, err, 'Failed to update notifications.');
  }
});

// ============================================================
// ADMIN DASHBOARD, REAL ANALYTICS & MANAGEMENT
// ============================================================
router.get('/admin/analytics', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    const includeDemo = req.query['includeDemo'] !== 'false';
    const [allComplaintsRaw, deptRows, catRows, fbRowsRaw, dupRowsRaw, escRowsRaw, workUpdatesRaw] = await Promise.all([
      db.select().from(complaints),
      db.select().from(departments),
      db.select().from(complaintCategories),
      db.select().from(routingFeedback),
      db.select().from(duplicateGroups),
      db.select().from(escalationRecords),
      db.select({ id: officerWorkUpdates.id, complaintId: officerWorkUpdates.complaintId }).from(officerWorkUpdates),
    ]);

    const allComplaints = includeDemo
      ? allComplaintsRaw
      : allComplaintsRaw.filter((c) => !c.isDemo);
    const complaintIdSet = new Set(allComplaints.map((c) => c.id));
    const fbRows = includeDemo
      ? fbRowsRaw
      : fbRowsRaw.filter((f) => complaintIdSet.has(f.complaintId));
    const dupRows = includeDemo
      ? dupRowsRaw
      : dupRowsRaw.filter((d) => complaintIdSet.has(d.canonicalComplaintId));
    const escRows = includeDemo
      ? escRowsRaw
      : escRowsRaw.filter((e) => complaintIdSet.has(e.complaintId));
    const workUpdatesCount = workUpdatesRaw.filter((w) => complaintIdSet.has(w.complaintId)).length;

    const deptMap = new Map(deptRows.map((d) => [d.id, d]));
    const catMap = new Map(catRows.map((c) => [c.id, c]));

    const activeStatuses = ['submitted', 'under_review', 'assigned', 'in_progress', 'reopened', 'escalated'];
    const nowMs = Date.now();

    const totalComplaints = allComplaints.length;
    const demoCount = allComplaintsRaw.filter((c) => c.isDemo).length;
    const liveCount = allComplaintsRaw.length - demoCount;
    const pendingComplaints = allComplaints.filter((c) => activeStatuses.includes(c.status)).length;
    const resolvedComplaints = allComplaints.filter((c) =>
      ['resolved_pending_verification', 'closed'].includes(c.status),
    ).length;
    const criticalComplaints = allComplaints.filter((c) => c.priority === 'critical').length;
    const overdueComplaints = allComplaints.filter(
      (c) =>
        activeStatuses.includes(c.status) &&
        (c.isOverdue || (c.slaDeadlineAt !== null && new Date(c.slaDeadlineAt).getTime() < nowMs)),
    ).length;

    const departmentMismatchCount = allComplaints.filter((c) => c.departmentMismatchFlag).length;

    // Honest AI Routing Accuracy: ONLY count verified outcomes (confirmed_correct + corrected)
    const confirmedCorrectCount = allComplaints.filter(
      (c) => c.aiRoutingVerifiedStatus === 'confirmed_correct',
    ).length;
    const correctedCount = allComplaints.filter(
      (c) => c.aiRoutingVerifiedStatus === 'corrected',
    ).length;
    const verifiedRoutingTotal = confirmedCorrectCount + correctedCount;
    const unverifiedRoutingCount = Math.max(0, totalComplaints - verifiedRoutingTotal);
    const routingAccuracyPct =
      verifiedRoutingTotal > 0
        ? Number(((confirmedCorrectCount / verifiedRoutingTotal) * 100).toFixed(1))
        : null;
    const routingAccuracyState = verifiedRoutingTotal > 0 ? 'verified' : 'insufficient_data';

    // Average resolution time ONLY from valid resolved timestamps (resolvedAt >= createdAt)
    const resolvedDurations = allComplaints
      .filter(
        (c) =>
          c.resolvedAt !== null &&
          new Date(c.resolvedAt).getTime() >= new Date(c.createdAt).getTime(),
      )
      .map((c) => (new Date(c.resolvedAt!).getTime() - new Date(c.createdAt).getTime()) / (1000 * 3600));
    const avgResolutionHours =
      resolvedDurations.length > 0
        ? Number((resolvedDurations.reduce((a, b) => a + b, 0) / resolvedDurations.length).toFixed(1))
        : null;

    // Department distribution
    const byDept = new Map<string, number>();
    const byCat = new Map<string, number>();
    const byPriority = new Map<string, number>([
      ['critical', 0],
      ['high', 0],
      ['medium', 0],
      ['low', 0],
    ]);
    const byLanguage = new Map<string, number>();

    for (const c of allComplaints) {
      const dName = c.assignedDepartmentId
        ? (deptMap.get(c.assignedDepartmentId)?.name ?? 'Unassigned / Manual Review')
        : 'Unassigned / Manual Review';
      const cName = c.categoryId ? (catMap.get(c.categoryId)?.name ?? 'Other') : 'Other';
      byDept.set(dName, (byDept.get(dName) ?? 0) + 1);
      byCat.set(cName, (byCat.get(cName) ?? 0) + 1);
      byPriority.set(c.priority, (byPriority.get(c.priority) ?? 0) + 1);
      byLanguage.set(c.originalLanguage, (byLanguage.get(c.originalLanguage) ?? 0) + 1);
    }

    const geoPoints = allComplaints
      .filter((c) => c.latitude !== null && c.longitude !== null)
      .map((c) => ({
        id: c.id,
        referenceNumber: c.referenceNumber,
        title: c.title,
        priority: c.priority,
        status: c.status,
        latitude: c.latitude!,
        longitude: c.longitude!,
        wardOrVillage: c.wardOrVillage,
        departmentName: c.assignedDepartmentId
          ? (deptMap.get(c.assignedDepartmentId)?.name ?? 'Unassigned / Manual Review')
          : 'Unassigned / Manual Review',
        isDemo: c.isDemo,
      }));

    res.json({
      includeDemo,
      lastUpdatedAt: new Date().toISOString(),
      kpis: {
        totalComplaints,
        liveComplaints: liveCount,
        demoComplaints: demoCount,
        pendingComplaints,
        resolvedComplaints,
        criticalComplaints,
        overdueComplaints,
        duplicateGroupsCount: dupRows.length,
        activeEscalations: escRows.filter((e) => e.status === 'active').length,
        routingCorrections: fbRows.length,
        approvedFeedbackCount: fbRows.filter((f) => f.approvalStatus === 'approved').length,
        pendingFeedbackCount: fbRows.filter((f) => f.approvalStatus === 'pending').length,
        confirmedCorrectCount,
        correctedVerifiedCount: correctedCount,
        verifiedRoutingTotal,
        unverifiedRoutingCount,
        routingAccuracyPct,
        routingAccuracyState,
        avgResolutionHours,
        resolvedWithTimestampCount: resolvedDurations.length,
        departmentMismatchCount,
        workUpdatesCount,
      },
      departmentDistribution: Array.from(byDept.entries())
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => b.count - a.count),
      categoryDistribution: Array.from(byCat.entries())
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => b.count - a.count),
      priorityDistribution: Array.from(byPriority.entries()).map(([name, count]) => ({ name, count })),
      languageDistribution: Array.from(byLanguage.entries()).map(([language, count]) => ({ language, count })),
      geoPoints,
    });
  } catch (err) {
    handleDbError(res, err, 'Failed to load admin analytics.');
  }
});

router.get('/admin/users', requireAuth, requireRole('admin'), async (_req, res) => {
  try {
    const [userRows, officerRows, deptRows] = await Promise.all([
      db.select().from(users).orderBy(desc(users.createdAt)),
      db.select().from(officers),
      db.select().from(departments),
    ]);
    const officerByUser = new Map(officerRows.map((o) => [o.userId, o]));
    const deptMap = new Map(deptRows.map((d) => [d.id, d]));

    res.json({
      users: userRows.map((u) => {
        const off = officerByUser.get(u.id);
        return {
          ...u,
          officer: off
            ? {
                ...off,
                departmentName: deptMap.get(off.departmentId)?.name ?? 'Unknown',
              }
            : null,
        };
      }),
    });
  } catch (err) {
    handleDbError(res, err, 'Failed to load users.');
  }
});

router.patch('/admin/users/:id/role', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  const userId = Number(req.params['id']);
  const schema = z.object({
    role: z.enum(['citizen', 'officer', 'admin']),
    departmentId: z.number().int().positive().optional(),
    designation: z.string().max(120).optional(),
    jurisdictionZone: z.string().max(120).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!Number.isInteger(userId) || !parsed.success) {
    res.status(400).json({ error: 'Invalid role assignment payload.' });
    return;
  }

  try {
    await db
      .update(users)
      .set({ role: parsed.data.role, updatedAt: new Date() })
      .where(eq(users.id, userId));

    if (parsed.data.role === 'officer' && parsed.data.departmentId) {
      const code = `OF-${1000 + userId}`;
      await db
        .insert(officers)
        .values({
          userId,
          departmentId: parsed.data.departmentId,
          employeeCode: code,
          designation: parsed.data.designation ?? 'Department Officer',
          jurisdictionZone: parsed.data.jurisdictionZone ?? 'General Zone',
          jurisdictionType: 'all',
        })
        .onConflictDoUpdate({
          target: officers.userId,
          set: {
            departmentId: parsed.data.departmentId,
            ...(parsed.data.designation ? { designation: parsed.data.designation } : {}),
            ...(parsed.data.jurisdictionZone ? { jurisdictionZone: parsed.data.jurisdictionZone } : {}),
          },
        });
    }

    await db.insert(auditLogs).values({
      actorUserId: req.appUser!.id,
      actorRole: req.appUser!.role,
      action: 'USER_ROLE_UPDATED',
      entityType: 'user',
      entityId: String(userId),
      details: { role: parsed.data.role, departmentId: parsed.data.departmentId ?? null },
    });

    res.json({ ok: true });
  } catch (err) {
    handleDbError(res, err, 'Failed to update user role.');
  }
});

router.post('/admin/departments', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  const schema = z.object({
    code: z.string().min(2).max(20).transform((s) => s.toUpperCase().replace(/[^A-Z0-9_]/g, '_')),
    name: z.string().min(3).max(120),
    description: z.string().max(400).optional(),
    jurisdictionScope: z.enum(['all', 'urban_municipal', 'rural_village', 'highway_major']).default('all'),
    defaultSlaHours: z.number().int().min(1).max(720).default(72),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid department details.' });
    return;
  }
  try {
    const [dept] = await db.insert(departments).values(parsed.data).returning();
    await db.insert(auditLogs).values({
      actorUserId: req.appUser!.id,
      actorRole: 'admin',
      action: 'DEPARTMENT_CREATED',
      entityType: 'department',
      entityId: dept.code,
      details: { name: dept.name },
    });
    res.status(201).json({ department: dept });
  } catch (err) {
    handleDbError(res, err, 'Failed to create department.');
  }
});

router.post('/admin/mappings', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  const schema = z.object({
    categoryId: z.number().int().positive(),
    departmentId: z.number().int().positive(),
    jurisdictionType: z.enum(['all', 'rural_village', 'urban_municipal', 'highway_major']),
    keywordPattern: z.string().max(300).optional(),
    priorityWeight: z.number().int().min(1).max(100).default(15),
    notes: z.string().max(400).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid jurisdiction mapping.' });
    return;
  }
  try {
    const [mapping] = await db
      .insert(departmentMappings)
      .values({
        ...parsed.data,
        keywordPattern: parsed.data.keywordPattern ?? '',
        notes: parsed.data.notes ?? '',
      })
      .returning();
    res.status(201).json({ mapping });
  } catch (err) {
    handleDbError(res, err, 'Failed to create mapping.');
  }
});

router.delete('/admin/mappings/:id', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  const id = Number(req.params['id']);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: 'Invalid mapping ID.' });
    return;
  }
  try {
    await db.delete(departmentMappings).where(eq(departmentMappings.id, id));
    res.json({ ok: true });
  } catch (err) {
    handleDbError(res, err, 'Failed to delete mapping.');
  }
});

router.patch('/admin/escalation-rules/:id', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  const id = Number(req.params['id']);
  const schema = z.object({
    slaHours: z.number().int().min(1).max(720),
    escalateAfterHours: z.number().int().min(1).max(720),
    notifySenior: z.boolean(),
    isActive: z.boolean(),
  });
  const parsed = schema.safeParse(req.body);
  if (!Number.isInteger(id) || !parsed.success) {
    res.status(400).json({ error: 'Invalid escalation rule.' });
    return;
  }
  try {
    const [updated] = await db
      .update(escalationRules)
      .set({ ...parsed.data, updatedAt: new Date() })
      .where(eq(escalationRules.id, id))
      .returning();
    res.json({ rule: updated });
  } catch (err) {
    handleDbError(res, err, 'Failed to update escalation rule.');
  }
});

router.post('/admin/escalations/run', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  try {
    const summary = await runEscalationSweep(req.appUser!.id);
    res.json(summary);
  } catch (err) {
    handleDbError(res, err, 'Failed to run escalation check.');
  }
});

router.get('/admin/audit-logs', requireAuth, requireRole('admin'), async (_req, res) => {
  try {
    const [logs, userRows] = await Promise.all([
      db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(100),
      db.select({ id: users.id, fullName: users.fullName, email: users.email }).from(users),
    ]);
    const userMap = new Map(userRows.map((u) => [u.id, u]));
    res.json({
      logs: logs.map((l) => ({
        ...l,
        actorName: l.actorUserId ? (userMap.get(l.actorUserId)?.fullName ?? 'User') : 'System',
      })),
    });
  } catch (err) {
    handleDbError(res, err, 'Failed to load audit logs.');
  }
});

export default router;
