/**
 * Exam generation templates.
 *
 * A template stores a *configuration*: the admission scope, the subject
 * distribution and the paper rules. It never stores questions. Reusing a
 * template therefore draws a fresh set, which is the whole point - a saved
 * template is a recipe, not a frozen paper.
 */

import { supabase } from '../../config/supabase';
import { ExamAuthoringError, MAX_EXAM_DURATION_MIN, MIN_EXAM_DURATION_MIN } from './exam.authoring';
import { SHIFT_VALUES, parseDistribution, type ExamGenerationDistributionItem } from './exam.generation';

type AnyObject = Record<string, any>;

export interface ExamTemplate {
  id: string;
  name: string;
  description: string | null;
  category: string;
  track: string | null;
  exam_type: string | null;
  institution_id: string | null;
  admission_unit_id: string | null;
  shift: string | null;
  exam_year_label: string | null;
  duration_min: number | null;
  default_negative_marks: number | null;
  pass_mark: number | null;
  is_premium: boolean;
  show_leaderboard: boolean;
  instructions: string | null;
  instructions_en: string | null;
  is_active: boolean;
  created_at: string | null;
  updated_at: string | null;
  items: Array<{ subject_id: string; question_count: number; sequence: number }>;
  total_questions: number;
}

const TEMPLATE_COLUMNS = `
  id, name, description, category, track, exam_type, institution_id, admission_unit_id,
  shift, exam_year_label, duration_min, default_negative_marks, pass_mark, is_premium,
  show_leaderboard, instructions, instructions_en, is_active, created_at, updated_at,
  exam_template_items(subject_id, question_count, sequence)
`;

const mapTemplate = (row: AnyObject): ExamTemplate => {
  const items = ((row.exam_template_items ?? []) as AnyObject[])
    .map((item) => ({
      subject_id: String(item.subject_id),
      question_count: Number(item.question_count ?? 0),
      sequence: Number(item.sequence ?? 0),
    }))
    .sort((a, b) => a.sequence - b.sequence || a.subject_id.localeCompare(b.subject_id));

  return {
    id: String(row.id),
    name: String(row.name ?? ''),
    description: row.description ?? null,
    category: String(row.category ?? 'admission'),
    track: row.track ?? null,
    exam_type: row.exam_type ?? null,
    institution_id: row.institution_id ?? null,
    admission_unit_id: row.admission_unit_id ?? null,
    shift: row.shift ?? null,
    exam_year_label: row.exam_year_label ?? null,
    duration_min: row.duration_min ?? null,
    default_negative_marks: row.default_negative_marks === null ? null : Number(row.default_negative_marks),
    pass_mark: row.pass_mark === null ? null : Number(row.pass_mark),
    is_premium: row.is_premium === true,
    show_leaderboard: row.show_leaderboard !== false,
    instructions: row.instructions ?? null,
    instructions_en: row.instructions_en ?? null,
    is_active: row.is_active !== false,
    created_at: row.created_at ?? null,
    updated_at: row.updated_at ?? null,
    items,
    total_questions: items.reduce((sum, item) => sum + item.question_count, 0),
  };
};

export interface TemplateInput {
  name: string;
  description: string | null;
  category: string;
  track: string | null;
  exam_type: string | null;
  institution_id: string | null;
  admission_unit_id: string | null;
  shift: string | null;
  exam_year_label: string | null;
  duration_min: number | null;
  default_negative_marks: number | null;
  pass_mark: number | null;
  is_premium: boolean;
  show_leaderboard: boolean;
  instructions: string | null;
  instructions_en: string | null;
  distribution: ExamGenerationDistributionItem[];
}

const readOptionalString = (value: unknown, field: string, max = 500): string | null => {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') {
    throw new ExamAuthoringError(`${field} must be a string`, 400, 'VALIDATION_FAILED');
  }

  const trimmed = value.trim();

  if (!trimmed) return null;
  if (trimmed.length > max) {
    throw new ExamAuthoringError(`${field} must be at most ${max} characters`, 400, 'VALIDATION_FAILED');
  }

  return trimmed;
};

const readOptionalNumber = (
  value: unknown,
  field: string,
  { min, max }: { min?: number; max?: number } = {}
): number | null => {
  if (value === undefined || value === null || value === '') return null;

  const parsed = typeof value === 'number' ? value : Number(String(value).trim());

  if (!Number.isFinite(parsed)) {
    throw new ExamAuthoringError(`${field} must be a number`, 400, 'VALIDATION_FAILED');
  }

  if (min !== undefined && parsed < min) {
    throw new ExamAuthoringError(`${field} must be at least ${min}`, 400, 'VALIDATION_FAILED');
  }

  if (max !== undefined && parsed > max) {
    throw new ExamAuthoringError(`${field} must be at most ${max}`, 400, 'VALIDATION_FAILED');
  }

  return parsed;
};

