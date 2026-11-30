import type { CargoTransportContract, CommodityId, GameState, PeopleTransportContract, PeopleTransportPurpose, ShipDesign } from "./types";
import { getMarketAvailableStock } from "./inventory";
import { calculateTravel } from "./travel";
import { addTicks, durationHoursToTicks, SIM_TICKS_PER_30_DAYS } from "./time";

interface ContractCommoditySeed {
  commodityId: CommodityId;
  quantityT: number;
  rewardCredits: number;
}

const CONTRACT_COMMODITIES: ContractCommoditySeed[] = [
  { commodityId: "food", quantityT: 4, rewardCredits: 12_500 },
  { commodityId: "water", quantityT: 4, rewardCredits: 12_000 },
  { commodityId: "raw-metals", quantityT: 4, rewardCredits: 16_000 },
  { commodityId: "machinery", quantityT: 1, rewardCredits: 16_000 },
  { commodityId: "metals", quantityT: 2, rewardCredits: 13_500 }
];

const MAX_OPEN_CONTRACTS = 4;
const PICKUP_WINDOW_HOURS = 5 * 24;
const DELIVERY_WINDOW_HOURS = 18 * 24;

export function isOpenCargoContract(status: CargoTransportContract["status"]): boolean {
  return status === "available" || status === "accepted" || status === "picked_up";
}

/** Physical receiving capacity promised to already accepted freight contracts. */
export function getContractReservedInboundT(
  state: GameState,
  destinationId: string,
  commodityId: CommodityId,
  excludingContractId?: string
): number {
  return state.contracts.reduce((total, contract) => {
    if (contract.id === excludingContractId) return total;
    if (contract.destinationId !== destinationId || contract.commodityId !== commodityId) return total;
    if (contract.status !== "accepted" && contract.status !== "picked_up") return total;
    return total + contract.quantityT;
  }, 0);
}

/** Cache the next active cargo-contract deadline so the engine only scans
 * contract history when a scheduled transition is due. */
export function refreshNextCargoContractDeadlineTick(state: GameState): void {
  let next = Infinity;
  for (const contract of state.contracts) {
    if (contract.status === "available" || contract.status === "accepted") {
      next = Math.min(next, contract.pickupDeadlineTick ?? Math.ceil(contract.pickupDeadlineHours * 4 - 1e-9));
    } else if (contract.status === "picked_up") {
      next = Math.min(next, contract.deliveryDeadlineTick ?? Math.ceil(contract.deliveryDeadlineHours * 4 - 1e-9));
    }
  }
  state.nextCargoContractDeadlineTick = Number.isFinite(next) ? next : -1;
}

/**
 * Publish a small number of physically supportable freight opportunities.
 * The colony escrows its reward at publication; offers do not reserve cargo
 * until the player accepts one.
 */
