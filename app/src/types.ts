export interface Profile {
  id: number;
  nickname: string;
  school: string;
  major: string;
  grade: string;
  updated_at: string;
}

export interface Resume {
  id: number;
  title: string;
  content: string;
  job_id: number | null;
  parent_id?: number | null;
  job_title?: string | null;
  source: 'manual' | 'template' | 'ai' | string;
  created_at: string;
  updated_at: string;
  analysis_count?: number;
  interview_count?: number;
  application_count?: number;
}

export interface Job {
  id: number;
  title: string;
  company: string;
  jd: string;
  location: string;
  salary_range: string;
  deadline: string | null;
  priority: number;
  source_url: string;
  status: string;
  created_at: string;
  updated_at: string;
  resume_count?: number;
  interview_count?: number;
}

export interface JobSkill {
  id: number;
  job_id: number;
  skill: string;
  weight: number;
  source: 'llm' | 'local' | string;
  created_at: string;
}

export interface JobSkillCoverageItem {
  skill: string;
  weight: number;
  status: CoverageStatus;
  evidence: string;
}

export interface JobSkillsData {
  job: { id: number; title: string; company: string; jd: string };
  skills: JobSkill[];
  resume: { id: number; title: string; matchedByJob: boolean } | null;
  percent: number;
  items: JobSkillCoverageItem[];
  updatedAt: string | null;
  meta?: { source: 'llm' | 'local'; note?: string };
}

export interface JobBriefSkill {
  skill: string;
  weight: number;
  status: CoverageStatus;
  evidence: string;
}

export interface JobBrief {
  job: {
    id: number;
    title: string;
    company: string;
    jd: string;
    location: string;
    salary_range: string;
    deadline: string | null;
    priority: number;
    status: string;
  };
  resume: { id: number; title: string } | null;
  coverage: { percent: number; items: JobBriefSkill[] };
  skills: JobSkill[];
  jdAnalysis: {
    score: number;
    verdict: string;
    missingKeywords: string[];
    createdAt: string;
  } | null;
  weakBank: { id: number; question: string; category: string; last_score: number | null }[];
  latestReport: {
    interviewId: number;
    startedAt: string;
    overallScore: number | null;
    weaknesses: string[];
    reviewPoints: string[];
    summary: string;
  } | null;
  experiences: { id: number; title: string; role: string; result: string; metrics: string }[];
  intro: string[];
  generatedAt: string;
}

export interface MatchMatrixRow {
  id: number;
  title: string;
  company: string;
  location: string;
  salary_range: string;
  deadline: string | null;
  priority: number;
  status: string;
  updated_at: string;
  score: number | null;
  verdict: string | null;
  missingKeywords: string[] | null;
  lastAnalyzedAt: string | null;
}

export interface MatchMatrix {
  resume: { id: number; title: string } | null;
  rows: MatchMatrixRow[];
}

export interface ResumeDiffLine {
  type: 'same' | 'add' | 'del';
  text: string;
}

/** 按 JD 改写：original 必须能在简历中逐字找到。 */
export interface RewriteSuggestion {
  gap: string;
  original: string;
  replacement: string;
  reason: string;
  keywords: string[];
}

export interface RewriteResult {
  suggestions: RewriteSuggestion[];
}

export interface ScorecardDims {
  structure: number | null;
  evidence: number | null;
  jobFit: number | null;
  expression: number | null;
}

export interface ScorecardInterview {
  id: number;
  startedAt: string;
  endedAt: string | null;
  jobId: number | null;
  jobTitle: string;
  resumeId: number | null;
  resumeTitle: string | null;
  overallScore: number | null;
  turns: number;
  dims: ScorecardDims;
  level: string;
}

export interface ScorecardData {
  generatedAt: string;
  interviews: ScorecardInterview[];
  averages: ScorecardDims;
  jobGroups: { jobId: number; title: string; count: number }[];
  notes: string[];
}

export interface BatchImportItem {
  jobId: number;
  title: string;
  company: string;
  created: boolean;
  score: number | null;
  source: 'llm' | 'local' | 'none';
  verdict: string;
  missingKeywords: string[];
}

export interface BatchImportResult {
  created: number;
  reused: number;
  duplicates: number;
  skipped: number;
  scored: number;
  truncated: boolean;
  items: BatchImportItem[];
}

