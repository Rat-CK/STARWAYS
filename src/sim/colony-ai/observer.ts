import { calculateColonyIndicators } from "../colonies";
import { COMMODITIES } from "../seed";
import type { GameState, Location } from "../types";
import type { ColonyAIObservation } from "./types";

/**
 * Creates a read-only snapshot of the colony and its known physical/economic
 * commitments. It never mutates the supplied game state.
 */
export function observeColony(state: GameState, locationId: string): ColonyAIObservation | null {
  const location = state.locations.find((item) => item.id === locationId);
  if (!location?.colony) return null;
  return observeColonyLocation(state, location);
}

export function observeColonyLocation(state: GameState, location: Location): ColonyAIObservation | null {
  const colony = location.colony;
  if (!colony) return null;

  const groups = colony.populationGroups ?? {
    residents: Math.max(0, location.population - colony.contractWorkers),
    contractWorkers: colony.contractWorkers,
    rotationalWorkers: 0,
    dependants: 0,
    visitors: 0
  };
  const people = groups.residents + groups.contractWorkers + groups.rotationalWorkers
    + groups.dependants + groups.visitors;
  const capacities = colony.capacities ?? {
    housingPersons: Math.max(1, people),
    lifeSupportPersons: Math.max(1, people),
    servicesPersons: Math.max(1, people),
    employmentSlots: Math.max(1, colony.contractWorkers)
  };

  const inboundShipments = state.ships
    .filter((ship) => ship.status === "in_transit" && ship.destinationId === location.id)
    .flatMap((ship) => Object.entries(ship.cargo).flatMap(([commodityId, quantityT]) => {
      if (!quantityT || quantityT <= 0) return [];
      return [{
        shipId: ship.id,
        commodityId: commodityId as keyof typeof location.inventory,
        quantityT,
        arrivalInHours: Math.max(0, ship.journeyRemainingHours)
      }];
    }));

  const procurementOrders = state.colonyProcurementOrders
    .filter((order) => order.locationId === location.id
      && (order.status === "open" || order.status === "partial")
      && order.remainingT > 0)
    .map((order) => ({
      commodityId: order.commodityId,
      remainingT: order.remainingT,
      priority: order.priority,
      expiresInHours: Math.max(0, order.expiresAtHours - state.simHours)
    }));

  return {
    locationId: location.id,
    locationName: location.name,
    simHours: state.simHours,
    cdl: colony.cdl,
    environmentalClass: colony.environmentalClass,
    population: Math.max(0, people),
    populationGroups: {
      residents: groups.residents,
      contractWorkers: groups.contractWorkers,
      rotationalWorkers: groups.rotationalWorkers,
      dependants: groups.dependants,
      visitors: groups.visitors
    },
    capacities: {
      housingPersons: capacities.housingPersons,
      lifeSupportPersons: capacities.lifeSupportPersons,
      servicesPersons: capacities.servicesPersons,
      employmentSlots: capacities.employmentSlots
    },
    finances: {
      operatingFunds: colony.finances.operatingFunds,
      committedFunds: colony.finances.committedFunds,
      availableCapital: colony.finances.availableCapital,
      annualOperatingCosts: colony.finances.annualOperatingCosts,
      expectedAnnualRevenue: colony.finances.expectedAnnualRevenue
    },
    indicators: colony.indicators ?? calculateColonyIndicators(location, state.simHours),
    energy: location.energy ? {
      generationMwhPerWeek: location.energy.generationMwhPerWeek,
      consumptionMwhPerWeek: location.energy.consumptionMwhPerWeek,
      storageMwh: location.energy.storageMwh,
      storageCapacityMwh: location.energy.storageCapacityMwh
    } : undefined,
    productiveCapacities: (location.productiveCapacities ?? []).map((capacity) => ({
      ...capacity,
      baseOutputPerDay: { ...capacity.baseOutputPerDay },
      effectiveOutputPerDay: { ...capacity.effectiveOutputPerDay },
      inputPerDay: { ...capacity.inputPerDay }
    })),
    capacityProjects: (location.productiveCapacityProjects ?? []).map((project) => ({
      id: project.id,
      capacityId: project.capacity.id,
      capability: project.capacity.capability,
      status: project.status,
      requiredCapitalCredits: project.requiredCapitalCredits,
      fundedCapitalCredits: project.fundedCapitalCredits,
      requiredMaterialT: { ...project.requiredMaterialT },
      reservedMaterialT: { ...project.reservedMaterialT },
      constructionWorkerDaysRequired: project.constructionWorkerDaysRequired,
      constructionWorkerDaysCompleted: project.constructionWorkerDaysCompleted
    })),
    development: location.development ? { ...location.development } : undefined,
    commodities: COMMODITIES.map((commodity) => ({
      id: commodity.id,
      stockT: Math.max(0, location.inventory[commodity.id] ?? 0),
      dailyConsumptionT: Math.max(0, location.consumptionPerDay[commodity.id] ?? 0),
      targetStockT: Math.max(0, location.targetStock[commodity.id] ?? 0),
      storageCapacityT: Math.max(0,
        location.marketNeeds[commodity.id]?.storageCapacityT
          ?? location.marketCapacity[commodity.id]
          ?? location.targetStock[commodity.id]
          ?? 0)
    })),
    deposits: location.deposits.map((deposit) => ({
      id: deposit.id,
      name: deposit.name,
      commodityId: deposit.commodityId,
      discovered: deposit.discovered,
      remainingReserveT: Math.max(0, deposit.remainingReserveT),
      annualExtractionT: Math.max(0, deposit.baseAnnualExtractionT)
    })),
    inboundShipments,
    procurementOrders
  };
}
