import { COMMODITIES } from "./seed";
import { getSupportablePopulation } from "./populationSupport";
import type { Location } from "./types";

/**
 * Rebuild market demand from physical stock, consumption, storage and colony
 * expansion eligibility. Emergency and operational demand partition one
 * shortage; they are not additive demand.
 */
export function refreshMarketNeedProfiles(location: Location, simTick: number): void {
  for (const commodity of COMMODITIES) {
    const id = commodity.id;
    const stock = location.inventory[id] ?? 0;
    const target = location.targetStock[id] ?? 0;
    const dailyUse = location.consumptionPerDay[id] ?? 0;
    const shortage = Math.max(0, target - stock);
    const profile = location.marketNeeds[id] ?? {
      emergencyDemandT: 0,
      expansionDemandT: 0,
      operationalDemandT: 0,
      reserveTargetT: target,
      storageCapacityT: location.marketCapacity[id] ?? Math.max(target * 1.75, target + 1)
    };
    const capacity = location.marketCapacity[id] ?? Math.max(target * 1.75, target + 1);
    const emergencyGap = Math.max(0, dailyUse * 3 - stock);
    profile.emergencyDemandT = Math.min(shortage, emergencyGap);
    const operationalGap = Math.max(0, dailyUse * 7 - stock - profile.emergencyDemandT);
    profile.operationalDemandT = Math.min(
      Math.max(0, shortage - profile.emergencyDemandT),
      operationalGap
    );

    // Step 15: the controller is binned, so expansion demand no longer
    // reads a controller growth flag. It is a plain market fact: a
    // colony whose food and water stocks are at or above their targets
    // and whose population is pressing on its population cap, at or
    // above 90 percent, wants a little more of everything, 12 percent
    // of target. Step 18: Infrastructure is binned, so the cap here is
    // the supportable population from food and water, the only cap this
    // function can compute on its own. A colony short of food or
    // water, or with room to grow under its cap, wants none. The
    // 90 percent threshold is a starting value.
    const supportablePopulation = getSupportablePopulation(location);
    const expansionEligible = !!location.colony
      && (location.targetStock.food ?? 0) > 0 && (location.inventory.food ?? 0) >= (location.targetStock.food ?? 0)
      && (location.targetStock.water ?? 0) > 0 && (location.inventory.water ?? 0) >= (location.targetStock.water ?? 0)
      && Number.isFinite(supportablePopulation) && supportablePopulation > 0 && location.population >= supportablePopulation * 0.9
      && simTick >= (location.colony.expansionCooldownUntilTick ?? 0);
    const roomAfterEssentials = Math.max(0, capacity - stock - profile.emergencyDemandT - profile.operationalDemandT);
    profile.expansionDemandT = expansionEligible
      ? Math.min(Math.max(0, target * 0.12), roomAfterEssentials)
      : 0;
    profile.reserveTargetT = target;
    profile.storageCapacityT = capacity;
    location.marketNeeds[id] = profile;
  }
}
