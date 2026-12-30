export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.2"
  }
  public: {
    Tables: {
      _imp_19954f341eee49be: {
        Row: {
          ans: number
          chapter_id: string
          excl: string | null
          o1bn: string
          o1en: string
          o2bn: string
          o2en: string
          o3bn: string
          o3en: string
          o4bn: string
          o4en: string
          printed_num: number
          q_bn: string
          q_en: string
          qid: string | null
          section: string
          source_label: string
          source_page: string
          subject_id: string
          topic_id: string
        }
        ComputedFields: never
        Insert: {
          ans: number
          chapter_id: string
          excl?: string | null
          o1bn: string
          o1en: string
          o2bn: string
          o2en: string
          o3bn: string
          o3en: string
          o4bn: string
          o4en: string
          printed_num: number
          q_bn: string
          q_en: string
          qid?: string | null
          section: string
          source_label: string
          source_page: string
          subject_id: string
          topic_id: string
        }
        Update: {
          ans?: number
          chapter_id?: string
          excl?: string | null
          o1bn?: string
          o1en?: string
          o2bn?: string
          o2en?: string
          o3bn?: string
          o3en?: string
          o4bn?: string
          o4en?: string
          printed_num?: number
          q_bn?: string
          q_en?: string
          qid?: string | null
          section?: string
          source_label?: string
          source_page?: string
          subject_id?: string
          topic_id?: string
        }
        Relationships: []
      }
      _imp_2d6f9e: {
        Row: {
          ans: number
          chapter_id: string
          k: string
          num: string
          o1bn: string
          o1en: string | null
          o2bn: string
          o2en: string | null
          o3bn: string
          o3en: string | null
          o4bn: string
          o4en: string | null
          section: string
          subject_id: string
          text_bn: string
          text_en: string | null
          topic_id: string
        }
        ComputedFields: never
        Insert: {
          ans: number
          chapter_id: string
          k: string
          num: string
          o1bn: string
          o1en?: string | null
          o2bn: string
          o2en?: string | null
          o3bn: string
          o3en?: string | null
          o4bn: string
          o4en?: string | null
          section: string
          subject_id: string
          text_bn: string
          text_en?: string | null
          topic_id: string
        }
        Update: {
          ans?: number
          chapter_id?: string
          k?: string
          num?: string
          o1bn?: string
          o1en?: string | null
          o2bn?: string
          o2en?: string | null
          o3bn?: string
          o3en?: string | null
          o4bn?: string
          o4en?: string | null
          section?: string
          subject_id?: string
          text_bn?: string
          text_en?: string | null
          topic_id?: string
        }
        Relationships: []
      }
      _imp_run2_log: {
        Row: {
          dup_q: number | null
          new_q: number | null
          new_r: number | null
          run_at: string | null
        }
        ComputedFields: never
        Insert: {
          dup_q?: number | null
          new_q?: number | null
          new_r?: number | null
          run_at?: string | null
        }
        Update: {
          dup_q?: number | null
          new_q?: number | null
          new_r?: number | null
          run_at?: string | null
        }
        Relationships: []
      }
      access_grants: {
        Row: {
          created_at: string
          expires_at: string | null
          features: string[] | null
          grant_type: string
          granted_by: string | null
          id: string
          reason: string | null
          revoked_at: string | null
          revoked_by: string | null
          scope: string
          source: string
          starts_at: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          expires_at?: string | null
          features?: string[] | null
          grant_type: string
          granted_by?: string | null
          id?: string
          reason?: string | null
          revoked_at?: string | null
          revoked_by?: string | null
          scope: string
          source?: string
          starts_at?: string
          user_id?: string | null
        }
        Update: {
          created_at?: string
          expires_at?: string | null
          features?: string[] | null
          grant_type?: string
          granted_by?: string | null
          id?: string
          reason?: string | null
          revoked_at?: string | null
          revoked_by?: string | null
          scope?: string
          source?: string
          starts_at?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "access_grants_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      achievements_master: {
        Row: {
          condition_type: string | null
          condition_value: Json | null
          description: string | null
          description_en: string | null
          icon_url: string | null
          id: string
          title: string
          title_en: string | null
          xp_reward: number | null
        }
        ComputedFields: never
        Insert: {
          condition_type?: string | null
          condition_value?: Json | null
          description?: string | null
          description_en?: string | null
          icon_url?: string | null
          id: string
          title: string
          title_en?: string | null
          xp_reward?: number | null
        }
        Update: {
          condition_type?: string | null
          condition_value?: Json | null
          description?: string | null
          description_en?: string | null
          icon_url?: string | null
          id?: string
          title?: string
          title_en?: string | null
          xp_reward?: number | null
        }
        Relationships: []
      }
      admin_alerts: {
        Row: {
          action_link: string | null
          created_at: string | null
          id: string
          is_read: boolean | null
          message: string
          meta_data: Json | null
          priority: string
          resolved_at: string | null
          resolved_by: string | null
          status: string
          target_admin_id: string | null
          title: string
          type: string
        }
        ComputedFields: never
        Insert: {
          action_link?: string | null
          created_at?: string | null
          id?: string
          is_read?: boolean | null
          message: string
          meta_data?: Json | null
          priority: string
          resolved_at?: string | null
          resolved_by?: string | null
          status?: string
          target_admin_id?: string | null
          title?: string
          type: string
        }
        Update: {
          action_link?: string | null
          created_at?: string | null
          id?: string
          is_read?: boolean | null
          message?: string
          meta_data?: Json | null
          priority?: string
          resolved_at?: string | null
          resolved_by?: string | null
          status?: string
          target_admin_id?: string | null
          title?: string
          type?: string
        }
        Relationships: [
          {
            foreignKeyName: "admin_alerts_resolved_by_fkey"
            columns: ["resolved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "admin_alerts_target_admin_id_fkey"
            columns: ["target_admin_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      admin_auth_sessions: {
        Row: {
          auth_session_id: string
          created_at: string
          id: string
          last_seen_at: string
          revoked_at: string | null
          revoked_by: string | null
          two_factor_verified_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          auth_session_id: string
          created_at?: string
          id?: string
          last_seen_at?: string
          revoked_at?: string | null
          revoked_by?: string | null
          two_factor_verified_at?: string | null
          user_id: string
        }
        Update: {
          auth_session_id?: string
          created_at?: string
          id?: string
          last_seen_at?: string
          revoked_at?: string | null
          revoked_by?: string | null
          two_factor_verified_at?: string | null
          user_id?: string
        }
        Relationships: []
      }
      admin_login_history: {
        Row: {
          admin_id: string | null
          device_details: string | null
          failure_reason: string | null
          id: string
          ip_address: string | null
          location: string | null
          login_at: string
          login_status: string
          logout_at: string | null
        }
        ComputedFields: never
        Insert: {
          admin_id?: string | null
          device_details?: string | null
          failure_reason?: string | null
          id?: string
          ip_address?: string | null
          location?: string | null
          login_at?: string
          login_status: string
          logout_at?: string | null
        }
        Update: {
          admin_id?: string | null
          device_details?: string | null
          failure_reason?: string | null
          id?: string
          ip_address?: string | null
          location?: string | null
          login_at?: string
          login_status?: string
          logout_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "admin_login_history_admin_id_fkey"
            columns: ["admin_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "admin_login_history_admin_id_idx"
            columns: ["admin_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      admin_performance_stats: {
        Row: {
          admin_id: string
          content_reviews_completed: number | null
          id: number
          last_updated_at: string | null
          month: string
          questions_approved: number | null
          questions_created: number | null
          support_tickets_resolved: number | null
          users_banned: number | null
        }
        ComputedFields: never
        Insert: {
          admin_id: string
          content_reviews_completed?: number | null
          id?: number
          last_updated_at?: string | null
          month: string
          questions_approved?: number | null
          questions_created?: number | null
          support_tickets_resolved?: number | null
          users_banned?: number | null
        }
        Update: {
          admin_id?: string
          content_reviews_completed?: number | null
          id?: number
          last_updated_at?: string | null
          month?: string
          questions_approved?: number | null
          questions_created?: number | null
          support_tickets_resolved?: number | null
          users_banned?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "admin_performance_stats_admin_id_fkey"
            columns: ["admin_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      admin_sessions: {
        Row: {
          admin_id: string | null
          device_id: string | null
          id: string
          is_2fa_verified: boolean | null
          last_active: string | null
        }
        ComputedFields: never
        Insert: {
          admin_id?: string | null
          device_id?: string | null
          id?: string
          is_2fa_verified?: boolean | null
          last_active?: string | null
        }
        Update: {
          admin_id?: string | null
          device_id?: string | null
          id?: string
          is_2fa_verified?: boolean | null
          last_active?: string | null
        }
        Relationships: []
      }
      admin_totp_replay: {
        Row: {
          last_step: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          last_step: number
          updated_at?: string
          user_id: string
        }
        Update: {
          last_step?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      admission_group_types: {
        Row: {
          code: string
          created_at: string
          display_order: number
          is_active: boolean
          name_bn: string
          name_en: string
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          display_order?: number
          is_active?: boolean
          name_bn: string
          name_en: string
        }
        Update: {
          code?: string
          created_at?: string
          display_order?: number
          is_active?: boolean
          name_bn?: string
          name_en?: string
        }
        Relationships: []
      }
      admission_units: {
        Row: {
          code: string
          created_at: string
          description: string | null
          display_order: number
          group_type: string | null
          id: string
          institution_id: string
          is_active: boolean
          name_bn: string
          name_en: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          description?: string | null
          display_order?: number
          group_type?: string | null
          id?: string
          institution_id: string
          is_active?: boolean
          name_bn: string
          name_en?: string | null
          updated_at?: string
        }
        Update: {
          code?: string
          created_at?: string
          description?: string | null
          display_order?: number
          group_type?: string | null
          id?: string
          institution_id?: string
          is_active?: boolean
          name_bn?: string
          name_en?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "admission_units_group_type_fkey"
            columns: ["group_type"]
            isOneToOne: false
            referencedRelation: "admission_group_types"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "admission_units_institution_id_fkey"
            columns: ["institution_id"]
            isOneToOne: false
            referencedRelation: "institutions"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_chat_messages: {
        Row: {
          completion_tokens: number | null
          content: string
          created_at: string | null
          id: string
          images: Json
          prompt_tokens: number | null
          role: string
          session_id: string | null
        }
        ComputedFields: never
        Insert: {
          completion_tokens?: number | null
          content: string
          created_at?: string | null
          id?: string
          images?: Json
          prompt_tokens?: number | null
          role: string
          session_id?: string | null
        }
        Update: {
          completion_tokens?: number | null
          content?: string
          created_at?: string | null
          id?: string
          images?: Json
          prompt_tokens?: number | null
          role?: string
          session_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ai_chat_messages_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "ai_chat_sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_chat_sessions: {
        Row: {
          created_at: string | null
          id: string
          last_active_at: string | null
          session_title: string | null
          subject_id: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          id?: string
          last_active_at?: string | null
          session_title?: string | null
          subject_id?: string | null
          user_id?: string | null
        }
        Update: {
          created_at?: string | null
          id?: string
          last_active_at?: string | null
          session_title?: string | null
          subject_id?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ai_chat_sessions_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "subjects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_chat_sessions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_prompts_config: {
        Row: {
          context_name: string
          id: string
          is_active: boolean | null
          system_prompt: string
          temperature: number | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          context_name: string
          id?: string
          is_active?: boolean | null
          system_prompt: string
          temperature?: number | null
          updated_at?: string | null
        }
        Update: {
          context_name?: string
          id?: string
          is_active?: boolean | null
          system_prompt?: string
          temperature?: number | null
          updated_at?: string | null
        }
        Relationships: []
      }
      apk_release: {
        Row: {
          file_size: number
          id: number
          original_filename: string
          published_by: string | null
          released_at: string
          sha256: string
          updated_at: string
          version_code: number
          version_name: string
        }
        ComputedFields: never
        Insert: {
          file_size: number
          id?: number
          original_filename: string
          published_by?: string | null
          released_at?: string
          sha256: string
          updated_at?: string
          version_code: number
          version_name: string
        }
        Update: {
          file_size?: number
          id?: number
          original_filename?: string
          published_by?: string | null
          released_at?: string
          sha256?: string
          updated_at?: string
          version_code?: number
          version_name?: string
        }
        Relationships: []
      }
      apk_release_history: {
        Row: {
          file_size: number
          id: number
          original_filename: string
          published_by: string | null
          recorded_at: string
          released_at: string
          sha256: string
          version_code: number
          version_name: string
        }
        ComputedFields: never
        Insert: {
          file_size: number
          id?: never
          original_filename: string
          published_by?: string | null
          recorded_at?: string
          released_at: string
          sha256: string
          version_code: number
          version_name: string
        }
        Update: {
          file_size?: number
          id?: never
          original_filename?: string
          published_by?: string | null
          recorded_at?: string
          released_at?: string
          sha256?: string
          version_code?: number
          version_name?: string
        }
        Relationships: []
      }
      app_configs: {
        Row: {
          is_force_update_required: boolean | null
          key: string
          maintenance_message: string | null
          maintenance_message_en: string | null
          maintenance_mode: boolean | null
          min_app_version: string | null
          ui_theme_settings: Json | null
          update_redirect_url: string | null
          value: Json | null
        }
        ComputedFields: never
        Insert: {
          is_force_update_required?: boolean | null
          key: string
          maintenance_message?: string | null
          maintenance_message_en?: string | null
          maintenance_mode?: boolean | null
          min_app_version?: string | null
          ui_theme_settings?: Json | null
          update_redirect_url?: string | null
          value?: Json | null
        }
        Update: {
          is_force_update_required?: boolean | null
          key?: string
          maintenance_message?: string | null
          maintenance_message_en?: string | null
          maintenance_mode?: boolean | null
          min_app_version?: string | null
          ui_theme_settings?: Json | null
          update_redirect_url?: string | null
          value?: Json | null
        }
        Relationships: []
      }
      app_error_logs: {
        Row: {
          app_version: string | null
          created_at: string | null
          device_info: Json | null
          error_message: string
          id: string
          stack_trace: string | null
          status: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          app_version?: string | null
          created_at?: string | null
          device_info?: Json | null
          error_message: string
          id?: string
          stack_trace?: string | null
          status?: string | null
          user_id?: string | null
        }
        Update: {
          app_version?: string | null
          created_at?: string | null
          device_info?: Json | null
          error_message?: string
          id?: string
          stack_trace?: string | null
          status?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "app_error_logs_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      app_feedback: {
        Row: {
          admin_notes: string | null
          category: string | null
          comments: string | null
          created_at: string
          device_info: Json | null
          id: string
          page_context: string | null
          rating: number | null
          status: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          admin_notes?: string | null
          category?: string | null
          comments?: string | null
          created_at?: string
          device_info?: Json | null
          id?: string
          page_context?: string | null
          rating?: number | null
          status?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          admin_notes?: string | null
          category?: string | null
          comments?: string | null
          created_at?: string
          device_info?: Json | null
          id?: string
          page_context?: string | null
          rating?: number | null
          status?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "app_feedback_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      audit_logs: {
        Row: {
          action: string
          created_at: string | null
          details: Json | null
          id: string
          target_id: string
          target_table: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          created_at?: string | null
          details?: Json | null
          id?: string
          target_id: string
          target_table: string
          user_id?: string | null
        }
        Update: {
          action?: string
          created_at?: string | null
          details?: Json | null
          id?: string
          target_id?: string
          target_table?: string
          user_id?: string | null
        }
        Relationships: []
      }
      auth_otps: {
        Row: {
          created_at: string | null
          expires_at: string
          id: string
          is_used: boolean | null
          otp_code: string
          phone_number: string
          purpose: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          expires_at: string
          id?: string
          is_used?: boolean | null
          otp_code: string
          phone_number: string
          purpose?: string | null
        }
        Update: {
          created_at?: string | null
          expires_at?: string
          id?: string
          is_used?: boolean | null
          otp_code?: string
          phone_number?: string
          purpose?: string | null
        }
        Relationships: []
      }
      auto_ban_dictionary: {
        Row: {
          auto_delete: boolean | null
          created_at: string | null
          created_by: string | null
          id: string
          match_type: string | null
          word: string
        }
        ComputedFields: never
        Insert: {
          auto_delete?: boolean | null
          created_at?: string | null
          created_by?: string | null
          id?: string
          match_type?: string | null
          word: string
        }
        Update: {
          auto_delete?: boolean | null
          created_at?: string | null
          created_by?: string | null
          id?: string
          match_type?: string | null
          word?: string
        }
        Relationships: [
          {
            foreignKeyName: "auto_ban_dictionary_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      bak_chapters_20261226: {
        Row: {
          created_at: string | null
          curriculum_version: string | null
          description: string | null
          description_en: string | null
          id: string | null
          is_active: boolean | null
          is_premium: boolean | null
          language: string | null
          name_bn: string | null
          name_en: string | null
          sequence: number | null
          slug: string | null
          subject_id: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          curriculum_version?: string | null
          description?: string | null
          description_en?: string | null
          id?: string | null
          is_active?: boolean | null
          is_premium?: boolean | null
          language?: string | null
          name_bn?: string | null
          name_en?: string | null
          sequence?: number | null
          slug?: string | null
          subject_id?: string | null
          updated_at?: string | null
        }
        Update: {
          created_at?: string | null
          curriculum_version?: string | null
          description?: string | null
          description_en?: string | null
          id?: string | null
          is_active?: boolean | null
          is_premium?: boolean | null
          language?: string | null
          name_bn?: string | null
          name_en?: string | null
          sequence?: number | null
          slug?: string | null
          subject_id?: string | null
          updated_at?: string | null
        }
        Relationships: []
      }
      bak_comprehension_map_20261226: {
        Row: {
          chapter_id: string | null
          id: string | null
          subject_id: string | null
          topic_id: string | null
        }
        ComputedFields: never
        Insert: {
          chapter_id?: string | null
          id?: string | null
          subject_id?: string | null
          topic_id?: string | null
        }
        Update: {
          chapter_id?: string | null
          id?: string | null
          subject_id?: string | null
          topic_id?: string | null
        }
        Relationships: []
      }
      bak_comprehension_topic_20261217: {
        Row: {
          id: string | null
          topic_id: string | null
        }
        ComputedFields: never
        Insert: {
          id?: string | null
          topic_id?: string | null
        }
        Update: {
          id?: string | null
          topic_id?: string | null
        }
        Relationships: []
      }
      bak_exam_papers_title_20261220: {
        Row: {
          id: string | null
          title: string | null
          title_en: string | null
        }
        ComputedFields: never
        Insert: {
          id?: string | null
          title?: string | null
          title_en?: string | null
        }
        Update: {
          id?: string | null
          title?: string | null
          title_en?: string | null
        }
        Relationships: []
      }
      bak_identity_keys_20261226: {
        Row: {
          canonical_question_id: string | null
          content_fingerprint: string | null
          created_at: string | null
          fingerprint_version: number | null
          subject_id: string | null
        }
        ComputedFields: never
        Insert: {
          canonical_question_id?: string | null
          content_fingerprint?: string | null
          created_at?: string | null
          fingerprint_version?: number | null
          subject_id?: string | null
        }
        Update: {
          canonical_question_id?: string | null
          content_fingerprint?: string | null
          created_at?: string | null
          fingerprint_version?: number | null
          subject_id?: string | null
        }
        Relationships: []
      }
      bak_question_map_20261226: {
        Row: {
          chapter_id: string | null
          content_fingerprint: string | null
          id: string | null
          subject_id: string | null
          topic_id: string | null
        }
        ComputedFields: never
        Insert: {
          chapter_id?: string | null
          content_fingerprint?: string | null
          id?: string | null
          subject_id?: string | null
          topic_id?: string | null
        }
        Update: {
          chapter_id?: string | null
          content_fingerprint?: string | null
          id?: string | null
          subject_id?: string | null
          topic_id?: string | null
        }
        Relationships: []
      }
      bak_question_map_20261226_r2: {
        Row: {
          chapter_id: string | null
          content_fingerprint: string | null
          id: string | null
          subject_id: string | null
          topic_id: string | null
        }
        ComputedFields: never
        Insert: {
          chapter_id?: string | null
          content_fingerprint?: string | null
          id?: string | null
          subject_id?: string | null
          topic_id?: string | null
        }
        Update: {
          chapter_id?: string | null
          content_fingerprint?: string | null
          id?: string | null
          subject_id?: string | null
          topic_id?: string | null
        }
        Relationships: []
      }
      bak_question_map_20261226_r3: {
        Row: {
          chapter_id: string | null
          content_fingerprint: string | null
          id: string | null
          subject_id: string | null
          topic_id: string | null
        }
        ComputedFields: never
        Insert: {
          chapter_id?: string | null
          content_fingerprint?: string | null
          id?: string | null
          subject_id?: string | null
          topic_id?: string | null
        }
        Update: {
          chapter_id?: string | null
          content_fingerprint?: string | null
          id?: string | null
          subject_id?: string | null
          topic_id?: string | null
        }
        Relationships: []
      }
      bak_question_topic_20261217: {
        Row: {
          chapter_id: string | null
          id: string | null
          topic_id: string | null
        }
        ComputedFields: never
        Insert: {
          chapter_id?: string | null
          id?: string | null
          topic_id?: string | null
        }
        Update: {
          chapter_id?: string | null
          id?: string | null
          topic_id?: string | null
        }
        Relationships: []
      }
      bak_questions_translation_20261221: {
        Row: {
          body: Json | null
          content_fingerprint: string | null
          id: string | null
          options: Json | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          body?: Json | null
          content_fingerprint?: string | null
          id?: string | null
          options?: Json | null
          updated_at?: string | null
        }
        Update: {
          body?: Json | null
          content_fingerprint?: string | null
          id?: string | null
          options?: Json | null
          updated_at?: string | null
        }
        Relationships: []
      }
      bak_questions_translation_20261224: {
        Row: {
          body: Json | null
          content_fingerprint: string | null
          id: string | null
          options: Json | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          body?: Json | null
          content_fingerprint?: string | null
          id?: string | null
          options?: Json | null
          updated_at?: string | null
        }
        Update: {
          body?: Json | null
          content_fingerprint?: string | null
          id?: string | null
          options?: Json | null
          updated_at?: string | null
        }
        Relationships: []
      }
      bak_questions_translation_20261224_b: {
        Row: {
          body: Json | null
          content_fingerprint: string | null
          id: string | null
          options: Json | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          body?: Json | null
          content_fingerprint?: string | null
          id?: string | null
          options?: Json | null
          updated_at?: string | null
        }
        Update: {
          body?: Json | null
          content_fingerprint?: string | null
          id?: string | null
          options?: Json | null
          updated_at?: string | null
        }
        Relationships: []
      }
      bak_questions_translation_20261224_c: {
        Row: {
          body: Json | null
          content_fingerprint: string | null
          id: string | null
          options: Json | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          body?: Json | null
          content_fingerprint?: string | null
          id?: string | null
          options?: Json | null
          updated_at?: string | null
        }
        Update: {
          body?: Json | null
          content_fingerprint?: string | null
          id?: string | null
          options?: Json | null
          updated_at?: string | null
        }
        Relationships: []
      }
      bak_questions_translation_20261224_d: {
        Row: {
          body: Json | null
          content_fingerprint: string | null
          id: string | null
          options: Json | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          body?: Json | null
          content_fingerprint?: string | null
          id?: string | null
          options?: Json | null
          updated_at?: string | null
        }
        Update: {
          body?: Json | null
          content_fingerprint?: string | null
          id?: string | null
          options?: Json | null
          updated_at?: string | null
        }
        Relationships: []
      }
      bak_questions_translation_20261224_e: {
        Row: {
          body: Json | null
          content_fingerprint: string | null
          id: string | null
          options: Json | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          body?: Json | null
          content_fingerprint?: string | null
          id?: string | null
          options?: Json | null
          updated_at?: string | null
        }
        Update: {
          body?: Json | null
          content_fingerprint?: string | null
          id?: string | null
          options?: Json | null
          updated_at?: string | null
        }
        Relationships: []
      }
      bak_sync_links_20261228: {
        Row: {
          id: string | null
          t: string | null
          url: string | null
        }
        ComputedFields: never
        Insert: {
          id?: string | null
          t?: string | null
          url?: string | null
        }
        Update: {
          id?: string | null
          t?: string | null
          url?: string | null
        }
        Relationships: []
      }
      bak_sync_questions_20261228: {
        Row: {
          answer: Json | null
          approved_at: string | null
          approved_by: string | null
          audit_notes: string | null
          avg_time_spent: number | null
          body: Json | null
          chapter_id: string | null
          comprehension_id: string | null
          confidence_score: number | null
          content_fingerprint: string | null
          content_hash: string | null
          correct_attempts: number | null
          created_at: string | null
          created_by: string | null
          deleted_at: string | null
          difficulty_level: string | null
          embedding: string | null
          embedding_updated_at: string | null
          embedding_version: string | null
          exam_references: Json | null
          explanation: Json | null
          explanation_media_id: string | null
          fingerprint_version: number | null
          id: string | null
          is_active: boolean | null
          is_embedding_stale: boolean | null
          media_id: string | null
          options: Json | null
          public_no: number | null
          revision: number | null
          search_vector: unknown
          slug: string | null
          slug_hint: string | null
          source_type: string | null
          status: string | null
          subject_id: string | null
          tags: string[] | null
          topic_id: string | null
          total_attempts: number | null
          type: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          answer?: Json | null
          approved_at?: string | null
          approved_by?: string | null
          audit_notes?: string | null
          avg_time_spent?: number | null
          body?: Json | null
          chapter_id?: string | null
          comprehension_id?: string | null
          confidence_score?: number | null
          content_fingerprint?: string | null
          content_hash?: string | null
          correct_attempts?: number | null
          created_at?: string | null
          created_by?: string | null
          deleted_at?: string | null
          difficulty_level?: string | null
          embedding?: string | null
          embedding_updated_at?: string | null
          embedding_version?: string | null
          exam_references?: Json | null
          explanation?: Json | null
          explanation_media_id?: string | null
          fingerprint_version?: number | null
          id?: string | null
          is_active?: boolean | null
          is_embedding_stale?: boolean | null
          media_id?: string | null
          options?: Json | null
          public_no?: number | null
          revision?: number | null
          search_vector?: unknown
          slug?: string | null
          slug_hint?: string | null
          source_type?: string | null
          status?: string | null
          subject_id?: string | null
          tags?: string[] | null
          topic_id?: string | null
          total_attempts?: number | null
          type?: string | null
          updated_at?: string | null
        }
        Update: {
          answer?: Json | null
          approved_at?: string | null
          approved_by?: string | null
          audit_notes?: string | null
          avg_time_spent?: number | null
          body?: Json | null
          chapter_id?: string | null
          comprehension_id?: string | null
          confidence_score?: number | null
          content_fingerprint?: string | null
          content_hash?: string | null
          correct_attempts?: number | null
          created_at?: string | null
          created_by?: string | null
          deleted_at?: string | null
          difficulty_level?: string | null
          embedding?: string | null
          embedding_updated_at?: string | null
          embedding_version?: string | null
          exam_references?: Json | null
          explanation?: Json | null
          explanation_media_id?: string | null
          fingerprint_version?: number | null
          id?: string | null
          is_active?: boolean | null
          is_embedding_stale?: boolean | null
          media_id?: string | null
          options?: Json | null
          public_no?: number | null
          revision?: number | null
          search_vector?: unknown
          slug?: string | null
          slug_hint?: string | null
          source_type?: string | null
          status?: string | null
          subject_id?: string | null
          tags?: string[] | null
          topic_id?: string | null
          total_attempts?: number | null
          type?: string | null
          updated_at?: string | null
        }
        Relationships: []
      }
      bak_topics_20261217: {
        Row: {
          chapter_id: string | null
          curriculum_version: string | null
          id: string | null
          is_active: boolean | null
          is_premium: boolean | null
          language: string | null
          name_bn: string | null
          name_en: string | null
          sequence: number | null
          slug: string | null
          total_questions: number | null
        }
        ComputedFields: never
        Insert: {
          chapter_id?: string | null
          curriculum_version?: string | null
          id?: string | null
          is_active?: boolean | null
          is_premium?: boolean | null
          language?: string | null
          name_bn?: string | null
          name_en?: string | null
          sequence?: number | null
          slug?: string | null
          total_questions?: number | null
        }
        Update: {
          chapter_id?: string | null
          curriculum_version?: string | null
          id?: string | null
          is_active?: boolean | null
          is_premium?: boolean | null
          language?: string | null
          name_bn?: string | null
          name_en?: string | null
          sequence?: number | null
          slug?: string | null
          total_questions?: number | null
        }
        Relationships: []
      }
      bak_topics_20261226: {
        Row: {
          chapter_id: string | null
          curriculum_version: string | null
          id: string | null
          is_active: boolean | null
          is_premium: boolean | null
          language: string | null
          name_bn: string | null
          name_en: string | null
          sequence: number | null
          slug: string | null
          total_questions: number | null
        }
        ComputedFields: never
        Insert: {
          chapter_id?: string | null
          curriculum_version?: string | null
          id?: string | null
          is_active?: boolean | null
          is_premium?: boolean | null
          language?: string | null
          name_bn?: string | null
          name_en?: string | null
          sequence?: number | null
          slug?: string | null
          total_questions?: number | null
        }
        Update: {
          chapter_id?: string | null
          curriculum_version?: string | null
          id?: string | null
          is_active?: boolean | null
          is_premium?: boolean | null
          language?: string | null
          name_bn?: string | null
          name_en?: string | null
          sequence?: number | null
          slug?: string | null
          total_questions?: number | null
        }
        Relationships: []
      }
      bak_translation_fix_20261220: {
        Row: {
          backed_up_at: string | null
          body: Json | null
          content_fingerprint: string | null
          id: string | null
          options: Json | null
        }
        ComputedFields: never
        Insert: {
          backed_up_at?: string | null
          body?: Json | null
          content_fingerprint?: string | null
          id?: string | null
          options?: Json | null
        }
        Update: {
          backed_up_at?: string | null
          body?: Json | null
          content_fingerprint?: string | null
          id?: string | null
          options?: Json | null
        }
        Relationships: []
      }
      bak_translation_fix_ru_c_20261220: {
        Row: {
          backed_up_at: string | null
          body: Json | null
          content_fingerprint: string | null
          id: string | null
          options: Json | null
        }
        ComputedFields: never
        Insert: {
          backed_up_at?: string | null
          body?: Json | null
          content_fingerprint?: string | null
          id?: string | null
          options?: Json | null
        }
        Update: {
          backed_up_at?: string | null
          body?: Json | null
          content_fingerprint?: string | null
          id?: string | null
          options?: Json | null
        }
        Relationships: []
      }
      bak_written_map_20261226: {
        Row: {
          chapter_id: string | null
          id: string | null
          subject_id: string | null
          topic_id: string | null
        }
        ComputedFields: never
        Insert: {
          chapter_id?: string | null
          id?: string | null
          subject_id?: string | null
          topic_id?: string | null
        }
        Update: {
          chapter_id?: string | null
          id?: string | null
          subject_id?: string | null
          topic_id?: string | null
        }
        Relationships: []
      }
      bak_written_topic_20261217: {
        Row: {
          id: string | null
          topic_id: string | null
        }
        ComputedFields: never
        Insert: {
          id?: string | null
          topic_id?: string | null
        }
        Update: {
          id?: string | null
          topic_id?: string | null
        }
        Relationships: []
      }
      bookmarks: {
        Row: {
          created_at: string | null
          id: string
          note: string | null
          question_id: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          id?: string
          note?: string | null
          question_id?: string | null
          user_id?: string | null
        }
        Update: {
          created_at?: string | null
          id?: string
          note?: string | null
          question_id?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "bookmarks_question_id_fkey"
            columns: ["question_id"]
            isOneToOne: false
            referencedRelation: "questions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookmarks_question_id_fkey"
            columns: ["question_id"]
            isOneToOne: false
            referencedRelation: "student_question_catalog"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookmarks_question_id_fkey"
            columns: ["question_id"]
            isOneToOne: false
            referencedRelation: "v_question_levels"
            referencedColumns: ["question_id"]
          },
          {
            foreignKeyName: "bookmarks_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      chapters: {
        Row: {
          created_at: string | null
          curriculum_version: string | null
          description: string | null
          description_en: string | null
          id: string
          is_active: boolean | null
          is_premium: boolean | null
          language: string | null
          name_bn: string
          name_en: string | null
          sequence: number | null
          slug: string
          subject_id: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          curriculum_version?: string | null
          description?: string | null
          description_en?: string | null
          id: string
          is_active?: boolean | null
          is_premium?: boolean | null
          language?: string | null
          name_bn: string
          name_en?: string | null
          sequence?: number | null
          slug: string
          subject_id?: string | null
          updated_at?: string | null
        }
        Update: {
          created_at?: string | null
          curriculum_version?: string | null
          description?: string | null
          description_en?: string | null
          id?: string
          is_active?: boolean | null
          is_premium?: boolean | null
          language?: string | null
          name_bn?: string
          name_en?: string | null
          sequence?: number | null
          slug?: string
          subject_id?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "chapters_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "subjects"
            referencedColumns: ["id"]
          },
        ]
      }
      coin_transactions: {
        Row: {
          amount: number
          created_at: string | null
          description: string | null
          id: string
          meta_data: Json | null
          reference_id: string | null
          transaction_type: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string | null
          description?: string | null
          id?: string
          meta_data?: Json | null
          reference_id?: string | null
          transaction_type: string
          user_id: string
        }
        Update: {
          amount?: number
          created_at?: string | null
          description?: string | null
          id?: string
          meta_data?: Json | null
          reference_id?: string | null
          transaction_type?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "coin_transactions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      comprehensions: {
        Row: {
          body: string | null
          chapter_id: string | null
          created_at: string | null
          id: string
          media_id: string | null
          sequence: number | null
          subject_id: string | null
          topic_id: string | null
        }
        ComputedFields: never
        Insert: {
          body?: string | null
          chapter_id?: string | null
          created_at?: string | null
          id?: string
          media_id?: string | null
          sequence?: number | null
          subject_id?: string | null
          topic_id?: string | null
        }
        Update: {
          body?: string | null
          chapter_id?: string | null
          created_at?: string | null
          id?: string
          media_id?: string | null
          sequence?: number | null
          subject_id?: string | null
          topic_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "comprehensions_chapter_id_fkey"
            columns: ["chapter_id"]
            isOneToOne: false
            referencedRelation: "chapters"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "comprehensions_media_id_fkey"
            columns: ["media_id"]
            isOneToOne: false
            referencedRelation: "media_library"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "comprehensions_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "subjects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "comprehensions_topic_id_fkey"
            columns: ["topic_id"]
            isOneToOne: false
            referencedRelation: "topics"
            referencedColumns: ["id"]
          },
        ]
      }
      content_versions: {
        Row: {
          entity: string
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          entity: string
          updated_at?: string
          version?: number
        }
        Update: {
          entity?: string
          updated_at?: string
          version?: number
        }
        Relationships: []
      }
      coupons: {
        Row: {
          code: string
          discount_type: string | null
          discount_value: number
          expires_at: string | null
          is_active: boolean | null
          max_usage: number | null
        }
        ComputedFields: never
        Insert: {
          code: string
          discount_type?: string | null
          discount_value: number
          expires_at?: string | null
          is_active?: boolean | null
          max_usage?: number | null
        }
        Update: {
          code?: string
          discount_type?: string | null
          discount_value?: number
          expires_at?: string | null
          is_active?: boolean | null
          max_usage?: number | null
        }
        Relationships: []
      }
      daily_quests: {
        Row: {
          action_type: string
          coin_reward: number | null
          created_at: string | null
          icon_url: string | null
          id: string
          is_active: boolean | null
          reset_frequency: string | null
          target_count: number
          title: string
          title_en: string | null
          xp_reward: number | null
        }
        ComputedFields: never
        Insert: {
          action_type: string
          coin_reward?: number | null
          created_at?: string | null
          icon_url?: string | null
          id?: string
          is_active?: boolean | null
          reset_frequency?: string | null
          target_count: number
          title: string
          title_en?: string | null
          xp_reward?: number | null
        }
        Update: {
          action_type?: string
          coin_reward?: number | null
          created_at?: string | null
          icon_url?: string | null
          id?: string
          is_active?: boolean | null
          reset_frequency?: string | null
          target_count?: number
          title?: string
          title_en?: string | null
          xp_reward?: number | null
        }
        Relationships: []
      }
      emergency_flags: {
        Row: {
          activated_at: string | null
          description: string | null
          is_active: boolean | null
          key: string
        }
        ComputedFields: never
        Insert: {
          activated_at?: string | null
          description?: string | null
          is_active?: boolean | null
          key: string
        }
        Update: {
          activated_at?: string | null
          description?: string | null
          is_active?: boolean | null
          key?: string
        }
        Relationships: []
      }
      exam_history: {
        Row: {
          attempt_id: string | null
          correct_count: number | null
          created_at: string | null
          details_json: Json | null
          device_id: string | null
          device_type: string | null
          exam_id: string | null
          id: string
          ip_address: string | null
          is_timeout: boolean | null
          practice_mode: string | null
          rank: number | null
          score: number
          skipped_count: number | null
          source_history_id: string | null
          status: string | null
          submitted_at: string | null
          time_taken: number | null
          total_marks: number
          user_agent: string | null
          user_id: string | null
          wrong_count: number | null
        }
        ComputedFields: never
        Insert: {
          attempt_id?: string | null
          correct_count?: number | null
          created_at?: string | null
          details_json?: Json | null
          device_id?: string | null
          device_type?: string | null
          exam_id?: string | null
          id?: string
          ip_address?: string | null
          is_timeout?: boolean | null
          practice_mode?: string | null
          rank?: number | null
          score: number
          skipped_count?: number | null
          source_history_id?: string | null
          status?: string | null
          submitted_at?: string | null
          time_taken?: number | null
          total_marks: number
          user_agent?: string | null
          user_id?: string | null
          wrong_count?: number | null
        }
        Update: {
          attempt_id?: string | null
          correct_count?: number | null
          created_at?: string | null
          details_json?: Json | null
          device_id?: string | null
          device_type?: string | null
          exam_id?: string | null
          id?: string
          ip_address?: string | null
          is_timeout?: boolean | null
          practice_mode?: string | null
          rank?: number | null
          score?: number
          skipped_count?: number | null
          source_history_id?: string | null
          status?: string | null
          submitted_at?: string | null
          time_taken?: number | null
          total_marks?: number
          user_agent?: string | null
          user_id?: string | null
          wrong_count?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "exam_history_attempt_id_fkey"
            columns: ["attempt_id"]
            isOneToOne: false
            referencedRelation: "exam_progress"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exam_history_exam_id_fkey"
            columns: ["exam_id"]
            isOneToOne: false
            referencedRelation: "exam_papers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exam_history_source_history_id_fkey"
            columns: ["source_history_id"]
            isOneToOne: false
            referencedRelation: "exam_history"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exam_history_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      exam_history_details: {
        Row: {
          created_at: string
          exam_history_id: string
          id: string
          is_correct: boolean | null
          marks_awarded: number | null
          question_id: string
          selected_option: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          exam_history_id: string
          id?: string
          is_correct?: boolean | null
          marks_awarded?: number | null
          question_id: string
          selected_option?: string | null
        }
        Update: {
          created_at?: string
          exam_history_id?: string
          id?: string
          is_correct?: boolean | null
          marks_awarded?: number | null
          question_id?: string
          selected_option?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "exam_history_details_exam_history_id_fkey"
            columns: ["exam_history_id"]
            isOneToOne: false
            referencedRelation: "exam_history"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exam_history_details_question_id_fkey"
            columns: ["question_id"]
            isOneToOne: false
            referencedRelation: "questions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exam_history_details_question_id_fkey"
            columns: ["question_id"]
            isOneToOne: false
            referencedRelation: "student_question_catalog"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exam_history_details_question_id_fkey"
            columns: ["question_id"]
            isOneToOne: false
            referencedRelation: "v_question_levels"
            referencedColumns: ["question_id"]
          },
        ]
      }
      exam_paper_questions: {
        Row: {
          exam_id: string | null
          id: string
          marks: number
          negative_marks: number | null
          question_id: string | null
          sequence: number
        }
        ComputedFields: never
        Insert: {
          exam_id?: string | null
          id?: string
          marks?: number
          negative_marks?: number | null
          question_id?: string | null
          sequence: number
        }
        Update: {
          exam_id?: string | null
          id?: string
          marks?: number
          negative_marks?: number | null
          question_id?: string | null
          sequence?: number
        }
        Relationships: [
          {
            foreignKeyName: "exam_paper_questions_exam_id_fkey"
            columns: ["exam_id"]
            isOneToOne: false
            referencedRelation: "exam_papers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exam_paper_questions_question_id_fkey"
            columns: ["question_id"]
            isOneToOne: false
            referencedRelation: "questions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exam_paper_questions_question_id_fkey"
            columns: ["question_id"]
            isOneToOne: false
            referencedRelation: "student_question_catalog"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exam_paper_questions_question_id_fkey"
            columns: ["question_id"]
            isOneToOne: false
            referencedRelation: "v_question_levels"
            referencedColumns: ["question_id"]
          },
        ]
      }
      exam_paper_written_questions: {
        Row: {
          created_at: string
          exam_id: string
          id: string
          marks: number | null
          section_id: string | null
          sequence: number
          written_question_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          exam_id: string
          id?: string
          marks?: number | null
          section_id?: string | null
          sequence: number
          written_question_id: string
        }
        Update: {
          created_at?: string
          exam_id?: string
          id?: string
          marks?: number | null
          section_id?: string | null
          sequence?: number
          written_question_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "epwq_section_fk"
            columns: ["exam_id", "section_id"]
            isOneToOne: false
            referencedRelation: "exam_written_sections"
            referencedColumns: ["exam_id", "id"]
          },
          {
            foreignKeyName: "exam_paper_written_questions_exam_id_fkey"
            columns: ["exam_id"]
            isOneToOne: false
            referencedRelation: "exam_papers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exam_paper_written_questions_written_question_id_fkey"
            columns: ["written_question_id"]
            isOneToOne: false
            referencedRelation: "written_questions"
            referencedColumns: ["id"]
          },
        ]
      }
      exam_papers: {
        Row: {
          admission_unit_id: string | null
          allowed_platforms: Json | null
          category: string | null
          created_at: string | null
          default_negative_marks: number | null
          duration_min: number | null
          end_time: string | null
          exam_session: string | null
          exam_type: string | null
          exam_year_label: string | null
          generation_meta: Json | null
          id: string
          instructions: string | null
          instructions_en: string | null
          is_premium: boolean | null
          is_published: boolean | null
          meta_data: Json | null
          paper_set: string | null
          pass_mark: number | null
          question_format: string
          result_publish_time: string | null
          shift: string | null
          show_leaderboard: boolean | null
          start_time: string | null
          subject_id: string | null
          syllabus_details: string | null
          syllabus_details_en: string | null
          title: string
          title_en: string | null
          total_marks: number
          track: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          admission_unit_id?: string | null
          allowed_platforms?: Json | null
          category?: string | null
          created_at?: string | null
          default_negative_marks?: number | null
          duration_min?: number | null
          end_time?: string | null
          exam_session?: string | null
          exam_type?: string | null
          exam_year_label?: string | null
          generation_meta?: Json | null
          id: string
          instructions?: string | null
          instructions_en?: string | null
          is_premium?: boolean | null
          is_published?: boolean | null
          meta_data?: Json | null
          paper_set?: string | null
          pass_mark?: number | null
          question_format?: string
          result_publish_time?: string | null
          shift?: string | null
          show_leaderboard?: boolean | null
          start_time?: string | null
          subject_id?: string | null
          syllabus_details?: string | null
          syllabus_details_en?: string | null
          title: string
          title_en?: string | null
          total_marks: number
          track?: string | null
          updated_at?: string | null
        }
        Update: {
          admission_unit_id?: string | null
          allowed_platforms?: Json | null
          category?: string | null
          created_at?: string | null
          default_negative_marks?: number | null
          duration_min?: number | null
          end_time?: string | null
          exam_session?: string | null
          exam_type?: string | null
          exam_year_label?: string | null
          generation_meta?: Json | null
          id?: string
          instructions?: string | null
          instructions_en?: string | null
          is_premium?: boolean | null
          is_published?: boolean | null
          meta_data?: Json | null
          paper_set?: string | null
          pass_mark?: number | null
          question_format?: string
          result_publish_time?: string | null
          shift?: string | null
          show_leaderboard?: boolean | null
          start_time?: string | null
          subject_id?: string | null
          syllabus_details?: string | null
          syllabus_details_en?: string | null
          title?: string
          title_en?: string | null
          total_marks?: number
          track?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "exam_papers_admission_unit_id_fkey"
            columns: ["admission_unit_id"]
            isOneToOne: false
            referencedRelation: "admission_units"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exam_papers_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "subjects"
            referencedColumns: ["id"]
          },
        ]
      }
      exam_progress: {
        Row: {
          answers_draft: Json | null
          awarded_xp: number
          current_question_index: number | null
          deadline_at: string | null
          exam_history_id: string | null
          exam_id: string | null
          id: string
          kind: string
          last_updated_at: string | null
          practice_mode: string | null
          question_ids: NonNullable<Json>
          source_history_id: string | null
          started_at: string | null
          status: string
          submitted_at: string | null
          time_remaining: number | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          answers_draft?: Json | null
          awarded_xp?: number
          current_question_index?: number | null
          deadline_at?: string | null
          exam_history_id?: string | null
          exam_id?: string | null
          id?: string
          kind?: string
          last_updated_at?: string | null
          practice_mode?: string | null
          question_ids?: NonNullable<Json>
          source_history_id?: string | null
          started_at?: string | null
          status?: string
          submitted_at?: string | null
          time_remaining?: number | null
          user_id?: string | null
        }
        Update: {
          answers_draft?: Json | null
          awarded_xp?: number
          current_question_index?: number | null
          deadline_at?: string | null
          exam_history_id?: string | null
          exam_id?: string | null
          id?: string
          kind?: string
          last_updated_at?: string | null
          practice_mode?: string | null
          question_ids?: NonNullable<Json>
          source_history_id?: string | null
          started_at?: string | null
          status?: string
          submitted_at?: string | null
          time_remaining?: number | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "exam_progress_exam_id_fkey"
            columns: ["exam_id"]
            isOneToOne: false
            referencedRelation: "exam_papers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exam_progress_source_history_id_fkey"
            columns: ["source_history_id"]
            isOneToOne: false
            referencedRelation: "exam_history"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exam_progress_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      exam_template_items: {
        Row: {
          id: string
          question_count: number
          sequence: number
          subject_id: string
          template_id: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          question_count: number
          sequence?: number
          subject_id: string
          template_id: string
        }
        Update: {
          id?: string
          question_count?: number
          sequence?: number
          subject_id?: string
          template_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "exam_template_items_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "subjects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exam_template_items_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "exam_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      exam_templates: {
        Row: {
          admission_unit_id: string | null
          category: string
          created_at: string
          created_by: string | null
          default_negative_marks: number | null
          description: string | null
          duration_min: number | null
          exam_type: string | null
          exam_year_label: string | null
          id: string
          institution_id: string | null
          instructions: string | null
          instructions_en: string | null
          is_active: boolean
          is_premium: boolean
          name: string
          pass_mark: number | null
          shift: string | null
          show_leaderboard: boolean
          track: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          admission_unit_id?: string | null
          category?: string
          created_at?: string
          created_by?: string | null
          default_negative_marks?: number | null
          description?: string | null
          duration_min?: number | null
          exam_type?: string | null
          exam_year_label?: string | null
          id?: string
          institution_id?: string | null
          instructions?: string | null
          instructions_en?: string | null
          is_active?: boolean
          is_premium?: boolean
          name: string
          pass_mark?: number | null
          shift?: string | null
          show_leaderboard?: boolean
          track?: string | null
          updated_at?: string
        }
        Update: {
          admission_unit_id?: string | null
          category?: string
          created_at?: string
          created_by?: string | null
          default_negative_marks?: number | null
          description?: string | null
          duration_min?: number | null
          exam_type?: string | null
          exam_year_label?: string | null
          id?: string
          institution_id?: string | null
          instructions?: string | null
          instructions_en?: string | null
          is_active?: boolean
          is_premium?: boolean
          name?: string
          pass_mark?: number | null
          shift?: string | null
          show_leaderboard?: boolean
          track?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "exam_templates_admission_unit_id_fkey"
            columns: ["admission_unit_id"]
            isOneToOne: false
            referencedRelation: "admission_units"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exam_templates_institution_id_fkey"
            columns: ["institution_id"]
            isOneToOne: false
            referencedRelation: "institutions"
            referencedColumns: ["id"]
          },
        ]
      }
      exam_written_sections: {
        Row: {
          created_at: string
          exam_id: string
          id: string
          instructions: string | null
          instructions_en: string | null
          required_count: number | null
          section_no: number
          title: string
          title_en: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          exam_id: string
          id?: string
          instructions?: string | null
          instructions_en?: string | null
          required_count?: number | null
          section_no: number
          title: string
          title_en?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          exam_id?: string
          id?: string
          instructions?: string | null
          instructions_en?: string | null
          required_count?: number | null
          section_no?: number
          title?: string
          title_en?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "exam_written_sections_exam_id_fkey"
            columns: ["exam_id"]
            isOneToOne: false
            referencedRelation: "exam_papers"
            referencedColumns: ["id"]
          },
        ]
      }
      feature_flags: {
        Row: {
          is_enabled: boolean | null
          key: string
          rules: Json | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          is_enabled?: boolean | null
          key: string
          rules?: Json | null
          updated_at?: string | null
        }
        Update: {
          is_enabled?: boolean | null
          key?: string
          rules?: Json | null
          updated_at?: string | null
        }
        Relationships: []
      }
      feature_quotas: {
        Row: {
          created_at: string
          feature: string
          free_daily_limit: number
          is_enabled: boolean
          title_bn: string
          title_en: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          feature: string
          free_daily_limit: number
          is_enabled?: boolean
          title_bn: string
          title_en: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          feature?: string
          free_daily_limit?: number
          is_enabled?: boolean
          title_bn?: string
          title_en?: string
          updated_at?: string
        }
        Relationships: []
      }
      flagged_messages: {
        Row: {
          action_taken: string | null
          chat_id: string | null
          created_at: string | null
          flagged_by_system: boolean | null
          group_id: string | null
          id: string
          offense_type: string
          reason: string | null
          reported_by: string | null
          resolved_by: string | null
          sender_id: string | null
          status: string | null
        }
        ComputedFields: never
        Insert: {
          action_taken?: string | null
          chat_id?: string | null
          created_at?: string | null
          flagged_by_system?: boolean | null
          group_id?: string | null
          id?: string
          offense_type: string
          reason?: string | null
          reported_by?: string | null
          resolved_by?: string | null
          sender_id?: string | null
          status?: string | null
        }
        Update: {
          action_taken?: string | null
          chat_id?: string | null
          created_at?: string | null
          flagged_by_system?: boolean | null
          group_id?: string | null
          id?: string
          offense_type?: string
          reason?: string | null
          reported_by?: string | null
          resolved_by?: string | null
          sender_id?: string | null
          status?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "flagged_messages_chat_id_fkey"
            columns: ["chat_id"]
            isOneToOne: false
            referencedRelation: "group_chats"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "flagged_messages_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "study_groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "flagged_messages_reported_by_fkey"
            columns: ["reported_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "flagged_messages_resolved_by_fkey"
            columns: ["resolved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "flagged_messages_sender_id_fkey"
            columns: ["sender_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      group_battle_participants: {
        Row: {
          battle_id: string
          correct_count: number
          exam_history_id: string | null
          id: string
          joined_at: string
          rank: number | null
          score: number
          status: string
          submitted_at: string | null
          time_taken: number | null
          user_id: string
          wrong_count: number
          xp_awarded: number
        }
        ComputedFields: never
        Insert: {
          battle_id: string
          correct_count?: number
          exam_history_id?: string | null
          id?: string
          joined_at?: string
          rank?: number | null
          score?: number
          status?: string
          submitted_at?: string | null
          time_taken?: number | null
          user_id: string
          wrong_count?: number
          xp_awarded?: number
        }
        Update: {
          battle_id?: string
          correct_count?: number
          exam_history_id?: string | null
          id?: string
          joined_at?: string
          rank?: number | null
          score?: number
          status?: string
          submitted_at?: string | null
          time_taken?: number | null
          user_id?: string
          wrong_count?: number
          xp_awarded?: number
        }
        Relationships: [
          {
            foreignKeyName: "group_battle_participants_battle_id_fkey"
            columns: ["battle_id"]
            isOneToOne: false
            referencedRelation: "group_battles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "group_battle_participants_exam_history_id_fkey"
            columns: ["exam_history_id"]
            isOneToOne: false
            referencedRelation: "exam_history"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "group_battle_participants_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      group_battles: {
        Row: {
          chapter_id: string | null
          created_at: string | null
          duration_minutes: number
          end_time: string | null
          exam_id: string | null
          group_id: string | null
          id: string
          initiated_by: string | null
          participant_count: number
          question_ids: NonNullable<Json>
          scores_snapshot: Json | null
          start_time: string | null
          status: string | null
          subject_id: string | null
          title: string | null
          winner_id: string | null
        }
        ComputedFields: never
        Insert: {
          chapter_id?: string | null
          created_at?: string | null
          duration_minutes?: number
          end_time?: string | null
          exam_id?: string | null
          group_id?: string | null
          id?: string
          initiated_by?: string | null
          participant_count?: number
          question_ids?: NonNullable<Json>
          scores_snapshot?: Json | null
          start_time?: string | null
          status?: string | null
          subject_id?: string | null
          title?: string | null
          winner_id?: string | null
        }
        Update: {
          chapter_id?: string | null
          created_at?: string | null
          duration_minutes?: number
          end_time?: string | null
          exam_id?: string | null
          group_id?: string | null
          id?: string
          initiated_by?: string | null
          participant_count?: number
          question_ids?: NonNullable<Json>
          scores_snapshot?: Json | null
          start_time?: string | null
          status?: string | null
          subject_id?: string | null
          title?: string | null
          winner_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "group_battles_exam_id_fkey"
            columns: ["exam_id"]
            isOneToOne: false
            referencedRelation: "exam_papers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "group_battles_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "study_groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "group_battles_initiated_by_fkey"
            columns: ["initiated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "group_battles_winner_id_fkey"
            columns: ["winner_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      group_chats: {
        Row: {
          content: string | null
          created_at: string | null
          deleted_at: string | null
          deleted_by: string | null
          group_id: string | null
          id: string
          is_flagged: boolean | null
          message_type: string | null
          meta_data: Json | null
          sender_id: string | null
        }
        ComputedFields: never
        Insert: {
          content?: string | null
          created_at?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          group_id?: string | null
          id?: string
          is_flagged?: boolean | null
          message_type?: string | null
          meta_data?: Json | null
          sender_id?: string | null
        }
        Update: {
          content?: string | null
          created_at?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          group_id?: string | null
          id?: string
          is_flagged?: boolean | null
          message_type?: string | null
          meta_data?: Json | null
          sender_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "group_chats_deleted_by_fkey"
            columns: ["deleted_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "group_chats_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "study_groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "group_chats_sender_id_fkey"
            columns: ["sender_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      group_focus_sessions: {
        Row: {
          created_at: string | null
          duration_minutes: number | null
          end_time: string | null
          group_id: string | null
          id: string
          participants: Json | null
          start_time: string | null
          started_by: string | null
          topic: string
          total_xp_awarded: number | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          duration_minutes?: number | null
          end_time?: string | null
          group_id?: string | null
          id?: string
          participants?: Json | null
          start_time?: string | null
          started_by?: string | null
          topic: string
          total_xp_awarded?: number | null
        }
        Update: {
          created_at?: string | null
          duration_minutes?: number | null
          end_time?: string | null
          group_id?: string | null
          id?: string
          participants?: Json | null
          start_time?: string | null
          started_by?: string | null
          topic?: string
          total_xp_awarded?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "group_focus_sessions_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "study_groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "group_focus_sessions_started_by_fkey"
            columns: ["started_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      group_leaderboard_cache: {
        Row: {
          avg_xp: number
          group_id: string
          id: number
          last_updated_at: string | null
          member_count: number
          period_type: string
          previous_rank: number | null
          rank: number
          total_xp: number
        }
        ComputedFields: never
        Insert: {
          avg_xp?: number
          group_id: string
          id?: number
          last_updated_at?: string | null
          member_count?: number
          period_type: string
          previous_rank?: number | null
          rank: number
          total_xp: number
        }
        Update: {
          avg_xp?: number
          group_id?: string
          id?: number
          last_updated_at?: string | null
          member_count?: number
          period_type?: string
          previous_rank?: number | null
          rank?: number
          total_xp?: number
        }
        Relationships: [
          {
            foreignKeyName: "group_leaderboard_cache_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "study_groups"
            referencedColumns: ["id"]
          },
        ]
      }
      group_members: {
        Row: {
          banned_until: string | null
          contribution_xp: number | null
          group_id: string | null
          group_type: string
          id: string
          joined_at: string | null
          last_nudge_received: string | null
          role: string | null
          status: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          banned_until?: string | null
          contribution_xp?: number | null
          group_id?: string | null
          group_type?: string
          id?: string
          joined_at?: string | null
          last_nudge_received?: string | null
          role?: string | null
          status?: string | null
          user_id?: string | null
        }
        Update: {
          banned_until?: string | null
          contribution_xp?: number | null
          group_id?: string | null
          group_type?: string
          id?: string
          joined_at?: string | null
          last_nudge_received?: string | null
          role?: string | null
          status?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "group_members_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "study_groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "group_members_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      group_xp_history: {
        Row: {
          created_at: string | null
          group_id: string
          id: string
          period_date: string
          period_type: string
          updated_at: string | null
          xp_earned: number | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          group_id: string
          id?: string
          period_date: string
          period_type: string
          updated_at?: string | null
          xp_earned?: number | null
        }
        Update: {
          created_at?: string | null
          group_id?: string
          id?: string
          period_date?: string
          period_type?: string
          updated_at?: string | null
          xp_earned?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "group_xp_history_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "study_groups"
            referencedColumns: ["id"]
          },
        ]
      }
      home_banners: {
        Row: {
          action_link: string | null
          action_type: string | null
          button_text: string | null
          button_text_en: string | null
          created_at: string | null
          description: string | null
          description_en: string | null
          end_date: string | null
          id: string
          image_url: string
          is_active: boolean | null
          sequence: number | null
          start_date: string | null
          target_rules: Json | null
          title: string | null
          title_en: string | null
        }
        ComputedFields: never
        Insert: {
          action_link?: string | null
          action_type?: string | null
          button_text?: string | null
          button_text_en?: string | null
          created_at?: string | null
          description?: string | null
          description_en?: string | null
          end_date?: string | null
          id?: string
          image_url: string
          is_active?: boolean | null
          sequence?: number | null
          start_date?: string | null
          target_rules?: Json | null
          title?: string | null
          title_en?: string | null
        }
        Update: {
          action_link?: string | null
          action_type?: string | null
          button_text?: string | null
          button_text_en?: string | null
          created_at?: string | null
          description?: string | null
          description_en?: string | null
          end_date?: string | null
          id?: string
          image_url?: string
          is_active?: boolean | null
          sequence?: number | null
          start_date?: string | null
          target_rules?: Json | null
          title?: string | null
          title_en?: string | null
        }
        Relationships: []
      }
      home_grids: {
        Row: {
          bg_color: string | null
          color: string | null
          created_at: string | null
          icon_name: string
          id: string
          image_url: string | null
          is_active: boolean | null
          link: string | null
          serial_order: number | null
          target_rules: Json | null
          title: string
          title_en: string | null
          type: string | null
        }
        ComputedFields: never
        Insert: {
          bg_color?: string | null
          color?: string | null
          created_at?: string | null
          icon_name: string
          id?: string
          image_url?: string | null
          is_active?: boolean | null
          link?: string | null
          serial_order?: number | null
          target_rules?: Json | null
          title: string
          title_en?: string | null
          type?: string | null
        }
        Update: {
          bg_color?: string | null
          color?: string | null
          created_at?: string | null
          icon_name?: string
          id?: string
          image_url?: string | null
          is_active?: boolean | null
          link?: string | null
          serial_order?: number | null
          target_rules?: Json | null
          title?: string
          title_en?: string | null
          type?: string | null
        }
        Relationships: []
      }
      hsc_batches: {
        Row: {
          batch_year: string
          exam_end_date: string | null
          notes: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          batch_year: string
          exam_end_date?: string | null
          notes?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          batch_year?: string
          exam_end_date?: string | null
          notes?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "hsc_batches_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      institutions: {
        Row: {
          aliases: string[] | null
          code: string | null
          created_at: string | null
          display_order: number | null
          district: string | null
          division: string | null
          education_board: string | null
          eiin: string | null
          id: string
          is_active: boolean | null
          is_verified: boolean | null
          location: string | null
          logo_url: string | null
          name_bn: string
          name_en: string | null
          ownership: string | null
          preparation_track_id: string | null
          short_name: string | null
          short_name_bn: string | null
          slug: string | null
          type: string
          upazila: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          aliases?: string[] | null
          code?: string | null
          created_at?: string | null
          display_order?: number | null
          district?: string | null
          division?: string | null
          education_board?: string | null
          eiin?: string | null
          id?: string
          is_active?: boolean | null
          is_verified?: boolean | null
          location?: string | null
          logo_url?: string | null
          name_bn: string
          name_en?: string | null
          ownership?: string | null
          preparation_track_id?: string | null
          short_name?: string | null
          short_name_bn?: string | null
          slug?: string | null
          type: string
          upazila?: string | null
          updated_at?: string | null
        }
        Update: {
          aliases?: string[] | null
          code?: string | null
          created_at?: string | null
          display_order?: number | null
          district?: string | null
          division?: string | null
          education_board?: string | null
          eiin?: string | null
          id?: string
          is_active?: boolean | null
          is_verified?: boolean | null
          location?: string | null
          logo_url?: string | null
          name_bn?: string
          name_en?: string | null
          ownership?: string | null
          preparation_track_id?: string | null
          short_name?: string | null
          short_name_bn?: string | null
          slug?: string | null
          type?: string
          upazila?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "institutions_preparation_track_id_fkey"
            columns: ["preparation_track_id"]
            isOneToOne: false
            referencedRelation: "preparation_tracks"
            referencedColumns: ["id"]
          },
        ]
      }
      levels_master: {
        Row: {
          badge_url: string | null
          created_at: string | null
          id: number
          max_xp: number | null
          min_xp: number
          name_bn: string
          name_en: string
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          badge_url?: string | null
          created_at?: string | null
          id: number
          max_xp?: number | null
          min_xp: number
          name_bn: string
          name_en: string
          updated_at?: string | null
        }
        Update: {
          badge_url?: string | null
          created_at?: string | null
          id?: number
          max_xp?: number | null
          min_xp?: number
          name_bn?: string
          name_en?: string
          updated_at?: string | null
        }
        Relationships: []
      }
      marketplace_items: {
        Row: {
          created_at: string | null
          description: string
          description_en: string | null
          features: Json | null
          features_en: Json | null
          icon_url: string | null
          id: string
          is_active: boolean | null
          item_type: string
          price_coins: number
          title: string
          title_en: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          description: string
          description_en?: string | null
          features?: Json | null
          features_en?: Json | null
          icon_url?: string | null
          id?: string
          is_active?: boolean | null
          item_type: string
          price_coins: number
          title: string
          title_en?: string | null
        }
        Update: {
          created_at?: string | null
          description?: string
          description_en?: string | null
          features?: Json | null
          features_en?: Json | null
          icon_url?: string | null
          id?: string
          is_active?: boolean | null
          item_type?: string
          price_coins?: number
          title?: string
          title_en?: string | null
        }
        Relationships: []
      }
      media_library: {
        Row: {
          cloud_provider_id: string | null
          created_at: string | null
          deleted_at: string | null
          file_name: string
          file_type: string
          file_url: string
          id: string
          is_active: boolean | null
          metadata: Json | null
          tags: Json | null
          updated_at: string | null
          uploader_id: string | null
          usage_count: number | null
        }
        ComputedFields: never
        Insert: {
          cloud_provider_id?: string | null
          created_at?: string | null
          deleted_at?: string | null
          file_name: string
          file_type: string
          file_url: string
          id?: string
          is_active?: boolean | null
          metadata?: Json | null
          tags?: Json | null
          updated_at?: string | null
          uploader_id?: string | null
          usage_count?: number | null
        }
        Update: {
          cloud_provider_id?: string | null
          created_at?: string | null
          deleted_at?: string | null
          file_name?: string
          file_type?: string
          file_url?: string
          id?: string
          is_active?: boolean | null
          metadata?: Json | null
          tags?: Json | null
          updated_at?: string | null
          uploader_id?: string | null
          usage_count?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "media_library_uploader_id_fkey"
            columns: ["uploader_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      mistake_dismissals: {
        Row: {
          created_at: string
          question_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          question_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          question_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "mistake_dismissals_question_id_fkey"
            columns: ["question_id"]
            isOneToOne: false
            referencedRelation: "questions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mistake_dismissals_question_id_fkey"
            columns: ["question_id"]
            isOneToOne: false
            referencedRelation: "student_question_catalog"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mistake_dismissals_question_id_fkey"
            columns: ["question_id"]
            isOneToOne: false
            referencedRelation: "v_question_levels"
            referencedColumns: ["question_id"]
          },
          {
            foreignKeyName: "mistake_dismissals_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      notice_reads: {
        Row: {
          dismissed_at: string | null
          id: string
          notice_id: string
          read_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          dismissed_at?: string | null
          id?: string
          notice_id: string
          read_at?: string
          user_id: string
        }
        Update: {
          dismissed_at?: string | null
          id?: string
          notice_id?: string
          read_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notice_reads_notice_id_fkey"
            columns: ["notice_id"]
            isOneToOne: false
            referencedRelation: "notices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notice_reads_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      notices: {
        Row: {
          action_link: string | null
          attachment_url: string | null
          body_bn: string
          body_en: string | null
          created_at: string | null
          created_by: string | null
          expires_at: string | null
          id: string
          image_url: string | null
          is_active: boolean | null
          priority: string
          published_at: string | null
          target_rules: Json | null
          title_bn: string
          title_en: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          action_link?: string | null
          attachment_url?: string | null
          body_bn: string
          body_en?: string | null
          created_at?: string | null
          created_by?: string | null
          expires_at?: string | null
          id?: string
          image_url?: string | null
          is_active?: boolean | null
          priority?: string
          published_at?: string | null
          target_rules?: Json | null
          title_bn: string
          title_en?: string | null
          updated_at?: string | null
        }
        Update: {
          action_link?: string | null
          attachment_url?: string | null
          body_bn?: string
          body_en?: string | null
          created_at?: string | null
          created_by?: string | null
          expires_at?: string | null
          id?: string
          image_url?: string | null
          is_active?: boolean | null
          priority?: string
          published_at?: string | null
          target_rules?: Json | null
          title_bn?: string
          title_en?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "notices_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      notification_admin_audit: {
        Row: {
          action: string
          actor_id: string | null
          created_at: string
          details: NonNullable<Json>
          id: string
          notification_id: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          created_at?: string
          details?: NonNullable<Json>
          id?: string
          notification_id?: string | null
        }
        Update: {
          action?: string
          actor_id?: string | null
          created_at?: string
          details?: NonNullable<Json>
          id?: string
          notification_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "notification_admin_audit_notification_id_fkey"
            columns: ["notification_id"]
            isOneToOne: false
            referencedRelation: "notification_delivery_stats"
            referencedColumns: ["notification_id"]
          },
          {
            foreignKeyName: "notification_admin_audit_notification_id_fkey"
            columns: ["notification_id"]
            isOneToOne: false
            referencedRelation: "notifications"
            referencedColumns: ["id"]
          },
        ]
      }
      notification_preferences: {
        Row: {
          exam_reminders: boolean
          premium: boolean
          push_enabled: boolean
          quiet_end: string
          quiet_start: string
          rewards: boolean
          social: boolean
          streak_reminders: boolean
          timezone: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          exam_reminders?: boolean
          premium?: boolean
          push_enabled?: boolean
          quiet_end?: string
          quiet_start?: string
          rewards?: boolean
          social?: boolean
          streak_reminders?: boolean
          timezone?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          exam_reminders?: boolean
          premium?: boolean
          push_enabled?: boolean
          quiet_end?: string
          quiet_start?: string
          rewards?: boolean
          social?: boolean
          streak_reminders?: boolean
          timezone?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notification_preferences_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      notification_push_log: {
        Row: {
          created_at: string
          device_id: string | null
          error_code: string | null
          fcm_message_id: string | null
          id: number
          notification_id: string | null
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          device_id?: string | null
          error_code?: string | null
          fcm_message_id?: string | null
          id?: number
          notification_id?: string | null
          status: string
          user_id: string
        }
        Update: {
          created_at?: string
          device_id?: string | null
          error_code?: string | null
          fcm_message_id?: string | null
          id?: number
          notification_id?: string | null
          status?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notification_push_log_notification_id_fkey"
            columns: ["notification_id"]
            isOneToOne: false
            referencedRelation: "notification_delivery_stats"
            referencedColumns: ["notification_id"]
          },
          {
            foreignKeyName: "notification_push_log_notification_id_fkey"
            columns: ["notification_id"]
            isOneToOne: false
            referencedRelation: "notifications"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notification_push_log_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      notification_reads: {
        Row: {
          clicked_at: string | null
          device_platform: string | null
          id: string
          is_clicked: boolean | null
          is_read: boolean | null
          notification_id: string | null
          read_at: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          clicked_at?: string | null
          device_platform?: string | null
          id?: string
          is_clicked?: boolean | null
          is_read?: boolean | null
          notification_id?: string | null
          read_at?: string | null
          user_id?: string | null
        }
        Update: {
          clicked_at?: string | null
          device_platform?: string | null
          id?: string
          is_clicked?: boolean | null
          is_read?: boolean | null
          notification_id?: string | null
          read_at?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "notification_reads_notification_id_fkey"
            columns: ["notification_id"]
            isOneToOne: false
            referencedRelation: "notification_delivery_stats"
            referencedColumns: ["notification_id"]
          },
          {
            foreignKeyName: "notification_reads_notification_id_fkey"
            columns: ["notification_id"]
            isOneToOne: false
            referencedRelation: "notifications"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notification_reads_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      notification_templates: {
        Row: {
          action_link: string | null
          body_bn: string | null
          body_en: string
          created_at: string | null
          id: string
          image_url: string | null
          is_active: boolean | null
          template_code: string
          title_bn: string | null
          title_en: string
        }
        ComputedFields: never
        Insert: {
          action_link?: string | null
          body_bn?: string | null
          body_en: string
          created_at?: string | null
          id?: string
          image_url?: string | null
          is_active?: boolean | null
          template_code: string
          title_bn?: string | null
          title_en: string
        }
        Update: {
          action_link?: string | null
          body_bn?: string | null
          body_en?: string
          created_at?: string | null
          id?: string
          image_url?: string | null
          is_active?: boolean | null
          template_code?: string
          title_bn?: string | null
          title_en?: string
        }
        Relationships: []
      }
      notifications: {
        Row: {
          action_link: string | null
          body_bn: string | null
          body_en: string | null
          channel: string
          created_at: string | null
          created_by: string | null
          dedupe_key: string | null
          delivered_count: number | null
          delivery_checked_at: string | null
          event_code: string | null
          expires_at: string | null
          failed_count: number | null
          fcm_message_id: string | null
          id: string
          image_url: string | null
          meta_data: Json | null
          priority: string | null
          provider_accepted_at: string | null
          push_attempts: number
          push_error: string | null
          push_next_attempt_at: string | null
          push_sent_at: string | null
          scheduled_at: string | null
          sent_at: string | null
          status: string | null
          target_rules: Json | null
          target_user_id: string | null
          title_bn: string | null
          title_en: string | null
          total_clicks: number | null
          total_sent: number | null
          type: string
        }
        ComputedFields: never
        Insert: {
          action_link?: string | null
          body_bn?: string | null
          body_en?: string | null
          channel: string
          created_at?: string | null
          created_by?: string | null
          dedupe_key?: string | null
          delivered_count?: number | null
          delivery_checked_at?: string | null
          event_code?: string | null
          expires_at?: string | null
          failed_count?: number | null
          fcm_message_id?: string | null
          id?: string
          image_url?: string | null
          meta_data?: Json | null
          priority?: string | null
          provider_accepted_at?: string | null
          push_attempts?: number
          push_error?: string | null
          push_next_attempt_at?: string | null
          push_sent_at?: string | null
          scheduled_at?: string | null
          sent_at?: string | null
          status?: string | null
          target_rules?: Json | null
          target_user_id?: string | null
          title_bn?: string | null
          title_en?: string | null
          total_clicks?: number | null
          total_sent?: number | null
          type: string
        }
        Update: {
          action_link?: string | null
          body_bn?: string | null
          body_en?: string | null
          channel?: string
          created_at?: string | null
          created_by?: string | null
          dedupe_key?: string | null
          delivered_count?: number | null
          delivery_checked_at?: string | null
          event_code?: string | null
          expires_at?: string | null
          failed_count?: number | null
          fcm_message_id?: string | null
          id?: string
          image_url?: string | null
          meta_data?: Json | null
          priority?: string | null
          provider_accepted_at?: string | null
          push_attempts?: number
          push_error?: string | null
          push_next_attempt_at?: string | null
          push_sent_at?: string | null
          scheduled_at?: string | null
          sent_at?: string | null
          status?: string | null
          target_rules?: Json | null
          target_user_id?: string | null
          title_bn?: string | null
          title_en?: string | null
          total_clicks?: number | null
          total_sent?: number | null
          type?: string
        }
        Relationships: [
          {
            foreignKeyName: "notifications_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_target_user_id_fkey"
            columns: ["target_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      ops_backup_promoted_20261226: {
        Row: {
          backed_up_at: string
          question_id: string
        }
        ComputedFields: never
        Insert: {
          backed_up_at?: string
          question_id: string
        }
        Update: {
          backed_up_at?: string
          question_id?: string
        }
        Relationships: []
      }
      payment_parsers: {
        Row: {
          amount_regex: string
          cash_in_keyword: string
          cash_out_keyword: string | null
          created_at: string | null
          id: number
          is_active: boolean | null
          provider: string
          sender_regex: string
          sms_sender_id: string
          trx_id_regex: string
        }
        ComputedFields: never
        Insert: {
          amount_regex: string
          cash_in_keyword: string
          cash_out_keyword?: string | null
          created_at?: string | null
          id?: number
          is_active?: boolean | null
          provider: string
          sender_regex: string
          sms_sender_id: string
          trx_id_regex: string
        }
        Update: {
          amount_regex?: string
          cash_in_keyword?: string
          cash_out_keyword?: string | null
          created_at?: string | null
          id?: number
          is_active?: boolean | null
          provider?: string
          sender_regex?: string
          sms_sender_id?: string
          trx_id_regex?: string
        }
        Relationships: []
      }
      payment_requests: {
        Row: {
          amount: number
          coupon_code: string | null
          created_at: string | null
          currency: string | null
          gateway_response: Json | null
          id: string
          invoice_url: string | null
          method: string | null
          plan_id: string | null
          rejection_reason: string | null
          sender_number: string | null
          status: string | null
          trx_id: string | null
          updated_at: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          coupon_code?: string | null
          created_at?: string | null
          currency?: string | null
          gateway_response?: Json | null
          id?: string
          invoice_url?: string | null
          method?: string | null
          plan_id?: string | null
          rejection_reason?: string | null
          sender_number?: string | null
          status?: string | null
          trx_id?: string | null
          updated_at?: string | null
          user_id?: string | null
        }
        Update: {
          amount?: number
          coupon_code?: string | null
          created_at?: string | null
          currency?: string | null
          gateway_response?: Json | null
          id?: string
          invoice_url?: string | null
          method?: string | null
          plan_id?: string | null
          rejection_reason?: string | null
          sender_number?: string | null
          status?: string | null
          trx_id?: string | null
          updated_at?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "payment_requests_coupon_code_fkey"
            columns: ["coupon_code"]
            isOneToOne: false
            referencedRelation: "coupons"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "payment_requests_plan_id_fkey"
            columns: ["plan_id"]
            isOneToOne: false
            referencedRelation: "subscription_plans"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_requests_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      payment_sms_logs: {
        Row: {
          extracted_amount: number
          extracted_sender: string | null
          extracted_trx_id: string
          id: string
          linked_request_id: string | null
          match_confidence: string | null
          message_body: string
          message_type: string
          provider: string
          received_at: string | null
          sms_sender_number: string
          status: string | null
        }
        ComputedFields: never
        Insert: {
          extracted_amount: number
          extracted_sender?: string | null
          extracted_trx_id: string
          id?: string
          linked_request_id?: string | null
          match_confidence?: string | null
          message_body: string
          message_type: string
          provider: string
          received_at?: string | null
          sms_sender_number: string
          status?: string | null
        }
        Update: {
          extracted_amount?: number
          extracted_sender?: string | null
          extracted_trx_id?: string
          id?: string
          linked_request_id?: string | null
          match_confidence?: string | null
          message_body?: string
          message_type?: string
          provider?: string
          received_at?: string | null
          sms_sender_number?: string
          status?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "payment_sms_logs_linked_request_id_fkey"
            columns: ["linked_request_id"]
            isOneToOne: false
            referencedRelation: "payment_requests"
            referencedColumns: ["id"]
          },
        ]
      }
      permissions: {
        Row: {
          action: string
          description: string | null
          id: number
          is_write: boolean
        }
        ComputedFields: never
        Insert: {
          action: string
          description?: string | null
          id?: number
          is_write?: boolean
        }
        Update: {
          action?: string
          description?: string | null
          id?: number
          is_write?: boolean
        }
        Relationships: []
      }
      phone_verifications: {
        Row: {
          attempts: number
          code_hash: string
          consumed_at: string | null
          created_at: string
          expires_at: string
          id: string
          phone_number: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          code_hash: string
          consumed_at?: string | null
          created_at?: string
          expires_at: string
          id?: string
          phone_number: string
          user_id: string
        }
        Update: {
          attempts?: number
          code_hash?: string
          consumed_at?: string | null
          created_at?: string
          expires_at?: string
          id?: string
          phone_number?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "phone_verifications_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      preparation_tracks: {
        Row: {
          created_at: string
          display_order: number
          id: string
          is_active: boolean
          name: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          display_order?: number
          id: string
          is_active?: boolean
          name: string
        }
        Update: {
          created_at?: string
          display_order?: number
          id?: string
          is_active?: boolean
          name?: string
        }
        Relationships: []
      }
      profiles: {
        Row: {
          account_status: Database["public"]["Enums"]["user_status"] | null
          achievements: Json | null
          address: Json | null
          admission_targets: string[]
          auto_purge_at: string | null
          avatar_url: string | null
          batch_year: string | null
          bio: string | null
          class_level: string | null
          coin_balance: number | null
          created_at: string | null
          current_group_id: string | null
          current_streak: number | null
          date_of_birth: string | null
          deleted_at: string | null
          deletion_requested_at: string | null
          education_board: string | null
          email: string | null
          freezes_left: number | null
          full_name: string | null
          gender: string | null
          goal_confirmed_at: string | null
          group: string | null
          guardian_phone: string | null
          hsc_batch: string | null
          hsc_group: string | null
          id: string
          institution: string | null
          institution_id: string | null
          is_2fa_enabled: boolean | null
          is_email_verified: boolean
          is_phone_verified: boolean | null
          language_preference: string
          last_active_at: string | null
          last_streak_reset_at: string | null
          mastery: Json | null
          onboarding_completed_at: string | null
          other_admission_target: string | null
          phone_number: string | null
          pvp_matches_played: number | null
          pvp_matches_won: number | null
          pvp_rating: number | null
          pvp_win_streak: number | null
          referral_code: string | null
          referred_by: string | null
          sessions_revoked_at: string | null
          settings: Json | null
          study_goal: string | null
          subscription_expiry: string | null
          subscription_status: string | null
          total_xp: number | null
          updated_at: string | null
          username: string | null
        }
        ComputedFields: never
        Insert: {
          account_status?: Database["public"]["Enums"]["user_status"] | null
          achievements?: Json | null
          address?: Json | null
          admission_targets?: string[]
          auto_purge_at?: string | null
          avatar_url?: string | null
          batch_year?: string | null
          bio?: string | null
          class_level?: string | null
          coin_balance?: number | null
          created_at?: string | null
          current_group_id?: string | null
          current_streak?: number | null
          date_of_birth?: string | null
          deleted_at?: string | null
          deletion_requested_at?: string | null
          education_board?: string | null
          email?: string | null
          freezes_left?: number | null
          full_name?: string | null
          gender?: string | null
          goal_confirmed_at?: string | null
          group?: string | null
          guardian_phone?: string | null
          hsc_batch?: string | null
          hsc_group?: string | null
          id: string
          institution?: string | null
          institution_id?: string | null
          is_2fa_enabled?: boolean | null
          is_email_verified?: boolean
          is_phone_verified?: boolean | null
          language_preference?: string
          last_active_at?: string | null
          last_streak_reset_at?: string | null
          mastery?: Json | null
          onboarding_completed_at?: string | null
          other_admission_target?: string | null
          phone_number?: string | null
          pvp_matches_played?: number | null
          pvp_matches_won?: number | null
          pvp_rating?: number | null
          pvp_win_streak?: number | null
          referral_code?: string | null
          referred_by?: string | null
          sessions_revoked_at?: string | null
          settings?: Json | null
          study_goal?: string | null
          subscription_expiry?: string | null
          subscription_status?: string | null
          total_xp?: number | null
          updated_at?: string | null
          username?: string | null
        }
        Update: {
          account_status?: Database["public"]["Enums"]["user_status"] | null
          achievements?: Json | null
          address?: Json | null
          admission_targets?: string[]
          auto_purge_at?: string | null
          avatar_url?: string | null
          batch_year?: string | null
          bio?: string | null
          class_level?: string | null
          coin_balance?: number | null
          created_at?: string | null
          current_group_id?: string | null
          current_streak?: number | null
          date_of_birth?: string | null
          deleted_at?: string | null
          deletion_requested_at?: string | null
          education_board?: string | null
          email?: string | null
          freezes_left?: number | null
          full_name?: string | null
          gender?: string | null
          goal_confirmed_at?: string | null
          group?: string | null
          guardian_phone?: string | null
          hsc_batch?: string | null
          hsc_group?: string | null
          id?: string
          institution?: string | null
          institution_id?: string | null
          is_2fa_enabled?: boolean | null
          is_email_verified?: boolean
          is_phone_verified?: boolean | null
          language_preference?: string
          last_active_at?: string | null
          last_streak_reset_at?: string | null
          mastery?: Json | null
          onboarding_completed_at?: string | null
          other_admission_target?: string | null
          phone_number?: string | null
          pvp_matches_played?: number | null
          pvp_matches_won?: number | null
          pvp_rating?: number | null
          pvp_win_streak?: number | null
          referral_code?: string | null
          referred_by?: string | null
          sessions_revoked_at?: string | null
          settings?: Json | null
          study_goal?: string | null
          subscription_expiry?: string | null
          subscription_status?: string | null
          total_xp?: number | null
          updated_at?: string | null
          username?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "profiles_current_group_id_fkey"
            columns: ["current_group_id"]
            isOneToOne: false
            referencedRelation: "study_groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profiles_institution_id_fkey"
            columns: ["institution_id"]
            isOneToOne: false
            referencedRelation: "institutions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profiles_referred_by_fkey"
            columns: ["referred_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      pvp_challenges: {
        Row: {
          challenger_id: string
          challenger_score: number | null
          challenger_time_taken: number | null
          chapter_id: string | null
          created_at: string | null
          elo_lose_snapshot: number
          elo_win_snapshot: number
          expires_at: string
          id: string
          opponent_id: string
          opponent_score: number | null
          opponent_time_taken: number | null
          question_ids: NonNullable<Json>
          reward_coin_snapshot: number
          reward_xp_snapshot: number
          status: string
          subject_id: string
          updated_at: string | null
          winner_id: string | null
        }
        ComputedFields: never
        Insert: {
          challenger_id: string
          challenger_score?: number | null
          challenger_time_taken?: number | null
          chapter_id?: string | null
          created_at?: string | null
          elo_lose_snapshot: number
          elo_win_snapshot: number
          expires_at: string
          id?: string
          opponent_id: string
          opponent_score?: number | null
          opponent_time_taken?: number | null
          question_ids: NonNullable<Json>
          reward_coin_snapshot: number
          reward_xp_snapshot: number
          status?: string
          subject_id: string
          updated_at?: string | null
          winner_id?: string | null
        }
        Update: {
          challenger_id?: string
          challenger_score?: number | null
          challenger_time_taken?: number | null
          chapter_id?: string | null
          created_at?: string | null
          elo_lose_snapshot?: number
          elo_win_snapshot?: number
          expires_at?: string
          id?: string
          opponent_id?: string
          opponent_score?: number | null
          opponent_time_taken?: number | null
          question_ids?: NonNullable<Json>
          reward_coin_snapshot?: number
          reward_xp_snapshot?: number
          status?: string
          subject_id?: string
          updated_at?: string | null
          winner_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "pvp_challenges_challenger_id_fkey"
            columns: ["challenger_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pvp_challenges_chapter_id_fkey"
            columns: ["chapter_id"]
            isOneToOne: false
            referencedRelation: "chapters"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pvp_challenges_opponent_id_fkey"
            columns: ["opponent_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pvp_challenges_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "subjects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pvp_challenges_winner_id_fkey"
            columns: ["winner_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      question_identity_aliases: {
        Row: {
          canonical_question_id: string
          created_at: string
          question_id: string
          reason: string
        }
        ComputedFields: never
        Insert: {
          canonical_question_id: string
          created_at?: string
          question_id: string
          reason?: string
        }
        Update: {
          canonical_question_id?: string
          created_at?: string
          question_id?: string
          reason?: string
        }
        Relationships: [
          {
            foreignKeyName: "question_identity_aliases_canonical_question_id_fkey"
            columns: ["canonical_question_id"]
            isOneToOne: false
            referencedRelation: "questions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "question_identity_aliases_canonical_question_id_fkey"
            columns: ["canonical_question_id"]
            isOneToOne: false
            referencedRelation: "student_question_catalog"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "question_identity_aliases_canonical_question_id_fkey"
            columns: ["canonical_question_id"]
            isOneToOne: false
            referencedRelation: "v_question_levels"
            referencedColumns: ["question_id"]
          },
          {
            foreignKeyName: "question_identity_aliases_question_id_fkey"
            columns: ["question_id"]
            isOneToOne: true
            referencedRelation: "questions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "question_identity_aliases_question_id_fkey"
            columns: ["question_id"]
            isOneToOne: true
            referencedRelation: "student_question_catalog"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "question_identity_aliases_question_id_fkey"
            columns: ["question_id"]
            isOneToOne: true
            referencedRelation: "v_question_levels"
            referencedColumns: ["question_id"]
          },
        ]
      }
      question_identity_keys: {
        Row: {
          canonical_question_id: string
          content_fingerprint: string
          created_at: string
          fingerprint_version: number
          subject_id: string
        }
        ComputedFields: never
        Insert: {
          canonical_question_id: string
          content_fingerprint: string
          created_at?: string
          fingerprint_version?: number
          subject_id: string
        }
        Update: {
          canonical_question_id?: string
          content_fingerprint?: string
          created_at?: string
          fingerprint_version?: number
          subject_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "question_identity_keys_canonical_question_id_fkey"
            columns: ["canonical_question_id"]
            isOneToOne: true
            referencedRelation: "questions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "question_identity_keys_canonical_question_id_fkey"
            columns: ["canonical_question_id"]
            isOneToOne: true
            referencedRelation: "student_question_catalog"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "question_identity_keys_canonical_question_id_fkey"
            columns: ["canonical_question_id"]
            isOneToOne: true
            referencedRelation: "v_question_levels"
            referencedColumns: ["question_id"]
          },
        ]
      }
      question_institution_references: {
        Row: {
          admission_unit_id: string | null
          created_at: string | null
          exam_name: string | null
          exam_session: string | null
          exam_type: string | null
          exam_year: number | null
          exam_year_label: string | null
          id: string
          institution_id: string | null
          is_verified: boolean | null
          paper_set: string | null
          question_id: string
          question_number: number | null
          raw_legacy: Json | null
          shift: string | null
          source_label: string | null
          source_page: string | null
          updated_at: string
          verification_metadata: NonNullable<Json>
          verification_status: string
        }
        ComputedFields: never
        Insert: {
          admission_unit_id?: string | null
          created_at?: string | null
          exam_name?: string | null
          exam_session?: string | null
          exam_type?: string | null
          exam_year?: number | null
          exam_year_label?: string | null
          id?: string
          institution_id?: string | null
          is_verified?: boolean | null
          paper_set?: string | null
          question_id: string
          question_number?: number | null
          raw_legacy?: Json | null
          shift?: string | null
          source_label?: string | null
          source_page?: string | null
          updated_at?: string
          verification_metadata?: NonNullable<Json>
          verification_status?: string
        }
        Update: {
          admission_unit_id?: string | null
          created_at?: string | null
          exam_name?: string | null
          exam_session?: string | null
          exam_type?: string | null
          exam_year?: number | null
          exam_year_label?: string | null
          id?: string
          institution_id?: string | null
          is_verified?: boolean | null
          paper_set?: string | null
          question_id?: string
          question_number?: number | null
          raw_legacy?: Json | null
          shift?: string | null
          source_label?: string | null
          source_page?: string | null
          updated_at?: string
          verification_metadata?: NonNullable<Json>
          verification_status?: string
        }
        Relationships: [
          {
            foreignKeyName: "question_institution_references_institution_id_fkey"
            columns: ["institution_id"]
            isOneToOne: false
            referencedRelation: "institutions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "question_institution_references_question_id_fkey"
            columns: ["question_id"]
            isOneToOne: false
            referencedRelation: "questions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "question_institution_references_question_id_fkey"
            columns: ["question_id"]
            isOneToOne: false
            referencedRelation: "student_question_catalog"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "question_institution_references_question_id_fkey"
            columns: ["question_id"]
            isOneToOne: false
            referencedRelation: "v_question_levels"
            referencedColumns: ["question_id"]
          },
          {
            foreignKeyName: "question_occurrences_admission_unit_id_fkey"
            columns: ["admission_unit_id"]
            isOneToOne: false
            referencedRelation: "admission_units"
            referencedColumns: ["id"]
          },
        ]
      }
      question_preparation_tracks: {
        Row: {
          created_at: string
          question_id: string
          source: string
          track_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          question_id: string
          source?: string
          track_id: string
        }
        Update: {
          created_at?: string
          question_id?: string
          source?: string
          track_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "question_preparation_tracks_question_id_fkey"
            columns: ["question_id"]
            isOneToOne: false
            referencedRelation: "questions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "question_preparation_tracks_question_id_fkey"
            columns: ["question_id"]
            isOneToOne: false
            referencedRelation: "student_question_catalog"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "question_preparation_tracks_question_id_fkey"
            columns: ["question_id"]
            isOneToOne: false
            referencedRelation: "v_question_levels"
            referencedColumns: ["question_id"]
          },
          {
            foreignKeyName: "question_preparation_tracks_track_id_fkey"
            columns: ["track_id"]
            isOneToOne: false
            referencedRelation: "preparation_tracks"
            referencedColumns: ["id"]
          },
        ]
      }
      question_sources: {
        Row: {
          created_at: string
          edition: string | null
          id: string
          notes: string | null
          page_number: string | null
          publisher: string | null
          question_id: string
          raw_legacy: Json | null
          source_label: string | null
          source_type: string
          updated_at: string
          url: string | null
          verification_metadata: NonNullable<Json>
          verification_status: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          edition?: string | null
          id?: string
          notes?: string | null
          page_number?: string | null
          publisher?: string | null
          question_id: string
          raw_legacy?: Json | null
          source_label?: string | null
          source_type: string
          updated_at?: string
          url?: string | null
          verification_metadata?: NonNullable<Json>
          verification_status?: string
        }
        Update: {
          created_at?: string
          edition?: string | null
          id?: string
          notes?: string | null
          page_number?: string | null
          publisher?: string | null
          question_id?: string
          raw_legacy?: Json | null
          source_label?: string | null
          source_type?: string
          updated_at?: string
          url?: string | null
          verification_metadata?: NonNullable<Json>
          verification_status?: string
        }
        Relationships: [
          {
            foreignKeyName: "question_sources_question_id_fkey"
            columns: ["question_id"]
            isOneToOne: false
            referencedRelation: "questions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "question_sources_question_id_fkey"
            columns: ["question_id"]
            isOneToOne: false
            referencedRelation: "student_question_catalog"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "question_sources_question_id_fkey"
            columns: ["question_id"]
            isOneToOne: false
            referencedRelation: "v_question_levels"
            referencedColumns: ["question_id"]
          },
        ]
      }
      question_tags: {
        Row: {
          created_at: string | null
          question_id: string
          tag_id: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          question_id: string
          tag_id: number
        }
        Update: {
          created_at?: string | null
          question_id?: string
          tag_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "question_tags_question_id_fkey"
            columns: ["question_id"]
            isOneToOne: false
            referencedRelation: "questions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "question_tags_question_id_fkey"
            columns: ["question_id"]
            isOneToOne: false
            referencedRelation: "student_question_catalog"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "question_tags_question_id_fkey"
            columns: ["question_id"]
            isOneToOne: false
            referencedRelation: "v_question_levels"
            referencedColumns: ["question_id"]
          },
          {
            foreignKeyName: "question_tags_tag_id_fkey"
            columns: ["tag_id"]
            isOneToOne: false
            referencedRelation: "tags_master"
            referencedColumns: ["id"]
          },
        ]
      }
      question_verifications: {
        Row: {
          content_fingerprint: string
          created_at: string
          id: string
          metadata: NonNullable<Json>
          notes: string | null
          question_id: string
          question_revision: number
          stage: string
          status: string
          updated_at: string
          verified_at: string | null
          verified_by: string | null
        }
        ComputedFields: never
        Insert: {
          content_fingerprint: string
          created_at?: string
          id?: string
          metadata?: NonNullable<Json>
          notes?: string | null
          question_id: string
          question_revision: number
          stage: string
          status: string
          updated_at?: string
          verified_at?: string | null
          verified_by?: string | null
        }
        Update: {
          content_fingerprint?: string
          created_at?: string
          id?: string
          metadata?: NonNullable<Json>
          notes?: string | null
          question_id?: string
          question_revision?: number
          stage?: string
          status?: string
          updated_at?: string
          verified_at?: string | null
          verified_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "question_verifications_question_id_fkey"
            columns: ["question_id"]
            isOneToOne: false
            referencedRelation: "questions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "question_verifications_question_id_fkey"
            columns: ["question_id"]
            isOneToOne: false
            referencedRelation: "student_question_catalog"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "question_verifications_question_id_fkey"
            columns: ["question_id"]
            isOneToOne: false
            referencedRelation: "v_question_levels"
            referencedColumns: ["question_id"]
          },
        ]
      }
      questions: {
        Row: {
          answer: Json | null
          approved_at: string | null
          approved_by: string | null
          audit_notes: string | null
          avg_time_spent: number | null
          body: NonNullable<Json>
          chapter_id: string | null
          comprehension_id: string | null
          confidence_score: number | null
          content_fingerprint: string | null
          content_hash: string | null
          correct_attempts: number | null
          created_at: string | null
          created_by: string | null
          deleted_at: string | null
          difficulty_level: string | null
          embedding: string | null
          embedding_updated_at: string | null
          embedding_version: string | null
          exam_references: Json | null
          explanation: Json | null
          explanation_media_id: string | null
          fingerprint_version: number
          id: string
          is_active: boolean | null
          is_embedding_stale: boolean | null
          media_id: string | null
          options: Json | null
          public_no: number
          revision: number | null
          search_vector: unknown
          slug: string
          slug_hint: string | null
          source_type: string | null
          status: string | null
          subject_id: string | null
          tags: string[] | null
          topic_id: string | null
          total_attempts: number | null
          type: string
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          answer?: Json | null
          approved_at?: string | null
          approved_by?: string | null
          audit_notes?: string | null
          avg_time_spent?: number | null
          body: NonNullable<Json>
          chapter_id?: string | null
          comprehension_id?: string | null
          confidence_score?: number | null
          content_fingerprint?: string | null
          content_hash?: string | null
          correct_attempts?: number | null
          created_at?: string | null
          created_by?: string | null
          deleted_at?: string | null
          difficulty_level?: string | null
          embedding?: string | null
          embedding_updated_at?: string | null
          embedding_version?: string | null
          exam_references?: Json | null
          explanation?: Json | null
          explanation_media_id?: string | null
          fingerprint_version?: number
          id?: string
          is_active?: boolean | null
          is_embedding_stale?: boolean | null
          media_id?: string | null
          options?: Json | null
          public_no?: never
          revision?: number | null
          search_vector?: unknown
          slug: string
          slug_hint?: string | null
          source_type?: string | null
          status?: string | null
          subject_id?: string | null
          tags?: string[] | null
          topic_id?: string | null
          total_attempts?: number | null
          type: string
          updated_at?: string | null
        }
        Update: {
          answer?: Json | null
          approved_at?: string | null
          approved_by?: string | null
          audit_notes?: string | null
          avg_time_spent?: number | null
          body?: NonNullable<Json>
          chapter_id?: string | null
          comprehension_id?: string | null
          confidence_score?: number | null
          content_fingerprint?: string | null
          content_hash?: string | null
          correct_attempts?: number | null
          created_at?: string | null
          created_by?: string | null
          deleted_at?: string | null
          difficulty_level?: string | null
          embedding?: string | null
          embedding_updated_at?: string | null
          embedding_version?: string | null
          exam_references?: Json | null
          explanation?: Json | null
          explanation_media_id?: string | null
          fingerprint_version?: number
          id?: string
          is_active?: boolean | null
          is_embedding_stale?: boolean | null
          media_id?: string | null
          options?: Json | null
          public_no?: never
          revision?: number | null
          search_vector?: unknown
          slug?: string
          slug_hint?: string | null
          source_type?: string | null
          status?: string | null
          subject_id?: string | null
          tags?: string[] | null
          topic_id?: string | null
          total_attempts?: number | null
          type?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "questions_chapter_id_fkey"
            columns: ["chapter_id"]
            isOneToOne: false
            referencedRelation: "chapters"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "questions_comprehension_id_fkey"
            columns: ["comprehension_id"]
            isOneToOne: false
            referencedRelation: "comprehensions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "questions_explanation_media_id_fkey"
            columns: ["explanation_media_id"]
            isOneToOne: false
            referencedRelation: "media_library"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "questions_media_id_fkey"
            columns: ["media_id"]
            isOneToOne: false
            referencedRelation: "media_library"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "questions_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "subjects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "questions_topic_id_fkey"
            columns: ["topic_id"]
            isOneToOne: false
            referencedRelation: "topics"
            referencedColumns: ["id"]
          },
        ]
      }
      questions_backup_20261227: {
        Row: {
          answer: Json | null
          approved_at: string | null
          approved_by: string | null
          audit_notes: string | null
          avg_time_spent: number | null
          body: Json | null
          chapter_id: string | null
          comprehension_id: string | null
          confidence_score: number | null
          content_fingerprint: string | null
          content_hash: string | null
          correct_attempts: number | null
          created_at: string | null
          created_by: string | null
          deleted_at: string | null
          difficulty_level: string | null
          embedding: string | null
          embedding_updated_at: string | null
          embedding_version: string | null
          exam_references: Json | null
          explanation: Json | null
          explanation_media_id: string | null
          fingerprint_version: number | null
          id: string | null
          is_active: boolean | null
          is_embedding_stale: boolean | null
          media_id: string | null
          options: Json | null
          public_no: number | null
          revision: number | null
          search_vector: unknown
          slug: string | null
          slug_hint: string | null
          source_type: string | null
          status: string | null
          subject_id: string | null
          tags: string[] | null
          topic_id: string | null
          total_attempts: number | null
          type: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          answer?: Json | null
          approved_at?: string | null
          approved_by?: string | null
          audit_notes?: string | null
          avg_time_spent?: number | null
          body?: Json | null
          chapter_id?: string | null
          comprehension_id?: string | null
          confidence_score?: number | null
          content_fingerprint?: string | null
          content_hash?: string | null
          correct_attempts?: number | null
          created_at?: string | null
          created_by?: string | null
          deleted_at?: string | null
          difficulty_level?: string | null
          embedding?: string | null
          embedding_updated_at?: string | null
          embedding_version?: string | null
          exam_references?: Json | null
          explanation?: Json | null
          explanation_media_id?: string | null
          fingerprint_version?: number | null
          id?: string | null
          is_active?: boolean | null
          is_embedding_stale?: boolean | null
          media_id?: string | null
          options?: Json | null
          public_no?: number | null
          revision?: number | null
          search_vector?: unknown
          slug?: string | null
          slug_hint?: string | null
          source_type?: string | null
          status?: string | null
          subject_id?: string | null
          tags?: string[] | null
          topic_id?: string | null
          total_attempts?: number | null
          type?: string | null
          updated_at?: string | null
        }
        Update: {
          answer?: Json | null
          approved_at?: string | null
          approved_by?: string | null
          audit_notes?: string | null
          avg_time_spent?: number | null
          body?: Json | null
          chapter_id?: string | null
          comprehension_id?: string | null
          confidence_score?: number | null
          content_fingerprint?: string | null
          content_hash?: string | null
          correct_attempts?: number | null
          created_at?: string | null
          created_by?: string | null
          deleted_at?: string | null
          difficulty_level?: string | null
          embedding?: string | null
          embedding_updated_at?: string | null
          embedding_version?: string | null
          exam_references?: Json | null
          explanation?: Json | null
          explanation_media_id?: string | null
          fingerprint_version?: number | null
          id?: string | null
          is_active?: boolean | null
          is_embedding_stale?: boolean | null
          media_id?: string | null
          options?: Json | null
          public_no?: number | null
          revision?: number | null
          search_vector?: unknown
          slug?: string | null
          slug_hint?: string | null
          source_type?: string | null
          status?: string | null
          subject_id?: string | null
          tags?: string[] | null
          topic_id?: string | null
          total_attempts?: number | null
          type?: string | null
          updated_at?: string | null
        }
        Relationships: []
      }
      report_exports: {
        Row: {
          file_url: string | null
          filters: Json | null
          generated_at: string | null
          id: number
          report_type: string
          requested_by: string | null
          status: string | null
        }
        ComputedFields: never
        Insert: {
          file_url?: string | null
          filters?: Json | null
          generated_at?: string | null
          id?: number
          report_type: string
          requested_by?: string | null
          status?: string | null
        }
        Update: {
          file_url?: string | null
          filters?: Json | null
          generated_at?: string | null
          id?: number
          report_type?: string
          requested_by?: string | null
          status?: string | null
        }
        Relationships: []
      }
      revenue_analytics_cache: {
        Row: {
          created_at: string | null
          day: string
          id: number
          plan_breakdown: Json | null
          total_revenue: number | null
          total_transactions: number | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          day: string
          id?: number
          plan_breakdown?: Json | null
          total_revenue?: number | null
          total_transactions?: number | null
        }
        Update: {
          created_at?: string | null
          day?: string
          id?: number
          plan_breakdown?: Json | null
          total_revenue?: number | null
          total_transactions?: number | null
        }
        Relationships: []
      }
      role_permissions: {
        Row: {
          permission_id: number
          role: string
        }
        ComputedFields: never
        Insert: {
          permission_id: number
          role: string
        }
        Update: {
          permission_id?: number
          role?: string
        }
        Relationships: [
          {
            foreignKeyName: "role_permissions_permission_id_fkey"
            columns: ["permission_id"]
            isOneToOne: false
            referencedRelation: "permissions"
            referencedColumns: ["id"]
          },
        ]
      }
      schema_migrations: {
        Row: {
          applied_at: string
          execution_time_ms: number | null
          version: string
        }
        ComputedFields: never
        Insert: {
          applied_at?: string
          execution_time_ms?: number | null
          version: string
        }
        Update: {
          applied_at?: string
          execution_time_ms?: number | null
          version?: string
        }
        Relationships: []
      }
      security_audit_logs: {
        Row: {
          action: string
          actor_user_id: string | null
          created_at: string
          id: string
          new_values: Json | null
          old_values: Json | null
          outcome: string
          request_id: string | null
          resource_id: string | null
          resource_type: string
          target_user_id: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_user_id?: string | null
          created_at?: string
          id?: string
          new_values?: Json | null
          old_values?: Json | null
          outcome: string
          request_id?: string | null
          resource_id?: string | null
          resource_type: string
          target_user_id?: string | null
        }
        Update: {
          action?: string
          actor_user_id?: string | null
          created_at?: string
          id?: string
          new_values?: Json | null
          old_values?: Json | null
          outcome?: string
          request_id?: string | null
          resource_id?: string | null
          resource_type?: string
          target_user_id?: string | null
        }
        Relationships: []
      }
      sms_gateway_status: {
        Row: {
          id: number
          last_seen_at: string
        }
        ComputedFields: never
        Insert: {
          id?: number
          last_seen_at?: string
        }
        Update: {
          id?: number
          last_seen_at?: string
        }
        Relationships: []
      }
      sms_outbox: {
        Row: {
          attempts: number
          body: string | null
          created_at: string
          error: string | null
          id: string
          locked_at: string | null
          phone_number: string
          sent_at: string | null
          status: string
          verification_id: string | null
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          body?: string | null
          created_at?: string
          error?: string | null
          id?: string
          locked_at?: string | null
          phone_number: string
          sent_at?: string | null
          status?: string
          verification_id?: string | null
        }
        Update: {
          attempts?: number
          body?: string | null
          created_at?: string
          error?: string | null
          id?: string
          locked_at?: string | null
          phone_number?: string
          sent_at?: string | null
          status?: string
          verification_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "sms_outbox_verification_id_fkey"
            columns: ["verification_id"]
            isOneToOne: false
            referencedRelation: "phone_verifications"
            referencedColumns: ["id"]
          },
        ]
      }
      staff_access_controls: {
        Row: {
          access_mode: string
          denied_permissions: string[]
          reason: string
          updated_at: string
          updated_by: string | null
          user_id: string
          write_until: string | null
        }
        ComputedFields: never
        Insert: {
          access_mode?: string
          denied_permissions?: string[]
          reason: string
          updated_at?: string
          updated_by?: string | null
          user_id: string
          write_until?: string | null
        }
        Update: {
          access_mode?: string
          denied_permissions?: string[]
          reason?: string
          updated_at?: string
          updated_by?: string | null
          user_id?: string
          write_until?: string | null
        }
        Relationships: []
      }
      staff_activity_logs: {
        Row: {
          action: string | null
          created_at: string
          event_type: string
          failure_reason: string | null
          id: string
          ip_address: string | null
          metadata: NonNullable<Json>
          outcome: string
          page_path: string | null
          staff_email: string | null
          staff_role: string | null
          user_agent: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          action?: string | null
          created_at?: string
          event_type: string
          failure_reason?: string | null
          id?: string
          ip_address?: string | null
          metadata?: NonNullable<Json>
          outcome?: string
          page_path?: string | null
          staff_email?: string | null
          staff_role?: string | null
          user_agent?: string | null
          user_id?: string | null
        }
        Update: {
          action?: string | null
          created_at?: string
          event_type?: string
          failure_reason?: string | null
          id?: string
          ip_address?: string | null
          metadata?: NonNullable<Json>
          outcome?: string
          page_path?: string | null
          staff_email?: string | null
          staff_role?: string | null
          user_agent?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      staging_juek: {
        Row: {
          answer_idx: number | null
          body_json: Json | null
          chapter_id: string | null
          comp: string | null
          fp: string | null
          kind: string | null
          no: string | null
          opts: Json | null
          opts_bn: Json | null
          opts_en: Json | null
          passage_bn: string | null
          section: string | null
          seq: number
          slug_hint: string | null
          subject_id: string | null
          tag: string | null
          text_bn: string | null
          text_en: string | null
          topic_id: string | null
        }
        ComputedFields: never
        Insert: {
          answer_idx?: number | null
          body_json?: Json | null
          chapter_id?: string | null
          comp?: string | null
          fp?: string | null
          kind?: string | null
          no?: string | null
          opts?: Json | null
          opts_bn?: Json | null
          opts_en?: Json | null
          passage_bn?: string | null
          section?: string | null
          seq: number
          slug_hint?: string | null
          subject_id?: string | null
          tag?: string | null
          text_bn?: string | null
          text_en?: string | null
          topic_id?: string | null
        }
        Update: {
          answer_idx?: number | null
          body_json?: Json | null
          chapter_id?: string | null
          comp?: string | null
          fp?: string | null
          kind?: string | null
          no?: string | null
          opts?: Json | null
          opts_bn?: Json | null
          opts_en?: Json | null
          passage_bn?: string | null
          section?: string | null
          seq?: number
          slug_hint?: string | null
          subject_id?: string | null
          tag?: string | null
          text_bn?: string | null
          text_en?: string | null
          topic_id?: string | null
        }
        Relationships: []
      }
      study_groups: {
        Row: {
          created_at: string | null
          created_by: string | null
          current_streak: number | null
          description: string | null
          group_level: number | null
          group_type: string
          icon: string | null
          id: string
          is_active: boolean | null
          join_code: string
          last_activity_date: string | null
          max_members: number
          member_count: number
          name: string
          slug: string
          total_xp: number | null
          updated_at: string | null
          visibility: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          created_by?: string | null
          current_streak?: number | null
          description?: string | null
          group_level?: number | null
          group_type?: string
          icon?: string | null
          id?: string
          is_active?: boolean | null
          join_code: string
          last_activity_date?: string | null
          max_members?: number
          member_count?: number
          name: string
          slug: string
          total_xp?: number | null
          updated_at?: string | null
          visibility?: string
        }
        Update: {
          created_at?: string | null
          created_by?: string | null
          current_streak?: number | null
          description?: string | null
          group_level?: number | null
          group_type?: string
          icon?: string | null
          id?: string
          is_active?: boolean | null
          join_code?: string
          last_activity_date?: string | null
          max_members?: number
          member_count?: number
          name?: string
          slug?: string
          total_xp?: number | null
          updated_at?: string | null
          visibility?: string
        }
        Relationships: [
          {
            foreignKeyName: "study_groups_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      study_materials: {
        Row: {
          chapter_id: string | null
          created_at: string | null
          id: string
          is_premium: boolean | null
          media_id: string | null
          subject_id: string | null
          title: string
          title_en: string | null
          topic_id: string | null
          type: string | null
        }
        ComputedFields: never
        Insert: {
          chapter_id?: string | null
          created_at?: string | null
          id?: string
          is_premium?: boolean | null
          media_id?: string | null
          subject_id?: string | null
          title: string
          title_en?: string | null
          topic_id?: string | null
          type?: string | null
        }
        Update: {
          chapter_id?: string | null
          created_at?: string | null
          id?: string
          is_premium?: boolean | null
          media_id?: string | null
          subject_id?: string | null
          title?: string
          title_en?: string | null
          topic_id?: string | null
          type?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "study_materials_chapter_id_fkey"
            columns: ["chapter_id"]
            isOneToOne: false
            referencedRelation: "chapters"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "study_materials_media_id_fkey"
            columns: ["media_id"]
            isOneToOne: false
            referencedRelation: "media_library"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "study_materials_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "subjects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "study_materials_topic_id_fkey"
            columns: ["topic_id"]
            isOneToOne: false
            referencedRelation: "topics"
            referencedColumns: ["id"]
          },
        ]
      }
      subjects: {
        Row: {
          created_at: string | null
          curriculum_version: string | null
          description: string | null
          description_en: string | null
          icon_url: string | null
          id: string
          is_active: boolean | null
          is_premium: boolean | null
          language: string | null
          name_bn: string
          name_en: string
          sequence: number | null
          slug: string
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          curriculum_version?: string | null
          description?: string | null
          description_en?: string | null
          icon_url?: string | null
          id: string
          is_active?: boolean | null
          is_premium?: boolean | null
          language?: string | null
          name_bn: string
          name_en: string
          sequence?: number | null
          slug: string
          updated_at?: string | null
        }
        Update: {
          created_at?: string | null
          curriculum_version?: string | null
          description?: string | null
          description_en?: string | null
          icon_url?: string | null
          id?: string
          is_active?: boolean | null
          is_premium?: boolean | null
          language?: string | null
          name_bn?: string
          name_en?: string
          sequence?: number | null
          slug?: string
          updated_at?: string | null
        }
        Relationships: []
      }
      subscription_plans: {
        Row: {
          discounted_price: number | null
          duration_days: number
          features: Json | null
          features_en: Json | null
          id: string
          is_active: boolean | null
          name: string
          name_en: string | null
          price: number
          target_batches: Json | null
        }
        ComputedFields: never
        Insert: {
          discounted_price?: number | null
          duration_days: number
          features?: Json | null
          features_en?: Json | null
          id: string
          is_active?: boolean | null
          name: string
          name_en?: string | null
          price: number
          target_batches?: Json | null
        }
        Update: {
          discounted_price?: number | null
          duration_days?: number
          features?: Json | null
          features_en?: Json | null
          id?: string
          is_active?: boolean | null
          name?: string
          name_en?: string | null
          price?: number
          target_batches?: Json | null
        }
        Relationships: []
      }
      support_ticket_messages: {
        Row: {
          attachments: NonNullable<Json>
          author_id: string
          author_role: string
          body: string
          created_at: string
          id: string
          ticket_id: string
        }
        ComputedFields: never
        Insert: {
          attachments?: NonNullable<Json>
          author_id: string
          author_role: string
          body: string
          created_at?: string
          id?: string
          ticket_id: string
        }
        Update: {
          attachments?: NonNullable<Json>
          author_id?: string
          author_role?: string
          body?: string
          created_at?: string
          id?: string
          ticket_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "support_ticket_messages_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "support_ticket_messages_ticket_id_fkey"
            columns: ["ticket_id"]
            isOneToOne: false
            referencedRelation: "support_tickets"
            referencedColumns: ["id"]
          },
        ]
      }
      support_tickets: {
        Row: {
          assigned_to: string | null
          category: string
          closed_at: string | null
          context_exam_id: string | null
          context_question_id: string | null
          context_screen: string | null
          created_at: string
          id: string
          last_message_at: string
          priority: string
          resolved_at: string | null
          resolved_by: string | null
          status: string
          subject: string
          ticket_ref: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          assigned_to?: string | null
          category: string
          closed_at?: string | null
          context_exam_id?: string | null
          context_question_id?: string | null
          context_screen?: string | null
          created_at?: string
          id?: string
          last_message_at?: string
          priority?: string
          resolved_at?: string | null
          resolved_by?: string | null
          status?: string
          subject: string
          ticket_ref?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          assigned_to?: string | null
          category?: string
          closed_at?: string | null
          context_exam_id?: string | null
          context_question_id?: string | null
          context_screen?: string | null
          created_at?: string
          id?: string
          last_message_at?: string
          priority?: string
          resolved_at?: string | null
          resolved_by?: string | null
          status?: string
          subject?: string
          ticket_ref?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "support_tickets_assigned_to_fkey"
            columns: ["assigned_to"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "support_tickets_resolved_by_fkey"
            columns: ["resolved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "support_tickets_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      tags_master: {
        Row: {
          id: number
          name: string
          usage_count: number | null
        }
        ComputedFields: never
        Insert: {
          id?: number
          name: string
          usage_count?: number | null
        }
        Update: {
          id?: number
          name?: string
          usage_count?: number | null
        }
        Relationships: []
      }
      topics: {
        Row: {
          chapter_id: string | null
          curriculum_version: string | null
          id: string
          is_active: boolean | null
          is_premium: boolean | null
          language: string | null
          name_bn: string
          name_en: string | null
          sequence: number | null
          slug: string
          total_questions: number | null
        }
        ComputedFields: never
        Insert: {
          chapter_id?: string | null
          curriculum_version?: string | null
          id: string
          is_active?: boolean | null
          is_premium?: boolean | null
          language?: string | null
          name_bn: string
          name_en?: string | null
          sequence?: number | null
          slug: string
          total_questions?: number | null
        }
        Update: {
          chapter_id?: string | null
          curriculum_version?: string | null
          id?: string
          is_active?: boolean | null
          is_premium?: boolean | null
          language?: string | null
          name_bn?: string
          name_en?: string | null
          sequence?: number | null
          slug?: string
          total_questions?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "topics_chapter_id_fkey"
            columns: ["chapter_id"]
            isOneToOne: false
            referencedRelation: "chapters"
            referencedColumns: ["id"]
          },
        ]
      }
      usage_events: {
        Row: {
          created_at: string
          feature: string
          id: string
          metadata: NonNullable<Json>
          reference_id: string
          refunded_at: string | null
          usage_date: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          feature: string
          id?: string
          metadata?: NonNullable<Json>
          reference_id: string
          refunded_at?: string | null
          usage_date: string
          user_id: string
        }
        Update: {
          created_at?: string
          feature?: string
          id?: string
          metadata?: NonNullable<Json>
          reference_id?: string
          refunded_at?: string | null
          usage_date?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "usage_events_feature_fkey"
            columns: ["feature"]
            isOneToOne: false
            referencedRelation: "feature_quotas"
            referencedColumns: ["feature"]
          },
          {
            foreignKeyName: "usage_events_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      user_coupon_usages: {
        Row: {
          coupon_code: string
          id: string
          payment_request_id: string | null
          used_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          coupon_code: string
          id?: string
          payment_request_id?: string | null
          used_at?: string | null
          user_id: string
        }
        Update: {
          coupon_code?: string
          id?: string
          payment_request_id?: string | null
          used_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_coupon_usages_coupon_code_fkey"
            columns: ["coupon_code"]
            isOneToOne: false
            referencedRelation: "coupons"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "user_coupon_usages_payment_request_id_fkey"
            columns: ["payment_request_id"]
            isOneToOne: false
            referencedRelation: "payment_requests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_coupon_usages_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      user_daily_activities: {
        Row: {
          activity_date: string
          created_at: string
          exams_taken: number
          extra_metrics: NonNullable<Json>
          id: string
          study_time_minutes: number
          updated_at: string
          used_freeze: boolean | null
          user_id: string
          xp_earned: number
        }
        ComputedFields: never
        Insert: {
          activity_date: string
          created_at?: string
          exams_taken?: number
          extra_metrics?: NonNullable<Json>
          id?: string
          study_time_minutes?: number
          updated_at?: string
          used_freeze?: boolean | null
          user_id: string
          xp_earned?: number
        }
        Update: {
          activity_date?: string
          created_at?: string
          exams_taken?: number
          extra_metrics?: NonNullable<Json>
          id?: string
          study_time_minutes?: number
          updated_at?: string
          used_freeze?: boolean | null
          user_id?: string
          xp_earned?: number
        }
        Relationships: [
          {
            foreignKeyName: "user_daily_activities_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      user_devices: {
        Row: {
          created_at: string
          device_id: string
          device_name: string | null
          fcm_token: string | null
          id: string
          ip_address: string | null
          is_trusted: boolean | null
          last_active_at: string | null
          os_or_browser: string | null
          platform: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          device_id: string
          device_name?: string | null
          fcm_token?: string | null
          id?: string
          ip_address?: string | null
          is_trusted?: boolean | null
          last_active_at?: string | null
          os_or_browser?: string | null
          platform?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          device_id?: string
          device_name?: string | null
          fcm_token?: string | null
          id?: string
          ip_address?: string | null
          is_trusted?: boolean | null
          last_active_at?: string | null
          os_or_browser?: string | null
          platform?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_devices_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      user_quest_progress: {
        Row: {
          completed_at: string | null
          id: string
          is_completed: boolean | null
          progress_count: number | null
          quest_id: string
          reset_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          completed_at?: string | null
          id?: string
          is_completed?: boolean | null
          progress_count?: number | null
          quest_id: string
          reset_at?: string | null
          user_id: string
        }
        Update: {
          completed_at?: string | null
          id?: string
          is_completed?: boolean | null
          progress_count?: number | null
          quest_id?: string
          reset_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_quest_progress_quest_id_fkey"
            columns: ["quest_id"]
            isOneToOne: false
            referencedRelation: "daily_quests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_quest_progress_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      user_reports: {
        Row: {
          admin_reply: string | null
          created_at: string | null
          description: string | null
          id: string
          report_reason: string | null
          reporter_user_id: string | null
          resolved_by: string | null
          screenshot_url: string | null
          status: string | null
          target_exam_id: string | null
          target_message_id: string | null
          target_question_id: string | null
          target_user_id: string | null
          type: string
        }
        ComputedFields: never
        Insert: {
          admin_reply?: string | null
          created_at?: string | null
          description?: string | null
          id?: string
          report_reason?: string | null
          reporter_user_id?: string | null
          resolved_by?: string | null
          screenshot_url?: string | null
          status?: string | null
          target_exam_id?: string | null
          target_message_id?: string | null
          target_question_id?: string | null
          target_user_id?: string | null
          type: string
        }
        Update: {
          admin_reply?: string | null
          created_at?: string | null
          description?: string | null
          id?: string
          report_reason?: string | null
          reporter_user_id?: string | null
          resolved_by?: string | null
          screenshot_url?: string | null
          status?: string | null
          target_exam_id?: string | null
          target_message_id?: string | null
          target_question_id?: string | null
          target_user_id?: string | null
          type?: string
        }
        Relationships: [
          {
            foreignKeyName: "fk_reporter_user"
            columns: ["reporter_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_reports_resolved_by_fkey"
            columns: ["resolved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_reports_target_exam_id_fkey"
            columns: ["target_exam_id"]
            isOneToOne: false
            referencedRelation: "exam_papers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_reports_target_message_id_fkey"
            columns: ["target_message_id"]
            isOneToOne: false
            referencedRelation: "group_chats"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_reports_target_question_id_fkey"
            columns: ["target_question_id"]
            isOneToOne: false
            referencedRelation: "questions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_reports_target_question_id_fkey"
            columns: ["target_question_id"]
            isOneToOne: false
            referencedRelation: "student_question_catalog"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_reports_target_question_id_fkey"
            columns: ["target_question_id"]
            isOneToOne: false
            referencedRelation: "v_question_levels"
            referencedColumns: ["question_id"]
          },
          {
            foreignKeyName: "user_reports_target_user_id_fkey"
            columns: ["target_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      user_roles: {
        Row: {
          assigned_by: string | null
          created_at: string | null
          id: string
          is_active: boolean | null
          role: string | null
          updated_at: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          assigned_by?: string | null
          created_at?: string | null
          id?: string
          is_active?: boolean | null
          role?: string | null
          updated_at?: string | null
          user_id?: string | null
        }
        Update: {
          assigned_by?: string | null
          created_at?: string | null
          id?: string
          is_active?: boolean | null
          role?: string | null
          updated_at?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      user_subscriptions: {
        Row: {
          auto_renewal: boolean | null
          end_date: string
          id: string
          payment_id: string | null
          plan_id: string | null
          start_date: string | null
          status: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          auto_renewal?: boolean | null
          end_date: string
          id?: string
          payment_id?: string | null
          plan_id?: string | null
          start_date?: string | null
          status?: string | null
          user_id?: string | null
        }
        Update: {
          auto_renewal?: boolean | null
          end_date?: string
          id?: string
          payment_id?: string | null
          plan_id?: string | null
          start_date?: string | null
          status?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "user_subscriptions_payment_id_fkey"
            columns: ["payment_id"]
            isOneToOne: false
            referencedRelation: "payment_requests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_subscriptions_plan_id_fkey"
            columns: ["plan_id"]
            isOneToOne: false
            referencedRelation: "subscription_plans"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_subscriptions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      user_warnings: {
        Row: {
          created_at: string | null
          id: string
          issued_by: string | null
          strike_weight: number | null
          target_chat_id: string | null
          user_id: string
          warning_reason: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          id?: string
          issued_by?: string | null
          strike_weight?: number | null
          target_chat_id?: string | null
          user_id: string
          warning_reason: string
        }
        Update: {
          created_at?: string | null
          id?: string
          issued_by?: string | null
          strike_weight?: number | null
          target_chat_id?: string | null
          user_id?: string
          warning_reason?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_warnings_issued_by_fkey"
            columns: ["issued_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_warnings_target_chat_id_fkey"
            columns: ["target_chat_id"]
            isOneToOne: false
            referencedRelation: "group_chats"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_warnings_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      verify_config: {
        Row: {
          dry_run: boolean
          id: boolean
          paused_until: string | null
          strong_verifiers: string[]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          dry_run?: boolean
          id?: boolean
          paused_until?: string | null
          strong_verifiers?: string[]
          updated_at?: string
        }
        Update: {
          dry_run?: boolean
          id?: boolean
          paused_until?: string | null
          strong_verifiers?: string[]
          updated_at?: string
        }
        Relationships: []
      }
      verify_flags: {
        Row: {
          category: string
          created_at: string
          current_value: string | null
          field: string
          id: string
          model: string | null
          question_id: string
          reason: string | null
          review_status: string
          reviewed_at: string | null
          revision: number | null
          severity: string
          suggested_value: string | null
        }
        ComputedFields: never
        Insert: {
          category: string
          created_at?: string
          current_value?: string | null
          field?: string
          id?: string
          model?: string | null
          question_id: string
          reason?: string | null
          review_status?: string
          reviewed_at?: string | null
          revision?: number | null
          severity?: string
          suggested_value?: string | null
        }
        Update: {
          category?: string
          created_at?: string
          current_value?: string | null
          field?: string
          id?: string
          model?: string | null
          question_id?: string
          reason?: string | null
          review_status?: string
          reviewed_at?: string | null
          revision?: number | null
          severity?: string
          suggested_value?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "verify_flags_question_id_fkey"
            columns: ["question_id"]
            isOneToOne: false
            referencedRelation: "questions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "verify_flags_question_id_fkey"
            columns: ["question_id"]
            isOneToOne: false
            referencedRelation: "student_question_catalog"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "verify_flags_question_id_fkey"
            columns: ["question_id"]
            isOneToOne: false
            referencedRelation: "v_question_levels"
            referencedColumns: ["question_id"]
          },
        ]
      }
      verify_queue: {
        Row: {
          attempts: number
          checked_at: string | null
          checked_revision: number | null
          created_at: string
          last_error: string | null
          locked_at: string | null
          model: string | null
          priority: number
          question_id: string
          state: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          checked_at?: string | null
          checked_revision?: number | null
          created_at?: string
          last_error?: string | null
          locked_at?: string | null
          model?: string | null
          priority?: number
          question_id: string
          state?: string
        }
        Update: {
          attempts?: number
          checked_at?: string | null
          checked_revision?: number | null
          created_at?: string
          last_error?: string | null
          locked_at?: string | null
          model?: string | null
          priority?: number
          question_id?: string
          state?: string
        }
        Relationships: [
          {
            foreignKeyName: "verify_queue_question_id_fkey"
            columns: ["question_id"]
            isOneToOne: true
            referencedRelation: "questions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "verify_queue_question_id_fkey"
            columns: ["question_id"]
            isOneToOne: true
            referencedRelation: "student_question_catalog"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "verify_queue_question_id_fkey"
            columns: ["question_id"]
            isOneToOne: true
            referencedRelation: "v_question_levels"
            referencedColumns: ["question_id"]
          },
        ]
      }
      written_question_parts: {
        Row: {
          body: NonNullable<Json>
          cognitive_level: string | null
          created_at: string
          explanation: Json | null
          id: string
          key_points: NonNullable<Json>
          label: string | null
          marks: number
          model_answer: Json | null
          model_answer_media_id: string | null
          part_no: number
          updated_at: string
          word_limit: number | null
          written_question_id: string
        }
        ComputedFields: never
        Insert: {
          body: NonNullable<Json>
          cognitive_level?: string | null
          created_at?: string
          explanation?: Json | null
          id?: string
          key_points?: NonNullable<Json>
          label?: string | null
          marks: number
          model_answer?: Json | null
          model_answer_media_id?: string | null
          part_no: number
          updated_at?: string
          word_limit?: number | null
          written_question_id: string
        }
        Update: {
          body?: NonNullable<Json>
          cognitive_level?: string | null
          created_at?: string
          explanation?: Json | null
          id?: string
          key_points?: NonNullable<Json>
          label?: string | null
          marks?: number
          model_answer?: Json | null
          model_answer_media_id?: string | null
          part_no?: number
          updated_at?: string
          word_limit?: number | null
          written_question_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "written_question_parts_model_answer_media_id_fkey"
            columns: ["model_answer_media_id"]
            isOneToOne: false
            referencedRelation: "media_library"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "written_question_parts_written_question_id_fkey"
            columns: ["written_question_id"]
            isOneToOne: false
            referencedRelation: "written_questions"
            referencedColumns: ["id"]
          },
        ]
      }
      written_question_references: {
        Row: {
          admission_unit_id: string | null
          board: string | null
          created_at: string
          exam_name: string | null
          exam_session: string | null
          exam_type: string | null
          exam_year: number | null
          exam_year_label: string | null
          id: string
          institution_id: string | null
          is_verified: boolean
          paper_set: string | null
          question_number: number | null
          shift: string | null
          source_label: string | null
          source_page: string | null
          updated_at: string
          verification_metadata: NonNullable<Json>
          verification_status: string
          written_question_id: string
        }
        ComputedFields: never
        Insert: {
          admission_unit_id?: string | null
          board?: string | null
          created_at?: string
          exam_name?: string | null
          exam_session?: string | null
          exam_type?: string | null
          exam_year?: number | null
          exam_year_label?: string | null
          id?: string
          institution_id?: string | null
          is_verified?: boolean
          paper_set?: string | null
          question_number?: number | null
          shift?: string | null
          source_label?: string | null
          source_page?: string | null
          updated_at?: string
          verification_metadata?: NonNullable<Json>
          verification_status?: string
          written_question_id: string
        }
        Update: {
          admission_unit_id?: string | null
          board?: string | null
          created_at?: string
          exam_name?: string | null
          exam_session?: string | null
          exam_type?: string | null
          exam_year?: number | null
          exam_year_label?: string | null
          id?: string
          institution_id?: string | null
          is_verified?: boolean
          paper_set?: string | null
          question_number?: number | null
          shift?: string | null
          source_label?: string | null
          source_page?: string | null
          updated_at?: string
          verification_metadata?: NonNullable<Json>
          verification_status?: string
          written_question_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "written_question_references_admission_unit_id_fkey"
            columns: ["admission_unit_id"]
            isOneToOne: false
            referencedRelation: "admission_units"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "written_question_references_institution_id_fkey"
            columns: ["institution_id"]
            isOneToOne: false
            referencedRelation: "institutions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "written_question_references_written_question_id_fkey"
            columns: ["written_question_id"]
            isOneToOne: false
            referencedRelation: "written_questions"
            referencedColumns: ["id"]
          },
        ]
      }
      written_question_verifications: {
        Row: {
          created_at: string
          id: string
          metadata: NonNullable<Json>
          notes: string | null
          part_id: string | null
          question_revision: number
          stage: string
          status: string
          updated_at: string
          verified_at: string | null
          verified_by: string | null
          written_question_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          metadata?: NonNullable<Json>
          notes?: string | null
          part_id?: string | null
          question_revision: number
          stage: string
          status: string
          updated_at?: string
          verified_at?: string | null
          verified_by?: string | null
          written_question_id: string
        }
        Update: {
          created_at?: string
          id?: string
          metadata?: NonNullable<Json>
          notes?: string | null
          part_id?: string | null
          question_revision?: number
          stage?: string
          status?: string
          updated_at?: string
          verified_at?: string | null
          verified_by?: string | null
          written_question_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "written_question_verifications_part_id_fkey"
            columns: ["part_id"]
            isOneToOne: false
            referencedRelation: "written_question_parts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "written_question_verifications_written_question_id_fkey"
            columns: ["written_question_id"]
            isOneToOne: false
            referencedRelation: "written_questions"
            referencedColumns: ["id"]
          },
        ]
      }
      written_questions: {
        Row: {
          approved_at: string | null
          approved_by: string | null
          body: NonNullable<Json>
          body_media_id: string | null
          chapter_id: string | null
          content_hash: string | null
          created_at: string
          created_by: string | null
          deleted_at: string | null
          difficulty_level: string
          id: string
          is_active: boolean
          kind: string
          level: string
          paper_no: number | null
          public_no: number
          revision: number
          search_vector: unknown
          slug: string | null
          slug_hint: string | null
          source_type: string | null
          status: string
          student_group: string | null
          subject_id: string | null
          tags: string[]
          topic_id: string | null
          total_attempts: number
          total_marks: number
          track_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          approved_at?: string | null
          approved_by?: string | null
          body: NonNullable<Json>
          body_media_id?: string | null
          chapter_id?: string | null
          content_hash?: string | null
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          difficulty_level?: string
          id?: string
          is_active?: boolean
          kind: string
          level: string
          paper_no?: number | null
          public_no?: never
          revision?: number
          search_vector?: unknown
          slug?: string | null
          slug_hint?: string | null
          source_type?: string | null
          status?: string
          student_group?: string | null
          subject_id?: string | null
          tags?: string[]
          topic_id?: string | null
          total_attempts?: number
          total_marks: number
          track_id?: string | null
          updated_at?: string
        }
        Update: {
          approved_at?: string | null
          approved_by?: string | null
          body?: NonNullable<Json>
          body_media_id?: string | null
          chapter_id?: string | null
          content_hash?: string | null
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          difficulty_level?: string
          id?: string
          is_active?: boolean
          kind?: string
          level?: string
          paper_no?: number | null
          public_no?: never
          revision?: number
          search_vector?: unknown
          slug?: string | null
          slug_hint?: string | null
          source_type?: string | null
          status?: string
          student_group?: string | null
          subject_id?: string | null
          tags?: string[]
          topic_id?: string | null
          total_attempts?: number
          total_marks?: number
          track_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "written_questions_body_media_id_fkey"
            columns: ["body_media_id"]
            isOneToOne: false
            referencedRelation: "media_library"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "written_questions_chapter_id_fkey"
            columns: ["chapter_id"]
            isOneToOne: false
            referencedRelation: "chapters"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "written_questions_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "subjects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "written_questions_topic_id_fkey"
            columns: ["topic_id"]
            isOneToOne: false
            referencedRelation: "topics"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "written_questions_track_id_fkey"
            columns: ["track_id"]
            isOneToOne: false
            referencedRelation: "preparation_tracks"
            referencedColumns: ["id"]
          },
        ]
      }
      written_submission_parts: {
        Row: {
          ai_feedback: Json | null
          ai_marks: number | null
          ai_model: string | null
          answer_media: NonNullable<Json>
          answer_text: string | null
          created_at: string
          evaluated_at: string | null
          final_marks: number | null
          id: string
          key_points_hit: Json | null
          part_id: string
          self_marks: number | null
          self_note: string | null
          submission_id: string
          teacher_feedback: string | null
          teacher_marks: number | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          ai_feedback?: Json | null
          ai_marks?: number | null
          ai_model?: string | null
          answer_media?: NonNullable<Json>
          answer_text?: string | null
          created_at?: string
          evaluated_at?: string | null
          final_marks?: number | null
          id?: string
          key_points_hit?: Json | null
          part_id: string
          self_marks?: number | null
          self_note?: string | null
          submission_id: string
          teacher_feedback?: string | null
          teacher_marks?: number | null
          updated_at?: string
        }
        Update: {
          ai_feedback?: Json | null
          ai_marks?: number | null
          ai_model?: string | null
          answer_media?: NonNullable<Json>
          answer_text?: string | null
          created_at?: string
          evaluated_at?: string | null
          final_marks?: number | null
          id?: string
          key_points_hit?: Json | null
          part_id?: string
          self_marks?: number | null
          self_note?: string | null
          submission_id?: string
          teacher_feedback?: string | null
          teacher_marks?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "written_submission_parts_part_id_fkey"
            columns: ["part_id"]
            isOneToOne: false
            referencedRelation: "written_question_parts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "written_submission_parts_submission_id_fkey"
            columns: ["submission_id"]
            isOneToOne: false
            referencedRelation: "written_submissions"
            referencedColumns: ["id"]
          },
        ]
      }
      written_submissions: {
        Row: {
          attempt_id: string | null
          created_at: string
          evaluated_at: string | null
          evaluation_method: string | null
          exam_history_id: string | null
          exam_id: string | null
          id: string
          marks_awarded: number | null
          mode: string
          status: string
          submitted_at: string | null
          time_taken_sec: number | null
          total_marks: number
          updated_at: string
          user_id: string
          written_question_id: string
        }
        ComputedFields: never
        Insert: {
          attempt_id?: string | null
          created_at?: string
          evaluated_at?: string | null
          evaluation_method?: string | null
          exam_history_id?: string | null
          exam_id?: string | null
          id?: string
          marks_awarded?: number | null
          mode?: string
          status?: string
          submitted_at?: string | null
          time_taken_sec?: number | null
          total_marks: number
          updated_at?: string
          user_id: string
          written_question_id: string
        }
        Update: {
          attempt_id?: string | null
          created_at?: string
          evaluated_at?: string | null
          evaluation_method?: string | null
          exam_history_id?: string | null
          exam_id?: string | null
          id?: string
          marks_awarded?: number | null
          mode?: string
          status?: string
          submitted_at?: string | null
          time_taken_sec?: number | null
          total_marks?: number
          updated_at?: string
          user_id?: string
          written_question_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "written_submissions_attempt_id_fkey"
            columns: ["attempt_id"]
            isOneToOne: false
            referencedRelation: "exam_progress"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "written_submissions_exam_history_id_fkey"
            columns: ["exam_history_id"]
            isOneToOne: false
            referencedRelation: "exam_history"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "written_submissions_exam_id_fkey"
            columns: ["exam_id"]
            isOneToOne: false
            referencedRelation: "exam_papers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "written_submissions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "written_submissions_written_question_id_fkey"
            columns: ["written_question_id"]
            isOneToOne: false
            referencedRelation: "written_questions"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      notification_delivery_stats: {
        Row: {
          accepted_count: number | null
          channel: string | null
          click_count: number | null
          created_at: string | null
          device_count: number | null
          event_code: string | null
          failed_count: number | null
          notification_id: string | null
          read_count: number | null
          target_user_id: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "notifications_target_user_id_fkey"
            columns: ["target_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      public_question_detail: {
        Row: {
          body: Json | null
          chapter_id: string | null
          difficulty_level: string | null
          explanation: Json | null
          options: Json | null
          public_no: number | null
          slug: string | null
          subject_id: string | null
          topic_id: string | null
          type: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          body?: Json | null
          chapter_id?: string | null
          difficulty_level?: string | null
          explanation?: Json | null
          options?: Json | null
          public_no?: number | null
          slug?: string | null
          subject_id?: string | null
          topic_id?: string | null
          type?: string | null
          updated_at?: string | null
        }
        Update: {
          body?: Json | null
          chapter_id?: string | null
          difficulty_level?: string | null
          explanation?: Json | null
          options?: Json | null
          public_no?: number | null
          slug?: string | null
          subject_id?: string | null
          topic_id?: string | null
          type?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "questions_chapter_id_fkey"
            columns: ["chapter_id"]
            isOneToOne: false
            referencedRelation: "chapters"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "questions_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "subjects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "questions_topic_id_fkey"
            columns: ["topic_id"]
            isOneToOne: false
            referencedRelation: "topics"
            referencedColumns: ["id"]
          },
        ]
      }
      public_question_exam_refs: {
        Row: {
          exam_session: string | null
          exam_type: string | null
          exam_year_label: string | null
          institution_name_bn: string | null
          institution_name_en: string | null
          institution_short: string | null
          institution_slug: string | null
          paper_set: string | null
          public_no: number | null
          question_number: number | null
          shift: string | null
          slug: string | null
          unit_code: string | null
          unit_name_bn: string | null
          unit_name_en: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      public_questions: {
        Row: {
          body: Json | null
          chapter_id: string | null
          difficulty_level: string | null
          options: Json | null
          public_no: number | null
          slug: string | null
          subject_id: string | null
          topic_id: string | null
          type: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          body?: Json | null
          chapter_id?: string | null
          difficulty_level?: string | null
          options?: never
          public_no?: number | null
          slug?: string | null
          subject_id?: string | null
          topic_id?: string | null
          type?: string | null
          updated_at?: string | null
        }
        Update: {
          body?: Json | null
          chapter_id?: string | null
          difficulty_level?: string | null
          options?: never
          public_no?: number | null
          slug?: string | null
          subject_id?: string | null
          topic_id?: string | null
          type?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "questions_chapter_id_fkey"
            columns: ["chapter_id"]
            isOneToOne: false
            referencedRelation: "chapters"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "questions_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "subjects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "questions_topic_id_fkey"
            columns: ["topic_id"]
            isOneToOne: false
            referencedRelation: "topics"
            referencedColumns: ["id"]
          },
        ]
      }
      question_data_quality_issues: {
        Row: {
          detail: string | null
          issue: string | null
          question_id: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      question_occurrence_stats: {
        Row: {
          appearance_count: number | null
          distinct_years: number | null
          exam_types: string[] | null
          first_year: number | null
          in_admission: boolean | null
          in_hsc: boolean | null
          institution_count: number | null
          last_year: number | null
          question_id: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "question_institution_references_question_id_fkey"
            columns: ["question_id"]
            isOneToOne: false
            referencedRelation: "questions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "question_institution_references_question_id_fkey"
            columns: ["question_id"]
            isOneToOne: false
            referencedRelation: "student_question_catalog"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "question_institution_references_question_id_fkey"
            columns: ["question_id"]
            isOneToOne: false
            referencedRelation: "v_question_levels"
            referencedColumns: ["question_id"]
          },
        ]
      }
      search_index: {
        Row: {
          content: string | null
          entity_id: string | null
          meta_data: Json | null
          type: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      student_question_catalog: {
        Row: {
          body: Json | null
          chapter_id: string | null
          difficulty_level: string | null
          id: string | null
          options: Json | null
          subject_id: string | null
          topic_id: string | null
          type: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "questions_chapter_id_fkey"
            columns: ["chapter_id"]
            isOneToOne: false
            referencedRelation: "chapters"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "questions_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "subjects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "questions_topic_id_fkey"
            columns: ["topic_id"]
            isOneToOne: false
            referencedRelation: "topics"
            referencedColumns: ["id"]
          },
        ]
      }
      student_topic_analytics: {
        Row: {
          chapter_id: string | null
          subject_id: string | null
          topic_id: string | null
          topic_name_bn: string | null
          topic_name_en: string | null
          total_mistakes: number | null
          user_id: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "questions_chapter_id_fkey"
            columns: ["chapter_id"]
            isOneToOne: false
            referencedRelation: "chapters"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "questions_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "subjects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "questions_topic_id_fkey"
            columns: ["topic_id"]
            isOneToOne: false
            referencedRelation: "topics"
            referencedColumns: ["id"]
          },
        ]
      }
      v_question_levels: {
        Row: {
          has_tracks: boolean | null
          is_admission: boolean | null
          is_hsc: boolean | null
          level: string | null
          question_id: string | null
          track_ids: string[] | null
        }
        ComputedFields: never
        Relationships: []
      }
    }
    Functions: {
      _admin_question_filter_where: {
        Args: { p_filter: Json }
        Returns: string
      }
      _admin_question_issue_predicate: {
        Args: { p_issue: string }
        Returns: string
      }
      _mbe_base: {
        Args: { p_filters: Json; p_source: string; p_user_id: string }
        Returns: {
          body_text: string
          chapter_id: string
          exam_name: string
          exam_year: string
          has_note: boolean
          institution_id: string
          institution_name_bn: string
          institution_name_en: string
          institution_short_name: string
          item_id: string
          last_wrong_at: string
          note: string
          occurred_at: string
          question_id: string
          selected_option: string
          status: string
          subject_id: string
          subject_sequence: number
          topic_id: string
          wrong_times: number
        }[]
      }
      _mbe_match: {
        Args: {
          p_body_text: string
          p_chapter_id: string
          p_exam_year: string
          p_filters: Json
          p_has_note: boolean
          p_ignore: string
          p_institution_id: string
          p_status: string
          p_subject_id: string
          p_topic_id: string
        }
        Returns: boolean
      }
      _qb_base: {
        Args: {
          p_admission_unit_id: string
          p_bookmarked_only: boolean
          p_chapter_id: string
          p_exam_id?: string
          p_has_premium: boolean
          p_ignore?: string
          p_include_other_admission_tracks: boolean
          p_institution_id: string
          p_level: string
          p_mistakes_only: boolean
          p_premium_only: boolean
          p_search: string
          p_stage: string
          p_subject_id: string
          p_topic_id: string
          p_track: string
          p_user_id: string
          p_year: string
        }
        Returns: {
          body_text: string
          c_id: string
          c_name_bn: string
          c_name_en: string
          c_prem: boolean
          c_seq: number
          c_slug: string
          chapter_id: string
          correct_attempts: number
          created_at: string
          exam_year: string
          is_admission: boolean
          is_hsc: boolean
          question_id: string
          ref_admission_unit_id: string
          ref_institution_id: string
          ref_institution_name_bn: string
          ref_institution_name_en: string
          ref_institution_short: string
          ref_unit_code: string
          ref_unit_name_bn: string
          s_id: string
          s_name_bn: string
          s_name_en: string
          s_prem: boolean
          s_seq: number
          s_slug: string
          subject_id: string
          t_id: string
          t_name_bn: string
          t_name_en: string
          t_prem: boolean
          t_seq: number
          t_slug: string
          t_total: number
          topic_id: string
          total_attempts: number
          track_ids: string[]
        }[]
      }
      ack_sms: {
        Args: { p_error?: string; p_id: string; p_ok: boolean }
        Returns: undefined
      }
      admin_admission_question_pool: {
        Args: {
          p_admission_unit_id: string
          p_exam_year_label?: string
          p_shift?: string
          p_subject_ids?: string[]
        }
        Returns: {
          eligible_count: number
          subject_id: string
          total_count: number
          with_answer_count: number
        }[]
      }
      admin_admission_scope_catalog: {
        Args: Record<PropertyKey, never>
        Returns: {
          admission_unit_id: string
          eligible_count: number
          institution_code: string
          institution_id: string
          institution_name_bn: string
          institution_name_en: string
          is_active: boolean
          question_count: number
          shifts: string[]
          unit_code: string
          unit_name_bn: string
          unit_name_en: string
          years: string[]
        }[]
      }
      admin_exam_question_counts: {
        Args: Record<PropertyKey, never>
        Returns: {
          exam_id: string
          question_count: number
        }[]
      }
      admin_exam_scope_summary: {
        Args: Record<PropertyKey, never>
        Returns: {
          admission_unit_id: string
          draft_exams: number
          institution_code: string
          institution_id: string
          institution_name_bn: string
          institution_name_en: string
          published_exams: number
          question_count: number
          total_exams: number
          unit_code: string
          unit_name_bn: string
          unit_name_en: string
        }[]
      }
      admin_pick_exam_questions: {
        Args: {
          p_admission_unit_id: string
          p_distribution: Json
          p_exam_year_label: string
          p_exclude?: string[]
          p_shift: string
        }
        Returns: {
          question_id: string
          subject_id: string
          subject_rank: number
        }[]
      }
      admin_question_bank_analytics: {
        Args: { p_min_questions?: number }
        Returns: Json
      }
      admin_question_bank_filter_page: {
        Args: {
          p_direction?: string
          p_filter: Json
          p_limit?: number
          p_page?: number
          p_sort?: string
        }
        Returns: {
          question_id: string
          total_count: number
        }[]
      }
      admin_question_bank_filter_stats: {
        Args: { p_filter: Json }
        Returns: Json
      }
      admin_question_quality_ids: {
        Args: { p_issue: string; p_limit?: number; p_offset?: number }
        Returns: {
          question_id: string
          total_count: number
        }[]
      }
      admin_question_scope_check: {
        Args: {
          p_admission_unit_id: string
          p_exam_year_label: string
          p_question_ids: string[]
          p_shift: string
        }
        Returns: {
          eligible: boolean
          question_id: string
          subject_id: string
        }[]
      }
      apply_daily_streak_freezes: {
        Args: { p_today?: string }
        Returns: number
      }
      apply_referral_code: {
        Args: { p_referral_code: string; p_user_id: string }
        Returns: Json
      }
      assign_user_role: {
        Args: {
          p_is_active?: boolean
          p_role: string
          p_target_user_id: string
        }
        Returns: {
          assigned_by: string | null
          created_at: string | null
          id: string
          is_active: boolean | null
          role: string | null
          updated_at: string | null
          user_id: string | null
        }
        SetofOptions: {
          from: "*"
          to: "user_roles"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      award_group_xp: {
        Args: { p_group_id: string; p_user_id: string; p_xp: number }
        Returns: undefined
      }
      bulk_soft_delete_by_chapter: {
        Args: { chapter_target_id: string }
        Returns: undefined
      }
      calc_user_streak: {
        Args: { p_today?: string; p_user_id: string }
        Returns: number
      }
      can_send_push: {
        Args: { p_event_code: string; p_now?: string; p_user_id: string }
        Returns: {
          allowed: boolean
          priority: number
          reason: string
          retry_after: string
        }[]
      }
      can_write: { Args: { p_action: string }; Returns: boolean }
      cancel_group_battle: { Args: { p_battle_id: string }; Returns: undefined }
      check_question_duplicates: {
        Args: { p_items: Json }
        Returns: {
          item_index: number
          matches: Json
          status: string
        }[]
      }
      claim_pending_sms: {
        Args: { p_limit?: number }
        Returns: {
          body: string
          id: string
          phone_number: string
        }[]
      }
      complete_onboarding: {
        Args: {
          p_admission_targets?: string[]
          p_class_level?: string
          p_full_name: string
          p_group?: string
          p_hsc_batch?: string
          p_hsc_group?: string
          p_other_admission_target?: string
          p_study_goal?: string
          p_username: string
        }
        Returns: undefined
      }
      consume_admin_totp_step: {
        Args: { p_step: number; p_user_id: string }
        Returns: boolean
      }
      consume_quota: {
        Args: { p_feature: string; p_reference_id: string; p_user_id: string }
        Returns: Json
      }
      count_mistake_bookmark_questions: {
        Args: { p_filters?: Json; p_source: string; p_user_id: string }
        Returns: number
      }
      count_mistake_pool: { Args: { p_user_id: string }; Returns: number }
      create_group_battle: {
        Args: {
          p_chapter_id?: string
          p_duration_minutes?: number
          p_group_id: string
          p_question_ids: Json
          p_start_time?: string
          p_subject_id?: string
          p_title: string
        }
        Returns: string
      }
      create_notification: {
        Args: {
          p_channel?: string
          p_dedupe_key?: string
          p_event_code: string
          p_expires_at?: string
          p_meta_data?: Json
          p_scheduled_at?: string
          p_user_id: string
          p_vars?: Json
        }
        Returns: string
      }
      create_study_group: {
        Args: {
          p_description?: string
          p_group_type?: string
          p_icon?: string
          p_max_members?: number
          p_name: string
          p_slug?: string
          p_visibility?: string
        }
        Returns: string
      }
      delete_group_message: {
        Args: { p_message_id: string }
        Returns: undefined
      }
      derive_question_track_ids: {
        Args: { p_question_id: string }
        Returns: string[]
      }
      exam_verification_summary: {
        Args: { p_exam_ids?: string[] }
        Returns: {
          answer_rejected: number
          answer_verified: number
          completed_questions: number
          exam_id: string
          final_rejected: number
          final_verified: number
          question_count: number
          translation_rejected: number
          translation_verified: number
        }[]
      }
      finalize_due_group_battles: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      finalize_group_battle: { Args: { p_battle_id: string }; Returns: Json }
      finalize_pvp_match: { Args: { match_id: string }; Returns: undefined }
      find_duplicate_questions: {
        Args: { similarity_threshold: number }
        Returns: {
          body: Json
          id: string
          other_body: Json
          other_id: string
          similarity: number
        }[]
      }
      generate_group_slug: { Args: { p_name: string }; Returns: string }
      get_admission_hub_catalog: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      get_admission_unit_hub: {
        Args: { p_institution_slug: string; p_unit_code: string }
        Returns: Json
      }
      get_admission_unit_question_answers: {
        Args: { p_admission_unit_id: string; p_question_ids: string[] }
        Returns: Json[]
      }
      get_admission_unit_question_bank_v2: {
        Args: {
          p_admission_unit_id: string
          p_exam_year_label?: string
          p_limit?: number
          p_offset?: number
          p_subject_id?: string
          p_topic_id?: string
        }
        Returns: Json[]
      }
      get_content_version: { Args: { p_entity: string }; Returns: string }
      get_current_streak: { Args: { p_user_id: string }; Returns: number }
      get_current_user_id: { Args: Record<PropertyKey, never>; Returns: string }
      get_dismissed_mistakes: {
        Args: { p_user_id: string }
        Returns: {
          body: Json
          dismissed_at: string
          question_id: string
          subject_id: string
          subject_name_bn: string
          subject_name_en: string
        }[]
      }
      get_email_by_username: { Args: { p_username: string }; Returns: string }
      get_group_join_code: { Args: { p_group_id: string }; Returns: string }
      get_group_preview: {
        Args: { p_group_id?: string; p_slug?: string }
        Returns: Json
      }
      get_history_question_set: {
        Args: { p_history_id: string; p_user_id: string }
        Returns: {
          available: boolean
          pos: number
          question_id: string
        }[]
      }
      get_history_time_limit: {
        Args: { p_history_id: string; p_user_id: string }
        Returns: number
      }
      get_history_wrong_questions: {
        Args: { p_history_id: string; p_user_id: string }
        Returns: {
          available: boolean
          question_id: string
        }[]
      }
      get_longest_streak: {
        Args: { p_user_id: string }
        Returns: {
          longest_streak_days: number
          streak_end_date: string
          streak_start_date: string
        }[]
      }
      get_mistake_bookmark_facets: {
        Args: { p_filters?: Json; p_source: string; p_user_id: string }
        Returns: {
          cnt: number
          facet: string
          id: string
          label_bn: string
          label_en: string
          parent_id: string
        }[]
      }
      get_mistake_bookmark_questions: {
        Args: {
          p_filters?: Json
          p_limit?: number
          p_offset?: number
          p_sort?: string
          p_source: string
          p_user_id: string
        }
        Returns: {
          chapter_id: string
          exam_name: string
          exam_year: string
          institution_id: string
          institution_name_bn: string
          institution_name_en: string
          institution_short_name: string
          item_id: string
          last_wrong_at: string
          note: string
          occurred_at: string
          question_id: string
          selected_option: string
          status: string
          subject_id: string
          topic_id: string
          wrong_times: number
        }[]
      }
      get_mistake_pool: {
        Args: { p_user_id: string }
        Returns: {
          last_wrong_at: string
          question_id: string
        }[]
      }
      get_mixed_adaptive_questions: {
        Args: { p_limit: number; p_subject_id?: string; p_user_id: string }
        Returns: {
          body: Json
          category: string
          chapter_id: string
          comprehension_id: string
          difficulty_level: string
          id: string
          media_id: string
          options: Json
          subject_id: string
          topic_id: string
          type: string
        }[]
      }
      get_my_attempted_papers: {
        Args: { p_exam_ids: string[] }
        Returns: {
          attempts: number
          best_score: number
          exam_id: string
          last_attempt_at: string
          total_marks: number
        }[]
      }
      get_my_notifications: {
        Args: { p_before?: string; p_before_id?: string; p_limit?: number }
        Returns: {
          action_link: string
          body_bn: string
          body_en: string
          channel: string
          clicked_at: string
          created_at: string
          event_code: string
          id: string
          image_url: string
          is_clicked: boolean
          is_read: boolean
          meta_data: Json
          priority: string
          read_at: string
          title_bn: string
          title_en: string
          type: string
        }[]
      }
      get_my_paper_attempts: {
        Args: { p_exam_id: string }
        Returns: {
          attempt_no: number
          correct_count: number
          history_id: string
          is_original: boolean
          score: number
          skipped_count: number
          submitted_at: string
          time_taken: number
          total_marks: number
          wrong_count: number
        }[]
      }
      get_my_quota_status: { Args: Record<PropertyKey, never>; Returns: Json }
      get_my_stage: { Args: Record<PropertyKey, never>; Returns: Json }
      get_my_unread_notification_count: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      get_notice_target_user_ids: { Args: { p_rules: Json }; Returns: string[] }
      get_notices_for_user: {
        Args: {
          p_limit?: number
          p_notice_id?: string
          p_offset?: number
          p_priority?: string
          p_undismissed_only?: boolean
          p_user_id: string
        }
        Returns: {
          action_link: string
          attachment_url: string
          body_bn: string
          body_en: string
          created_at: string
          expires_at: string
          id: string
          image_url: string
          is_active: boolean
          is_dismissed: boolean
          is_read: boolean
          priority: string
          published_at: string
          target_rules: Json
          title_bn: string
          title_en: string
          total_count: number
          updated_at: string
        }[]
      }
      get_question_bank_facets: {
        Args: {
          p_admission_unit_id?: string
          p_bookmarked_only?: boolean
          p_chapter_id?: string
          p_include_other_admission_tracks?: boolean
          p_institution_id?: string
          p_level?: string
          p_mistakes_only?: boolean
          p_premium_only?: boolean
          p_search?: string
          p_subject_id?: string
          p_topic_id?: string
          p_track?: string
          p_year?: string
        }
        Returns: {
          cnt: number
          facet: string
          id: string
          label_bn: string
          label_en: string
          parent_id: string
        }[]
      }
      get_question_bank_hub: { Args: { p_mode?: string }; Returns: Json }
      get_question_bank_papers: {
        Args: {
          p_admission_unit_id?: string
          p_include_other_admission_tracks?: boolean
          p_institution_id?: string
          p_level?: string
          p_track?: string
        }
        Returns: {
          duration_min: number
          exam_year: string
          negative_marks: number
          paper_id: string
          question_count: number
          title: string
        }[]
      }
      get_question_level_report: {
        Args: Record<PropertyKey, never>
        Returns: {
          bucket: string
          has_university_reference: boolean
          question_id: string
          subject_id: string
          track_ids: string[]
        }[]
      }
      get_quota_status: { Args: { p_user_id: string }; Returns: Json }
      get_student_practice_questions: {
        Args: { p_limit?: number }
        Returns: {
          body: Json | null
          chapter_id: string | null
          difficulty_level: string | null
          id: string | null
          options: Json | null
          subject_id: string | null
          topic_id: string | null
          type: string | null
        }[]
        SetofOptions: {
          from: "*"
          to: "student_question_catalog"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      get_student_question_bank: {
        Args: {
          p_chapter_id?: string
          p_sort?: string
          p_subject_id?: string
          p_topic_id?: string
        }
        Returns: Json[]
      }
      get_student_question_bank_answers: {
        Args: { p_question_ids: string[] }
        Returns: Json[]
      }
      get_student_question_bank_v2: {
        Args: {
          p_bookmarked_only?: boolean
          p_chapter_id?: string
          p_institution_eiin?: string
          p_institution_type?: string
          p_limit?: number
          p_mistakes_only?: boolean
          p_offset?: number
          p_premium_only?: boolean
          p_search?: string
          p_sort?: string
          p_subject_id?: string
          p_topic_id?: string
          p_year?: string
        }
        Returns: Json[]
      }
      get_student_question_bank_v3: {
        Args: {
          p_admission_unit_id?: string
          p_bookmarked_only?: boolean
          p_chapter_id?: string
          p_exam_id?: string
          p_include_other_admission_tracks?: boolean
          p_institution_id?: string
          p_level?: string
          p_limit?: number
          p_mistakes_only?: boolean
          p_offset?: number
          p_premium_only?: boolean
          p_search?: string
          p_sort?: string
          p_subject_id?: string
          p_topic_id?: string
          p_track?: string
          p_year?: string
        }
        Returns: Json[]
      }
      get_student_subject_analytics: {
        Args: { p_user_id: string }
        Returns: {
          average_score: number
          mastery_percentage: number
          subject_name: string
          total_correct: number
          total_skipped: number
          total_wrong: number
        }[]
      }
      get_student_weaknesses: {
        Args: { p_user_id: string }
        Returns: {
          error_rate: number
          subject_name: string
          topic_name: string
        }[]
      }
      get_unread_notice_count_for_user: {
        Args: { p_user_id: string }
        Returns: number
      }
      get_unread_notification_count_for_user: {
        Args: { p_user_id: string }
        Returns: number
      }
      get_user_access: { Args: { p_user_id: string }; Returns: Json }
      get_user_heatmap: {
        Args: { p_user_id: string }
        Returns: {
          cal_date: string
          exams_taken: number
          study_time_minutes: number
          xp_earned: number
        }[]
      }
      get_user_mistake_counts: {
        Args: { p_user_id: string }
        Returns: {
          exam_history_id: string
          mistake_count: number
        }[]
      }
      group_can_manage: { Args: { p_group_id: string }; Returns: boolean }
      group_cfg_int: {
        Args: { p_default: number; p_key: string }
        Returns: number
      }
      has_permission: { Args: { p_action: string }; Returns: boolean }
      is_admin: { Args: Record<PropertyKey, never>; Returns: boolean }
      is_group_member: { Args: { _group_id: string }; Returns: boolean }
      is_username_available: { Args: { p_username: string }; Returns: boolean }
      join_group: {
        Args: { p_group_id: string; p_join_code?: string }
        Returns: string
      }
      join_group_battle: { Args: { p_battle_id: string }; Returns: Json }
      join_group_by_code: { Args: { p_join_code: string }; Returns: string }
      join_group_with_code: {
        Args: { p_group_id: string; p_join_code: string }
        Returns: undefined
      }
      kick_group_member: {
        Args: { p_ban_hours?: number; p_group_id: string; p_user_id: string }
        Returns: undefined
      }
      leave_group: { Args: { p_group_id: string }; Returns: undefined }
      make_question_slug: {
        Args: { p_fallback: string; p_hint: string; p_no: number }
        Returns: string
      }
      mark_all_notifications_read: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      mark_notification_clicked: {
        Args: { p_notification_id: string; p_platform?: string }
        Returns: undefined
      }
      mark_notification_read: {
        Args: { p_notification_id: string }
        Returns: undefined
      }
      match_questions:
        | {
            Args: {
              match_count: number
              match_threshold: number
              query_embedding: string
            }
            Returns: {
              body: Json
              explanation: Json
              id: string
              similarity: number
            }[]
          }
        | {
            Args: {
              filter_subject_id: string
              match_count: number
              match_threshold: number
              query_embedding: string
            }
            Returns: {
              body: Json
              explanation: Json
              id: string
              similarity: number
            }[]
          }
      notice_matches_target: {
        Args: {
          p_class_level: string
          p_language: string
          p_role: string
          p_rules: Json
          p_subscription: string
        }
        Returns: boolean
      }
      notice_priority_rank: { Args: { p_priority: string }; Returns: number }
      notice_visible_to_current_user: {
        Args: { p_rules: Json }
        Returns: boolean
      }
      notification_admin_stats: {
        Args: { p_from: string; p_to: string }
        Returns: Json
      }
      notification_event_meta: {
        Args: { p_event_code: string }
        Returns: {
          category: string
          default_channel: string
          priority: number
        }[]
      }
      notification_inbox: {
        Args: { p_user_id: string }
        Returns: {
          action_link: string | null
          body_bn: string | null
          body_en: string | null
          channel: string
          created_at: string | null
          created_by: string | null
          dedupe_key: string | null
          delivered_count: number | null
          delivery_checked_at: string | null
          event_code: string | null
          expires_at: string | null
          failed_count: number | null
          fcm_message_id: string | null
          id: string
          image_url: string | null
          meta_data: Json | null
          priority: string | null
          provider_accepted_at: string | null
          push_attempts: number
          push_error: string | null
          push_next_attempt_at: string | null
          push_sent_at: string | null
          scheduled_at: string | null
          sent_at: string | null
          status: string | null
          target_rules: Json | null
          target_user_id: string | null
          title_bn: string | null
          title_en: string | null
          total_clicks: number | null
          total_sent: number | null
          type: string
        }[]
        SetofOptions: {
          from: "*"
          to: "notifications"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      notification_plan_exam_reminders: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      notification_plan_exam_results: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      notification_plan_inactivity: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      notification_plan_premium_expiry: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      notification_plan_streak_warnings: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      pick_mistake_bookmark_questions: {
        Args: {
          p_count: number
          p_filters: Json
          p_source: string
          p_user_id: string
        }
        Returns: {
          question_id: string
        }[]
      }
      pick_mistake_questions: {
        Args: { p_count: number; p_user_id: string }
        Returns: {
          question_id: string
        }[]
      }
      practiceable_question_ids: {
        Args: { p_ids: string[]; p_premium: boolean }
        Returns: {
          id: string
        }[]
      }
      qnorm: { Args: { t: string }; Returns: string }
      question_content_fingerprint: {
        Args: {
          p_answer: Json
          p_body: Json
          p_comprehension_id: string
          p_explanation: Json
          p_options: Json
          p_type: string
        }
        Returns: string
      }
      question_content_key: {
        Args: { p_body: Json; p_options: Json }
        Returns: string
      }
      question_stem_key: { Args: { p_body: Json }; Returns: string }
      reconcile_profile_emails: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      record_admin_2fa_session: {
        Args: { p_auth_session_id: string; p_user_id: string }
        Returns: string
      }
      record_group_battle_score: {
        Args: {
          p_battle_id: string
          p_correct_count: number
          p_exam_history_id?: string
          p_score: number
          p_time_taken: number
          p_user_id: string
          p_wrong_count: number
        }
        Returns: undefined
      }
      refresh_all_streaks: { Args: Record<PropertyKey, never>; Returns: number }
      refresh_exam_history_ranks: {
        Args: { p_exam_id: string }
        Returns: undefined
      }
      refresh_global_index: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      refresh_group_leaderboard: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      refresh_user_streak: { Args: { p_user_id: string }; Returns: undefined }
      refresh_vector_index: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      refund_quota: {
        Args: { p_feature: string; p_reference_id: string; p_user_id: string }
        Returns: boolean
      }
      register_admin_auth_session: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      release_question_identity: {
        Args: { p_question_id: string }
        Returns: undefined
      }
      report_group_message: {
        Args: {
          p_message_id: string
          p_offense_type?: string
          p_reason?: string
        }
        Returns: undefined
      }
      request_phone_otp: {
        Args: {
          p_body: string
          p_code_hash: string
          p_phone: string
          p_ttl_seconds?: number
          p_user_id: string
        }
        Returns: string
      }
      resolve_institution: {
        Args: { p_query: string; p_type?: string }
        Returns: {
          institution_id: string
          matched_by: string
        }[]
      }
      review_join_request: {
        Args: { p_approve: boolean; p_group_id: string; p_user_id: string }
        Returns: string
      }
      revoke_admin_auth_session: {
        Args: { p_session_record_id: string }
        Returns: undefined
      }
      revoke_current_admin_auth_session: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      revoke_user_sessions: {
        Args: { p_target_user_id: string }
        Returns: undefined
      }
      set_role_permission: {
        Args: { p_action: string; p_enabled: boolean; p_role: string }
        Returns: undefined
      }
      set_staff_access: {
        Args: {
          p_access_mode: string
          p_denied_permissions: string[]
          p_reason: string
          p_target_user_id: string
          p_write_until: string
        }
        Returns: {
          access_mode: string
          denied_permissions: string[]
          reason: string
          updated_at: string
          updated_by: string | null
          user_id: string
          write_until: string | null
        }
        SetofOptions: {
          from: "*"
          to: "staff_access_controls"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      set_user_account_status: {
        Args: { p_status: string; p_target_user_id: string }
        Returns: undefined
      }
      staff_access_allows: {
        Args: { p_action: string; p_user_id: string; p_write: boolean }
        Returns: boolean
      }
      student_exam_question_counts: {
        Args: { p_exam_ids: string[] }
        Returns: {
          exam_id: string
          question_count: number
        }[]
      }
      submit_payment_claim: {
        Args: {
          p_amount: number
          p_method: string
          p_plan_id: string
          p_sender_number: string
          p_trx_id: string
          p_user_id: string
        }
        Returns: Json
      }
      submit_payment_request: {
        Args: {
          p_amount: number
          p_method: string
          p_plan_id: string
          p_sender_number: string
          p_trx_id: string
          p_user_id: string
        }
        Returns: Json
      }
      sync_question_auto_tracks: {
        Args: { p_question_id: string }
        Returns: undefined
      }
      update_academic_profile: {
        Args: {
          p_admission_targets?: string[]
          p_hsc_batch?: string
          p_hsc_group?: string
          p_other_admission_target?: string
        }
        Returns: undefined
      }
      update_user_progress: {
        Args: { p_coins: number; p_user_id: string; p_xp: number }
        Returns: undefined
      }
      user_mistake_questions: {
        Args: { p_user_id: string }
        Returns: {
          detail_id: string
          exam_history_id: string
          exam_id: string
          occurred_at: string
          question_id: string
          selected_option: string
          status: string
        }[]
      }
      verify_phone_otp: {
        Args: { p_code_hash: string; p_phone: string; p_user_id: string }
        Returns: string
      }
    }
    Enums: {
      user_status: "active" | "suspended" | "deleted"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      user_status: ["active", "suspended", "deleted"],
    },
  },
} as const