export interface ResumeDiff {
  a: { id: number; title: string; updated_at: string };
  b: { id: number; title: string; updated_at: string };
  lines: ResumeDiffLine[];
  added: number;
  removed: number;
}

export interface BankCard {
  summary: string;
  keyPoints: string[];
  framework: { title: string; detail: string }[];
  sample: string;
  pitfalls: string[];
  followups: string[];
  generatedAt: string;
  meta: LlmMeta;
}

export interface PitchVersion {
  duration: number;
  text: string;
  outline: string[];
  tips: string[];
}

export interface PitchResultData {
  versions: PitchVersion[];
  meta: LlmMeta;
  resume: { id: number; title: string };
  job: { id: number; title: string; company: string } | null;
  fallbackCode?: string;
}

export interface TrainingTask {
  id: number;
  plan_date: string;
  kind: string;
  ref_id: number | null;
  title: string;
  status: 'todo' | 'doing' | 'done' | 'skipped' | string;
  done_at: string | null;
  created_at: string;
}

export interface PlanDay {
  date: string;
  isToday: boolean;
  total: number;
  done: number;
  tasks: TrainingTask[];
}

export interface PlanData {
  today: string;
  from: string;
  to: string;
  created: number;
  total: number;
  done: number;
  days: PlanDay[];
}

export interface WeeklyMetrics {
  interviews: {
    started: number;
    finished: number;
    avgScore: number | null;
    prevAvg: number | null;
    delta: number | null;
    items: {
      id: number;
      status: string;
      jobTitle: string | null;
      startedAt: string;
      score: number | null;
    }[];
  };
  applications: {
    newCount: number;
    stageChanges: {
      changedAt: string;
      fromStage: string | null;
      toStage: string;
      company: string;
      title: string;
    }[];
  };
  reviews: { count: number };
  bank: { added: number };
  plan: { total: number; done: number };
}

export interface WeeklyReport {
  from: string;
  to: string;
  metrics: WeeklyMetrics;
  markdown: string;
}

export interface ExperienceCard {  id: number;
  title: string;
  role: string;
  situation: string;
  task: string;
  action: string;
  result: string;
  metrics: string;
  tags: string;
  job_id: number | null;
  job_title?: string | null;
  created_at: string;
  updated_at: string;
}

export interface TemplateSection {
  key: string;
  name: string;
  hint: string;
  questions: string[];
  good: string;
  bad: string;
  placeholder: string;
  required: boolean;
}

export interface ResumeTemplate {
  id: string;
  name: string;
  tagline: string;
  roles: string[];
  accent: string;
  sections: TemplateSection[];
  sample: string;
}

export type SuggestionCategory = 'wording' | 'quantify' | 'structure' | 'redundancy' | 'content';

export interface SuggestionResult {
  overall: string;
  highlights: string[];
  sections: {
    name: string;
    items: { original: string; advice: string; reason: string; category: SuggestionCategory }[];
  }[];
}

export type CoverageStatus = 'covered' | 'partial' | 'missing';

export interface JdMatchResult {
  score: number;
  verdict: string;
  covered: { requirement: string; status: CoverageStatus; evidence: string }[];
  missingKeywords: string[];
  actions: string[];
}

export interface LlmMeta {
  source: 'llm' | 'local';
  model?: string;
  attempts?: number;
  ms?: number;
  note?: string;
}

export interface FeedbackResult {
  scores: { structure: number; content: number; expression: number };
  summary: string;
  strengths: string[];
  issues: string[];
  improvedAnswer: string;
  followup: { question: string; focus: 'project_detail' | 'data_source' | 'personal_contribution' } | null;
}

export interface ReportResult {
  overallScore: number;
  roundScores: { round: string; score: number; comment: string }[];
  weaknesses: string[];
  reviewPoints: string[];
  summary: string;
}

export interface Turn {
  id: number;
  interview_id: number;
  round_key: string;
  seq: number;
  depth: number;
  parent_id: number | null;
  question: string;
  focus: string;
  focusLabel: string;
  answer: string | null;
  feedback: FeedbackResult | null;
  score: number | null;
  source: 'llm' | 'local' | string;
  created_at: string;
  answered_at: string | null;
  answer_started_at: string | null;
  duration_sec: number | null;
  tags: string[];
  skipped: number;
}

export interface PlanRound {
  key: string;
  name: string;
  numeral: string;
  desc: string;
  count: number;
}

