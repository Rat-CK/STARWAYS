import { createProductiveCapacityProject } from "./productiveCapacityProjects";
import { getDepositAvailabilityPercent } from "./resourceGeneration";
import type {
  CommodityId,
  GameState,
  Location,
  ProductiveCapacity,
  ResourceDeposit,
  SubsidyRequest
} from "./types";

/**
 * Subsidies, rebuild step 15, 4 Dec 2026.
 *
 * The controller is binned. The market is the main objective, and
 * companies are the characters. A colony is just wants, in the cargo
 * list shape from steps 13 and 14: stock, target, surplus or deficit,
 * stockpile need, weekly flow, delivery price. When a colony has a want
 * it cannot meet on its own, a mine, it posts a subsidy request, and a
 * company, the player, an AI company, or the Earth Central Committee,
 * funds it with its own money. The colony just gets the capacity.
 * No colony money, no controller buying anything, no mayor deciding.
 *
 * This module is plain market data and money movement, not a decision
 * maker. The posting rule is a fixed market rule, below, and funding
 * is an explicit act by a named funder, or the committee after the
 * player offer times out, on the same pattern as founding.
 */

// Step 15: the Earth Central Committee starts with 500,000 credits, a
// starting value, not a final rule. It is the AI scale colony subsidy
// from ITC, where the player pays 400,000 and an AI pays 500,000 to
// subsidise a new colony. The committee has no income in this step, so
// it can fund about three raw mines before it is empty. That is an
// open item, not a hidden rule.
export const CENTRAL_COMMITTEE_STARTING_CREDITS = 500000;

// Step 15: the subsidy split follows the founding split, as agreed.
// 60 percent of requests are offered to the player first, 40 percent
// go straight to the non player side. For subsidies the non player
// side is the Earth Central Committee, not an AI company: the committee
// is the government funder. AI companies can fund any open request
// through fundSubsidyRequest, but only the committee auto funds in
// this step, when a request reaches it. The player offer times out
// after one year, then the request goes to the committee, and a request
// that goes straight to the committee is funded after 30 days, both
// on the founding pattern.
export const SUBSIDY_PLAYER_FIRST_SHARE = 0.6;
export const SUBSIDY_PLAYER_OFFER_TIMEOUT_DAYS = 365;
export const SUBSIDY_COMMITTEE_AUTO_FUND_DAYS = 30;

// Step 15: subsidy costs, in credits, from the ITC construction menu
// Callum shared, a starting value, not a researched ITC number.
// Raw Materials Mine 150,000, Rare Resources Mine 200,000. Volatiles
// and raw fuels have no ITC menu price, so they cost the raw mine
// price, 150,000, a starting value.
export const SUBSIDY_MINE_COST_CREDITS: Partial<Record<CommodityId, number>> = {
  "raw-metals": 150000,
  "rare-metals": 200000,
  volatiles: 150000,
  "raw-fuels": 150000
};

// Step 15: a mine takes 5 units of raw metals and 2 units of machinery
// to build, and 20 worker days. A founded colony holds exactly that in its
// starter stock, 20 units of raw metals and 2 units of machinery, so
// the first mine can be built from what the colony was shipped with,
// and the subsidy pays the settlers to build it. Starting values.
export const SUBSIDY_MINE_MATERIALS: Partial<Record<CommodityId, number>> = {
  "raw-metals": 5,
  machinery: 2
};
export const SUBSIDY_MINE_WORKER_DAYS = 20;

const round6 = (value: number) => Math.round((value + Number.EPSILON) * 1_000_000) / 1_000_000;

/** Commodities a subsidy can mine. Water is renewable, so it needs no mine. */
const MINABLE_COMMODITIES: CommodityId[] = ["raw-metals", "rare-metals", "volatiles", "raw-fuels"];

/**
 * A mine blueprint for one deposit, an aggregate extraction capacity,
 * not a building. The base rate is the deposit rate divided by
 * availability, the same rule as the Luna seed mine in step 9, so the
 * deposit allowance brings it back to the deposit rate. Workforce is
 * 0, so the mine runs on the settlers who live there, not on hired
 * contract labour, which a founded colony has none of.
 */
export function buildMineCapacity(
  state: GameState,
  location: Location,
  deposit: ResourceDeposit
): ProductiveCapacity {
  const availability = getDepositAvailabilityPercent(deposit);
  if (availability <= 0) throw new Error(`${deposit.name} has 0 percent availability, so a mine there would extract nothing.`);
  const baseRate = round6(deposit.baseAnnualExtractionT / 365 / (availability / 100));
  return {
    id: `${location.id}-extraction-${deposit.commodityId}`,
    capability: "extraction",
    baseOutputPerDay: { [deposit.commodityId]: baseRate },
    effectiveOutputPerDay: { [deposit.commodityId]: baseRate },
    inputPerDay: {},
    workforceRequired: 0,
    installedAtTick: state.simTick
  };
}

