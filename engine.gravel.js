// === Gravel calculation engine (pure functions only) ===
// This file contains calculateGravel(surface) and helpers.
// It must NOT access the DOM or global document directly.

const GRAVEL_METHOD_VERSION = "gravel-engine-v0.5";
const CO2_CALCULATOR_METHOD_VERSION = "CO2_calculator_v0.5";
// Expose method version globally so system configs can reference it.
if (typeof window !== "undefined") {
  window.GRAVEL_METHOD_VERSION = GRAVEL_METHOD_VERSION;
  window.CO2_CALCULATOR_METHOD_VERSION = CO2_CALCULATOR_METHOD_VERSION;
}

// Placeholder allocation factors for future methodology updates that might
// distribute some virgin production CO₂ to reused/recycled aggregate.
const VIRGIN_PROD_ALLOC_TO_REUSED = 0.0;
const VIRGIN_PROD_ALLOC_TO_RECYCLED = 0.0;

// Default gravel parameters; used as a base when callers omit fields.
const DEFAULT_GRAVEL_PARAMS = {
  Tcm: 25,
  rho_gravel: 1.8,
  // Production emissions for virgin aggregate [kg CO₂/t], cradle-to-gate. Currently fully allocated to first use.
  EF_agg_prod_virgin_kgCO2_per_t: 3.0,
  // Production emissions for reused aggregate [kg CO₂/t], only additional processing for subsequent uses (no original virgin allocation yet).
  EF_agg_prod_reused_kgCO2_per_t: 1.3,
  // Production emissions for recycled aggregate [kg CO₂/t], processing of demolition rubble at recycling plant (no demolition burden allocation yet).
  EF_agg_prod_recycled_kgCO2_per_t: 2.0,
  // Legacy aliases retained for backward compatibility
  CO2gravel_prod_t: 3.0,
  EF_gravel_prod_kg_per_t: 3.0,
  dgravel_in: 30,
  Fbuild_km: 300,
  share_reused_pct: 0, // Share of total gravel mass that is reused aggregate [%].
  share_recycled_pct: 0, // Share of total gravel mass that is recycled aggregate (RCA/RMA) [%].
  EF_gravel_prod_reused_kg_per_t: 1.3,
  EF_gravel_prod_recycled_kg_per_t: 2.0,
  d_gravel_reused_km: 0, // Transport distance for reused aggregate [km].
  d_gravel_recycled_km: 0 // Transport distance for recycled aggregate [km].
};

// SurfaceGeometry:
// {
//   kind: "rectangle",          // for now always "rectangle"
//   L: number,                  // length [m]
//   W: number,                  // width [m]
//   A: number,                  // area [m²]
//   aspectRatio: number,        // r = max(L, W) / min(L, W) (≥ 1)
//   geomClass: "road" | "pad",  // effective surface type
//   geomOverride: boolean       // true = manual override, false = auto
// }
//
// Surface:
// {
//   id: string,
//   name: string,
//   geometry: SurfaceGeometry,
//   useCase: string,              // e.g. "light" | "medium" | "heavy"
//   durationMonths: number,       // D [months]
//   gravelParams: { ... },
//   soilParams: { ... },
//   geoParams: { ... },
//   maintParams: { ... },
//   removalParams: { ... },
//   emissionFactors: {
//     EFdiesel: number,
//     EFtrans_tkm: number,
//     // add other EF values if present
//   }
// }
//
// CalculationResult:
// {
//   emissions: {
//     byPhase: {
//       construction: number,     // kg
//       soil: number,             // kg
//       geotextile: number,       // kg
//       maintenance: number,      // kg
//       removal: number,          // kg
//       renaturalisation: number  // kg
//     },
//     total: number,              // kg
//     perM2: number,              // kg/m²
//     perM2PerYear: number        // kg/m²/year (if D > 0)
//   },
//   intermediates: {
//     area: number,
//     aspectRatio: number,
//     shapeFactor: number,
//     DeltaT_eff_cm: number,
//     f_replace_eff: number,
//     gravelVolume: number,
//     gravelMassIn: number,
//     gravelMassExtra: number,
//     gravelMassOut: number,
//     soilVolumeOut: number,
//     soilVolumeIn: number,
//     fuelBuild: number,
//     fuelMaint: number,
//     fuelRemoval: number,
//     geoArea: number,
//     geoMass: number,
//     soilExtraStripCO2: number,
//     soilExtraTransOutCO2: number,
//     soilExtraTransInCO2: number,
//     soilExtraSpreadCO2: number
//   },
//   meta: {
//     methodVersion: string,
//     notes: string[]
//   }
// }