export interface Session {
  interview: {
    id: number;
    resume_id: number | null;
    job_id: number | null;
    mode: 'resume' | 'bank' | 'common' | 'mixed';
    status: 'active' | 'finished';
    round_key: string;
    question_index: number;
    started_at: string;
    ended_at: string | null;
    overall_score: number | null;
    language?: 'zh' | 'en';
    preset?: string;
    difficulty?: 'gentle' | 'standard' | 'high';
    adaptive?: {
      base: 'gentle' | 'standard' | 'high';
      effective: 'gentle' | 'standard' | 'high';
      avg: number | null;
      reason: string;
    };
    report: ReportResult | null;
    seed: string[] | {
      source: 'resume' | 'mixed' | 'common' | 'bank';
      direction?: string | null;
      language?: 'zh' | 'en';
      preset?: 'technical' | 'standard' | 'hr' | 'stress' | 'behavioral';
      difficulty?: 'gentle' | 'standard' | 'high';
    };
  };
  resume: { id: number; title: string } | null;
  job: { id: number; title: string; company: string } | null;
  plan: PlanRound[];
  currentRound: PlanRound;
  turns: Turn[];
  progress: { answeredBase: number; total: number; answeredAll: number; percent: number };
  pendingTurn: Turn | null;
}

export interface InterviewListItem {
  id: number;
  resume_id: number | null;
  job_id: number | null;
  mode: string;
  status: string;
  round_key: string;
  started_at: string;
  ended_at: string | null;
  overall_score: number | null;
  job_title: string | null;
  resume_title: string | null;
  answered: number;
}

export interface ReviewItem {
  id: number;
  interview_id: number | null;
  bank_id: number | null;
  job_id: number | null;
  job_title?: string | null;
  question: string;
  my_answer: string;
  performance: string;
  improvement: string;
  rating: number;
  tags: string;
  created_at: string;
}

export type ApplicationStage =
  | 'applied'
  | 'written'
  | 'interview1'
  | 'interview2'
  | 'hr'
  | 'offer'
  | 'rejected'
  | 'withdrawn';

export interface ApplicationStageLog {
  id: number;
  applicationId: number;
  fromStage: ApplicationStage | null;
  toStage: ApplicationStage;
  note: string;
  changedAt: string;
}

/** P4 批次 B：Offer 对比。只保存用户填写值，不做税前税后换算与自动推荐。 */
export interface OfferScores {
  salary: number | null;
  city: number | null;
  growth: number | null;
  team: number | null;
  stability: number | null;
}

export interface OfferData {
  city: string;
  salaryMonthly: number | null;
  salaryAnnual: number | null;
  monthsPerYear: number | null;
  signingBonus: number | null;
  startDate: string;
  replyBy: string;
  team: string;
  pros: string;
  cons: string;
  scores: OfferScores;
}

export interface ApplicationRecord {
  id: number;
  company: string;
  title: string;
  jobId: number | null;
  jobTitle: string | null;
  resumeId: number | null;
  resumeTitle: string | null;
  appliedOn: string;
  stage: ApplicationStage;
  channel: string;
  offer: OfferData | null;
  note: string;
  nextActionAt: string | null;
  nextActionNote: string;
  createdAt: string;
  updatedAt: string;
  stageLog: ApplicationStageLog[];
  links: {
    interviews: {
      id: number;
      started_at: string;
      ended_at: string | null;
      overall_score: number | null;
      mode: string;
      status: string;
    }[];
    reviews: { id: number; question: string; rating: number; created_at: string }[];
  };
}

export interface ApplicationAnalyticsBucket {
  key?: string;
  resumeId?: number | null;
  resumeTitle?: string | null;
  total: number;
  replied: number;
  interviewed: number;
  offered: number;
  firstReplyMedianDays: number | null;
}

export interface ApplicationAnalytics {
  from: string | null;
  to: string | null;
  total: number;
  excludedWithdrawn: number;
  funnel: { replied: number; interviewed: number; offered: number; unreplied: number };
  firstReplyMedianDays: number | null;
  byChannel: ApplicationAnalyticsBucket[];
  byJobType: ApplicationAnalyticsBucket[];
  byMonth: ApplicationAnalyticsBucket[];
  byResume: ApplicationAnalyticsBucket[];
  coverage: { linked: number; total: number };
}

export interface ApplicationCalendarEvent {
  date: string;
  type: 'applied' | 'followup' | 'deadline' | 'stage';
  applicationId?: number;
  jobId?: number;
  company?: string;
  title?: string;
  stage?: ApplicationStage;
  fromStage?: ApplicationStage | null;
  toStage?: ApplicationStage;
  note?: string;
}