export function getSubsidyRequest(state: GameState, requestId: string): SubsidyRequest | undefined {
  return state.subsidyRequests.find((item) => item.id === requestId);
}

function hasExtractionFor(location: Location, commodityId: CommodityId): boolean {
  return (location.productiveCapacities ?? []).some((capacity) =>
    capacity.capability === "extraction"
    && (capacity.baseOutputPerDay[commodityId] ?? 0) > 0);
}

function hasOpenRequestFor(state: GameState, locationId: string, commodityId: CommodityId): boolean {
  return state.subsidyRequests.some((request) =>
    request.locationId === locationId && request.commodityId === commodityId
    && (request.status === "offered" || request.status === "funded"));
}

function hasOpenProjectFor(location: Location, capacityId: string): boolean {
  return (location.productiveCapacityProjects ?? []).some((project) =>
    project.capacity.id === capacityId && project.status !== "cancelled" && project.status !== "commissioned");
}

/**
 * The posting rule, a fixed market rule, not a decision. Survival
 * first, then the largest stockpile need, then the highest deposit
 * availability. Survival first means raw metals when the colony has
 * no extraction capacity at all, because without raw metals a colony
 * cannot refine metals or build machinery, so raw stock is what holds
 * a new colony up. Step 18: the raw metal deficit Infrastructure
 * fall is gone with Infrastructure. After that, the largest
 * stockpile need wins, and availability breaks ties. One request per
 * colony per day, the top ranked candidate, so the market stays
 * readable and the committee funds one mine at a time.
 */
function rankDeposit(location: Location, deposit: ResourceDeposit): [number, number, number] {
  const hasAnyExtraction = (location.productiveCapacities ?? [])
    .some((capacity) => capacity.capability === "extraction");
  const survivalFirst = !hasAnyExtraction && deposit.commodityId === "raw-metals" ? 0 : 1;
  const need = Math.max(0, (location.targetStock[deposit.commodityId] ?? 0)
    - (location.inventory[deposit.commodityId] ?? 0));
  return [survivalFirst, -need, -getDepositAvailabilityPercent(deposit)];
}

/**
 * Post subsidy requests for mines a colony needs and does not have.
 * A colony posts when it has a discovered deposit with availability
 * above 0 and reserve above 0, no extraction capacity for that
 * commodity, no open request for it, and no open project for it.
 * One request per colony per day. The request is data, not a project:
 * nothing is built and no money moves until a funder funds it.
 */
export function postSubsidyRequests(
  state: GameState,
  random: () => number = Math.random
): SubsidyRequest[] {
  const posted: SubsidyRequest[] = [];
  for (const location of state.locations) {
    if (!location.colony) continue;
    const candidates = location.deposits
      .filter((deposit) => MINABLE_COMMODITIES.includes(deposit.commodityId))
      .filter((deposit) => deposit.discovered)
      .filter((deposit) => deposit.remainingReserveT > 0)
      .filter((deposit) => getDepositAvailabilityPercent(deposit) > 0)
      .filter((deposit) => !hasExtractionFor(location, deposit.commodityId))
      .filter((deposit) => !hasOpenRequestFor(state, location.id, deposit.commodityId))
      .filter((deposit) => !hasOpenProjectFor(location, `${location.id}-extraction-${deposit.commodityId}`));
    if (candidates.length === 0) continue;
    candidates.sort((a, b) => {
      const rankA = rankDeposit(location, a);
      const rankB = rankDeposit(location, b);
      return rankA[0] - rankB[0] || rankA[1] - rankB[1] || rankA[2] - rankB[2];
    });
    const deposit = candidates[0]!;
    const cost = SUBSIDY_MINE_COST_CREDITS[deposit.commodityId] ?? 150000;
    const offeredTo = random() < SUBSIDY_PLAYER_FIRST_SHARE ? "player" : "ai";
    const id = `SUB-${String(state.nextSubsidyRequestNumber).padStart(3, "0")}`;
    state.nextSubsidyRequestNumber += 1;
    const request: SubsidyRequest = {
      id,
      locationId: location.id,
      commodityId: deposit.commodityId,
      capability: "extraction",
      capacity: buildMineCapacity(state, location, deposit),
      requiredMaterialT: { ...SUBSIDY_MINE_MATERIALS },
      constructionWorkerDaysRequired: SUBSIDY_MINE_WORKER_DAYS,
      costCredits: cost,
      offeredTo,
      offeredAtHours: state.simHours,
      expiresAtHours: state.simHours + SUBSIDY_PLAYER_OFFER_TIMEOUT_DAYS * 24,
      status: "offered",
      createdAtTick: state.simTick
    };
    state.subsidyRequests.push(request);
    posted.push(request);
  }
  return posted;
}

