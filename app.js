    let currentUseCaseMode = "medium";
    const DEFAULT_SYSTEM_ID = "gravel";
    let currentSystemId = DEFAULT_SYSTEM_ID;
    let geomOverride = false;
    let geomClass = "road";
    let secretClickCount = 0;
    let secretClickTimer = null;
    // Systems that are evaluated for each Scenario.
    // For now, gravel and EU-Track v1 (placeholder) are active.
    const ACTIVE_SYSTEM_IDS = [DEFAULT_SYSTEM_ID, "eutrack_v1"];
    const SESSION_START_MS = Date.now();
    let SESSION_INTERACTION_COUNT = 0;
    const I18N_STORAGE_KEY = "temp_surface_calc_lang";
    let currentLanguage = "en";
    // Key fields used for the data-quality indicator.
    // These should be important emission/fuel parameters where overriding defaults is meaningful.
    const KEY_DEFAULT_IDS = [
      "EFdiesel",
      "EFtrans_tkm",
      "EF_agg_prod_virgin_kgCO2_per_t",
      "Fbuild_km",
      "share_reused_pct",
      "share_recycled_pct",
      "Fmaint_cycle",
      "Fsoil_strip_m3",
      "Fsoil_spread_m3",
      "Frem_gravel_km"
    ];

    const KEY_DEFAULT_BASELINE = {};
    let keyDefaultsInitialised = false;
    // Scenario:
    // {
    //   type: "scenario",
    //   version: string,          // scenario/project file version (same as PROJECT_VERSION)
    //   id: string,               // scenario id
    //   name: string,             // scenario name (from project_name)
    //   timestamp: string,        // ISO timestamp of export
    //   methodVersion: string,    // engine/methodology version
    //   simulationType: string,   // "exploration" | "real_project"
    //   surfaces: Surface[],      // list of surfaces (currently one)
    //   systemSelections: SystemSelection[]
    // }
    //
    // SystemSelection:
    // {
    //   surfaceId: string,        // id of the Surface
    //   systemId: string          // id of the system (e.g. "gravel")
    // }
    //
    // The exported project JSON will contain:
    // {
    //   version: PROJECT_VERSION,
    //   timestamp: string,
    //   geomClass: string,
    //   geomOverride: boolean,
    //   systemId: string,
    //   ... all PROJECT_FIELDS as before ...,
    //   scenario: Scenario        // new nested scenario object for future multi-surface support
    // }
    const PROJECT_VERSION = "0.5";
    const PROJECT_FIELDS = [
      "project_name",
      "L","W","T","D","Tsoil","rho_soil","dsoil_out","Fsoil_strip_m3","Fsoil_spread_m3",
      "rho_gravel","rho_agg_virgin","rho_agg_reused","rho_agg_recycled","EF_agg_prod_virgin_kgCO2_per_t","dgravel_in","Fbuild_km",
      "share_reused_pct","share_recycled_pct",
      "EF_agg_prod_reused_kgCO2_per_t","EF_agg_prod_recycled_kgCO2_per_t",
      "d_gravel_reused_km","d_gravel_recycled_km",
      "foverlap","SideWrap_cm",
      "mgeo_areal","EFgeo_prod","dgeo","DeltaT_mixed_no_geo","f_soil_replace_no_geo","k_removal_no_geo",
      "Fmaint_cycle","grader_width","Nmaint","pextra","fremoved","Frem_gravel_km","dgravel_out",
      "EFtrans_tkm","EFdiesel","UsageGeo",
      "EUT_d_mats_truck_km"
    ];

    function parseNumber(id) {
      const el = document.getElementById(id);
      if (!el) return 0;
      const raw = (el.value || "").toString().replace(",", ".");
      const v = parseFloat(raw);
      return isNaN(v) ? 0 : v;
    }

    function parseNumberWithFallback(id, fallbackVal) {
      const el = document.getElementById(id);
      if (!el) return fallbackVal;
      const rawStr = (el.value || "").toString().replace(",", ".").trim();
      if (rawStr === "") return fallbackVal;
      const v = parseFloat(rawStr);
      return isNaN(v) ? fallbackVal : v;
    }

    function clampAggregateShares(lastChangedId) {
      const reusedEl = document.getElementById("share_reused_pct") || document.getElementById("gravel_share_reused_pct");
      const recycledEl = document.getElementById("share_recycled_pct") || document.getElementById("gravel_share_recycled_pct");
      if (!reusedEl || !recycledEl) return;

      let reused = parseFloat((reusedEl.value || "").toString().replace(",", ".")) || 0;
      let recycled = parseFloat((recycledEl.value || "").toString().replace(",", ".")) || 0;

      reused = Math.max(0, Math.min(100, reused));
      recycled = Math.max(0, Math.min(100, recycled));

      const sum = reused + recycled;
      if (sum > 100) {
        if (lastChangedId === "share_reused_pct" || lastChangedId === "gravel_share_reused_pct") {
          reused = 100 - recycled;
        } else if (lastChangedId === "share_recycled_pct" || lastChangedId === "gravel_share_recycled_pct") {
          recycled = 100 - reused;
        } else {
          const scale = 100 / sum;
          reused *= scale;
          recycled *= scale;
        }
      }

      reusedEl.value = reused.toFixed(0);
      recycledEl.value = recycled.toFixed(0);
    }

    function formatNumber(v, decimals) {
      return v.toFixed(decimals);
    }

    function initKeyDefaults() {
      if (keyDefaultsInitialised) return;
      KEY_DEFAULT_IDS.forEach(function (id) {
        const el = document.getElementById(id);
        if (!el) return;
        // Use the current numeric value as the default baseline.
        const val = parseNumber(id);
        if (isFinite(val)) {
          KEY_DEFAULT_BASELINE[id] = val;
        }
      });
      keyDefaultsInitialised = true;
    }

    function computeDataQuality() {
      initKeyDefaults();

      let total = 0;
      let unchangedCount = 0;
      let changedCount = 0;

      KEY_DEFAULT_IDS.forEach(function (id) {
        const baseline = KEY_DEFAULT_BASELINE[id];
        if (!isFinite(baseline)) {
          return; // skip keys where baseline was not captured
        }
        const current = parseNumber(id);
        if (!isFinite(current)) {
          return;
        }
        total += 1;

        // Relative tolerance: treat as unchanged if within 1% or an absolute epsilon of 1e-6.
        const diff = Math.abs(current - baseline);
        const scale = Math.max(1, Math.abs(baseline));
        const rel = diff / scale;

        if (rel <= 0.01 && diff <= 1e-6) {
          unchangedCount += 1;
        } else {
          changedCount += 1;
        }
      });

      if (total === 0) {
        return {
          category: "unknown",
          label: translate("data.quality.not_evaluated", "Input customisation: not evaluated"),
          total,
          changedCount,
          unchangedCount
        };
      }

      const fractionChanged = changedCount / total;

      let category;
      let labelText;

      if (fractionChanged < 0.2) {
        category = "mostly_defaults";
        labelText = translate("data.quality.mostly_defaults", "Input customisation: Mostly defaults (few key parameters changed)");
      } else if (fractionChanged < 0.6) {
        category = "partially_customised";
        labelText = translate("data.quality.partially_customised", "Input customisation: Partially customised (some key parameters changed)");
      } else {
        category = "strongly_customised";
        labelText = translate("data.quality.strongly_customised", "Input customisation: Strongly customised (most key parameters changed)");
      }

      return {
        category,
        label: labelText,
        total,
        changedCount,
        unchangedCount
      };
    }

    // Update headline comparison card (gravel vs EU-Track)
    function updateHeadlineComparison(resultsBySystem) {
      const elGravelTotal = document.getElementById("headline_gravel_total");
      const elGravelPerM2 = document.getElementById("headline_gravel_per_m2");
      const elEutTotal = document.getElementById("headline_eut_total");
      const elEutPerM2 = document.getElementById("headline_eut_per_m2");
      const elDeltaPctCell = document.getElementById("headline_delta_pct_cell");
      const elDeltaAbsCell = document.getElementById("headline_delta_abs_cell");
      const elChartGravelBar = document.getElementById("headline_chart_gravel_bar");
      const elChartEutBar = document.getElementById("headline_chart_eut_bar");
      const elChartGravelValue = document.getElementById("headline_chart_gravel_value");
      const elChartEutValue = document.getElementById("headline_chart_eut_value");
      const elNote = document.getElementById("headline_note");
      const container = document.getElementById("headline_comparison");
      if (!container) return;

      function setText(el, value, decimals, suffix) {
        if (!el) return;
        if (!Number.isFinite(value)) {
          el.textContent = "–";
          return;
        }
        const v = value.toFixed(decimals);
        el.textContent = suffix ? v + suffix : v;
      }

      const gravelRes = resultsBySystem && resultsBySystem["gravel"];
      const eutRes = resultsBySystem && resultsBySystem["eutrack_v1"];

      if (!gravelRes || !gravelRes.emissions || !eutRes || !eutRes.emissions) {
        setText(elGravelTotal, NaN, 2, "");
        setText(elGravelPerM2, NaN, 2, "");
        setText(elEutTotal, NaN, 2, "");
        setText(elEutPerM2, NaN, 2, "");
        setText(elDeltaPctCell, NaN, 1, "");
        setText(elDeltaAbsCell, NaN, 2, "");
        setText(elChartGravelValue, NaN, 2, "");
        setText(elChartEutValue, NaN, 2, "");
        if (elChartGravelBar) elChartGravelBar.style.width = "0%";
        if (elChartEutBar) elChartEutBar.style.width = "0%";
        if (elNote) elNote.style.opacity = "0.8";
        return;
      }

      const area =
        (eutRes.intermediates && Number.isFinite(eutRes.intermediates.area_m2))
          ? eutRes.intermediates.area_m2
          : (gravelRes.intermediates && Number.isFinite(gravelRes.intermediates.area_m2)
              ? gravelRes.intermediates.area_m2
              : null);

      const gravelTotal = Number(gravelRes.emissions.total);
      const eutTotal = Number(eutRes.emissions.total);

      const gravelPerM2 =
        (Number.isFinite(gravelTotal) && area && area > 0)
          ? (gravelTotal / area)
          : NaN;
      const eutPerM2 =
        (Number.isFinite(eutTotal) && area && area > 0)
          ? (eutTotal / area)
          : NaN;

      setText(elGravelTotal, gravelTotal / 1000.0, 2, "");
      setText(elGravelPerM2, gravelPerM2, 2, "");
      setText(elEutTotal, eutTotal / 1000.0, 2, "");
      setText(elEutPerM2, eutPerM2, 2, "");
      setText(elChartGravelValue, gravelTotal / 1000.0, 2, " t");
      setText(elChartEutValue, eutTotal / 1000.0, 2, " t");

      if (Number.isFinite(gravelTotal) && gravelTotal > 0 && Number.isFinite(eutTotal)) {
        const rel = eutTotal / gravelTotal - 1;
        const deltaPct = rel * 100;
        const deltaAbs_t = (eutTotal - gravelTotal) / 1000.0;
        if (elDeltaPctCell) {
          const signPct = deltaPct >= 0 ? "+" : "";
          elDeltaPctCell.textContent = signPct + deltaPct.toFixed(1) + " %";
        }
        if (elDeltaAbsCell) {
          const signAbs = deltaAbs_t >= 0 ? "+" : "";
          elDeltaAbsCell.textContent = signAbs + deltaAbs_t.toFixed(2) + " t";
        }
        if (elChartGravelBar && elChartEutBar) {
          const maxTotal = Math.max(gravelTotal, Math.max(eutTotal, 0));
          if (maxTotal > 0) {
            const minWidth = 8;
            const gravelWidth = Math.max(minWidth, (gravelTotal / maxTotal) * 100);
            const eutWidth = Math.max(minWidth, (eutTotal / maxTotal) * 100);
            elChartGravelBar.style.width = gravelWidth.toFixed(1) + "%";
            elChartEutBar.style.width = eutWidth.toFixed(1) + "%";
          } else {
            elChartGravelBar.style.width = "0%";
            elChartEutBar.style.width = "0%";
          }
        }
      } else {
        setText(elDeltaPctCell, NaN, 1, "");
        setText(elDeltaAbsCell, NaN, 2, "");
        if (elChartGravelBar) elChartGravelBar.style.width = "0%";
        if (elChartEutBar) elChartEutBar.style.width = "0%";
      }

      if (elNote) {
        elNote.style.opacity = "0.9";
      }
    }

    function getSessionStats() {
      const now = Date.now();
      const durationSeconds = Math.max(0, Math.round((now - SESSION_START_MS) / 1000));
      return {
        durationSeconds,
        interactionCount: SESSION_INTERACTION_COUNT
      };
    }

    function shouldLogAnalyticsForExport(dataQuality, sessionStats) {
      if (!sessionStats) return false;

      const durationSeconds = sessionStats.durationSeconds || 0;
      const interactions = sessionStats.interactionCount || 0;

      // Require at least 60 seconds OR at least 3 interactions.
      if (durationSeconds < 60 && interactions < 3) {
        return false;
      }

      const category = dataQuality && dataQuality.category ? dataQuality.category : "unknown";
      if (category === "mostly_defaults") {
        if (durationSeconds < 300 && interactions < 10) {
          return false;
        }
      }

      return true;
    }

    function translate(key, fallbackText) {
      const dict = (typeof window !== "undefined" && window.I18N_DICT) ? window.I18N_DICT : null;
      const defaultLang = (typeof window !== "undefined" && typeof window.I18N_DEFAULT_LANG === "string") ? window.I18N_DEFAULT_LANG : "en";
      if (!dict) {
        return typeof fallbackText === "string" ? fallbackText : key;
      }
      const primaryLang = currentLanguage || defaultLang;
      const primaryDict = dict[primaryLang] || {};
      if (Object.prototype.hasOwnProperty.call(primaryDict, key)) {
        return primaryDict[key];
      }
      const fallbackDict = dict[defaultLang] || {};
      if (Object.prototype.hasOwnProperty.call(fallbackDict, key)) {
        return fallbackDict[key];
      }
      return typeof fallbackText === "string" ? fallbackText : key;
    }

    function applyI18nToElement(el) {
      if (!el) return;
      const isInfoText = el.classList && el.classList.contains("info-text");
      const keyText = el.getAttribute("data-i18n");
      if (keyText) {
        const translated = translate(keyText, el.textContent);
        // Preserve form controls inside labels by updating/creating a text span
        const isLabel = el.tagName && el.tagName.toLowerCase() === "label";
        const hasFormChild = isLabel && !!el.querySelector("input, select, textarea");
        if (hasFormChild) {
          let span = el.querySelector(".i18n-label-text");
          if (!span) {
            span = document.createElement("span");
            span.className = "i18n-label-text";
            el.appendChild(span);
          }
          span.textContent = translated;
        } else {
          el.textContent = translated;
        }
      } else if (isInfoText) {
        // info-text without data-i18n: leave untouched
      }
      const keyPh = el.getAttribute("data-i18n-placeholder");
      if (keyPh && Object.prototype.hasOwnProperty.call(el, "placeholder")) {
        el.placeholder = translate(keyPh, el.placeholder);
      }
    }

    function applyI18nToDocument() {
      if (typeof document === "undefined") return;
      const nodes = document.querySelectorAll("[data-i18n], [data-i18n-placeholder]");
      nodes.forEach(applyI18nToElement);
    }

    function setLanguage(langCode) {
      const resolver = (typeof window !== "undefined" && typeof window.resolveLanguage === "function")
        ? window.resolveLanguage
        : (code => code || "en");
      const resolved = resolver(langCode || (typeof window !== "undefined" ? window.I18N_DEFAULT_LANG : "en"));
      currentLanguage = resolved;
      if (typeof window !== "undefined" && window.localStorage) {
        try {
          window.localStorage.setItem(I18N_STORAGE_KEY, resolved);
        } catch (e) {
          // ignore storage errors
        }
      }
      applyI18nToDocument();
      const sel = document.getElementById("language_select");
      if (sel) {
        sel.value = currentLanguage;
      }
      // Update any dynamic labels that are not data-i18n bound
      updateUsageGeoLabel();
    }

    function applyUseCase(mode) {
      const nmaintEl = document.getElementById("Nmaint");
      const pextraEl = document.getElementById("pextra");
      if (mode === "light") {
        nmaintEl.value = "0.25";
        pextraEl.value = "0";
      } else if (mode === "medium") {
        nmaintEl.value = "1";
        pextraEl.value = "0.75";
      } else if (mode === "heavy") {
        nmaintEl.value = "2";
        pextraEl.value = "1.5";
      } else if (mode === "custom") {
        // do not override
      }
      currentUseCaseMode = mode;
      recalc();
    }

    function syncUsageGeoToggle() {
      const toggle = document.getElementById("UsageGeo_toggle");
      const hidden = document.getElementById("UsageGeo");
      if (!toggle || !hidden) return;
      hidden.value = toggle.checked ? 1 : 0;
    }

    function updateUsageGeoLabel() {
      const label = document.getElementById("UsageGeo_label");
      const toggle = document.getElementById("UsageGeo_toggle");
      if (!label || !toggle) return;
      label.textContent = toggle.checked ? translate("toggle.yes", "Yes") : translate("toggle.no", "No");
    }

    function updateGeomClassAuto() {
      const L = parseNumber("L");
      const W = parseNumber("W");
      const r_raw = (L > 0 && W > 0) ? (Math.max(L, W) / Math.min(L, W)) : 1;
      geomClass = (r_raw >= 5) ? "road" : "pad";
      const roadRadio = document.querySelector('input[name="geometry_mode"][value="road"]');
      const padRadio = document.querySelector('input[name="geometry_mode"][value="pad"]');
      if (geomClass === "road" && roadRadio) roadRadio.checked = true;
      if (geomClass === "pad" && padRadio) padRadio.checked = true;
      geomOverride = false;
    }

    function buildProjectObject() {
      const scenario = buildScenarioFromDom();

      const project = {
        version: PROJECT_VERSION,
        timestamp: scenario.timestamp,
        geomClass,
        geomOverride,
        systemId: currentSystemId,
        simulationType: scenario.simulationType,
        scenario
      };

      PROJECT_FIELDS.forEach(id => {
        const el = document.getElementById(id);
        if (!el) return;
        if (el.type === "checkbox") {
          project[id] = el.checked;
        } else {
          project[id] = el.value;
        }
      });

      const usecaseRadio = document.querySelector('input[name="usecase"]:checked');
      if (usecaseRadio) project.usecase = usecaseRadio.value;

      return project;
    }

    function buildCsvFromScenarioResults(scenario, resultsBySystem) {
      const lines = [];
      const sep = ",";

      const scenarioName = scenario && typeof scenario.name === "string" ? scenario.name : "";
      const simulationType = scenario && typeof scenario.simulationType === "string" ? scenario.simulationType : "";

      const surface = scenario && Array.isArray(scenario.surfaces) ? scenario.surfaces[0] : null;
      const areaFromSurface = surface && surface.geometry && isFinite(surface.geometry.A)
        ? surface.geometry.A
        : null;

      // Header row
      lines.push([
        "ProjectName",
        "SimulationType",
        "SystemId",
        "SystemLabel",
        "Total_CO2_kg",
        "Total_CO2_t",
        "CO2_per_m2_kg",
        "CO2_per_m2_per_year_kg_per_year",
        "Area_m2"
      ].join(sep));

      if (!resultsBySystem || typeof resultsBySystem !== "object") {
        return lines.join("\n");
      }

      const systemIds = Object.keys(resultsBySystem);
      systemIds.forEach(function (systemId) {
        const res = resultsBySystem[systemId];
        if (!res || typeof res !== "object" || !res.emissions) return;

        const meta = res.meta || {};
        const systemLabel = typeof meta.systemLabel === "string" ? meta.systemLabel : systemId;

        let totalKg = NaN;
        if (isFinite(res.emissions.total)) {
          totalKg = res.emissions.total;
        }

        let totalT = NaN;
        if (isFinite(totalKg)) {
          totalT = totalKg / 1000;
        }

        let perM2 = NaN;
        if (res.emissions.perM2 && isFinite(res.emissions.perM2.total)) {
          perM2 = res.emissions.perM2.total;
        } else if (isFinite(totalKg) && isFinite(areaFromSurface) && areaFromSurface > 0) {
          perM2 = totalKg / areaFromSurface;
        }

        let perM2PerYear = NaN;
        if (res.emissions.perM2PerYear && isFinite(res.emissions.perM2PerYear.total)) {
          perM2PerYear = res.emissions.perM2PerYear.total;
        }

        const areaM2 = isFinite(areaFromSurface) ? areaFromSurface : "";

        function fmt(val) {
          return isFinite(val) ? String(val) : "";
        }

        lines.push([
          scenarioName,
          simulationType,
          systemId,
          systemLabel,
          fmt(totalKg),
          fmt(totalT),
          fmt(perM2),
          fmt(perM2PerYear),
          areaM2
        ].join(sep));
      });

      return lines.join("\n");
    }

    function exportCsvForCurrentScenario() {
      const scenario = buildScenarioFromDom();
      scenario.simulationType = "real_project";
      const resultsBySystem = evaluateScenario(scenario);

      const dataQuality = computeDataQuality();
      const sessionStats = getSessionStats();
      if (shouldLogAnalyticsForExport(dataQuality, sessionStats)) {
        sendAnalyticsStub(scenario, resultsBySystem, dataQuality, sessionStats);
      }

      const csv = buildCsvFromScenarioResults(scenario, resultsBySystem);
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });

      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      const ts = new Date().toISOString().replace(/[:.]/g, "-");
      link.href = url;
      link.download = `co2_systems_${ts}.csv`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    }

    function openPrintableSummary() {
      const scenario = buildScenarioFromDom();
      scenario.simulationType = "real_project";
      const resultsBySystem = evaluateScenario(scenario);

      const dataQuality = computeDataQuality();
      const sessionStats = getSessionStats();
      if (shouldLogAnalyticsForExport(dataQuality, sessionStats)) {
        sendAnalyticsStub(scenario, resultsBySystem, dataQuality, sessionStats);
      }

      const projectName = scenario && typeof scenario.name === "string" && scenario.name.trim()
        ? scenario.name.trim()
        : "Untitled project";
      const exportTimestamp = scenario && typeof scenario.timestamp === "string" && scenario.timestamp
        ? scenario.timestamp
        : new Date().toISOString();

      const surface = scenario && Array.isArray(scenario.surfaces) ? scenario.surfaces[0] : null;
      const geom = surface && surface.geometry ? surface.geometry : null;
      const A = geom && isFinite(geom.A) ? geom.A : null;
      const L = geom && isFinite(geom.L) ? geom.L : null;
      const W = geom && isFinite(geom.W) ? geom.W : null;
      const geomClassDisplay = geom && geom.geomClass
        ? geom.geomClass
        : (geom && geom.aspectRatio && geom.aspectRatio >= 5 ? "road" : "pad");

      const methodVersion = scenario && typeof scenario.methodVersion === "string" && scenario.methodVersion.length > 0
        ? scenario.methodVersion
        : "n/a";

      const systemIdsRaw = resultsBySystem && typeof resultsBySystem === "object"
        ? Object.keys(resultsBySystem)
        : [];
      const systemOrder = [];
      if (systemIdsRaw.indexOf("gravel") !== -1) {
        systemOrder.push("gravel");
      }
      const otherSystems = systemIdsRaw.filter(id => id !== "gravel").sort();
      systemOrder.push(...otherSystems);

      function fmt(val, decimals) {
        return isFinite(val) ? Number(val).toFixed(decimals) : "";
      }

      function getPerM2(res) {
        if (!res || !res.emissions) return null;
        const perM2Val = res.emissions.perM2;
        if (perM2Val && typeof perM2Val === "object" && isFinite(perM2Val.total)) {
          return Number(perM2Val.total);
        }
        if (isFinite(perM2Val)) {
          return Number(perM2Val);
        }
        return null;
      }

      function getPerM2PerYear(res) {
        if (!res || !res.emissions) return null;
        const perM2PerYearVal = res.emissions.perM2PerYear;
        if (perM2PerYearVal && typeof perM2PerYearVal === "object" && isFinite(perM2PerYearVal.total)) {
          return Number(perM2PerYearVal.total);
        }
        if (isFinite(perM2PerYearVal)) {
          return Number(perM2PerYearVal);
        }
        return null;
      }

      function prettyPhaseName(id) {
        if (!id) return "";
        const withSpaces = String(id).replace(/_/g, " ");
        return withSpaces.charAt(0).toUpperCase() + withSpaces.slice(1);
      }

      function getPhaseTotals(res) {
        const phaseTotals = {};
        if (!res || !res.emissions) return phaseTotals;

        if (res.emissions.phases && typeof res.emissions.phases === "object") {
          Object.keys(res.emissions.phases).forEach(function (phaseId) {
            const phase = res.emissions.phases[phaseId];
            const total = phase && isFinite(phase.total) ? Number(phase.total) : (isFinite(phase) ? Number(phase) : NaN);
            if (isFinite(total)) {
              phaseTotals[phaseId] = total;
            }
          });
        } else if (res.emissions.byPhase && typeof res.emissions.byPhase === "object") {
          Object.keys(res.emissions.byPhase).forEach(function (phaseId) {
            const total = res.emissions.byPhase[phaseId];
            if (isFinite(total)) {
              phaseTotals[phaseId] = Number(total);
            }
          });
        }

        return phaseTotals;
      }

      const gravelRef = resultsBySystem && resultsBySystem.gravel ? resultsBySystem.gravel : null;
      const gravelPerM2 = getPerM2(gravelRef);
      const gravelPerM2ForDelta = isFinite(gravelPerM2) && gravelPerM2 !== 0 ? gravelPerM2 : null;
      const eutrackRef = resultsBySystem && resultsBySystem.eutrack_v1 ? resultsBySystem.eutrack_v1 : null;

      const lang = currentLanguage || "en";
      function tPrint(key) {
        return translate ? translate(key, key) : key;
      }

      // Try to derive a simple executive summary sentence for EU-Track vs gravel.
      let summaryLine = "";
      if (gravelRef && eutrackRef) {
        const gravelKg = gravelRef.emissions && isFinite(gravelRef.emissions.total) ? Number(gravelRef.emissions.total) : NaN;
        const eutrackKg = eutrackRef.emissions && isFinite(eutrackRef.emissions.total) ? Number(eutrackRef.emissions.total) : NaN;
        const gravelT = isFinite(gravelKg) ? gravelKg / 1000 : NaN;
        const eutrackT = isFinite(eutrackKg) ? eutrackKg / 1000 : NaN;

        const surfaceDurationMonths =
          surface && surface.durationMonths && isFinite(surface.durationMonths)
            ? Number(surface.durationMonths)
            : null;

        if (isFinite(gravelT) && isFinite(eutrackT) && gravelT > 0) {
          const diffT = eutrackT - gravelT; // positive = more CO2 with EU-Track
          const pct = (diffT / gravelT) * 100;
          const directionKey = diffT <= 0 ? "print.summary.reduces" : "print.summary.increases";
          const durationText = surfaceDurationMonths && isFinite(surfaceDurationMonths)
            ? surfaceDurationMonths + " " + tPrint("print.duration.months")
            : tPrint("print.summary.duration.generic");
          const template = tPrint(directionKey);
          summaryLine = template
            .replace("{delta_t}", Math.abs(diffT).toFixed(2))
            .replace("{delta_pct}", Math.abs(pct).toFixed(1))
            .replace("{duration}", durationText);
        }
      }

      const htmlParts = [];
      htmlParts.push("<!DOCTYPE html>");
      htmlParts.push("<html>");
      htmlParts.push("<head>");
      htmlParts.push('<meta charset="utf-8">');
      htmlParts.push("<title>" + tPrint("print.window_title").replace("{project}", String(projectName)) + "</title>");
      htmlParts.push("<style>");
      htmlParts.push("@page { size: A4 portrait; margin: 0; }");
      htmlParts.push("body { font-family: system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; font-size: 12px; line-height: 1.4; margin: 0; padding: 0; color: #222; }");
      htmlParts.push("h1 { font-size: 18px; margin: 0 0 8px 0; }");
      htmlParts.push("h2 { font-size: 14px; margin: 18px 0 6px 0; }");
      htmlParts.push("h3 { font-size: 13px; margin: 12px 0 4px 0; }");
      htmlParts.push("p { margin: 4px 0 6px 0; }");
      htmlParts.push(".page { padding: 12mm 18mm; }");
      htmlParts.push("@media screen { body { background: #e5e7eb; padding: 16px; display: flex; justify-content: center; align-items: flex-start; } .page { margin: 0 auto; width: 210mm; min-height: 297mm; box-shadow: 0 0 0.5cm rgba(15, 23, 42, 0.25); background: #ffffff; box-sizing: border-box; } }");
      htmlParts.push("@media print { body { background: #ffffff; padding: 0; display: block; } .page { margin: 0; width: auto; min-height: auto; box-shadow: none; } }");
      htmlParts.push(".page-break { page-break-before: always; break-before: page; }");
      htmlParts.push("table { border-collapse: collapse; width: 100%; margin-top: 6px; margin-bottom: 10px; }");
      htmlParts.push("th, td { border: 1px solid #ccc; padding: 4px 6px; text-align: right; font-size: 11px; }");
      htmlParts.push("th:first-child, td:first-child { text-align: left; }");
      htmlParts.push("thead th { background: #f2f2f2; }");
      htmlParts.push("h2, h3 { page-break-after: avoid; }");
      htmlParts.push("table { page-break-inside: auto; }");
      htmlParts.push("tr { page-break-inside: avoid; page-break-after: auto; }");
      htmlParts.push(".summary-table thead th { font-weight: 600; }");
      htmlParts.push(".summary-table tbody tr:first-child td { font-weight: 600; }");
      htmlParts.push(".summary-note { font-size: 11px; margin: 8px 0 12px 0; }");
      htmlParts.push(".section-divider { margin-top: 18px; border-top: 1px solid #ccc; padding-top: 10px; }");
      htmlParts.push(".phase-table { margin-top: 4px; margin-bottom: 10px; }");
      htmlParts.push(".eutrack-details-table { margin-top: 4px; margin-bottom: 10px; }");
      htmlParts.push(".muted-text { color: #555; font-size: 11px; }");
      htmlParts.push("</style>");
      htmlParts.push("</head>");
      htmlParts.push("<body>");
      htmlParts.push('<div class="page">');

      const lengthText = isFinite(L) ? fmt(L, 2) + " m" : "n/a";
      const widthText = isFinite(W) ? fmt(W, 2) + " m" : "n/a";
      const areaText = isFinite(A) ? fmt(A, 0) + " m²" : "n/a";
      const geomLabel = geomClassDisplay || "pad";

      htmlParts.push("<h1>" + tPrint("print.title") + "</h1>");
      htmlParts.push("<p>" +
        "<strong>" + tPrint("print.project") + ":</strong> " + String(projectName) + " <br>" +
        "<strong>" + tPrint("print.exported") + ":</strong> " + String(exportTimestamp) + " <br>" +
        "<strong>" + tPrint("print.surface") + ":</strong> " + String(geomLabel) + ", " + lengthText + " × " + widthText + ", A = " + areaText +
      "</p>");
      if (summaryLine) {
        htmlParts.push('<p class="summary-note">' + summaryLine + "</p>");
      }

      htmlParts.push('<table class="summary-table">');
      htmlParts.push("<thead>");
      htmlParts.push("<tr>");
      htmlParts.push("<th>" + tPrint("print.col.system") + "</th>");
      htmlParts.push("<th>" + tPrint("print.col.total_co2_t") + "</th>");
      htmlParts.push("<th>" + tPrint("print.col.co2_per_m2") + "</th>");
      htmlParts.push("<th>" + tPrint("print.col.co2_per_m2_per_year") + "</th>");
      htmlParts.push("<th>" + tPrint("print.col.delta_vs_gravel_pct") + "</th>");
      htmlParts.push("</tr>");
      htmlParts.push("</thead>");
      htmlParts.push("<tbody>");

      if (systemOrder.length === 0) {
        htmlParts.push('<tr><td colspan="5">' + tPrint("print.no_results") + "</td></tr>");
      } else {
        systemOrder.forEach(function (systemId) {
          const res = resultsBySystem[systemId];
          if (!res || typeof res !== "object" || !res.emissions) return;

          const meta = res.meta || {};
          const systemLabel = typeof meta.systemLabel === "string" && meta.systemLabel.length > 0
            ? meta.systemLabel
            : systemId;

          const totalKg = isFinite(res.emissions.total) ? Number(res.emissions.total) : NaN;
          const totalT = isFinite(totalKg) ? totalKg / 1000 : NaN;
          const perM2 = getPerM2(res);
          const perM2PerYear = getPerM2PerYear(res);

          let deltaCell = "";
          if (systemId === "gravel") {
            deltaCell = tPrint("print.reference");
          } else if (gravelPerM2ForDelta !== null && isFinite(perM2)) {
            const deltaPercent = ((perM2 - gravelPerM2ForDelta) / gravelPerM2ForDelta) * 100;
            if (isFinite(deltaPercent)) {
              const sign = deltaPercent >= 0 ? "+" : "−";
              deltaCell = sign + Math.abs(deltaPercent).toFixed(1) + " %";
            }
          }

          htmlParts.push("<tr>");
          htmlParts.push("<td>" + String(systemLabel) + "</td>");
          htmlParts.push("<td>" + fmt(totalT, 2) + "</td>");
          htmlParts.push("<td>" + fmt(perM2, 2) + "</td>");
          htmlParts.push("<td>" + fmt(perM2PerYear, 2) + "</td>");
          htmlParts.push("<td>" + deltaCell + "</td>");
          htmlParts.push("</tr>");
        });
      }

      htmlParts.push("</tbody>");
      htmlParts.push("</table>");

      // Optional diesel summary for the reference system
      let dieselLine = "";
      if (gravelRef && gravelRef.intermediates && gravelRef.intermediates.diesel) {
        const d = gravelRef.intermediates.diesel;
        const totalL = isFinite(d.total_l) ? d.total_l.toFixed(1) : null;
        const perM2L = isFinite(d.total_per_m2_l) ? d.total_per_m2_l.toFixed(3) : null;
        if (totalL !== null) {
          dieselLine = tPrint("print.diesel.total_gravel").replace("{total_l}", totalL);
          if (perM2L !== null) {
            dieselLine += " (" + perM2L + " " + tPrint("print.diesel.per_m2_suffix") + ")";
          }
          dieselLine += ".";
        }
      }
      if (dieselLine) {
        htmlParts.push("<p>" + dieselLine + "</p>");
      }

      htmlParts.push("<h2>" + tPrint("print.section.phases") + "</h2>");

      systemOrder.forEach(function (systemId) {
        const res = resultsBySystem[systemId];
        if (!res || typeof res !== "object" || !res.emissions) return;

        const meta = res.meta || {};
        const systemLabel = typeof meta.systemLabel === "string" && meta.systemLabel.length > 0
          ? meta.systemLabel
          : systemId;

        const phases = getPhaseTotals(res);
        const phaseKeys = Object.keys(phases);
        const orderedPhaseIds = [];
        const preferredOrder = ["construction", "maintenance", "removal", "material_production", "transport"];
        preferredOrder.forEach(function (phaseId) {
          if (phaseKeys.indexOf(phaseId) !== -1) orderedPhaseIds.push(phaseId);
        });
        phaseKeys
          .filter(id => preferredOrder.indexOf(id) === -1)
          .sort()
          .forEach(id => orderedPhaseIds.push(id));

        htmlParts.push("<h3>" + String(systemLabel) + "</h3>");
      htmlParts.push("<table class=\"summary-table\">");
        htmlParts.push("<thead>");
        htmlParts.push("<tr>");
        htmlParts.push("<th>" + tPrint("print.col.phase") + "</th>");
        htmlParts.push("<th>" + tPrint("print.col.co2_kg") + "</th>");
        htmlParts.push("<th>" + tPrint("print.col.co2_per_m2") + "</th>");
        htmlParts.push("</tr>");
        htmlParts.push("</thead>");
        htmlParts.push("<tbody>");

        if (orderedPhaseIds.length === 0) {
          htmlParts.push('<tr><td colspan="3">' + tPrint("print.no_phase_data") + "</td></tr>");
        } else {
          orderedPhaseIds.forEach(function (phaseId) {
            const phaseTotalKg = phases[phaseId];
            const perM2Phase = (isFinite(A) && A > 0 && isFinite(phaseTotalKg))
              ? (phaseTotalKg / A)
              : NaN;
            htmlParts.push("<tr>");
            htmlParts.push("<td>" + prettyPhaseName(phaseId) + "</td>");
            htmlParts.push("<td>" + fmt(phaseTotalKg, 0) + "</td>");
            htmlParts.push("<td>" + fmt(perM2Phase, 2) + "</td>");
            htmlParts.push("</tr>");
          });
        }

        htmlParts.push("</tbody>");
        htmlParts.push("</table>");
      });

      // EU-Track details block (if EU-Track results and intermediates are available)
      const eutrackInter =
        eutrackRef && eutrackRef.intermediates && eutrackRef.intermediates.eutrack
          ? eutrackRef.intermediates.eutrack
          : null;

      if (eutrackInter) {
        htmlParts.push('<h2 class="section-divider">' + tPrint("print.section.eutrack_details") + "</h2>");
        htmlParts.push('<table class="eutrack-details-table">');
        htmlParts.push("<tbody>");

        function pushDetailRow(label, value, unit) {
          const v = (value !== null && value !== undefined && isFinite(value))
            ? Number(value).toFixed(2)
            : "";
          htmlParts.push("<tr><td>" + label + "</td><td style=\"text-align:right;\">" + v + (unit ? " " + unit : "") + "</td></tr>");
        }

        // Layout & mats
        pushDetailRow(tPrint("print.eut.nominal_area"), eutrackInter.mats_area_nom_m2, "m²");
        pushDetailRow(tPrint("print.eut.type1"), eutrackInter.mats_type1_count, "pcs");
        pushDetailRow(tPrint("print.eut.type2"), eutrackInter.mats_type2_count, "pcs");

        // Material masses
        pushDetailRow(tPrint("print.eut.hdpe_mass"), eutrackInter.m_HDPE_total_kg, "kg");
        pushDetailRow(tPrint("print.eut.steel_mass"), eutrackInter.m_stainless_total_kg, "kg");

        // Embodied CO₂ (full life)
        pushDetailRow(tPrint("print.eut.hdpe_co2_full"), eutrackInter.E_HDPE_prod_kg, "kg CO₂");
        pushDetailRow(tPrint("print.eut.steel_co2_full"), eutrackInter.E_stainless_prod_kg, "kg CO₂");
        pushDetailRow(tPrint("print.eut.steel_logistics_co2"), eutrackInter.E_metal_logistics_kg, "kg CO₂");
        pushDetailRow(tPrint("print.eut.mats_transport_co2"), eutrackInter.E_mats_site_kg, "kg CO₂");

        // Allocated embodied emissions
        pushDetailRow(tPrint("print.eut.allocated_co2"), eutrackInter.E_embodied_alloc_kg, "kg CO₂");

        htmlParts.push("</tbody>");
        htmlParts.push("</table>");

        htmlParts.push('<p class="muted-text">' + tPrint("print.eut.note") + "</p>");
      }

      // Force methodology section onto a new page
      htmlParts.push('<div class="page-break"></div>');

      htmlParts.push("<h2>" + tPrint("print.section.method_short") + "</h2>");
      htmlParts.push("<ol>");
      htmlParts.push("<li>" + tPrint("print.method.step1") + "</li>");
      htmlParts.push("<li>" + tPrint("print.method.step2") + "</li>");
      htmlParts.push("<li>" + tPrint("print.method.step3") + "</li>");
      htmlParts.push("<li>" + tPrint("print.method.step4") + "</li>");
      htmlParts.push("<li>" + tPrint("print.method.step5") + "</li>");
      htmlParts.push("</ol>");

      htmlParts.push("<h2>" + tPrint("print.section.interpretation") + "</h2>");
      htmlParts.push("<p>" + tPrint("print.interpretation.p1") + "</p>");
      htmlParts.push("<p>" + tPrint("print.interpretation.p2") + "</p>");
      htmlParts.push("<p>" + tPrint("print.interpretation.p3") + "</p>");

      htmlParts.push("<p><small>" + tPrint("print.footer").replace("{method}", String(methodVersion)) + "</small></p>");

      htmlParts.push("</div>");

      htmlParts.push("</body>");
      htmlParts.push("</html>");

      const htmlString = htmlParts.join("\n");
      const newWin = window.open("", "_blank");
      if (!newWin) {
        alert("Could not open print window. Please allow pop-ups for this site.");
        return;
      }
      newWin.document.open();
      newWin.document.write(htmlString);
      newWin.document.close();
      newWin.focus();
    }

    function downloadPrintableSummaryPdf() {
      const scenario = buildScenarioFromDom();
      scenario.simulationType = "real_project";
      const resultsBySystem = evaluateScenario(scenario);

      const dataQuality = computeDataQuality();
      const sessionStats = getSessionStats();
      if (shouldLogAnalyticsForExport(dataQuality, sessionStats)) {
        sendAnalyticsStub(scenario, resultsBySystem, dataQuality, sessionStats);
      }

      const jsPdfCtor = (typeof window !== "undefined" && window.jspdf && window.jspdf.jsPDF)
        ? window.jspdf.jsPDF
        : null;

      if (!jsPdfCtor) {
        openPrintableSummary();
        return;
      }

      const doc = new jsPdfCtor({ orientation: "portrait", unit: "mm", format: "a4" });
      const pageWidth = doc.internal.pageSize.getWidth();
      const pageHeight = doc.internal.pageSize.getHeight();
      const marginLeft = 18;
      const marginRight = 18;
      const marginTop = 18;
      const marginBottom = 18;
      const maxWidth = pageWidth - marginLeft - marginRight;

      const projectName = scenario && typeof scenario.name === "string" && scenario.name.trim()
        ? scenario.name.trim()
        : "Untitled project";
      const exportTimestamp = scenario && typeof scenario.timestamp === "string" && scenario.timestamp
        ? scenario.timestamp
        : new Date().toISOString();

      const surface = scenario && Array.isArray(scenario.surfaces) ? scenario.surfaces[0] : null;
      const geom = surface && surface.geometry ? surface.geometry : null;
      const A = geom && isFinite(geom.A) ? geom.A : null;
      const L = geom && isFinite(geom.L) ? geom.L : null;
      const W = geom && isFinite(geom.W) ? geom.W : null;
      const geomClassDisplay = geom && geom.geomClass
        ? geom.geomClass
        : (geom && geom.aspectRatio && geom.aspectRatio >= 5 ? "road" : "pad");

      const methodVersion = scenario && typeof scenario.methodVersion === "string" && scenario.methodVersion.length > 0
        ? scenario.methodVersion
        : "n/a";

      const systemIdsRaw = resultsBySystem && typeof resultsBySystem === "object"
        ? Object.keys(resultsBySystem)
        : [];
      const systemOrder = [];
      if (systemIdsRaw.indexOf("gravel") !== -1) {
        systemOrder.push("gravel");
      }
      const otherSystems = systemIdsRaw.filter(id => id !== "gravel").sort();
      systemOrder.push(...otherSystems);

      function fmt(val, decimals) {
        return isFinite(val) ? Number(val).toFixed(decimals) : "";
      }

      function getPerM2(res) {
        if (!res || !res.emissions) return null;
        const perM2Val = res.emissions.perM2;
        if (perM2Val && typeof perM2Val === "object" && isFinite(perM2Val.total)) {
          return Number(perM2Val.total);
        }
        if (isFinite(perM2Val)) {
          return Number(perM2Val);
        }
        return null;
      }

      function getPerM2PerYear(res) {
        if (!res || !res.emissions) return null;
        const perM2PerYearVal = res.emissions.perM2PerYear;
        if (perM2PerYearVal && typeof perM2PerYearVal === "object" && isFinite(perM2PerYearVal.total)) {
          return Number(perM2PerYearVal.total);
        }
        if (isFinite(perM2PerYearVal)) {
          return Number(perM2PerYearVal);
        }
        return null;
      }

      function prettyPhaseName(id) {
        if (!id) return "";
        const withSpaces = String(id).replace(/_/g, " ");
        return withSpaces.charAt(0).toUpperCase() + withSpaces.slice(1);
      }

      function getPhaseTotals(res) {
        const phaseTotals = {};
        if (!res || !res.emissions || !res.emissions.byPhase) return phaseTotals;
        const byPhase = res.emissions.byPhase;
        Object.keys(byPhase).forEach(function (phaseId) {
          const phaseVal = byPhase[phaseId];
          if (phaseVal && typeof phaseVal === "object" && isFinite(phaseVal.total)) {
            phaseTotals[phaseId] = Number(phaseVal.total);
          } else if (isFinite(phaseVal)) {
            phaseTotals[phaseId] = Number(phaseVal);
          }
        });
        return phaseTotals;
      }

      const gravelRef = resultsBySystem && resultsBySystem.gravel ? resultsBySystem.gravel : null;
      const gravelPerM2 = getPerM2(gravelRef);
      const gravelPerM2ForDelta = isFinite(gravelPerM2) && gravelPerM2 !== 0 ? gravelPerM2 : null;
      const eutrackRef = resultsBySystem && resultsBySystem.eutrack_v1 ? resultsBySystem.eutrack_v1 : null;

      const translateFn = (typeof translate === "function") ? translate : null;
      function tPrint(key) {
        return translateFn ? translateFn(key, key) : key;
      }

      let summaryLine = "";
      if (gravelRef && eutrackRef) {
        const gravelKg = gravelRef.emissions && isFinite(gravelRef.emissions.total) ? Number(gravelRef.emissions.total) : NaN;
        const eutrackKg = eutrackRef.emissions && isFinite(eutrackRef.emissions.total) ? Number(eutrackRef.emissions.total) : NaN;
        if (isFinite(gravelKg) && gravelKg > 0 && isFinite(eutrackKg)) {
          const diffKg = eutrackKg - gravelKg;
          const pct = (diffKg / gravelKg) * 100;
          const diffT = diffKg / 1000.0;

          const key = diffKg <= 0 ? "print.summary.reduces" : "print.summary.increases";
          const directionTemplate = tPrint(key);
          const durationText = tPrint("print.summary.duration.generic");

          summaryLine = directionTemplate
            .replace("{delta_t}", Math.abs(diffT).toFixed(2))
            .replace("{delta_pct}", Math.abs(pct).toFixed(1))
            .replace("{duration}", durationText);
        }
      }

      let y = marginTop;

      const lengthText = isFinite(L) ? fmt(L, 2) + " m" : "n/a";
      const widthText = isFinite(W) ? fmt(W, 2) + " m" : "n/a";
      const areaText = isFinite(A) ? fmt(A, 0) + " m²" : "n/a";
      const geomLabel = geomClassDisplay || "pad";

      doc.setFont("helvetica", "bold");
      doc.setFontSize(12);
      doc.text(tPrint("print.title"), marginLeft, y);
      y += 7;

      doc.setFont("helvetica", "normal");
      doc.setFontSize(9);
      doc.text(tPrint("print.project") + ": " + String(projectName), marginLeft, y);
      y += 4;
      doc.text(tPrint("print.exported") + ": " + String(exportTimestamp), marginLeft, y);
      y += 4;
      doc.text(
        tPrint("print.surface") + ": " +
        String(geomLabel) + ", " + lengthText + " × " + widthText + ", A = " + areaText,
        marginLeft,
        y
      );
      y += 6;

      if (summaryLine) {
        const lines = doc.splitTextToSize(summaryLine, maxWidth);
        doc.setFontSize(9);
        doc.text(lines, marginLeft, y);
        y += lines.length * 4 + 2;
      }

      const systemsBody = [];

      if (systemOrder.length === 0) {
        systemsBody.push([tPrint("print.no_results"), "", "", "", ""]);
      } else {
        systemOrder.forEach(function (systemId) {
          const res = resultsBySystem[systemId];
          if (!res || typeof res !== "object" || !res.emissions) return;

          const meta = res.meta || {};
          const systemLabel = typeof meta.systemLabel === "string" && meta.systemLabel.length > 0
            ? meta.systemLabel
            : systemId;

          const totalKg = isFinite(res.emissions.total) ? Number(res.emissions.total) : NaN;
          const totalT = isFinite(totalKg) ? totalKg / 1000 : NaN;
          const perM2 = getPerM2(res);
          const perM2PerYear = getPerM2PerYear(res);

          let deltaCell = "";
          if (systemId === "gravel") {
            deltaCell = tPrint("print.reference");
          } else if (gravelPerM2ForDelta !== null && isFinite(perM2)) {
            const deltaPercent = ((perM2 - gravelPerM2ForDelta) / gravelPerM2ForDelta) * 100;
            if (isFinite(deltaPercent)) {
              const sign = deltaPercent >= 0 ? "+" : "−";
              deltaCell = sign + Math.abs(deltaPercent).toFixed(1) + " %";
            }
          }

          systemsBody.push([
            String(systemLabel),
            fmt(totalT, 2),
            fmt(perM2, 2),
            fmt(perM2PerYear, 2),
            deltaCell
          ]);
        });
      }

      if (doc.autoTable) {
        doc.autoTable({
          startY: y,
          margin: { left: marginLeft, right: marginRight },
          head: [[
            tPrint("print.col.system"),
            tPrint("print.col.total_co2_t"),
            tPrint("print.col.co2_per_m2"),
            tPrint("print.col.co2_per_m2_per_year"),
            tPrint("print.col.delta_vs_gravel_pct")
          ]],
          body: systemsBody,
          styles: { fontSize: 8, cellPadding: 1.5 },
          headStyles: { fillColor: [230, 240, 250], textColor: 0, fontStyle: "bold" }
        });
        y = doc.autoTable.previous.finalY + 4;
      }

      let dieselLine = "";
      if (gravelRef && gravelRef.intermediates && gravelRef.intermediates.diesel) {
        const d = gravelRef.intermediates.diesel;
        const totalL = isFinite(d.total_l) ? d.total_l.toFixed(1) : null;
        const perM2L = isFinite(d.total_per_m2_l) ? d.total_per_m2_l.toFixed(3) : null;
        if (totalL !== null) {
          dieselLine = tPrint("print.diesel.total_gravel").replace("{total_l}", totalL);
          if (perM2L !== null) {
            dieselLine += " (" + perM2L + " " + tPrint("print.diesel.per_m2_suffix") + ")";
          }
          dieselLine += ".";
        }
      }
      if (dieselLine) {
        const dieselLines = doc.splitTextToSize(dieselLine, maxWidth);
        doc.setFontSize(8);
        doc.text(dieselLines, marginLeft, y);
        y += dieselLines.length * 4 + 2;
      }

      if (y > pageHeight - marginBottom - 40 && doc.autoTable) {
        doc.addPage();
        y = marginTop;
      }

      doc.setFont("helvetica", "bold");
      doc.setFontSize(11);
      doc.text(tPrint("print.section.phases"), marginLeft, y);
      y += 5;

      systemOrder.forEach(function (systemId) {
        const res = resultsBySystem[systemId];
        if (!res || typeof res !== "object" || !res.emissions) return;

        const meta = res.meta || {};
        const systemLabel = typeof meta.systemLabel === "string" && meta.systemLabel.length > 0
          ? meta.systemLabel
          : systemId;

        const phases = getPhaseTotals(res);
        const phaseKeys = Object.keys(phases);
        const orderedPhaseIds = [];
        const preferredOrder = ["construction", "maintenance", "removal", "material_production", "transport"];
        preferredOrder.forEach(function (phaseId) {
          if (phaseKeys.indexOf(phaseId) !== -1) orderedPhaseIds.push(phaseId);
        });
        phaseKeys.forEach(function (phaseId) {
          if (orderedPhaseIds.indexOf(phaseId) === -1) orderedPhaseIds.push(phaseId);
        });

        if (y > pageHeight - marginBottom - 40 && doc.autoTable) {
          doc.addPage();
          y = marginTop;
        }

        doc.setFont("helvetica", "bold");
        doc.setFontSize(10);
        doc.text(String(systemLabel), marginLeft, y);
        y += 4;

        const body = [];

        if (orderedPhaseIds.length === 0) {
          body.push([tPrint("print.no_phase_data"), "", ""]);
        } else {
          orderedPhaseIds.forEach(function (phaseId) {
            const phaseTotalKg = phases[phaseId];
            const perM2Phase = (isFinite(A) && A > 0 && isFinite(phaseTotalKg))
              ? (phaseTotalKg / A)
              : NaN;
            body.push([
              prettyPhaseName(phaseId),
              fmt(phaseTotalKg, 0),
              fmt(perM2Phase, 2)
            ]);
          });
        }

        if (doc.autoTable) {
          doc.autoTable({
            startY: y,
            margin: { left: marginLeft, right: marginRight },
            head: [[
              tPrint("print.col.phase"),
              tPrint("print.col.co2_kg"),
              tPrint("print.col.co2_per_m2")
            ]],
            body,
            styles: { fontSize: 8, cellPadding: 1.5 },
            headStyles: { fillColor: [242, 242, 242], textColor: 0, fontStyle: "bold" }
          });
          y = doc.autoTable.previous.finalY + 4;
        }
      });

      const eutrackInter =
        eutrackRef && eutrackRef.intermediates && eutrackRef.intermediates.eutrack
          ? eutrackRef.intermediates.eutrack
          : null;

      if (eutrackInter && doc.autoTable) {
        if (y > pageHeight - marginBottom - 60) {
          doc.addPage();
          y = marginTop;
        }

        doc.setFont("helvetica", "bold");
        doc.setFontSize(11);
        doc.text(tPrint("print.section.eutrack_details"), marginLeft, y);
        y += 5;

        function detailRow(label, value, unit) {
          const v = (value !== null && value !== undefined && isFinite(value))
            ? Number(value).toFixed(2)
            : "";
          return [label, v + (unit ? " " + unit : "")];
        }

        const body = [];
        body.push(detailRow(tPrint("print.eut.nominal_area"), eutrackInter.mats_area_nom_m2, "m²"));
        body.push(detailRow(tPrint("print.eut.type1"), eutrackInter.mats_type1_count, "pcs"));
        body.push(detailRow(tPrint("print.eut.type2"), eutrackInter.mats_type2_count, "pcs"));
        body.push(detailRow(tPrint("print.eut.hdpe_mass"), eutrackInter.m_HDPE_total_kg, "kg"));
        body.push(detailRow(tPrint("print.eut.steel_mass"), eutrackInter.m_stainless_total_kg, "kg"));
        body.push(detailRow(tPrint("print.eut.hdpe_co2_full"), eutrackInter.E_HDPE_prod_kg, "kg CO₂"));
        body.push(detailRow(tPrint("print.eut.steel_co2_full"), eutrackInter.E_stainless_prod_kg, "kg CO₂"));
        body.push(detailRow(tPrint("print.eut.steel_logistics_co2"), eutrackInter.E_metal_logistics_kg, "kg CO₂"));
        body.push(detailRow(tPrint("print.eut.mats_transport_co2"), eutrackInter.E_mats_site_kg, "kg CO₂"));
        body.push(detailRow(tPrint("print.eut.allocated_co2"), eutrackInter.E_embodied_alloc_kg, "kg CO₂"));

        doc.autoTable({
          startY: y,
          margin: { left: marginLeft, right: marginRight },
          body,
          theme: "plain",
          styles: { fontSize: 8, cellPadding: 1.5 }
        });
        y = doc.autoTable.previous.finalY + 4;

        const eutNoteLines = doc.splitTextToSize(tPrint("print.eut.note"), maxWidth);
        doc.setFont("helvetica", "normal");
        doc.setFontSize(8);
        doc.text(eutNoteLines, marginLeft, y);
        y += eutNoteLines.length * 4 + 2;
      }

      doc.addPage();
      y = marginTop;

      doc.setFont("helvetica", "bold");
      doc.setFontSize(11);
      doc.text(tPrint("print.section.method_short"), marginLeft, y);
      y += 5;

      doc.setFont("helvetica", "normal");
      doc.setFontSize(9);

      const methodSteps = [
        tPrint("print.method.step1"),
        tPrint("print.method.step2"),
        tPrint("print.method.step3"),
        tPrint("print.method.step4"),
        tPrint("print.method.step5")
      ];

      methodSteps.forEach(function (step) {
        const text = "• " + step;
        const lines = doc.splitTextToSize(text, maxWidth);
        if (y + lines.length * 4 > pageHeight - marginBottom) {
          doc.addPage();
          y = marginTop;
        }
        doc.text(lines, marginLeft, y);
        y += lines.length * 4 + 2;
      });

      y += 4;
      doc.setFont("helvetica", "bold");
      doc.setFontSize(11);
      doc.text(tPrint("print.section.interpretation"), marginLeft, y);
      y += 5;

      doc.setFont("helvetica", "normal");
      doc.setFontSize(9);
      const interpParagraphs = [
        tPrint("print.interpretation.p1"),
        tPrint("print.interpretation.p2"),
        tPrint("print.interpretation.p3")
      ];

      interpParagraphs.forEach(function (p) {
        const lines = doc.splitTextToSize(p, maxWidth);
        if (y + lines.length * 4 > pageHeight - marginBottom) {
          doc.addPage();
          y = marginTop;
        }
        doc.text(lines, marginLeft, y);
        y += lines.length * 4 + 2;
      });

      const footerText = "Methodology version: " + String(methodVersion);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(7);
      doc.text(footerText, marginLeft, pageHeight - 6);

      const fileNameSafe = "Temporary-surface-CO2-summary.pdf";
      doc.save(fileNameSafe);
    }

    function resetToDefaults() {
      // Reset only advanced parameters (inputs within the advanced section)
      const advanced = document.getElementById("advanced");
      if (advanced) {
        const advInputs = advanced.querySelectorAll("input, select, textarea");
        advInputs.forEach(function (el) {
          if (el.type === "checkbox" || el.type === "radio") {
            el.checked = el.defaultChecked;
          } else {
            el.value = el.defaultValue;
          }
        });
      }

      // Reset surface type (geometry mode) radios to their HTML defaults
      const geomRadios = document.querySelectorAll('input[name="geometry_mode"]');
      geomRadios.forEach(function (el) {
        el.checked = el.defaultChecked;
      });
      geomOverride = false;
      updateGeomClassAuto();

      // Reset geotextile toggle to its default state and sync hidden input/label
      const usageGeoToggle = document.getElementById("UsageGeo_toggle");
      if (usageGeoToggle) {
        usageGeoToggle.checked = usageGeoToggle.defaultChecked;
        syncUsageGeoToggle();
        updateUsageGeoLabel();
      }

      // Recompute everything with restored defaults
      recalc();
    }

    function submitFeedback() {
      const textEl = document.getElementById("feedback_text");
      const emailEl = document.getElementById("feedback_email");

      if (!textEl) {
        return;
      }

      const message = (textEl.value || "").trim();
      const email = emailEl ? (emailEl.value || "").trim() : "";

      if (!message) {
        alert("Please enter some feedback before submitting.");
        return;
      }

      const scenario = buildScenarioFromDom();
      const resultsBySystem = evaluateScenario(scenario);

      // Use existing data quality indicator logic if available
      let dataQualityCategory = null;
      try {
        const q = computeDataQuality();
        if (q && q.category) {
          dataQualityCategory = q.category;
        }
      } catch (e) {
        dataQualityCategory = null;
      }

      const simType = typeof scenario.simulationType === "string" ? scenario.simulationType : "exploration";
      const methodVersion = typeof scenario.methodVersion === "string" ? scenario.methodVersion : "";
      const timestamp = new Date().toISOString();

      const feedbackPayload = {
        type: "feedback_stub",
        timestamp: timestamp,
        message: message,
        email: email || null,
        simulationType: simType,
        methodVersion: methodVersion,
        dataQualityCategory: dataQualityCategory,
        scenarioId: scenario.id || null
      };

      // Stub: only log to console for now.
      console.log("FEEDBACK_STUB_PAYLOAD", feedbackPayload);

      alert("Thank you for your feedback! (In this version, it is only stored locally for testing.)");

      // Optionally clear the textarea (but leave email in case user sends multiple messages)
      textEl.value = "";
    }

    function applyProjectObject(project) {
      if (!project || typeof project !== "object") return;

      // --- Scenario-aware systemId restore ---
      let importedSystemId = null;

      // Prefer scenario.systemSelections if present and valid.
      if (project.scenario && typeof project.scenario === "object") {
        const scenario = project.scenario;
        if (Array.isArray(scenario.systemSelections) && scenario.systemSelections.length > 0) {
          const firstSel = scenario.systemSelections[0];
          if (firstSel && typeof firstSel.systemId === "string" && firstSel.systemId.length > 0) {
            importedSystemId = firstSel.systemId;
          }
        }
      }

      // Fallback to flat project.systemId if scenario did not provide one.
      if (!importedSystemId && project && typeof project.systemId === "string" && project.systemId.length > 0) {
        importedSystemId = project.systemId;
      }

      // Finally, default to the app default if nothing found.
      if (importedSystemId) {
        currentSystemId = importedSystemId;
      } else {
        currentSystemId = DEFAULT_SYSTEM_ID;
      }

      // --- Geometry override / class ---
      if (project.geomClass) geomClass = project.geomClass;
      if (typeof project.geomOverride === "boolean") geomOverride = project.geomOverride;

      // --- Restore flat form fields (backward compatible) ---
      PROJECT_FIELDS.forEach(id => {
        if (!(id in project)) return;
        const el = document.getElementById(id);
        if (!el) return;
        if (el.type === "checkbox") {
          el.checked = !!project[id];
        } else {
          el.value = project[id];
        }
      });

      // --- UsageGeo toggle sync ---
      const usageVal = project.UsageGeo;
      const usageToggle = document.getElementById("UsageGeo_toggle");
      if (usageToggle && usageVal !== undefined) {
        usageToggle.checked = Number(usageVal) === 1;
        syncUsageGeoToggle();
        updateUsageGeoLabel();
      }

      // --- Geometry mode radios ---
      const roadRadio = document.querySelector('input[name="geometry_mode"][value="road"]');
      const padRadio = document.querySelector('input[name="geometry_mode"][value="pad"]');
      if (geomOverride) {
        if (geomClass === "road" && roadRadio) roadRadio.checked = true;
        if (geomClass === "pad" && padRadio) padRadio.checked = true;
      } else {
        updateGeomClassAuto();
      }

      // --- Use-case radio ---
      if (project.usecase) {
        const uc = document.querySelector(`input[name="usecase"][value="${project.usecase}"]`);
        if (uc) uc.checked = true;
      }

      // --- Project name / title ---
      if (project.project_name !== undefined) {
        const pn = document.getElementById("project_name");
        if (pn) pn.value = project.project_name;
      }
      updateProjectTitle();

      // --- Recalculate ---
      recalc();
    }

    function exportProject() {
      const project = buildProjectObject();
      const json = JSON.stringify(project, null, 2);
      const blob = new Blob([json], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      const now = new Date();
      const pad = (n) => n.toString().padStart(2, "0");
      const filename = `gravel_project_${now.getFullYear()}${pad(now.getMonth()+1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}.json`;
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }

    function importProject() {
      const fileInput = document.getElementById("import_project_file");
      if (fileInput) fileInput.click();
    }

    function updateProjectTitle() {
      const pn = document.getElementById("project_name");
      const titleEl = document.getElementById("app_title");
      const baseTitle = translate("app.title", "Temporary surface CO₂ comparison tool");
      if (!titleEl) return;
      const name = pn ? pn.value.trim() : "";
      titleEl.textContent = name ? `${name} – ${baseTitle}` : baseTitle;
    }

    function handleSecretClick() {
      secretClickCount += 1;
      const panel = document.getElementById("expert_methodology");
      if (secretClickCount === 1) {
        if (secretClickTimer) clearTimeout(secretClickTimer);
        secretClickTimer = setTimeout(() => {
          secretClickCount = 0;
          secretClickTimer = null;
        }, 2500);
      }
      if (secretClickCount >= 5) {
        if (secretClickTimer) {
          clearTimeout(secretClickTimer);
          secretClickTimer = null;
        }
        secretClickCount = 0;
        if (panel) {
          panel.style.display = panel.style.display === "none" ? "block" : "none";
        }
      }
    }

    function toggleAdvanced() {
      const adv = document.getElementById("advanced");
      const toggle = document.getElementById("toggle-advanced");
      const isOpen = adv.style.display === "block";
      adv.style.display = isOpen ? "none" : "block";
      toggle.classList.toggle("open", !isOpen);
    }

    function toggleInfo(id) {
      const el = document.getElementById(id);
      if (!el) return;
      const visible = el.style.display === "block";
      el.style.display = visible ? "none" : "block";
    }
    if (typeof window !== "undefined") {
      window.toggleInfo = toggleInfo;
    }

    function toggleMethodology() {
      const el = document.getElementById("methodology");
      const toggle = document.getElementById("toggle-methodology");
      const isOpen = el.style.display === "block";
      el.style.display = isOpen ? "none" : "block";
      toggle.classList.toggle("open", !isOpen);
    }

    function toggleBiblio() {
      const el = document.getElementById("biblio");
      const toggle = document.getElementById("toggle-biblio");
      const isOpen = el.style.display === "block";
      el.style.display = isOpen ? "none" : "block";
      toggle.classList.toggle("open", !isOpen);
    }

    function buildSurfaceFromDom() {
      clampAggregateShares();
      // --- Aggregate origin densities ---
      const rhoVirgin = parseNumber("rho_agg_virgin") || 1.8;
      const rhoReused = parseNumber("rho_agg_reused") || rhoVirgin;
      const rhoRecycled = parseNumber("rho_agg_recycled") || rhoVirgin;

      const shareReusedPct = parseNumber("share_reused_pct");
      const shareRecycledPct = parseNumber("share_recycled_pct");
      let reusedFrac = isFinite(shareReusedPct) ? Math.max(0, Math.min(100, shareReusedPct)) / 100 : 0;
      let recycledFrac = isFinite(shareRecycledPct) ? Math.max(0, Math.min(100, shareRecycledPct)) / 100 : 0;
      const sumFrac = reusedFrac + recycledFrac;
      if (sumFrac > 1) {
        const scale = 1 / sumFrac;
        reusedFrac *= scale;
        recycledFrac *= scale;
      }
      const virginFrac = Math.max(0, 1 - reusedFrac - recycledFrac);

      const rhoEffective =
        (virginFrac * rhoVirgin) +
        (reusedFrac * rhoReused) +
        (recycledFrac * rhoRecycled);

      const rhoGravelEffective = isFinite(rhoEffective) && rhoEffective > 0 ? rhoEffective : 1.8;

      const rhoGravelInput = document.getElementById("rho_gravel");
      if (rhoGravelInput) {
        rhoGravelInput.value = rhoGravelEffective.toFixed(2);
      }
      // --- Geometry & duration ---
      const L = parseNumber("L");
      const W = parseNumber("W");
      const Tcm = parseNumber("T");         // gravel thickness [cm]
      const Tsoilcm = parseNumber("Tsoil"); // soil stripping depth [cm]
      const D = parseNumber("D");           // duration [months]

      const A = (L > 0 && W > 0) ? (L * W) : 0;
      const aspectRatio = (L > 0 && W > 0) ? Math.max(L, W) / Math.min(L, W) : 1;

      const geometry = {
        kind: "rectangle",
        L,
        W,
        A,
        aspectRatio,
        geomClass,
        geomOverride
      };

      // --- Emission factors ---
      const emissionFactors = {
        EFdiesel: parseNumber("EFdiesel"),
        EFtrans_tkm: parseNumber("EFtrans_tkm")
      };

      // --- EU-Track system parameters ---
      const eutrackParams = {
        // One-way truck distance from EU-Track storage/manufacturing to site.
        // Default matches engine.systems default (200 km).
        d_mats_truck_km: parseNumberWithFallback("EUT_d_mats_truck_km", 200)
      };

      // --- Gravel parameters ---
      const EF_agg_prod_virgin_kgCO2_per_t = parseNumber("EF_agg_prod_virgin_kgCO2_per_t");
      const EF_agg_prod_reused_kgCO2_per_t = parseNumberWithFallback("EF_agg_prod_reused_kgCO2_per_t", EF_agg_prod_virgin_kgCO2_per_t);
      const EF_agg_prod_recycled_kgCO2_per_t = parseNumberWithFallback("EF_agg_prod_recycled_kgCO2_per_t", EF_agg_prod_virgin_kgCO2_per_t);
      const gravelParams = {
        Tcm,
        rho_gravel: rhoGravelEffective,
        EF_agg_prod_virgin_kgCO2_per_t,
        dgravel_in: parseNumber("dgravel_in"),
        Fbuild_km: parseNumber("Fbuild_km"),
        share_reused_pct: parseNumber("share_reused_pct"),
        share_recycled_pct: parseNumber("share_recycled_pct"),
        EF_agg_prod_reused_kgCO2_per_t,
        EF_agg_prod_recycled_kgCO2_per_t,
        d_gravel_reused_km: parseNumber("d_gravel_reused_km"),
        d_gravel_recycled_km: parseNumber("d_gravel_recycled_km")
      };

      // --- Soil parameters ---
      const soilParams = {
        Tsoilcm,
        rho_soil: parseNumber("rho_soil"),
        dsoil_out: parseNumber("dsoil_out"),
        Fsoil_strip_m3: parseNumber("Fsoil_strip_m3"),
        Fsoil_spread_m3: parseNumber("Fsoil_spread_m3")
      };

      // --- Geotextile & no-geo params ---
      const geoParams = {
        UsageGeo: parseNumber("UsageGeo"),
        foverlap: parseNumber("foverlap"),
        SideWrap_cm: parseNumber("SideWrap_cm"),
        mgeo_areal: parseNumber("mgeo_areal"),
        EFgeo_prod: parseNumber("EFgeo_prod"),
        dgeo: parseNumber("dgeo"),
        DeltaT_mixed_no_geo: parseNumber("DeltaT_mixed_no_geo"),
        f_soil_replace_no_geo: parseNumber("f_soil_replace_no_geo"),
        k_removal_no_geo: parseNumber("k_removal_no_geo")
      };

      // --- Maintenance params ---
      const maintParams = {
        grader_width: parseNumber("grader_width"),
        Fmaint_cycle: parseNumber("Fmaint_cycle"),
        Nmaint: parseNumber("Nmaint"),
        pextra: parseNumber("pextra")
      };

      // --- Removal params ---
      const removalParams = {
        fremoved: parseNumber("fremoved"),
        Frem_gravel_km: parseNumber("Frem_gravel_km"),
        dgravel_out: parseNumber("dgravel_out"),
        k_removal_no_geo: parseNumber("k_removal_no_geo")
      };

      // --- Use-case & name ---
      const useCase = currentUseCaseMode;
      const projectNameInput = document.getElementById("project_name");
      const name = projectNameInput ? projectNameInput.value.trim() : "Surface 1";

      return {
        id: "surface-1",
        name,
        geometry,
        useCase,
        durationMonths: D,
        gravelParams,
        soilParams,
        geoParams,
        maintParams,
        removalParams,
        emissionFactors,
        systemParams: eutrackParams
      };
    }

    function buildScenarioFromDom() {
      const surface = buildSurfaceFromDom();
      const projectNameInput = document.getElementById("project_name");
      const scenarioName = projectNameInput ? projectNameInput.value.trim() : "";
      const name = scenarioName || "Scenario 1";

      const timestamp = new Date().toISOString();

      // Prefer the global CO₂ calculator method version if exposed; otherwise use a safe fallback.
      let methodVersion = "CO2_calculator_v0.5";
      if (typeof window !== "undefined") {
        if (typeof window.CO2_CALCULATOR_METHOD_VERSION === "string") {
          methodVersion = window.CO2_CALCULATOR_METHOD_VERSION;
        } else if (typeof window.GRAVEL_METHOD_VERSION === "string") {
          // Fallback for older scenarios / backwards compatibility.
          methodVersion = window.GRAVEL_METHOD_VERSION;
        }
      }

      const scenarioId = "scenario-1";

      let simulationType = "exploration";

      const systemSelections = ACTIVE_SYSTEM_IDS.map(function (systemId) {
        return {
          surfaceId: surface.id,
          systemId: systemId
        };
      });

      const scenario = {
        type: "scenario",
        version: PROJECT_VERSION,
        id: scenarioId,
        name,
        timestamp,
        methodVersion,
        simulationType,
        surfaces: [surface],
        systemSelections: systemSelections
      };

      return scenario;
    }

    function evaluateScenario(scenario) {
      const resultsBySystem = {};

      if (!scenario || typeof scenario !== "object") {
        console.error("evaluateScenario called without a valid scenario.");
        return resultsBySystem;
      }

      const surfaces = Array.isArray(scenario.surfaces) ? scenario.surfaces : [];
      const selections = Array.isArray(scenario.systemSelections) ? scenario.systemSelections : [];

      if (surfaces.length === 0 || selections.length === 0) {
        console.warn("evaluateScenario: scenario has no surfaces or no systemSelections.");
        return resultsBySystem;
      }

      const surfaceMap = {};
      surfaces.forEach(surface => {
        if (surface && typeof surface.id === "string") {
          surfaceMap[surface.id] = surface;
        }
      });

      const calcFn = (typeof window !== "undefined") ? window.calculateSystem : null;

      selections.forEach(selection => {
        if (!selection || typeof selection.surfaceId !== "string" || typeof selection.systemId !== "string") {
          return;
        }
        const surface = surfaceMap[selection.surfaceId];
        if (!surface) {
          console.warn("evaluateScenario: no surface found for surfaceId:", selection.surfaceId);
          return;
        }
        if (typeof calcFn !== "function") {
          console.error("evaluateScenario: calculateSystem is not available.");
          return;
        }

        const result = calcFn(selection.systemId, surface);
        if (!result || typeof result !== "object") {
          console.warn("evaluateScenario: no result returned for systemId:", selection.systemId);
          return;
        }

        resultsBySystem[selection.systemId] = result;
      });

      return resultsBySystem;
    }

    // Developer helper: run a small sanity grid for EU-Track vs gravel over project duration.
    // This does not affect normal UI; it only logs results to the console when explicitly called.
    function runEutrackSanityScenarios() {
      if (typeof window === "undefined" || typeof window.calculateSystem !== "function") {
        console.error("runEutrackSanityScenarios: calculateSystem is not available.");
        return;
      }

      // Build a base surface from the current form to use geometry and parameters.
      const baseSurface = buildSurfaceFromDom();
      if (!baseSurface || !baseSurface.geometry || !(baseSurface.geometry.A > 0)) {
        console.error("runEutrackSanityScenarios: base surface or geometry is invalid.");
        return;
      }

      const area = baseSurface.geometry.A;
      const durations = [3, 6, 12, 24, 36, 60, 120]; // months
      const systemIds = ["gravel", "eutrack_v1"];

      console.group("EU-Track vs gravel – sanity grid (per m²)");
      console.log("Base geometry:", {
        L: baseSurface.geometry.L,
        W: baseSurface.geometry.W,
        area_m2: area,
        useCase: baseSurface.useCase
      });

      durations.forEach(D => {
        const surface = Object.assign({}, baseSurface, { durationMonths: D });

        const results = {};
        systemIds.forEach(systemId => {
          try {
            const r = window.calculateSystem(systemId, surface);
            results[systemId] = r && typeof r === "object" ? r : null;
          } catch (err) {
            console.error("Error calculating system", systemId, "for D =", D, err);
            results[systemId] = null;
          }
        });

        function perM2(result) {
          if (!result || !result.emissions || !isFinite(result.emissions.total_kgCO2)) {
            return NaN;
          }
          return area > 0 ? result.emissions.total_kgCO2 / area : NaN;
        }

        function totalT(result) {
          if (!result || !result.emissions || !isFinite(result.emissions.total_kgCO2)) {
            return NaN;
          }
          return result.emissions.total_kgCO2 / 1000.0;
        }

        const gravelRes = results["gravel"];
        const eutrackRes = results["eutrack_v1"];

        const gravel_kg_m2 = perM2(gravelRes);
        const eutrack_kg_m2 = perM2(eutrackRes);

        const delta_kg_m2 = (isFinite(gravel_kg_m2) && isFinite(eutrack_kg_m2))
          ? (eutrack_kg_m2 - gravel_kg_m2)
          : NaN;

        const delta_pct = (isFinite(gravel_kg_m2) && gravel_kg_m2 !== 0 && isFinite(eutrack_kg_m2))
          ? ((eutrack_kg_m2 / gravel_kg_m2) - 1) * 100
          : NaN;

        console.log({
          duration_months: D,
          gravel_total_t: totalT(gravelRes),
          gravel_kgCO2_per_m2: gravel_kg_m2,
          eutrack_total_t: totalT(eutrackRes),
          eutrack_kgCO2_per_m2: eutrack_kg_m2,
          delta_kgCO2_per_m2: delta_kg_m2,
          delta_percent_vs_gravel: delta_pct
        });
      });

      console.groupEnd();
    }

    function buildAnalyticsPayload(scenario, resultsBySystem) {
      if (!scenario || typeof scenario !== "object") {
        return null;
      }

      const simulationType = typeof scenario.simulationType === "string" ? scenario.simulationType : "exploration";
      const methodVersion = typeof scenario.methodVersion === "string" ? scenario.methodVersion : "";
      const timestamp = typeof scenario.timestamp === "string" ? scenario.timestamp : new Date().toISOString();

      const surfaces = Array.isArray(scenario.surfaces) ? scenario.surfaces : [];
      const surfaceSummaries = surfaces.map(function (s) {
        const geom = s && s.geometry ? s.geometry : {};
        const A = isFinite(geom.A) ? geom.A : null;
        const L = isFinite(geom.L) ? geom.L : null;
        const W = isFinite(geom.W) ? geom.W : null;
        const r = isFinite(geom.aspectRatio) ? geom.aspectRatio : null;
        const geomClass = geom.geomClass || s.geomClass || null;

        return {
          area_m2: A,
          length_m: L,
          width_m: W,
          aspectRatio: r,
          geomClass: geomClass
        };
      });

      const systems = [];
      if (resultsBySystem && typeof resultsBySystem === "object") {
        Object.keys(resultsBySystem).forEach(function (systemId) {
          const res = resultsBySystem[systemId];
          if (!res || typeof res !== "object" || !res.emissions) return;

          const meta = res.meta || {};
          const systemLabel = typeof meta.systemLabel === "string" ? meta.systemLabel : systemId;

          const totalKg = isFinite(res.emissions.total) ? res.emissions.total : null;
          const totalT = isFinite(totalKg) ? totalKg / 1000 : null;

          let perM2 = null;
          if (res.emissions.perM2 && isFinite(res.emissions.perM2.total)) {
            perM2 = res.emissions.perM2.total;
          }

          systems.push({
            systemId: systemId,
            systemLabel: systemLabel,
            totalCo2_kg: totalKg,
            totalCo2_t: totalT,
            co2_per_m2_kg: perM2
          });
        });
      }

      return {
        type: "analytics_stub",
        timestamp: timestamp,
        simulationType: simulationType,
        methodVersion: methodVersion,
        surfaceCount: surfaceSummaries.length,
        surfaces: surfaceSummaries,
        systems: systems
      };
    }

    function sendAnalyticsStub(scenario, resultsBySystem, dataQuality, sessionStats) {
      const simType = typeof scenario.simulationType === "string" ? scenario.simulationType : "exploration";
      if (simType !== "real_project") {
        return;
      }

      const payload = buildAnalyticsPayload(scenario, resultsBySystem);
      if (!payload) return;

      payload.dataQuality = dataQuality || null;
      payload.sessionStats = sessionStats || null;

      // Stub: only log to console in this version.
      console.log("[analytics_stub] Would send analytics payload:", payload);
    }

    // Adapter: DOM -> Surface -> Engine -> DOM
    function recalc() {
      SESSION_INTERACTION_COUNT += 1;
      syncUsageGeoToggle();

      // Geometry override / auto classification
      const L_geom = parseNumber("L");
      const W_geom = parseNumber("W");
      const aspectRatioGeom = (L_geom > 0 && W_geom > 0) ? (Math.max(L_geom, W_geom) / Math.min(L_geom, W_geom)) : 1;
      if (!geomOverride) {
        geomClass = (aspectRatioGeom >= 5) ? "road" : "pad";
        const roadRadio = document.querySelector('input[name="geometry_mode"][value="road"]');
        const padRadio = document.querySelector('input[name="geometry_mode"][value="pad"]');
        if (geomClass === "road" && roadRadio) roadRadio.checked = true;
        if (geomClass === "pad" && padRadio) padRadio.checked = true;
      } else {
        const roadRadio = document.querySelector('input[name="geometry_mode"][value="road"]');
        const padRadio = document.querySelector('input[name="geometry_mode"][value="pad"]');
        if (roadRadio && roadRadio.checked) geomClass = "road";
        if (padRadio && padRadio.checked) geomClass = "pad";
      }

      // Derived read-only fields
      const grader_width = parseNumber("grader_width") || 2.5;
      const Fbuild_km = parseNumber("Fbuild_km");
      const Fbuild_m2_input = document.getElementById("Fbuild_m2");
      const Fbuild_m2_derived = Fbuild_km / (1000 * 2.5);
      if (Fbuild_m2_input) {
        Fbuild_m2_input.value = Fbuild_m2_derived.toFixed(3);
        Fbuild_m2_input.readOnly = true;
      }
      const Fmaint_cycle = parseNumber("Fmaint_cycle");
      const Fmaint_m2_input = document.getElementById("Fmaint_m2");
      const Fmaint_m2_derived = (grader_width > 0) ? (Fmaint_cycle / (1000 * grader_width)) : 0;
      if (Fmaint_m2_input) {
        Fmaint_m2_input.value = Fmaint_m2_derived.toFixed(4);
        Fmaint_m2_input.readOnly = true;
      }
      const Frem_gravel_km = parseNumber("Frem_gravel_km");
      const Frem_gravel_m2_input = document.getElementById("Frem_gravel_m2");
      const Frem_gravel_m2_derived = Frem_gravel_km / (1000 * 2.5);
      if (Frem_gravel_m2_input) {
        Frem_gravel_m2_input.value = Frem_gravel_m2_derived.toFixed(3);
        Frem_gravel_m2_input.readOnly = true;
      }

      const scenario = buildScenarioFromDom();
      const resultsBySystem = evaluateScenario(scenario);

      const result = resultsBySystem[currentSystemId];

      if (!result) {
        console.error("No calculation result found for systemId:", currentSystemId, "— aborting recalc.");
        return;
      }

      // Update informational displays
      const DeltaT_eff_display = document.getElementById("DeltaT_eff_display");
      if (DeltaT_eff_display) {
        const val = result.intermediates.DeltaT_eff_cm || 0;
        DeltaT_eff_display.textContent = val > 0 ? val.toFixed(1) : "0.0";
      }
      const fReplaceDisplay = document.getElementById("f_replace_eff_display");
      if (fReplaceDisplay) {
        const val = result.intermediates.f_replace_eff || 0;
        fReplaceDisplay.textContent = val > 0 ? val.toFixed(1) : "0.0";
      }
      const noGeoSection = document.getElementById("no-geo-effects");
      if (noGeoSection) {
        // Show the no-geotextile section only when UsageGeo < 0.5 (i.e. “no geotextile” case)
        const usageGeoVal = parseNumber("UsageGeo");
        noGeoSection.style.display = usageGeoVal < 0.5 ? "block" : "none";
      }

      const emissions = result.emissions.byPhase;
      const CO2_init_kg = emissions.construction;
      const CO2_soil_kg = emissions.soil;
      const CO2_geo_kg = emissions.geotextile;
      const CO2_maint_kg = emissions.maintenance;
      const CO2_removal_kg = emissions.removal;
      const CO2_renat_kg = emissions.renaturalisation;
      const CO2_total_kg = result.emissions.total;

      const r_raw = result.intermediates.aspectRatio;
      const shape_factor = result.intermediates.shapeFactor;
      const modeLabel = (!geomOverride) ? `${geomClass} (auto)` : `${geomClass} (manual)`;

      // ===== WRITE RESULTS =====
      function set(id, value, decimals, unitSuffix) {
        const el = document.getElementById(id);
        if (!el) return;
        el.textContent = formatNumber(value, decimals) + (unitSuffix || "");
      }

      const geometryModeSummary = document.getElementById("geometry_mode_summary");
      if (geometryModeSummary) {
        geometryModeSummary.textContent = modeLabel;
      }
      const geometryRatioEl = document.getElementById("geometry_ratio");
      if (geometryRatioEl) {
        geometryRatioEl.textContent = (r_raw > 0) ? r_raw.toFixed(2) : "–";
      }
      const geometryShapeEl = document.getElementById("geometry_shape_factor");
      if (geometryShapeEl) {
        geometryShapeEl.textContent = shape_factor.toFixed(3);
      }
      const geometryModeInline = document.getElementById("geometry_mode_inline");
      if (geometryModeInline) {
        const inlineTemplate = translate("surface.type.inline", "Surface type: {mode} · Aspect ratio r = {ratio} · Shape factor on machinery fuel: {shape}");
        const inlineText = inlineTemplate
          .replace("{mode}", modeLabel)
          .replace("{ratio}", (r_raw > 0 ? r_raw.toFixed(2) : "–"))
          .replace("{shape}", shape_factor.toFixed(3));
        geometryModeInline.textContent = inlineText;
      }
      const geometryRatioInline = document.getElementById("geometry_ratio");
      if (geometryRatioInline) {
        geometryRatioInline.textContent = (r_raw > 0) ? r_raw.toFixed(2) : "–";
      }
      const geometryShapeInline = document.getElementById("shape_factor_display");
      if (geometryShapeInline) {
        geometryShapeInline.textContent = shape_factor.toFixed(3);
      }

      set("co2_init_t",  CO2_init_kg / 1000.0, 2, " t");
      set("co2_init_kg", CO2_init_kg, 0, " kg CO₂");

      set("co2_soil_t",  CO2_soil_kg / 1000.0, 2, " t");
      set("co2_soil_kg", CO2_soil_kg, 0, " kg CO₂");

      set("co2_geo_t",   CO2_geo_kg / 1000.0, 2, " t");
      set("co2_geo_kg",  CO2_geo_kg, 0, " kg CO₂");

      set("co2_maint_t", CO2_maint_kg / 1000.0, 2, " t");
      set("co2_maint_kg",CO2_maint_kg, 0, " kg CO₂");

      set("co2_removal_t", CO2_removal_kg / 1000.0, 2, " t");
      set("co2_removal_kg", CO2_removal_kg, 0, " kg CO₂");

      set("co2_renat_t", CO2_renat_kg / 1000.0, 2, " t");
      set("co2_renat_kg", CO2_renat_kg, 0, " kg CO₂");

      set("co2_total_t", CO2_total_kg / 1000.0, 2, " t");
      set("co2_total_kg", CO2_total_kg, 0, " kg CO₂ (full life-cycle)");

      // Intermediate quantities
      set("Vgravel_val", result.intermediates.gravelVolume, 0, "");
      set("Mgravel_in_val", result.intermediates.gravelMassIn, 1, "");
      set("Mgravel_extra_val", result.intermediates.gravelMassExtra, 1, "");
      set("Mgravel_out_val", result.intermediates.gravelMassOut, 1, "");
      set("Vsoil_out_val", result.intermediates.soilVolumeOut, 0, "");
      set("Vsoil_in_val", result.intermediates.soilVolumeIn, 0, "");
      const dieselInter = result && result.intermediates && result.intermediates.diesel
        ? result.intermediates.diesel
        : null;
      (function writeDieselKpi() {
        const machineryEl = document.getElementById("ki_diesel_machinery_l");
        const trucksEl = document.getElementById("ki_diesel_trucks_l");
        const totalEl = document.getElementById("ki_diesel_total_l");
        const perM2El = document.getElementById("ki_diesel_per_m2_l");

        const dieselMachinery = dieselInter && isFinite(dieselInter.machinery_l) ? dieselInter.machinery_l : null;
        const dieselTrucks = dieselInter && isFinite(dieselInter.trucks_l) ? dieselInter.trucks_l : null;
        const dieselTotal = dieselInter && isFinite(dieselInter.total_l) ? dieselInter.total_l : null;
        const dieselPerM2 = dieselInter && isFinite(dieselInter.total_per_m2_l) ? dieselInter.total_per_m2_l : null;

        if (machineryEl) machineryEl.textContent = dieselMachinery !== null ? dieselMachinery.toFixed(1) : "–";
        if (trucksEl) trucksEl.textContent = dieselTrucks !== null ? dieselTrucks.toFixed(1) : "–";
        if (totalEl) totalEl.textContent = dieselTotal !== null ? dieselTotal.toFixed(1) : "–";
        if (perM2El) perM2El.textContent = dieselPerM2 !== null ? dieselPerM2.toFixed(3) : "–";
      })();

      // EU-Track key intermediates (if available)
      (function updateEutrackIntermediates() {
        function setText(id, value, decimals, unitSuffix) {
          const el = document.getElementById(id);
          if (!el) return;
          if (!Number.isFinite(value)) {
            el.textContent = "–";
            return;
          }
          const needsTonnes = unitSuffix === "t" || unitSuffix === "t CO₂";
          const val = needsTonnes ? (value / 1000.0) : value;
          el.textContent = val.toFixed(decimals);
        }

        const eutResult = resultsBySystem && resultsBySystem["eutrack_v1"];
        const eutInter = eutResult && eutResult.intermediates ? eutResult.intermediates : null;
        const eutGeom = eutInter && eutInter.eutrack ? eutInter.eutrack : null;
        const eutDiesel = eutInter && eutInter.diesel ? eutInter.diesel : null;

        if (!eutResult || !eutGeom) {
          ["EUT_mats_type1_val","EUT_mats_type2_val","EUT_hdpe_mass_val","EUT_steel_mass_val",
           "EUT_hdpe_co2_val","EUT_steel_co2_val","EUT_metal_tkm_val","EUT_mats_tkm_val",
           "EUT_diesel_machinery_val","EUT_diesel_trucks_val","EUT_diesel_total_val"].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.textContent = "–";
          });
          return;
        }

        setText("EUT_mats_type1_val", eutGeom.mats_type1_count, 0, "");
        setText("EUT_mats_type2_val", eutGeom.mats_type2_count, 0, "");

        setText("EUT_hdpe_mass_val", eutGeom.hdpe_mass_total_kg, 2, "t");
        setText("EUT_steel_mass_val", eutGeom.stainless_mass_total_kg, 2, "t");

        const alloc = Number.isFinite(eutGeom.alloc_factor) ? eutGeom.alloc_factor : 1;
        const hdpeCo2Alloc = Number.isFinite(eutGeom.hdpe_embodied_kgCO2) ? eutGeom.hdpe_embodied_kgCO2 * alloc : NaN;
        const steelCo2Alloc = Number.isFinite(eutGeom.stainless_embodied_kgCO2) ? eutGeom.stainless_embodied_kgCO2 * alloc : NaN;
        setText("EUT_hdpe_co2_val", hdpeCo2Alloc, 2, "t CO₂");
        setText("EUT_steel_co2_val", steelCo2Alloc, 2, "t CO₂");

        const metalTkm = (eutGeom.metal_rail_tkm || 0) + (eutGeom.metal_sea_tkm || 0) + (eutGeom.metal_truck_tkm || 0);
        setText("EUT_metal_tkm_val", metalTkm, 0, "t·km");
        setText("EUT_mats_tkm_val", eutGeom.mats_truck_tkm_site || 0, 0, "t·km");

        if (eutDiesel) {
          setText("EUT_diesel_machinery_val", eutDiesel.machinery_l, 1, "l");
          setText("EUT_diesel_trucks_val", eutDiesel.trucks_l, 1, "l");
          setText("EUT_diesel_total_val", eutDiesel.total_l, 1, "l");
        } else {
          ["EUT_diesel_machinery_val","EUT_diesel_trucks_val","EUT_diesel_total_val"].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.textContent = "–";
          });
        }
      })();

      // ===== System comparison table =====
      const comparisonBody = document.getElementById("system_comparison_body");
      if (comparisonBody) {
        comparisonBody.innerHTML = "";

        let area_m2 = null;
        if (result && result.intermediates) {
          if (Number.isFinite(result.intermediates.area_m2)) {
            area_m2 = result.intermediates.area_m2;
          } else if (Number.isFinite(result.intermediates.A_geo)) {
            area_m2 = result.intermediates.A_geo;
          } else if (Number.isFinite(result.intermediates.area)) {
            area_m2 = result.intermediates.area;
          }
        }

        const systemIds = Object.keys(resultsBySystem || {});
        const PREFERRED_ORDER = ["eutrack_v1", "gravel"];
        const sortedSystemIds = systemIds.sort(function (a, b) {
          const ia = PREFERRED_ORDER.indexOf(a);
          const ib = PREFERRED_ORDER.indexOf(b);
          if (ia !== -1 && ib !== -1) return ia - ib;
          if (ia !== -1) return -1;
          if (ib !== -1) return 1;
          return a.localeCompare(b);
        });

        sortedSystemIds.forEach(systemId => {
          const res = resultsBySystem[systemId];
          if (!res || !res.emissions) return;

          const tr = document.createElement("tr");
          if (systemId === "eutrack_v1") {
            tr.classList.add("system-row-eutrack", "system-row-highlight");
          }
          if (systemId === "gravel") {
            tr.classList.add("system-row-baseline");
          }

          // Column 1: System name
          const tdSystem = document.createElement("td");
          const label = res.meta && typeof res.meta.systemLabel === "string" && res.meta.systemLabel.length > 0
            ? res.meta.systemLabel
            : systemId;
          tdSystem.textContent = label;
          tr.appendChild(tdSystem);

          // Column 2: Total CO₂ [t]
          const tdTotal = document.createElement("td");
          if (Number.isFinite(res.emissions.total)) {
            const total_t = res.emissions.total / 1000.0;
            tdTotal.textContent = total_t.toFixed(2);
          } else {
            tdTotal.textContent = "–";
          }
          tr.appendChild(tdTotal);

          // Column 3: CO₂ per m² [kg/m²]
          const tdPerM2 = document.createElement("td");
          let perM2Val = null;
          if (res.emissions && Number.isFinite(res.emissions.perM2)) {
            perM2Val = res.emissions.perM2;
          } else if (Number.isFinite(area_m2) && area_m2 > 0 && Number.isFinite(res.emissions.total)) {
            perM2Val = res.emissions.total / area_m2;
          }
          if (perM2Val !== null) {
            tdPerM2.textContent = perM2Val.toFixed(2);
          } else {
            tdPerM2.textContent = "–";
          }
          tr.appendChild(tdPerM2);

          // Column 4: Δ vs gravel
          const tdDelta = document.createElement("td");
          const gravelBase = resultsBySystem["gravel"];
          const gravelTotal = gravelBase && gravelBase.emissions && Number.isFinite(gravelBase.emissions.total)
            ? gravelBase.emissions.total
            : null;
          if (systemId === "gravel" && gravelTotal !== null) {
            tdDelta.textContent = "Reference";
          } else if (Number.isFinite(res.emissions.total) && gravelTotal !== null && gravelTotal > 0) {
            const rel = res.emissions.total / gravelTotal - 1;
            const deltaPct = rel * 100;
            const deltaAbs_t = (res.emissions.total - gravelTotal) / 1000.0;
            const pctStr = (deltaPct >= 0 ? "+" : "") + deltaPct.toFixed(1) + " %";
            const absStr = (deltaAbs_t >= 0 ? "+" : "") + deltaAbs_t.toFixed(2) + " t";
            tdDelta.textContent = pctStr + " (" + absStr + ")";
          } else {
            tdDelta.textContent = "–";
          }
          tr.appendChild(tdDelta);

          comparisonBody.appendChild(tr);
        });

        if (comparisonBody.children.length === 0) {
          const tr = document.createElement("tr");
          const td = document.createElement("td");
          td.colSpan = 4;
          td.className = "muted";
          td.textContent = translate("status.no_result_row", "No calculation result available. Check your inputs and try again.");
          tr.appendChild(td);
          comparisonBody.appendChild(tr);
        }
      }

            // Headline comparison: gravel baseline vs EU-Track
      updateHeadlineComparison(resultsBySystem);

