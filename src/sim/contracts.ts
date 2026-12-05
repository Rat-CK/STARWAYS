import type { CargoTransportContract, CommodityId, GameState, PeopleTransportContract, ShipDesign } from "./types";

/** Physical receiving capacity reserved by accepted legacy freight contracts. */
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

/** Cache the next active legacy cargo-contract deadline. */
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

/** New freight demand is discovered through local markets, never colony-owned reward boards. */
export function refreshCargoContractBoard(_state: GameState, _shipDesigns: ShipDesign[] = []): void {
  // Retained as a no-op during schema migration so engine scheduling stays stable.
}

/** Passenger/workforce reward contracts are retired; saved in-flight journeys remain physical state. */
export function refreshPeopleContractBoard(_state: GameState): void {
  // No monetary passenger procurement is created by a colony.
}

/** Legacy escrow is discarded, never refunded to a colony or credited to a company. */
export function releaseCargoContractEscrow(
  _state: GameState,
  _contract: CargoTransportContract,
  _refundToIssuer: boolean
): number {
  return 0;
}

/** Legacy escrow is discarded, never refunded to a colony or credited to a company. */
export function releasePeopleContractEscrow(
  _state: GameState,
  _contract: PeopleTransportContract,
  _refundToIssuer: boolean
): number {
  return 0;
}
