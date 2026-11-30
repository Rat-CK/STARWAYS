import type { ColonyAIObservation, ColonyForecast } from "./types";

const round2 = (value: number) => Math.round(value * 100) / 100;

/** Deterministic projections from the colony's current observed state. */
export function forecastColony(observation: ColonyAIObservation): ColonyForecast {
  const finances = observation.finances;
  const dailyOperatingCost = finances.annualOperatingCosts / 365;
  const operatingCashRunwayDays = dailyOperatingCost > 0
    ? Math.max(0, finances.operatingFunds) / dailyOperatingCost
    : null;

  const commodities = observation.commodities.map((commodity) => {
    const dailyUse = commodity.dailyConsumptionT;
    const inboundT = observation.inboundShipments
      .filter((shipment) => shipment.commodityId === commodity.id)
      .reduce((sum, shipment) => sum + shipment.quantityT, 0);
    const currentCoverageDays = dailyUse > 0 ? commodity.stockT / dailyUse : null;
    const coverageWithInboundDays = dailyUse > 0
      ? (commodity.stockT + inboundT) / dailyUse
      : null;
    const stockGapT = Math.max(0, commodity.targetStockT - commodity.stockT - inboundT);
    const daysUntilTarget = dailyUse > 0 && commodity.stockT < commodity.targetStockT
      ? Math.max(0, (commodity.targetStockT - commodity.stockT) / dailyUse)
      : null;
    return {
      commodityId: commodity.id,
      currentCoverageDays: currentCoverageDays === null ? null : round2(currentCoverageDays),
      coverageWithInboundDays: coverageWithInboundDays === null ? null : round2(coverageWithInboundDays),
      daysUntilTarget: daysUntilTarget === null ? null : round2(daysUntilTarget),
      stockGapT: round2(stockGapT)
    };
  });

  const deposits = observation.deposits.map((deposit) => ({
    depositId: deposit.id,
    commodityId: deposit.commodityId,
    remainingYears: deposit.discovered && deposit.annualExtractionT > 0
      ? round2(deposit.remainingReserveT / deposit.annualExtractionT)
      : null
  }));

  const facilityConstraints = observation.facilities.flatMap((facility) => {
    const constraints: string[] = [];
    if (!facility.productionEnabled) constraints.push(facility.name + ": production disabled");
    if (facility.condition <= 0) constraints.push(facility.name + ": failed");
    if (facility.lastBlockedReason) constraints.push(facility.name + ": " + facility.lastBlockedReason);
    return constraints;
  });

  const energyCoveragePercent = observation.energy && observation.energy.consumptionMwhPerWeek > 0
    ? round2(observation.energy.generationMwhPerWeek / observation.energy.consumptionMwhPerWeek * 100)
    : observation.energy ? 100 : null;

  return {
    operatingCashRunwayDays: operatingCashRunwayDays === null ? null : round2(operatingCashRunwayDays),
    netAnnualOperatingResult: round2(finances.expectedAnnualRevenue - finances.annualOperatingCosts),
    commodities,
    deposits,
    facilityConstraints,
    energyCoveragePercent
  };
}
