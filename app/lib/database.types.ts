
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "public": {
          Tables: {
            "assemblies": {
                  Row: {
                    "archived_at": string | null,"created_at": string,"created_by": string | null,"description": string | null,"id": string,"name": string,"trade": string | null,"unit": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "archived_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"description"?: string | null,"id"?: string,"name": string,"trade"?: string | null,"unit": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "archived_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"description"?: string | null,"id"?: string,"name"?: string,"trade"?: string | null,"unit"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"assembly_items": {
                  Row: {
                    "assembly_id": string,"cost_item_id": string,"qty_per_unit_milli": number,"sort": number
                  }
                  ComputedFields: never
                  Insert: {
                    "assembly_id": string,"cost_item_id": string,"qty_per_unit_milli": number,"sort": number
                  }
                  Update: {
                    "assembly_id"?: string,"cost_item_id"?: string,"qty_per_unit_milli"?: number,"sort"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "assembly_items_assembly_id_fkey"
      columns: ["assembly_id"]
isOneToOne: false
      referencedRelation: "assemblies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "assembly_items_cost_item_id_fkey"
      columns: ["cost_item_id"]
isOneToOne: false
      referencedRelation: "cost_items"
      referencedColumns: ["id"]
    }
                  ]
                },"audit_field_policy": {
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
                    "homeowner_messages_enabled": boolean,"id": boolean,"proposal_expiry_days": number,"proposal_nudge_days": number,"proposal_price_view": string,"updated_at": string,"updated_by": string | null,"wait_contacted": number,"wait_estimating": number,"wait_new": number,"wait_proposal_sent": number,"wait_site_visit": number
                  }
                  ComputedFields: never
                  Insert: {
                    "homeowner_messages_enabled"?: boolean,"id"?: boolean,"proposal_expiry_days"?: number,"proposal_nudge_days"?: number,"proposal_price_view"?: string,"updated_at"?: string,"updated_by"?: string | null,"wait_contacted"?: number,"wait_estimating"?: number,"wait_new"?: number,"wait_proposal_sent"?: number,"wait_site_visit"?: number
                  }
                  Update: {
                    "homeowner_messages_enabled"?: boolean,"id"?: boolean,"proposal_expiry_days"?: number,"proposal_nudge_days"?: number,"proposal_price_view"?: string,"updated_at"?: string,"updated_by"?: string | null,"wait_contacted"?: number,"wait_estimating"?: number,"wait_new"?: number,"wait_proposal_sent"?: number,"wait_site_visit"?: number
                  }
                  Relationships: [
                    
                  ]
                },"company_payment_settings": {
                  Row: {
                    "card_limit_cents": number | null,"id": boolean,"send_automatically": boolean,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "card_limit_cents"?: number | null,"id"?: boolean,"send_automatically"?: boolean,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "card_limit_cents"?: number | null,"id"?: boolean,"send_automatically"?: boolean,"updated_at"?: string,"updated_by"?: string | null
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
                },"contract_payment_items": {
                  Row: {
                    "amount_cents": number,"due_kind": string,"due_on": string | null,"name": string,"revision_id": string,"sort": number,"stage": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "amount_cents": number,"due_kind": string,"due_on"?: string | null,"name": string,"revision_id": string,"sort": number,"stage"?: string | null
                  }
                  Update: {
                    "amount_cents"?: number,"due_kind"?: string,"due_on"?: string | null,"name"?: string,"revision_id"?: string,"sort"?: number,"stage"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "contract_payment_items_revision_id_fkey"
      columns: ["revision_id"]
isOneToOne: false
      referencedRelation: "contract_revisions"
      referencedColumns: ["id"]
    }
                  ]
                },"contract_revisions": {
                  Row: {
                    "contract_id": string,"created_at": string,"document": NonNullable<Json>,"executed_at": string | null,"executed_pdf_file_id": string | null,"executed_sha256": string | null,"finish_on": string | null,"id": string,"in_person_at": string | null,"in_person_by": string | null,"include_insurance": boolean,"number": number,"picks": NonNullable<Json>,"price_view": string,"proposal_id": string | null,"section_prices": NonNullable<Json>,"sent_at": string | null,"sent_by": string | null,"sent_pdf_file_id": string | null,"sent_sha256": string | null,"signers": NonNullable<Json>,"source_kind": string,"start_on": string | null,"status": string,"template_version_id": string,"total_cents": number,"version_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "contract_id": string,"created_at"?: string,"document": NonNullable<Json>,"executed_at"?: string | null,"executed_pdf_file_id"?: string | null,"executed_sha256"?: string | null,"finish_on"?: string | null,"id"?: string,"in_person_at"?: string | null,"in_person_by"?: string | null,"include_insurance": boolean,"number": number,"picks": NonNullable<Json>,"price_view": string,"proposal_id"?: string | null,"section_prices": NonNullable<Json>,"sent_at"?: string | null,"sent_by"?: string | null,"sent_pdf_file_id"?: string | null,"sent_sha256"?: string | null,"signers": NonNullable<Json>,"source_kind": string,"start_on"?: string | null,"status"?: string,"template_version_id": string,"total_cents": number,"version_id": string
                  }
                  Update: {
                    "contract_id"?: string,"created_at"?: string,"document"?: NonNullable<Json>,"executed_at"?: string | null,"executed_pdf_file_id"?: string | null,"executed_sha256"?: string | null,"finish_on"?: string | null,"id"?: string,"in_person_at"?: string | null,"in_person_by"?: string | null,"include_insurance"?: boolean,"number"?: number,"picks"?: NonNullable<Json>,"price_view"?: string,"proposal_id"?: string | null,"section_prices"?: NonNullable<Json>,"sent_at"?: string | null,"sent_by"?: string | null,"sent_pdf_file_id"?: string | null,"sent_sha256"?: string | null,"signers"?: NonNullable<Json>,"source_kind"?: string,"start_on"?: string | null,"status"?: string,"template_version_id"?: string,"total_cents"?: number,"version_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "contract_revisions_contract_id_fkey"
      columns: ["contract_id"]
isOneToOne: false
      referencedRelation: "contracts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "contract_revisions_executed_pdf_file_id_fkey"
      columns: ["executed_pdf_file_id"]
isOneToOne: false
      referencedRelation: "files"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "contract_revisions_proposal_id_fkey"
      columns: ["proposal_id"]
isOneToOne: false
      referencedRelation: "proposals"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "contract_revisions_sent_pdf_file_id_fkey"
      columns: ["sent_pdf_file_id"]
isOneToOne: false
      referencedRelation: "files"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "contract_revisions_template_version_id_fkey"
      columns: ["template_version_id"]
isOneToOne: false
      referencedRelation: "contract_template_versions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "contract_revisions_version_id_fkey"
      columns: ["version_id"]
isOneToOne: false
      referencedRelation: "estimate_versions"
      referencedColumns: ["id"]
    }
                  ]
                },"contract_template_versions": {
                  Row: {
                    "id": string,"number": number,"saved_at": string,"saved_by": string | null,"sections": NonNullable<Json>
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: string,"number": number,"saved_at"?: string,"saved_by"?: string | null,"sections": NonNullable<Json>
                  }
                  Update: {
                    "id"?: string,"number"?: number,"saved_at"?: string,"saved_by"?: string | null,"sections"?: NonNullable<Json>
                  }
                  Relationships: [
                    
                  ]
                },"contracts": {
                  Row: {
                    "cancel_agreed_by": string | null,"cancel_reason": string | null,"cancel_settlement": string | null,"cancelled_at": string | null,"cancelled_by": string | null,"created_at": string,"created_by": string | null,"current_revision_id": string | null,"draft": NonNullable<Json>,"draft_saved_at": string | null,"draft_saved_by": string | null,"email_held_at": string | null,"email_queued_at": string | null,"executed_at": string | null,"id": string,"job_id": string,"status": string,"withdrawn_at": string | null,"withdrawn_by": string | null,"withdrawn_reason": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "cancel_agreed_by"?: string | null,"cancel_reason"?: string | null,"cancel_settlement"?: string | null,"cancelled_at"?: string | null,"cancelled_by"?: string | null,"created_at"?: string,"created_by"?: string | null,"current_revision_id"?: string | null,"draft"?: NonNullable<Json>,"draft_saved_at"?: string | null,"draft_saved_by"?: string | null,"email_held_at"?: string | null,"email_queued_at"?: string | null,"executed_at"?: string | null,"id"?: string,"job_id": string,"status"?: string,"withdrawn_at"?: string | null,"withdrawn_by"?: string | null,"withdrawn_reason"?: string | null
                  }
                  Update: {
                    "cancel_agreed_by"?: string | null,"cancel_reason"?: string | null,"cancel_settlement"?: string | null,"cancelled_at"?: string | null,"cancelled_by"?: string | null,"created_at"?: string,"created_by"?: string | null,"current_revision_id"?: string | null,"draft"?: NonNullable<Json>,"draft_saved_at"?: string | null,"draft_saved_by"?: string | null,"email_held_at"?: string | null,"email_queued_at"?: string | null,"executed_at"?: string | null,"id"?: string,"job_id"?: string,"status"?: string,"withdrawn_at"?: string | null,"withdrawn_by"?: string | null,"withdrawn_reason"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "contracts_current_revision_fk"
      columns: ["current_revision_id"]
isOneToOne: false
      referencedRelation: "contract_revisions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "contracts_job_id_fkey"
      columns: ["job_id"]
isOneToOne: true
      referencedRelation: "jobs"
      referencedColumns: ["id"]
    }
                  ]
                },"conversation_members": {
                  Row: {
                    "added_at": string,"added_by": string | null,"conversation_id": string,"id": string,"removed_at": string | null,"removed_by": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "added_at"?: string,"added_by"?: string | null,"conversation_id": string,"id"?: string,"removed_at"?: string | null,"removed_by"?: string | null,"user_id": string
                  }
                  Update: {
                    "added_at"?: string,"added_by"?: string | null,"conversation_id"?: string,"id"?: string,"removed_at"?: string | null,"removed_by"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "conversation_members_conversation_id_fkey"
      columns: ["conversation_id"]
isOneToOne: false
      referencedRelation: "conversations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "conversation_members_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"conversation_reads": {
                  Row: {
                    "conversation_id": string,"read_seq": number,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "conversation_id": string,"read_seq"?: number,"user_id": string
                  }
                  Update: {
                    "conversation_id"?: string,"read_seq"?: number,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "conversation_reads_conversation_id_fkey"
      columns: ["conversation_id"]
isOneToOne: false
      referencedRelation: "conversations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "conversation_reads_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"conversations": {
                  Row: {
                    "cleared_seq": number,"closed_at": string | null,"closed_by": string | null,"considered_seq": number,"created_at": string,"created_by": string | null,"id": string,"job_id": string | null,"kind": string,"last_seq": number,"name": string | null,"person_id": string | null,"sub_company_id": string | null,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "cleared_seq"?: number,"closed_at"?: string | null,"closed_by"?: string | null,"considered_seq"?: number,"created_at"?: string,"created_by"?: string | null,"id"?: string,"job_id"?: string | null,"kind": string,"last_seq"?: number,"name"?: string | null,"person_id"?: string | null,"sub_company_id"?: string | null,"version"?: number
                  }
                  Update: {
                    "cleared_seq"?: number,"closed_at"?: string | null,"closed_by"?: string | null,"considered_seq"?: number,"created_at"?: string,"created_by"?: string | null,"id"?: string,"job_id"?: string | null,"kind"?: string,"last_seq"?: number,"name"?: string | null,"person_id"?: string | null,"sub_company_id"?: string | null,"version"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "conversations_job_id_fkey"
      columns: ["job_id"]
isOneToOne: false
      referencedRelation: "jobs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "conversations_person_id_fkey"
      columns: ["person_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "conversations_sub_company_id_fkey"
      columns: ["sub_company_id"]
isOneToOne: false
      referencedRelation: "sub_companies"
      referencedColumns: ["id"]
    }
                  ]
                },"cost_codes": {
                  Row: {
                    "archived_at": string | null,"code": string,"created_at": string,"created_by": string | null,"description": string | null,"id": string,"name": string
                  }
                  ComputedFields: never
                  Insert: {
                    "archived_at"?: string | null,"code": string,"created_at"?: string,"created_by"?: string | null,"description"?: string | null,"id"?: string,"name": string
                  }
                  Update: {
                    "archived_at"?: string | null,"code"?: string,"created_at"?: string,"created_by"?: string | null,"description"?: string | null,"id"?: string,"name"?: string
                  }
                  Relationships: [
                    
                  ]
                },"cost_items": {
                  Row: {
                    "archived_at": string | null,"cost_code_id": string,"created_at": string,"created_by": string | null,"description": string | null,"id": string,"kind": string,"labor_role": Database["public"]['Enums']["app_role"] | null,"markup_bps": number | null,"name": string,"trade": string | null,"unit": string,"unit_cost_cents": number,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "archived_at"?: string | null,"cost_code_id": string,"created_at"?: string,"created_by"?: string | null,"description"?: string | null,"id"?: string,"kind": string,"labor_role"?: Database["public"]['Enums']["app_role"] | null,"markup_bps"?: number | null,"name": string,"trade"?: string | null,"unit": string,"unit_cost_cents": number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "archived_at"?: string | null,"cost_code_id"?: string,"created_at"?: string,"created_by"?: string | null,"description"?: string | null,"id"?: string,"kind"?: string,"labor_role"?: Database["public"]['Enums']["app_role"] | null,"markup_bps"?: number | null,"name"?: string,"trade"?: string | null,"unit"?: string,"unit_cost_cents"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "cost_items_cost_code_id_fkey"
      columns: ["cost_code_id"]
isOneToOne: false
      referencedRelation: "cost_codes"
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
                },"document_deliveries": {
                  Row: {
                    "attempts": number,"channel": string,"created_at": string,"document_id": string,"document_kind": string,"file_id": string | null,"file_sha256": string,"id": string,"last_error": string | null,"recipient_email": string,"status": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "attempts"?: number,"channel": string,"created_at"?: string,"document_id": string,"document_kind": string,"file_id"?: string | null,"file_sha256": string,"id"?: string,"last_error"?: string | null,"recipient_email": string,"status"?: string,"updated_at"?: string
                  }
                  Update: {
                    "attempts"?: number,"channel"?: string,"created_at"?: string,"document_id"?: string,"document_kind"?: string,"file_id"?: string | null,"file_sha256"?: string,"id"?: string,"last_error"?: string | null,"recipient_email"?: string,"status"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "document_deliveries_file_id_fkey"
      columns: ["file_id"]
isOneToOne: false
      referencedRelation: "files"
      referencedColumns: ["id"]
    }
                  ]
                },"estimate_lines": {
                  Row: {
                    "archived_source": boolean,"assembly_group": string | null,"cost_code_id": string | null,"description": string,"id": string,"item_kind": string | null,"kind": string,"markup_bps": number,"option_id": string,"qty_milli": number,"sort": number,"source_assembly_id": string | null,"source_item_id": string | null,"special_order": boolean,"special_order_note": string | null,"unit": string,"unit_cost_cents": number
                  }
                  ComputedFields: never
                  Insert: {
                    "archived_source"?: boolean,"assembly_group"?: string | null,"cost_code_id"?: string | null,"description": string,"id"?: string,"item_kind"?: string | null,"kind": string,"markup_bps": number,"option_id": string,"qty_milli": number,"sort": number,"source_assembly_id"?: string | null,"source_item_id"?: string | null,"special_order"?: boolean,"special_order_note"?: string | null,"unit": string,"unit_cost_cents": number
                  }
                  Update: {
                    "archived_source"?: boolean,"assembly_group"?: string | null,"cost_code_id"?: string | null,"description"?: string,"id"?: string,"item_kind"?: string | null,"kind"?: string,"markup_bps"?: number,"option_id"?: string,"qty_milli"?: number,"sort"?: number,"source_assembly_id"?: string | null,"source_item_id"?: string | null,"special_order"?: boolean,"special_order_note"?: string | null,"unit"?: string,"unit_cost_cents"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "estimate_lines_cost_code_id_fkey"
      columns: ["cost_code_id"]
isOneToOne: false
      referencedRelation: "cost_codes"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "estimate_lines_option_id_fkey"
      columns: ["option_id"]
isOneToOne: false
      referencedRelation: "estimate_options"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "estimate_lines_source_assembly_id_fkey"
      columns: ["source_assembly_id"]
isOneToOne: false
      referencedRelation: "assemblies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "estimate_lines_source_item_id_fkey"
      columns: ["source_item_id"]
isOneToOne: false
      referencedRelation: "cost_items"
      referencedColumns: ["id"]
    }
                  ]
                },"estimate_options": {
                  Row: {
                    "id": string,"name": string,"section_id": string,"sort": number
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: string,"name": string,"section_id": string,"sort": number
                  }
                  Update: {
                    "id"?: string,"name"?: string,"section_id"?: string,"sort"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "estimate_options_section_id_fkey"
      columns: ["section_id"]
isOneToOne: false
      referencedRelation: "estimate_sections"
      referencedColumns: ["id"]
    }
                  ]
                },"estimate_sections": {
                  Row: {
                    "estimate_id": string,"id": string,"name": string,"recommended_option_id": string,"sort": number
                  }
                  ComputedFields: never
                  Insert: {
                    "estimate_id": string,"id"?: string,"name": string,"recommended_option_id": string,"sort": number
                  }
                  Update: {
                    "estimate_id"?: string,"id"?: string,"name"?: string,"recommended_option_id"?: string,"sort"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "estimate_sections_estimate_id_fkey"
      columns: ["estimate_id"]
isOneToOne: false
      referencedRelation: "estimates"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "estimate_sections_recommended_fkey"
      columns: ["recommended_option_id","id"]
isOneToOne: false
      referencedRelation: "estimate_options"
      referencedColumns: ["id","section_id"]
    }
                  ]
                },"estimate_templates": {
                  Row: {
                    "body": NonNullable<Json>,"created_at": string,"created_by": string | null,"id": string,"name": string,"trade": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "body": NonNullable<Json>,"created_at"?: string,"created_by"?: string | null,"id"?: string,"name": string,"trade"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "body"?: NonNullable<Json>,"created_at"?: string,"created_by"?: string | null,"id"?: string,"name"?: string,"trade"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"estimate_version_lines": {
                  Row: {
                    "archived_source": boolean,"assembly_group": string | null,"cost_code_code": string | null,"cost_code_id": string | null,"cost_code_name": string | null,"description": string,"id": string,"item_kind": string | null,"kind": string,"line_cost_cents": number,"line_price_cents": number,"markup_bps": number,"option_id": string,"qty_milli": number,"sort": number,"source_assembly_id": string | null,"source_item_id": string | null,"special_order": boolean,"special_order_note": string | null,"unit": string,"unit_cost_cents": number
                  }
                  ComputedFields: never
                  Insert: {
                    "archived_source": boolean,"assembly_group"?: string | null,"cost_code_code"?: string | null,"cost_code_id"?: string | null,"cost_code_name"?: string | null,"description": string,"id"?: string,"item_kind"?: string | null,"kind": string,"line_cost_cents": number,"line_price_cents": number,"markup_bps": number,"option_id": string,"qty_milli": number,"sort": number,"source_assembly_id"?: string | null,"source_item_id"?: string | null,"special_order": boolean,"special_order_note"?: string | null,"unit": string,"unit_cost_cents": number
                  }
                  Update: {
                    "archived_source"?: boolean,"assembly_group"?: string | null,"cost_code_code"?: string | null,"cost_code_id"?: string | null,"cost_code_name"?: string | null,"description"?: string,"id"?: string,"item_kind"?: string | null,"kind"?: string,"line_cost_cents"?: number,"line_price_cents"?: number,"markup_bps"?: number,"option_id"?: string,"qty_milli"?: number,"sort"?: number,"source_assembly_id"?: string | null,"source_item_id"?: string | null,"special_order"?: boolean,"special_order_note"?: string | null,"unit"?: string,"unit_cost_cents"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "estimate_version_lines_cost_code_id_fkey"
      columns: ["cost_code_id"]
isOneToOne: false
      referencedRelation: "cost_codes"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "estimate_version_lines_option_id_fkey"
      columns: ["option_id"]
isOneToOne: false
      referencedRelation: "estimate_version_options"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "estimate_version_lines_source_assembly_id_fkey"
      columns: ["source_assembly_id"]
isOneToOne: false
      referencedRelation: "assemblies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "estimate_version_lines_source_item_id_fkey"
      columns: ["source_item_id"]
isOneToOne: false
      referencedRelation: "cost_items"
      referencedColumns: ["id"]
    }
                  ]
                },"estimate_version_options": {
                  Row: {
                    "cost_cents": number,"id": string,"name": string,"price_cents": number,"section_id": string,"sort": number
                  }
                  ComputedFields: never
                  Insert: {
                    "cost_cents": number,"id"?: string,"name": string,"price_cents": number,"section_id": string,"sort": number
                  }
                  Update: {
                    "cost_cents"?: number,"id"?: string,"name"?: string,"price_cents"?: number,"section_id"?: string,"sort"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "estimate_version_options_section_id_fkey"
      columns: ["section_id"]
isOneToOne: false
      referencedRelation: "estimate_version_sections"
      referencedColumns: ["id"]
    }
                  ]
                },"estimate_version_sections": {
                  Row: {
                    "id": string,"name": string,"recommended_option_id": string,"sort": number,"version_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: string,"name": string,"recommended_option_id": string,"sort": number,"version_id": string
                  }
                  Update: {
                    "id"?: string,"name"?: string,"recommended_option_id"?: string,"sort"?: number,"version_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "estimate_version_sections_recommended_fkey"
      columns: ["recommended_option_id","id"]
isOneToOne: false
      referencedRelation: "estimate_version_options"
      referencedColumns: ["id","section_id"]
    },{
      foreignKeyName: "estimate_version_sections_version_id_fkey"
      columns: ["version_id"]
isOneToOne: false
      referencedRelation: "estimate_versions"
      referencedColumns: ["id"]
    }
                  ]
                },"estimate_versions": {
                  Row: {
                    "cost_cents": number,"default_markup_bps": number | null,"estimate_id": string,"exclusions": string | null,"high_price_cents": number,"id": string,"label": string | null,"low_price_cents": number,"notes": string | null,"number": number,"overhead_bps": number | null,"price_cents": number,"saved_at": string,"saved_by": string | null,"title": string
                  }
                  ComputedFields: never
                  Insert: {
                    "cost_cents": number,"default_markup_bps"?: number | null,"estimate_id": string,"exclusions"?: string | null,"high_price_cents": number,"id"?: string,"label"?: string | null,"low_price_cents": number,"notes"?: string | null,"number": number,"overhead_bps"?: number | null,"price_cents": number,"saved_at"?: string,"saved_by"?: string | null,"title": string
                  }
                  Update: {
                    "cost_cents"?: number,"default_markup_bps"?: number | null,"estimate_id"?: string,"exclusions"?: string | null,"high_price_cents"?: number,"id"?: string,"label"?: string | null,"low_price_cents"?: number,"notes"?: string | null,"number"?: number,"overhead_bps"?: number | null,"price_cents"?: number,"saved_at"?: string,"saved_by"?: string | null,"title"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "estimate_versions_estimate_id_fkey"
      columns: ["estimate_id"]
isOneToOne: false
      referencedRelation: "estimates"
      referencedColumns: ["id"]
    }
                  ]
                },"estimates": {
                  Row: {
                    "created_at": string,"created_by": string | null,"draft_saved_at": string,"exclusions": string | null,"id": string,"job_id": string | null,"lead_id": string,"notes": string | null,"title": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"draft_saved_at"?: string,"exclusions"?: string | null,"id"?: string,"job_id"?: string | null,"lead_id": string,"notes"?: string | null,"title": string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"draft_saved_at"?: string,"exclusions"?: string | null,"id"?: string,"job_id"?: string | null,"lead_id"?: string,"notes"?: string | null,"title"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "estimates_job_id_fkey"
      columns: ["job_id"]
isOneToOne: true
      referencedRelation: "jobs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "estimates_lead_id_fkey"
      columns: ["lead_id"]
isOneToOne: true
      referencedRelation: "leads"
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
                },"invitation_pay": {
                  Row: {
                    "amount_cents": number,"invitation_id": string,"pay_type": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount_cents": number,"invitation_id": string,"pay_type": string
                  }
                  Update: {
                    "amount_cents"?: number,"invitation_id"?: string,"pay_type"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "invitation_pay_invitation_id_fkey"
      columns: ["invitation_id"]
isOneToOne: true
      referencedRelation: "invitations"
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
                },"invoices": {
                  Row: {
                    "amount_cents": number,"contract_id": string | null,"created_at": string,"created_by": string | null,"due_on": string | null,"email_held_at": string | null,"email_queued_at": string | null,"id": string,"job_id": string,"link_key": string | null,"name": string,"number": number,"overdue_noticed_at": string | null,"pdf_file_id": string | null,"pdf_sha256": string | null,"revision_id": string | null,"send_when_ready": boolean,"sent_at": string | null,"sent_by": string | null,"sort": number | null,"status": string,"void_reason": string | null,"voided_at": string | null,"voided_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "amount_cents": number,"contract_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"due_on"?: string | null,"email_held_at"?: string | null,"email_queued_at"?: string | null,"id"?: string,"job_id": string,"link_key"?: string | null,"name": string,"number": number,"overdue_noticed_at"?: string | null,"pdf_file_id"?: string | null,"pdf_sha256"?: string | null,"revision_id"?: string | null,"send_when_ready": boolean,"sent_at"?: string | null,"sent_by"?: string | null,"sort"?: number | null,"status"?: string,"void_reason"?: string | null,"voided_at"?: string | null,"voided_by"?: string | null
                  }
                  Update: {
                    "amount_cents"?: number,"contract_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"due_on"?: string | null,"email_held_at"?: string | null,"email_queued_at"?: string | null,"id"?: string,"job_id"?: string,"link_key"?: string | null,"name"?: string,"number"?: number,"overdue_noticed_at"?: string | null,"pdf_file_id"?: string | null,"pdf_sha256"?: string | null,"revision_id"?: string | null,"send_when_ready"?: boolean,"sent_at"?: string | null,"sent_by"?: string | null,"sort"?: number | null,"status"?: string,"void_reason"?: string | null,"voided_at"?: string | null,"voided_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "invoices_contract_id_fkey"
      columns: ["contract_id"]
isOneToOne: false
      referencedRelation: "contracts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "invoices_job_id_fkey"
      columns: ["job_id"]
isOneToOne: false
      referencedRelation: "jobs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "invoices_payment_fk"
      columns: ["revision_id","sort"]
isOneToOne: false
      referencedRelation: "contract_payment_items"
      referencedColumns: ["revision_id","sort"]
    },{
      foreignKeyName: "invoices_pdf_file_id_fkey"
      columns: ["pdf_file_id"]
isOneToOne: true
      referencedRelation: "files"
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
                    "created_at": string,"created_by": string | null,"customer_id": string | null,"id": string,"invite_email": string | null,"invite_held_at": string | null,"lead_id": string | null,"name": string,"property_id": string | null,"status": string,"updated_at": string,"work_details": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"customer_id"?: string | null,"id"?: string,"invite_email"?: string | null,"invite_held_at"?: string | null,"lead_id"?: string | null,"name": string,"property_id"?: string | null,"status"?: string,"updated_at"?: string,"work_details"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"customer_id"?: string | null,"id"?: string,"invite_email"?: string | null,"invite_held_at"?: string | null,"lead_id"?: string | null,"name"?: string,"property_id"?: string | null,"status"?: string,"updated_at"?: string,"work_details"?: string | null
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
                },"message_alerts": {
                  Row: {
                    "conversation_id": string,"created_at": string,"id": string,"seq": number,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "conversation_id": string,"created_at"?: string,"id"?: string,"seq": number,"user_id": string
                  }
                  Update: {
                    "conversation_id"?: string,"created_at"?: string,"id"?: string,"seq"?: number,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "message_alerts_conversation_id_fkey"
      columns: ["conversation_id"]
isOneToOne: false
      referencedRelation: "conversations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "message_alerts_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"message_files": {
                  Row: {
                    "file_id": string,"message_id": string | null,"name": string,"place": number | null,"uploaded_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "file_id": string,"message_id"?: string | null,"name": string,"place"?: number | null,"uploaded_by"?: string | null
                  }
                  Update: {
                    "file_id"?: string,"message_id"?: string | null,"name"?: string,"place"?: number | null,"uploaded_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "message_files_file_id_fkey"
      columns: ["file_id"]
isOneToOne: true
      referencedRelation: "files"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "message_files_message_id_fkey"
      columns: ["message_id"]
isOneToOne: false
      referencedRelation: "messages"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "message_files_uploaded_by_fkey"
      columns: ["uploaded_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"messages": {
                  Row: {
                    "author_id": string | null,"author_name": string,"body": string | null,"conversation_id": string,"edited_at": string | null,"for_owner": string | null,"from_office": boolean,"id": string,"sent_at": string,"seq": number,"unsent_at": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "author_id"?: string | null,"author_name": string,"body"?: string | null,"conversation_id": string,"edited_at"?: string | null,"for_owner"?: string | null,"from_office": boolean,"id": string,"sent_at"?: string,"seq": number,"unsent_at"?: string | null
                  }
                  Update: {
                    "author_id"?: string | null,"author_name"?: string,"body"?: string | null,"conversation_id"?: string,"edited_at"?: string | null,"for_owner"?: string | null,"from_office"?: boolean,"id"?: string,"sent_at"?: string,"seq"?: number,"unsent_at"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "messages_author_id_fkey"
      columns: ["author_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "messages_conversation_id_fkey"
      columns: ["conversation_id"]
isOneToOne: false
      referencedRelation: "conversations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "messages_for_owner_fkey"
      columns: ["for_owner"]
isOneToOne: false
      referencedRelation: "profiles"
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
                },"payment_reversals": {
                  Row: {
                    "amount_cents": number,"created_at": string,"created_by": string | null,"id": string,"kind": string,"payment_id": string,"reason": string | null,"stripe_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "amount_cents": number,"created_at"?: string,"created_by"?: string | null,"id"?: string,"kind": string,"payment_id": string,"reason"?: string | null,"stripe_id"?: string | null
                  }
                  Update: {
                    "amount_cents"?: number,"created_at"?: string,"created_by"?: string | null,"id"?: string,"kind"?: string,"payment_id"?: string,"reason"?: string | null,"stripe_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "payment_reversals_payment_id_fkey"
      columns: ["payment_id"]
isOneToOne: false
      referencedRelation: "payments"
      referencedColumns: ["id"]
    }
                  ]
                },"payments": {
                  Row: {
                    "amount_cents": number,"bank_check_needed": boolean,"checked_at": string | null,"created_at": string,"fee_cents": number | null,"file_id": string | null,"id": string,"invoice_id": string,"method": string,"paid_by": string | null,"received_on": string | null,"recorded_by": string | null,"reference": string | null,"session_expires_at": string | null,"status": string,"stripe_charge_id": string | null,"stripe_payment_intent_id": string | null,"stripe_session_id": string | null,"stripe_session_url": string | null,"succeeded_at": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "amount_cents": number,"bank_check_needed"?: boolean,"checked_at"?: string | null,"created_at"?: string,"fee_cents"?: number | null,"file_id"?: string | null,"id"?: string,"invoice_id": string,"method": string,"paid_by"?: string | null,"received_on"?: string | null,"recorded_by"?: string | null,"reference"?: string | null,"session_expires_at"?: string | null,"status": string,"stripe_charge_id"?: string | null,"stripe_payment_intent_id"?: string | null,"stripe_session_id"?: string | null,"stripe_session_url"?: string | null,"succeeded_at"?: string | null
                  }
                  Update: {
                    "amount_cents"?: number,"bank_check_needed"?: boolean,"checked_at"?: string | null,"created_at"?: string,"fee_cents"?: number | null,"file_id"?: string | null,"id"?: string,"invoice_id"?: string,"method"?: string,"paid_by"?: string | null,"received_on"?: string | null,"recorded_by"?: string | null,"reference"?: string | null,"session_expires_at"?: string | null,"status"?: string,"stripe_charge_id"?: string | null,"stripe_payment_intent_id"?: string | null,"stripe_session_id"?: string | null,"stripe_session_url"?: string | null,"succeeded_at"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "payments_file_id_fkey"
      columns: ["file_id"]
isOneToOne: false
      referencedRelation: "files"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "payments_invoice_id_fkey"
      columns: ["invoice_id"]
isOneToOne: false
      referencedRelation: "invoices"
      referencedColumns: ["id"]
    }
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
                },"proposal_acceptances": {
                  Row: {
                    "accepted_at": string,"accepted_by": string | null,"email": string | null,"ip": string | null,"kind": string,"picks": NonNullable<Json>,"proposal_id": string,"section_prices": NonNullable<Json>,"total_cents": number,"typed_name": string | null,"user_agent": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "accepted_at"?: string,"accepted_by"?: string | null,"email"?: string | null,"ip"?: string | null,"kind": string,"picks": NonNullable<Json>,"proposal_id": string,"section_prices"?: NonNullable<Json>,"total_cents": number,"typed_name"?: string | null,"user_agent"?: string | null
                  }
                  Update: {
                    "accepted_at"?: string,"accepted_by"?: string | null,"email"?: string | null,"ip"?: string | null,"kind"?: string,"picks"?: NonNullable<Json>,"proposal_id"?: string,"section_prices"?: NonNullable<Json>,"total_cents"?: number,"typed_name"?: string | null,"user_agent"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "proposal_acceptances_proposal_id_fkey"
      columns: ["proposal_id"]
isOneToOne: true
      referencedRelation: "proposals"
      referencedColumns: ["id"]
    }
                  ]
                },"proposal_events": {
                  Row: {
                    "body": string | null,"created_at": string,"created_by": string | null,"id": string,"kind": string,"proposal_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "body"?: string | null,"created_at"?: string,"created_by"?: string | null,"id"?: string,"kind": string,"proposal_id": string
                  }
                  Update: {
                    "body"?: string | null,"created_at"?: string,"created_by"?: string | null,"id"?: string,"kind"?: string,"proposal_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "proposal_events_proposal_id_fkey"
      columns: ["proposal_id"]
isOneToOne: false
      referencedRelation: "proposals"
      referencedColumns: ["id"]
    }
                  ]
                },"proposal_recipients": {
                  Row: {
                    "created_at": string,"proposal_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"proposal_id": string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"proposal_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "proposal_recipients_proposal_id_fkey"
      columns: ["proposal_id"]
isOneToOne: false
      referencedRelation: "proposals"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "proposal_recipients_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"proposals": {
                  Row: {
                    "created_at": string,"customer_id": string,"email_held_at": string | null,"email_queued_at": string | null,"estimate_id": string,"expires_on": string,"first_opened_at": string | null,"id": string,"identifiers": NonNullable<Json>,"lead_id": string,"link_key": string,"payment_schedule": string | null,"payment_terms": string | null,"pdf_file_id": string | null,"price_view": string,"recipient_email": string,"replaced_by": string | null,"revived_at": string | null,"sent_at": string | null,"sent_by": string | null,"status": string,"status_changed_at": string | null,"timing": string | null,"version_id": string,"warranty_terms": string | null,"proposal_customer_name": string | null,"record_stale_attempt": undefined | null
                  }
                  ComputedFields: "proposal_customer_name" | "record_stale_attempt"
                  Insert: {
                    "created_at"?: string,"customer_id": string,"email_held_at"?: string | null,"email_queued_at"?: string | null,"estimate_id": string,"expires_on": string,"first_opened_at"?: string | null,"id"?: string,"identifiers"?: NonNullable<Json>,"lead_id": string,"link_key": string,"payment_schedule"?: string | null,"payment_terms"?: string | null,"pdf_file_id"?: string | null,"price_view": string,"recipient_email": string,"replaced_by"?: string | null,"revived_at"?: string | null,"sent_at"?: string | null,"sent_by"?: string | null,"status"?: string,"status_changed_at"?: string | null,"timing"?: string | null,"version_id": string,"warranty_terms"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"customer_id"?: string,"email_held_at"?: string | null,"email_queued_at"?: string | null,"estimate_id"?: string,"expires_on"?: string,"first_opened_at"?: string | null,"id"?: string,"identifiers"?: NonNullable<Json>,"lead_id"?: string,"link_key"?: string,"payment_schedule"?: string | null,"payment_terms"?: string | null,"pdf_file_id"?: string | null,"price_view"?: string,"recipient_email"?: string,"replaced_by"?: string | null,"revived_at"?: string | null,"sent_at"?: string | null,"sent_by"?: string | null,"status"?: string,"status_changed_at"?: string | null,"timing"?: string | null,"version_id"?: string,"warranty_terms"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "proposals_customer_id_fkey"
      columns: ["customer_id"]
isOneToOne: false
      referencedRelation: "customers"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "proposals_estimate_id_fkey"
      columns: ["estimate_id"]
isOneToOne: false
      referencedRelation: "estimates"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "proposals_lead_id_fkey"
      columns: ["lead_id"]
isOneToOne: false
      referencedRelation: "leads"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "proposals_pdf_file_id_fkey"
      columns: ["pdf_file_id"]
isOneToOne: false
      referencedRelation: "files"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "proposals_replaced_by_fkey"
      columns: ["replaced_by"]
isOneToOne: false
      referencedRelation: "proposals"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "proposals_version_id_fkey"
      columns: ["version_id"]
isOneToOne: false
      referencedRelation: "estimate_versions"
      referencedColumns: ["id"]
    }
                  ]
                },"quick_jobs": {
                  Row: {
                    "called_off_at": string | null,"called_off_by": string | null,"called_off_reason": string | null,"created_at": string,"created_by": string | null,"job_id": string,"scheduled_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "called_off_at"?: string | null,"called_off_by"?: string | null,"called_off_reason"?: string | null,"created_at"?: string,"created_by"?: string | null,"job_id": string,"scheduled_at": string
                  }
                  Update: {
                    "called_off_at"?: string | null,"called_off_by"?: string | null,"called_off_reason"?: string | null,"created_at"?: string,"created_by"?: string | null,"job_id"?: string,"scheduled_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "quick_jobs_job_id_fkey"
      columns: ["job_id"]
isOneToOne: true
      referencedRelation: "jobs"
      referencedColumns: ["id"]
    }
                  ]
                },"quick_payment_checks": {
                  Row: {
                    "asked_at": string,"declined": boolean,"payment_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "asked_at"?: string,"declined"?: boolean,"payment_id": string
                  }
                  Update: {
                    "asked_at"?: string,"declined"?: boolean,"payment_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "quick_payment_checks_payment_id_fkey"
      columns: ["payment_id"]
isOneToOne: true
      referencedRelation: "payments"
      referencedColumns: ["id"]
    }
                  ]
                },"refunds": {
                  Row: {
                    "amount_cents": number,"created_at": string,"created_by": string | null,"id": string,"payment_id": string,"reason": string,"reference": string | null,"status": string,"stripe_refund_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "amount_cents": number,"created_at"?: string,"created_by"?: string | null,"id"?: string,"payment_id": string,"reason": string,"reference"?: string | null,"status": string,"stripe_refund_id"?: string | null
                  }
                  Update: {
                    "amount_cents"?: number,"created_at"?: string,"created_by"?: string | null,"id"?: string,"payment_id"?: string,"reason"?: string,"reference"?: string | null,"status"?: string,"stripe_refund_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "refunds_payment_id_fkey"
      columns: ["payment_id"]
isOneToOne: false
      referencedRelation: "payments"
      referencedColumns: ["id"]
    }
                  ]
                },"signatures": {
                  Row: {
                    "agreed_at": string,"document_sha256": string,"drawing": string | null,"initials": NonNullable<Json>,"ip": string | null,"method": string,"request_id": string,"signed_at": string,"typed_name": string,"user_agent": string | null,"user_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "agreed_at": string,"document_sha256": string,"drawing"?: string | null,"initials"?: NonNullable<Json>,"ip"?: string | null,"method": string,"request_id": string,"signed_at"?: string,"typed_name": string,"user_agent"?: string | null,"user_id"?: string | null
                  }
                  Update: {
                    "agreed_at"?: string,"document_sha256"?: string,"drawing"?: string | null,"initials"?: NonNullable<Json>,"ip"?: string | null,"method"?: string,"request_id"?: string,"signed_at"?: string,"typed_name"?: string,"user_agent"?: string | null,"user_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "signatures_request_id_fkey"
      columns: ["request_id"]
isOneToOne: true
      referencedRelation: "signing_requests"
      referencedColumns: ["id"]
    }
                  ]
                },"signing_requests": {
                  Row: {
                    "created_at": string,"created_by": string | null,"document_file_id": string | null,"document_id": string,"document_kind": string,"document_sha256": string,"id": string,"initials_required": (string)[],"link_key": string | null,"opened_at": string | null,"signer_email": string | null,"signer_name": string | null,"signer_order": number,"signer_role": string,"status": string,"user_id": string | null,"void_reason": string | null,"voided_at": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"document_file_id"?: string | null,"document_id": string,"document_kind": string,"document_sha256": string,"id"?: string,"initials_required"?: (string)[],"link_key"?: string | null,"opened_at"?: string | null,"signer_email"?: string | null,"signer_name"?: string | null,"signer_order": number,"signer_role": string,"status"?: string,"user_id"?: string | null,"void_reason"?: string | null,"voided_at"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"document_file_id"?: string | null,"document_id"?: string,"document_kind"?: string,"document_sha256"?: string,"id"?: string,"initials_required"?: (string)[],"link_key"?: string | null,"opened_at"?: string | null,"signer_email"?: string | null,"signer_name"?: string | null,"signer_order"?: number,"signer_role"?: string,"status"?: string,"user_id"?: string | null,"void_reason"?: string | null,"voided_at"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "signing_requests_document_file_id_fkey"
      columns: ["document_file_id"]
isOneToOne: false
      referencedRelation: "files"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "signing_requests_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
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
                },"staff_pay": {
                  Row: {
                    "amount_cents": number | null,"created_at": string,"created_by": string | null,"id": string,"pay_type": string | null,"profile_id": string,"starts_on": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "amount_cents"?: number | null,"created_at"?: string,"created_by"?: string | null,"id"?: string,"pay_type"?: string | null,"profile_id": string,"starts_on": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "amount_cents"?: number | null,"created_at"?: string,"created_by"?: string | null,"id"?: string,"pay_type"?: string | null,"profile_id"?: string,"starts_on"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "staff_pay_profile_id_fkey"
      columns: ["profile_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"stripe_events": {
                  Row: {
                    "error": string | null,"finished_at": string | null,"id": string,"received_at": string,"type": string
                  }
                  ComputedFields: never
                  Insert: {
                    "error"?: string | null,"finished_at"?: string | null,"id": string,"received_at"?: string,"type": string
                  }
                  Update: {
                    "error"?: string | null,"finished_at"?: string | null,"id"?: string,"received_at"?: string,"type"?: string
                  }
                  Relationships: [
                    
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
            "accept_proposal":
{ Args: { "p_ip"?: string,"p_picks": Json,"p_proposal": string,"p_total_cents": number,"p_typed_name": string,"p_user_agent"?: string }; Returns: Json
                           },
"add_job_member":
{ Args: { "p_job": string,"p_user": string }; Returns: undefined
                           },
"add_lead_note":
{ Args: { "p_body": string,"p_kind": string,"p_lead": string }; Returns: string
                           },
"add_staff_member":
{ Args: { "p_amount_cents"?: number,"p_display_name": string,"p_email": string,"p_job"?: string,"p_pay_type"?: string,"p_role": Database["public"]['Enums']["app_role"],"p_user": string }; Returns: undefined
                           },
"add_to_channel":
{ Args: { "p_conversation": string,"p_user": string }; Returns: undefined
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
"ascii_lower":
{ Args: { "p": string }; Returns: string
                           },
"ask_proposal_question":
{ Args: { "p_proposal": string,"p_text": string }; Returns: Json
                           },
"attach_checkout_session":
{ Args: { "p_expires_at": string,"p_payment": string,"p_session": string,"p_url": string }; Returns: undefined
                           },
"begin_stripe_event":
{ Args: { "p_id": string,"p_type": string }; Returns: boolean
                           },
"bill_payment":
{ Args: { "p_contract": string,"p_sort": number }; Returns: string
                           },
"book_site_visit":
{ Args: { "p_duration"?: number,"p_lead": string,"p_notes"?: string,"p_starts_at": string }; Returns: string
                           },
"call_off_quick_job":
{ Args: { "p_job": string,"p_reason": string }; Returns: undefined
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
"can_read_conversation":
{ Args: { "p_conversation": string }; Returns: boolean
                           },
"can_read_file":
{ Args: { "p_file": string }; Returns: boolean
                           },
"can_read_object":
{ Args: { "p_bucket": string,"p_name": string }; Returns: boolean
                           },
"can_take_payment":
{ Args: { "p_job": string }; Returns: boolean
                           },
"can_write_object":
{ Args: { "p_bucket": string,"p_name": string }; Returns: boolean
                           },
"cancel_contract":
{ Args: { "p_agreed_by": string,"p_contract": string,"p_reason": string,"p_settlement"?: string }; Returns: undefined
                           },
"channel_people":
{ Args: { "p_conversation": string }; Returns: Json
                           },
"check_pay":
{ Args: { "p_amount_cents": number,"p_type": string }; Returns: undefined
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
"claim_payment_check":
{ Args: { "p_payment": string }; Returns: boolean
                           },
"clear_needs_answer":
{ Args: { "p_conversation": string,"p_seq": number }; Returns: undefined
                           },
"close_channel":
{ Args: { "p_conversation": string }; Returns: undefined
                           },
"company_local_label":
{ Args: { "p_at": string }; Returns: string
                           },
"company_today":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"contract_billing_open":
{ Args: { "p_job": string }; Returns: boolean
                           },
"contract_card":
{ Args: { "p_job": string }; Returns: Json
                           },
"contract_draft_date":
{ Args: { "p": Json,"p_label": string }; Returns: string
                           },
"contract_for_signer":
{ Args: { "p_request": string }; Returns: Json
                           },
"contract_paid_cents":
{ Args: { "p_revision": string }; Returns: number
                           },
"contract_template_sections":
{ Args: { "p_sections": Json }; Returns: Json
                           },
"contracts_awaiting_execution":
{ Args: Record<PropertyKey, never>; Returns: string[]
                           },
"conversation_answered_to":
{ Args: { "p_conversation": string }; Returns: number
                           },
"conversation_candidates":
{ Args: { "p_user": string }; Returns: {
              "conversation_id": string
            }[]
                           },
"conversation_closed":
{ Args: { "p_conversation": string }; Returns: boolean
                           },
"conversation_for":
{ Args: { "p_to": Json }; Returns: Json
                           },
"conversation_head":
{ Args: { "p_company": string,"p_conversation": string,"p_job": string,"p_kind": string,"p_person": string }; Returns: Json
                           },
"conversation_needs_answer":
{ Args: { "p_conversation": string }; Returns: boolean
                           },
"conversation_page":
{ Args: { "p_before"?: number,"p_conversation": string,"p_known"?: number }; Returns: Json
                           },
"conversation_reader":
{ Args: { "p_conversation": string,"p_user": string }; Returns: boolean
                           },
"conversation_readers":
{ Args: { "p_company": string,"p_conversation": string,"p_job": string,"p_kind": string,"p_person": string }; Returns: {
              "is_office": boolean,"user_id": string
            }[]
                           },
"conversation_rights":
{ Args: { "p_closed": boolean,"p_has_people": boolean,"p_kind": string,"p_staff": boolean }; Returns: Json
                           },
"conversation_row":
{ Args: { "p_conversation": string }; Returns: Json
                           },
"copy_version_to_draft":
{ Args: { "p_expected": string,"p_version": string }; Returns: string
                           },
"create_channel":
{ Args: { "p_name": string,"p_people": (string)[] }; Returns: string
                           },
"create_invitation":
{ Args: { "p_display_name": string,"p_email": string,"p_expires_at": string,"p_job"?: string,"p_role": Database["public"]['Enums']["app_role"],"p_sub_company"?: string,"p_token_hash": string }; Returns: string
                           },
"create_invitation_with_email":
{ Args: { "p_display_name": string,"p_email": string,"p_expires_at": string,"p_job"?: string,"p_role": Database["public"]['Enums']["app_role"],"p_sub_company"?: string,"p_token": string }; Returns: string
                           },
"create_invoice":
{ Args: { "p_by_clock"?: boolean,"p_contract": string,"p_sort": number }; Returns: string
                           },
"create_job":
{ Args: { "p_crew_notes"?: string,"p_customer"?: string,"p_customer_name"?: string,"p_email"?: string,"p_invite"?: boolean,"p_invite_token"?: string,"p_name": string,"p_phone"?: string,"p_site": Json,"p_status": string,"p_work_details"?: string }; Returns: string
                           },
"create_lead":
{ Args: { "p_address"?: Json,"p_customer"?: string,"p_customer_name"?: string,"p_description": string,"p_email"?: string,"p_next_step": string,"p_next_step_due": string,"p_owner": string,"p_phone"?: string,"p_property"?: string,"p_referred_by"?: string,"p_source": string,"p_source_note"?: string }; Returns: string
                           },
"create_quick_job":
{ Args: { "p_crew_notes"?: string,"p_customer"?: string,"p_customer_name"?: string,"p_email"?: string,"p_going": (string)[],"p_name": string,"p_phone"?: string,"p_scheduled_at": string,"p_site": Json,"p_total_cents"?: number,"p_work_details"?: string }; Returns: string
                           },
"current_contract_template":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"current_labor_rate_cents":
{ Args: { "p_role": Database["public"]['Enums']["app_role"] }; Returns: number
                           },
"current_sub_company":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"decline_proposal":
{ Args: { "p_proposal": string,"p_reason"?: string }; Returns: Json
                           },
"delete_customer":
{ Args: { "p_confirm_name": string,"p_customer": string }; Returns: (string)[]
                           },
"delete_estimate_template":
{ Args: { "p_id": string }; Returns: undefined
                           },
"delete_job":
{ Args: { "p_job": string }; Returns: undefined
                           },
"discard_contract_revision":
{ Args: { "p_revision": string }; Returns: undefined
                           },
"discard_proposal":
{ Args: { "p_proposal": string }; Returns: undefined
                           },
"drop_message_notices":
{ Args: { "p_user": string }; Returns: undefined
                           },
"edit_message":
{ Args: { "p_body": string,"p_id": string }; Returns: Json
                           },
"estimate_body_line":
{ Args: { "p_line": Json }; Returns: Json
                           },
"estimate_check_option_prices":
{ Args: { "p_estimate": string }; Returns: undefined
                           },
"estimate_draft_body":
{ Args: { "p_estimate": string }; Returns: Json
                           },
"estimate_flag":
{ Args: { "p_field": string,"p_value": Json }; Returns: boolean
                           },
"estimate_freeze_version":
{ Args: { "p_estimate": string,"p_label": string }; Returns: string
                           },
"estimate_has_unsaved_changes":
{ Args: { "p_estimate": string }; Returns: boolean
                           },
"estimate_insert_line":
{ Args: { "p_line": Json,"p_option": string,"p_sort": number }; Returns: undefined
                           },
"estimate_item_unit_cost":
{ Args: { "p_labor_role": Database["public"]['Enums']["app_role"],"p_unit_cost_cents": number }; Returns: number
                           },
"estimate_line_cost":
{ Args: { "p_qty_milli": number,"p_unit_cost_cents": number }; Returns: number
                           },
"estimate_line_price":
{ Args: { "p_kind": string,"p_markup_bps": number,"p_qty_milli": number,"p_unit_cost_cents": number }; Returns: number
                           },
"estimate_lock_for_change":
{ Args: { "p_estimate": string }; Returns: {
              "created_at": string,
"created_by": string | null,
"draft_saved_at": string,
"exclusions": string | null,
"id": string,
"job_id": string | null,
"lead_id": string,
"notes": string | null,
"title": string
            }
                          SetofOptions: {
        from: "*"
        to: "estimates"
        isOneToOne: true
        isSetofReturn: false
      } },
"estimate_next_stamp":
{ Args: { "p_previous": string }; Returns: string
                           },
"estimate_required_number":
{ Args: { "p_field": string,"p_value": Json }; Returns: number
                           },
"estimate_template_body":
{ Args: { "p_body": Json }; Returns: Json
                           },
"estimate_template_line_priced":
{ Args: { "p_default_markup": number,"p_line": Json }; Returns: Json
                           },
"estimate_template_priced":
{ Args: { "p_body": Json,"p_default_markup": number }; Returns: Json
                           },
"estimate_version_body":
{ Args: { "p_version": string }; Returns: Json
                           },
"estimate_write_draft":
{ Args: { "p_estimate": string,"p_sections": Json }; Returns: undefined
                           },
"file_id_from_object_name":
{ Args: { "p_name": string }; Returns: string
                           },
"finish_contract_execution":
{ Args: { "p_pdf_file": string,"p_revision": string,"p_sha256": string }; Returns: boolean
                           },
"finish_contract_send":
{ Args: { "p_pdf_file": string,"p_revision": string,"p_sha256": string }; Returns: Json
                           },
"finish_invoice_send":
{ Args: { "p_day": string,"p_invoice": string,"p_pdf_file": string,"p_sha256": string }; Returns: boolean
                           },
"finish_proposal":
{ Args: { "p_pdf_file": string,"p_proposal": string }; Returns: string
                           },
"finish_stripe_event":
{ Args: { "p_error"?: string,"p_id": string }; Returns: undefined
                           },
"forget_swept_proposal_pdfs":
{ Args: { "p_paths": (string)[] }; Returns: number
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
"inbox_list":
{ Args: { "p_before"?: string,"p_find"?: string }; Returns: Json
                           },
"invite_job_customer":
{ Args: { "p_job": string,"p_token": string }; Returns: undefined
                           },
"invite_staff_with_pay":
{ Args: { "p_amount_cents"?: number,"p_display_name": string,"p_email": string,"p_expires_at": string,"p_job"?: string,"p_pay_type"?: string,"p_role": Database["public"]['Enums']["app_role"],"p_token": string }; Returns: string
                           },
"invoice_for_homeowner":
{ Args: { "p_invoice": string }; Returns: Json
                           },
"invoice_kept_cents":
{ Args: { "p_invoice": string }; Returns: number
                           },
"invoice_money_json":
{ Args: { "p_invoice": string,"p_staff": boolean }; Returns: Json
                           },
"invoice_payments_json":
{ Args: { "p_invoice": string,"p_staff": boolean }; Returns: Json
                           },
"invoice_readers":
{ Args: { "p_invoice": string }; Returns: {
              "email": string,"id": string,"name": string
            }[]
                           },
"invoice_state":
{ Args: { "p_balance": number,"p_invoice": Omit<Database["public"]['Tables']["invoices"]['Row'], Database["public"]['Tables']["invoices"]['ComputedFields']>,"p_overpaid": number,"p_processing": number,"p_received": number,"p_refunded": number,"p_reversed": number }; Returns: string
                           },
"invoice_totals":
{ Args: { "p_invoice": string }; Returns: {
              "balance_cents": number,"overpaid_cents": number,"processing_cents": number,"received_cents": number,"refunded_cents": number,"reversed_cents": number
            }[]
                           },
"invoices_awaiting_send":
{ Args: Record<PropertyKey, never>; Returns: string[]
                           },
"is_invoice_signer":
{ Args: { "p_invoice": string }; Returns: boolean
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
"job_conversations":
{ Args: { "p_job": string }; Returns: Json
                           },
"job_customer":
{ Args: { "p_customer": string,"p_email": string,"p_name": string,"p_phone": string }; Returns: string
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
"library_id":
{ Args: { "p_field": string,"p_value": Json }; Returns: string
                           },
"library_lines":
{ Args: { "p_assembly"?: string,"p_item"?: string,"p_qty_milli"?: number }; Returns: Json
                           },
"library_require_keys":
{ Args: { "p_allowed": (string)[],"p_value": Json,"p_what": string }; Returns: undefined
                           },
"library_text":
{ Args: { "p_field": string,"p_value": Json }; Returns: string
                           },
"library_whole_number":
{ Args: { "p_field": string,"p_value": Json }; Returns: number
                           },
"lock_active_owners":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"lock_contract":
{ Args: { "p_contract": string }; Returns: {
              "cancel_agreed_by": string | null,
"cancel_reason": string | null,
"cancel_settlement": string | null,
"cancelled_at": string | null,
"cancelled_by": string | null,
"created_at": string,
"created_by": string | null,
"current_revision_id": string | null,
"draft": NonNullable<Json>,
"draft_saved_at": string | null,
"draft_saved_by": string | null,
"email_held_at": string | null,
"email_queued_at": string | null,
"executed_at": string | null,
"id": string,
"job_id": string,
"status": string,
"withdrawn_at": string | null,
"withdrawn_by": string | null,
"withdrawn_reason": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "contracts"
        isOneToOne: true
        isSetofReturn: false
      } },
"lock_invoice":
{ Args: { "p_invoice": string }; Returns: {
              "amount_cents": number,
"contract_id": string | null,
"created_at": string,
"created_by": string | null,
"due_on": string | null,
"email_held_at": string | null,
"email_queued_at": string | null,
"id": string,
"job_id": string,
"link_key": string | null,
"name": string,
"number": number,
"overdue_noticed_at": string | null,
"pdf_file_id": string | null,
"pdf_sha256": string | null,
"revision_id": string | null,
"send_when_ready": boolean,
"sent_at": string | null,
"sent_by": string | null,
"sort": number | null,
"status": string,
"void_reason": string | null,
"voided_at": string | null,
"voided_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "invoices"
        isOneToOne: true
        isSetofReturn: false
      } },
"lock_my_message":
{ Args: { "p_id": string }; Returns: {
              "author_id": string | null,
"author_name": string,
"body": string | null,
"conversation_id": string,
"edited_at": string | null,
"for_owner": string | null,
"from_office": boolean,
"id": string,
"sent_at": string,
"seq": number,
"unsent_at": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "messages"
        isOneToOne: true
        isSetofReturn: false
      } },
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
"lock_quick_job":
{ Args: { "p_called_off": string,"p_job": string }; Returns: {
              "called_off_at": string | null,
"called_off_by": string | null,
"called_off_reason": string | null,
"created_at": string,
"created_by": string | null,
"job_id": string,
"scheduled_at": string
            }
                          SetofOptions: {
        from: "*"
        to: "quick_jobs"
        isOneToOne: true
        isSetofReturn: false
      } },
"lock_sent_proposal":
{ Args: { "p_proposal": string }; Returns: {
              "created_at": string,
"customer_id": string,
"email_held_at": string | null,
"email_queued_at": string | null,
"estimate_id": string,
"expires_on": string,
"first_opened_at": string | null,
"id": string,
"identifiers": NonNullable<Json>,
"lead_id": string,
"link_key": string,
"payment_schedule": string | null,
"payment_terms": string | null,
"pdf_file_id": string | null,
"price_view": string,
"recipient_email": string,
"replaced_by": string | null,
"revived_at": string | null,
"sent_at": string | null,
"sent_by": string | null,
"status": string,
"status_changed_at": string | null,
"timing": string | null,
"version_id": string,
"warranty_terms": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "proposals"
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
"mark_conversation_read":
{ Args: { "p_conversation": string,"p_seq": number }; Returns: undefined
                           },
"message_alert_address":
{ Args: { "p_user": string }; Returns: string
                           },
"message_alert_due":
{ Args: { "p_after": number,"p_conversation": string,"p_upto": number,"p_user": string }; Returns: {
              "author": string,"how_many": number,"newest": number,"since": string
            }[]
                           },
"message_alert_since":
{ Args: { "p_conversation": string,"p_user": string }; Returns: string
                           },
"message_alert_stands":
{ Args: { "p_conversation": string,"p_user": string }; Returns: boolean
                           },
"message_alert_still_due":
{ Args: { "p_key": string }; Returns: boolean
                           },
"message_body":
{ Args: { "p_body": string,"p_has_files": boolean }; Returns: string
                           },
"message_link":
{ Args: { "p_conversation": string,"p_role": Database["public"]['Enums']["app_role"] }; Returns: string
                           },
"message_targets":
{ Args: { "p_job": string }; Returns: Json
                           },
"money_list":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"move_quick_job":
{ Args: { "p_job": string,"p_scheduled_at": string }; Returns: undefined
                           },
"my_account":
{ Args: Record<PropertyKey, never>; Returns: {
              "display_name": string,"id": string,"role": Database["public"]['Enums']["app_role"],"status": Database["public"]['Enums']["user_status"],"sub_company_id": string,"sub_company_removed": boolean
            }[]
                           },
"my_contracts":
{ Args: Record<PropertyKey, never>; Returns: {
              "contract_id": string,"request_id": string,"request_status": string,"revision": number,"sent_at": string,"signed_at": string,"status": string,"title": string
            }[]
                           },
"my_conversations":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"my_notification_prefs":
{ Args: { "p_kinds": (string)[] }; Returns: {
              "email": boolean,"in_app": boolean,"kind": string
            }[]
                           },
"my_payments":
{ Args: { "p_job"?: string }; Returns: Json
                           },
"my_proposal":
{ Args: { "p_lock"?: boolean,"p_proposal": string }; Returns: {
              "created_at": string,
"customer_id": string,
"email_held_at": string | null,
"email_queued_at": string | null,
"estimate_id": string,
"expires_on": string,
"first_opened_at": string | null,
"id": string,
"identifiers": NonNullable<Json>,
"lead_id": string,
"link_key": string,
"payment_schedule": string | null,
"payment_terms": string | null,
"pdf_file_id": string | null,
"price_view": string,
"recipient_email": string,
"replaced_by": string | null,
"revived_at": string | null,
"sent_at": string | null,
"sent_by": string | null,
"status": string,
"status_changed_at": string | null,
"timing": string | null,
"version_id": string,
"warranty_terms": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "proposals"
        isOneToOne: true
        isSetofReturn: false
      } },
"my_proposals":
{ Args: Record<PropertyKey, never>; Returns: {
              "expired": boolean,"expires_on": string,"id": string,"sent_at": string,"status": string,"title": string,"version_number": number
            }[]
                           },
"my_quick_jobs":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"my_unread_flags":
{ Args: Record<PropertyKey, never>; Returns: {
              "any_unread": boolean,"lead_unread": boolean,"message_unread": boolean
            }[]
                           },
"note_payment_declined":
{ Args: { "p_declined": boolean,"p_payment": string }; Returns: undefined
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
"notify_contract_staff":
{ Args: { "p_contract": string,"p_job": string,"p_kind": string,"p_title": string,"p_with_office": boolean }; Returns: undefined
                           },
"notify_conversation":
{ Args: { "p_conversation": string,"p_writer": string }; Returns: undefined
                           },
"notify_in_app":
{ Args: { "p_entity": string,"p_entity_type": string,"p_kind": string,"p_link": string,"p_recipient": string,"p_title": string }; Returns: undefined
                           },
"notify_invoice_owners":
{ Args: { "p_invoice": Omit<Database["public"]['Tables']["invoices"]['Row'], Database["public"]['Tables']["invoices"]['ComputedFields']>,"p_kind": string,"p_title": string }; Returns: undefined
                           },
"notify_invoice_staff":
{ Args: { "p_invoice": Omit<Database["public"]['Tables']["invoices"]['Row'], Database["public"]['Tables']["invoices"]['ComputedFields']>,"p_kind": string,"p_title": string }; Returns: undefined
                           },
"notify_org_staff":
{ Args: { "p_entity_id": string,"p_entity_type": string,"p_kind": string,"p_link": string,"p_title": string }; Returns: undefined
                           },
"notify_quick_job_crew":
{ Args: { "p_job": string,"p_kind": string,"p_title": string }; Returns: undefined
                           },
"open_signing_requests":
{ Args: { "p_document": string,"p_file": string,"p_initials": (string)[],"p_kind": string,"p_sha256": string,"p_signers": Json }; Returns: {
              "created_at": string,
"created_by": string | null,
"document_file_id": string | null,
"document_id": string,
"document_kind": string,
"document_sha256": string,
"id": string,
"initials_required": (string)[],
"link_key": string | null,
"opened_at": string | null,
"signer_email": string | null,
"signer_name": string | null,
"signer_order": number,
"signer_role": string,
"status": string,
"user_id": string | null,
"void_reason": string | null,
"voided_at": string | null
            }[]
                          SetofOptions: {
        from: "*"
        to: "signing_requests"
        isOneToOne: false
        isSetofReturn: true
      } },
"payment_arrived":
{ Args: { "p_payment": string }; Returns: undefined
                           },
"payment_refundable_cents":
{ Args: { "p_payment": string }; Returns: number
                           },
"payments_card":
{ Args: { "p_job": string }; Returns: Json
                           },
"payments_to_check":
{ Args: { "p_limit": number }; Returns: string[]
                           },
"prepare_contract":
{ Args: { "p_contract": string }; Returns: string
                           },
"prepare_invoice_send":
{ Args: { "p_invoice": string }; Returns: Json
                           },
"prepare_proposal":
{ Args: { "p_email": string,"p_expires_on"?: string,"p_payment_schedule"?: string,"p_price_view"?: string,"p_timing"?: string,"p_version": string }; Returns: string
                           },
"proposal_acceptance_json":
{ Args: { "p_proposal": string }; Returns: Json
                           },
"proposal_card":
{ Args: { "p_lead": string }; Returns: Json
                           },
"proposal_customer_name":
{ Args: { "p": Omit<Database["public"]['Tables']["proposals"]['Row'], Database["public"]['Tables']["proposals"]['ComputedFields']> }; Returns: string
                           },
"proposal_expired":
{ Args: { "p_expires_on": string,"p_status": string }; Returns: boolean
                           },
"proposal_for_homeowner":
{ Args: { "p_proposal": string }; Returns: Json
                           },
"proposal_for_office":
{ Args: { "p_proposal": string }; Returns: Json
                           },
"proposal_pick_total":
{ Args: { "p_picks": Json,"p_version": string }; Returns: Json
                           },
"proposal_refusal":
{ Args: { "p_action": string,"v": Omit<Database["public"]['Tables']["proposals"]['Row'], Database["public"]['Tables']["proposals"]['ComputedFields']> }; Returns: string
                           },
"proposal_text":
{ Args: { "p": string }; Returns: string
                           },
"proposal_view_json":
{ Args: { "p_proposal": string }; Returns: Json
                           },
"public_site_path":
{ Args: { "p_file": string }; Returns: string
                           },
"queue_contract_executed_emails":
{ Args: { "p_contract": string }; Returns: number
                           },
"queue_contract_signing_emails":
{ Args: { "p_contract": string }; Returns: number
                           },
"queue_homeowner_message":
{ Args: { "p_extra": Json,"p_key": string,"p_lead": string,"p_template": string }; Returns: number
                           },
"queue_invoice_emails":
{ Args: { "p_invoice": string }; Returns: number
                           },
"queue_message_alerts":
{ Args: { "p_now"?: string }; Returns: number
                           },
"queue_payment_emails":
{ Args: { "p_payment": string,"p_template": string }; Returns: undefined
                           },
"queue_proposal_email":
{ Args: { "p_proposal": string }; Returns: undefined
                           },
"queue_refund_emails":
{ Args: { "p_refund": string }; Returns: undefined
                           },
"queue_visit_confirmation":
{ Args: { "p_visit": string }; Returns: undefined
                           },
"quick_job_card":
{ Args: { "p_job": string }; Returns: Json
                           },
"quick_job_for_taker":
{ Args: { "p_job": string }; Returns: Json
                           },
"quick_live_payment":
{ Args: { "p_job": string }; Returns: string
                           },
"quick_pay_view":
{ Args: { "p_key": string }; Returns: Json
                           },
"quick_payment_under_way":
{ Args: { "p_invoice": string }; Returns: {
              "declined": boolean,"payment": string
            }[]
                           },
"quick_take_json":
{ Args: { "p_job": string,"p_with_key": boolean }; Returns: Json
                           },
"raise_due_invoices":
{ Args: { "p_contract"?: string }; Returns: number
                           },
"raise_lead_reminders":
{ Args: { "p_now"?: string }; Returns: number
                           },
"raise_overdue_invoices":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"record_dispute":
{ Args: { "p_amount_cents": number,"p_dispute": string,"p_outcome": string,"p_payment": string }; Returns: boolean
                           },
"record_offline_payment":
{ Args: { "p_amount_cents": number,"p_file"?: string,"p_invoice": string,"p_method": string,"p_received_on": string,"p_reference"?: string }; Returns: string
                           },
"record_payment_state":
{ Args: { "p_bank_check": boolean,"p_charge"?: string,"p_fee_cents"?: number,"p_intent"?: string,"p_payment": string,"p_status": string }; Returns: boolean
                           },
"record_proposal_open":
{ Args: { "p_proposal": string }; Returns: undefined
                           },
"record_refund_state":
{ Args: { "p_amount_cents": number,"p_payment": string,"p_refund"?: string,"p_status": string,"p_stripe_refund"?: string }; Returns: boolean
                           },
"record_signing_open":
{ Args: { "p_request": string }; Returns: boolean
                           },
"record_stale_attempt":
{ Args: { "v": Omit<Database["public"]['Tables']["proposals"]['Row'], Database["public"]['Tables']["proposals"]['ComputedFields']> }; Returns: undefined
                           },
"redeem_invitation":
{ Args: { "p_token_hash": string }; Returns: string
                           },
"redeem_proposal_link":
{ Args: { "p_key": string }; Returns: string
                           },
"redeem_signing_link":
{ Args: { "p_key": string }; Returns: Json
                           },
"release_held_invite":
{ Args: { "p_lead": string,"p_token": string }; Returns: string
                           },
"remove_from_channel":
{ Args: { "p_conversation": string,"p_user": string }; Returns: undefined
                           },
"remove_job_member":
{ Args: { "p_job": string,"p_user": string }; Returns: undefined
                           },
"reopen_lead":
{ Args: { "p_lead": string,"p_next_step": string,"p_next_step_due": string }; Returns: undefined
                           },
"require_billing_actor":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"require_channel_owner":
{ Args: { "p_conversation": string }; Returns: {
              "cleared_seq": number,
"closed_at": string | null,
"closed_by": string | null,
"considered_seq": number,
"created_at": string,
"created_by": string | null,
"id": string,
"job_id": string | null,
"kind": string,
"last_seq": number,
"name": string | null,
"person_id": string | null,
"sub_company_id": string | null,
"version": number
            }
                          SetofOptions: {
        from: "*"
        to: "conversations"
        isOneToOne: true
        isSetofReturn: false
      } },
"require_company_trade":
{ Args: { "p_current": string,"p_trade": string }; Returns: undefined
                           },
"require_estimate_staff":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"require_lead_owner_candidate":
{ Args: { "p_owner": string }; Returns: undefined
                           },
"require_library_staff":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"require_org_staff":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"require_payment_taker":
{ Args: { "p_job": string }; Returns: undefined
                           },
"resend_contract_copy":
{ Args: { "p_delivery": string }; Returns: undefined
                           },
"resend_signing_email":
{ Args: { "p_request": string }; Returns: undefined
                           },
"restore_customer":
{ Args: { "p_customer": string }; Returns: undefined
                           },
"revive_proposal":
{ Args: { "p_expires_on": string,"p_proposal": string }; Returns: undefined
                           },
"revoke_invitation":
{ Args: { "p_id": string }; Returns: undefined
                           },
"save_assembly":
{ Args: { "p_assembly"?: Json,"p_id"?: string,"p_items"?: Json }; Returns: string
                           },
"save_contract_draft":
{ Args: { "p_draft": Json,"p_job": string }; Returns: string
                           },
"save_contract_template":
{ Args: { "p_sections": Json }; Returns: number
                           },
"save_cost_code":
{ Args: { "p_code"?: string,"p_description"?: string,"p_id"?: string,"p_name"?: string }; Returns: string
                           },
"save_cost_item":
{ Args: { "p_id"?: string,"p_item"?: Json }; Returns: string
                           },
"save_estimate_draft":
{ Args: { "p_estimate": string,"p_exclusions"?: string,"p_expected": string,"p_notes"?: string,"p_sections": Json,"p_title": string }; Returns: string
                           },
"save_estimate_template":
{ Args: { "p_body"?: Json,"p_expected"?: string,"p_from_estimate"?: string,"p_from_version"?: string,"p_id"?: string,"p_name"?: string,"p_trade"?: string }; Returns: string
                           },
"save_estimate_version":
{ Args: { "p_estimate": string,"p_expected": string,"p_label"?: string }; Returns: string
                           },
"save_job":
{ Args: { "p_crew_notes"?: string,"p_job": string,"p_name": string,"p_site": Json,"p_status": string,"p_work_details"?: string }; Returns: string
                           },
"save_payment_settings":
{ Args: { "p_card_limit_cents"?: number,"p_send_automatically": boolean }; Returns: undefined
                           },
"save_trade_partner":
{ Args: { "p_company"?: string,"p_details"?: Json,"p_name"?: string,"p_notes"?: string,"p_trade"?: string }; Returns: string
                           },
"send_contract_emails":
{ Args: { "p_contract": string }; Returns: number
                           },
"send_invoice_email":
{ Args: { "p_invoice": string }; Returns: number
                           },
"send_job_invite":
{ Args: { "p_job": string,"p_token": string }; Returns: string
                           },
"send_message":
{ Args: { "p_body"?: string,"p_files"?: (string)[],"p_for_owner"?: string,"p_id": string,"p_to": Json }; Returns: Json
                           },
"send_proposal_email":
{ Args: { "p_proposal": string }; Returns: undefined
                           },
"session_method_permitted":
{ Args: { "p_role": Database["public"]['Enums']["app_role"] }; Returns: boolean
                           },
"set_assembly_archived":
{ Args: { "p_archived": boolean,"p_id": string }; Returns: undefined
                           },
"set_cost_code_archived":
{ Args: { "p_archived": boolean,"p_id": string }; Returns: undefined
                           },
"set_cost_item_archived":
{ Args: { "p_archived": boolean,"p_id": string }; Returns: undefined
                           },
"set_job_crew_notes":
{ Args: { "p_job": string,"p_notes": string }; Returns: undefined
                           },
"set_job_customer":
{ Args: { "p_customer"?: string,"p_customer_name"?: string,"p_email"?: string,"p_job": string,"p_phone"?: string }; Returns: string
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
"set_quick_total":
{ Args: { "p_job": string,"p_replaces"?: string,"p_total_cents": number }; Returns: Json
                           },
"set_staff_pay":
{ Args: { "p_amount_cents"?: number,"p_person": string,"p_type"?: string }; Returns: undefined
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
"sign_document":
{ Args: { "p_drawing"?: string,"p_initials"?: Json,"p_ip"?: string,"p_method": string,"p_request": string,"p_sha256": string,"p_typed_name": string,"p_user_agent"?: string }; Returns: Json
                           },
"signing_document_event":
{ Args: { "p_document": string,"p_event": string,"p_kind": string,"p_request": string }; Returns: undefined
                           },
"staff_never_signed_in":
{ Args: Record<PropertyKey, never>; Returns: string[]
                           },
"staff_pay_now":
{ Args: { "p_day": string,"p_person": string }; Returns: {
              "amount_cents": number,"pay_type": string
            }[]
                           },
"start_estimate":
{ Args: { "p_lead": string,"p_template"?: string }; Returns: string
                           },
"start_message_upload":
{ Args: { "p_bytes": number,"p_file": string,"p_mime": string,"p_name": string,"p_sha256": string }; Returns: string
                           },
"start_payment":
{ Args: { "p_invoice": string,"p_method": string }; Returns: Json
                           },
"start_quick_payment":
{ Args: { "p_key": string }; Returns: Json
                           },
"start_refund":
{ Args: { "p_amount_cents": number,"p_payment": string,"p_reason": string,"p_reference"?: string }; Returns: Json
                           },
"sweep_expired_invitation_pay":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"sweep_preparing_proposals":
{ Args: Record<PropertyKey, never>; Returns: (string)[]
                           },
"take_back_payment":
{ Args: { "p_payment": string,"p_reason": string }; Returns: undefined
                           },
"trim_whitespace":
{ Args: { "p": string }; Returns: string
                           },
"unread_messages":
{ Args: { "p_conversation": string,"p_user": string }; Returns: number
                           },
"unsend_message":
{ Args: { "p_id": string }; Returns: Json
                           },
"update_site_visit":
{ Args: { "p_notes"?: string,"p_starts_at"?: string,"p_status": string,"p_visit": string }; Returns: undefined
                           },
"visit_message_details":
{ Args: { "p_visit": string }; Returns: Json
                           },
"void_if_contract_cancelled":
{ Args: { "p_invoice": string }; Returns: undefined
                           },
"void_invoice":
{ Args: { "p_invoice": string,"p_reason": string }; Returns: undefined
                           },
"void_signing_requests":
{ Args: { "p_document": string,"p_kind": string,"p_reason": string }; Returns: number
                           },
"win_lead":
{ Args: { "p_in_person"?: Json,"p_invite_email"?: string,"p_invite_token"?: string,"p_job_name": string,"p_lead": string }; Returns: string
                           },
"withdraw_contract":
{ Args: { "p_contract": string,"p_reason": string }; Returns: undefined
                           },
"withdraw_proposal":
{ Args: { "p_proposal": string }; Returns: undefined
                           }
          }
          Enums: {
            "app_role": "owner"|"office"|"crew_lead"|"crew"|"sub"|"homeowner","document_kind": "contract"|"estimate"|"change_order"|"invoice"|"bid","file_audience": "staff"|"job_team"|"job_shared_homeowner"|"named_users"|"office"|"message","job_role": "crew_lead"|"crew"|"sub"|"homeowner","user_status": "active"|"disabled"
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
            "app_role": ["owner", "office", "crew_lead", "crew", "sub", "homeowner"],"document_kind": ["contract", "estimate", "change_order", "invoice", "bid"],"file_audience": ["staff", "job_team", "job_shared_homeowner", "named_users", "office", "message"],"job_role": ["crew_lead", "crew", "sub", "homeowner"],"user_status": ["active", "disabled"]
          }
        }
} as const
