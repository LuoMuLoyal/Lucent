/**
 * Application-facing row and enum types from the Prisma 8 contract.
 *
 * Call sites import these instead of `#generated/prisma/client`. Date-only
 * columns stay ISO strings here; persistence maps them to `Date` when the
 * domain still uses `Date`.
 */
import type { Scalars } from '@prisma/orm-postgres/components/runtime';
import type { Models } from '../../../generated/prisma8/contract.d.ts';

/** JSON document stored in Json/JsonB columns, including nested null. */
export type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { readonly [key: string]: JsonValue };

export type User = Scalars<Models.public_User>;
export type Account = Scalars<Models.public_Account>;
export type AdminNotificationBatch =
  Scalars<Models.public_AdminNotificationBatch>;
export type AdminPushDelivery = Scalars<Models.public_AdminPushDelivery>;
export type AdminUser = Scalars<Models.public_AdminUser>;
export type AgentThread = Scalars<Models.public_AgentThread>;
export type AgentEval = Scalars<Models.public_AgentEval>;
export type AgentTicket = Scalars<Models.public_AgentTicket>;
export type AgentAssignment = Scalars<Models.public_AgentAssignment>;
export type AgentSubscription = Scalars<Models.public_AgentSubscription>;
export type AgentTrigger = Scalars<Models.public_AgentTrigger>;
export type AssistantConversation =
  Scalars<Models.public_AssistantConversation>;
export type AssistantMessage = Scalars<Models.public_AssistantMessage>;
export type AssistantModelProvider =
  Scalars<Models.public_AssistantModelProvider>;
export type AssistantModel = Scalars<Models.public_AssistantModel>;
export type AssistantModelConnection =
  Scalars<Models.public_AssistantModelConnection>;
export type AssistantModelCredential =
  Scalars<Models.public_AssistantModelCredential>;
export type AssistantModelOAuthState =
  Scalars<Models.public_AssistantModelOAuthState>;
export type AssistantModelSelection =
  Scalars<Models.public_AssistantModelSelection>;
export type AssistantRegeneration =
  Scalars<Models.public_AssistantRegeneration>;
export type AssistantSummaryHistory =
  Scalars<Models.public_AssistantSummaryHistory>;
export type AuditLog = Scalars<Models.public_AuditLog>;
export type ChannelBinding = Scalars<Models.public_ChannelBinding>;
export type ChannelBotCredential = Scalars<Models.public_ChannelBotCredential>;
export type ChannelPairingCode = Scalars<Models.public_ChannelPairingCode>;
export type DrugSourceImport = Scalars<Models.public_DrugSourceImport>;
export type CnMedicineLeaflet = Scalars<Models.public_CnMedicineLeaflet>;
export type CnMedicineProduct = Scalars<Models.public_CnMedicineProduct>;
export type CnMedicineProductLeafletLink =
  Scalars<Models.public_CnMedicineProductLeafletLink>;
export type UserConnector = Scalars<Models.public_UserConnector>;
export type ConnectorCredential = Scalars<Models.public_ConnectorCredential>;
export type ConnectorToolCache = Scalars<Models.public_ConnectorToolCache>;
export type CycleEvent = Scalars<Models.public_CycleEvent>;
export type DomainEvent = Scalars<Models.public_DomainEvent>;
export type DrugbankDrug = Scalars<Models.public_DrugbankDrug>;
export type DrugbankClassification =
  Scalars<Models.public_DrugbankClassification>;
export type DrugbankDosage = Scalars<Models.public_DrugbankDosage>;
export type DrugbankDrugInteraction =
  Scalars<Models.public_DrugbankDrugInteraction>;
export type DrugbankDrugSequence = Scalars<Models.public_DrugbankDrugSequence>;
export type DrugbankTarget = Scalars<Models.public_DrugbankTarget>;
export type DrugbankDrugTarget = Scalars<Models.public_DrugbankDrugTarget>;
export type DrugbankExternalIdentifier =
  Scalars<Models.public_DrugbankExternalIdentifier>;