export interface ApplicationCalendar {
  from: string;
  to: string;
  events: ApplicationCalendarEvent[];
}

export interface BankItem {
  id: number;
  question: string;
  category: string;
  job_id: number | null;
  source: string;
  weak: number;
  ask_count: number;
  last_score: number | null;
  last_practiced_at: string | null;
  created_at: string;
  next_review_at?: string | null;
  review_stage?: number | null;
}

export type ReviewKind = 'bank' | 'review';
export type ReviewResult = 'good' | 'ok' | 'again';

export interface ReviewTask {
  kind: ReviewKind;
  refId: number;
  question: string;
  category: string | null;
  jobTitle: string | null;
  weak: number;
  stage: number;
  dueAt: string;
  overdueDays: number;
  lastReviewedAt: string | null;
  reps: number;
  rating: number | null;
  myAnswer: string | null;
  improvement: string | null;
  lastScore: number | null;
  askCount: number | null;
}

export interface ReviewPlan {
  today: string;
  dueCount: number;
  overdueCount: number;
  scheduled: number;
  nextDueAt: string | null;
  ladder: number[];
  tasks: ReviewTask[];
}

export interface ReviewResultRecord {
  kind: ReviewKind;
  refId: number;
  result: ReviewResult;
  resultLabel: string;
  stage: number;
  intervalDays: number;
  dueAt: string;
  nextDueAt: string;
  ladder: number[];
}

export interface JdAnalysisRecord {
  id: number;
  resume_id: number | null;
  job_id: number | null;
  jd: string;
  score: number;
  source: string;
  created_at: string;
  result: JdMatchResult;
}

export interface GrowthDims {
  structure: number;
  content: number;
  expression: number;
}

export interface GrowthPoint {
  id: number;
  jobId: number | null;
  jobTitle: string;
  startedAt: string;
  score: number;
  dims: GrowthDims | null;
}

export interface GrowthRadarSide {
  label: string;
  n: number;
  dims: GrowthDims;
}

export interface GrowthGroup {
  key: string;
  jobId: number | null;
  label: string;
  count: number;
  points: GrowthPoint[];
  radar: { early: GrowthRadarSide | null; recent: GrowthRadarSide | null };
}

export interface GrowthStats {
  totalFinished: number;
  groups: GrowthGroup[];
  generatedAt: string;
}

export interface FailureTagStat {
  tag: string;
  count: number;
  share: number;
  advice: string;
  rank: number;
}

export interface ReviewAttribution {
  total: number;
  tagged: number;
  untagged: number;
  items: FailureTagStat[];
  top: FailureTagStat | null;
  tags: string[];
}

export interface StagnationItem {
  id: number;
  company: string;
  title: string;
  stage: ApplicationStage;
  appliedOn: string;
  daysSinceApplied: number;
  lastChangeAt: string;
  daysSinceChange: number;
  replied: boolean;
  reason: string | null;
  nextActionAt: string | null;
  nextActionNote: string;
}

export interface ApplicationStagnation {
  today: string;
  active: number;
  needFollowUp: number;
  noReply: number;
  todayItems: StagnationItem[];
  items: StagnationItem[];
}

export interface HealthScore {
  key: string;
  label: string;
  score: number;
  detail: string;
}

export interface HealthTrendWeek {
  label: string;
  from: string;
  to: string;
  applications: number;
  replies: number;
  interviews: number;
  reviews: number;
  score: number;
}

export interface HealthData {
  generatedAt: string;
  overall: number;
  grade: string;
  scores: HealthScore[];
  trend: HealthTrendWeek[];
  suggestions: string[];
  raw: {
    applications: number;
    applications30d: number;
    replied: number;
    interviewed: number;
    finishedInterviews: number;
    reviews: number;
    bankTotal: number;
    bankWeak: number;
  };
}

export interface CrossGapItem {
  keyword: string;
  jobs: number;
  share: number;
  covered: boolean;
  priority: number;
}

export interface CrossGapData {
  jobCount: number;
  analysisCount: number;
  items: CrossGapItem[];
  top: CrossGapItem[];
  direction: string;
}

export interface TimelineEvent {
  id: string;
  kind: 'application' | 'stage' | 'interview' | 'review' | 'offer';
  date: string;
  title: string;
  detail: string;
  score: number | null;
}

