/**
 * Resource registry for the admin generic data layer
 * (`/api/v1/admin/data/:resource`; see `src/modules/admin/README.md`).
 *
 * One entry per Prisma model drives read/write behaviour so the ~51 tables do
 * not need a hand-written controller each. The registry is deliberately
 * explicit rather than introspecting Prisma DMMF: the runtime client exposes no
 * field metadata in Prisma 7, and hand-declaring the surface is what lets the
 * security red lines below be reviewable in one place.
 *
 * Contracts:
 * - `model` is the Prisma client delegate property name (camelCase).
 * - `idField` is the row locator; most models use `id`, four use another PK.
 * - `softDelete` mirrors a `deletedAt` column — reads inject `deletedAt: null`
 *   (same guarantee the `prisma.nonDeleted` extension provides) and DELETE
 *   stamps `deletedAt` instead of removing the row.
 * - `omitFields` is the security red line: never returned, never writable.
 *   Masking is intentionally stronger than redaction — the field is dropped
 *   entirely rather than shipped as `***`.
 * - `writableFields` is the allowlist for create/update; any other key in the
 *   body is rejected (default-deny for undeclared columns).
 * - `readOnly` resources accept generic reads but reject generic writes — the
 *   import/reference tables are written by their import flows and the audit /
 *   telemetry logs are append-only.
 */
export interface AdminResource {
  /** URL segment in `/admin/data/:resource`. */
  readonly key: string;
  /** Prisma client delegate property name. */
  readonly model: string;
  /** Row locator column (defaults to `id`). */
  readonly idField: string;
  /** Model carries a `deletedAt` column. */
  readonly softDelete: boolean;
  /** Generic writes are refused (import/reference/log tables). */
  readonly readOnly: boolean;
  /** Text columns matched by the `q` search param (`contains`, case-insensitive). */
  readonly searchFields: readonly string[];
  /** Equality-filterable / sortable columns (`userId` is the exposed filter). */
  readonly filterFields: readonly string[];
  /** Security red line: never returned, never writable. */
  readonly omitFields: readonly string[];
  /** Allowlist for create/update (default-deny). Empty when `readOnly`. */
  readonly writableFields: readonly string[];
  /**
   * Default `orderBy` column when the list query omits `sort`.
   * Most models use `createdAt`; some (e.g. agent triggers) only have
   * another timestamp such as `receivedAt`.
   */
  readonly defaultSortField: string;
}

interface AdminResourceInput {
  key: string;
  model: string;
  idField?: string;
  softDelete?: boolean;
  readOnly?: boolean;
  searchFields?: readonly string[];
  filterFields?: readonly string[];
  omitFields?: readonly string[];
  writableFields?: readonly string[];
  defaultSortField?: string;
}

function defineResource(input: AdminResourceInput): AdminResource {
  return {
    key: input.key,
    model: input.model,
    idField: input.idField ?? 'id',
    softDelete: input.softDelete ?? false,
    readOnly: input.readOnly ?? false,
    searchFields: input.searchFields ?? [],
    filterFields: input.filterFields ?? [],
    omitFields: input.omitFields ?? [],
    writableFields: input.writableFields ?? [],
    defaultSortField: input.defaultSortField ?? 'createdAt',
  };
}

