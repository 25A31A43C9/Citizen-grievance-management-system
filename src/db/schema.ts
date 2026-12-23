// src/db/schema.ts
import {
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

// 1. users
export const users = pgTable(
  'users',
  {
    id: serial('id').primaryKey(),
    uid: text('uid').notNull().unique(),
    email: text('email').notNull(),
    fullName: text('full_name').notNull(),
    role: text('role').notNull().default('citizen'), // citizen | officer | admin
    preferredLanguage: text('preferred_language').notNull().default('en'),
    phone: text('phone'),
    isDemo: boolean('is_demo').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [index('users_email_idx').on(t.email), index('users_role_idx').on(t.role)],
);

// 2. departments
export const departments = pgTable('departments', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  jurisdictionScope: text('jurisdiction_scope').notNull().default('all'), // urban_municipal | rural_village | highway_major | all
  contactEmail: text('contact_email'),
  defaultSlaHours: integer('default_sla_hours').notNull().default(72),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 3. citizen_profiles
export const citizenProfiles = pgTable('citizen_profiles', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  preferredLanguage: text('preferred_language').notNull().default('en'),
  defaultWard: text('default_ward'),
  defaultLocality: text('default_locality'),
  localityType: text('locality_type').notNull().default('urban_municipal'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 4. officers
export const officers = pgTable(
  'officers',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull()
      .unique(),
    departmentId: integer('department_id')
      .references(() => departments.id)
      .notNull(),
    employeeCode: text('employee_code').notNull().unique(),
    designation: text('designation').notNull().default('Field Officer'),
    jurisdictionZone: text('jurisdiction_zone').notNull().default('Central Zone'),
    jurisdictionType: text('jurisdiction_type').notNull().default('all'), // urban_municipal | rural_village | highway_major | all
    isSenior: boolean('is_senior').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('officers_department_idx').on(t.departmentId)],
);

// 5. complaint_categories
export const complaintCategories = pgTable('complaint_categories', {
  id: serial('id').primaryKey(),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  defaultDepartmentId: integer('default_department_id').references(() => departments.id),
  defaultSlaHours: integer('default_sla_hours').notNull().default(72),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 6. complaints
export const complaints = pgTable(
  'complaints',
  {
    id: serial('id').primaryKey(),
    referenceNumber: text('reference_number').notNull().unique(),
    citizenId: integer('citizen_id')
      .references(() => users.id)
      .notNull(),
    title: text('title').notNull(),
    originalText: text('original_text').notNull(),
    originalLanguage: text('original_language').notNull().default('en'),
    translatedText: text('translated_text'),
    categoryId: integer('category_id').references(() => complaintCategories.id),
    initialAiDepartmentId: integer('initial_ai_department_id').references(() => departments.id),
    citizenSelectedDepartmentId: integer('citizen_selected_department_id').references(() => departments.id),
    departmentMismatchFlag: boolean('department_mismatch_flag').notNull().default(false),
    departmentVerificationStatus: text('department_verification_status').notNull().default('not_specified'), // not_specified | matched | mismatch | ai_unavailable
    departmentVerificationNote: text('department_verification_note'),
    aiRoutingVerifiedStatus: text('ai_routing_verified_status').notNull().default('unverified'), // unverified | confirmed_correct | corrected
    assignedDepartmentId: integer('assigned_department_id').references(() => departments.id),
    assignedOfficerId: integer('assigned_officer_id').references(() => officers.id),
    submissionChannel: text('submission_channel').notNull().default('text'), // text | voice | image | camera
    status: text('status').notNull().default('submitted'), // submitted | under_review | assigned | in_progress | resolved_pending_verification | closed | reopened | escalated
    priority: text('priority').notNull().default('medium'), // critical | high | medium | low
    priorityReasons: jsonb('priority_reasons').$type<string[]>().notNull().default([]),
    confidenceScore: doublePrecision('confidence_score'),
    routingBasis: text('routing_basis').notNull().default('ai_model'), // ai_model | self_corrected_feedback | jurisdiction_mapping | human_review | officer_corrected
    appliedFeedbackId: integer('applied_feedback_id'),
    needsHumanReview: boolean('needs_human_review').notNull().default(false),
    aiStatus: text('ai_status').notNull().default('completed'), // completed | low_confidence | error
    aiError: text('ai_error'),
    isOverdue: boolean('is_overdue').notNull().default(false),
    slaDeadlineAt: timestamp('sla_deadline_at'),
    assignedAt: timestamp('assigned_at'),
    resolvedAt: timestamp('resolved_at'),
    closedAt: timestamp('closed_at'),
    reopenCount: integer('reopen_count').notNull().default(0),
    addressLabel: text('address_label'),
    localityType: text('locality_type').notNull().default('unknown'), // rural_village | urban_municipal | highway_major | unknown
    wardOrVillage: text('ward_or_village'),
    latitude: doublePrecision('latitude'),
    longitude: doublePrecision('longitude'),
    isDemo: boolean('is_demo').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    index('complaints_citizen_idx').on(t.citizenId),
    index('complaints_dept_idx').on(t.assignedDepartmentId),
    index('complaints_status_idx').on(t.status),
    index('complaints_priority_idx').on(t.priority),
    index('complaints_category_idx').on(t.categoryId),
    index('complaints_created_idx').on(t.createdAt),
  ],
);

// 7. complaint_media
export const complaintMedia = pgTable(
  'complaint_media',
  {
    id: serial('id').primaryKey(),
    complaintId: integer('complaint_id')
      .references(() => complaints.id, { onDelete: 'cascade' })
      .notNull(),
    mediaType: text('media_type').notNull().default('image'), // image | camera | audio | resolution_evidence
    fileName: text('file_name').notNull(),
    storedPath: text('stored_path').notNull(),
    mimeType: text('mime_type').notNull(),
    fileSize: integer('file_size').notNull(),
    caption: text('caption'),
    aiAnalysis: jsonb('ai_analysis').$type<{
      visibleIssues?: string[];
      summary?: string;
      evidenceSufficient?: boolean;
      recommendedCategorySlug?: string | null;
      notes?: string;
      error?: string;
    } | null>(),
    aiConfidence: doublePrecision('ai_confidence'),
    uploadedByUserId: integer('uploaded_by_user_id')
      .references(() => users.id)
      .notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('media_complaint_idx').on(t.complaintId)],
);

// 8. voice_transcriptions
export const voiceTranscriptions = pgTable(
  'voice_transcriptions',
  {
    id: serial('id').primaryKey(),
    complaintId: integer('complaint_id').references(() => complaints.id, { onDelete: 'cascade' }),
    mediaId: integer('media_id').references(() => complaintMedia.id, { onDelete: 'set null' }),
    detectedLanguage: text('detected_language').notNull().default('unknown'),
    originalTranscript: text('original_transcript').notNull(),
    englishTranslation: text('english_translation'),
    confidenceScore: doublePrecision('confidence_score'),
    modelUsed: text('model_used').notNull(),
    status: text('status').notNull().default('completed'), // completed | error
    errorMessage: text('error_message'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('voice_complaint_idx').on(t.complaintId)],
);

// 9. ai_predictions
export const aiPredictions = pgTable(
  'ai_predictions',
  {
    id: serial('id').primaryKey(),
    complaintId: integer('complaint_id')
      .references(() => complaints.id, { onDelete: 'cascade' })
      .notNull(),
    modelName: text('model_name').notNull(),
    detectedLanguage: text('detected_language').notNull().default('en'),
    translatedText: text('translated_text'),
    predictedCategoryId: integer('predicted_category_id').references(() => complaintCategories.id),
    predictedDepartmentId: integer('predicted_department_id').references(() => departments.id),
    confidenceScore: doublePrecision('confidence_score'),
    priorityRecommendation: text('priority_recommendation').notNull().default('medium'),
    priorityReasons: jsonb('priority_reasons').$type<string[]>().notNull().default([]),
    keywords: jsonb('keywords').$type<string[]>().notNull().default([]),
    reasoningSummary: text('reasoning_summary').notNull().default(''),
    routingBasis: text('routing_basis').notNull().default('ai_model'),
    appliedFeedbackIds: jsonb('applied_feedback_ids').$type<number[]>().notNull().default([]),
    embeddingVector: jsonb('embedding_vector').$type<number[] | null>(),
    rawStatus: text('raw_status').notNull().default('completed'), // completed | low_confidence | error
    errorMessage: text('error_message'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('ai_pred_complaint_idx').on(t.complaintId)],
);

// 10. duplicate_groups
export const duplicateGroups = pgTable('duplicate_groups', {
  id: serial('id').primaryKey(),
  canonicalComplaintId: integer('canonical_complaint_id')
    .references(() => complaints.id, { onDelete: 'cascade' })
    .notNull(),
  categoryId: integer('category_id').references(() => complaintCategories.id),
  title: text('title').notNull(),
  summary: text('summary').notNull().default(''),
  similarityScore: doublePrecision('similarity_score').notNull().default(0),
  confirmationStatus: text('confirmation_status').notNull().default('pending'), // pending | confirmed | rejected
  reviewedByUserId: integer('reviewed_by_user_id').references(() => users.id),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 11. duplicate_group_members
export const duplicateGroupMembers = pgTable(
  'duplicate_group_members',
  {
    id: serial('id').primaryKey(),
    groupId: integer('group_id')
      .references(() => duplicateGroups.id, { onDelete: 'cascade' })
      .notNull(),
    complaintId: integer('complaint_id')
      .references(() => complaints.id, { onDelete: 'cascade' })
      .notNull(),
    similarityScore: doublePrecision('similarity_score').notNull().default(0),
    distanceKm: doublePrecision('distance_km'),
    isCanonical: boolean('is_canonical').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [uniqueIndex('dup_group_member_unique').on(t.groupId, t.complaintId)],
);

// 12. department_mappings
export const departmentMappings = pgTable(
  'department_mappings',
  {
    id: serial('id').primaryKey(),
    categoryId: integer('category_id')
      .references(() => complaintCategories.id, { onDelete: 'cascade' })
      .notNull(),
    departmentId: integer('department_id')
      .references(() => departments.id, { onDelete: 'cascade' })
      .notNull(),
    jurisdictionType: text('jurisdiction_type').notNull().default('all'), // rural_village | urban_municipal | highway_major | all
    keywordPattern: text('keyword_pattern').notNull().default(''),
    priorityWeight: integer('priority_weight').notNull().default(10),
    notes: text('notes').notNull().default(''),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('dept_map_category_idx').on(t.categoryId)],
);

// 13. routing_feedback (CORE INNOVATION: AI Self-Correcting Complaint Routing)
export const routingFeedback = pgTable(
  'routing_feedback',
  {
    id: serial('id').primaryKey(),
    complaintId: integer('complaint_id')
      .references(() => complaints.id, { onDelete: 'cascade' })
      .notNull(),
    categoryId: integer('category_id').references(() => complaintCategories.id),
    originalDepartmentId: integer('original_department_id')
      .references(() => departments.id)
      .notNull(),
    correctedDepartmentId: integer('corrected_department_id')
      .references(() => departments.id)
      .notNull(),
    officerId: integer('officer_id')
      .references(() => officers.id)
      .notNull(),
    correctionReason: text('correction_reason').notNull(),
    confidenceBefore: doublePrecision('confidence_before'),
    confidenceAfter: doublePrecision('confidence_after'),
    approvalStatus: text('approval_status').notNull().default('pending'), // pending | approved | rejected
    reviewedByUserId: integer('reviewed_by_user_id').references(() => users.id),
    reviewedAt: timestamp('reviewed_at'),
    adminNote: text('admin_note'),
    localityType: text('locality_type').notNull().default('unknown'),
    keywords: jsonb('keywords').$type<string[]>().notNull().default([]),
    complaintSnippet: text('complaint_snippet').notNull().default(''),
    embeddingVector: jsonb('embedding_vector').$type<number[] | null>(),
    timesApplied: integer('times_applied').notNull().default(0),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    index('routing_fb_complaint_idx').on(t.complaintId),
    index('routing_fb_status_idx').on(t.approvalStatus),
    index('routing_fb_orig_dept_idx').on(t.originalDepartmentId),
    index('routing_fb_corr_dept_idx').on(t.correctedDepartmentId),
  ],
);

// 14. complaint_status_history
export const complaintStatusHistory = pgTable(
  'complaint_status_history',
  {
    id: serial('id').primaryKey(),
    complaintId: integer('complaint_id')
      .references(() => complaints.id, { onDelete: 'cascade' })
      .notNull(),
    previousStatus: text('previous_status'),
    newStatus: text('new_status').notNull(),
    previousDepartmentId: integer('previous_department_id').references(() => departments.id),
    newDepartmentId: integer('new_department_id').references(() => departments.id),
    changedByUserId: integer('changed_by_user_id').references(() => users.id),
    note: text('note').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('status_hist_complaint_idx').on(t.complaintId)],
);

// 15. escalation_rules (configurable deadlines)
export const escalationRules = pgTable('escalation_rules', {
  id: serial('id').primaryKey(),
  priority: text('priority').notNull().unique(), // critical | high | medium | low
  slaHours: integer('sla_hours').notNull(),
  escalateAfterHours: integer('escalate_after_hours').notNull(),
  notifySenior: boolean('notify_senior').notNull().default(true),
  isActive: boolean('is_active').notNull().default(true),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 16. escalation_records
export const escalationRecords = pgTable(
  'escalation_records',
  {
    id: serial('id').primaryKey(),
    complaintId: integer('complaint_id')
      .references(() => complaints.id, { onDelete: 'cascade' })
      .notNull(),
    ruleId: integer('rule_id').references(() => escalationRules.id),
    fromOfficerId: integer('from_officer_id').references(() => officers.id),
    toDepartmentId: integer('to_department_id').references(() => departments.id),
    reason: text('reason').notNull(),
    escalationLevel: integer('escalation_level').notNull().default(1),
    status: text('status').notNull().default('active'), // active | acknowledged | resolved
    escalatedAt: timestamp('escalated_at').defaultNow().notNull(),
    resolvedAt: timestamp('resolved_at'),
  },
  (t) => [index('escalation_complaint_idx').on(t.complaintId)],
);

// 17. resolution_records
export const resolutionRecords = pgTable(
  'resolution_records',
  {
    id: serial('id').primaryKey(),
    complaintId: integer('complaint_id')
      .references(() => complaints.id, { onDelete: 'cascade' })
      .notNull(),
    officerId: integer('officer_id')
      .references(() => officers.id)
      .notNull(),
    resolutionNotes: text('resolution_notes').notNull(),
    evidenceMediaIds: jsonb('evidence_media_ids').$type<number[]>().notNull().default([]),
    markedResolvedAt: timestamp('marked_resolved_at').defaultNow().notNull(),
    verificationStatus: text('verification_status').notNull().default('pending'), // pending | confirmed | rejected
    citizenVerifiedAt: timestamp('citizen_verified_at'),
  },
  (t) => [index('resolution_complaint_idx').on(t.complaintId)],
);

// 18. citizen_feedback
export const citizenFeedback = pgTable(
  'citizen_feedback',
  {
    id: serial('id').primaryKey(),
    complaintId: integer('complaint_id')
      .references(() => complaints.id, { onDelete: 'cascade' })
      .notNull(),
    resolutionRecordId: integer('resolution_record_id').references(() => resolutionRecords.id),
    citizenId: integer('citizen_id')
      .references(() => users.id)
      .notNull(),
    isResolved: boolean('is_resolved').notNull(),
    rating: integer('rating'),
    reopenReason: text('reopen_reason'),
    comment: text('comment'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('citizen_fb_complaint_idx').on(t.complaintId)],
);

// 19. notifications
export const notifications = pgTable(
  'notifications',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    complaintId: integer('complaint_id').references(() => complaints.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    message: text('message').notNull(),
    notificationType: text('notification_type').notNull().default('update'), // submission | assignment | status | routing_correction | escalation | resolution | verification
    isRead: boolean('is_read').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('notif_user_idx').on(t.userId), index('notif_read_idx').on(t.isRead)],
);

// 20. audit_logs
export const auditLogs = pgTable(
  'audit_logs',
  {
    id: serial('id').primaryKey(),
    actorUserId: integer('actor_user_id').references(() => users.id),
    actorRole: text('actor_role').notNull().default('system'),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id').notNull(),
    details: jsonb('details').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('audit_created_idx').on(t.createdAt), index('audit_entity_idx').on(t.entityType)],
);

// 21. officer_work_updates (Change 2: Officer Remarks & Work Progress Tracking)
export const officerWorkUpdates = pgTable(
  'officer_work_updates',
  {
    id: serial('id').primaryKey(),
    complaintId: integer('complaint_id')
      .references(() => complaints.id, { onDelete: 'cascade' })
      .notNull(),
    officerId: integer('officer_id')
      .references(() => officers.id)
      .notNull(),
    authorUserId: integer('author_user_id')
      .references(() => users.id)
      .notNull(),
    updateCategory: text('update_category').notNull(), // work_completed | work_not_completed | delay_reason | progress_update
    delayReason: text('delay_reason'),
    remarks: text('remarks').notNull(),
    assignedPersonnelName: text('assigned_personnel_name'),
    assignedPersonnelDesignation: text('assigned_personnel_designation'),
    assignedTeam: text('assigned_team'),
    expectedCompletionDate: timestamp('expected_completion_date'),
    visibleToCitizen: boolean('visible_to_citizen').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    index('work_updates_complaint_idx').on(t.complaintId),
    index('work_updates_officer_idx').on(t.officerId),
    index('work_updates_created_idx').on(t.createdAt),
  ],
);