export type DrugbankExternalLink = Scalars<Models.public_DrugbankExternalLink>;
export type DrugbankFingerprint = Scalars<Models.public_DrugbankFingerprint>;
export type DrugbankGroup = Scalars<Models.public_DrugbankGroup>;
export type DrugbankManufacturer = Scalars<Models.public_DrugbankManufacturer>;
export type DrugbankPackager = Scalars<Models.public_DrugbankPackager>;
export type DrugbankPassageChunk = Scalars<Models.public_DrugbankPassageChunk>;
export type DrugbankPatent = Scalars<Models.public_DrugbankPatent>;
export type DrugbankProduct = Scalars<Models.public_DrugbankProduct>;
export type DrugbankProperty = Scalars<Models.public_DrugbankProperty>;
export type DrugbankStructure = Scalars<Models.public_DrugbankStructure>;
export type DrugbankSynonym = Scalars<Models.public_DrugbankSynonym>;
export type DrugbankTargetSequence =
  Scalars<Models.public_DrugbankTargetSequence>;
export type UserRecord = Scalars<Models.public_UserRecord>;
export type Event = Scalars<Models.public_Event>;
export type EventCheckIn = Scalars<Models.public_EventCheckIn>;
export type UserCurrentMedicine = Scalars<Models.public_UserCurrentMedicine>;
export type EventMedicine = Scalars<Models.public_EventMedicine>;
export type ExportRequest = Scalars<Models.public_ExportRequest>;
export type Habit = Scalars<Models.public_Habit>;
export type HabitCheckin = Scalars<Models.public_HabitCheckin>;
export type LabReport = Scalars<Models.public_LabReport>;
export type LabResult = Scalars<Models.public_LabResult>;
export type Layout = Scalars<Models.public_Layout>;
export type LegalDocument = Scalars<Models.public_LegalDocument>;
export type MedStock = Scalars<Models.public_MedStock>;
export type MedTaper = Scalars<Models.public_MedTaper>;
export type MedicalQaChunk = Scalars<Models.public_MedicalQaChunk>;
export type MedicineLeafletChunk = Scalars<Models.public_MedicineLeafletChunk>;
export type MedicineRiskCheckRecord =
  Scalars<Models.public_MedicineRiskCheckRecord>;
export type MedicineSafetyTip = Scalars<Models.public_MedicineSafetyTip>;
export type OnsidesAdverseReaction =
  Scalars<Models.public_OnsidesAdverseReaction>;
export type OnsidesIngredientAdverseEffect =
  Scalars<Models.public_OnsidesIngredientAdverseEffect>;
export type Plan = Scalars<Models.public_Plan>;
export type PluginInstall = Scalars<Models.public_PluginInstall>;
export type RunnerDevice = Scalars<Models.public_RunnerDevice>;
export type RunnerPairingCode = Scalars<Models.public_RunnerPairingCode>;
export type Trail = Scalars<Models.public_Trail>;
export type UserAllergy = Scalars<Models.public_UserAllergy>;
export type UserAnalysisMaterialization =
  Scalars<Models.public_UserAnalysisMaterialization>;
export type UserClinicSummaryShare =
  Scalars<Models.public_UserClinicSummaryShare>;
export type UserCondition = Scalars<Models.public_UserCondition>;
export type UserReminder = Scalars<Models.public_UserReminder>;
export type UserDoseLog = Scalars<Models.public_UserDoseLog>;
export type UserFileAttachment = Scalars<Models.public_UserFileAttachment>;
export type UserMedicineNotifyMark =
  Scalars<Models.public_UserMedicineNotifyMark>;
export type UserNotification = Scalars<Models.public_UserNotification>;
export type UserNotificationSettings =
  Scalars<Models.public_UserNotificationSettings>;
export type UserProductEventLog = Scalars<Models.public_UserProductEventLog>;
export type UserProfile = Scalars<Models.public_UserProfile>;
export type UserRecordAttachment = Scalars<Models.public_UserRecordAttachment>;
export type UserReminderDelivery = Scalars<Models.public_UserReminderDelivery>;
export type UserReportInsightFeedback =
  Scalars<Models.public_UserReportInsightFeedback>;