function deductFunderCredits(state: GameState, funderId: string, costCredits: number): void {
  if (funderId === "player") {
    if (state.credits + 0.0001 < costCredits) throw new Error("The player company cannot afford this subsidy.");
    state.credits = Math.round((state.credits - costCredits) * 100) / 100;
    return;
  }
  if (funderId === "central-committee") {
    if (state.centralCommitteeCredits + 0.0001 < costCredits) throw new Error("The Earth Central Committee cannot afford this subsidy.");
    state.centralCommitteeCredits = Math.round((state.centralCommitteeCredits - costCredits) * 100) / 100;
    return;
  }
  const company = state.companies.find((item) => item.id === funderId);
  if (!company) throw new Error(`No company ${funderId}, so it cannot fund a subsidy.`);
  // An AI company keeps its operating reserve, the same rule its market
  // orders use. A starting value, not a final rule.
  if (company.credits - company.operatingReserveCredits + 0.0001 < costCredits) {
    throw new Error(`${company.name} cannot afford this subsidy above its operating reserve.`);
  }
  company.credits = Math.round((company.credits - costCredits) * 100) / 100;
}

/**
 * Fund a subsidy request. The funder pays the cost with its own
 * money, and the mine is recorded as a project on the colony. No
 * capacity appears yet, no materials move yet: the project still has
 * to reserve its materials and be built by the settlers, paid by the
 * subsidy. A player offered request can only be funded by the player,
 * and a request that went straight to the committee can only be
 * funded by the committee or an AI company, on the founding pattern.
 */
export function fundSubsidyRequest(
  state: GameState,
  requestId: string,
  funderId: string
): SubsidyRequest {
  const request = getSubsidyRequest(state, requestId);
  if (!request) throw new Error(`No subsidy request ${requestId}.`);
  if (request.status !== "offered") throw new Error(`Subsidy request ${requestId} is ${request.status}, so it cannot be funded.`);
  if (request.offeredTo === "player" && funderId !== "player") {
    throw new Error(`Subsidy request ${requestId} was offered to the player first, so another funder cannot fund it yet.`);
  }
  if (request.offeredTo === "ai" && funderId === "player") {
    throw new Error(`Subsidy request ${requestId} went straight to the committee, so the player cannot fund it.`);
  }
  const location = state.locations.find((item) => item.id === request.locationId);
  if (!location) throw new Error(`No location ${request.locationId} for subsidy request ${requestId}.`);
  deductFunderCredits(state, funderId, request.costCredits);
  const project = createProductiveCapacityProject(state, location, {
    id: `sub-${request.id}`,
    capacity: request.capacity,
    requiredMaterialT: request.requiredMaterialT,
    constructionWorkerDaysRequired: request.constructionWorkerDaysRequired,
    subsidyRequestId: request.id
  });
  request.status = "funded";
  request.fundedBy = funderId;
  request.fundedAtHours = state.simHours;
  request.projectId = project.id;
  return request;
}

/**
 * Daily subsidy upkeep, on the founding pattern. A player offer times
 * out after one year and goes to the committee. A request with the
 * committee is funded after 30 days, when the committee can afford
 * it. A funded request is marked commissioned when its project
 * commissions. A request the committee cannot afford stays offered,
 * and no money is invented to fund it.
 */
export function refreshSubsidyRequests(state: GameState): void {
  for (const request of state.subsidyRequests) {
    if (request.status === "offered") {
      if (request.offeredTo === "player" && state.simHours >= request.expiresAtHours) {
        request.offeredTo = "ai";
        request.offeredAtHours = state.simHours;
        request.expiresAtHours = state.simHours + SUBSIDY_PLAYER_OFFER_TIMEOUT_DAYS * 24;
      }
      if (request.offeredTo === "ai"
        && state.simHours - request.offeredAtHours >= SUBSIDY_COMMITTEE_AUTO_FUND_DAYS * 24
        && state.centralCommitteeCredits >= request.costCredits) {
        fundSubsidyRequest(state, request.id, "central-committee");
      }
    }
    if (request.status === "funded" && request.projectId) {
      const location = state.locations.find((item) => item.id === request.locationId);
      const project = location?.productiveCapacityProjects?.find((item) => item.id === request.projectId);
      if (project?.status === "commissioned") request.status = "commissioned";
    }
  }
}
