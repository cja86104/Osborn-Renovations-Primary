
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "public": {
          Tables: {
            "company_financial_settings": {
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
                    "address_line1": string | null,"address_line2": string | null,"brand_primary": string,"brand_secondary": string,"city": string | null,"contract_boilerplate": string | null,"created_at": string,"dba": string | null,"deposit_rules": string | null,"email": string | null,"id": boolean,"insurer_name": string | null,"insurer_policy_number": string | null,"legal_name": string,"logo_file_id": string | null,"notification_defaults": NonNullable<Json>,"payment_terms": string | null,"phone": string | null,"postal_code": string | null,"region": string | null,"timezone": string,"trades": (string)[],"updated_at": string,"updated_by": string | null,"warranty_terms": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "address_line1"?: string | null,"address_line2"?: string | null,"brand_primary": string,"brand_secondary": string,"city"?: string | null,"contract_boilerplate"?: string | null,"created_at"?: string,"dba"?: string | null,"deposit_rules"?: string | null,"email"?: string | null,"id"?: boolean,"insurer_name"?: string | null,"insurer_policy_number"?: string | null,"legal_name": string,"logo_file_id"?: string | null,"notification_defaults"?: NonNullable<Json>,"payment_terms"?: string | null,"phone"?: string | null,"postal_code"?: string | null,"region"?: string | null,"timezone": string,"trades"?: (string)[],"updated_at"?: string,"updated_by"?: string | null,"warranty_terms"?: string | null
                  }
                  Update: {
                    "address_line1"?: string | null,"address_line2"?: string | null,"brand_primary"?: string,"brand_secondary"?: string,"city"?: string | null,"contract_boilerplate"?: string | null,"created_at"?: string,"dba"?: string | null,"deposit_rules"?: string | null,"email"?: string | null,"id"?: boolean,"insurer_name"?: string | null,"insurer_policy_number"?: string | null,"legal_name"?: string,"logo_file_id"?: string | null,"notification_defaults"?: NonNullable<Json>,"payment_terms"?: string | null,"phone"?: string | null,"postal_code"?: string | null,"region"?: string | null,"timezone"?: string,"trades"?: (string)[],"updated_at"?: string,"updated_by"?: string | null,"warranty_terms"?: string | null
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
                    "address_line1": string | null,"address_line2": string | null,"brand_primary": string,"brand_secondary": string,"city": string | null,"dba": string | null,"email": string | null,"legal_name": string,"logo_file_id": string | null,"phone": string | null,"postal_code": string | null,"region": string | null,"timezone": string,"trades": (string)[]
                  }
                  ComputedFields: never
                  Insert: {
                           "address_line1"?: string | null,"address_line2"?: string | null,"brand_primary"?: string | null,"brand_secondary"?: string | null,"city"?: string | null,"dba"?: string | null,"email"?: string | null,"legal_name"?: string | null,"logo_file_id"?: string | null,"phone"?: string | null,"postal_code"?: string | null,"region"?: string | null,"timezone"?: string | null,"trades"?: (string)[] | null
                         }
                        Update: {
                           "address_line1"?: string | null,"address_line2"?: string | null,"brand_primary"?: string | null,"brand_secondary"?: string | null,"city"?: string | null,"dba"?: string | null,"email"?: string | null,"legal_name"?: string | null,"logo_file_id"?: string | null,"phone"?: string | null,"postal_code"?: string | null,"region"?: string | null,"timezone"?: string | null,"trades"?: (string)[] | null
                         }
                        Relationships: [
                    
                  ]
                }
          }
          Functions: {
            "app_role":
{ Args: Record<PropertyKey, never>; Returns: Database["public"]['Enums']["app_role"]
                           },
"current_sub_company":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"is_org_staff":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"is_staff":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"set_user_role":
{ Args: { "p_role": Database["public"]['Enums']["app_role"],"p_user": string }; Returns: undefined
                           },
"set_user_status":
{ Args: { "p_status": Database["public"]['Enums']["user_status"],"p_user": string }; Returns: undefined
                           }
          }
          Enums: {
            "app_role": "owner"|"office"|"crew_lead"|"crew"|"sub"|"homeowner","user_status": "active"|"disabled"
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
            "app_role": ["owner", "office", "crew_lead", "crew", "sub", "homeowner"],"user_status": ["active", "disabled"]
          }
        }
} as const