export type UserSession = Scalars<Models.public_UserSession>;
export type UserSetting = Scalars<Models.public_UserSetting>;
export type UserSkill = Scalars<Models.public_UserSkill>;
export type UserSuggestion = Scalars<Models.public_UserSuggestion>;
export type UserSuggestionBaseline =
  Scalars<Models.public_UserSuggestionBaseline>;
export type UserSuggestionBaselineObservation =
  Scalars<Models.public_UserSuggestionBaselineObservation>;
export type UserSuggestionFeedback =
  Scalars<Models.public_UserSuggestionFeedback>;
export type UserSuggestionMaterialization =
  Scalars<Models.public_UserSuggestionMaterialization>;

export type AssistantConversationStatus = 'active' | 'archived' | 'deleted';
export const AssistantConversationStatus = {
  active: 'active',
  archived: 'archived',
  deleted: 'deleted',
} as const;

export type AssistantMessageRole = 'user' | 'assistant';
export const AssistantMessageRole = {
  user: 'user',
  assistant: 'assistant',
} as const;

export type DigestHistoryKind = 'today' | 'report';
export const DigestHistoryKind = {
  today: 'today',
  report: 'report',
} as const;

export type AdminRole = 'SUPER_ADMIN' | 'ADMIN' | 'EDITOR' | 'VIEWER';
export const AdminRole = {
  SUPER_ADMIN: 'SUPER_ADMIN',
  ADMIN: 'ADMIN',
  EDITOR: 'EDITOR',
  VIEWER: 'VIEWER',
} as const;

export type ClinicSummaryShareField =
  | 'event_overview'
  | 'symptom_changes'
  | 'medication_slots'
  | 'water'
  | 'sleep'
  | 'notes';
export const ClinicSummaryShareField = {
  event_overview: 'event_overview',
  symptom_changes: 'symptom_changes',
  medication_slots: 'medication_slots',
  water: 'water',
  sleep: 'sleep',
  notes: 'notes',
} as const;

export type UserAllergyKind = 'drug' | 'food' | 'environment' | 'other';
export const UserAllergyKind = {
  drug: 'drug',
  food: 'food',
  environment: 'environment',
  other: 'other',
} as const;

export type UserAllergySeverity = 'mild' | 'moderate' | 'severe' | 'unknown';
export const UserAllergySeverity = {
  mild: 'mild',
  moderate: 'moderate',
  severe: 'severe',
  unknown: 'unknown',
} as const;

export type UserConditionStatus = 'active' | 'resolved' | 'suspected';
export const UserConditionStatus = {
  active: 'active',
  resolved: 'resolved',
  suspected: 'suspected',
} as const;

export type CycleType = 'period' | 'symptoms' | 'intimacy' | 'fertile';
export const CycleType = {
  period: 'period',
  symptoms: 'symptoms',
  intimacy: 'intimacy',
  fertile: 'fertile',
} as const;

export type EventStatus = 'active' | 'ended';
export const EventStatus = {
  active: 'active',
  ended: 'ended',
} as const;

export type EventOutcome = 'improved' | 'unchanged' | 'worsened';
export const EventOutcome = {
  improved: 'improved',
  unchanged: 'unchanged',
  worsened: 'worsened',
} as const;

export type EventKind = 'symptom' | 'other';
export const EventKind = {
  symptom: 'symptom',
  other: 'other',
} as const;

export type UserStatus = 'active' | 'suspended' | 'deleted';
export const UserStatus = {
  active: 'active',
  suspended: 'suspended',
  deleted: 'deleted',
} as const;

export type UserSessionDeviceType =
  'mobile' | 'tablet' | 'desktop' | 'web' | 'watch' | 'server' | 'other';
export const UserSessionDeviceType = {
  mobile: 'mobile',
  tablet: 'tablet',
  desktop: 'desktop',
  web: 'web',
  watch: 'watch',
  server: 'server',
  other: 'other',
} as const;

