// SystemConfig:
// {
//   id: string,                // unique system id, e.g. "gravel"
//   label: string,             // human-readable name for UI
//   description: string,       // short description of the system
//   methodVersion: string,     // engine/methodology version
//   defaultParams: object,     // optional, system-specific defaults
//   calc: function(surface): CalculationResult // pure calculation entry point
// }
//
// SurfaceSystems is a registry: { [systemId: string]: SystemConfig }.
// calculateSystem(systemId, surface) dispatches to the corresponding config.calc
// and ensures result.meta.systemId and result.meta.systemLabel are set.

(function () {
  const GRAVEL_SYSTEM_ID = "gravel";
  const STEEL_SYSTEM_ID = "steel";
  const EUTRACK_V1_SYSTEM_ID = "eutrack_v1";

  // Registry of available surface systems.
  // Each system has: id, label, description, and a calc(surface) function.
  const SurfaceSystems = {
    [GRAVEL_SYSTEM_ID]: {
      id: GRAVEL_SYSTEM_ID,
      label: "Gravel surface",
      description: "Temporary gravel road or pad with optional geotextile",
      methodVersion:
        (typeof window !== "undefined" && typeof window.GRAVEL_METHOD_VERSION === "string")
          ? window.GRAVEL_METHOD_VERSION
          : "gravel-engine-unknown",
      defaultParams: {},
      calc: function (surface) {
        if (typeof window !== "undefined" && typeof window.calculateGravel === "function") {
          return window.calculateGravel(surface);
        }
        console.error("Gravel engine (calculateGravel) is not available.");
        return null;
      }
    },
    [STEEL_SYSTEM_ID]: {
      id: STEEL_SYSTEM_ID,
      label: "Steel mat system (placeholder)",
      description: "Temporary access using generic steel mats (placeholder, not implemented)",
      methodVersion: "steel-engine-placeholder-v0.1",
      defaultParams: {},
      calc: function (surface) {
        console.warn("Steel system placeholder called – no calculations implemented yet.");
        return null;
      }
    },
    [EUTRACK_V1_SYSTEM_ID]: {
      id: EUTRACK_V1_SYSTEM_ID,
      label: "EU-Track with Speedlock (Type 1 & 2)",
      description: "Recycled HDPE ground protection mats with stainless steel Speedlock connectors.",
      methodVersion: "eutrack-engine-v0.5",
      defaultParams: {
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
        diesel_l_per_m2_removal: 0.02,
        diesel_l_per_m2_maint: 0.005,
        maint_cleanings_per_month: 0.5,
        include_maintenance: true
      },
      calc: function (surface) {
        const s = Object.assign({}, surface || {});
        const paramsFromSurface = surface && surface.systemParams ? surface.systemParams : {};
        s.systemParams = Object.assign({}, this.defaultParams, paramsFromSurface);
        if (typeof window !== "undefined" && typeof window.calculateEutrack === "function") {
          return window.calculateEutrack(s);
        }
        console.error("EU-Track engine (calculateEutrack) is not available.");
        return null;
      }
    }
  };

  // Dispatcher: call the correct system engine based on systemId.
  function calculateSystem(systemId, surface) {
    const system = SurfaceSystems[systemId];
    if (!system || typeof system.calc !== "function") {
      console.error("Unknown systemId or missing calc function:", systemId);
      return null;
    }

    const result = system.calc(surface);

    if (!result || typeof result !== "object") {
      console.error("System calc returned no result or a non-object for systemId:", systemId);
      return null;
    }

    if (!result.meta || typeof result.meta !== "object") {
      result.meta = {};
    }

    if (typeof result.meta.systemId !== "string") {
      result.meta.systemId = system.id;
    }
    if (typeof result.meta.systemLabel !== "string") {
      result.meta.systemLabel = system.label;
    }
    if (typeof result.meta.methodVersion !== "string" && typeof system.methodVersion === "string") {
      result.meta.methodVersion = system.methodVersion;
    }

    return result;
  }

  // Expose registry and dispatcher globally.
  if (typeof window !== "undefined") {
    window.SurfaceSystems = SurfaceSystems;
    window.calculateSystem = calculateSystem;
  }
})();
