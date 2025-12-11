// === EU-Track calculation engine (pure functions only) ===
// Models EU-Track with Speedlock mats (Type 1 & 2) using product defaults.
// No DOM access; works on the surface object only.

function calculateEutrack(surface) {
  const {
    geometry = {},
    durationMonths = 0,
    emissionFactors = {},
    systemParams = {}
  } = surface || {};

  const L = Number(geometry.L) || 0;
  const W = Number(geometry.W) || 0;
  const A = geometry.A && geometry.A > 0 ? geometry.A : (L * W);
  const geomClass = geometry.geomClass || "road";

  const EFdiesel = Number(emissionFactors.EFdiesel) || 0;
  const EFtrans_tkm = Number(emissionFactors.EFtrans_tkm) || 0;

  // Defaults
  const p = Object.assign({
    mat_type1_length_m: 4.0,
    mat_type1_width_m: 2.0,
    mat_type2_length_m: 4.0,
    mat_type2_width_m: 1.0,
    mat_gap_m: 0.02,
    mat_type1_mass_total_kg: 329.0,
    mat_type2_mass_total_kg: 164.5,
    stainless_mass_type1_kg: 7.116,
    stainless_mass_type2_kg: 7.116,
    EF_HDPE_recycled_kgCO2_per_kg: 0.24,
    EF_stainless_kgCO2_per_kg: 8.8,
    share_metal_rail: 1.0,
    share_metal_sea: 0.0,
    share_metal_truck: 1.0,
    d_metal_rail_km: 9000,
    d_metal_sea_km: 20000,
    d_metal_truck_km: 174,
    d_mats_truck_km: 200,
    avg_load_t_per_truck: 20,
    EF_metal_rail_tkm: 0.01,
    EF_metal_sea_tkm: 0.004,
    EF_metal_truck_optimised_tkm: 0.06,
    lifetime_years: 15,
    utilisation_rate: 0.7,
    F_install_l_per_m2: 0.05,
    F_removal_l_per_m2: 0.05,
    // Removal & maintenance (diesel-based)
    diesel_l_per_m2_removal: 0.02,
    diesel_l_per_m2_maint: 0.005,
    maint_cleanings_per_month: 0.5,
    include_maintenance: true
  }, systemParams || {});

  if (!(A > 0 && L > 0 && W > 0)) {
    return {
      emissions: {
        byPhase: {
          construction: 0,
          soil: 0,
          geotextile: 0,
          maintenance: 0,
          removal: 0,
          renaturalisation: 0
        },
        total: 0,
        perM2: 0,
        perM2PerYear: 0
      },
      intermediates: {
        area: A,
        eutrack: {},
        diesel: {
          machinery_l: 0,
          trucks_l: 0,
          total_l: 0
        }
      },
    meta: {
      methodVersion: "eutrack-engine-v0.5",
      notes: ["Missing geometry for EU-Track calculation."]
    }
  };
  }

  // Mat layout (simple preference Type 1, add Type 2 if width remainder >= Type 2 width)
  const mat1_L = Number(p.mat_type1_length_m) || 0;
  const mat1_W = Number(p.mat_type1_width_m) || 0;
  const mat2_L = Number(p.mat_type2_length_m) || 0;
  const mat2_W = Number(p.mat_type2_width_m) || 0;
  const mat_gap = Number(p.mat_gap_m) || 0;

  const n_rows = mat1_L > 0 ? Math.ceil(L / mat1_L) : 0;
  const n_type1_across = mat1_W > 0 ? Math.floor(W / mat1_W) : 0;
  const width_used_type1 = n_type1_across * mat1_W;
  const uses_type2 = (W - width_used_type1) >= mat2_W;
  const n_type2_across = uses_type2 ? 1 : 0;

  const N_type1 = n_rows * n_type1_across;
  const N_type2 = n_rows * n_type2_across;

  const A_type1_nom = mat1_L * mat1_W;
  const A_type2_nom = mat2_L * mat2_W;
  const A_mats_nom_m2 = N_type1 * A_type1_nom + N_type2 * A_type2_nom;

  // Masses
  const m_type1_total = Number(p.mat_type1_mass_total_kg) || 0;
  const m_type2_total = Number(p.mat_type2_mass_total_kg) || 0;
  const m_stainless_type1 = Number(p.stainless_mass_type1_kg) || 0;
  const m_stainless_type2 = Number(p.stainless_mass_type2_kg) || 0;

  const m_HDPE_type1 = m_type1_total - m_stainless_type1;
  const m_HDPE_type2 = m_type2_total - m_stainless_type2;

  const m_HDPE_total_kg = N_type1 * m_HDPE_type1 + N_type2 * m_HDPE_type2;
  const m_stainless_total_kg = N_type1 * m_stainless_type1 + N_type2 * m_stainless_type2;
  const hdpe_mass_per_m2_used_kg = A_mats_nom_m2 > 0 ? (m_HDPE_total_kg / A_mats_nom_m2) : 0;

  // Production emissions
  const EF_HDPE = Number(p.EF_HDPE_recycled_kgCO2_per_kg) || 0;
  const EF_stainless = Number(p.EF_stainless_kgCO2_per_kg) || 0;
  const E_HDPE_prod_kg = m_HDPE_total_kg * EF_HDPE;
  const E_stainless_prod_kg = m_stainless_total_kg * EF_stainless;

  // Upstream stainless logistics (China -> GER) using per-mode EFs
  const m_stainless_t = m_stainless_total_kg / 1000;

  const share_rail = Number(p.share_metal_rail) || 0;
  const share_sea = Number(p.share_metal_sea) || 0;
  const share_truck = Number(p.share_metal_truck) || 0;

  const d_rail = Number(p.d_metal_rail_km) || 0;
  const d_sea = Number(p.d_metal_sea_km) || 0;
  const d_truck = Number(p.d_metal_truck_km) || 0;

  // tonne-kilometres by mode
  const tkm_metal_rail = m_stainless_t * d_rail * share_rail;
  const tkm_metal_sea = m_stainless_t * d_sea * share_sea;
  const tkm_metal_truck = m_stainless_t * d_truck * share_truck;

  // per-mode emission factors (fallback to generic EFtrans_tkm)
  const EF_metal_rail_tkm =
    (p.EF_metal_rail_tkm !== undefined ? Number(p.EF_metal_rail_tkm) : NaN);
  const EF_metal_sea_tkm =
    (p.EF_metal_sea_tkm !== undefined ? Number(p.EF_metal_sea_tkm) : NaN);
  const EF_metal_truck_optimised_tkm =
    (p.EF_metal_truck_optimised_tkm !== undefined ? Number(p.EF_metal_truck_optimised_tkm) : NaN);

  const EF_rail = !isNaN(EF_metal_rail_tkm) ? EF_metal_rail_tkm : EFtrans_tkm;
  const EF_sea = !isNaN(EF_metal_sea_tkm) ? EF_metal_sea_tkm : EFtrans_tkm;
  const EF_truck_opt = !isNaN(EF_metal_truck_optimised_tkm) ? EF_metal_truck_optimised_tkm : EFtrans_tkm;

  // CO2 for metal logistics
  const E_metal_logistics_kg =
    tkm_metal_rail * EF_rail +
    tkm_metal_sea * EF_sea +
    tkm_metal_truck * EF_truck_opt;

  // Keep total tkm for reporting in the UI
  const tkm_metal_total = tkm_metal_rail + tkm_metal_sea + tkm_metal_truck;

  // Mat transport manufacturer -> site
  const m_mats_total_t = (m_HDPE_total_kg + m_stainless_total_kg) / 1000;
  const d_mats_truck_km = Number(p.d_mats_truck_km) || 0;
  const tkm_mats_site = m_mats_total_t * d_mats_truck_km;
  const E_mats_site_kg = tkm_mats_site * EFtrans_tkm;

  // Lifetime allocation
  const lifetime_years = Number(p.lifetime_years) || 0;
  const utilisation_rate = Number(p.utilisation_rate) || 0;
  const diesel_l_per_m2_removal = Number(p.diesel_l_per_m2_removal) || 0;
  const diesel_l_per_m2_maint = Number(p.diesel_l_per_m2_maint) || 0;
  const maint_cleanings_per_month = Number(p.maint_cleanings_per_month) || 0;
  const includeMaintenance = p.include_maintenance !== false;
  const lifetime_months = lifetime_years * 12;
  let effective_lifetime_months = lifetime_months * utilisation_rate;
  if (!(effective_lifetime_months > 0)) {
    effective_lifetime_months = lifetime_months;
  }
  const f_life = (effective_lifetime_months > 0)
    ? Math.min(1, (Number(durationMonths) || 0) / effective_lifetime_months)
    : 1;

  const E_embodied_total_kg =
    E_HDPE_prod_kg +
    E_stainless_prod_kg +
    E_metal_logistics_kg +
    E_mats_site_kg;

  const E_embodied_alloc_kg = E_embodied_total_kg * f_life;

  // Site operations (machinery + diesel-equivalent for logistics)
  const F_install_l = (Number(p.F_install_l_per_m2) || 0) * A_mats_nom_m2;
  const F_removal_l = (Number(p.F_removal_l_per_m2) || 0) * A_mats_nom_m2;
  const F_total_machinery_l = F_install_l + F_removal_l;
  const E_machinery_kg = F_total_machinery_l * EFdiesel;

  // --- Removal: rough cleaning + lifting/loading at project end ---
  let E_removal_kg = 0;
  let diesel_removal_l = 0;
  if (A > 0 && EFdiesel > 0 && diesel_l_per_m2_removal > 0) {
    diesel_removal_l = diesel_l_per_m2_removal * A;
    E_removal_kg = diesel_removal_l * EFdiesel;
  }

  // --- Maintenance: periodic light cleaning during the project ---
  let E_maint_kg = 0;
  let diesel_maint_l = 0;
  let n_maint = 0;
  if (includeMaintenance && A > 0 && EFdiesel > 0 && diesel_l_per_m2_maint > 0 && maint_cleanings_per_month > 0 && durationMonths > 0) {
    n_maint = maint_cleanings_per_month * durationMonths;
    diesel_maint_l = diesel_l_per_m2_maint * A * n_maint;
    E_maint_kg = diesel_maint_l * EFdiesel;
  }

  // Diesel-equivalent for EU-Track-related transport (long-distance stainless + mats site transport),
  // derived from their CO₂ and allocated with the same lifetime factor.
  const E_logistics_alloc_kg = (E_metal_logistics_kg + E_mats_site_kg) * f_life;
  const F_truck_l = EFdiesel > 0 ? (E_logistics_alloc_kg / EFdiesel) : 0;

  // Important: do NOT double-count logistics in the construction total.
  // Logistics CO₂ stays in E_embodied_alloc_kg; F_truck_l is only for reporting.
  const E_truck_kg = 0;

  // Phases
  const CO2_construction = E_embodied_alloc_kg + E_machinery_kg + E_truck_kg;
  const CO2_maintenance = E_maint_kg;
  const CO2_removal = E_removal_kg;
  const CO2_total = CO2_construction + CO2_maintenance + CO2_removal;
  const perM2 = A_mats_nom_m2 > 0 ? CO2_total / A_mats_nom_m2 : 0;
  const perM2PerYear = (A_mats_nom_m2 > 0 && durationMonths > 0)
    ? (CO2_total / A_mats_nom_m2) / (durationMonths / 12.0)
    : 0;

  return {
    emissions: {
      byPhase: {
        construction: CO2_construction,
        soil: 0,
        geotextile: 0,
        maintenance: CO2_maintenance,
        removal: CO2_removal,
        renaturalisation: 0
      },
      total: CO2_total,
      perM2,
      perM2PerYear
    },
    intermediates: {
      // For headline comparison / system table
      area_m2: A,
      area: A,

      eutrack: {
        L_m: L,
        W_m: W,
        geomClass,
        mats_type1_count: N_type1,
        mats_type2_count: N_type2,
        mats_area_nom_m2: A_mats_nom_m2,

        // Masses (HDPE + stainless)
        m_HDPE_total_kg,
        m_stainless_total_kg,
        hdpe_mass_per_m2_used_kg,

        // Aliases used by the UI
        hdpe_mass_total_kg: m_HDPE_total_kg,
        stainless_mass_total_kg: m_stainless_total_kg,

        // Embodied CO₂ (full life, BEFORE allocation)
        E_HDPE_prod_kg,
        E_stainless_prod_kg,
        E_metal_logistics_kg,
        E_mats_site_kg,
        E_embodied_total_kg,
        E_embodied_alloc_kg,

        // Values the UI allocates with alloc_factor
        hdpe_embodied_kgCO2: E_HDPE_prod_kg,
        // Stainless = production + long-distance freight, per methodology
        stainless_embodied_kgCO2: E_stainless_prod_kg + E_metal_logistics_kg,

        // Lifetime allocation
        lifetime_years,
        utilisation_rate,
        effective_lifetime_months,
        durationMonths,
        f_life,
        alloc_factor: f_life,

        // Freight tonne-kilometres for table
        tkm_metal_rail,
        tkm_metal_sea,
        tkm_metal_truck,
        tkm_metal_total,
        tkm_mats_site,

        // Aliases used by app.js
        metal_rail_tkm: tkm_metal_rail,
        metal_sea_tkm: tkm_metal_sea,
        metal_truck_tkm: tkm_metal_truck,
        mats_truck_tkm_site: tkm_mats_site,

        // Maintenance and removal operations (diesel-based)
        diesel_removal_l,
        diesel_maint_l,
        maint_events: n_maint
      },

      diesel: {
        machinery_l: F_total_machinery_l,
        trucks_l: F_truck_l,
        removal_l: diesel_removal_l,
        maintenance_l: diesel_maint_l,
        total_l: F_total_machinery_l + F_truck_l + diesel_removal_l + diesel_maint_l,
        total_per_m2_l: A_mats_nom_m2 > 0
          ? (F_total_machinery_l + F_truck_l + diesel_removal_l + diesel_maint_l) / A_mats_nom_m2
          : 0
      }
    },
    meta: {
      methodVersion: "eutrack-engine-v0.5",
      notes: [
        "EU-Track comparison model (pre-release v0.5): reusable HDPE mats with stainless Speedlock connectors.",
        "Embodied HDPE uses a default factor of 0.24 kg CO2/kg for recycled HDPE. Stainless production uses 8.8 kg CO2/kg.",
        "Stainless mass per mat is based on current BOM (connectors + plates + screws) and is the same for 4×2 m and 4×1 m mats in this version.",
        "Stainless logistics are modelled with a rail leg from China to Europe and a short optimised truck leg (Duisburg → Haren), with sea freight parameterised but off by default.",
        "Light diesel-based cleaning during use (default 0.005 l/m² per cleaning, 0.5 cleanings/month) and end-of-project cleaning/lifting (default 0.02 l/m²) are included as maintenance and removal phases.",
        "Embodied HDPE and stainless (production + long-distance transport) are allocated over a 15-year technical lifetime and an assumed utilisation factor (default 70%), capped at 100% per project.",
        "This is a comparison-oriented pre-release v0.5 model, not a formal product EPD. Default emission factors and distances are generic European/typical values and should be adjusted for project- or product-specific LCAs."
      ]
    }
  };
}

if (typeof window !== "undefined") {
  window.calculateEutrack = calculateEutrack;
}