export interface TimelineData {
  generatedAt: string;
  events: TimelineEvent[];
  scorePoints: { date: string; score: number; title: string }[];
  summary: { applications: number; interviews: number; reviews: number; offers: number };
}

export interface ConsistencyIssue {
  key: string;
  type: string;
  severity: 'warn' | 'error';
  message: string;
  action: 'fix' | 'ignore' | 'both';
}

export interface ConsistencyData {
  items: ConsistencyIssue[];
  total: number;
  ignored: number;
  errors: number;
  warnings: number;
}

export interface RhythmWeek {
  week: string;
  from: string;
  to: string;
  applications: number;
  replies: number;
  interviews: number;
  reviews: number;
  prepMinutes: number;
  status: string;
  note: string;
}

export interface RhythmData {
  generatedAt: string;
  weeks: RhythmWeek[];
  currentWeek: string;
  checkin: { week: string; status: string; prepMinutes: number; note: string } | null;
  statusOptions: string[];
  zeroReplyWeeks: number;
  activeNoReply: number;
  alert: string;
  advice: string;
  totals: { applications: number; interviews: number; reviews: number; prepMinutes: number };
}

export interface CompanyExperience {
  id: number;
  company: string;
  job_id: number | null;
  interview_id: number | null;
  score: number;
  rounds: number;
  wait_minutes: number;
  punctual: number;
  gave_feedback: number;
  note: string;
  created_at: string;
  job_title?: string | null;
}

export interface CompanyReminder {
  matched: boolean;
  items: CompanyExperience[];
  message: string;
  avgScore?: number;
  pitfalls?: string[];
}

export interface MaterialItem {
  id: number;
  name: string;
  category: string;
  available: number;
  expires_on: string | null;
  note: string;
  status: 'ready' | 'missing' | 'expiring';
  daysLeft: number | null;
  reason: string;
}

export interface MaterialSummary {
  total: number;
  ready: number;
  missing: number;
  expiring: number;
}

export interface MaterialCheck {
  ready: boolean;
  missing: MaterialItem[];
  expiring: MaterialItem[];
  summary: MaterialSummary;
  advice: string;
}

export interface RoundBrief {
  job: { id: number; title: string; company: string } | null;
  round: { no: number; name: string; interviewer: string; focus: string; tips: string[] };
  basedOn: { interviewId: number; score: number | null; endedAt: string | null; preset: string } | null;
  weaknesses: string[];
  reviewPoints: string[];
  summary: string;
  lastQuestions: string[];
  jdMissing: string[];
}

export interface DemoStatus {
  present: boolean;
  total: number;
  counts: { profile: number; job: number; resume: number; analysis: number; interview: number; review: number; bank: number };
  loadedAt: string | null;
}

export interface DossierMatch {
  score: number;
  verdict: string;
  covered: { requirement: string; status: CoverageStatus; evidence: string }[];
  missingKeywords: string[];
  actions: string[];
  created_at: string;
}

export interface DossierInterview {
  id: number;
  startedAt: string;
  jobTitle: string;
  overallScore: number;
  dims: GrowthDims | null;
}

export interface DossierLatestReport {
  id: number;
  startedAt: string;
  overallScore: number;
  roundScores: { round: string; score: number; comment: string }[];
  weaknesses: string[];
  reviewPoints: string[];
  summary: string;
}

export interface DossierReview {
  id: number;
  question: string;
  improvement: string;
  rating: number;
  tags: string;
  created_at: string;
}

export interface DossierWeakItem {
  id: number;
  question: string;
  category: string;
  last_score: number | null;
  ask_count: number;
  next_review_at: string | null;
}

export interface Dossier {
  generatedAt: string;
  profile: Profile;
  resume: { id: number; title: string; content: string; job_id: number | null; updated_at: string } | null;
  job: { id: number; title: string; company: string; jd: string } | null;
  match: DossierMatch | null;
  scope: { jobScoped: boolean; label: string };
  interviews: DossierInterview[];
  latest: DossierLatestReport | null;
  growth: {
    totalFinished: number;
    count: number;
    points: { id: number; startedAt: string; score: number }[];
    radar: { early: GrowthRadarSide | null; recent: GrowthRadarSide | null };
  };
  reviews: { total: number; items: DossierReview[] };
  bank: { total: number; weak: number; items: DossierWeakItem[] };
}