/** Validates a template payload. Pure, so the rules are unit tested. */
export const parseTemplateInput = (input: unknown): TemplateInput => {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new ExamAuthoringError('A JSON object body is required', 400, 'VALIDATION_FAILED');
  }

  const source = input as AnyObject;
  const name = readOptionalString(source.name, 'name', 120);

  if (!name) {
    throw new ExamAuthoringError('name is required', 400, 'VALIDATION_FAILED', { field: 'name' });
  }

  const shift = readOptionalString(source.shift, 'shift', 16);

  if (shift && !(SHIFT_VALUES as readonly string[]).includes(shift)) {
    throw new ExamAuthoringError(`shift must be one of: ${SHIFT_VALUES.join(', ')}`, 400, 'INVALID_SHIFT');
  }

  const examYearLabel = readOptionalString(source.exam_year_label, 'exam_year_label', 32);

  if (examYearLabel && !/^\d{4}(-\d{2})?$/.test(examYearLabel)) {
    throw new ExamAuthoringError('exam_year_label must look like 2024 or 2024-25', 400, 'INVALID_YEAR_LABEL');
  }

  const duration = readOptionalNumber(source.duration_min, 'duration_min', {
    min: MIN_EXAM_DURATION_MIN,
    max: MAX_EXAM_DURATION_MIN,
  });

  if (duration !== null && !Number.isInteger(duration)) {
    throw new ExamAuthoringError('duration_min must be a whole number of minutes', 400, 'VALIDATION_FAILED');
  }

  return {
    name,
    description: readOptionalString(source.description, 'description', 1000),
    category: readOptionalString(source.category, 'category', 32) ?? 'admission',
    track: readOptionalString(source.track, 'track', 32),
    exam_type: readOptionalString(source.exam_type, 'exam_type', 32),
    institution_id: readOptionalString(source.institution_id, 'institution_id', 64),
    admission_unit_id: readOptionalString(source.admission_unit_id, 'admission_unit_id', 64),
    shift,
    exam_year_label: examYearLabel,
    duration_min: duration,
    default_negative_marks: readOptionalNumber(source.default_negative_marks, 'default_negative_marks', { min: 0 }),
    pass_mark: readOptionalNumber(source.pass_mark, 'pass_mark', { min: 0 }),
    is_premium: source.is_premium === true,
    show_leaderboard: source.show_leaderboard !== false,
    instructions: readOptionalString(source.instructions, 'instructions', 4000),
    instructions_en: readOptionalString(source.instructions_en, 'instructions_en', 4000),
    distribution: parseDistribution(source.distribution),
  };
};

export class ExamTemplateService {
  static async list(): Promise<ExamTemplate[]> {
    const { data, error } = await supabase
      .from('exam_templates')
      .select(TEMPLATE_COLUMNS)
      .eq('is_active', true)
      .order('created_at', { ascending: false });

    if (error) throw new Error(error.message);

    return ((data ?? []) as AnyObject[]).map(mapTemplate);
  }

  static async get(id: string): Promise<ExamTemplate> {
    const { data, error } = await supabase
      .from('exam_templates')
      .select(TEMPLATE_COLUMNS)
      .eq('id', id)
      .maybeSingle();

    if (error) throw new Error(error.message);
    if (!data) throw new ExamAuthoringError('Template not found', 404, 'TEMPLATE_NOT_FOUND');

    return mapTemplate(data as AnyObject);
  }

  private static async assertUnitAndSubjects(input: TemplateInput): Promise<string | null> {
    let institutionId = input.institution_id;

    if (input.admission_unit_id) {
      const { data: unit, error } = await supabase
        .from('admission_units')
        .select('id, institution_id')
        .eq('id', input.admission_unit_id)
        .maybeSingle();

      if (error) throw new Error(error.message);
      if (!unit) {
        throw new ExamAuthoringError('Admission unit not found', 400, 'ADMISSION_UNIT_NOT_FOUND');
      }

      const unitInstitutionId = String(unit.institution_id ?? '');

      if (institutionId && institutionId !== unitInstitutionId) {
        throw new ExamAuthoringError(
          'The selected unit does not belong to the selected university',
          400,
          'ADMISSION_UNIT_MISMATCH'
        );
      }

      institutionId = unitInstitutionId;
    }

    const subjectIds = input.distribution.map((item) => item.subject_id);
    const { data: subjects, error: subjectError } = await supabase
      .from('subjects')
      .select('id')
      .in('id', subjectIds);

    if (subjectError) throw new Error(subjectError.message);

    const known = new Set(((subjects ?? []) as AnyObject[]).map((row) => String(row.id)));
    const unknown = subjectIds.filter((id) => !known.has(id));

    if (unknown.length > 0) {
      throw new ExamAuthoringError('Unknown subject(s) in the distribution', 400, 'SUBJECT_NOT_FOUND', {
        subject_ids: unknown,
      });
    }

    return institutionId || null;
  }

