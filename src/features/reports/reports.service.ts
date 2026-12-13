import { supabaseAdmin } from '../../config/supabaseAdmin';
import { CreateReportDTO } from './reports.types';
import {
  parseReportScreenshot,
  validateCreateReport,
} from './reports.validation';
import {
  destroySupportAttachment,
  parseSupportAttachment,
  uploadSupportAttachments,
} from '../support/support.attachments';
import { SupportAttachmentError } from '../support/support.errors';

export const createReport = async (userId: string, data: CreateReportDTO) => {
  // Validate before any upload so deterministic failures never orphan files.
  validateCreateReport(data);

  // An attached screenshot is uploaded before the report exists, so a failed
  // upload fails the whole request instead of saving a report without it. A
  // client-supplied screenshot_url is ignored: only uploaded files are stored.
  const screenshotInput = parseReportScreenshot(data.screenshot);
  let screenshotUrl: string | null = null;
  let uploadedPublicId: string | null = null;
  if (screenshotInput) {
    const parsed = parseSupportAttachment(screenshotInput);
    const [uploaded] = await uploadSupportAttachments(
      [parsed],
      userId,
      `porokh_reports/${userId}`
    );
    screenshotUrl = uploaded?.url ?? null;
    uploadedPublicId = uploaded?.public_id ?? null;
    if (!screenshotUrl) {
      throw new SupportAttachmentError('Attachment upload failed', 502);
    }
  }
  // ১. প্রথমে user_reports টেবিলে রিপোর্ট সেভ করা
  const { data: report, error: reportError } = await supabaseAdmin
    .from('user_reports')
    .insert({
      reporter_user_id: userId,
      type: data.type,
      report_reason: data.report_reason,
      description: data.description || null,
      target_question_id: data.target_question_id || null,
      target_exam_id: data.target_exam_id || null,
      target_message_id: data.target_message_id || null,
      target_user_id: data.target_user_id || null,
      screenshot_url: screenshotUrl,
      status: 'pending'
    })
    .select()
    .single();

  if (reportError) {
    if (uploadedPublicId) {
      await destroySupportAttachment(uploadedPublicId);
    }
    throw new Error(`Failed to create report: ${reportError.message}`);
  }

  // ২. যদি target_question_id বা target_exam_id থাকে, তাহলে admin_alerts-এ অ্যালার্ট জেনারেট করা
  if (data.target_question_id || data.target_exam_id) {
    const targetType = data.target_question_id ? 'Question' : 'Exam';
    const targetId = data.target_question_id || data.target_exam_id;
    
    const { error: alertError } = await supabaseAdmin
      .from('admin_alerts')
      .insert({
        title: `Content Issue Reported (${targetType})`,
        message: `A student reported an issue regarding ${targetType} ID: ${targetId}. Reason: ${data.report_reason}`,
        type: 'content_error',
        priority: 'high',
        status: 'pending',
        is_read: false,
        meta_data: {
          report_id: report.id,
          target_question_id: data.target_question_id || null,
          target_exam_id: data.target_exam_id || null
        },
        action_link: `/admin/reports/${report.id}` // ড্যাশবোর্ডে অ্যাকশনের জন্য লিংক
      });

    if (alertError) {
      // অ্যালার্ট তৈরিতে কোনো সমস্যা হলে শুধু লগ করা হচ্ছে, 
      // যাতে স্টুডেন্টের রিপোর্ট সাবমিশনে কোনো বাধা না আসে।
      console.error(`Failed to create admin alert for report ${report.id}:`, alertError.message);
    }
  }

  return report;
};
