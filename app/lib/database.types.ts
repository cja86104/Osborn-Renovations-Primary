
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "public": {
          Tables: {
            "audit_field_policy": {
                  Row: {
                    "columns": (string)[],"key_columns": (string)[],"table_name": string
                  }
                  ComputedFields: never
                  Insert: {
                    "columns": (string)[],"key_columns"?: (string)[],"table_name": string
                  }
                  Update: {
                    "columns"?: (string)[],"key_columns"?: (string)[],"table_name"?: string
                  }
                  Relationships: [
                    
                  ]
                },"audit_log": {
                  Row: {
                    "action": string,"actor_id": string | null,"actor_type": string,"after": Json | null,"ai_model": string | null,"ai_tool": string | null,"before": Json | null,"id": number,"occurred_at": string,"row_id": string | null,"table_name": string
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"actor_id"?: string | null,"actor_type": string,"after"?: Json | null,"ai_model"?: string | null,"ai_tool"?: string | null,"before"?: Json | null,"id"?: never,"occurred_at"?: string,"row_id"?: string | null,"table_name": string
                  }
                  Update: {
                    "action"?: string,"actor_id"?: string | null,"actor_type"?: string,"after"?: Json | null,"ai_model"?: string | null,"ai_tool"?: string | null,"before"?: Json | null,"id"?: never,"occurred_at"?: string,"row_id"?: string | null,"table_name"?: string
                  }
                  Relationships: [
                    
                  ]
                },"company_financial_settings": {
                  Row: {
                    "default_markup_bps": number | null,"id": boolean,"overhead_bps": number | null,"sales_tax_bps": number | null,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "default_markup_bps"?: number | null,"id"?: boolean,"overhead_bps"?: number | null,"sales_tax_bps"?: number | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "default_markup_bps"?: number | null,"id"?: boolean,"overhead_bps"?: number | null,"sales_tax_bps"?: number | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"company_identifiers": {
                  Row: {
                    "created_at": string,"created_by": string | null,"id": string,"label": string,"show_on_documents": boolean,"show_on_website": boolean,"sort_order": number,"updated_at": string,"value": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"label": string,"show_on_documents"?: boolean,"show_on_website"?: boolean,"sort_order"?: number,"updated_at"?: string,"value": string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"label"?: string,"show_on_documents"?: boolean,"show_on_website"?: boolean,"sort_order"?: number,"updated_at"?: string,"value"?: string
                  }
                  Relationships: [
                    
                  ]
                },"company_lead_settings": {
                  Row: {
                    "homeowner_messages_enabled": boolean,"id": boolean,"proposal_nudge_days": number,"updated_at": string,"updated_by": string | null,"wait_contacted": number,"wait_estimating": number,"wait_new": number,"wait_proposal_sent": number,"wait_site_visit": number
                  }
                  ComputedFields: never
                  Insert: {
                    "homeowner_messages_enabled"?: boolean,"id"?: boolean,"proposal_nudge_days"?: number,"updated_at"?: string,"updated_by"?: string | null,"wait_contacted"?: number,"wait_estimating"?: number,"wait_new"?: number,"wait_proposal_sent"?: number,"wait_site_visit"?: number
                  }
                  Update: {
                    "homeowner_messages_enabled"?: boolean,"id"?: boolean,"proposal_nudge_days"?: number,"updated_at"?: string,"updated_by"?: string | null,"wait_contacted"?: number,"wait_estimating"?: number,"wait_new"?: number,"wait_proposal_sent"?: number,"wait_site_visit"?: number
                  }
                  Relationships: [
                    
                  ]
                },"company_settings": {
                  Row: {
                    "address_line1": string | null,"address_line2": string | null,"brand_primary": string,"brand_secondary": string,"city": string | null,"contract_boilerplate": string | null,"created_at": string,"dba": string | null,"deposit_rules": string | null,"email": string | null,"icon_file_id": string | null,"id": boolean,"insurer_name": string | null,"insurer_policy_number": string | null,"legal_name": string,"logo_dark_file_id": string | null,"logo_file_id": string | null,"map_center_lat": number | null,"map_center_lng": number | null,"map_zoom": number | null,"notification_defaults": NonNullable<Json>,"payment_terms": string | null,"phone": string | null,"postal_code": string | null,"region": string | null,"sign_in_image_file_id": string | null,"timezone": string,"trades": (string)[],"updated_at": string,"updated_by": string | null,"warranty_terms": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "address_line1"?: string | null,"address_line2"?: string | null,"brand_primary": string,"brand_secondary": string,"city"?: string | null,"contract_boilerplate"?: string | null,"created_at"?: string,"dba"?: string | null,"deposit_rules"?: string | null,"email"?: string | null,"icon_file_id"?: string | null,"id"?: boolean,"insurer_name"?: string | null,"insurer_policy_number"?: string | null,"legal_name": string,"logo_dark_file_id"?: string | null,"logo_file_id"?: string | null,"map_center_lat"?: number | null,"map_center_lng"?: number | null,"map_zoom"?: number | null,"notification_defaults"?: NonNullable<Json>,"payment_terms"?: string | null,"phone"?: string | null,"postal_code"?: string | null,"region"?: string | null,"sign_in_image_file_id"?: string | null,"timezone": string,"trades"?: (string)[],"updated_at"?: string,"updated_by"?: string | null,"warranty_terms"?: string | null
                  }
                  Update: {
                    "address_line1"?: string | null,"address_line2"?: string | null,"brand_primary"?: string,"brand_secondary"?: string,"city"?: string | null,"contract_boilerplate"?: string | null,"created_at"?: string,"dba"?: string | null,"deposit_rules"?: string | null,"email"?: string | null,"icon_file_id"?: string | null,"id"?: boolean,"insurer_name"?: string | null,"insurer_policy_number"?: string | null,"legal_name"?: string,"logo_dark_file_id"?: string | null,"logo_file_id"?: string | null,"map_center_lat"?: number | null,"map_center_lng"?: number | null,"map_zoom"?: number | null,"notification_defaults"?: NonNullable<Json>,"payment_terms"?: string | null,"phone"?: string | null,"postal_code"?: string | null,"region"?: string | null,"sign_in_image_file_id"?: string | null,"timezone"?: string,"trades"?: (string)[],"updated_at"?: string,"updated_by"?: string | null,"warranty_terms"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "company_settings_icon_file_id_fkey"
      columns: ["icon_file_id"]
isOneToOne: false
      referencedRelation: "files"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "company_settings_logo_dark_file_id_fkey"
      columns: ["logo_dark_file_id"]
isOneToOne: false
      referencedRelation: "files"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "company_settings_logo_file_fk"
      columns: ["logo_file_id"]
isOneToOne: false
      referencedRelation: "files"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "company_settings_sign_in_image_file_id_fkey"
      columns: ["sign_in_image_file_id"]
isOneToOne: false
      referencedRelation: "files"
      referencedColumns: ["id"]
    }
                  ]
                },"customers": {
                  Row: {
                    "archived_at": string | null,"archived_by": string | null,"created_at": string,"created_by": string | null,"display_name": string,"email": string | null,"id": string,"notes": string | null,"phone": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "archived_at"?: string | null,"archived_by"?: string | null,"created_at"?: string,"created_by"?: string | null,"display_name": string,"email"?: string | null,"id"?: string,"notes"?: string | null,"phone"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "archived_at"?: string | null,"archived_by"?: string | null,"created_at"?: string,"created_by"?: string | null,"display_name"?: string,"email"?: string | null,"id"?: string,"notes"?: string | null,"phone"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"file_grants": {
                  Row: {
                    "created_at": string,"created_by": string | null,"file_id": string,"id": string,"sub_company_id": string | null,"user_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"file_id": string,"id"?: string,"sub_company_id"?: string | null,"user_id"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"file_id"?: string,"id"?: string,"sub_company_id"?: string | null,"user_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "file_grants_file_id_fkey"
      columns: ["file_id"]
isOneToOne: false
      referencedRelation: "files"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "file_grants_sub_company_id_fkey"
      columns: ["sub_company_id"]
isOneToOne: false
      referencedRelation: "sub_companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "file_grants_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"files": {
                  Row: {
                    "audience": Database["public"]['Enums']["file_audience"],"bucket": string,"byte_size": number,"created_at": string,"derivative_of": string | null,"document_kind": Database["public"]['Enums']["document_kind"] | null,"height": number | null,"id": string,"job_id": string | null,"lead_id": string | null,"mime_type": string,"original_name": string | null,"path": string,"sha256": string,"status": string,"uploaded_by": string | null,"variant": string,"width": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "audience": Database["public"]['Enums']["file_audience"],"bucket": string,"byte_size": number,"created_at"?: string,"derivative_of"?: string | null,"document_kind"?: Database["public"]['Enums']["document_kind"] | null,"height"?: number | null,"id"?: string,"job_id"?: string | null,"lead_id"?: string | null,"mime_type": string,"original_name"?: string | null,"path": string,"sha256": string,"status"?: string,"uploaded_by"?: string | null,"variant"?: string,"width"?: number | null
                  }
                  Update: {
                    "audience"?: Database["public"]['Enums']["file_audience"],"bucket"?: string,"byte_size"?: number,"created_at"?: string,"derivative_of"?: string | null,"document_kind"?: Database["public"]['Enums']["document_kind"] | null,"height"?: number | null,"id"?: string,"job_id"?: string | null,"lead_id"?: string | null,"mime_type"?: string,"original_name"?: string | null,"path"?: string,"sha256"?: string,"status"?: string,"uploaded_by"?: string | null,"variant"?: string,"width"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "files_derivative_of_fkey"
      columns: ["derivative_of"]
isOneToOne: false
      referencedRelation: "files"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "files_job_id_fkey"
      columns: ["job_id"]
isOneToOne: false
      referencedRelation: "jobs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "files_lead_id_fkey"
      columns: ["lead_id"]
isOneToOne: false
      referencedRelation: "leads"
      referencedColumns: ["id"]
    }
                  ]
                },"invitations": {
                  Row: {
                    "created_at": string,"display_name": string,"email": string,"expires_at": string,"id": string,"intended_role": Database["public"]['Enums']["app_role"],"invited_by": string,"job_id": string | null,"redeemed_at": string | null,"redeemed_by": string | null,"revoked_at": string | null,"revoked_by": string | null,"sub_company_id": string | null,"token_hash": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"display_name": string,"email": string,"expires_at": string,"id"?: string,"intended_role": Database["public"]['Enums']["app_role"],"invited_by": string,"job_id"?: string | null,"redeemed_at"?: string | null,"redeemed_by"?: string | null,"revoked_at"?: string | null,"revoked_by"?: string | null,"sub_company_id"?: string | null,"token_hash": string
                  }
                  Update: {
                    "created_at"?: string,"display_name"?: string,"email"?: string,"expires_at"?: string,"id"?: string,"intended_role"?: Database["public"]['Enums']["app_role"],"invited_by"?: string,"job_id"?: string | null,"redeemed_at"?: string | null,"redeemed_by"?: string | null,"revoked_at"?: string | null,"revoked_by"?: string | null,"sub_company_id"?: string | null,"token_hash"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "invitations_job_id_fkey"
      columns: ["job_id"]
isOneToOne: false
      referencedRelation: "jobs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "invitations_sub_company_id_fkey"
      columns: ["sub_company_id"]
isOneToOne: false
      referencedRelation: "sub_companies"
      referencedColumns: ["id"]
    }
                  ]
                },"job_crew_notes": {
                  Row: {
                    "body": string,"job_id": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "body": string,"job_id": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "body"?: string,"job_id"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "job_crew_notes_job_id_fkey"
      columns: ["job_id"]
isOneToOne: true
      referencedRelation: "jobs"
      referencedColumns: ["id"]
    }
                  ]
                },"job_members": {
                  Row: {
                    "added_by": string | null,"created_at": string,"id": string,"job_id": string,"job_role": Database["public"]['Enums']["job_role"],"removed_at": string | null,"removed_by": string | null,"sub_company_id": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "added_by"?: string | null,"created_at"?: string,"id"?: string,"job_id": string,"job_role": Database["public"]['Enums']["job_role"],"removed_at"?: string | null,"removed_by"?: string | null,"sub_company_id"?: string | null,"user_id": string
                  }
                  Update: {
                    "added_by"?: string | null,"created_at"?: string,"id"?: string,"job_id"?: string,"job_role"?: Database["public"]['Enums']["job_role"],"removed_at"?: string | null,"removed_by"?: string | null,"sub_company_id"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "job_members_job_id_fkey"
      columns: ["job_id"]
isOneToOne: false
      referencedRelation: "jobs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "job_members_sub_company_id_fkey"
      columns: ["sub_company_id"]
isOneToOne: false
      referencedRelation: "sub_companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "job_members_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"jobs": {
                  Row: {
                    "created_at": string,"created_by": string | null,"customer_id": string | null,"id": string,"lead_id": string | null,"name": string,"property_id": string | null,"status": string,"updated_at": string,"work_details": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"customer_id"?: string | null,"id"?: string,"lead_id"?: string | null,"name": string,"property_id"?: string | null,"status"?: string,"updated_at"?: string,"work_details"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"customer_id"?: string | null,"id"?: string,"lead_id"?: string | null,"name"?: string,"property_id"?: string | null,"status"?: string,"updated_at"?: string,"work_details"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "jobs_customer_id_fkey"
      columns: ["customer_id"]
isOneToOne: false
      referencedRelation: "customers"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "jobs_lead_id_fkey"
      columns: ["lead_id"]
isOneToOne: false
      referencedRelation: "leads"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "jobs_property_id_fkey"
      columns: ["property_id"]
isOneToOne: false
      referencedRelation: "properties"
      referencedColumns: ["id"]
    }
                  ]
                },"labor_rates": {
                  Row: {
                    "created_at": string,"created_by": string | null,"effective_from": string,"id": string,"rate_cents_per_hour": number,"role": Database["public"]['Enums']["app_role"]
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"effective_from": string,"id"?: string,"rate_cents_per_hour": number,"role": Database["public"]['Enums']["app_role"]
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"effective_from"?: string,"id"?: string,"rate_cents_per_hour"?: number,"role"?: Database["public"]['Enums']["app_role"]
                  }
                  Relationships: [
                    
                  ]
                },"lead_activities": {
                  Row: {
                    "body": string,"created_at": string,"created_by": string | null,"id": string,"kind": string,"lead_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "body": string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"kind": string,"lead_id": string
                  }
                  Update: {
                    "body"?: string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"kind"?: string,"lead_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "lead_activities_lead_id_fkey"
      columns: ["lead_id"]
isOneToOne: false
      referencedRelation: "leads"
      referencedColumns: ["id"]
    }
                  ]
                },"leads": {
                  Row: {
                    "created_at": string,"created_by": string | null,"customer_id": string,"description": string,"id": string,"invite_email": string | null,"invite_held_at": string | null,"lost_at": string | null,"lost_note": string | null,"lost_reason": string | null,"next_step": string | null,"next_step_due": string | null,"overdue_reminded_at": string | null,"owner_id": string,"property_id": string,"referred_by_customer_id": string | null,"source": string,"source_note": string | null,"stage": string,"stage_entered_at": string,"stall_reminded_at": string | null,"updated_at": string,"won_at": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"customer_id": string,"description": string,"id"?: string,"invite_email"?: string | null,"invite_held_at"?: string | null,"lost_at"?: string | null,"lost_note"?: string | null,"lost_reason"?: string | null,"next_step"?: string | null,"next_step_due"?: string | null,"overdue_reminded_at"?: string | null,"owner_id": string,"property_id": string,"referred_by_customer_id"?: string | null,"source": string,"source_note"?: string | null,"stage"?: string,"stage_entered_at"?: string,"stall_reminded_at"?: string | null,"updated_at"?: string,"won_at"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"customer_id"?: string,"description"?: string,"id"?: string,"invite_email"?: string | null,"invite_held_at"?: string | null,"lost_at"?: string | null,"lost_note"?: string | null,"lost_reason"?: string | null,"next_step"?: string | null,"next_step_due"?: string | null,"overdue_reminded_at"?: string | null,"owner_id"?: string,"property_id"?: string,"referred_by_customer_id"?: string | null,"source"?: string,"source_note"?: string | null,"stage"?: string,"stage_entered_at"?: string,"stall_reminded_at"?: string | null,"updated_at"?: string,"won_at"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "leads_customer_id_fkey"
      columns: ["customer_id"]
isOneToOne: false
      referencedRelation: "customers"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "leads_owner_id_fkey"
      columns: ["owner_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "leads_property_id_fkey"
      columns: ["property_id"]
isOneToOne: false
      referencedRelation: "properties"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "leads_referred_by_customer_id_fkey"
      columns: ["referred_by_customer_id"]
isOneToOne: false
      referencedRelation: "customers"
      referencedColumns: ["id"]
    }
                  ]
                },"notification_prefs": {
                  Row: {
                    "email": boolean,"in_app": boolean,"kind": string,"sms": boolean,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "email"?: boolean,"in_app"?: boolean,"kind": string,"sms"?: boolean,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "email"?: boolean,"in_app"?: boolean,"kind"?: string,"sms"?: boolean,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "notification_prefs_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"notifications": {
                  Row: {
                    "body": string | null,"created_at": string,"entity_id": string | null,"entity_type": string | null,"id": string,"kind": string,"link_path": string | null,"read_at": string | null,"recipient_id": string,"title": string
                  }
                  ComputedFields: never
                  Insert: {
                    "body"?: string | null,"created_at"?: string,"entity_id"?: string | null,"entity_type"?: string | null,"id"?: string,"kind": string,"link_path"?: string | null,"read_at"?: string | null,"recipient_id": string,"title": string
                  }
                  Update: {
                    "body"?: string | null,"created_at"?: string,"entity_id"?: string | null,"entity_type"?: string | null,"id"?: string,"kind"?: string,"link_path"?: string | null,"read_at"?: string | null,"recipient_id"?: string,"title"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "notifications_recipient_id_fkey"
      columns: ["recipient_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"outbound_operations": {
                  Row: {
                    "attempts": number,"channel": string,"created_at": string,"id": string,"last_error": string | null,"lease_until": string | null,"next_attempt_at": string,"operation_key": string,"payload": Json | null,"provider_id": string | null,"recipient": string,"sent_at": string | null,"status": string,"template": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "attempts"?: number,"channel": string,"created_at"?: string,"id"?: string,"last_error"?: string | null,"lease_until"?: string | null,"next_attempt_at"?: string,"operation_key": string,"payload"?: Json | null,"provider_id"?: string | null,"recipient": string,"sent_at"?: string | null,"status"?: string,"template": string,"updated_at"?: string
                  }
                  Update: {
                    "attempts"?: number,"channel"?: string,"created_at"?: string,"id"?: string,"last_error"?: string | null,"lease_until"?: string | null,"next_attempt_at"?: string,"operation_key"?: string,"payload"?: Json | null,"provider_id"?: string | null,"recipient"?: string,"sent_at"?: string | null,"status"?: string,"template"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"profile_contacts": {
                  Row: {
                    "email": string,"phone": string | null,"profile_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "email": string,"phone"?: string | null,"profile_id": string,"updated_at"?: string
                  }
                  Update: {
                    "email"?: string,"phone"?: string | null,"profile_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "profile_contacts_profile_id_fkey"
      columns: ["profile_id"]
isOneToOne: true
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"profiles": {
                  Row: {
                    "created_at": string,"created_by": string | null,"display_name": string,"id": string,"role": Database["public"]['Enums']["app_role"],"status": Database["public"]['Enums']["user_status"],"sub_company_id": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"display_name": string,"id": string,"role": Database["public"]['Enums']["app_role"],"status"?: Database["public"]['Enums']["user_status"],"sub_company_id"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"display_name"?: string,"id"?: string,"role"?: Database["public"]['Enums']["app_role"],"status"?: Database["public"]['Enums']["user_status"],"sub_company_id"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "profiles_sub_company_id_fkey"
      columns: ["sub_company_id"]
isOneToOne: false
      referencedRelation: "sub_companies"
      referencedColumns: ["id"]
    }
                  ]
                },"properties": {
                  Row: {
                    "address_key": string,"address_line1": string | null,"address_line2": string | null,"city": string | null,"created_at": string,"created_by": string | null,"customer_id": string | null,"id": string,"notes": string | null,"postal_code": string | null,"region": string | null,"site_lat": number | null,"site_lng": number | null,"site_pin_source": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "address_key"?: never,"address_line1"?: string | null,"address_line2"?: string | null,"city"?: string | null,"created_at"?: string,"created_by"?: string | null,"customer_id"?: string | null,"id"?: string,"notes"?: string | null,"postal_code"?: string | null,"region"?: string | null,"site_lat"?: number | null,"site_lng"?: number | null,"site_pin_source"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "address_key"?: never,"address_line1"?: string | null,"address_line2"?: string | null,"city"?: string | null,"created_at"?: string,"created_by"?: string | null,"customer_id"?: string | null,"id"?: string,"notes"?: string | null,"postal_code"?: string | null,"region"?: string | null,"site_lat"?: number | null,"site_lng"?: number | null,"site_pin_source"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "properties_customer_id_fkey"
      columns: ["customer_id"]
isOneToOne: false
      referencedRelation: "customers"
      referencedColumns: ["id"]
    }
                  ]
                },"site_visits": {
                  Row: {
                    "created_at": string,"created_by": string | null,"duration_minutes": number,"id": string,"lead_id": string,"notes": string | null,"starts_at": string,"status": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"duration_minutes"?: number,"id"?: string,"lead_id": string,"notes"?: string | null,"starts_at": string,"status"?: string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"duration_minutes"?: number,"id"?: string,"lead_id"?: string,"notes"?: string | null,"starts_at"?: string,"status"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "site_visits_lead_id_fkey"
      columns: ["lead_id"]
isOneToOne: false
      referencedRelation: "leads"
      referencedColumns: ["id"]
    }
                  ]
                },"sub_companies": {
                  Row: {
                    "address_line1": string | null,"address_line2": string | null,"city": string | null,"contact_name": string | null,"created_at": string,"created_by": string | null,"email": string | null,"id": string,"name": string,"phone": string | null,"postal_code": string | null,"region": string | null,"status": string,"trade": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "address_line1"?: string | null,"address_line2"?: string | null,"city"?: string | null,"contact_name"?: string | null,"created_at"?: string,"created_by"?: string | null,"email"?: string | null,"id"?: string,"name": string,"phone"?: string | null,"postal_code"?: string | null,"region"?: string | null,"status"?: string,"trade"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "address_line1"?: string | null,"address_line2"?: string | null,"city"?: string | null,"contact_name"?: string | null,"created_at"?: string,"created_by"?: string | null,"email"?: string | null,"id"?: string,"name"?: string,"phone"?: string | null,"postal_code"?: string | null,"region"?: string | null,"status"?: string,"trade"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"sub_company_notes": {
                  Row: {
                    "body": string,"sub_company_id": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "body": string,"sub_company_id": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "body"?: string,"sub_company_id"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "sub_company_notes_sub_company_id_fkey"
      columns: ["sub_company_id"]
isOneToOne: true
      referencedRelation: "sub_companies"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Views: {
            "company_public": {
                  Row: {
                    "address_line1": string | null,"address_line2": string | null,"brand_primary": string,"brand_secondary": string,"city": string | null,"dba": string | null,"email": string | null,"icon_path": string | null,"legal_name": string,"logo_dark_path": string | null,"logo_file_id": string | null,"logo_path": string | null,"phone": string | null,"postal_code": string | null,"region": string | null,"sign_in_image_path": string | null,"timezone": string,"trades": (string)[]
                  }
                  ComputedFields: never
                  Insert: {
                           "address_line1"?: string | null,"address_line2"?: string | null,"brand_primary"?: string | null,"brand_secondary"?: string | null,"city"?: string | null,"dba"?: string | null,"email"?: string | null,"icon_path"?: never,"legal_name"?: string | null,"logo_dark_path"?: never,"logo_file_id"?: string | null,"logo_path"?: never,"phone"?: string | null,"postal_code"?: string | null,"region"?: string | null,"sign_in_image_path"?: never,"timezone"?: string | null,"trades"?: (string)[] | null
                         }
                        Update: {
                           "address_line1"?: string | null,"address_line2"?: string | null,"brand_primary"?: string | null,"brand_secondary"?: string | null,"city"?: string | null,"dba"?: string | null,"email"?: string | null,"icon_path"?: never,"legal_name"?: string | null,"logo_dark_path"?: never,"logo_file_id"?: string | null,"logo_path"?: never,"phone"?: string | null,"postal_code"?: string | null,"region"?: string | null,"sign_in_image_path"?: never,"timezone"?: string | null,"trades"?: (string)[] | null
                         }
                        Relationships: [
                    {
      foreignKeyName: "company_settings_logo_file_fk"
      columns: ["logo_file_id"]
isOneToOne: false
      referencedRelation: "files"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Functions: {
            "add_job_member":
{ Args: { "p_job": string,"p_user": string }; Returns: undefined
                           },
"add_lead_note":
{ Args: { "p_body": string,"p_kind": string,"p_lead": string }; Returns: string
                           },
"address_key":
{ Args: { "p_city": string,"p_line1": string,"p_postal": string,"p_region": string }; Returns: string
                           },
"address_part":
{ Args: { "p_value": string }; Returns: string
                           },
"app_role":
{ Args: Record<PropertyKey, never>; Returns: Database["public"]['Enums']["app_role"]
                           },
"archive_customer":
{ Args: { "p_customer": string }; Returns: undefined
                           },
"book_site_visit":
{ Args: { "p_duration"?: number,"p_lead": string,"p_notes"?: string,"p_starts_at": string }; Returns: string
                           },
"can_create_file":
{ Args: { "p_audience": Database["public"]['Enums']["file_audience"],"p_bucket": string,"p_job": string }; Returns: boolean
                           },
"can_discard_file":
{ Args: { "p_file": string }; Returns: boolean
                           },
"can_discard_object":
{ Args: { "p_bucket": string,"p_name": string }; Returns: boolean
                           },
"can_read_file":
{ Args: { "p_file": string }; Returns: boolean
                           },
"can_read_object":
{ Args: { "p_bucket": string,"p_name": string }; Returns: boolean
                           },
"can_write_object":
{ Args: { "p_bucket": string,"p_name": string }; Returns: boolean
                           },
"claim_outbound":
{ Args: { "p_key_prefix"?: string,"p_lease_seconds": number,"p_limit": number }; Returns: {
              "attempts": number,
"channel": string,
"created_at": string,
"id": string,
"last_error": string | null,
"lease_until": string | null,
"next_attempt_at": string,
"operation_key": string,
"payload": Json | null,
"provider_id": string | null,
"recipient": string,
"sent_at": string | null,
"status": string,
"template": string,
"updated_at": string
            }[]
                          SetofOptions: {
        from: "*"
        to: "outbound_operations"
        isOneToOne: false
        isSetofReturn: true
      } },
"company_local_label":
{ Args: { "p_at": string }; Returns: string
                           },
"company_today":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"create_invitation":
{ Args: { "p_display_name": string,"p_email": string,"p_expires_at": string,"p_job"?: string,"p_role": Database["public"]['Enums']["app_role"],"p_sub_company"?: string,"p_token_hash": string }; Returns: string
                           },
"create_invitation_with_email":
{ Args: { "p_display_name": string,"p_email": string,"p_expires_at": string,"p_job"?: string,"p_role": Database["public"]['Enums']["app_role"],"p_sub_company"?: string,"p_token": string }; Returns: string
                           },
"create_job":
{ Args: { "p_crew_notes"?: string,"p_name": string,"p_site": Json,"p_status": string,"p_work_details"?: string }; Returns: string
                           },
"create_lead":
{ Args: { "p_address"?: Json,"p_customer"?: string,"p_customer_name"?: string,"p_description": string,"p_email"?: string,"p_next_step": string,"p_next_step_due": string,"p_owner": string,"p_phone"?: string,"p_property"?: string,"p_referred_by"?: string,"p_source": string,"p_source_note"?: string }; Returns: string
                           },
"current_sub_company":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"delete_customer":
{ Args: { "p_confirm_name": string,"p_customer": string }; Returns: (string)[]
                           },
"delete_job":
{ Args: { "p_job": string }; Returns: undefined
                           },
"file_id_from_object_name":
{ Args: { "p_name": string }; Returns: string
                           },
"hand_over_leads":
{ Args: { "p_from": string }; Returns: undefined
                           },
"home_path_for":
{ Args: { "p_user": string }; Returns: string
                           },
"homeowner_message_still_due":
{ Args: { "p_key": string }; Returns: boolean
                           },
"is_job_member":
{ Args: { "p_job": string }; Returns: boolean
                           },
"is_job_worker":
{ Args: { "p_job": string }; Returns: boolean
                           },
"is_org_staff":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"is_staff":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"job_contacts":
{ Args: { "p_job": string }; Returns: {
              "display_name": string,"job_role": Database["public"]['Enums']["job_role"],"phone": string,"user_id": string
            }[]
                           },
"job_status_counts":
{ Args: Record<PropertyKey, never>; Returns: {
              "count": number,"status": string
            }[]
                           },
"lead_display_name":
{ Args: { "p_lead": string }; Returns: string
                           },
"lead_stage_label":
{ Args: { "p_stage": string }; Returns: string
                           },
"lock_active_owners":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"lock_open_lead":
{ Args: { "p_lead": string }; Returns: {
              "created_at": string,
"created_by": string | null,
"customer_id": string,
"description": string,
"id": string,
"invite_email": string | null,
"invite_held_at": string | null,
"lost_at": string | null,
"lost_note": string | null,
"lost_reason": string | null,
"next_step": string | null,
"next_step_due": string | null,
"overdue_reminded_at": string | null,
"owner_id": string,
"property_id": string,
"referred_by_customer_id": string | null,
"source": string,
"source_note": string | null,
"stage": string,
"stage_entered_at": string,
"stall_reminded_at": string | null,
"updated_at": string,
"won_at": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "leads"
        isOneToOne: true
        isSetofReturn: false
      } },
"log_lead":
{ Args: { "p_body": string,"p_kind": string,"p_lead": string }; Returns: undefined
                           },
"lose_lead":
{ Args: { "p_lead": string,"p_note"?: string,"p_reason": string }; Returns: undefined
                           },
"lost_reason_label":
{ Args: { "p_reason": string }; Returns: string
                           },
"my_account":
{ Args: Record<PropertyKey, never>; Returns: {
              "display_name": string,"id": string,"role": Database["public"]['Enums']["app_role"],"status": Database["public"]['Enums']["user_status"],"sub_company_id": string,"sub_company_removed": boolean
            }[]
                           },
"my_notification_prefs":
{ Args: { "p_kinds": (string)[] }; Returns: {
              "email": boolean,"in_app": boolean,"kind": string
            }[]
                           },
"my_unread_flags":
{ Args: Record<PropertyKey, never>; Returns: {
              "any_unread": boolean,"lead_unread": boolean
            }[]
                           },
"notification_channel_enabled":
{ Args: { "p_channel": string,"p_kind": string,"p_user": string }; Returns: boolean
                           },
"notification_title":
{ Args: { "p_name": string,"p_prefix": string }; Returns: string
                           },
"notify":
{ Args: { "p_body": string,"p_entity_id": string,"p_entity_type": string,"p_kind": string,"p_link": string,"p_recipient": string,"p_title": string }; Returns: string
                           },
"notify_org_staff":
{ Args: { "p_entity_id": string,"p_entity_type": string,"p_kind": string,"p_link": string,"p_title": string }; Returns: undefined
                           },
"public_site_path":
{ Args: { "p_file": string }; Returns: string
                           },
"queue_homeowner_message":
{ Args: { "p_extra": Json,"p_key": string,"p_lead": string,"p_template": string }; Returns: number
                           },
"queue_visit_confirmation":
{ Args: { "p_visit": string }; Returns: undefined
                           },
"raise_lead_reminders":
{ Args: { "p_now"?: string }; Returns: number
                           },
"redeem_invitation":
{ Args: { "p_token_hash": string }; Returns: string
                           },
"release_held_invite":
{ Args: { "p_lead": string,"p_token": string }; Returns: string
                           },
"remove_job_member":
{ Args: { "p_job": string,"p_user": string }; Returns: undefined
                           },
"reopen_lead":
{ Args: { "p_lead": string,"p_next_step": string,"p_next_step_due": string }; Returns: undefined
                           },
"require_lead_owner_candidate":
{ Args: { "p_owner": string }; Returns: undefined
                           },
"require_org_staff":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"restore_customer":
{ Args: { "p_customer": string }; Returns: undefined
                           },
"revoke_invitation":
{ Args: { "p_id": string }; Returns: undefined
                           },
"save_job":
{ Args: { "p_crew_notes"?: string,"p_job": string,"p_name": string,"p_site": Json,"p_status": string,"p_work_details"?: string }; Returns: string
                           },
"save_trade_partner":
{ Args: { "p_company"?: string,"p_details"?: Json,"p_name"?: string,"p_notes"?: string,"p_trade"?: string }; Returns: string
                           },
"session_method_permitted":
{ Args: { "p_role": Database["public"]['Enums']["app_role"] }; Returns: boolean
                           },
"set_job_crew_notes":
{ Args: { "p_job": string,"p_notes": string }; Returns: undefined
                           },
"set_lead_next_step":
{ Args: { "p_due": string,"p_lead": string,"p_step": string }; Returns: undefined
                           },
"set_lead_owner":
{ Args: { "p_lead": string,"p_owner": string }; Returns: undefined
                           },
"set_lead_stage":
{ Args: { "p_lead": string,"p_stage": string }; Returns: undefined
                           },
"set_user_role":
{ Args: { "p_role": Database["public"]['Enums']["app_role"],"p_user": string }; Returns: undefined
                           },
"set_user_status":
{ Args: { "p_status": Database["public"]['Enums']["user_status"],"p_user": string }; Returns: undefined
                           },
"shares_job_with":
{ Args: { "p_user": string }; Returns: boolean
                           },
"trim_whitespace":
{ Args: { "p": string }; Returns: string
                           },
"update_site_visit":
{ Args: { "p_notes"?: string,"p_starts_at"?: string,"p_status": string,"p_visit": string }; Returns: undefined
                           },
"visit_message_details":
{ Args: { "p_visit": string }; Returns: Json
                           },
"win_lead":
{ Args: { "p_invite_email"?: string,"p_invite_token"?: string,"p_job_name": string,"p_lead": string }; Returns: string
                           }
          }
          Enums: {
            "app_role": "owner"|"office"|"crew_lead"|"crew"|"sub"|"homeowner","document_kind": "contract"|"estimate"|"change_order"|"invoice"|"bid","file_audience": "staff"|"job_team"|"job_shared_homeowner"|"named_users"|"office","job_role": "crew_lead"|"crew"|"sub"|"homeowner","user_status": "active"|"disabled"
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "public": {
          Enums: {
            "app_role": ["owner", "office", "crew_lead", "crew", "sub", "homeowner"],"document_kind": ["contract", "estimate", "change_order", "invoice", "bid"],"file_audience": ["staff", "job_team", "job_shared_homeowner", "named_users", "office"],"job_role": ["crew_lead", "crew", "sub", "homeowner"],"user_status": ["active", "disabled"]
          }
        }
} as const