export type UserDevicePlatform =
  | 'ios'
  | 'android'
  | 'web'
  | 'windows'
  | 'macos'
  | 'linux'
  | 'watchos'
  | 'other';
export const UserDevicePlatform = {
  ios: 'ios',
  android: 'android',
  web: 'web',
  windows: 'windows',
  macos: 'macos',
  linux: 'linux',
  watchos: 'watchos',
  other: 'other',
} as const;

export type LabFlag = 'low' | 'normal' | 'high' | 'unknown';
export const LabFlag = {
  low: 'low',
  normal: 'normal',
  high: 'high',
  unknown: 'unknown',
} as const;

export type MedicineSource = 'drugbank' | 'cn' | 'manual';
export const MedicineSource = {
  drugbank: 'drugbank',
  cn: 'cn',
  manual: 'manual',
} as const;

export type DoseLogStatus = 'taken' | 'skipped' | 'missed' | 'planned';
export const DoseLogStatus = {
  taken: 'taken',
  skipped: 'skipped',
  missed: 'missed',
  planned: 'planned',
} as const;

export type UserNotificationType =
  | 'ai_today_summary'
  | 'ai_weekly_insight'
  | 'ai_proactive_suggestion'
  | 'medicine_missed_dose'
  | 'password_changed'
  | 'report_generated'
  | 'medicine_reminder'
  | 'system_announcement'
  | 'oauth_login'
  | 'identity_linked';
export const UserNotificationType = {
  ai_today_summary: 'ai_today_summary',
  ai_weekly_insight: 'ai_weekly_insight',
  ai_proactive_suggestion: 'ai_proactive_suggestion',
  medicine_missed_dose: 'medicine_missed_dose',
  password_changed: 'password_changed',
  report_generated: 'report_generated',
  medicine_reminder: 'medicine_reminder',
  system_announcement: 'system_announcement',
  oauth_login: 'oauth_login',
  identity_linked: 'identity_linked',
} as const;

export type ProductEventLogName =
  | 'health_event_started'
  | 'health_event_ended'
  | 'health_event_outcome_confirmed'
  | 'suggestion_impression'
  | 'suggestion_actioned'
  | 'review_opened'
  | 'visit_summary_previewed'
  | 'visit_summary_exported'
  | 'visit_summary_share_created'
  | 'visit_summary_share_opened'
  | 'visit_summary_share_revoked';
export const ProductEventLogName = {
  health_event_started: 'health_event_started',
  health_event_ended: 'health_event_ended',
  health_event_outcome_confirmed: 'health_event_outcome_confirmed',
  suggestion_impression: 'suggestion_impression',
  suggestion_actioned: 'suggestion_actioned',
  review_opened: 'review_opened',
  visit_summary_previewed: 'visit_summary_previewed',
  visit_summary_exported: 'visit_summary_exported',
  visit_summary_share_created: 'visit_summary_share_created',
  visit_summary_share_opened: 'visit_summary_share_opened',
  visit_summary_share_revoked: 'visit_summary_share_revoked',
} as const;

export type ProductEventLogSurface =
  'today' | 'record' | 'review' | 'more' | 'notification' | 'system';
export const ProductEventLogSurface = {
  today: 'today',
  record: 'record',
  review: 'review',
  more: 'more',
  notification: 'notification',
  system: 'system',
} as const;

export type ProductEventLogResult =
  'success' | 'failure' | 'improved' | 'unchanged' | 'worsened';
export const ProductEventLogResult = {
  success: 'success',
  failure: 'failure',
  improved: 'improved',
  unchanged: 'unchanged',
  worsened: 'worsened',
} as const;

export type RecordKind =
  | 'water'
  | 'meal'
  | 'vital'
  | 'mood'
  | 'symptom'
  | 'activity'
  | 'note'
  | 'sleep';
export const RecordKind = {
  water: 'water',
  meal: 'meal',
  vital: 'vital',
  mood: 'mood',
  symptom: 'symptom',
  activity: 'activity',
  note: 'note',
  sleep: 'sleep',
} as const;