export function refreshCargoContractBoard(state: GameState, shipDesigns: ShipDesign[] = []): void {
  if (!Array.isArray(state.contracts)) state.contracts = [];
  let openCount = state.contracts.filter((contract) => isOpenCargoContract(contract.status)).length;
  if (openCount >= MAX_OPEN_CONTRACTS) {
    refreshNextCargoContractDeadlineTick(state);
    return;
  }

  for (const destination of state.locations) {
    const colony = destination.colony;
    if (!colony) continue;
    const defaultOrigin = state.locations.find((location) => location.id === colony.originLocationId);
    if (!defaultOrigin || defaultOrigin.id === destination.id) continue;

    for (const offerSeed of CONTRACT_COMMODITIES) {
      if (openCount >= MAX_OPEN_CONTRACTS) {
        refreshNextCargoContractDeadlineTick(state);
        return;
      }
      const origin = offerSeed.commodityId === "raw-metals"
        ? state.locations.find((location) =>
          location.kind === "asteroid"
          && location.deposits.some((deposit) => deposit.commodityId === "raw-metals")
          && getMarketAvailableStock(location, "raw-metals") >= 1
        ) ?? defaultOrigin
        : defaultOrigin;
      if (origin.id === destination.id) continue;
      const alreadyOffered = state.contracts.some((contract) =>
        isOpenCargoContract(contract.status)
        && contract.destinationId === destination.id
        && contract.commodityId === offerSeed.commodityId
      );
      if (alreadyOffered) continue;

      const commodityId = offerSeed.commodityId;
      const localStock = Math.max(0, destination.inventory[commodityId] ?? 0);
      const targetStock = Math.max(0, destination.targetStock[commodityId] ?? 0);
      const capacity = destination.marketCapacity[commodityId]
        ?? Math.max(targetStock * 1.75, targetStock + 1);
      const reservedInbound = getContractReservedInboundT(state, destination.id, commodityId);
      const need = Math.max(0, targetStock - localStock);
      const freeCapacity = Math.max(0, capacity - localStock - reservedInbound);
      const originStock = getMarketAvailableStock(origin, commodityId);
      const quantityT = Math.floor(Math.min(
        offerSeed.quantityT,
        need,
        freeCapacity,
        originStock
      ));
      if (quantityT < 1) continue;

      const rewardCredits = Math.round(offerSeed.rewardCredits * quantityT / offerSeed.quantityT);
      if (colony.finances.availableCapital + 0.0001 < rewardCredits) continue;
      // Give remote pickup and delivery offers enough time for the actual fleet
      // transfer rather than applying the same five-day window to every orbit.
      const availableShip = state.ships.find((ship) => ship.ownerCompanyId === "player" && shipDesigns.some((design) => design.id === ship.designId));
      const travelDesign = shipDesigns.find((design) => design.id === availableShip?.designId);
      const pickupOrigin = availableShip
        ? state.locations.find((location) => location.id === (availableShip.status === "in_transit" ? availableShip.destinationId : availableShip.locationId)) ?? defaultOrigin
        : defaultOrigin;
      const pickupHours = travelDesign && pickupOrigin.id !== origin.id
        ? calculateTravel({ origin: pickupOrigin, destination: origin, design: travelDesign, departureHours: state.simHours }).plan.totalHours
        : 0;
      const deliveryHours = travelDesign
        ? calculateTravel({ origin, destination, design: travelDesign, departureHours: state.simHours, cargoMassT: quantityT }).plan.totalHours
        : 0;
      const pickupWindowHours = Math.max(PICKUP_WINDOW_HOURS, pickupHours + PICKUP_WINDOW_HOURS);
      const deliveryWindowHours = Math.max(DELIVERY_WINDOW_HOURS, deliveryHours + DELIVERY_WINDOW_HOURS);

      colony.finances.availableCapital = Math.max(0, colony.finances.availableCapital - rewardCredits);
      colony.finances.committedFunds += rewardCredits;

      const number = state.nextContractNumber ?? 1;
      const contract: CargoTransportContract = {
        id: `FRT-${String(number).padStart(3, "0")}`,
        issuerName: `${destination.name} Colonial Logistics Office`,
        issuerLocationId: destination.id,
        originId: origin.id,
        destinationId: destination.id,
        commodityId,
        quantityT,
        rewardCredits,
        createdAtHours: state.simHours,
        pickupDeadlineHours: state.simHours + pickupWindowHours,
        deliveryDeadlineHours: state.simHours + pickupWindowHours + deliveryWindowHours,
        pickupDeadlineTick: addTicks(state.simTick, durationHoursToTicks(pickupWindowHours)),
        deliveryDeadlineTick: addTicks(state.simTick, durationHoursToTicks(pickupWindowHours + deliveryWindowHours)),
        status: "available",
        escrowedCredits: rewardCredits
      };
      state.contracts.push(contract);
      state.nextContractNumber = number + 1;
      openCount += 1;
    }
  }
  refreshNextCargoContractDeadlineTick(state);
}

/** Release a contract's reserved payment. Completed work pays the carrier; a
 * cancelled, expired or breached job returns the escrow to the issuer. */
export function releaseCargoContractEscrow(
  state: GameState,
  contract: CargoTransportContract,
  refundToIssuer: boolean
): number {
  const amount = Math.max(0, contract.escrowedCredits);
  const issuer = state.locations.find((location) => location.id === contract.issuerLocationId);
  if (issuer?.colony) {
    issuer.colony.finances.committedFunds = Math.max(0, issuer.colony.finances.committedFunds - amount);
    if (refundToIssuer) issuer.colony.finances.availableCapital += amount;
  }
  contract.escrowedCredits = 0;
  return amount;
}


const PEOPLE_CONTRACT_SEEDS: Array<{
  purpose: PeopleTransportPurpose;
  passengerCount: number;
  rewardCredits: number;
}> = [
  { purpose: "passenger", passengerCount: 3, rewardCredits: 2_400 },
  { purpose: "workforce", passengerCount: 4, rewardCredits: 5_000 }
];
const PEOPLE_OFFER_COOLDOWN_TICKS = SIM_TICKS_PER_30_DAYS;
const MAX_PEOPLE_CONTRACT_HISTORY = 300;

