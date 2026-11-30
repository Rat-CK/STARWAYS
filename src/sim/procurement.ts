import { COMMODITIES } from "./seed";
import type { Location } from "./types";
import { hoursToTicks } from "./time";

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

    const expansionEligible = !!location.colony
      && location.colony.cdl >= 2
      && location.colony.finances.availableCapital > 50000
      && simTick >= (location.colony.expansionCooldownUntilTick ?? hoursToTicks(location.colony.expansionCooldownUntilHours));
    const roomAfterEssentials = Math.max(0, capacity - stock - profile.emergencyDemandT - profile.operationalDemandT);
    profile.expansionDemandT = expansionEligible
      ? Math.min(Math.max(0, target * 0.12), roomAfterEssentials)
      : 0;
    profile.reserveTargetT = target;
    profile.storageCapacityT = capacity;
    location.marketNeeds[id] = profile;
  }
}