export type RecordAttachmentKind = 'image';
export const RecordAttachmentKind = {
  image: 'image',
} as const;

export type MealAnalysisStatus = 'analyzing' | 'analyzed' | 'analysis_failed';
export const MealAnalysisStatus = {
  analyzing: 'analyzing',
  analyzed: 'analyzed',
  analysis_failed: 'analysis_failed',
} as const;

export type MealCalorieBucket = 'low' | 'medium' | 'high';
export const MealCalorieBucket = {
  low: 'low',
  medium: 'medium',
  high: 'high',
} as const;

export type ReportInsightTargetType = 'finding' | 'pattern';
export const ReportInsightTargetType = {
  finding: 'finding',
  pattern: 'pattern',
} as const;

export type ReportInsightFeedbackValue = 'useful' | 'not_applicable';
export const ReportInsightFeedbackValue = {
  useful: 'useful',
  not_applicable: 'not_applicable',
} as const;

export type SuggestionType =
  'confirmed_risk' | 'compliance' | 'trend' | 'behavior_advice' | 'coverage';
export const SuggestionType = {
  confirmed_risk: 'confirmed_risk',
  compliance: 'compliance',
  trend: 'trend',
  behavior_advice: 'behavior_advice',
  coverage: 'coverage',
} as const;

export type SuggestionTriggerType = 'event' | 'timer';
export const SuggestionTriggerType = {
  event: 'event',
  timer: 'timer',
} as const;

export type SuggestionLifecycleState =
  'generated' | 'active' | 'fading' | 'expired' | 'dismissed';
export const SuggestionLifecycleState = {
  generated: 'generated',
  active: 'active',
  fading: 'fading',
  expired: 'expired',
  dismissed: 'dismissed',
} as const;

export type SuggestionConfidence = 'high' | 'medium' | 'low';
export const SuggestionConfidence = {
  high: 'high',
  medium: 'medium',
  low: 'low',
} as const;

export type SuggestionFeedbackType =
  'accepted' | 'later' | 'not_applicable' | 'suppress';
export const SuggestionFeedbackType = {
  accepted: 'accepted',
  later: 'later',
  not_applicable: 'not_applicable',
  suppress: 'suppress',
} as const;

export type BaselineDimension =
  | 'water_intake'
  | 'sleep_duration'
  | 'caffeine_intake'
  | 'symptom_severity'
  | 'medication_adherence'
  | 'mood';
export const BaselineDimension = {
  water_intake: 'water_intake',
  sleep_duration: 'sleep_duration',
  caffeine_intake: 'caffeine_intake',
  symptom_severity: 'symptom_severity',
  medication_adherence: 'medication_adherence',
  mood: 'mood',
} as const;

export type SuggestionMaterializationStatus = 'pending' | 'ready' | 'failed';
export const SuggestionMaterializationStatus = {
  pending: 'pending',
  ready: 'ready',
  failed: 'failed',
} as const;

export type AnalysisMaterializationStatus =
  'pending' | 'ready' | 'failed' | 'capped';
export const AnalysisMaterializationStatus = {
  pending: 'pending',
  ready: 'ready',
  failed: 'failed',
  capped: 'capped',
} as const;

export type SexAtBirth = 'female' | 'male' | 'intersex' | 'unknown';
export const SexAtBirth = {
  female: 'female',
  male: 'male',
  intersex: 'intersex',
  unknown: 'unknown',
} as const;

export type UnitSystem = 'metric' | 'imperial';
export const UnitSystem = {
  metric: 'metric',
  imperial: 'imperial',
} as const;

export type ActivityLevel =
  | 'sedentary'
  | 'lightlyActive'
  | 'moderatelyActive'
  | 'veryActive'
  | 'extremelyActive';
export const ActivityLevel = {
  sedentary: 'sedentary',
  lightlyActive: 'lightlyActive',
  moderatelyActive: 'moderatelyActive',
  veryActive: 'veryActive',
  extremelyActive: 'extremelyActive',
} as const;