export const ADMIN_RESOURCES: readonly AdminResource[] = [
  // ── 1.1 Accounts & permissions ─────────────────────────────────────────
  defineResource({
    key: 'users',
    model: 'user',
    softDelete: true,
    searchFields: ['email', 'nickname'],
    filterFields: ['status'],
    // User lifecycle writes go through the owner-backed /admin/users/:id
    // status/soft-delete endpoints (self and SUPER_ADMIN guards, session
    // revocation, audit). Generic writes would bypass all of them.
    readOnly: true,
  }),
  defineResource({
    key: 'user-profiles',
    model: 'userProfile',
    idField: 'userId',
    searchFields: ['locale', 'timezone'],
    writableFields: [
      'userId',
      'birthDate',
      'sexAtBirth',
      'heightCm',
      'locale',
      'timezone',
      'unitSystem',
      'activityLevel',
      'onboardingCompletedAt',
      'extras',
    ],
  }),
  defineResource({
    key: 'user-sessions',
    model: 'userSession',
    omitFields: ['refreshTokenHash'],
    searchFields: ['deviceName', 'ipAddress', 'userAgent'],
    filterFields: ['userId'],
    // Sessions are written by the auth module only; generic writes would
    // bypass its revocation bookkeeping.
    readOnly: true,
  }),
  defineResource({
    key: 'settings',
    model: 'userSetting',
    searchFields: ['key'],
    filterFields: ['userId', 'key'],
    writableFields: ['userId', 'key', 'value'],
  }),
  defineResource({
    key: 'audit-logs',
    model: 'auditLog',
    readOnly: true,
    searchFields: ['action', 'resourceType'],
    filterFields: ['userId', 'action'],
  }),
  defineResource({
    key: 'accounts',
    model: 'account',
    omitFields: [
      'password',
      'accessToken',
      'refreshToken',
      'idToken',
      'rawProfile',
    ],
    searchFields: ['providerId', 'accountId', 'providerEmail'],
    filterFields: ['userId', 'issuer', 'providerId'],
    writableFields: [
      'userId',
      'issuer',
      'providerId',
      'accountId',
      'providerUnionId',
      'providerEmail',
      'providerEmailVerifiedAt',
      'scope',
      'accessTokenExpiresAt',
      'refreshTokenExpiresAt',
    ],
  }),
  defineResource({
    key: 'admin-users',
    model: 'adminUser',
    idField: 'userId',
    filterFields: ['userId', 'role'],
    // Role grants go through POST/PUT/DELETE /admin/admins, which enforce
    // the self-change and last-super-admin invariants.
    readOnly: true,
  }),
  defineResource({
    key: 'user-connectors',
    model: 'userConnector',
    searchFields: ['slug', 'displayName', 'url'],
    filterFields: ['userId', 'enabled', 'lastStatus'],
    omitFields: [
      'staticHeaders',
      'tokenName',
      'oauthClientId',
      'oauthAuthorizationUrl',
      'oauthTokenUrl',
      'oauthResource',
    ],
    writableFields: ['enabled', 'displayName', 'requireConfirm'],
  }),
  defineResource({
    key: 'user-skills',
    model: 'userSkill',
    searchFields: ['slug', 'name', 'description'],
    filterFields: ['userId', 'enabled'],
    // Prompt bodies stay out of the generic data browser; use the skills admin API.
    omitFields: ['body'],
    writableFields: ['enabled', 'name', 'description'],
  }),

  // ── 1.2 Health context / medicine / records ────────────────────────────
  defineResource({
    key: 'user-allergies',
    model: 'userAllergy',
    searchFields: ['label', 'reaction'],
    filterFields: ['userId', 'kind', 'isActive'],
    writableFields: [
      'userId',
      'kind',
      'label',
      'reaction',
      'severity',
      'isActive',
      'note',
      'extras',
      'recordedAt',
    ],
  }),
  defineResource({
    key: 'user-conditions',
    model: 'userCondition',
    searchFields: ['label'],
    filterFields: ['userId', 'status'],
    writableFields: [
      'userId',
      'label',
      'status',
      'diagnosedAt',
      'resolvedAt',
      'note',
      'extras',
    ],
  }),
  defineResource({
    key: 'user-current-medicines',
    model: 'userCurrentMedicine',
    searchFields: ['displayName', 'strengthText'],
    filterFields: ['userId', 'source', 'isCurrent'],
    writableFields: [
      'userId',
      'source',
      'sourceRefId',
      'displayName',
      'strengthText',
      'doseText',
      'route',
      'startedAt',
      'endedAt',
      'isCurrent',
      'note',
      'sourcePayload',
    ],
  }),
  defineResource({
    key: 'user-reminder',
    model: 'userReminder',
    softDelete: true,
    searchFields: ['label', 'note'],
    filterFields: ['userId', 'isActive', 'currentMedicineId'],
    writableFields: [
      'userId',
      'currentMedicineId',
      'label',
      'scheduledHour',
      'scheduledMinute',
      'daysOfWeek',
      'startDate',
      'endDate',
      'isActive',
      'note',
    ],
  }),
  defineResource({
    key: 'user-reminder-deliveries',
    model: 'userReminderDelivery',
    searchFields: ['channel', 'status', 'deviceId'],
    filterFields: ['userId', 'channel', 'status'],
    writableFields: [
      'userId',
      'reminderId',
      'deviceId',
      'channel',
      'status',
      'scheduledFor',
      'deliveredAt',
      'errorMessage',
    ],
  }),
  defineResource({
    key: 'user-dose',
    model: 'userDoseLog',
    softDelete: true,
    searchFields: ['doseText', 'note'],
    filterFields: ['userId', 'status'],
    writableFields: [
      'userId',
      'currentMedicineId',
      'reminderId',
      'healthEventId',
      'status',
      'scheduledFor',
      'scheduledTime',
      'takenAt',
      'doseText',
      'note',
      'source',
    ],
  }),
  defineResource({
    key: 'medicine-risk-check-records',
    model: 'medicineRiskCheckRecord',
    searchFields: ['checkType', 'riskLevel'],
    filterFields: ['userId', 'checkType'],
    writableFields: [
      'userId',
      'checkType',
      'result',
      'riskScore',
      'riskLevel',
      'stale',
    ],
  }),
  defineResource({
    key: 'user-record',
    model: 'userRecord',
    softDelete: true,
    searchFields: ['title', 'value', 'note'],
    filterFields: ['userId', 'kind', 'mealAnalysisStatus'],
    writableFields: [
      'userId',
      'kind',
      'occurredAt',
      'occurredTime',
      'title',
      'value',
      'unit',
      'note',
      'payload',
      'source',
      'mealAnalysisStatus',
      'mealAnalysisUpdatedAt',
      'mealAnalysisFailureReason',
      'mealHeadline',
      'mealCalorieMin',
      'mealCalorieMax',
      'mealCalorieBucket',
      'mealSourceRevision',
      'healthEventId',
    ],
  }),
  defineResource({
    key: 'user-daily-record-attachments',
    model: 'userRecordAttachment',
    searchFields: ['fileName', 'objectKey'],
    filterFields: ['userId', 'recordId'],
    writableFields: [
      'userId',
      'recordId',
      'kind',
      'objectKey',
      'bucket',
      'provider',
      'fileName',
      'contentType',
      'sizeBytes',
      'width',
      'height',
      'publicUrl',
    ],
  }),
  defineResource({
    key: 'health-events',
    model: 'healthEvent',
    softDelete: true,
    searchFields: ['title'],
    filterFields: ['userId', 'status', 'kind'],
    writableFields: [
      'userId',
      'title',
      'kind',
      'status',
      'startedAt',
      'endedAt',
      'outcome',
      'reasonRecordId',
    ],
  }),
  defineResource({
    key: 'health-event-check-ins',
    model: 'healthEventCheckIn',
    filterFields: ['eventId'],
    writableFields: ['eventId', 'date', 'outcome'],
  }),
  defineResource({
    key: 'health-event-medicines',
    model: 'healthEventMedicine',
    filterFields: ['eventId', 'currentMedicineId'],
    writableFields: ['eventId', 'currentMedicineId'],
  }),
  defineResource({
    key: 'layouts',
    model: 'layout',
    readOnly: true,
    searchFields: ['surface'],
    filterFields: ['userId', 'surface'],
  }),
  defineResource({
    key: 'domain-events',
    model: 'domainEvent',
    readOnly: true,
    searchFields: ['eventName', 'aggregateType'],
    filterFields: ['aggregateType', 'eventName'],
  }),
  defineResource({
    key: 'user-medicine-notify-marks',
    model: 'userMedicineNotifyMark',
    readOnly: true,
    filterFields: ['userId', 'currentMedicineId', 'notifyDate'],
  }),
  defineResource({
    key: 'onsides-adverse-reactions',
    model: 'onsidesAdverseReaction',
    readOnly: true,
    searchFields: ['meddraName', 'meddraId'],
    filterFields: ['meddraTermType'],
  }),
  defineResource({
    key: 'onsides-ingredient-adverse-effects',
    model: 'onsidesIngredientAdverseEffect',
    readOnly: true,
    filterFields: ['rxnormCui', 'reactionId'],
  }),

  // ── 1.3 Suggestions / analysis / assistant / notifications / export ────
  defineResource({
    key: 'user-suggestions',
    model: 'userSuggestion',
    searchFields: ['title', 'ruleId'],
    filterFields: ['userId', 'type', 'lifecycleState', 'locale'],
    writableFields: [
      'userId',
      'date',
      'type',
      'triggerType',
      'ruleId',
      'ruleVersion',
      'title',
      'reason',
      'boundary',
      'evidence',
      'primaryAction',
      'secondaryActions',
      'priorityScore',
      'confidence',
      'lifecycleState',
      'isNotificationEligible',
      'notificationSentAt',
      'feedback',
      'feedbackAt',
      'subtype',
      'locale',
      'sourceVersion',
      'generatedAt',
      'activatedAt',
      'fadingAt',
      'expiredAt',
    ],
  }),
  defineResource({
    key: 'user-suggestion-baselines',
    model: 'userSuggestionBaseline',
    filterFields: ['userId', 'dimension'],
    writableFields: [
      'userId',
      'dimension',
      'daysCollected',
      'baselineValue',
      'establishedAt',
    ],
  }),
  defineResource({
    key: 'user-suggestion-baseline-observations',
    model: 'userSuggestionBaselineObservation',
    filterFields: ['userId', 'dimension'],
    writableFields: ['userId', 'dimension', 'localDate', 'value'],
  }),
  defineResource({
    key: 'user-suggestion-materializations',
    model: 'userSuggestionMaterialization',
    filterFields: ['userId', 'status'],
    writableFields: [
      'userId',
      'localDate',
      'sourceVersion',
      'computedVersion',
      'status',
      'reasonCodes',
      'lastErrorCode',
      'queuedAt',
      'computedAt',
    ],
  }),
  defineResource({
    key: 'user-analysis-materializations',
    model: 'userAnalysisMaterialization',
    filterFields: ['userId', 'status'],
    writableFields: [
      'userId',
      'localDate',
      'sourceVersion',
      'computedVersion',
      'status',
      'reasonCodes',
      'generationCount',
      'activeVersion',
      'activeAt',
      'lastManualAt',
      'lastTriggerKey',
      'lastErrorCode',
      'queuedAt',
      'computedAt',
    ],
  }),
  defineResource({
    key: 'user-suggestion-feedbacks',
    model: 'userSuggestionFeedback',
    filterFields: ['userId', 'suggestionType'],
    writableFields: [
      'userId',
      'suggestionId',
      'suggestionType',
      'feedback',
      'appliedAt',
      'expiresAt',
    ],
  }),
  defineResource({
    key: 'user-report-insight-feedbacks',
    model: 'userReportInsightFeedback',
    filterFields: ['userId', 'targetType'],
    writableFields: ['userId', 'targetType', 'targetId', 'feedback'],
  }),
  defineResource({
    key: 'assistant-conversations',
    model: 'assistantConversation',
    searchFields: ['title'],
    filterFields: ['userId', 'status'],
    writableFields: ['userId', 'title', 'status', 'lastMessageAt'],
  }),
  defineResource({
    key: 'assistant-messages',
    model: 'assistantMessage',
    searchFields: ['content'],
    filterFields: ['userId', 'conversationId', 'role'],
    writableFields: [
      'conversationId',
      'userId',
      'role',
      'content',
      'usedTools',
    ],
  }),
  defineResource({
    key: 'assistant-summary-histories',
    model: 'assistantSummaryHistory',
    searchFields: ['scopeKey', 'summary'],
    filterFields: ['userId', 'kind'],
    writableFields: [
      'userId',
      'kind',
      'scopeKey',
      'date',
      'rangeKey',
      'startDate',
      'endDate',
      'generatedAt',
      'summary',
      'bullets',
      'actionLabel',
      'action',
      'confidenceNote',
      'payload',
      'briefingGenerated',
      'sourceVersion',
    ],
  }),
  defineResource({
    key: 'assistant-regenerations',
    model: 'assistantRegeneration',
    filterFields: ['userId', 'conversationId'],
    writableFields: [
      'conversationId',
      'userId',
      'sourceMessageId',
      'checkpointId',
    ],
  }),
  defineResource({
    key: 'user-notification',
    model: 'userNotificationSettings',
    idField: 'userId',
    filterFields: ['userId'],
    writableFields: [
      'userId',
      'isHealthAlertsEnabled',
      'isWeeklyInsightEnabled',
      'isWaterRemindersEnabled',
      'isSleepReminderEnabled',
      'sleepBedtimeMinutes',
      'sleepWakeTimeMinutes',
      'isProactiveAssistantEnabled',
      'isDndEnabled',
      'dndStartMinutes',
      'dndEndMinutes',
    ],
  }),
  defineResource({
    key: 'user-notifications',
    model: 'userNotification',
    searchFields: ['title', 'content'],
    filterFields: ['userId', 'type', 'isRead'],
    writableFields: [
      'userId',
      'type',
      'scopeKey',
      'title',
      'content',
      'action',
      'actionPayload',
      'isRead',
      'readAt',
    ],
  }),
  defineResource({
    key: 'export-requests',
    model: 'ExportRequest',
    searchFields: ['kind', 'status'],
    filterFields: ['userId', 'status', 'kind'],
    writableFields: [
      'userId',
      'kind',
      'format',
      'range',
      'status',
      'objectKey',
      'bucket',
      'provider',
      'fileName',
      'fileSizeBytes',
      'completedAt',
      'downloadUrl',
      'errorMessage',
    ],
  }),
  defineResource({
    key: 'user-clinic-summary-shares',
    model: 'userClinicSummaryShare',
    omitFields: ['tokenHash'],
    filterFields: ['userId', 'revokedAt'],
    // Shares are created by reports and revoked via the owner-backed admin
    // endpoints; generic writes would bypass revocation and token handling.
    readOnly: true,
  }),
  defineResource({
    key: 'user-product',
    model: 'userProductEventLog',
    readOnly: true,
    filterFields: ['userId', 'name', 'surface'],
  }),

  // ── 1.4 Content / knowledge base ───────────────────────────────────────
  defineResource({
    key: 'legal',
    model: 'legalDocument',
    searchFields: ['docType', 'titleZh', 'titleEn'],
    filterFields: ['isActive', 'docType'],
    // Content changes must go through /admin/content/legal so the public
    // cache is invalidated; generic writes stay read-only here.
    readOnly: true,
  }),
  defineResource({
    key: 'medicine-safety-tips',
    model: 'medicineSafetyTip',
    searchFields: ['contentZh', 'contentEn', 'category'],
    filterFields: ['isActive', 'category'],
    // Use /admin/content/safety-tips for writes; generic writes bypass cache
    // invalidation and the owner audit trail.
    readOnly: true,
  }),
  defineResource({
    key: 'medical-qa-chunks',
    model: 'medicalQaChunk',
    searchFields: ['qaId', 'question', 'answer'],
    filterFields: ['safetyLabel'],
    writableFields: ['qaId', 'question', 'answer', 'safetyLabel'],
  }),
  // Import / reference / derived-RAG tables: written by import flows, generic
  // layer is read-only (see the `readOnly` contract above).
  defineResource({
    key: 'drug-source-imports',
    model: 'drugSourceImport',
    readOnly: true,
    searchFields: ['sourceKey', 'sourceName'],
    filterFields: ['sourceKey', 'status'],
  }),
  defineResource({
    key: 'cn-medicine-products',
    model: 'cnMedicineProduct',
    readOnly: true,
    searchFields: ['name', 'manufacturer', 'approvalNumber'],
    filterFields: ['importRunId'],
  }),
  defineResource({
    key: 'cn-medicine-leaflets',
    model: 'cnMedicineLeaflet',
    readOnly: true,
    searchFields: ['genericName', 'brandName', 'manufacturer'],
    filterFields: ['importRunId'],
  }),
  defineResource({
    key: 'cn-medicine-product-leaflet-links',
    model: 'cnMedicineProductLeafletLink',
    readOnly: true,
    filterFields: ['productId', 'leafletId', 'isBestMatch'],
  }),
  defineResource({
    key: 'medicine-leaflet-chunks',
    model: 'medicineLeafletChunk',
    readOnly: true,
    searchFields: ['sourceField'],
    filterFields: ['leafletId', 'sourceField'],
  }),
  defineResource({
    key: 'drugbank-drugs',
    model: 'drugbankDrug',
    idField: 'drugbankId',
    readOnly: true,
    searchFields: ['name', 'casNumber', 'unii'],
    filterFields: ['importRunId', 'drugType'],
  }),
  defineResource({
    key: 'drugbank-passage-chunks',
    model: 'drugbankPassageChunk',
    readOnly: true,
    searchFields: ['sourceField'],
    filterFields: ['drugbankId', 'sourceField'],
  }),
  defineResource({
    key: 'drugbank-external-links',
    model: 'drugbankExternalLink',
    readOnly: true,
    searchFields: ['drugName', 'uniprotId'],
    filterFields: ['drugbankId'],
  }),
  defineResource({
    key: 'drugbank-targets',
    model: 'drugbankTarget',
    readOnly: true,
    searchFields: ['name', 'geneName', 'uniprotId'],
    filterFields: ['importRunId', 'sourceDataset'],
  }),
  defineResource({
    key: 'drugbank-drug-targets',
    model: 'drugbankDrugTarget',
    readOnly: true,
    filterFields: ['drugbankId', 'targetId', 'relationKind'],
  }),
  defineResource({
    key: 'drugbank-target-sequences',
    model: 'drugbankTargetSequence',
    readOnly: true,
    searchFields: ['uniprotId', 'targetName'],
    filterFields: ['importRunId', 'sourceDataset', 'uniprotId'],
  }),
  defineResource({
    key: 'drugbank-drug-sequences',
    model: 'drugbankDrugSequence',
    readOnly: true,
    searchFields: ['description'],
    filterFields: ['importRunId', 'drugbankId'],
  }),
  defineResource({
    key: 'drugbank-structures',
    model: 'drugbankStructure',
    idField: 'drugbankId',
    readOnly: true,
    searchFields: ['inchiKey', 'formula'],
    filterFields: ['importRunId'],
  }),
  defineResource({
    key: 'drugbank-patents',
    model: 'drugbankPatent',
    readOnly: true,
    searchFields: ['patentNumber', 'country'],
    filterFields: ['drugbankId', 'country', 'importRunId'],
  }),
  defineResource({
    key: 'drugbank-properties',
    model: 'drugbankProperty',
    readOnly: true,
    searchFields: ['kind', 'valueText'],
    filterFields: ['drugbankId', 'kind', 'importRunId'],
  }),
  defineResource({
    key: 'drugbank-fingerprints',
    model: 'drugbankFingerprint',
    idField: 'drugbankId',
    readOnly: true,
    searchFields: ['fingerprint'],
    filterFields: ['drugbankId', 'importRunId'],
  }),
  defineResource({
    key: 'drugbank-drug-interactions',
    model: 'drugbankDrugInteraction',
    readOnly: true,
    searchFields: ['interactsWithName', 'description'],
    filterFields: ['drugbankId', 'interactsWithId', 'importRunId'],
  }),
  defineResource({
    key: 'drugbank-products',
    model: 'drugbankProduct',
    readOnly: true,
    searchFields: ['name', 'labeller'],
    filterFields: ['drugbankId', 'country', 'importRunId'],
  }),
  defineResource({
    key: 'drugbank-synonyms',
    model: 'drugbankSynonym',
    readOnly: true,
    searchFields: ['synonym'],
    filterFields: ['drugbankId', 'language', 'importRunId'],
  }),
  defineResource({
    key: 'drugbank-manufacturers',
    model: 'drugbankManufacturer',
    readOnly: true,
    searchFields: ['name'],
    filterFields: ['drugbankId', 'importRunId'],
  }),
  defineResource({
    key: 'drugbank-packagers',
    model: 'drugbankPackager',
    readOnly: true,
    searchFields: ['name'],
    filterFields: ['drugbankId', 'importRunId'],
  }),
  defineResource({
    key: 'drugbank-dosages',
    model: 'drugbankDosage',
    readOnly: true,
    searchFields: ['form', 'route', 'strength'],
    filterFields: ['drugbankId', 'route', 'importRunId'],
  }),
  defineResource({
    key: 'drugbank-external-identifiers',
    model: 'drugbankExternalIdentifier',
    readOnly: true,
    searchFields: ['resource', 'identifier'],
    filterFields: ['drugbankId', 'resource', 'importRunId'],
  }),
  defineResource({
    key: 'drugbank-classifications',
    model: 'drugbankClassification',
    readOnly: true,
    searchFields: ['kingdom', 'superclass', 'className'],
    filterFields: ['drugbankId', 'importRunId'],
  }),
  defineResource({
    key: 'drugbank-groups',
    model: 'drugbankGroup',
    readOnly: true,
    searchFields: ['groupName'],
    filterFields: ['drugbankId', 'groupName', 'importRunId'],
  }),
  // ── SuperAgent wake scheduling (read-only observability) ────────────────
  defineResource({
    key: 'agent-threads',
    model: 'agentThread',
    readOnly: true,
    searchFields: ['key', 'source'],
    filterFields: ['userId', 'source'],
  }),
  defineResource({
    key: 'agent-triggers',
    model: 'agentTrigger',
    readOnly: true,
    searchFields: ['source', 'disposition'],
    filterFields: ['userId', 'threadId', 'disposition'],
    defaultSortField: 'receivedAt',
  }),
  defineResource({
    key: 'agent-evals',
    model: 'agentEval',
    readOnly: true,
    filterFields: ['userId', 'threadId', 'status', 'decision'],
  }),
  defineResource({
    key: 'agent-tickets',
    model: 'agentTicket',
    readOnly: true,
    searchFields: ['stage', 'mandateVia'],
    filterFields: ['userId', 'evalId', 'stage', 'endedOutcome'],
  }),
  defineResource({
    key: 'agent-assignments',
    model: 'agentAssignment',
    readOnly: true,
    filterFields: ['ticketId', 'status'],
  }),
  defineResource({
    key: 'agent-subscriptions',
    model: 'agentSubscription',
    readOnly: true,
    filterFields: ['ticketId', 'threadId', 'kind'],
  }),
];