// --- Data quality indicator ---
      (function updateDataQualityIndicator() {
        const indicator = document.getElementById("data_quality_indicator");
        if (!indicator) return;

        const q = computeDataQuality();
        if (!q || !q.label) {
          indicator.textContent = translate("data.quality.not_evaluated", "Input customisation: not evaluated.");
          return;
        }

        indicator.textContent = q.label;
      })();
    }
    window.addEventListener("load", () => {
      // Initialise language from storage or default, then apply translations
      const savedLang = (typeof window !== "undefined" && window.localStorage)
        ? window.localStorage.getItem(I18N_STORAGE_KEY)
        : null;
      const defaultLang = (typeof window !== "undefined" && typeof window.I18N_DEFAULT_LANG === "string")
        ? window.I18N_DEFAULT_LANG
        : "en";
      const initialLang = (typeof window !== "undefined" && typeof window.resolveLanguage === "function")
        ? window.resolveLanguage(savedLang || defaultLang)
        : (savedLang || defaultLang || "en");
      currentLanguage = initialLang;
      setLanguage(currentLanguage);
      const inputs = document.querySelectorAll("input, select");
      inputs.forEach(el => {
        if (el.id === "L" || el.id === "W") return;
        if (el.name === "geometry_mode") return;
        el.addEventListener("input", recalc);
        el.addEventListener("change", recalc);
      });
      const lengthInput = document.getElementById("L");
      const widthInput = document.getElementById("W");
      if (lengthInput) {
        const handler = () => { geomOverride = false; updateGeomClassAuto(); recalc(); };
        lengthInput.addEventListener("input", handler);
        lengthInput.addEventListener("change", handler);
      }
      if (widthInput) {
        const handler = () => { geomOverride = false; updateGeomClassAuto(); recalc(); };
        widthInput.addEventListener("input", handler);
        widthInput.addEventListener("change", handler);
      }
      const usageToggleWrapper = document.getElementById("UsageGeo_toggle_wrapper");
      const usageToggle = document.getElementById("UsageGeo_toggle");
      if (usageToggle) {
        usageToggle.addEventListener("change", () => {
          syncUsageGeoToggle();
          updateUsageGeoLabel();
          recalc();
        });
      }
      if (usageToggleWrapper && usageToggle) {
        usageToggleWrapper.addEventListener("click", (e) => {
          if (e.target === usageToggle) return;
          usageToggle.checked = !usageToggle.checked;
          usageToggle.dispatchEvent(new Event("change"));
        });
      }
      const reusedShareInput = document.getElementById("share_reused_pct") || document.getElementById("gravel_share_reused_pct");
      const recycledShareInput = document.getElementById("share_recycled_pct") || document.getElementById("gravel_share_recycled_pct");
      if (reusedShareInput) {
        reusedShareInput.addEventListener("input", () => {
          clampAggregateShares(reusedShareInput.id);
          recalc();
        });
      }
      if (recycledShareInput) {
        recycledShareInput.addEventListener("input", () => {
          clampAggregateShares(recycledShareInput.id);
          recalc();
        });
      }
      updateUsageGeoLabel();
      updateGeomClassAuto();
      updateProjectTitle();
      applyUseCase("medium");
      // Manual override handlers for geometry mode
      const roadRadio = document.querySelector('input[name="geometry_mode"][value="road"]');
      const padRadio = document.querySelector('input[name="geometry_mode"][value="pad"]');
      if (roadRadio) {
        roadRadio.addEventListener("change", () => {
          if (!roadRadio.checked) return;
          geomOverride = true;
          geomClass = "road";
          roadRadio.checked = true;
          if (padRadio) padRadio.checked = false;
          recalc();
        });
      }
      if (padRadio) {
        padRadio.addEventListener("change", () => {
          if (!padRadio.checked) return;
          geomOverride = true;
          geomClass = "pad";
          padRadio.checked = true;
          if (roadRadio) roadRadio.checked = false;
          recalc();
        });
      }
      const exportBtn = document.getElementById("export_project");
      if (exportBtn) exportBtn.addEventListener("click", exportProject);
      const importBtn = document.getElementById("import_project");
      if (importBtn) importBtn.addEventListener("click", importProject);
      const resetBtn = document.getElementById("reset_defaults_btn");
      if (resetBtn) {
        resetBtn.addEventListener("click", function (e) {
          e.preventDefault();
          resetToDefaults();
        });
      }
      const exportCsvBtn = document.getElementById("export_csv_btn");
      if (exportCsvBtn) {
        exportCsvBtn.addEventListener("click", function (e) {
          e.preventDefault();
          exportCsvForCurrentScenario();
        });
      }

      const printSummaryBtn = document.getElementById("print_summary_btn");
      if (printSummaryBtn) {
        printSummaryBtn.addEventListener("click", function (e) {
          e.preventDefault();
          downloadPrintableSummaryPdf();
        });
      }
      const feedbackBtn = document.getElementById("feedback_submit_btn");
      if (feedbackBtn) {
        feedbackBtn.addEventListener("click", function (e) {
          e.preventDefault();
          submitFeedback();
        });
      }
      const langSelect = document.getElementById("language_select");
      if (langSelect) {
        langSelect.value = currentLanguage;
        langSelect.addEventListener("change", function (e) {
          const value = e.target.value || "en";
          setLanguage(value);
        });
      }
      const projectNameInput = document.getElementById("project_name");
      if (projectNameInput) {
        const handler = () => updateProjectTitle();
        projectNameInput.addEventListener("input", handler);
        projectNameInput.addEventListener("change", handler);
      }
      const importFile = document.getElementById("import_project_file");
      if (importFile) {
        importFile.addEventListener("change", (e) => {
          const file = e.target.files && e.target.files[0];
          if (!file) return;
          const reader = new FileReader();
          reader.onload = () => {
            try {
              const data = JSON.parse(reader.result);

              // Project file version check (project-level)
              if (data.version && data.version !== PROJECT_VERSION) {
                alert(`Project file version (${data.version}) differs from current (${PROJECT_VERSION}). Importing anyway.`);
              }

              // Scenario methodology version check (if present)
              if (data.scenario && typeof data.scenario === "object") {
                const scenario = data.scenario;
                const fileMethodVersion = typeof scenario.methodVersion === "string" ? scenario.methodVersion : null;
                let currentMethodVersion = null;
                if (typeof window !== "undefined") {
                  if (typeof window.CO2_CALCULATOR_METHOD_VERSION === "string") {
                    currentMethodVersion = window.CO2_CALCULATOR_METHOD_VERSION;
                  } else if (typeof window.GRAVEL_METHOD_VERSION === "string") {
                    currentMethodVersion = window.GRAVEL_METHOD_VERSION;
                  }
                }
                if (fileMethodVersion && currentMethodVersion && fileMethodVersion !== currentMethodVersion) {
                  alert(`Scenario methodology version (${fileMethodVersion}) differs from current engine version (${currentMethodVersion}). Results may not be strictly comparable.`);
                }
            }

              applyProjectObject(data);
            } catch (err) {
              alert("Could not read project file. Is it a valid export from this comparison tool?");
            } finally {
              importFile.value = "";
            }
          };
          reader.readAsText(file);
        });
      }
      const titleEl = document.getElementById("app_title");
      if (titleEl) {
        titleEl.addEventListener("click", handleSecretClick);
      }
      // Capture key default values for data-quality indicator
      initKeyDefaults();
      // Update expert methodology meta display
      (function updateExpertMeta() {
        try {
          const versionSpan = document.getElementById("expert_method_version");
          const dateSpan = document.getElementById("expert_method_last_update");
          if (!versionSpan && !dateSpan) return;

          // Use global calculator method version if available, otherwise keep fallback text.
          if (versionSpan && typeof window !== "undefined") {
            if (typeof window.CO2_CALCULATOR_METHOD_VERSION === "string") {
              versionSpan.textContent = window.CO2_CALCULATOR_METHOD_VERSION;
            } else if (typeof window.GRAVEL_METHOD_VERSION === "string") {
              versionSpan.textContent = window.GRAVEL_METHOD_VERSION;
            }
          }

          // The last update date is static for now; keep the HTML value unless you want to override it here.
          // If you ever need it dynamic, you can set dateSpan.textContent here.
        } catch (e) {
          console.error("Failed to update expert methodology meta display:", e);
        }
      })();
    });

    if (typeof window !== "undefined") {
      window.runEutrackSanityScenarios = runEutrackSanityScenarios;
    }
