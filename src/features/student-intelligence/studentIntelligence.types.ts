
export type DataStatus = 'available' | 'insufficient_data' | 'no_data';

/**
 * records_unit: what records_considered counts.
 * - 'responses': detail/counter-derived question responses considered
 *   (after filters, before pagination) - overview, trend, subjects, topics,
 *   weaknesses, strengths.
 * - 'attempts': exam attempts - exam-history (filtered total, before page
 *   slice), exam-comparison (attempts compared), profile (null records).
 * M5 divergence: overview totals INCLUDE counter-fallback attempts with no
 * detail rows; subject/topic sums cover detail rows only, so sums may differ.
 */
export interface intelligenceMeta {
  data_status: DataStatus;
  records_considered: number | null;
  records_unit: 'responses' | 'attempts';
  period: { from: string | null; to: string | null } | null;
  generated_at: string;
}

export interface StudentIntelligenceOptions {
  from?: string | null;
  to?: string | null;
  periodDays?: 7 | 30 | 90;
  subjectId?: string | null;
  topicId?: string | null;
  examId?: string | null;
  historyId?: string | null;
  historyIds?: string[];
  page?: number;
  limit?: number;
}

export interface StudentProfile {
  id: string;
  full_name: string | null;
  class_level: string | null;
  group: string | null;
  education_board: string | null;
  batch_year: string | null;
  hsc_batch: string | null;
  hsc_group: string | null;
  admission_targets: string[];
  total_xp: number;
  current_streak: number;
}
