export type User = {
  id: number
  email: string
  role: 'user' | 'admin'
  created_at: string
  full_name: string
  phone: string | null
  city: string | null
  state: string | null
}

export type Building = {
  id: number
  name: string
  building_type: string
  address: string | null
  city: string
  latitude: number
  longitude: number
  height_m: number
  floors: number
  roof_type: 'flat' | 'sloped'
  roof_area_m2: number
  roof_length_m: number
  roof_width_m: number
  roof_orientation_deg: number
  roof_tilt_deg: number
  has_model: boolean
  model_version: string | null
  model_source: string | null
  image_count?: number
  created_at: string
}

export type Sky = 'clear' | 'cloudy' | 'rain'
export type Rect = { x: number; y: number; width: number; depth: number }

export type LayoutInput = {
  latitude: number
  longitude: number
  roof_length_m: number
  roof_width_m: number
  roof_area_m2?: number | null
  roof_type?: 'flat' | 'sloped'
  roof_orientation_deg?: number
  roof_tilt_deg?: number
  panel_length_m?: number
  panel_width_m?: number
  panel_watts?: number
  panel_tilt_deg?: number
  panel_spacing_m?: number
  edge_setback_m?: number
  shading_loss_pct?: number
  system_loss_pct?: number
  max_panels?: number | null
  obstructions?: Rect[]
}

export type PanelGrid = {
  portrait: boolean
  across_m: number
  slope_m: number
  row_gap_m: number
  panels: { x: number; y: number }[]
}

export type LayoutResult = {
  panel_count: number
  panels_that_fit: number
  capacity_kw: number
  panel_area_m2: number
  roof_area_m2: number
  roof_utilisation_pct: number
  tilt_deg: number
  azimuth_deg: number
  annual_kwh: number
  specific_yield_kwh_per_kw: number
  monthly_kwh: number[]
  best_tilt_deg: number
  tilt_comparison: { tilt: number; kwh_per_kw: number }[]
  direction_comparison: { direction: string; kwh_per_kw: number }[]
  layout: PanelGrid
  assumptions: string[]
}

export type DayPoint = { time: string; elevation: number; azimuth: number; ghi: number; poa: number; kw: number }
export type SolarDay = {
  date: string
  sky: Sky
  total_kwh: number
  points: DayPoint[]
  sunrise: string | null
  transit: string | null
  sunset: string | null
}

export type FlowHour = {
  hour: number
  solar: number
  load: number
  self_used: number
  charge: number
  discharge: number
  export: number
  import: number
  soc_pct: number | null
}
export type FlowResult = {
  hours: FlowHour[]
  totals: Record<Exclude<keyof FlowHour, 'hour' | 'soc_pct'>, number>
  self_sufficiency_pct: number
  assumptions: string[]
}

export type FinanceResult = {
  gross_cost: number
  net_cost: number
  first_year_saving: number
  payback_years: number | null
  lifetime_saving: number
  net_present_value: number
  irr_pct: number | null
  cashflow: { year: number; generation_kwh: number; net_saving: number; cumulative: number }[]
  assumptions: string[]
}

export type ModelField = { name: string; label: string; group: string; help: string; type: 'text' | 'number'; nullable: boolean }
export type ModelInfo = {
  key: string
  name: string
  status: 'ready' | 'unavailable'
  error: string | null
  demo: boolean | null
  model_type: string
  version: string
  fields?: ModelField[]
  bounds?: Record<string, [number | null, number | null, boolean]>
  preprocessing?: { detail: string } | null
  parameters?: Record<string, string | number>
  validation_metrics?: { wape_pct: number; mae_kwh: number; note: string } | null
}

export type Prediction = {
  id: number
  label: string | null
  predicted_kwh: number
  actual_kwh: number | null
  model_version: string
  created_at: string
}

export type Totals = {
  consumption_kwh: number | null
  solar_generation_kwh: number | null
  import_kwh: number | null
  export_kwh: number | null
  import_cost: number | null
  export_credit: number | null
  estimated_saving: number | null
  estimated_co2_avoided_kg: number | null
}
export type Daily = Pick<Totals, 'consumption_kwh' | 'solar_generation_kwh' | 'import_kwh' | 'export_kwh'> & { date: string }
export type Summary = { totals: Totals; days_with_records: number; daily: Daily[] }

export type Settings = {
  tariff_per_kwh: number | null
  export_credit_per_kwh: number | null
  grid_emission_kg_per_kwh: number | null
  default_building_id: number | null
  reduce_motion: boolean
}

export type Recommendation = {
  id: number
  title: string
  body: string
  evidence: Record<string, string | number>
  priority: 'high' | 'medium' | 'low'
  status: 'open' | 'done' | 'dismissed'
}