  static async create(input: TemplateInput, adminId: string | null): Promise<ExamTemplate> {
    const institutionId = await this.assertUnitAndSubjects(input);

    const { data: template, error } = await supabase
      .from('exam_templates')
      .insert([
        {
          name: input.name,
          description: input.description,
          category: input.category,
          track: input.track,
          exam_type: input.exam_type,
          institution_id: institutionId,
          admission_unit_id: input.admission_unit_id,
          shift: input.shift,
          exam_year_label: input.exam_year_label,
          duration_min: input.duration_min,
          default_negative_marks: input.default_negative_marks,
          pass_mark: input.pass_mark,
          is_premium: input.is_premium,
          show_leaderboard: input.show_leaderboard,
          instructions: input.instructions,
          instructions_en: input.instructions_en,
          created_by: adminId,
        },
      ])
      .select('id')
      .single();

    if (error) throw new Error(error.message);

    const templateId = String((template as AnyObject).id);

    await this.replaceItems(templateId, input.distribution);

    return this.get(templateId);
  }

  private static async replaceItems(
    templateId: string,
    distribution: ExamGenerationDistributionItem[]
  ): Promise<void> {
    const { error: deleteError } = await supabase
      .from('exam_template_items')
      .delete()
      .eq('template_id', templateId);

    if (deleteError) throw new Error(deleteError.message);

    if (distribution.length === 0) return;

    const { error } = await supabase.from('exam_template_items').insert(
      distribution.map((item, index) => ({
        template_id: templateId,
        subject_id: item.subject_id,
        question_count: item.question_count,
        sequence: index + 1,
      }))
    );

    if (error) throw new Error(error.message);
  }

  static async update(id: string, input: TemplateInput): Promise<ExamTemplate> {
    await this.get(id);
    const institutionId = await this.assertUnitAndSubjects(input);

    const { error } = await supabase
      .from('exam_templates')
      .update({
        name: input.name,
        description: input.description,
        category: input.category,
        track: input.track,
        exam_type: input.exam_type,
        institution_id: institutionId,
        admission_unit_id: input.admission_unit_id,
        shift: input.shift,
        exam_year_label: input.exam_year_label,
        duration_min: input.duration_min,
        default_negative_marks: input.default_negative_marks,
        pass_mark: input.pass_mark,
        is_premium: input.is_premium,
        show_leaderboard: input.show_leaderboard,
        instructions: input.instructions,
        instructions_en: input.instructions_en,
      })
      .eq('id', id);

    if (error) throw new Error(error.message);

    await this.replaceItems(id, input.distribution);

    return this.get(id);
  }

  /** Copies a template's configuration under a new name. Questions are never copied. */
  static async duplicate(id: string, adminId: string | null): Promise<ExamTemplate> {
    const source = await this.get(id);

    return this.create(
      {
        name: `${source.name} (copy)`.slice(0, 120),
        description: source.description,
        category: source.category,
        track: source.track,
        exam_type: source.exam_type,
        institution_id: source.institution_id,
        admission_unit_id: source.admission_unit_id,
        shift: source.shift,
        exam_year_label: source.exam_year_label,
        duration_min: source.duration_min,
        default_negative_marks: source.default_negative_marks,
        pass_mark: source.pass_mark,
        is_premium: source.is_premium,
        show_leaderboard: source.show_leaderboard,
        instructions: source.instructions,
        instructions_en: source.instructions_en,
        distribution: source.items.map((item) => ({
          subject_id: item.subject_id,
          question_count: item.question_count,
        })),
      },
      adminId
    );
  }

  static async remove(id: string): Promise<{ id: string }> {
    const { error } = await supabase.from('exam_templates').delete().eq('id', id);

    if (error) throw new Error(error.message);

    return { id };
  }
}