export function isOpenPeopleContract(status: PeopleTransportContract["status"]): boolean {
  return ["available", "accepted", "aboard", "working", "return_due", "returning"].includes(status);
}

export function refreshPeopleContractBoard(state: GameState): void {
  if (!Array.isArray(state.peopleContracts)) state.peopleContracts = [];
  for (const destination of state.locations) {
    const colony = destination.colony;
    if (!colony) continue;
    const origin = state.locations.find((location) => location.id === colony.originLocationId);
    if (!origin || origin.id === destination.id) continue;

    for (const seed of PEOPLE_CONTRACT_SEEDS) {
      const alreadyOpen = state.peopleContracts.some((contract) =>
        isOpenPeopleContract(contract.status)
        && contract.destinationId === destination.id
        && contract.purpose === seed.purpose
      );
      const recentlyPublished = state.peopleContracts.some((contract) =>
        contract.destinationId === destination.id
        && contract.purpose === seed.purpose
        && state.simTick - (contract.createdAtTick ?? Math.ceil(contract.createdAtHours * 4 - 1e-9)) < PEOPLE_OFFER_COOLDOWN_TICKS
      );
      if (alreadyOpen || recentlyPublished || origin.population < seed.passengerCount) continue;

      if (seed.purpose === "workforce") {
        const employed = (colony.populationGroups?.contractWorkers ?? colony.contractWorkers)
          + (colony.populationGroups?.rotationalWorkers ?? 0);
        if ((colony.capacities?.employmentSlots ?? 0) - employed < seed.passengerCount) continue;
      } else {
        const effectiveCapacity = Math.min(
          colony.capacities?.housingPersons ?? Infinity,
          colony.capacities?.lifeSupportPersons ?? Infinity,
          colony.capacities?.servicesPersons ?? Infinity
        );
        if (effectiveCapacity - destination.population < seed.passengerCount) continue;
      }
      if (colony.finances.availableCapital + 0.0001 < seed.rewardCredits) continue;

      colony.finances.availableCapital = Math.max(0, colony.finances.availableCapital - seed.rewardCredits);
      colony.finances.committedFunds += seed.rewardCredits;
      const number = state.nextPeopleContractNumber ?? 1;
      const contract: PeopleTransportContract = {
        id: "PPL-" + String(number).padStart(3, "0"),
        issuerName: destination.name + " Colonial Logistics Office",
        issuerLocationId: destination.id,
        originId: origin.id,
        destinationId: destination.id,
        purpose: seed.purpose,
        passengerCount: seed.passengerCount,
        rewardCredits: seed.rewardCredits,
        createdAtHours: state.simHours,
        createdAtTick: state.simTick,
        departureDeadlineHours: state.simHours + 5 * 24,
        arrivalDeadlineHours: state.simHours + 18 * 24,
        departureDeadlineTick: addTicks(state.simTick, durationHoursToTicks(5 * 24)),
        arrivalDeadlineTick: addTicks(state.simTick, durationHoursToTicks(18 * 24)),
        employmentTermHours: seed.purpose === "workforce"
          ? (colony.contractTermMonths ?? 18) * 30 * 24
          : undefined,
        status: "available",
        escrowedCredits: seed.rewardCredits
      };
      state.peopleContracts.push(contract);
      state.nextPeopleContractNumber = number + 1;
    }
  }

  if (state.peopleContracts.length > MAX_PEOPLE_CONTRACT_HISTORY) {
    const terminal = state.peopleContracts.filter((contract) =>
      !isOpenPeopleContract(contract.status)
    );
    const keepIds = new Set(terminal.slice(-MAX_PEOPLE_CONTRACT_HISTORY).map((contract) => contract.id));
    state.peopleContracts = state.peopleContracts.filter((contract) =>
      isOpenPeopleContract(contract.status) || keepIds.has(contract.id)
    );
  }
}

export function releasePeopleContractEscrow(
  state: GameState,
  contract: PeopleTransportContract,
  refundToIssuer: boolean
): number {
  const amount = Math.max(0, contract.escrowedCredits);
  const issuer = state.locations.find((location) => location.id === contract.issuerLocationId);
  if (issuer?.colony) {
    issuer.colony.finances.committedFunds = Math.max(0, issuer.colony.finances.committedFunds - amount);
    if (refundToIssuer) issuer.colony.finances.availableCapital += amount;
  }
  contract.escrowedCredits = 0;
  return amount;
}