function calculateGravel(surface) {
  const methodVersion = GRAVEL_METHOD_VERSION;
  const {
    geometry = {},
    useCase = "medium",
    durationMonths = 0,
    gravelParams = {},
    soilParams = {},
    geoParams = {},
    maintParams = {},
    removalParams = {},
    emissionFactors = {}
  } = surface || {};

  // Geometry
  const L = Number(geometry.L) || 0;
  const W = Number(geometry.W) || 0;
  const A = geometry.A && geometry.A > 0 ? geometry.A : (L * W);
  const aspectRatio = geometry.aspectRatio && geometry.aspectRatio > 0 ? geometry.aspectRatio :
    (L > 0 && W > 0 ? (Math.max(L, W) / Math.min(L, W)) : 1);
  const geomClassEff = geometry.geomClass === "pad" ? "pad" : "road";
  const shape_factor = geomClassEff === "pad" ? 1.25 : 1.0;
  const h_wrap = Number(geoParams.SideWrap_cm || 0) / 100.0;

  // Emission factors
  const EFdiesel = Number(emissionFactors.EFdiesel) || 0;
  const EFtrans = Number(emissionFactors.EFtrans_tkm) || 0;
  const EF_DIESEL_KG_PER_L = EFdiesel; // central diesel EF for fuel -> CO2 conversions

  // Basic inputs
  const gravelParamsResolved = Object.assign({}, DEFAULT_GRAVEL_PARAMS, gravelParams);

  const Tcm = Number(gravelParamsResolved.Tcm || 0);
  const D = Number(durationMonths) || 0;

  // Gravel params
  const rho_gravel = Number(gravelParamsResolved.rho_gravel || 0);
  const dgravel_in = Number(gravelParamsResolved.dgravel_in || 0);
  const d_gravel_reused_km_raw = Number(gravelParamsResolved.d_gravel_reused_km);
  const d_gravel_reused_km = Number.isFinite(d_gravel_reused_km_raw) ? d_gravel_reused_km_raw : 0;
  const d_gravel_recycled_km_raw = Number(gravelParamsResolved.d_gravel_recycled_km);
  const d_gravel_recycled_km = Number.isFinite(d_gravel_recycled_km_raw) ? d_gravel_recycled_km_raw : 0;
  const dgravel_out = Number(removalParams.dgravel_out || 0);
  const EF_agg_prod_virgin = Number(
    gravelParamsResolved.EF_agg_prod_virgin_kgCO2_per_t ??
    gravelParamsResolved.CO2gravel_prod_t ??
    gravelParamsResolved.EF_gravel_prod_kg_per_t
  ) || 0;
  const EF_agg_prod_reused = Number(
    gravelParamsResolved.EF_agg_prod_reused_kgCO2_per_t ??
    gravelParamsResolved.EF_gravel_prod_reused_kg_per_t ??
    EF_agg_prod_virgin
  ) || 0;
  const EF_agg_prod_recycled = Number(
    gravelParamsResolved.EF_agg_prod_recycled_kgCO2_per_t ??
    gravelParamsResolved.EF_gravel_prod_recycled_kg_per_t ??
    EF_agg_prod_virgin
  ) || 0;
  const Fbuild_km = Number(gravelParamsResolved.Fbuild_km || 0);
  const share_reused_pct_raw = Number(gravelParamsResolved.share_reused_pct);
  const share_reused_pct = Number.isFinite(share_reused_pct_raw) ? share_reused_pct_raw : 0;
  const share_recycled_pct_raw = Number(gravelParamsResolved.share_recycled_pct);
  const share_recycled_pct = Number.isFinite(share_recycled_pct_raw) ? share_recycled_pct_raw : 0;

  // Soil params
  const Tsoilcm = Number(soilParams.Tsoilcm || 0);
  const rho_soil = Number(soilParams.rho_soil || 0);
  const dsoil_out = Number(soilParams.dsoil_out || 0);
  const Fsoil_strip_m3 = Number(soilParams.Fsoil_strip_m3 || 0);
  const Fsoil_spread_m3 = Number(soilParams.Fsoil_spread_m3 || 0);

  // Geotextile params
  const UsageGeo = Number(geoParams.UsageGeo || 0);
  const foverlap = Number(geoParams.foverlap || 0);
  const mgeo_areal = Number(geoParams.mgeo_areal || 0);
  const EFgeo_prod = Number(geoParams.EFgeo_prod || 0);
  const dgeo = Number(geoParams.dgeo || 0);

  // No geotextile extra params
  const DeltaT_mixed_no_geo_cm = Number(geoParams.DeltaT_mixed_no_geo || 0);
  const f_soil_replace_no_geo = Number(geoParams.f_soil_replace_no_geo || 0);
  const k_removal_no_geo = Number(geoParams.k_removal_no_geo || 1);

  // Maintenance params
  const Fmaint_cycle = Number(maintParams.Fmaint_cycle || 0);
  const grader_width = Number(maintParams.grader_width || 0);
  const Nmaint = Number(maintParams.Nmaint || 0);
  const pextra = Number(maintParams.pextra || 0);

  // Removal params
  const fremoved = Number(removalParams.fremoved || 0);
  const Frem_gravel_km = Number(removalParams.Frem_gravel_km || 0);
  const f_removed_frac = fremoved / 100.0;

  // Use case scaling (no-geo)
  const Dref = 12;
  const f_duration = Math.min(1, Dref > 0 ? (D / Dref) : 1);
  let f_usecase_depth = 1.0;
  let f_usecase_rep = 1.0;
  switch (useCase) {
    case "light":
      f_usecase_depth = 0.5;
      f_usecase_rep = 0.6;
      break;
    case "medium":
      f_usecase_depth = 1.0;
      f_usecase_rep = 1.0;
      break;
    case "heavy":
      f_usecase_depth = 1.5;
      f_usecase_rep = 1.3;
      break;
    case "custom":
    default:
      f_usecase_depth = 1.0;
      f_usecase_rep = 1.0;
      break;
  }

  const DeltaT_eff_cm = DeltaT_mixed_no_geo_cm * f_usecase_depth * f_duration;
  let f_replace_eff = f_soil_replace_no_geo * f_usecase_rep * f_duration;
  if (f_replace_eff > 100) f_replace_eff = 100;
  if (f_replace_eff < 0) f_replace_eff = 0;

  // ===== GRAVEL INITIAL =====
  const Vgravel = A * (Tcm / 100.0);                // m3
  const Mgravel_in = Vgravel * rho_gravel;          // t

  // Origin shares (clamped, max total 100%)
  let shareReusedPct = Math.max(0, Math.min(100, share_reused_pct));
  let shareRecycledPct = Math.max(0, Math.min(100, share_recycled_pct));
  const shareSumPct = shareReusedPct + shareRecycledPct;
  if (shareSumPct > 100) {
    const scale = 100 / shareSumPct;
    shareReusedPct *= scale;
    shareRecycledPct *= scale;
  }
  const f_reused = shareReusedPct / 100.0;
  const f_recycled = shareRecycledPct / 100.0;
  const f_virgin = Math.max(0, 1 - f_reused - f_recycled);

  const Mgravel_virgin = Mgravel_in * f_virgin;
  const Mgravel_reused = Mgravel_in * f_reused;
  const Mgravel_recycled = Mgravel_in * f_recycled;

  const EF_reused_eff = EF_agg_prod_reused + (VIRGIN_PROD_ALLOC_TO_REUSED * EF_agg_prod_virgin);
  const EF_recycled_eff = EF_agg_prod_recycled + (VIRGIN_PROD_ALLOC_TO_RECYCLED * EF_agg_prod_virgin);

  const CO2gravel_prod_virgin = Mgravel_virgin * EF_agg_prod_virgin;         // kg
  const CO2gravel_prod_reused = Mgravel_reused * EF_reused_eff;             // kg
  const CO2gravel_prod_recycled = Mgravel_recycled * EF_recycled_eff;       // kg
  const CO2gravel_prod = CO2gravel_prod_virgin + CO2gravel_prod_reused +
    CO2gravel_prod_recycled;                                                // kg

  const CO2gravel_trans_virgin = Mgravel_virgin * dgravel_in * EFtrans;         // kg
  const CO2gravel_trans_reused = Mgravel_reused * d_gravel_reused_km * EFtrans; // kg
  const CO2gravel_trans_recycled = Mgravel_recycled * d_gravel_recycled_km * EFtrans; // kg
  const CO2gravel_trans_in = CO2gravel_trans_virgin + CO2gravel_trans_reused +
    CO2gravel_trans_recycled;                                                     // kg
  const Fbuild_m2 = Fbuild_km / (1000 * 2.5);       // l/m2
  const Fuel_build_area = A * Fbuild_m2 * shape_factor; // l
  const CO2build = Fuel_build_area * EF_DIESEL_KG_PER_L;      // kg
  const CO2build_total = CO2gravel_prod + CO2gravel_trans_in + CO2build;

  // ===== SOIL STRIP & REMOVAL =====
  const Vsoil_out = A * (Tsoilcm / 100.0);          // m3
  const Msoil_out = Vsoil_out * rho_soil;           // t
  const TKMsoil_out = Msoil_out * dsoil_out;        // tkm
  const CO2soil_strip = Vsoil_out * Fsoil_strip_m3 * EF_DIESEL_KG_PER_L; // kg
  const CO2soil_trans_out = TKMsoil_out * EFtrans;  // kg
  let Vsoil_mixed = 0;
  let Vsoil_replace = 0;
  let CO2soil_extra_strip = 0;
  let CO2soil_extra_trans_out = 0;
  let CO2soil_extra_trans_in = 0;
  let CO2soil_extra_spread = 0;

  const noGeo = (UsageGeo < 0.5);
  if (noGeo && DeltaT_eff_cm > 0 && f_replace_eff > 0) {
    Vsoil_mixed = A * (DeltaT_eff_cm / 100.0) * f_removed_frac; // m3
    Vsoil_replace = Vsoil_mixed * (f_replace_eff / 100.0);      // m3

    const Msoil_replace = Vsoil_replace * rho_soil;         // t
    const TKMsoil_replace = Msoil_replace * dsoil_out;      // tkm

    CO2soil_extra_strip = Vsoil_replace * Fsoil_strip_m3 * EF_DIESEL_KG_PER_L;   // kg
    CO2soil_extra_trans_out = TKMsoil_replace * EFtrans;               // kg
    CO2soil_extra_trans_in = TKMsoil_replace * EFtrans;                // kg
    CO2soil_extra_spread = Vsoil_replace * Fsoil_spread_m3 * EF_DIESEL_KG_PER_L; // kg
  }

  const CO2soil_total = CO2soil_strip + CO2soil_trans_out;

  // ===== GEOTEXTILE =====
  const Ageo_base = A;
  const Ageo_sides = geomClassEff === "pad" ? (2 * (L + W) * h_wrap) : (2 * L * h_wrap);
  const Ageo_raw = Ageo_base + Ageo_sides;
  const Ageo = Ageo_raw * (1 + foverlap / 100.0) * UsageGeo;
  const Mgeo = Ageo * mgeo_areal;
  const CO2geo_prod = Mgeo * EFgeo_prod;
  const CO2geo_trans = (Mgeo / 1000.0) * dgeo * EFtrans;
  const CO2geo_total = CO2geo_prod + CO2geo_trans;

  // ===== MAINTENANCE =====
  const Fmaint_m2 = grader_width > 0 ? (Fmaint_cycle / (1000 * grader_width)) : 0;
  const Fuel_maint_area = A * Fmaint_m2 * Nmaint * D * shape_factor; // l
  const Mgravel_extra = Mgravel_in * (pextra / 100.0) * D;           // t
  const Mgravel_extra_virgin = Mgravel_extra * f_virgin;
  const Mgravel_extra_reused = Mgravel_extra * f_reused;
  const Mgravel_extra_recycled = Mgravel_extra * f_recycled;
  const CO2extra_prod = (Mgravel_extra_virgin * EF_agg_prod_virgin) +
    (Mgravel_extra_reused * EF_reused_eff) +
    (Mgravel_extra_recycled * EF_recycled_eff);            // kg
  const CO2extra_trans = (Mgravel_extra_virgin * dgravel_in * EFtrans) +
    (Mgravel_extra_reused * d_gravel_reused_km * EFtrans) +
    (Mgravel_extra_recycled * d_gravel_recycled_km * EFtrans);       // kg
  const CO2maint = Fuel_maint_area * EF_DIESEL_KG_PER_L;                       // kg
  const CO2maint_total = CO2extra_prod + CO2extra_trans + CO2maint;  // kg

  // ===== REMOVAL =====
  const Frem_gravel_m2 = Frem_gravel_km / (1000 * 2.5); // l/m2
  const Frem_factor = noGeo ? k_removal_no_geo : 1.0;
  const Fuel_rem_area = A * Frem_gravel_m2 * f_removed_frac * Frem_factor * shape_factor; // l
  const CO2rem_gravel = Fuel_rem_area * EF_DIESEL_KG_PER_L;                     // kg
  const Mgravel_out = (Mgravel_in + Mgravel_extra) * f_removed_frac;  // t
  const TKMrem = Mgravel_out * dgravel_out;                           // tkm
  const CO2gravel_trans_out = TKMrem * EFtrans;                       // kg
  const CO2removal_total = CO2rem_gravel + CO2gravel_trans_out + CO2soil_extra_strip + CO2soil_extra_trans_out;

  // ===== RENATURALISATION =====
  const Vsoil_in = Vsoil_out * f_removed_frac;                 // m3
  const Msoil_in = Vsoil_out * rho_soil * f_removed_frac;      // t
  const TKMsoil_in = Msoil_in * dsoil_out;                     // tkm
  const CO2soil_trans_in = TKMsoil_in * EFtrans;               // kg
  const CO2soil_spread = Vsoil_in * Fsoil_spread_m3 * EF_DIESEL_KG_PER_L;// kg
  const CO2renat_total = CO2soil_trans_in + CO2soil_spread + CO2soil_extra_trans_in + CO2soil_extra_spread;    // kg

  // === Diesel KPI: machinery vs trucks ===
  // Machinery diesel: on-site EFdiesel based terms.
  const CO2_machinery_kg =
    (CO2build || 0) +
    (CO2soil_strip || 0) +
    (CO2soil_extra_strip || 0) +
    (CO2maint || 0) +
    (CO2rem_gravel || 0) +
    (CO2soil_spread || 0) +
    (CO2soil_extra_spread || 0);

  // Truck diesel equivalent: EFtrans based terms.
  const CO2_trucks_kg =
    (CO2gravel_trans_in || 0) +
    (CO2soil_trans_out || 0) +
    (CO2geo_trans || 0) +
    (CO2extra_trans || 0) +
    (CO2gravel_trans_out || 0) +
    (CO2soil_extra_trans_out || 0) +
    (CO2soil_trans_in || 0) +
    (CO2soil_extra_trans_in || 0);

  let dieselMachineryL = 0;
  let dieselTrucksL = 0;
  if (EF_DIESEL_KG_PER_L > 0) {
    dieselMachineryL = CO2_machinery_kg / EF_DIESEL_KG_PER_L;
    dieselTrucksL = CO2_trucks_kg / EF_DIESEL_KG_PER_L;
  }
  const dieselTotalL = dieselMachineryL + dieselTrucksL;
  const area_m2 = A && isFinite(A) ? A : null;
  const dieselTotalPerM2L = (area_m2 && area_m2 > 0 && isFinite(dieselTotalL))
    ? (dieselTotalL / area_m2)
    : 0;

  // ===== GROUP TOTALS =====
  const CO2_init_kg = CO2build_total;
  const CO2_soil_kg = CO2soil_total;
  const CO2_geo_kg = CO2geo_total;
  const CO2_maint_kg = CO2maint_total;
  const CO2_removal_kg = CO2removal_total;
  const CO2_renat_kg = CO2renat_total;

  const CO2_total_kg = CO2_init_kg + CO2_soil_kg + CO2_geo_kg +
                       CO2_maint_kg + CO2_removal_kg + CO2_renat_kg;

  const perM2 = A > 0 ? CO2_total_kg / A : 0;
  const perM2PerYear = (A > 0 && D > 0) ? (CO2_total_kg / A) / (D / 12.0) : 0;

  return {
    emissions: {
      byPhase: {
        construction: CO2_init_kg,
        soil: CO2_soil_kg,
        geotextile: CO2_geo_kg,
        maintenance: CO2_maint_kg,
        removal: CO2_removal_kg,
        renaturalisation: CO2_renat_kg
      },
      total: CO2_total_kg,
      perM2,
      perM2PerYear
    },
    intermediates: {
      area: A,
      aspectRatio,
      shapeFactor: shape_factor,
      DeltaT_eff_cm,
      f_replace_eff,
      gravelVolume: Vgravel,
      gravelMassIn: Mgravel_in,
      gravelMassExtra: Mgravel_extra,
      gravelMassOut: Mgravel_out,
      soilVolumeOut: Vsoil_out,
      soilVolumeIn: Vsoil_in,
      fuelBuild: Fuel_build_area,
      fuelMaint: Fuel_maint_area,
      fuelRemoval: Fuel_rem_area,
      geoArea: Ageo,
      geoMass: Mgeo,
      soilExtraStripCO2: CO2soil_extra_strip,
      soilExtraTransOutCO2: CO2soil_extra_trans_out,
      soilExtraTransInCO2: CO2soil_extra_trans_in,
      soilExtraSpreadCO2: CO2soil_extra_spread,
      diesel: {
        machinery_l: dieselMachineryL,
        trucks_l: dieselTrucksL,
        total_l: dieselTotalL,
        total_per_m2_l: dieselTotalPerM2L
      }
    },
    meta: {
      methodVersion,
      notes: []
    }
  };
}

// Expose calculateGravel globally (for app.js)
window.calculateGravel = calculateGravel;
