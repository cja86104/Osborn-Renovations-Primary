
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
                    "audience": Database["public"]['Enums']["file_audience"],"bucket": string,"byte_size": number,"created_at": string,"derivative_of": string | null,"document_kind": Database["public"]['Enums']["document_kind"] | null,"height": number | null,"id": string,"job_id": string | null,"mime_type": string,"original_name": string | null,"path": string,"sha256": string,"status": string,"uploaded_by": string | null,"variant": string,"width": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "audience": Database["public"]['Enums']["file_audience"],"bucket": string,"byte_size": number,"created_at"?: string,"derivative_of"?: string | null,"document_kind"?: Database["public"]['Enums']["document_kind"] | null,"height"?: number | null,"id"?: string,"job_id"?: string | null,"mime_type": string,"original_name"?: string | null,"path": string,"sha256": string,"status"?: string,"uploaded_by"?: string | null,"variant"?: string,"width"?: number | null
                  }
                  Update: {
                    "audience"?: Database["public"]['Enums']["file_audience"],"bucket"?: string,"byte_size"?: number,"created_at"?: string,"derivative_of"?: string | null,"document_kind"?: Database["public"]['Enums']["document_kind"] | null,"height"?: number | null,"id"?: string,"job_id"?: string | null,"mime_type"?: string,"original_name"?: string | null,"path"?: string,"sha256"?: string,"status"?: string,"uploaded_by"?: string | null,"variant"?: string,"width"?: number | null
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
                    "address_line1": string | null,"address_line2": string | null,"city": string | null,"created_at": string,"created_by": string | null,"id": string,"name": string,"postal_code": string | null,"region": string | null,"site_lat": number | null,"site_lng": number | null,"site_pin_source": string | null,"status": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "address_line1"?: string | null,"address_line2"?: string | null,"city"?: string | null,"created_at"?: string,"created_by"?: string | null,"id"?: string,"name": string,"postal_code"?: string | null,"region"?: string | null,"site_lat"?: number | null,"site_lng"?: number | null,"site_pin_source"?: string | null,"status"?: string,"updated_at"?: string
                  }
                  Update: {
                    "address_line1"?: string | null,"address_line2"?: string | null,"city"?: string | null,"created_at"?: string,"created_by"?: string | null,"id"?: string,"name"?: string,"postal_code"?: string | null,"region"?: string | null,"site_lat"?: number | null,"site_lng"?: number | null,"site_pin_source"?: string | null,"status"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    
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
                },"sub_companies": {
                  Row: {
                    "created_at": string,"created_by": string | null,"id": string,"name": string,"status": string,"trade": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"name": string,"status"?: string,"trade"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"name"?: string,"status"?: string,"trade"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    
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
"app_role":
{ Args: Record<PropertyKey, never>; Returns: Database["public"]['Enums']["app_role"]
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
"company_today":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"create_invitation":
{ Args: { "p_display_name": string,"p_email": string,"p_expires_at": string,"p_job"?: string,"p_role": Database["public"]['Enums']["app_role"],"p_sub_company"?: string,"p_token_hash": string }; Returns: string
                           },
"create_invitation_with_email":
{ Args: { "p_display_name": string,"p_email": string,"p_expires_at": string,"p_job"?: string,"p_role": Database["public"]['Enums']["app_role"],"p_sub_company"?: string,"p_token": string }; Returns: string
                           },
"current_sub_company":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"delete_job":
{ Args: { "p_job": string }; Returns: undefined
                           },
"file_id_from_object_name":
{ Args: { "p_name": string }; Returns: string
                           },
"home_path_for":
{ Args: { "p_user": string }; Returns: string
                           },
"is_job_member":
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
"lock_active_owners":
{ Args: Record<PropertyKey, never>; Returns: undefined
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
"redeem_invitation":
{ Args: { "p_token_hash": string }; Returns: string
                           },
"remove_job_member":
{ Args: { "p_job": string,"p_user": string }; Returns: undefined
                           },
"revoke_invitation":
{ Args: { "p_id": string }; Returns: undefined
                           },
"session_method_permitted":
{ Args: { "p_role": Database["public"]['Enums']["app_role"] }; Returns: boolean
                           },
"set_user_role":
{ Args: { "p_role": Database["public"]['Enums']["app_role"],"p_user": string }; Returns: undefined
                           },
"set_user_status":
{ Args: { "p_status": Database["public"]['Enums']["user_status"],"p_user": string }; Returns: undefined
                           },
"shares_job_with":
{ Args: { "p_user": string }; Returns: boolean
                           }
          }
          Enums: {
            "app_role": "owner"|"office"|"crew_lead"|"crew"|"sub"|"homeowner","document_kind": "contract"|"estimate"|"change_order"|"invoice"|"bid","file_audience": "staff"|"job_team"|"job_shared_homeowner"|"named_users","job_role": "crew_lead"|"crew"|"sub"|"homeowner","user_status": "active"|"disabled"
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
            "app_role": ["owner", "office", "crew_lead", "crew", "sub", "homeowner"],"document_kind": ["contract", "estimate", "change_order", "invoice", "bid"],"file_audience": ["staff", "job_team", "job_shared_homeowner", "named_users"],"job_role": ["crew_lead", "crew", "sub", "homeowner"],"user_status": ["active", "disabled"]
          }
        }
} as const
