import test from "node:test";
import assert from "node:assert/strict";
import { allocateConcurrentDeliveries, quoteMarketPurchase } from "../src/sim/markets";
import { createInitialState } from "../src/sim/seed";
import { advanceHours, purchaseGoods } from "../src/sim/engine";
import { assertWorldCatalogueValid, validateWorldProfile } from "../src/sim/worlds";
import { calculateColonyIndicators, evaluateColonyCdl } from "../src/sim/colonies";
import { WORLD_PROFILES } from "../src/sim/worlds";

test("world catalogue obeys body-type environmental class limits", () => {
  assert.doesNotThrow(() => assertWorldCatalogueValid());
  const asteroid = WORLD_PROFILES.find((world) => world.bodyType === "metallic-asteroid")!;
  assert.ok(validateWorldProfile({ ...asteroid, intrinsicEnvironmentalClass: 3 }).some((message) => message.includes("Asteroid")));
  const moon = WORLD_PROFILES.find((world) => world.bodyType === "rocky-moon")!;
  assert.ok(validateWorldProfile({ ...moon, intrinsicEnvironmentalClass: 3 }).some((message) => message.includes("Moon")));
});

test("local market purchases are marginal and cannot exceed physical stock", () => {
  const quote = quoteMarketPurchase(100, 6, 10, 9);
  assert.equal(quote.availableT, 6);
  assert.equal(quote.purchasedT, 6);
  assert.equal(quote.rejectedT, 3);
  assert.ok(quote.tiers.length > 1);
  assert.ok(quote.tiers.every((tier, index) => index === 0 || tier.unitPrice >= quote.tiers[index - 1].unitPrice));
});

test("simultaneous delivery shares scarce demand proportionally", () => {
  const allocations = allocateConcurrentDeliveries({
    basePrice: 100,
    currentStockT: 0,
    capacityT: 1000,
    reserveTargetT: 500,
    needs: { emergencyDemandT: 500, expansionDemandT: 0, operationalDemandT: 0, reserveTargetT: 500, storageCapacityT: 1000 },
    offers: [{ offerId: "player", quantityT: 480 }, { offerId: "rival", quantityT: 300 }]
  });
  const player = allocations.find((item) => item.offerId === "player")!;
  const rival = allocations.find((item) => item.offerId === "rival")!;
  assert.ok(Math.abs(player.acceptedT - 480) < 0.01);
  assert.ok(Math.abs(rival.acceptedT - 300) < 0.01);
  assert.equal(player.acceptedT + rival.acceptedT, 780);
  assert.ok(player.tiers.some((tier) => tier.label === "Emergency"));
  assert.ok(player.tiers.some((tier) => tier.label === "Surplus absorption"));
});

test("player purchases debit credits and physical market inventory", () => {
  const state = createInitialState();
  const beforeCredits = state.credits;
  const beforeStock = state.locations.find((location) => location.id === "earth-surface")!.inventory.food;
  const next = purchaseGoods(state, "earth-surface", "food", 1);
  const afterStock = next.locations.find((location) => location.id === "earth-surface")!.inventory.food;
  assert.equal(afterStock, beforeStock - 1);
  assert.ok(next.credits < beforeCredits);
  assert.equal(state.credits, beforeCredits, "commands must not mutate the input state");
});

test("colony indicators are six separate minimum-gate measures", () => {
  const state = createInitialState();
  const luna = state.locations.find((location) => location.id === "luna-surface")!;
  const indicators = calculateColonyIndicators(luna, state.simHours);
  const report = evaluateColonyCdl(luna, indicators);
  assert.equal(Object.keys(indicators).filter((key) => key !== "updatedAtHours").length, 6);
  assert.ok(report.minimumIndicator <= report.averageIndicator);
  assert.equal(report.nextCdlEligible, report.unmetRequirements.length === 0);
});

test("one simulated week processes facilities, populations and rival accounts without creating reserves", () => {
  const state = createInitialState();
  const before = state.locations.find((location) => location.id === "luna-surface")!;
  const rawBefore = before.inventory["raw-metals"];
  const rivalBefore = state.companies[0].credits;
  const next = advanceHours(state, 24 * 7);
  const luna = next.locations.find((location) => location.id === "luna-surface")!;
  assert.equal(next.simHours, 168);
  assert.ok(luna.inventory["raw-metals"] >= 0);
  assert.ok(luna.inventory["raw-metals"] > rawBefore, "the staffed lunar mine should produce feedstock");
  assert.equal(luna.colony?.lastPopulationUpdateHours, 168);
  assert.ok(next.companies[0].credits < rivalBefore, "rival overhead should be paid from its own account");
  assert.ok(next.locations.every((location) => location.deposits.every((deposit) => deposit.remainingReserveT >= 0)));
});
