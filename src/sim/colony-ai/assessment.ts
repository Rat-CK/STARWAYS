import { DEFAULT_COLONY_AI_THRESHOLDS, type ColonyAIThresholds } from "./configuration/defaults";
import { forecastColony } from "./forecasting";
import type { ColonyAIObservation, ColonyAssessment, ColonyRisk } from "./types";

/** Converts observed conditions and forecasts into an explainable status report. */
export function assessColony(
  observation: ColonyAIObservation,
  thresholds: ColonyAIThresholds = DEFAULT_COLONY_AI_THRESHOLDS
): ColonyAssessment {
  const risks: ColonyRisk[] = [];
  const opportunities: ColonyAssessment["opportunities"] = [];
  const forecast = forecastColony(observation);

  for (const commodity of observation.commodities) {
    if (commodity.dailyConsumptionT <= 0) continue;
    const days = forecast.commodities.find((item) => item.commodityId === commodity.id)?.currentCoverageDays ?? Infinity;
    if (["food", "water", "medicine"].includes(commodity.id)) {
      if (days <= thresholds.criticalEssentialCoverageDays) {
        risks.push({
          id: "essential-critical-" + commodity.id,
          severity: "critical",
          subject: commodity.id + " supply",
          detail: "Current local stock covers approximately " + days.toFixed(1) + " days of consumption."
        });
      } else if (days <= thresholds.warningEssentialCoverageDays) {
        risks.push({
          id: "essential-warning-" + commodity.id,
          severity: "warning",
          subject: commodity.id + " supply",
          detail: "Current local stock covers approximately " + days.toFixed(1) + " days of consumption."
        });
      }
    }
  }

  const dailyCost = observation.finances.annualOperatingCosts / 365;
  if (dailyCost > 0) {
    const runway = forecast.operatingCashRunwayDays ?? Infinity;
    if (runway <= thresholds.criticalOperatingCashRunwayDays) {
      risks.push({
        id: "finance-cash-critical",
        severity: "critical",
        subject: "Operating funds",
        detail: "Operating funds cover approximately " + runway.toFixed(1) + " days at current annual operating costs."
      });
    } else if (runway <= thresholds.warningOperatingCashRunwayDays) {
      risks.push({
        id: "finance-cash-warning",
        severity: "warning",
        subject: "Operating funds",
        detail: "Operating funds cover approximately " + runway.toFixed(1) + " days at current annual operating costs."
      });
    }
  }

  for (const deposit of observation.deposits) {
    if (!deposit.discovered || deposit.annualExtractionT <= 0) continue;
    const years = forecast.deposits.find((item) => item.depositId === deposit.id)?.remainingYears ?? Infinity;
    if (years <= thresholds.criticalDepositRunwayYears) {
      risks.push({
        id: "deposit-critical-" + deposit.id,
        severity: "critical",
        subject: deposit.name,
        detail: "At the current base extraction rate, the discovered reserve has approximately " + years.toFixed(1) + " years remaining."
      });
    } else if (years <= thresholds.warningDepositRunwayYears) {
      risks.push({
        id: "deposit-warning-" + deposit.id,
        severity: "warning",
        subject: deposit.name,
        detail: "At the current base extraction rate, the discovered reserve has approximately " + years.toFixed(1) + " years remaining."
      });
    }
  }

  for (const capacity of forecast.capacityConstraints) {
    if (capacity.outputCoveragePercent >= 100) continue;
    risks.push({
      id: "capacity-" + capacity.capacityId,
      severity: capacity.outputCoveragePercent <= 0 ? "critical" : "warning",
      subject: capacity.capability + " capacity",
      detail: capacity.outputCoveragePercent <= 0
        ? "This installed productive capability has no effective rated output; check physical inputs, workforce, energy, deposits and storage."
        : "This installed productive capability is currently at " + capacity.outputCoveragePercent.toFixed(1)
          + "% of its configured effective output."
    });
  }

  const indicators = observation.indicators;
  if (indicators && indicators.productionReliability >= thresholds.cdlOpportunityReadinessPercent
    && indicators.financialHealth >= thresholds.cdlOpportunityReadinessPercent
    && indicators.resilienceAndLogistics >= thresholds.cdlOpportunityReadinessPercent) {
    opportunities.push({
      id: "capability-readiness",
      subject: "Colony capability",
      detail: "Production, financial health and resilience indicators are strong; review the full CDL requirements before committing further investment."
    });
  }

  const criticalCount = risks.filter((risk) => risk.severity === "critical").length;
  const warningCount = risks.filter((risk) => risk.severity === "warning").length;
  return {
    locationId: observation.locationId,
    assessedAtHours: observation.simHours,
    risks,
    opportunities,
    overallStatus: criticalCount > 0 ? "critical" : warningCount > 0 ? "strained" : "stable"
  };
}