const RESOURCE_BY_KEY: ReadonlyMap<string, AdminResource> = new Map(
  ADMIN_RESOURCES.map((resource) => [resource.key, resource]),
);

/** Looks up a resource definition by its URL key; `undefined` when unknown. */
export function getAdminResource(key: string): AdminResource | undefined {
  return RESOURCE_BY_KEY.get(key);
}

/** Columns a `sort` query param may reference for a resource. */
export function adminResourceSortFields(
  resource: AdminResource,
): readonly string[] {
  return [
    ...new Set([
      ...resource.filterFields,
      resource.defaultSortField,
      resource.idField,
    ]),
  ];
}

/** A tab on the user-detail page: a named bundle of user-owned resources. */
export interface AdminUserRelatedGroup {
  readonly key: string;
  readonly resources: readonly AdminResource[];
}

/**
 * User-owned resources grouped by domain for
 * `GET /admin/users/:id/related`. Only tables with a direct `userId` column are
 * listed — child tables (`health-event-check-ins`, `assistant-messages`, …) are
 * reached through their parent. Unknown keys are dropped here; the registry
 * spec asserts every key resolves.
 */
const USER_RELATED_GROUP_KEYS: readonly {
  key: string;
  resources: readonly string[];
}[] = [
  {
    key: 'account',
    resources: ['accounts', 'user-sessions', 'settings', 'user-profiles'],
  },
  { key: 'health', resources: ['user-allergies', 'user-conditions'] },
  {
    key: 'medication',
    resources: [
      'user-current-medicines',
      'user-reminder',
      'user-reminder-deliveries',
      'user-dose',
      'medicine-risk-check-records',
    ],
  },
  {
    key: 'records',
    resources: ['user-record', 'user-daily-record-attachments'],
  },
  { key: 'events', resources: ['health-events'] },
  {
    key: 'suggestions',
    resources: [
      'user-suggestions',
      'user-suggestion-baselines',
      'user-suggestion-baseline-observations',
      'user-suggestion-materializations',
      'user-analysis-materializations',
      'user-suggestion-feedbacks',
      'user-report-insight-feedbacks',
    ],
  },
  {
    key: 'assistant',
    resources: [
      'assistant-conversations',
      'assistant-messages',
      'assistant-summary-histories',
      'assistant-regenerations',
      'user-connectors',
      'user-skills',
    ],
  },
  {
    key: 'agent',
    // Only tables with a direct userId column (user-related groups contract).
    resources: [
      'agent-threads',
      'agent-triggers',
      'agent-evals',
      'agent-tickets',
    ],
  },
  {
    key: 'notifications',
    resources: ['user-notification', 'user-notifications'],
  },
  {
    key: 'privacy',
    resources: ['export-requests', 'user-clinic-summary-shares'],
  },
  { key: 'telemetry', resources: ['user-product'] },
];

export const ADMIN_USER_RELATED_GROUPS: readonly AdminUserRelatedGroup[] =
  USER_RELATED_GROUP_KEYS.map((group) => ({
    key: group.key,
    resources: group.resources.flatMap((key) => {
      const resource = RESOURCE_BY_KEY.get(key);
      return resource === undefined ? [] : [resource];
    }),
  }));
