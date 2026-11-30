import { useEffect, useMemo, useState } from "react";
import {
  ArrowLeftRight, ArrowUpRight, CalendarClock, ClipboardList, Factory, Gauge, Info, Package,
  PackageCheck, Pause, Play, RefreshCw, Rocket, ShoppingCart, Ship as ShipIcon, X
} from "lucide-react";
import {
  acceptCargoContract, acceptPeopleContract, advanceMinutes, boardPeopleContract, buyShip, cancelMarketOrder, commissionShip, completeCargoContract,
  formatDuration, formatGameClock, formatGameDate, getCargoLoadLimit, getShipFuelCapacity, calculateShipJourney, setShipSailOrientation, refuelShip,
  getDesign, getMarketPrice, launchShip, loadCargo, pickupCargoContract, placeMarketOrder, sellCargoToMarket,
  startAutomatedRoute, startFacilityRepair, startResourceSurvey, stopAutomatedRoute
} from "./sim/engine";
import { COMMODITIES, createInitialState, SHIP_DESIGNS } from "./sim/seed";
import { CELESTIAL_BODIES, getEconomicLocationsForBody } from "./sim/celestialBodies";
import { deserializeGameState, SAVE_KEY, serializeGameState } from "./sim/persistence";
import { FACILITY_DEFINITIONS, getDepositLifeYears } from "./sim/economy";
import { quoteMarketPurchase } from "./sim/markets";
import { marketHistoryKey } from "./sim/marketHistory";
import { getMarketAvailableStock, getMarketSurplusTargetT, getStockBuckets } from "./sim/inventory";
import { calculateColonyIndicators, evaluateColonyCdl } from "./sim/colonies";
import { getEnvironmentalClassName } from "./sim/worlds";
import type { CommodityId, GameState, Location } from "./sim/types";
import SolarSystemView from "./components/SolarSystemView";

type Page = "system" | "worlds" | "colonies" | "markets" | "contracts" | "economy" | "companies" | "fleet" | "shipyard" | "industry";
const currency = (value: number) => `₡ ${Math.round(value).toLocaleString("en-GB")}`;
const tonnes = (value: number) => `${value.toLocaleString("en-GB", { maximumFractionDigits: 1 })} t`;
const minutesPerDay = 1440;
const WORLD_FLAVOUR: Record<string, string> = {
  sol: "The system’s constant, indifferent source of light and energy.",
  mercury: "A scorched world of extremes, where sunlight is an industrial hazard.",
  venus: "A world sealed beneath crushing skies and a runaway greenhouse.",
  earth: "The cradle of civilisation, and still the beating heart of human industry.",
  luna: "A silent frontier of ancient dust, buried ice and hard-won footholds.",
  mars: "A cold desert of lost rivers, buried water and unfinished ambitions.",
  "belt-prospect-01": "A metal-rich fragment: small in gravity, immense in industrial promise.",
  "belt-prospect-02": "Dark carbonaceous rock holding the volatile ingredients of distant industry.",
  "belt-prospect-03": "A compact metallic body, its value measured in recoverable rare metals.",
  "belt-prospect-04": "An isolated mineral prospect waiting for the first serious investment.",
  "earth-orbit-station": "The busy threshold between Earth's surface and the wider Solar System."
};
function marketChartPolyline(points: Array<{ marginalBuyPrice: number }>): string {
  if (points.length < 2) return "";
  const values = points.map((point) => point.marginalBuyPrice);
  const low = Math.min(...values);
  const high = Math.max(...values);
  const span = Math.max(1, high - low);
  return values.map((value, index) => {
    const x = 2 + (index / (values.length - 1)) * 296;
    const y = 54 - ((value - low) / span) * 48;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(" ");
}


function migrateSavedState(): GameState {
  try {
    return deserializeGameState(localStorage.getItem(SAVE_KEY));
  } catch {
    return deserializeGameState(null);
  }
}

function CargoBay({ designId, cargo }: { designId: string; cargo: Partial<Record<CommodityId, number>> }) {
  const design = getDesign(designId);
  const totalSlots = Math.ceil(design.capacityT / design.slotSizeT);
  const loaded = COMMODITIES.flatMap((commodity) =>
    Array.from({ length: Math.round((cargo[commodity.id] ?? 0) / design.slotSizeT) }, () => commodity)
  );
  return (
    <div className="cargo-module">
      <div className="section-line"><span>CARGO MANIFEST</span><strong>{loaded.length} / {totalSlots} SLOTS</strong></div>
      <div className="cargo-slots" style={{ gridTemplateColumns: `repeat(${Math.min(9, totalSlots)}, minmax(0, 1fr))` }}>
        {Array.from({ length: totalSlots }, (_, index) => <div key={index} className={`cargo-slot ${loaded[index] ? `filled ${loaded[index].category}` : ""}`} title={loaded[index]?.name ?? "Empty cargo position"}>{loaded[index]?.shortName.slice(0, 1) ?? ""}</div>)}
      </div>
      {loaded.length > 0 && <div className="cargo-manifest-list">{COMMODITIES.filter((item) => (cargo[item.id] ?? 0) > 0).map((item) => <span key={item.id}>{item.shortName} <b>{tonnes(cargo[item.id] ?? 0)}</b></span>)}</div>}
    </div>
  );
}

function LocationFacts({ location }: { location: Location }) {
  const deposits = location.deposits.filter((deposit) => deposit.discovered);
  return (
    <div className="dossier-facts">
      <div><span>POPULATION</span><strong>{location.population.toLocaleString("en-GB")}</strong></div>
      <div><span>ENVIRONMENT</span><strong>{location.colony ? `CLASS ${location.colony.environmentalClass}` : location.kind.toUpperCase()}</strong></div>
      <div><span>DEVELOPMENT</span><strong>{location.colony ? `CDL ${location.colony.cdl}` : "AUTOMATED / SURVEY"}</strong></div>
      <div><span>DEPOSITS KNOWN</span><strong>{deposits.length}</strong></div>
    </div>
  );
}

function App() {
  const [game, setGame] = useState<GameState>(migrateSavedState);
  const [page, setPage] = useState<Page>("system");
  const [paused, setPaused] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [notice, setNotice] = useState("");
  const [marketLocationId, setMarketLocationId] = useState("earth-surface");
  const [marketPurchaseQuantity, setMarketPurchaseQuantity] = useState(1);
  const [marketOrderCommodity, setMarketOrderCommodity] = useState<CommodityId>("food");
  const [marketOrderSide, setMarketOrderSide] = useState<"buy" | "sell">("buy");
  const [marketOrderQuantity, setMarketOrderQuantity] = useState(1);
  const [marketOrderLimitPrice, setMarketOrderLimitPrice] = useState(0);
  const [selectedWorldId, setSelectedWorldId] = useState("mars");
  const [selectedLocationId, setSelectedLocationId] = useState("luna-surface");
  const [selectedBodyId, setSelectedBodyId] = useState("luna");
  const [informationTab, setInformationTab] = useState<"world" | "colony" | "market" | "fleet">("world");
  const [marketChartRange, setMarketChartRange] = useState<30 | 180 | 365>(30);
  const [selectedShipId, setSelectedShipId] = useState("");
  const [shipInspectorOpen, setShipInspectorOpen] = useState(false);
  const [contractShipId, setContractShipId] = useState("SW-001");
  const [destinationId, setDestinationId] = useState("luna-surface");
  const [cargoId, setCargoId] = useState<CommodityId>("food");
  const [cargoQuantity, setCargoQuantity] = useState(1);
  const [routeDestinationId, setRouteDestinationId] = useState("luna-surface");
  const [routeManifest, setRouteManifest] = useState<Record<CommodityId, number>>({ food: 1, water: 5, medicine: 0, "raw-metals": 0, "rare-metals": 0, volatiles: 0, "raw-fuels": 0, metals: 0, machinery: 0, "habitation-parts": 0, "ship-parts": 0, "refined-fuels": 0, "luxury-1": 0, "luxury-2": 0, "luxury-3": 0 });
  const [routeReturnManifest, setRouteReturnManifest] = useState<Record<CommodityId, number>>({ food: 0, water: 0, medicine: 0, "raw-metals": 0, "rare-metals": 0, volatiles: 0, "raw-fuels": 0, metals: 0, machinery: 0, "habitation-parts": 0, "ship-parts": 0, "refined-fuels": 0, "luxury-1": 0, "luxury-2": 0, "luxury-3": 0 });
  const [repeatRoute, setRepeatRoute] = useState(true);

  useEffect(() => {
    if (paused) return;
    // One simulation hour per real second at 1x. Clock time is interpolated continuously in the map.
    const timer = window.setInterval(() => setGame((current) => advanceMinutes(current, 15 * speed)), 250);
    return () => window.clearInterval(timer);
  }, [paused, speed]);

  useEffect(() => {
    try { localStorage.setItem(SAVE_KEY, serializeGameState(game)); } catch { /* Local saves are optional. */ }
  }, [game]);

  const currentDate = formatGameDate(game.simHours);
  const currentClock = formatGameClock(game.simHours);
  const currentYear = new Date(Date.UTC(2080, 0, 1) + game.simHours * 3600000).getUTCFullYear();
  const selectedLocation = game.locations.find((location) => location.id === selectedLocationId) ?? game.locations[0];
  const selectedBody = CELESTIAL_BODIES.find((body) => body.id === selectedBodyId) ?? CELESTIAL_BODIES[0];
  const selectedBodyParent = selectedBody.parentBodyId
    ? CELESTIAL_BODIES.find((body) => body.id === selectedBody.parentBodyId)
    : undefined;
  const selectedBodyProfile = selectedBody.worldProfileId
    ? game.worlds.find((world) => world.id === selectedBody.worldProfileId)
    : undefined;
  const selectedBodyLocations = getEconomicLocationsForBody(selectedBody, game.locations);
  const selectLocationContext = (locationId: string) => {
    const location = game.locations.find((item) => item.id === locationId);
    if (!location) return;
    setSelectedLocationId(location.id);
    setMarketLocationId(location.id);
    if (location.worldProfileId) {
      const body = CELESTIAL_BODIES.find((item) => item.worldProfileId === location.worldProfileId);
      const world = game.worlds.find((item) => item.id === location.worldProfileId);
      if (body) setSelectedBodyId(body.id);
      if (world) setSelectedWorldId(world.id);
    }
  };
  const selectWorldContext = (worldId: string) => {
    const world = game.worlds.find((item) => item.id === worldId);
    if (!world) return;
    setSelectedWorldId(world.id);
    const body = CELESTIAL_BODIES.find((item) => item.worldProfileId === world.id);
    if (body) setSelectedBodyId(body.id);
    const location = game.locations.find((item) => item.worldProfileId === world.id);
    if (location) {
      setSelectedLocationId(location.id);
      setMarketLocationId(location.id);
    }
  };
  const openContextPage = (target: Page, locationId = selectedLocationId) => {
    selectLocationContext(locationId);
    setPage(target);
  };
  const handleSelectBody = (id: string) => {
    const body = CELESTIAL_BODIES.find((candidate) => candidate.id === id);
    if (!body) return;
    setSelectedBodyId(body.id);
    if (body.worldProfileId) {
      setSelectedWorldId(body.worldProfileId);
    }
    const associatedLocation = getEconomicLocationsForBody(body, game.locations)[0];
    if (associatedLocation) {
      setSelectedLocationId(associatedLocation.id);
      setMarketLocationId(associatedLocation.id);
    }
  };
  const knownDeposits = selectedLocation.deposits.filter((deposit) => deposit.discovered);
  const undiscoveredDeposits = selectedLocation.deposits.filter((deposit) => !deposit.discovered);
  const activeSurvey = game.surveyMissions.find((mission) => mission.locationId === selectedLocation.id && mission.status === "active");
  const localSurveyVessel = game.ships.find((ship) => (!ship.ownerCompanyId || ship.ownerCompanyId === "player") && ship.locationId === selectedLocation.id && ship.status === "docked");
  const localSurveyHistory = game.surveyMissions.filter((mission) => mission.locationId === selectedLocation.id);
  const selectedWorld = game.worlds.find((world) => world.id === selectedWorldId) ?? game.worlds[0];
  const colonyLocations = game.locations.filter((location) => !!location.colony);
  const activeColonyLocation = colonyLocations.find((location) => location.id === selectedLocationId) ?? colonyLocations[0];
  const worldEconomicLocations = game.locations.filter((location) => location.worldProfileId === selectedWorld.id);
  const marketLocation = game.locations.find((location) => location.id === marketLocationId) ?? game.locations[0];
  const marketStockTonnes = COMMODITIES.reduce((sum, item) => sum + (marketLocation.inventory[item.id] ?? 0), 0);
  const marketAvailableTonnes = COMMODITIES.reduce((sum, item) => sum + getMarketAvailableStock(marketLocation, item.id), 0);
  const marketDailyProduction = COMMODITIES.reduce((sum, item) => sum + (marketLocation.productionPerDay[item.id] ?? 0), 0);
  const marketDailyConsumption = COMMODITIES.reduce((sum, item) => sum + (marketLocation.consumptionPerDay[item.id] ?? 0), 0);
  const marketPressureItems = COMMODITIES.map((item) => {
    const stock = marketLocation.inventory[item.id] ?? 0;
    const target = marketLocation.targetStock[item.id] ?? 0;
    const use = marketLocation.consumptionPerDay[item.id] ?? 0;
    const coverage = target > 0 ? stock / target : stock > 0 ? 2 : 0;
    const daysRemaining = use > 0 ? stock / use : Infinity;
    return { item, stock, target, use, coverage, daysRemaining, available: getMarketAvailableStock(marketLocation, item.id), price: getMarketPrice(marketLocation, item.id) };
  }).filter((item) => item.use > 0 || item.target > 0 || item.stock > 0)
    .sort((a, b) => a.coverage - b.coverage || a.daysRemaining - b.daysRemaining);
  const marketPressureCount = marketPressureItems.filter((item) => item.coverage < 0.8).length;
  const marketOrderLimit = marketOrderLimitPrice > 0 ? marketOrderLimitPrice : getMarketPrice(marketLocation, marketOrderCommodity);
  const selectedMarketPriceHistory = game.marketPriceHistory[marketHistoryKey(marketLocation.id, marketOrderCommodity)] ?? [];
  const marketOrderOpen = game.marketOrders.filter((order) => order.locationId === marketLocation.id && (order.status === "open" || order.status === "partial"))
    .sort((a, b) => a.createdAtHours - b.createdAtHours || a.id.localeCompare(b.id));
  const marketOrderHistory = game.marketOrders.filter((order) => order.locationId === marketLocation.id && !["open", "partial"].includes(order.status)).slice(-8).reverse();
  const marketTradeHistory = game.marketTrades.filter((trade) => trade.locationId === marketLocation.id).slice(-10).reverse();
  const colonyProcurementOpen = game.colonyProcurementOrders.filter((order) => order.locationId === marketLocation.id && ["open", "partial"].includes(order.status))
    .sort((a, b) => ["emergency", "operational", "reserve"].indexOf(a.priority) - ["emergency", "operational", "reserve"].indexOf(b.priority) || a.createdAtHours - b.createdAtHours);
  const colonyProcurementHistory = game.colonyProcurementOrders.filter((order) => order.locationId === marketLocation.id && !["open", "partial"].includes(order.status)).slice(-6).reverse();
  const playerShips = game.ships.filter((ship) => !ship.ownerCompanyId || ship.ownerCompanyId === "player");
  const selectedShip = playerShips.find((ship) => ship.id === selectedShipId) ?? playerShips[0];
  const contractShip = playerShips.find((ship) => ship.id === contractShipId) ?? selectedShip;
  const selectedDesign = selectedShip ? getDesign(selectedShip.designId) : undefined;
  const fleetInTransit = playerShips.filter((ship) => ship.status === "in_transit").length;
  const cargoInTransit = playerShips.reduce((sum, ship) => sum + Object.values(ship.cargo).reduce((value, quantity) => value + (quantity ?? 0), 0), 0);
  const playerShipIds = new Set(playerShips.map((ship) => ship.id));
  const playerActiveCargoContracts = game.contracts.filter((contract) =>
    !!contract.assignedShipId && playerShipIds.has(contract.assignedShipId)
    && (contract.status === "accepted" || contract.status === "picked_up")
  );
  const playerActivePeopleContracts = game.peopleContracts.filter((contract) =>
    !!contract.assignedShipId && playerShipIds.has(contract.assignedShipId)
    && ["accepted", "aboard", "working", "return_due", "returning"].includes(contract.status)
  );
  const playerBuyOrderEscrow = game.marketOrders.filter((order) => order.ownerCompanyId === "player"
    && order.side === "buy" && ["open", "partial"].includes(order.status))
    .reduce((sum, order) => sum + order.escrowedFundsCredits, 0);
  const playerReservedSellStock = game.marketOrders.filter((order) => order.ownerCompanyId === "player"
    && order.side === "sell" && ["open", "partial"].includes(order.status))
    .reduce((sum, order) => sum + order.remainingT, 0);
  const playerContractEscrowReceivable =
    playerActiveCargoContracts.reduce((sum, contract) => sum + contract.escrowedCredits, 0)
    + playerActivePeopleContracts.reduce((sum, contract) => sum + contract.escrowedCredits, 0);
  const playerCompletedContractReceipts =
    game.contracts.filter((contract) => contract.status === "completed" && !!contract.assignedShipId && playerShipIds.has(contract.assignedShipId))
      .reduce((sum, contract) => sum + contract.rewardCredits, 0)
    + game.peopleContracts.filter((contract) => contract.status === "completed" && !!contract.assignedShipId && playerShipIds.has(contract.assignedShipId))
      .reduce((sum, contract) => sum + contract.rewardCredits, 0);
  const playerSellOrderReceipts = game.marketOrders.filter((order) => order.ownerCompanyId === "player" && order.side === "sell")
    .reduce((sum, order) => sum + (order.quantityT - order.remainingT) * order.limitPriceCreditsPerT, 0);
  const playerWarehouseTotals = COMMODITIES.reduce((totals, commodity) => {
    totals[commodity.id] = game.locations.reduce((sum, location) => sum + (location.companyInventory[commodity.id] ?? 0), 0);
    return totals;
  }, {} as Partial<Record<CommodityId, number>>);
  const playerWarehouseTonnes = Object.values(playerWarehouseTotals).reduce((sum, quantity) => sum + (quantity ?? 0), 0);
  const playerPassengersOnboard = playerShips.reduce((sum, ship) => sum + (ship.passengersOnboard ?? 0), 0);
  const events = useMemo(() => game.activities.slice(0, 12), [game.activities]);
  const routeOrigin = selectedShip ? game.locations.find((location) => location.id === selectedShip.locationId) : undefined;
  const routeDestination = game.locations.find((location) => location.id === routeDestinationId);
  const routeCapacity = routeOrigin && selectedDesign ? getCargoLoadLimit(routeOrigin, selectedDesign) : selectedDesign?.capacityT ?? 0;
  const routeCargoTotal = COMMODITIES.reduce((sum, item) => sum + (routeManifest[item.id] ?? 0), 0);
  const routeReturnCargoTotal = COMMODITIES.reduce((sum, item) => sum + (routeReturnManifest[item.id] ?? 0), 0);
  const routePurchaseEstimate = routeOrigin ? COMMODITIES.reduce((sum, item) => sum + getMarketPrice(routeOrigin, item.id) * (routeManifest[item.id] ?? 0), 0) : 0;
  const routeReturnPurchaseEstimate = routeDestination ? COMMODITIES.reduce((sum, item) => sum + getMarketPrice(routeDestination, item.id) * (routeReturnManifest[item.id] ?? 0), 0) : 0;
  // The default route destination can match a restored vessel's current location.
  // Treat that as an unconfigured route preview rather than invoking the travel
  // calculator, which correctly rejects zero-distance journeys.
  const routeOutboundTravel = routeOrigin && routeDestination && routeOrigin.id !== routeDestination.id && selectedShip && selectedDesign
    ? calculateShipJourney(game, selectedShip.id, routeOrigin.id, routeDestination.id, routeManifest)
    : undefined;
  const routeReturnTravel = routeOrigin && routeDestination && selectedShip && selectedDesign && routeOutboundTravel
    ? calculateShipJourney(game, selectedShip.id, routeDestination.id, routeOrigin.id, routeReturnManifest, routeOutboundTravel.plan.arrivalHours)
    : undefined;
  const fuelUnitPrice = routeOrigin ? getMarketPrice(routeOrigin, "refined-fuels") : 0;
  const routeFuelEstimate = routeOutboundTravel && routeReturnTravel
    ? routeOutboundTravel.plan.plannedPropellantT * fuelUnitPrice
      + routeReturnTravel.plan.plannedPropellantT * (routeDestination ? getMarketPrice(routeDestination, "refined-fuels") : fuelUnitPrice)
    : 0;
  const manualTravelEstimate = selectedShip && selectedDesign && routeOrigin && destinationId && selectedShip.locationId !== destinationId
    ? calculateShipJourney(game, selectedShip.id, selectedShip.locationId, destinationId, selectedShip.cargo)
    : undefined;
  const selectedJourneyInfo = selectedShip?.journeyPlan ? (
    <div className="journey-telemetry">
      <small>{selectedShip.journeyPhase?.toUpperCase() ?? "ARRIVING"} · {selectedShip.journeyVelocityMps?.toFixed(0) ?? "0"} m/s</small>
      <small>ACCEL {formatDuration(selectedShip.journeyPlan.accelerationHours)} · COAST {formatDuration(selectedShip.journeyPlan.coastingHours)} · BRAKE {formatDuration(selectedShip.journeyPlan.brakingHours)} · APPROACH {formatDuration(selectedShip.journeyPlan.approachHours)} · DOCK {formatDuration(selectedShip.journeyPlan.dockingHours)}</small>
      <small>PROPELLANT {(selectedShip.journeyPropellantConsumedT ?? 0).toFixed(2)} / {selectedShip.journeyPlan.plannedPropellantT.toFixed(2)} t used · DISTANCE {selectedShip.journeyPlan.distanceAU.toFixed(4)} AU</small>
      {selectedShip.journeyPositionAU && <small>POSITION {selectedShip.journeyPositionAU.x.toFixed(4)}, {selectedShip.journeyPositionAU.y.toFixed(4)}, {selectedShip.journeyPositionAU.z.toFixed(4)} AU</small>}
    </div>
  ) : null;

  useEffect(() => {
    if (selectedShip && selectedShip.locationId === routeDestinationId) {
      const alternative = game.locations.find((location) => location.id !== selectedShip.locationId);
      if (alternative) setRouteDestinationId(alternative.id);
    }
    if (selectedShip && selectedShip.locationId === destinationId) {
      const alternative = game.locations.find((location) => location.id !== selectedShip.locationId);
      if (alternative) setDestinationId(alternative.id);
    }
    if (selectedShip && selectedDesign && !selectedDesign.compatible.includes(cargoId)) setCargoId(selectedDesign.compatible[0]);
    if (selectedDesign) {
      setRouteManifest((current) => Object.fromEntries(COMMODITIES.map((item) => [item.id, selectedDesign.compatible.includes(item.id) ? current[item.id] ?? 0 : 0])) as Record<CommodityId, number>);
      setRouteReturnManifest((current) => Object.fromEntries(COMMODITIES.map((item) => [item.id, selectedDesign.compatible.includes(item.id) ? current[item.id] ?? 0 : 0])) as Record<CommodityId, number>);
    }
  }, [selectedShip?.id, selectedShip?.locationId, routeDestinationId, destinationId, selectedDesign?.id, cargoId, game.locations]);

  function perform(action: () => GameState) {
    try { setGame(action()); setNotice(""); }
    catch (error) { setNotice(error instanceof Error ? error.message : "The requested operation could not be completed."); }
  }
  function stepTime(minutes: number) {
    setPaused(true);
    setGame((current) => advanceMinutes(current, minutes));
  }
  function startNewGame() {
    const confirmed = window.confirm(
      "Start a new STARWAYS campaign? This will replace your current autosaved campaign with a fresh start in 2080. This cannot be undone."
    );
    if (!confirmed) return;

    const freshGame = createInitialState();
    try { localStorage.setItem(SAVE_KEY, serializeGameState(freshGame)); } catch { /* Local saves are optional. */ }
    setGame(freshGame);
    setPage("system");
    setPaused(true);
    setSpeed(1);
    setNotice("New campaign started in 2080. The simulation is paused and ready for a fresh playtest.");
    setMarketLocationId("earth-surface");
    setMarketPurchaseQuantity(1);
    setMarketOrderCommodity("food");
    setMarketOrderSide("buy");
    setMarketOrderQuantity(1);
    setMarketOrderLimitPrice(0);
    setSelectedWorldId("mars");
    setSelectedLocationId("luna-surface");
    setSelectedBodyId("luna");
    setInformationTab("world");
    setMarketChartRange(30);
    setSelectedShipId("");
    setShipInspectorOpen(false);
    setContractShipId("SW-001");
    setDestinationId("luna-surface");
    setCargoId("food");
    setCargoQuantity(1);
    setRouteDestinationId("luna-surface");
    setRouteManifest({ food: 1, water: 5, medicine: 0, "raw-metals": 0, "rare-metals": 0, volatiles: 0, "raw-fuels": 0, metals: 0, machinery: 0, "habitation-parts": 0, "ship-parts": 0, "refined-fuels": 0, "luxury-1": 0, "luxury-2": 0, "luxury-3": 0 });
    setRouteReturnManifest({ food: 0, water: 0, medicine: 0, "raw-metals": 0, "rare-metals": 0, volatiles: 0, "raw-fuels": 0, metals: 0, machinery: 0, "habitation-parts": 0, "ship-parts": 0, "refined-fuels": 0, "luxury-1": 0, "luxury-2": 0, "luxury-3": 0 });
    setRepeatRoute(true);
  }
  function submitMarketOrder() {
    perform(() => placeMarketOrder(game, marketLocation.id, marketOrderCommodity, marketOrderSide, marketOrderQuantity, marketOrderLimit));
  }
  function withdrawMarketOrder(orderId: string) {
    perform(() => cancelMarketOrder(game, orderId));
  }
  function loadShip() { if (selectedShip) perform(() => loadCargo(game, selectedShip.id, cargoId, cargoQuantity)); }
  function launchSelectedShip() { if (selectedShip) perform(() => launchShip(game, selectedShip.id, destinationId)); }
  function refuelSelectedShip() { if (selectedShip) perform(() => refuelShip(game, selectedShip.id)); }
  function programRoute() {
    if (selectedShip) {
      perform(() => startAutomatedRoute(game, selectedShip.id, routeDestinationId, routeManifest, repeatRoute, [], routeReturnManifest));
    }
  }
  function stopRoute() { if (selectedShip) perform(() => stopAutomatedRoute(game, selectedShip.id)); }
  function acceptFreightContract(contractId: string) {
    if (contractShip) perform(() => acceptCargoContract(game, contractId, contractShip.id));
  }
  function collectFreightContract(contractId: string) {
    perform(() => pickupCargoContract(game, contractId));
  }
  function acceptPeopleTransport(contractId: string) {
    if (contractShip) perform(() => acceptPeopleContract(game, contractId, contractShip.id));
  }
  function boardPeopleTransport(contractId: string) {
    perform(() => boardPeopleContract(game, contractId));
  }
  function dispatchPeopleTransport(contractId: string) {
    const contract = game.peopleContracts.find((item) => item.id === contractId);
    const ship = contract?.assignedShipId ? game.ships.find((item) => item.id === contract.assignedShipId) : undefined;
    if (contract && ship) perform(() => launchShip(game, ship.id, contract.status === "returning" ? contract.originId : contract.destinationId));
  }
  function dispatchFreightContract(contractId: string) {
    const contract = game.contracts.find((item) => item.id === contractId);
    if (contract?.assignedShipId) perform(() => launchShip(game, contract.assignedShipId!, contract.destinationId));
  }
  function settleFreightContract(contractId: string) {
    perform(() => completeCargoContract(game, contractId));
  }
  const tabs: Array<{ id: Page; label: string }> = [
    { id: "system", label: "System" }, { id: "economy", label: "Economy" },
    { id: "companies", label: "Companies" }, { id: "contracts", label: "Contracts" },
    { id: "fleet", label: "Fleet" }, { id: "shipyard", label: "Shipyard" },
    { id: "industry", label: "Industry" }
  ];

  return (
    <div className="starways-shell">
      <header className="command-header">
        <div className="brand">
          <div className="brand-symbol"><i/><i/><i/></div>
          <div><strong>STARWAYS</strong><span>INTERPLANETARY TRANSPORT & COMMERCE</span></div>
        </div>
        <nav className="primary-nav" aria-label="Main navigation">
          {tabs.map((tab) => <button key={tab.id} className={page === tab.id ? "active" : ""} onClick={() => setPage(tab.id)}>{tab.label}</button>)}
        </nav>
        <div className="capital-chip"><span>AVAILABLE CAPITAL</span><strong>{currency(game.credits)}</strong></div>
        <button className="time-play" onClick={startNewGame} title="Start a fresh campaign"><RefreshCw size={14}/><span>New Game</span></button>
      </header>

      <section className="timebar">
        <div className="time-date"><CalendarClock size={15}/><strong>{currentDate}</strong><b>{currentClock}</b><span>SIM YEAR {currentYear}</span></div>
        <div className="time-actions">
          <button className={paused ? "time-play" : "time-pause"} onClick={() => setPaused((value) => !value)} title={paused ? "Resume simulation" : "Pause simulation"}>{paused ? <Play size={14}/> : <Pause size={14}/>}<span>{paused ? "Resume" : "Pause"}</span></button>
          <span className="time-divider"/>
          <span className="time-caption">PLAYBACK</span>
          {[1, 2, 3, 4].map((value) => <button key={value} className={speed === value ? "speed-choice active" : "speed-choice"} onClick={() => setSpeed(value)}>{value}×</button>)}
          <span className="time-divider"/>
          <span className="time-caption">ADVANCE</span>
          {[{ label: "+1m", minutes: 1 }, { label: "+1h", minutes: 60 }, { label: "+6h", minutes: 360 }, { label: "+1d", minutes: minutesPerDay }, { label: "+2d", minutes: 2 * minutesPerDay }, { label: "+3d", minutes: 3 * minutesPerDay }, { label: "+4d", minutes: 4 * minutesPerDay }].map((item) => <button key={item.label} className="step-choice" onClick={() => stepTime(item.minutes)}>{item.label}</button>)}
        </div>
        <div className="time-status"><i className={paused ? "paused" : ""}/>{paused ? "PAUSED" : "RUNNING"}</div>
      </section>

      {notice && <div className="notice-strip"><Info size={15}/><span>{notice}</span><button onClick={() => setNotice("")}><X size={14}/></button></div>}

      <main className="main-content">
        {page === "system" && (
          <div className="system-layout">
            <section className="map-panel">
              <div className="panel-top"><div><span className="eyebrow">SOL SYSTEM · STRATEGIC PLOT</span><h1>System overview</h1></div><div className="map-tools"><span><i className="legend-dot planet"/>PLANETS</span><span><i className="legend-dot ship"/>VESSELS</span><span><i className="legend-dot orbit"/>ORBITAL PATHS</span></div></div>
              <div className="map-frame">
                <SolarSystemView ships={playerShips} locations={game.locations} bodies={CELESTIAL_BODIES} simHours={game.simHours} speed={speed} paused={paused}
                  selectedShipId={shipInspectorOpen ? selectedShipId : ""} hoveredShipId="" selectedBodyId={selectedBody.id}
                  onSelectBody={handleSelectBody} onSelectShip={(id) => { setSelectedShipId(id); setShipInspectorOpen(!!id); if (id) setInformationTab("fleet"); }} onHoverShip={() => undefined}
                  onOpenShip={(id) => { setSelectedShipId(id); setShipInspectorOpen(true); setInformationTab("fleet"); }}/>
              </div>
              <div className="map-footer"><span>DRAG TO PAN · SCROLL TO ZOOM · SELECT A BODY OR VESSEL</span><span>SIMULATION RESOLUTION: 1 MINUTE</span></div>
            </section>
            <aside className="side-column">
              <section className="panel location-panel intel-panel">
                <div className="panel-top compact intel-panel-heading">
                  <div><span className="eyebrow">{informationTab === "fleet" ? "SYSTEM OPERATIONS" : "CELESTIAL BODY RECORD"}</span><h2>{informationTab === "fleet" ? "Company Fleet" : selectedBody.name}</h2>
                    <p className="body-flavour">{informationTab === "fleet" ? "Vessel status, cargo, refuelling and automated trade routes." : WORLD_FLAVOUR[selectedBody.id] ?? "An uncharted presence in the Solar System, with more to discover."}</p>
                    <p>{informationTab === "fleet" ? "SYSTEM-WIDE VESSEL REGISTER" : `${selectedBody.kind.toUpperCase().replace("-", " ")}${selectedBodyParent ? ` · Orbits ${selectedBodyParent.name}` : " · Primary system body"}`}</p>
                  </div>
                  <span className="location-type">{informationTab === "fleet" ? "FLEET" : selectedBody.kind.toUpperCase().replace("-", " ")}</span>
                </div>
                <div className="intel-context-line">
                  <span>{informationTab === "fleet" ? `${fleetInTransit} VESSELS UNDERWAY` : selectedBodyProfile ? `CLASS ${selectedBodyProfile.intrinsicEnvironmentalClass} WORLD` : "NO WORLD PROFILE"}</span>
                  <span>{informationTab === "fleet" ? `${playerShips.length} COMPANY VESSELS` : `${selectedBodyLocations.length} ECONOMIC LOCATION${selectedBodyLocations.length === 1 ? "" : "S"}`}</span>
                </div>
                <div className="intel-tabs" role="tablist" aria-label="Celestial body information">
                  <button role="tab" aria-selected={informationTab === "world"} className={informationTab === "world" ? "active" : ""} onClick={() => setInformationTab("world")}>World</button>
                  <button role="tab" aria-selected={informationTab === "colony"} className={informationTab === "colony" ? "active" : ""} disabled={!selectedBodyLocations.some((location) => !!location.colony)} onClick={() => setInformationTab("colony")}>Colony</button>
                  <button role="tab" aria-selected={informationTab === "market"} className={informationTab === "market" ? "active" : ""} disabled={!selectedBodyLocations.length} onClick={() => { setMarketLocationId(selectedLocation.id); setInformationTab("market"); }}>Market</button>
                  <button role="tab" aria-selected={informationTab === "fleet"} className={informationTab === "fleet" ? "active" : ""} onClick={() => setInformationTab("fleet")}>Company Fleet</button>
                </div>
                <div className="intel-tab-content">
                  {informationTab === "world" && (
                    selectedBodyProfile ? <div className="intel-section">
                      <div className="panel-top compact"><div><span className="eyebrow">PHYSICAL ENVIRONMENT</span><h3>{selectedBodyProfile.name}</h3><p>Intrinsic Class {selectedBodyProfile.intrinsicEnvironmentalClass} · {getEnvironmentalClassName(selectedBodyProfile.intrinsicEnvironmentalClass)}</p></div><span className="cdl-pill">{selectedBodyProfile.terraformingPotential === "none" ? "NO TERRAFORMING" : selectedBodyProfile.terraformingPotential.toUpperCase().replaceAll("-", " ")}</span></div>
                      <div className="intel-metric-grid">
                        <div><span>RADIUS</span><strong>{selectedBodyProfile.radiusKm.toLocaleString("en-GB")} km</strong></div>
                        <div><span>GRAVITY</span><strong>{selectedBodyProfile.gravityG.toFixed(3)} g</strong></div>
                        <div><span>ATMOSPHERE</span><strong>{selectedBodyProfile.surfacePressureKPa.toLocaleString("en-GB")} kPa</strong></div>
                        <div><span>MEAN TEMP.</span><strong>{selectedBodyProfile.meanSurfaceTemperatureK} K</strong></div>
                        <div><span>RADIATION</span><strong>{selectedBodyProfile.radiationBand.toUpperCase()}</strong></div>
                        <div><span>SOLAR FLUX</span><strong>{selectedBodyProfile.solarFluxRelativeEarth.toFixed(2)}× Earth</strong></div>
                        <div><span>LIQUID WATER</span><strong>{selectedBodyProfile.accessibleLiquidWater.toUpperCase()}</strong></div>
                        <div><span>GEOLOGY</span><strong>{selectedBodyProfile.geologicalActivity.toUpperCase()}</strong></div>
                      </div>
                      <div className="section-line"><span>ASSOCIATED LOCATIONS</span><strong>{selectedBodyLocations.length}</strong></div>
                      {selectedBodyLocations.length ? selectedBodyLocations.map((location) => <button className="intel-location-choice" key={location.id} onClick={() => selectLocationContext(location.id)}><span><strong>{location.name}</strong><small>{location.subtitle}</small></span><b>{location.colony ? `CDL ${location.colony.cdl}` : location.kind.toUpperCase()}</b></button>) : <p className="empty-note">No active economic location is associated with this body. Its physical identity exists independently of settlement or trade.</p>}
                      {selectedBodyProfile.environmentalConstraints.length > 0 && <><div className="section-line"><span>ENVIRONMENTAL CONSTRAINTS</span><strong>{selectedBodyProfile.environmentalConstraints.length}</strong></div><ul className="world-constraint-list">{selectedBodyProfile.environmentalConstraints.map((item) => <li key={item}>{item}</li>)}</ul></>}
                    </div> : <div className="infrastructure-note"><Info size={15}/><span>No physical world profile is recorded for this celestial body.</span></div>
                  )}
                  {informationTab === "colony" && (
                    selectedLocation.colony ? <div className="intel-section">
                      <div className="panel-top compact"><div><span className="eyebrow">COLONY ADMINISTRATION · {selectedLocation.kind.toUpperCase()}</span><h3>{selectedLocation.name}</h3><p>{selectedLocation.population.toLocaleString("en-GB")} population · {selectedLocation.facilities.length} facilities</p></div><span className="cdl-pill">CDL {selectedLocation.colony.cdl}</span></div>
                      <div className="intel-metric-grid">
                        <div><span>POPULATION</span><strong>{selectedLocation.population.toLocaleString("en-GB")}</strong></div>
                        <div><span>KNOWN DEPOSITS</span><strong>{selectedLocation.deposits.filter((deposit) => deposit.discovered).length}</strong></div>
                        <div><span>FACILITIES</span><strong>{selectedLocation.facilities.length}</strong></div>
                        <div><span>POWER BALANCE</span><strong>{selectedLocation.energy ? `${(selectedLocation.energy.generationMwhPerWeek - selectedLocation.energy.consumptionMwhPerWeek >= 0 ? "+" : "") + (selectedLocation.energy.generationMwhPerWeek - selectedLocation.energy.consumptionMwhPerWeek).toFixed(1)} MWh/wk` : "N/A"}</strong></div>
                      </div>
                      <div className="section-line"><span>INDUSTRIAL STATUS</span><strong>{selectedLocation.facilities.filter((facility) => facility.productionEnabled && facility.condition > 0 && !facility.lastBlockedReason).length} / {selectedLocation.facilities.length} ACTIVE</strong></div>
                      {selectedLocation.facilities.map((facility) => <div className="colony-facility-row" key={facility.id}><div><strong>{facility.name}</strong><small>{facility.operatingMode.toUpperCase()} · {Math.round(facility.condition * 100)}% condition</small></div><span className={facility.productionEnabled && facility.condition > 0 && !facility.lastBlockedReason ? "positive" : "negative"}>{facility.lastBlockedReason ? facility.lastBlockedReason.replaceAll("-", " ").toUpperCase() : facility.productionEnabled ? "OPERATING" : "STOPPED"}</span></div>)}
                      <div className="section-line"><span>ESSENTIAL SUPPLIES</span><strong>LOCAL COVERAGE</strong></div>
                      {(["food", "water", "medicine"] as const).map((id) => { const item = COMMODITIES.find((commodity) => commodity.id === id)!; const stock = selectedLocation.inventory[id] ?? 0; const use = selectedLocation.consumptionPerDay[id] ?? 0; const days = use > 0 ? stock / use : Infinity; const target = selectedLocation.targetStock[id] ?? 0; const coverage = target > 0 ? Math.min(100, stock / target * 100) : stock > 0 ? 100 : 0; return <div className="colony-supply-row" key={id}><div><strong>{item.name}</strong><small>{tonnes(stock)} · {Number.isFinite(days) ? `${days.toFixed(1)} days cover` : "No recorded daily use"}</small></div><div className="progress-track"><i style={{width:`${coverage}%`}}/></div></div>; })}
                      <div className="finance-grid"><div><span>OPERATING FUNDS</span><strong>{currency(selectedLocation.colony.finances.operatingFunds)}</strong></div><div><span>COMMITTED FUNDS</span><strong>{currency(selectedLocation.colony.finances.committedFunds)}</strong></div><div><span>AVAILABLE CAPITAL</span><strong>{currency(selectedLocation.colony.finances.availableCapital)}</strong></div></div>
                    </div> : <p className="empty-note">No colony is established at this economic location.</p>
                  )}
                  {informationTab === "fleet" && (
                    <div className="intel-section system-fleet-tab">
                      <div className="panel-top compact"><div><span className="eyebrow">COMPANY OPERATIONS</span><h3>Company Fleet</h3><p>{playerShips.length} vessels · {fleetInTransit} underway · {playerShips.length - fleetInTransit} docked</p></div></div>
                      <div className="system-fleet-list">
                        {playerShips.map((ship) => {
                          const design = getDesign(ship.designId);
                          const location = game.locations.find((item) => item.id === ship.locationId);
                          const destination = ship.destinationId ? game.locations.find((item) => item.id === ship.destinationId) : undefined;
                          const cargo = Object.values(ship.cargo).reduce((sum, value) => sum + (value ?? 0), 0);
                          return <button type="button" key={ship.id} className={selectedShip?.id === ship.id ? "system-fleet-row selected" : "system-fleet-row"} onClick={() => setSelectedShipId(ship.id)}>
                            <span><strong>{ship.name}</strong><small>{design.name} · {ship.status === "in_transit" ? `${location?.name} → ${destination?.name} · ${formatDuration(ship.journeyRemainingHours)}` : location?.name ?? "Unknown location"}</small></span>
                            <b>{cargo.toFixed(1)} / {design.capacityT} t</b>
                          </button>;
                        })}
                        {!playerShips.length && <p className="empty-note">No company vessels are registered.</p>}
                      </div>
                      {selectedShip && selectedDesign && <div className="system-ship-config">
                        <div className="section-line"><span>SHIP CONFIGURATION</span><strong>{selectedShip.id}</strong></div>
                        <div className="system-ship-config-head"><div><strong>{selectedShip.name}</strong><small>{selectedDesign.propulsion} · {selectedDesign.capacityT} t cargo · {selectedShip.journeyPlan ? formatDuration(selectedShip.journeyPlan.totalHours) + " current leg" : "journey time calculated per route"}</small></div><span className={`status-pill ${selectedShip.status}`}>{selectedShip.status.replace("_"," ").toUpperCase()}</span></div>
                        <div className="ship-passenger-capacity"><span>PROPELLANT</span><strong>{(selectedShip.fuelT ?? 0).toFixed(2)} / {getShipFuelCapacity(selectedDesign).toFixed(2)} t</strong></div>
                        {selectedShip.routeOrder && <div className="route-status"><strong>ACTIVE ROUTE · {selectedShip.routeOrder.repeat ? "REPEATING" : "ONE CYCLE"}</strong><span>{game.locations.find((item) => item.id === selectedShip.routeOrder?.originId)?.name} → {game.locations.find((item) => item.id === selectedShip.routeOrder?.destinationId)?.name} → {game.locations.find((item) => item.id === selectedShip.routeOrder?.originId)?.name}</span><small>Next leg: {game.locations.find((item) => item.id === selectedShip.destinationId)?.name ?? "Awaiting dispatch"}</small><button type="button" onClick={stopRoute}>Stop after return</button></div>}
                        {selectedShip.status === "in_transit" ? <div className="journey-status"><strong>{selectedShip.journeyPhase?.toUpperCase() ?? "IN TRANSIT"}</strong><span>Interception at {game.locations.find((item) => item.id === selectedShip.destinationId)?.name} in {formatDuration(selectedShip.journeyRemainingHours)}</span><div className="progress-track"><i style={{width:`${100 - selectedShip.journeyRemainingHours / Math.max(1,selectedShip.journeyTotalHours) * 100}%`}}/></div>{selectedJourneyInfo}</div> : (
                          <>
                            <div className="system-ship-actions">
                              <button type="button" disabled={(selectedShip.fuelT ?? 0) >= getShipFuelCapacity(selectedDesign) - .0001} onClick={() => perform(() => refuelShip(game,selectedShip.id))}>Refuel at {routeOrigin?.name ?? "origin"}</button>
                              <button type="button" disabled={Object.values(selectedShip.cargo).every((value) => !value || value <= 0)} onClick={() => perform(() => launchShip(game,selectedShip.id,destinationId))}>Dispatch manually</button>
                            </div>
                            {!selectedShip.routeOrder && <div className="system-route-editor">
                              <div className="section-line"><span>REPEAT TRADE ROUTE</span><label className="checkbox-label"><input type="checkbox" checked={repeatRoute} onChange={(event) => setRepeatRoute(event.target.checked)}/> Repeat cycle</label></div>
                              <div className="system-route-legs">
                                <label>ORIGIN<select value={selectedShip.locationId} disabled><option value={selectedShip.locationId}>{routeOrigin?.name ?? selectedShip.locationId}</option></select></label>
                                <span>→</span>
                                <label>DESTINATION<select value={routeDestinationId} onChange={(event) => setRouteDestinationId(event.target.value)}>{game.locations.filter((location) => location.id !== selectedShip.locationId).map((location) => <option key={location.id} value={location.id}>{location.name}</option>)}</select></label>
                              </div>
                              <div className="system-route-manifest">
                                <div><strong>ORIGIN PICK UP → DESTINATION DROP OFF</strong><small>Buy at origin and deliver to destination</small></div>
                                {COMMODITIES.filter((item) => selectedDesign.compatible.includes(item.id)).map((item) => <label key={item.id}><span>{item.shortName}</span><input type="number" min="0" step={selectedDesign.slotSizeT} value={routeManifest[item.id] ?? 0} onChange={(event) => setRouteManifest((current) => ({...current,[item.id]:Math.max(0,Number(event.target.value)||0)}))}/></label>)}
                              </div>
                              <div className="system-route-manifest return">
                                <div><strong>DESTINATION PICK UP → ORIGIN DROP OFF</strong><small>Buy at destination and deliver on the return leg</small></div>
                                {COMMODITIES.filter((item) => selectedDesign.compatible.includes(item.id)).map((item) => <label key={item.id}><span>{item.shortName}</span><input type="number" min="0" step={selectedDesign.slotSizeT} value={routeReturnManifest[item.id] ?? 0} onChange={(event) => setRouteReturnManifest((current) => ({...current,[item.id]:Math.max(0,Number(event.target.value)||0)}))}/></label>)}
                              </div>
                              <div className="route-estimate"><span>OUTBOUND {routeCargoTotal} / {routeCapacity} t · {currency(routePurchaseEstimate)} · {routeOutboundTravel ? formatDuration(routeOutboundTravel.plan.totalHours) : "—"}</span><span>RETURN {routeReturnCargoTotal} t · {currency(routeReturnPurchaseEstimate)} · {routeReturnTravel ? formatDuration(routeReturnTravel.plan.totalHours) : "—"}</span><span>ROUND-TRIP PROPELLANT COST {currency(routeFuelEstimate)}</span></div>
                              <button type="button" className="action-button primary" disabled={(routeCargoTotal <= 0 && routeReturnCargoTotal <= 0) || routeCargoTotal > routeCapacity || routeReturnCargoTotal > (routeDestination ? getCargoLoadLimit(routeDestination,selectedDesign) : selectedDesign.capacityT) || !routeDestinationId || routeDestinationId === selectedShip.locationId} onClick={programRoute}><ArrowLeftRight size={14}/> Program origin → destination → origin</button>
                            </div>}
                          </>
                        )}
                      </div>}
                    </div>
                  )}
                  {informationTab === "market" && (
                    <div className="intel-section">
                      <div className="panel-top compact"><div><span className="eyebrow">LOCAL COMMODITY EXCHANGE</span><h3>{marketLocation.name}</h3><p>Local prices and stock. Goods must be collected by a vessel.</p></div></div>
                      <label className="select-wrap intel-market-select">MARKET LOCATION<select value={marketLocationId} onChange={(event) => { setMarketLocationId(event.target.value); selectLocationContext(event.target.value); }}>{game.locations.map((location) => <option key={location.id} value={location.id}>{location.name}</option>)}</select></label>
                      <div className="market-chart-range" role="group" aria-label="Price history period">
                        <span>PRICE HISTORY</span>
                        <div>
                          <button className={marketChartRange === 30 ? "active" : ""} onClick={() => setMarketChartRange(30)}>30 DAYS</button>
                          <button className={marketChartRange === 180 ? "active" : ""} onClick={() => setMarketChartRange(180)}>6 MONTHS</button>
                          <button className={marketChartRange === 365 ? "active" : ""} onClick={() => setMarketChartRange(365)}>1 YEAR</button>
                        </div>
                      </div>
                      <div className="market-commodity-list">
                        {COMMODITIES.map((item) => {
                          const allPoints = game.marketPriceHistory[marketHistoryKey(marketLocation.id, item.id)] ?? [];
                          const visiblePoints = allPoints.filter((point) => point.simHours >= Math.max(0, game.simHours - marketChartRange * 24));
                          const latest = allPoints[allPoints.length - 1];
                          const first = visiblePoints[0];
                          const change = latest && first ? latest.marginalBuyPrice - first.marginalBuyPrice : 0;
                          return <article className="market-commodity-card" key={item.id}>
                            <div className="market-commodity-heading">
                              <div><strong>{item.name}</strong><small>{tonnes(marketLocation.inventory[item.id] ?? 0)} local stock · {tonnes(getMarketAvailableStock(marketLocation, item.id))} available</small></div>
                              <div className="market-commodity-price"><strong>{currency(getMarketPrice(marketLocation, item.id))}</strong><small>/ tonne</small></div>
                            </div>
                            <div className="market-commodity-chart">
                              {visiblePoints.length > 1 ? <svg viewBox="0 0 300 60" role="img" aria-label={`${item.name} local market price over the selected period`} preserveAspectRatio="none">
                                <line x1="0" y1="58" x2="300" y2="58" className="market-chart-axis"/>
                                <polyline points={marketChartPolyline(visiblePoints)} className="market-chart-line"/>
                              </svg> : <p>{visiblePoints.length === 1 ? "One daily observation recorded; more data needed for a trend." : "Price history will build as the simulation advances."}</p>}
                            </div>
                            <div className="market-chart-footer"><span>{first ? formatGameDate(first.simHours) : "No history"}{latest && first ? ` — ${formatGameDate(latest.simHours)}` : ""}</span><strong className={change > 0.001 ? "negative" : change < -0.001 ? "positive" : ""}>{visiblePoints.length > 1 ? `${change > 0 ? "+" : ""}${currency(change)} over period` : "Awaiting observations"}</strong></div>
                            <div className="market-commodity-pickup"><span>PHYSICAL COLLECTION REQUIRED</span><small>Dock a compatible ship here and load this commodity to purchase it directly into the vessel.</small></div>
                          </article>;
                        })}
                      </div>
                    </div>
                  )}
                </div>
              </section>
              <section className="panel fleet-summary">
                <div className="section-line"><span>COMPANY FLEET</span><strong>{playerShips.length} REGISTERED</strong></div>
                <div className="fleet-summary-grid"><div><strong>{fleetInTransit}</strong><span>UNDERWAY</span></div><div><strong>{playerShips.length - fleetInTransit}</strong><span>DOCKED</span></div><div><strong>{tonnes(cargoInTransit)}</strong><span>IN TRANSIT</span></div></div>
                <button className="text-action" onClick={() => setInformationTab("fleet")}>Manage vessels <ArrowUpRight size={13}/></button>
              </section>
            </aside>
          </div>
        )}

        {page === "markets" && (
          <div className="page-grid markets-layout">
            <section className="panel">
              <div className="panel-top"><div><span className="eyebrow">COMMODITY EXCHANGE · {marketLocation.name.toUpperCase()}</span><h1>Local markets</h1><p>Market prices reflect uncovered needs, reserve levels and local oversupply. Goods remain at their physical location until loaded aboard a ship.</p><div className="panel-actions context-inline-actions"><button onClick={() => { selectLocationContext(marketLocation.id); setPage("worlds"); if (marketLocation.worldProfileId) setSelectedWorldId(marketLocation.worldProfileId); }} disabled={!marketLocation.worldProfileId}>Physical world <ArrowUpRight size={13}/></button><button onClick={() => { selectLocationContext(marketLocation.id); setPage("colonies"); }} disabled={!marketLocation.colony}>Colony administration <ArrowUpRight size={13}/></button></div></div>
                <div className="market-select-controls">
                <label className="select-wrap">MARKET<select value={marketLocationId} onChange={(event) => selectLocationContext(event.target.value)}>{game.locations.map((location) => <option key={location.id} value={location.id}>{location.name}</option>)}</select></label>
                <label className="select-wrap">PURCHASE QUANTITY (T)<input type="number" min="0.1" max="100000" step="0.1" value={marketPurchaseQuantity} onChange={(event) => setMarketPurchaseQuantity(Math.max(0.1, Number(event.target.value) || 0.1))}/></label>
              </div>
              </div>
              <div className="market-pulse-grid">
                <div><span>PHYSICAL STOCK</span><strong>{tonnes(marketStockTonnes)}</strong><small>{tonnes(marketAvailableTonnes)} available surplus</small></div>
                <div><span>PRODUCTION / DAY</span><strong>{tonnes(marketDailyProduction)}</strong><small>Across local commodities</small></div>
                <div><span>CONSUMPTION / DAY</span><strong>{tonnes(marketDailyConsumption)}</strong><small>Across local commodities</small></div>
                <div><span>SUPPLY PRESSURE</span><strong className={marketPressureCount > 0 ? "negative" : "positive"}>{marketPressureCount} COMMODITIES</strong><small>Below 80% of target stock</small></div>
              </div>
              <div className="market-pressure-panel">
                <div className="section-line"><span>LOCAL SUPPLY & DEMAND MONITOR</span><strong>{marketPressureItems.length} COMMODITIES TRACKED</strong></div>
                <div className="market-pressure-head"><span>COMMODITY</span><span>STOCK COVERAGE</span><span>DAILY FLOW</span><span>PRICE / T</span></div>
                {marketPressureItems.slice(0, 6).map(({ item, stock, target, use, coverage, daysRemaining, price }) => (
                  <div className="market-pressure-row" key={item.id}>
                    <strong>{item.shortName}</strong>
                    <div><div className="market-pressure-track"><i className={coverage < 0.5 ? "critical" : coverage < 0.8 ? "strained" : "stable"} style={{ width: `${Math.min(100, coverage / 1.5 * 100)}%` }}/></div><small>{target > 0 ? `${(coverage * 100).toFixed(0)}% of target` : stock > 0 ? "No target set" : "No stock recorded"}{Number.isFinite(daysRemaining) ? ` · ${daysRemaining.toFixed(1)} days cover` : ""}</small></div>
                    <span className={(marketLocation.productionPerDay[item.id] ?? 0) - use >= 0 ? "positive" : "negative"}>{((marketLocation.productionPerDay[item.id] ?? 0) - use >= 0 ? "+" : "") + ((marketLocation.productionPerDay[item.id] ?? 0) - use).toFixed(2)} t/day</span>
                    <strong>{currency(price)}</strong>
                  </div>
                ))}
                {marketPressureItems.length === 0 && <p className="empty-note">No local stock, production or consumption records are available.</p>}
              </div>
              <div className="market-grid-head"><span>COMMODITY</span><span>PHYSICAL STOCK</span><span>BUY PRICE / T</span><span>OWNED STOCK</span><span>TRADE</span></div>
              {COMMODITIES.map((item) => {
                const stock = marketLocation.inventory[item.id] ?? 0;
                const buckets = getStockBuckets(marketLocation, item.id);
                const availableStock = getMarketAvailableStock(marketLocation, item.id);
                const target = marketLocation.targetStock[item.id] ?? 0;
                const production = marketLocation.productionPerDay[item.id] ?? 0;
                const demand = marketLocation.consumptionPerDay[item.id] ?? 0;
                const net = production - demand;
                const needs = marketLocation.marketNeeds[item.id];
                const purchaseQuote = quoteMarketPurchase(item.basePrice, availableStock, getMarketSurplusTargetT(marketLocation, item.id), marketPurchaseQuantity);
                return <div className="market-row" key={item.id}>
                  <div className="market-good"><i className={item.category}/><div><strong>{item.name}</strong><small>{item.description}</small></div></div>
                  <div><strong>{tonnes(stock)}</strong><small>{target > 0 ? `${(stock / target).toFixed(1)}× reserve target` : "No local target"}</small><small>Essential reserve {tonnes(buckets.essentialReserveT)} · Development {tonnes(buckets.developmentCommittedT)}</small><small>Surplus available {tonnes(buckets.surplusT)}</small><small className={net >= 0 ? "positive" : "negative"}>{net >= 0 ? "+" : ""}{net.toFixed(2)} t/day net</small><small>Emergency {(needs?.emergencyDemandT ?? 0).toFixed(1)} · Expansion {(needs?.expansionDemandT ?? 0).toFixed(1)} · Operational {(needs?.operationalDemandT ?? 0).toFixed(1)} t</small></div>
                  <div className="price-cell"><strong>{currency(getMarketPrice(marketLocation, item.id))}</strong><small>per tonne</small></div>
                  <div><strong>{tonnes(marketLocation.companyInventory[item.id] ?? 0)}</strong><small>company stock</small></div>
                  <div className="trade-buttons"><strong>{purchaseQuote.purchasedT >= marketPurchaseQuantity ? currency(purchaseQuote.totalCost) : "Insufficient stock"}</strong><small>{purchaseQuote.purchasedT > 0 ? `${currency(purchaseQuote.averagePrice)} / t average` : "No executable quote"}</small><button onClick={() => selectedShip && perform(() => loadCargo(game, selectedShip.id, item.id, marketPurchaseQuantity))} disabled={purchaseQuote.purchasedT + 0.0001 < marketPurchaseQuantity || purchaseQuote.totalCost > game.credits || !selectedShip || selectedShip.status !== "docked" || selectedShip.locationId !== marketLocation.id || !getDesign(selectedShip.designId).compatible.includes(item.id)}>Load {marketPurchaseQuantity.toFixed(1)} t</button></div>
                </div>;
              })}
              <div className="market-history-panel">
                <div className="section-line"><span>LOCAL PRICE HISTORY · {COMMODITIES.find((item) => item.id === marketOrderCommodity)?.shortName ?? marketOrderCommodity}</span><strong>{selectedMarketPriceHistory.length} DAILY OBSERVATIONS</strong></div>
                {selectedMarketPriceHistory.length === 0 && <p className="empty-note">Daily local price history will appear after the next market review.</p>}
                {selectedMarketPriceHistory.slice(-7).reverse().map((point) => <div className="market-order-history" key={point.simHours}>
                  <span>{formatGameDate(point.simHours)} · stock {tonnes(point.stockT)}</span>
                  <strong>Buy {currency(point.marginalBuyPrice)} / t</strong>
                  <small>Reference {currency(point.referencePrice)} · local bid {currency(point.marginalSellPrice)} / t</small>
                </div>)}
              </div>
              <div className="market-order-panel">
              <div className="panel-top"><div><span className="eyebrow">LIMIT ORDER BOOK</span><h2>Trade instructions</h2><p>Buy orders reserve available capital. Sell orders reserve physical company stock. Partial fills remain open until filled, withdrawn or expired.</p></div></div>
              <div className="market-order-form">
                <label>COMMODITY<select value={marketOrderCommodity} onChange={(event) => { setMarketOrderCommodity(event.target.value as CommodityId); setMarketOrderLimitPrice(0); }}>{COMMODITIES.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
                <label>SIDE<select value={marketOrderSide} onChange={(event) => setMarketOrderSide(event.target.value as "buy" | "sell")}><option value="buy">Buy · acquire market stock</option><option value="sell">Sell · offer warehouse stock</option></select></label>
                <label>QUANTITY (T)<input type="number" min="0.1" step="0.1" value={marketOrderQuantity} onChange={(event) => setMarketOrderQuantity(Math.max(0.1, Number(event.target.value) || 0.1))}/></label>
                <label>LIMIT PRICE (CR / T)<input type="number" min="1" step="1" value={Math.round(marketOrderLimit)} onChange={(event) => setMarketOrderLimitPrice(Math.max(1, Number(event.target.value) || 1))}/></label>
                <button className="action-button primary" onClick={submitMarketOrder}>Place {marketOrderSide} order</button>
              </div>
              <div className="market-order-note"><span>GOOD FOR 7 DAYS</span>{marketOrderSide === "buy"
                ? <small>Maximum reservation: {currency(marketOrderQuantity * marketOrderLimit)}. Unused funds are returned as the order fills or is withdrawn.</small>
                : <small>Available warehouse stock: {tonnes(Math.max(0, (marketLocation.companyInventory[marketOrderCommodity] ?? 0) - game.contracts.filter((item) => item.status === "accepted" && item.originId === marketLocation.id && item.commodityId === marketOrderCommodity).reduce((sum, item) => sum + item.quantityT, 0)))}</small>}
              </div>
              <div className="section-line"><span>OPEN ORDERS</span><strong>{marketOrderOpen.length}</strong></div>
              {marketOrderOpen.length === 0 && <p className="empty-note">No open orders at this market.</p>}
              {marketOrderOpen.map((order) => {
                const commodity = COMMODITIES.find((item) => item.id === order.commodityId);
                const filled = order.quantityT - order.remainingT;
                return <div className="market-order-row" key={order.id}>
                  <div><strong>{order.id} · {order.ownerCompanyId === "player" ? "STARWAYS" : (game.companies.find((company) => company.id === order.ownerCompanyId)?.name ?? order.ownerCompanyId)} · {order.side.toUpperCase()} {commodity?.shortName ?? order.commodityId}</strong><small>{filled.toFixed(2)} t filled · {order.remainingT.toFixed(2)} t remaining · limit {currency(order.limitPriceCreditsPerT)}/t</small><small>Expires in {formatDuration(Math.max(0, order.expiresAtHours - game.simHours))}{order.side === "buy" ? " · " + currency(order.escrowedFundsCredits) + " reserved" : " · physical stock reserved"}</small></div>
                  <button className="text-action" disabled={order.ownerCompanyId !== "player"} onClick={() => withdrawMarketOrder(order.id)}>{order.ownerCompanyId === "player" ? "Withdraw" : "Rival order"}</button>
                </div>;
              })}
              <div className="colony-procurement-panel">
                <div className="section-line"><span>COLONY PROCUREMENT · PHYSICAL DELIVERY</span><strong>{colonyProcurementOpen.length} OPEN BIDS</strong></div>
                <p className="empty-note">These are funded local buy orders. Deliver matching cargo here by ship to receive the quoted price; the colony reserves operating funds and receiving capacity until filled or expired.</p>
                {colonyProcurementOpen.length === 0 && <p className="empty-note">No outstanding colony buy orders at this location.</p>}
                {colonyProcurementOpen.map((order) => <div className="colony-procurement-row" key={order.id}>
                  <div><strong>{order.id} · {COMMODITIES.find((item) => item.id === order.commodityId)?.shortName ?? order.commodityId}</strong><small>{order.priority.toUpperCase()} · {(order.quantityT - order.remainingT).toFixed(1)} t filled · {order.remainingT.toFixed(1)} t remaining</small></div>
                  <div><strong>{currency(order.limitPriceCreditsPerT)} / t</strong><small>{currency(order.escrowedFundsCredits)} reserved · expires in {formatDuration(Math.max(0, order.expiresAtHours - game.simHours))}</small></div>
                </div>)}
                {colonyProcurementHistory.length > 0 && <><div className="section-line"><span>RECENT BUY ORDER SETTLEMENTS</span></div>{colonyProcurementHistory.map((order) => <div className="market-order-history" key={order.id}><span>{order.id} · {COMMODITIES.find((item) => item.id === order.commodityId)?.shortName ?? order.commodityId}</span><strong>{order.status.toUpperCase()}</strong><small>{(order.quantityT - order.remainingT).toFixed(1)} t filled · {order.remainingT.toFixed(1)} t unfilled</small></div>)}</>}
              </div>
              <div className="section-line"><span>RECENT SETTLEMENTS</span></div>
              {marketOrderHistory.length === 0 && <p className="empty-note">Completed and withdrawn orders will appear here.</p>}
              {marketOrderHistory.map((order) => <div className="market-order-history" key={order.id}><span>{order.id} · {order.side.toUpperCase()} {COMMODITIES.find((item) => item.id === order.commodityId)?.shortName ?? order.commodityId}</span><strong>{order.status.toUpperCase()}</strong><small>{(order.quantityT - order.remainingT).toFixed(2)} t filled · {order.remainingT.toFixed(2)} t unfilled</small></div>)}
              <div className="section-line"><span>RECENT MARKET TRADES</span><strong>{marketTradeHistory.length}</strong></div>
              {marketTradeHistory.length === 0 && <p className="empty-note">No market trades have settled at this location yet.</p>}
              {marketTradeHistory.map((trade) => <div className="market-order-history" key={trade.id}>
                <span>{formatGameDate(trade.simHours)} · {COMMODITIES.find((item) => item.id === trade.commodityId)?.shortName ?? trade.commodityId}</span>
                <strong>{trade.quantityT.toFixed(2)} t · {currency(trade.priceCreditsPerT)} / t</strong>
                <small>{trade.sellerCompanyId === "player" ? "STARWAYS" : trade.sellerCompanyId === "local-market" ? "Local Market" : (game.companies.find((company) => company.id === trade.sellerCompanyId)?.name ?? trade.sellerCompanyId)} → {trade.buyerCompanyId === "player" ? "STARWAYS" : trade.buyerCompanyId === "local-market" ? "Local Market" : (game.companies.find((company) => company.id === trade.buyerCompanyId)?.name ?? trade.buyerCompanyId)} · {currency(trade.totalValueCredits)}</small>
              </div>)}
              </div>
            </section>
            <aside className="panel account-panel">
              <span className="eyebrow">COMPANY ACCOUNT</span><h2>Warehouse · {marketLocation.name}</h2>
              {COMMODITIES.filter((item) => (marketLocation.companyInventory[item.id] ?? 0) > 0).map((item) => <div className="account-row" key={item.id}><span>{item.shortName}</span><strong>{tonnes(marketLocation.companyInventory[item.id])}</strong></div>)}
              {COMMODITIES.every((item) => (marketLocation.companyInventory[item.id] ?? 0) <= 0) && <p className="empty-note">No company-owned goods at this location.</p>}
              <div className="account-total"><span>AVAILABLE CAPITAL</span><strong>{currency(game.credits)}</strong></div>
            </aside>
          </div>
        )}

        {page === "companies" && (
          <div className="companies-layout">
            <section className="panel player-company-panel">
              <div className="panel-top">
                <div><span className="eyebrow">OWNER-OPERATED COMMERCIAL CARRIER</span><h1>STARWAYS Logistics</h1><p>Your independent transport business: cash, physical stock, fleet, contracted work and outstanding commitments.</p></div>
                <span className="company-status active">YOUR COMPANY</span>
              </div>
              <div className="player-account-grid">
                <div><span>AVAILABLE CASH</span><strong>{currency(game.credits)}</strong></div>
                <div><span>BUY-ORDER ESCROW</span><strong>{currency(playerBuyOrderEscrow)}</strong></div>
                <div><span>SELL STOCK RESERVED</span><strong>{tonnes(playerReservedSellStock)}</strong></div>
                <div><span>CONTRACT ESCROW RECEIVABLE</span><strong>{currency(playerContractEscrowReceivable)}</strong></div>
                <div><span>COMPLETED CONTRACT PAYMENTS</span><strong>{currency(playerCompletedContractReceipts)}</strong></div>
                <div><span>SELL-ORDER RECEIPTS</span><strong>{currency(playerSellOrderReceipts)}</strong></div>
              </div>
              <div className="player-company-pulse">
                <div><strong>{playerShips.length}</strong><span>FLEET VESSELS</span></div>
                <div><strong>{fleetInTransit}</strong><span>UNDERWAY</span></div>
                <div><strong>{tonnes(playerWarehouseTonnes)}</strong><span>WAREHOUSE STOCK</span></div>
                <div><strong>{tonnes(cargoInTransit)}</strong><span>CARGO ABOARD</span></div>
                <div><strong>{playerPassengersOnboard}</strong><span>PASSENGERS ABOARD</span></div>
                <div><strong>{playerActiveCargoContracts.length + playerActivePeopleContracts.length}</strong><span>ACTIVE CONTRACTS</span></div>
              </div>
              <div className="player-company-columns">
                <section>
                  <div className="section-line"><span>COMPANY WAREHOUSES</span><strong>{game.locations.filter((location) => Object.values(location.companyInventory).some((quantity) => (quantity ?? 0) > 0)).length} LOCATIONS</strong></div>
                  {game.locations.map((location) => {
                    const localStock = COMMODITIES.filter((item) => (location.companyInventory[item.id] ?? 0) > 0);
                    if (localStock.length === 0) return null;
                    const localTonnes = localStock.reduce((sum, item) => sum + (location.companyInventory[item.id] ?? 0), 0);
                    return <div className="player-warehouse-row" key={location.id}>
                      <div><strong>{location.name}</strong><small>{localStock.map((item) => item.shortName + " " + tonnes(location.companyInventory[item.id] ?? 0)).join(" · ")}</small></div>
                      <b>{tonnes(localTonnes)}</b>
                    </div>;
                  })}
                  {playerWarehouseTonnes <= 0 && <p className="empty-note">No company-owned goods are currently held in local warehouses.</p>}
                  <div className="section-line"><span>SHIPYARD MATERIAL ASSETS</span></div>
                  <div className="player-warehouse-row"><div><strong>Earth shipyard</strong><small>{tonnes(game.shipyardMaterials.metals)} refined metals · {tonnes(game.shipyardMaterials.machinery)} machine parts</small></div><b>{Object.values(game.shipyardStock).reduce((sum, stock) => sum + stock, 0)} completed ships</b></div>
                </section>
                <section>
                  <div className="section-line"><span>FLEET & CURRENT ASSIGNMENTS</span><strong>{playerShips.length} SHIPS</strong></div>
                  {playerShips.map((ship) => {
                    const location = game.locations.find((item) => item.id === ship.locationId);
                    const destination = ship.destinationId ? game.locations.find((item) => item.id === ship.destinationId) : undefined;
                    const design = getDesign(ship.designId);
                    const cargo = COMMODITIES.filter((item) => (ship.cargo[item.id] ?? 0) > 0);
                    const assignment = ship.activeContractId ? "FREIGHT " + ship.activeContractId
                      : ship.activePeopleContractId ? "PEOPLE " + ship.activePeopleContractId
                        : ship.routeOrder ? "AUTOMATED ROUTE"
                          : "AVAILABLE";
                    return <div className="player-fleet-row" key={ship.id}>
                      <div className="player-fleet-row-top"><strong>{ship.name}</strong><span>{assignment}</span></div>
                      <small>{design.name} · {ship.status === "in_transit" ? (location?.name ?? ship.locationId) + " → " + (destination?.name ?? ship.destinationId) + " · " + formatDuration(ship.journeyRemainingHours) : (location?.name ?? ship.locationId)}</small>
                      <small>{cargo.length ? cargo.map((item) => item.shortName + " " + tonnes(ship.cargo[item.id] ?? 0)).join(" · ") : "No cargo"} · {ship.passengersOnboard ?? 0} passengers</small>
                    </div>;
                  })}
                  {playerShips.length === 0 && <p className="empty-note">No vessels are registered to the company.</p>}
                </section>
              </div>
              <div className="player-company-columns player-company-lower">
                <section>
                  <div className="section-line"><span>ACTIVE COMMERCIAL OBLIGATIONS</span><strong>{playerActiveCargoContracts.length + playerActivePeopleContracts.length}</strong></div>
                  {playerActiveCargoContracts.map((contract) => <div className="player-commitment-row" key={contract.id}><span>{contract.id} · {COMMODITIES.find((item) => item.id === contract.commodityId)?.shortName ?? contract.commodityId}</span><strong>{contract.status.replaceAll("_", " ").toUpperCase()}</strong><small>{contract.quantityT} t · {currency(contract.rewardCredits)} gross reward</small></div>)}
                  {playerActivePeopleContracts.map((contract) => <div className="player-commitment-row" key={contract.id}><span>{contract.id} · {contract.purpose === "workforce" ? "WORKFORCE" : "PASSENGERS"}</span><strong>{contract.status.replaceAll("_", " ").toUpperCase()}</strong><small>{contract.passengerCount} people · {currency(contract.rewardCredits)} gross reward</small></div>)}
                  {playerActiveCargoContracts.length + playerActivePeopleContracts.length === 0 && <p className="empty-note">No active transport contracts.</p>}
                </section>
                <section>
                  <div className="section-line"><span>RECENT SYSTEM ACTIVITY</span><strong>LATEST 8 EVENTS</strong></div>
                  {game.activities.slice(0, 8).map((activity) => <div className="player-activity-row" key={activity.id}><small>{formatGameDate(activity.simHours)} · {activity.kind.toUpperCase()}</small><span>{activity.message}</span></div>)}
                </section>
              </div>
              <p className="player-account-footnote">Receipts are gross, not net profit. Completed transport-contract payments and filled sell-limit orders are summarised above; ordinary spot-market delivery revenue, fuel, maintenance and other route costs are not yet reconciled into a complete route-by-route profit statement.</p>
            </section>
            <section className="panel">
              <div className="panel-top"><div><span className="eyebrow">INDEPENDENT COMMERCIAL OPERATORS</span><h1>Competing companies</h1><p>Rival firms own their ships, maintain finite accounts and trade against the same physical inventories and local market rules as your company.</p></div></div>
              <div className="company-register">
                {game.companies.map((company) => {
                  const ships = game.ships.filter((ship) => ship.ownerCompanyId === company.id);
                  const underway = ships.filter((ship) => ship.status === "in_transit").length;
                  const reserveCoverage = company.operatingReserveCredits > 0 ? company.credits / company.operatingReserveCredits : 0;
                  return <article className="company-card" key={company.id}>
                    <div className="company-card-head">
                      <div><span className="eyebrow">{company.role.replaceAll("-", " ").toUpperCase()}</span><h2>{company.name}</h2></div>
                      <span className={company.active ? "company-status active" : "company-status"}>{company.active ? "OPERATING" : "SUSPENDED"}</span>
                    </div>
                    <div className="company-finance-line">
                      <div><span>OPERATING ACCOUNT</span><strong>{currency(company.credits)}</strong></div>
                      <div><span>OPERATING RESERVE</span><strong>{currency(company.operatingReserveCredits)}</strong></div>
                      <div><span>DAILY OVERHEAD</span><strong>{currency(company.dailyOperatingCostCredits)}</strong></div>
                    </div>
                    <div className="company-reserve-track"><i style={{ width: `${Math.min(100, reserveCoverage * 50)}%` }}/></div>
                    <div className="company-fleet-line">
                      <span>{ships.length} owned vessels · {underway} underway</span>
                      <span>Home base: {game.locations.find((location) => location.id === company.homeLocationId)?.name ?? company.homeLocationId}</span>
                    </div>
                    {ships.map((ship) => <div className="company-ship-row" key={ship.id}>
                      <strong>{ship.name}</strong>
                      <span>{ship.status.replaceAll("_", " ").toUpperCase()}</span>
                      <small>{game.locations.find((location) => location.id === ship.locationId)?.name ?? ship.locationId}{ship.destinationId ? ` → ${game.locations.find((location) => location.id === ship.destinationId)?.name ?? ship.destinationId}` : ""}</small>
                    </div>)}
                    <div className="section-line"><span>TRADE SPECIALISATION</span><strong>{company.preferredCommodities.length} COMMODITIES</strong></div>
                    <div className="company-specialisms">{company.preferredCommodities.map((id) => <span key={id}>{COMMODITIES.find((item) => item.id === id)?.shortName ?? id}</span>)}</div>
                    <p className="company-footnote">Last market review: {formatGameDate(company.lastMarketReviewHours)} · Minimum forecast route margin: {currency(company.minimumMarginCredits)}</p>
                  </article>;
                })}
              </div>
            </section>
          </div>
        )}

        {page === "contracts" && (
          <div className="contracts-layout">
            <section className="panel contracts-board">
              <div className="panel-top">
                <div><span className="eyebrow">COMMERCIAL NOTICE BOARD</span><h1>Freight contracts</h1><p>Colony-funded cargo work. Accept an offer, collect its physical goods, transport them and receive the escrowed payment on delivery.</p></div>
                <div className="contract-board-count"><strong>{game.contracts.filter((item) => item.status === "available").length}</strong><span>OPEN OFFERS</span></div>
              </div>
              <div className="contract-assignment">
                <label>ASSIGN COMPANY VESSEL
                  <select value={contractShip?.id ?? ""} onChange={(event) => setContractShipId(event.target.value)}>
                    {playerShips.map((ship) => {
                      const location = game.locations.find((item) => item.id === ship.locationId);
                      return <option key={ship.id} value={ship.id}>{ship.name} · {ship.status === "in_transit" ? "In transit" : location?.name ?? "Unknown"}</option>;
                    })}
                  </select>
                </label>
                {contractShip && <span>{getDesign(contractShip.designId).capacityT} t cargo · {getDesign(contractShip.designId).passengerCapacity} berths · {contractShip.status.replace("_", " ")}</span>}
              </div>
              <div className="contract-card-list">
                {game.contracts.length === 0 && <div className="empty-state"><ClipboardList size={25}/><strong>No freight offers are currently published</strong><span>Colonies will post work when they have a funded need and a viable receiving slot.</span></div>}
                {[...game.contracts].sort((left, right) => {
                  const order = { available: 0, accepted: 1, picked_up: 2, breached: 3, expired: 4, completed: 5 } as const;
                  return order[left.status] - order[right.status] || left.createdAtHours - right.createdAtHours;
                }).map((contract) => {
                  const origin = game.locations.find((item) => item.id === contract.originId);
                  const destination = game.locations.find((item) => item.id === contract.destinationId);
                  const commodity = COMMODITIES.find((item) => item.id === contract.commodityId);
                  const assignedShip = contract.assignedShipId ? game.ships.find((item) => item.id === contract.assignedShipId) : undefined;
                  const assignedLocation = assignedShip ? game.locations.find((item) => item.id === assignedShip.locationId) : undefined;
                  const assignedDesign = contractShip ? getDesign(contractShip.designId) : undefined;
                  const isEmpty = contractShip ? Object.values(contractShip.cargo).every((value) => !value || value <= 0) : false;
                  const canAccept = !!contractShip && contract.status === "available"
                    && contractShip.status === "docked" && contractShip.locationId === contract.originId
                    && !contractShip.activeContractId && !contractShip.routeOrder && isEmpty
                    && !!assignedDesign?.compatible.includes(contract.commodityId)
                    && contract.quantityT <= (assignedDesign?.capacityT ?? 0)
                    && contract.quantityT <= getCargoLoadLimit(origin ?? game.locations[0], assignedDesign!);
                  const canPickup = contract.status === "accepted" && !!assignedShip
                    && assignedShip.status === "docked" && assignedShip.locationId === contract.originId;
                  const canDispatch = contract.status === "picked_up" && !!assignedShip
                    && assignedShip.status === "docked" && assignedShip.locationId !== contract.destinationId;
                  const canSettle = contract.status === "picked_up" && !!assignedShip
                    && assignedShip.status === "docked" && assignedShip.locationId === contract.destinationId;
                  const statusLabel = contract.status.replace("_", " ").toUpperCase();
                  const remainingHours = contract.status === "picked_up"
                    ? contract.deliveryDeadlineHours - game.simHours
                    : contract.pickupDeadlineHours - game.simHours;
                  return (
                    <article className={`contract-card ${contract.status}`} key={contract.id}>
                      <div className="contract-card-head">
                        <span className="contract-reference">{contract.id} · {contract.issuerName}</span>
                        <span className={`contract-status ${contract.status}`}>{statusLabel}</span>
                      </div>
                      <div className="contract-card-main">
                        <div>
                          <h2>{contract.quantityT.toFixed(1)} t · {commodity?.name ?? contract.commodityId}</h2>
                          <p>{origin?.name ?? contract.originId} <span>→</span> {destination?.name ?? contract.destinationId}</p>
                          <small>{contract.status === "available" ? "Pickup" : "Assigned vessel"}: {contract.status === "available" ? origin?.name : assignedShip?.name ?? "Not assigned"} · {contract.status === "picked_up" ? "Delivery deadline" : "Pickup deadline"}: {formatDuration(Math.max(0, remainingHours))} remaining</small>
                        </div>
                        <div className="contract-reward"><span>ESCROWED REWARD</span><strong>{currency(contract.rewardCredits)}</strong></div>
                      </div>
                      {contract.status === "available" && <button className="action-button primary" disabled={!canAccept} onClick={() => acceptFreightContract(contract.id)}>Accept with {contractShip?.name ?? "selected vessel"}</button>}
                      {contract.status === "available" && !canAccept && <p className="contract-hint">Choose a compatible, empty vessel docked at the origin. This offer expires in {formatDuration(Math.max(0, remainingHours))}.</p>}
                      {contract.status === "accepted" && <div className="contract-action-row">
                        <span>{canPickup ? "Reserved cargo is ready at the origin." : `Waiting for ${assignedShip?.name ?? "assigned vessel"} at ${origin?.name ?? "pickup"}.`}</span>
                        <button className="action-button secondary" disabled={!canPickup} onClick={() => collectFreightContract(contract.id)}>Collect cargo</button>
                      </div>}
                      {contract.status === "picked_up" && <div className="contract-action-row">
                        <span>{assignedShip?.status === "in_transit" ? `${assignedShip.name} is underway · ${formatDuration(assignedShip.journeyRemainingHours)} to arrival.` : canSettle ? "Vessel is docked at the destination. Settle the delivery." : `Cargo aboard ${assignedShip?.name ?? "assigned vessel"} · currently at ${assignedLocation?.name ?? "unknown location"}.`}</span>
                        {canDispatch && <button className="action-button primary" onClick={() => dispatchFreightContract(contract.id)}>Dispatch to destination</button>}
                        {canSettle && <button className="action-button primary" onClick={() => settleFreightContract(contract.id)}><PackageCheck size={14}/> Complete delivery</button>}
                      </div>}
                      {(contract.status === "completed" || contract.status === "expired" || contract.status === "breached") && <p className="contract-hint">{contract.status === "completed" ? `Delivered on ${formatGameDate(contract.completedAtHours ?? game.simHours)}. Payment released.` : contract.status === "expired" ? "Offer expired before cargo pickup. No delivery was made." : "Delivery deadline missed. The contract payment was returned to the issuer; cargo remains with the carrier."}</p>}
                    </article>
                  );
                })}
              </div>

              <div className="section-line people-contract-heading"><span>PASSENGER & WORKFORCE TRANSPORT</span><strong>{game.peopleContracts.filter((item) => item.status === "available").length} OPEN OFFERS</strong></div>
              <div className="contract-card-list people-contract-list">
                {game.peopleContracts.length === 0 && <p className="empty-note">No funded passenger or workforce transport offers are currently published.</p>}
                {[...game.peopleContracts].sort((left, right) => left.createdAtHours - right.createdAtHours).map((contract) => {
                  const origin = game.locations.find((item) => item.id === contract.originId);
                  const destination = game.locations.find((item) => item.id === contract.destinationId);
                  const assignedShip = contract.assignedShipId ? game.ships.find((item) => item.id === contract.assignedShipId) : undefined;
                  const design = contractShip ? getDesign(contractShip.designId) : undefined;
                  const empty = !!contractShip && Object.values(contractShip.cargo).every((value) => !value || value <= 0)
                    && (contractShip.passengersOnboard ?? 0) === 0;
                  const canAcceptPeople = !!contractShip && !!design && contract.status === "available"
                    && contractShip.status === "docked" && contractShip.locationId === contract.originId
                    && !contractShip.activeContractId && !contractShip.activePeopleContractId && !contractShip.routeOrder
                    && empty && design.passengerCapacity >= contract.passengerCount;
                  const canBoardPeople = contract.status === "accepted" && !!assignedShip
                    && assignedShip.status === "docked" && assignedShip.locationId === contract.originId;
                  const canDispatchPeople = contract.status === "aboard" && !!assignedShip
                    && assignedShip.status === "docked" && assignedShip.locationId === contract.originId;
                  const live = ["available", "accepted", "aboard", "working", "return_due", "returning"].includes(contract.status);
                  const label = contract.purpose === "workforce" ? "WORKFORCE TERM" : "PASSENGER TRANSFER";
                  const status = contract.status.replaceAll("_", " ").toUpperCase();
                  const remaining = contract.status === "working"
                    ? (contract.workEndsAtHours ?? game.simHours) - game.simHours
                    : contract.status === "return_due" ? 0 : contract.departureDeadlineHours - game.simHours;
                  return <article className={`contract-card people-contract-card ${contract.status}`} key={contract.id}>
                    <div className="contract-card-head"><span className="contract-reference">{contract.id} · {contract.issuerName} · {label}</span><span className={`contract-status ${contract.status}`}>{status}</span></div>
                    <div className="contract-card-main">
                      <div><h2>{contract.passengerCount} {contract.purpose === "workforce" ? "contract workers" : "passengers"}</h2>
                        <p>{origin?.name ?? contract.originId} <span>→</span> {destination?.name ?? contract.destinationId}{contract.purpose === "workforce" ? " → return" : ""}</p>
                        <small>{contract.status === "working" ? `Employment term: ${formatDuration(Math.max(0, remaining))} remaining` : contract.status === "return_due" ? "Employment term complete · awaiting funded return departure" : contract.status === "returning" ? `Returning aboard ${assignedShip?.name ?? "assigned vessel"}` : `Assigned vessel: ${assignedShip?.name ?? (contract.status === "available" ? "not assigned" : "pending")} · departure deadline: ${formatDuration(Math.max(0, remaining))}`}</small>
                      </div>
                      <div className="contract-reward"><span>ESCROWED PAYMENT</span><strong>{currency(contract.rewardCredits)}</strong></div>
                    </div>
                    {contract.status === "available" && <button className="action-button primary" disabled={!canAcceptPeople} onClick={() => acceptPeopleTransport(contract.id)}>Accept with {contractShip?.name ?? "selected vessel"}</button>}
                    {contract.status === "available" && !canAcceptPeople && <p className="contract-hint">Choose an empty company vessel docked at origin with at least {contract.passengerCount} passenger berths.</p>}
                    {contract.status === "accepted" && <div className="contract-action-row"><span>{canBoardPeople ? "Passengers are ready to embark." : `Waiting for ${assignedShip?.name ?? "assigned vessel"} at origin.`}</span><button className="action-button secondary" disabled={!canBoardPeople} onClick={() => boardPeopleTransport(contract.id)}>Board passengers</button></div>}
                    {contract.status === "aboard" && <div className="contract-action-row"><span>{assignedShip?.status === "in_transit" ? `${assignedShip.name} is underway · ${formatDuration(assignedShip.journeyRemainingHours)} remaining.` : `${contract.passengerCount} people aboard ${assignedShip?.name ?? "assigned vessel"}.`}</span>{canDispatchPeople && <button className="action-button primary" onClick={() => dispatchPeopleTransport(contract.id)}>Dispatch passengers</button>}</div>}
                    {contract.status === "working" && <p className="contract-hint">{contract.passengerCount} workers are physically employed at {destination?.name ?? contract.destinationId}. The assigned ship remains allocated until the term expires.</p>}
                    {contract.status === "return_due" && <p className="contract-hint">The workers have completed their term. Return departure will occur when the assigned vessel and fuel are available.</p>}
                    {contract.status === "returning" && <p className="contract-hint">The workers have been removed from the colony workforce and are physically aboard the return vessel.</p>}
                    {(contract.status === "completed" || contract.status === "expired" || contract.status === "breached") && <p className="contract-hint">{contract.status === "completed" ? `Transport completed on ${formatGameDate(contract.completedAtHours ?? game.simHours)}. Escrow paid.` : contract.status === "expired" ? "Departure did not occur before the offer deadline; escrow returned." : "The transport arrived late or its obligations were breached; escrow was refunded."}</p>}
                    {!live && null}
                  </article>;
                })}
              </div>
            </section>
            <aside className="panel contract-side-panel">
              <span className="eyebrow">CARRIER OPERATIONS</span><h2>How freight work settles</h2>
              <div className="contract-summary-grid">
                <div><strong>{game.contracts.filter((item) => item.status === "available").length + game.peopleContracts.filter((item) => item.status === "available").length}</strong><span>AVAILABLE</span></div>
                <div><strong>{game.contracts.filter((item) => item.status === "accepted" || item.status === "picked_up").length + game.peopleContracts.filter((item) => !["available", "completed", "expired", "breached"].includes(item.status)).length}</strong><span>ACTIVE</span></div>
                <div><strong>{game.contracts.filter((item) => item.status === "completed").length + game.peopleContracts.filter((item) => item.status === "completed").length}</strong><span>COMPLETED</span></div>
              </div>
              <div className="contract-instructions">
                <div><b>01</b><p><strong>Accept</strong> the offer with a compatible ship docked at the origin. The goods move into company inventory and the destination capacity is reserved.</p></div>
                <div><b>02</b><p><strong>Collect</strong> the reserved goods. They leave the warehouse and become the vessel's physical manifest.</p></div>
                <div><b>03</b><p><strong>Dispatch</strong> the vessel to the named destination before the delivery deadline.</p></div>
                <div><b>04</b><p><strong>Settle</strong> on arrival. Only accepted cargo is transferred and the colony's escrowed reward is paid.</p></div>
              </div>
              <div className="section-line"><span>REWARDS UNDER ESCROW</span><strong>{currency(game.contracts.filter((item) => item.status === "available" || item.status === "accepted" || item.status === "picked_up").reduce((sum, item) => sum + item.escrowedCredits, 0))}</strong></div>
              <p className="empty-note">A market trade and a transport contract are different operations. A contract pays for meeting a delivery obligation; it does not grant cargo for free or bypass ship capacity and travel time.</p>
            </aside>
          </div>
        )}

        {page === "fleet" && (
          <div className="fleet-layout">
            <section className="panel fleet-list-panel">
              <div className="panel-top"><div><span className="eyebrow">COMPANY OPERATIONS</span><h1>Fleet register</h1><p>{playerShips.length} player vessels · {fleetInTransit} currently in transit</p></div></div>
              {playerShips.map((ship) => {
                const design = getDesign(ship.designId);
                const cargo = Object.values(ship.cargo).reduce((sum, value) => sum + (value ?? 0), 0);
                const location = game.locations.find((item) => item.id === ship.locationId);
                const destination = ship.destinationId ? game.locations.find((item) => item.id === ship.destinationId) : undefined;
                return <button key={ship.id} className={selectedShip?.id === ship.id ? "vessel-row selected" : "vessel-row"} onClick={() => setSelectedShipId(ship.id)}>
                  <span className="vessel-icon"><Rocket size={18}/></span><span className="vessel-copy"><strong>{ship.name}</strong><small>{design.name}</small><em>{ship.status === "in_transit" ? `${location?.name} → ${destination?.name} · ${formatDuration(ship.journeyRemainingHours)}` : location?.name ?? "Unknown location"}</em></span><span className="vessel-amount">{cargo.toFixed(1)}<small>/ {design.capacityT} t</small></span>
                </button>;
              })}
              {playerShips.length === 0 && <div className="empty-state"><ShipIcon size={24}/><strong>No ships in the company fleet</strong><span>Purchase a completed vessel or commission a new build at the shipyard.</span></div>}
            </section>
            <section className="panel ship-control-panel">
              {!selectedShip || !selectedDesign ? <div className="empty-state"><Rocket size={25}/><strong>Select a vessel to manage it</strong></div> : (
                <>
                  <div className="panel-top"><div><span className="eyebrow">VESSEL DOSSIER · {selectedShip.id}</span><h1>{selectedShip.name}</h1><p>{selectedDesign.family} · {selectedDesign.propulsion} · {selectedDesign.crewed ? "Crewed" : "Autonomous"}</p></div><span className={`status-pill ${selectedShip.status}`}>{selectedShip.status.replace("_", " ").toUpperCase()}</span></div>
                  <div className="ship-metrics"><div><span>HULL CAPACITY</span><strong>{selectedDesign.capacityT} t</strong></div><div><span>PORT LIMIT</span><strong>{routeOrigin ? getCargoLoadLimit(routeOrigin, selectedDesign) : selectedDesign.capacityT} t</strong></div><div><span>CALCULATED LEG</span><strong>{manualTravelEstimate ? formatDuration(manualTravelEstimate.plan.totalHours) : "Choose destination"}</strong></div><div><span>PLANNED PROPELLANT</span><strong>{manualTravelEstimate ? manualTravelEstimate.plan.plannedPropellantT.toFixed(2) + " t" : "—"}</strong></div></div>
                  <div className="ship-passenger-capacity"><span>PASSENGER BERTHS</span><strong>{selectedShip.passengersOnboard ?? 0} / {selectedDesign.passengerCapacity}</strong></div>
                  {selectedShip.status === "docked" && selectedDesign.solarSail && <div className="sail-orientation-control">
                    <label htmlFor="sail-orientation">SOLAR SAIL ORIENTATION <strong>{(selectedShip.sailOrientationDeg ?? 0).toFixed(0)}°</strong></label>
                    <input id="sail-orientation" type="range" min="-80" max="80" step="1" value={selectedShip.sailOrientationDeg ?? 0}
                      onChange={(event) => perform(() => setShipSailOrientation(game, selectedShip.id, Number(event.target.value)))}/>
                    <small>Aligned thrust is fastest. Steering off-axis trades acceleration for trajectory shaping.</small>
                  </div>}
                  <div className="ship-passenger-capacity"><span>PROPELLANT</span><strong>{(selectedShip.fuelT ?? 0).toFixed(2)} / {getShipFuelCapacity(selectedDesign).toFixed(2)} t</strong></div>
                  <CargoBay designId={selectedShip.designId} cargo={selectedShip.cargo}/>
                  {selectedShip.routeOrder && <div className="route-status"><strong>AUTOMATED ROUTE · {selectedShip.routeOrder.repeat ? "REPEATING" : "FINAL CYCLE"}</strong>{selectedShip.routeOrder.blockedReason && <small>BLOCKED: {selectedShip.routeOrder.blockedReason}</small>}<span>{game.locations.find((item) => item.id === selectedShip.routeOrder?.originId)?.name} → {(selectedShip.routeOrder.waypoints ?? [selectedShip.routeOrder.destinationId]).map((id) => game.locations.find((item) => item.id === id)?.name ?? id).join(" → ")}{(selectedShip.routeOrder.waypoints ?? [selectedShip.routeOrder.destinationId]).at(-1) === selectedShip.routeOrder.originId ? "" : " → base"}</span><small>Next leg: {game.locations.find((item) => item.id === selectedShip.routeOrder?.destinationId)?.name}</small><button onClick={stopRoute}>Stop after current cycle</button></div>}
                  {selectedShip.status === "in_transit" && <div className="journey-status"><strong>IN TRANSIT</strong><span>Arrival at {game.locations.find((item) => item.id === selectedShip.destinationId)?.name} in {formatDuration(selectedShip.journeyRemainingHours)}</span><div className="progress-track"><i style={{ width: `${100 - selectedShip.journeyRemainingHours / Math.max(1, selectedShip.journeyTotalHours) * 100}%` }}/></div>{selectedJourneyInfo}</div>}
                  {selectedShip.status === "docked" && (
                    <div className="ship-orders">
                      <section><div className="section-line"><span>MANUAL CARGO HANDLING</span><strong>{routeOrigin?.name}</strong></div>
                        <div className="form-grid"><label>COMMODITY<select value={cargoId} onChange={(event) => setCargoId(event.target.value as CommodityId)}>{COMMODITIES.filter((item) => selectedDesign.compatible.includes(item.id)).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label><label>QUANTITY (T)<input type="number" min="1" step={selectedDesign.slotSizeT} value={cargoQuantity} onChange={(event) => setCargoQuantity(Math.max(1, Number(event.target.value) || 1))}/></label></div>
                        <button className="action-button secondary" onClick={loadShip}><Package size={14}/> Purchase & load from local market</button>
                        <div className="ship-market-sales"><div className="section-line"><span>SELL CARGO TO GENERAL MARKET</span><strong>{routeOrigin?.name}</strong></div>{COMMODITIES.filter((item) => (selectedShip.cargo[item.id] ?? 0) > 0).map((item) => <div className="ship-market-sale-row" key={item.id}><span><strong>{item.shortName}</strong><small>{tonnes(selectedShip.cargo[item.id] ?? 0)} aboard</small></span><button onClick={() => perform(() => sellCargoToMarket(game, selectedShip.id, item.id, selectedShip.cargo[item.id] ?? 0))}>Sell available</button></div>)}{COMMODITIES.every((item) => (selectedShip.cargo[item.id] ?? 0) <= 0) && <p className="empty-note">Cargo can be sold directly from the vessel after arrival, subject to local market demand and storage.</p>}</div>
                        <div className="form-grid"><label>DESTINATION<select value={destinationId} onChange={(event) => setDestinationId(event.target.value)}>{game.locations.filter((item) => item.id !== selectedShip.locationId).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label><div className="form-summary"><span>PLANNED PROPELLANT</span><strong>{manualTravelEstimate?.plan.plannedPropellantT.toFixed(2) ?? "—"} t</strong></div></div>
                        <button className="action-button secondary" disabled={(selectedShip.fuelT ?? 0) >= getShipFuelCapacity(selectedDesign) - 0.0001} onClick={refuelSelectedShip}><Package size={14}/> Refuel from local market</button>
                        <button className="action-button primary" disabled={Object.values(selectedShip.cargo).every((value) => !value || value <= 0)} onClick={launchSelectedShip}><Rocket size={14}/> Dispatch vessel</button>
                      </section>
                      <section className="system-route-editor"><div className="section-line"><span>REPEAT TRADE ROUTE</span><label className="checkbox-label"><input type="checkbox" checked={repeatRoute} onChange={(event) => setRepeatRoute(event.target.checked)}/> Repeat cycle</label></div>
                        <div className="system-route-legs"><label>ORIGIN<select value={selectedShip.locationId} disabled><option value={selectedShip.locationId}>{routeOrigin?.name ?? selectedShip.locationId}</option></select></label><span>→</span><label>DESTINATION<select value={routeDestinationId} onChange={(event) => setRouteDestinationId(event.target.value)}>{game.locations.filter((item) => item.id !== selectedShip.locationId).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label></div>
                        <div className="system-route-manifest"><div><strong>ORIGIN · PICK UP FOR DESTINATION</strong><small>Buy at origin; deliver at destination</small></div>{COMMODITIES.filter((item) => selectedDesign.compatible.includes(item.id)).map((item) => <label key={item.id}><span>{item.shortName}</span><input type="number" min="0" step={selectedDesign.slotSizeT} value={routeManifest[item.id] ?? 0} onChange={(event) => setRouteManifest((current) => ({...current,[item.id]:Math.max(0,Number(event.target.value)||0)}))}/></label>)}</div>
                        <div className="system-route-manifest return"><div><strong>DESTINATION · PICK UP FOR ORIGIN</strong><small>Buy at destination; deliver at origin</small></div>{COMMODITIES.filter((item) => selectedDesign.compatible.includes(item.id)).map((item) => <label key={item.id}><span>{item.shortName}</span><input type="number" min="0" step={selectedDesign.slotSizeT} value={routeReturnManifest[item.id] ?? 0} onChange={(event) => setRouteReturnManifest((current) => ({...current,[item.id]:Math.max(0,Number(event.target.value)||0)}))}/></label>)}</div>
                        <div className="route-estimate"><span>OUTBOUND {routeCargoTotal} / {routeCapacity} t · {currency(routePurchaseEstimate)}</span><span>RETURN {routeReturnCargoTotal} t · {currency(routeReturnPurchaseEstimate)}</span><span>ROUND-TRIP FUEL {currency(routeFuelEstimate)}</span></div>
                        <button className="action-button primary" disabled={(routeCargoTotal <= 0 && routeReturnCargoTotal <= 0) || routeCargoTotal > routeCapacity || routeReturnCargoTotal > (routeDestination ? getCargoLoadLimit(routeDestination,selectedDesign) : selectedDesign.capacityT) || !routeDestinationId || routeDestinationId === selectedShip.locationId} onClick={programRoute}><ArrowLeftRight size={14}/> Program origin → destination → origin</button>
                      </section>
                    </div>
                  )}
                </>
              )}
            </section>
          </div>
        )}


        {page === "shipyard" && (
          <div className="shipyard-layout">
            <section className="panel">
              <div className="panel-top"><div><span className="eyebrow">EARTH INDUSTRIAL AUTHORITY</span><h1>Government shipyard</h1><p>Purchase completed ships or commission construction using physical shipyard materials and production time.</p></div></div>
              <div className="shipyard-cards">
                {SHIP_DESIGNS.map((design) => {
                  const stock = game.shipyardStock[design.id] ?? 0;
                  const canAfford = game.credits >= design.price;
                  const enoughMaterials = game.shipyardMaterials.metals >= design.metalRequirementT && game.shipyardMaterials.machinery >= design.machineryRequirementT;
                  return (
                    <article className="shipyard-card" key={design.id}>
                      <div className="shipyard-card-head"><span className="vessel-icon"><Rocket size={18}/></span><span className="location-type">{stock > 0 ? "IN STOCK" : "BUILD TO ORDER"}</span></div>
                      <span className="eyebrow">{design.family.toUpperCase()} · {design.propulsion.toUpperCase()}</span>
                      <h2>{design.name}</h2><p>{design.description}</p>
                      <div className="shipyard-specs">
                        <div><span>CARGO</span><strong>{design.capacityT} t</strong></div>
                        <div><span>PASSENGERS</span><strong>{design.passengerCapacity}</strong></div>
                        <div><span>TRAVEL</span><strong>Calculated per route</strong></div>
                        <div><span>BUILD TIME</span><strong>{formatDuration(design.productionHours)}</strong></div>
                      </div>
                      <div className="shipyard-stock"><span>COMPLETED STOCK</span><strong>{stock} vessels</strong></div>
                      <div className="shipyard-price"><span>UNIT PRICE</span><strong>{currency(design.price)}</strong></div>
                      <button className="action-button primary" disabled={!canAfford || stock < 1} onClick={() => perform(() => buyShip(game, design.id))}><ShoppingCart size={14}/> Purchase completed ship</button>
                      <button className="action-button secondary" disabled={!canAfford || !enoughMaterials} onClick={() => perform(() => commissionShip(game, design.id))}><Factory size={14}/> Commission construction</button>
                      {!enoughMaterials && <small className="material-warning">Insufficient shipyard materials for another build.</small>}
                    </article>
                  );
                })}
              </div>
            </section>
            <aside className="panel shipyard-side">
              <span className="eyebrow">INDUSTRIAL INVENTORY</span><h2>Shipyard materials</h2>
              <div className="account-row"><span>Refined metals</span><strong>{tonnes(game.shipyardMaterials.metals)}</strong></div>
              <div className="account-row"><span>Machine parts</span><strong>{tonnes(game.shipyardMaterials.machinery)}</strong></div>
              <div className="section-line"><span>PRODUCTION QUEUE</span><strong>{game.productionOrders.length} ORDERS</strong></div>
              {game.productionOrders.map((order) => {
                const design = getDesign(order.designId);
                const progress = 100 - order.remainingHours / order.totalHours * 100;
                return <div className="production-order" key={order.id}><strong>{order.id} · {design.name}</strong><span>{formatDuration(order.remainingHours)} remaining</span><div className="progress-track"><i style={{ width: progress + "%" }}/></div></div>;
              })}
              {game.productionOrders.length === 0 && <p className="empty-note">No active shipyard orders.</p>}
            </aside>
          </div>
        )}

        {page === "worlds" && (
          <div className="worlds-layout">
            <section className="panel">
              <div className="panel-top"><div><span className="eyebrow">SOL SYSTEM · PHYSICAL ENVIRONMENT</span><h1>World register</h1><p>Intrinsic environmental potential is independent of settlement maturity and terraforming progress.</p></div></div>
              <div className="world-register">
                <div className="world-list">
                  {game.worlds.map((world) => <button key={world.id} className={selectedWorld.id === world.id ? "selected" : ""} onClick={() => selectWorldContext(world.id)}>
                    <span><strong>{world.name}</strong><small>{world.bodyType.replaceAll("-", " ")}</small></span>
                    <b>CLASS {world.intrinsicEnvironmentalClass}</b>
                  </button>)}
                </div>
                <div className="world-dossier">
                  <div className="panel-top compact"><div><span className="eyebrow">WORLD DOSSIER · {selectedWorld.bodyType.toUpperCase()}</span><h2>{selectedWorld.name}</h2><p>Intrinsic Class {selectedWorld.intrinsicEnvironmentalClass} · {getEnvironmentalClassName(selectedWorld.intrinsicEnvironmentalClass)}</p></div><span className="cdl-pill">{selectedWorld.terraformingPotential === "none" ? "NO TERRAFORMING" : selectedWorld.terraformingPotential.toUpperCase().replaceAll("-", " ")}</span></div>
                  <div className="panel-actions context-inline-actions">
                    <button onClick={() => openContextPage("colonies")} disabled={!selectedLocation.colony}>Open colony administration <ArrowUpRight size={13}/></button>
                    <button onClick={() => openContextPage("markets")}>Open local market <ArrowUpRight size={13}/></button>
                    <button onClick={() => setPage("system")}>Return to system map <ArrowUpRight size={13}/></button>
                  </div>
                  <div className="world-metrics">
                    <div><span>RADIUS</span><strong>{selectedWorld.radiusKm.toLocaleString("en-GB")} km</strong></div>
                    <div><span>SURFACE GRAVITY</span><strong>{selectedWorld.gravityG.toFixed(3)} g</strong></div>
                    <div><span>PRESSURE</span><strong>{selectedWorld.surfacePressureKPa.toLocaleString("en-GB")} kPa</strong></div>
                    <div><span>MEAN TEMPERATURE</span><strong>{selectedWorld.meanSurfaceTemperatureK} K</strong></div>
                    <div><span>RADIATION</span><strong>{selectedWorld.radiationBand.toUpperCase()}</strong></div>
                    <div><span>SOLAR FLUX</span><strong>{selectedWorld.solarFluxRelativeEarth.toFixed(2)}× Earth</strong></div>
                  </div>
                  <div className="world-condition-strip">
                    <div><span>THERMAL RANGE</span><strong>{selectedWorld.temperatureRangeK[0]}–{selectedWorld.temperatureRangeK[1]} K</strong></div>
                    <div><span>ATMOSPHERIC PRESSURE</span><strong>{selectedWorld.surfacePressureKPa.toLocaleString("en-GB")} kPa</strong></div>
                    <div><span>WATER ACCESS</span><strong>{selectedWorld.accessibleLiquidWater.toUpperCase()}</strong></div>
                    <div><span>RADIATION EXPOSURE</span><strong>{selectedWorld.radiationBand.toUpperCase()}</strong></div>
                  </div>
                  <div className="world-profile-columns">
                    <section><div className="section-line"><span>ATMOSPHERE</span><strong>MOLE FRACTION</strong></div>
                      {selectedWorld.atmosphere.length ? selectedWorld.atmosphere.map((gas) => <div className="world-detail-row" key={gas.species}><span>{gas.species}</span><strong>{(gas.fraction * 100).toFixed(2)}%</strong></div>) : <p className="empty-note">No meaningful atmosphere.</p>}
                    </section>
                    <section><div className="section-line"><span>ENVIRONMENT & RESOURCES</span><strong>PROFILE</strong></div>
                      <div className="world-detail-row"><span>Accessible liquid water</span><strong>{selectedWorld.accessibleLiquidWater.toUpperCase()}</strong></div>
                      <div className="world-detail-row"><span>Subsurface water</span><strong>{selectedWorld.subsurfaceWater.toUpperCase()}</strong></div>
                      <div className="world-detail-row"><span>Volatiles</span><strong>{selectedWorld.volatileAvailability.toUpperCase()}</strong></div>
                      <div className="world-detail-row"><span>Geological activity</span><strong>{selectedWorld.geologicalActivity.toUpperCase()}</strong></div>
                    </section>
                  </div>
                  <div className="section-line"><span>ENVIRONMENTAL CONSTRAINTS</span><strong>{selectedWorld.environmentalConstraints.length} IDENTIFIED</strong></div>
                  <ul className="world-constraint-list">{selectedWorld.environmentalConstraints.length ? selectedWorld.environmentalConstraints.map((item) => <li key={item}>{item}</li>) : <li>No major environmental constraints in the current model.</li>}</ul>
                  <div className="section-line"><span>TERRAFORMING PROGRAMME</span><strong>STAGE PROGRESS</strong></div>
                  {(["stageI", "stageII", "stageIII"] as const).map((stage, index) => <div className="terraform-row" key={stage}><div><strong>STAGE {index + 1}</strong><span>{selectedWorld.terraformingProgress[stage].toFixed(1)}%</span></div><div className="progress-track"><i style={{ width: `${selectedWorld.terraformingProgress[stage]}%` }}/></div></div>)}
                  <div className="section-line"><span>INDUSTRIAL & SETTLEMENT SITES</span><strong>{selectedWorld.terrainAndSites.length}</strong></div>
                  <ul className="world-constraint-list">{selectedWorld.terrainAndSites.map((item) => <li key={item}>{item}</li>)}</ul>
                  <div className="world-linked-locations">
                    <div className="section-line"><span>ASSOCIATED ECONOMIC LOCATIONS</span><strong>{worldEconomicLocations.length} REGISTERED</strong></div>
                    {worldEconomicLocations.length === 0 && <p className="empty-note">This physical world has no active economic location. No settlement or market is implied by its environmental profile.</p>}
                    {worldEconomicLocations.map((location) => (
                      <article className="world-linked-location" key={location.id}>
                        <div className="world-linked-location-head"><div><strong>{location.name}</strong><small>{location.subtitle}</small></div><span>{location.colony ? `CDL ${location.colony.cdl}` : "NO COLONY"}</span></div>
                        <div className="world-linked-location-stats">
                          <div><span>POPULATION</span><strong>{location.population.toLocaleString("en-GB")}</strong></div>
                          <div><span>KNOWN DEPOSITS</span><strong>{location.deposits.filter((deposit) => deposit.discovered).length} / {location.deposits.length}</strong></div>
                          <div><span>FACILITIES</span><strong>{location.facilities.length}</strong></div>
                          <div><span>POWER BALANCE</span><strong>{location.energy ? `${(location.energy.generationMwhPerWeek - location.energy.consumptionMwhPerWeek >= 0 ? "+" : "") + (location.energy.generationMwhPerWeek - location.energy.consumptionMwhPerWeek).toFixed(1)} MWh/wk` : "NOT MODELLED"}</strong></div>
                        </div>
                        <div className="panel-actions context-inline-actions">
                          <button onClick={() => { selectLocationContext(location.id); setInformationTab("colony"); }} disabled={!location.colony}>Colony administration <ArrowUpRight size={13}/></button>
                          <button onClick={() => openContextPage("markets", location.id)}>Local market <ArrowUpRight size={13}/></button>
                        </div>
                      </article>
                    ))}
                  </div>
                </div>
              </div>
            </section>
          </div>
        )}

        {page === "colonies" && (
          <div className="colonies-layout">
            <section className="panel">
              <div className="panel-top"><div><span className="eyebrow">CIVILISATION DEVELOPMENT</span><h1>Colony administration</h1><p>Colony maturity is assessed across six minimum capability indicators; no single strong score can hide a critical weakness.</p></div></div>
              <div className="location-switcher colony-location-switcher">{colonyLocations.map((location) => <button key={location.id} onClick={() => selectLocationContext(location.id)} className={activeColonyLocation?.id === location.id ? "selected" : ""}>{location.name}</button>)}</div>
              {activeColonyLocation && [activeColonyLocation].map((location) => {
                const colony = location.colony!;
                const indicators = colony.indicators ?? calculateColonyIndicators(location, game.simHours);
                const cdlReport = evaluateColonyCdl(location, indicators);
                const groups = colony.populationGroups ?? { residents: Math.max(0, location.population - colony.contractWorkers), contractWorkers: colony.contractWorkers, rotationalWorkers: 0, dependants: 0, visitors: 0 };
                const indicatorsList = [
                  ["Population & civic capability", indicators.populationAndCivic],
                  ["Production & infrastructure", indicators.productionReliability],
                  ["Economic surplus", indicators.economicSurplus],
                  ["Financial health", indicators.financialHealth],
                  ["Resilience & logistics", indicators.resilienceAndLogistics],
                  ["Administration & research", indicators.administrationAndResearch]
                ] as const;
                const capacity = colony.capacities;
                return <div className="colony-dossier" key={location.id}>
                  <div className="panel-top compact"><div><span className="eyebrow">{location.kind.toUpperCase()} · ENVIRONMENTAL CLASS {colony.environmentalClass}</span><h2>{location.name}</h2><p>{location.population.toLocaleString("en-GB")} total population · {location.deposits.length} known deposits</p></div><span className="cdl-pill">CDL {colony.cdl}</span></div>
                  <div className="panel-actions context-inline-actions">
                    <button onClick={() => selectLocationContext(location.id)}>Set current context</button>
                    <button onClick={() => { selectLocationContext(location.id); setPage("worlds"); if (location.worldProfileId) setSelectedWorldId(location.worldProfileId); }} disabled={!location.worldProfileId}>Physical world <ArrowUpRight size={13}/></button>
                    <button onClick={() => openContextPage("markets", location.id)}>Open local market <ArrowUpRight size={13}/></button>
                    <button onClick={() => { selectLocationContext(location.id); setPage("industry"); }}>Industry dossier <ArrowUpRight size={13}/></button>
                  </div>
                  <div className="colony-overview-strip">
                    <div><span>TOTAL POPULATION</span><strong>{location.population.toLocaleString("en-GB")}</strong></div>
                    <div><span>AVAILABLE EMPLOYMENT</span><strong>{Math.max(0, (capacity?.employmentSlots ?? 0) - groups.contractWorkers - groups.rotationalWorkers).toLocaleString("en-GB")}</strong></div>
                    <div><span>FACILITIES</span><strong>{location.facilities.length}</strong></div>
                    <div><span>KNOWN DEPOSITS</span><strong>{location.deposits.filter((deposit) => deposit.discovered).length}</strong></div>
                    <div><span>LOCAL POWER</span><strong>{location.energy ? `${(location.energy.generationMwhPerWeek - location.energy.consumptionMwhPerWeek >= 0 ? "+" : "") + (location.energy.generationMwhPerWeek - location.energy.consumptionMwhPerWeek).toFixed(1)} MWh/wk` : "N/A"}</strong></div>
                  </div>
                  <div className="population-groups">
                    <div><strong>{groups.residents.toLocaleString("en-GB")}</strong><span>RESIDENTS</span></div>
                    <div><strong>{groups.contractWorkers.toLocaleString("en-GB")}</strong><span>CONTRACT WORKERS</span></div>
                    <div><strong>{groups.rotationalWorkers.toLocaleString("en-GB")}</strong><span>ROTATIONAL</span></div>
                    <div><strong>{groups.dependants.toLocaleString("en-GB")}</strong><span>DEPENDANTS</span></div>
                    <div><strong>{groups.visitors.toLocaleString("en-GB")}</strong><span>VISITORS</span></div>
                  </div>
                  {capacity && <div className="capacity-lines">
                    <div><span>HOUSING</span><strong>{location.population} / {capacity.housingPersons}</strong></div>
                    <div><span>LIFE SUPPORT</span><strong>{location.population} / {capacity.lifeSupportPersons}</strong></div>
                    <div><span>SERVICES</span><strong>{location.population} / {capacity.servicesPersons}</strong></div>
                  </div>}
                  <div className="section-line"><span>CDL INDICATORS</span><strong>MINIMUM-THRESHOLD MODEL</strong></div>
                  <div className="indicator-grid">{indicatorsList.map(([label, value]) => <div className="indicator-row" key={label}><div><span>{label}</span><strong>{value.toFixed(1)} / 100</strong></div><div className="progress-track"><i style={{ width: `${value}%` }}/></div></div>)}</div>
                  <div className="cdl-readiness"><div><span>NEXT LEVEL · CDL {Math.min(5, colony.cdl + 1)}</span><strong>{cdlReport.nextCdlReadiness.toFixed(1)}% readiness</strong></div><p>{cdlReport.nextCdlEligible ? "Capability thresholds met. Administrative approval and a funded development decision are still required." : cdlReport.unmetRequirements.join(" ")}</p></div>
                  <div className="colony-operational-columns">
                    <section>
                      <div className="section-line"><span>LOCAL INDUSTRIAL CAPABILITY</span><strong>{location.facilities.length} FACILITIES</strong></div>
                      {location.facilities.length === 0 && <p className="empty-note">No installed facilities currently support local production.</p>}
                      {location.facilities.map((facility) => <div className="colony-facility-row" key={facility.id}>
                        <div><strong>{facility.name}</strong><small>{facility.operatingMode.toUpperCase()} · {Math.round(facility.condition * 100)}% condition</small></div>
                        <span className={facility.productionEnabled && facility.condition > 0 ? "positive" : "negative"}>{facility.lastBlockedReason ? facility.lastBlockedReason.replaceAll("-", " ").toUpperCase() : facility.productionEnabled ? "OPERATING" : "STOPPED"}</span>
                      </div>)}
                    </section>
                    <section>
                      <div className="section-line"><span>ESSENTIAL SUPPLY COVERAGE</span><strong>LOCAL STOCK POSITION</strong></div>
                      {(["food", "water", "medicine"] as const).map((id) => {
                        const item = COMMODITIES.find((commodity) => commodity.id === id)!;
                        const stock = location.inventory[id] ?? 0;
                        const dailyUse = location.consumptionPerDay[id] ?? 0;
                        const days = dailyUse > 0 ? stock / dailyUse : Infinity;
                        const coverage = location.targetStock[id] > 0 ? Math.min(100, stock / location.targetStock[id] * 100) : stock > 0 ? 100 : 0;
                        return <div className="colony-supply-row" key={id}><div><strong>{item.name}</strong><small>{tonnes(stock)} in local stock · {Number.isFinite(days) ? `${days.toFixed(1)} days at current use` : "No recorded daily use"}</small></div><div className="progress-track"><i style={{ width: `${coverage}%` }}/></div></div>;
                      })}
                    </section>
                  </div>
                  <div className="finance-grid">
                    <div><span>OPERATING FUNDS</span><strong>{currency(colony.finances.operatingFunds)}</strong></div>
                    <div><span>COMMITTED FUNDS</span><strong>{currency(colony.finances.committedFunds)}</strong></div>
                    <div><span>AVAILABLE CAPITAL</span><strong>{currency(colony.finances.availableCapital)}</strong></div>
                  </div>
                </div>;
              })}
              {colonyLocations.length === 0 && <p className="empty-note">No active colony administrations are recorded in the current system.</p>}
            </section>
          </div>
        )}

        {page === "economy" && (
          <div className="economy-layout">
            <section className="panel">
              <div className="panel-top"><div><span className="eyebrow">SYSTEM-WIDE COMMODITY FLOWS</span><h1>Economy overview</h1><p>Every location maintains its own stock and production. This is a comparative view, not a unified pool of goods.</p></div></div>
              {game.locations.map((location) => <section className="economy-location" key={location.id}>
                <div className="section-line"><span>{location.name.toUpperCase()}</span><strong>{location.population.toLocaleString("en-GB")} POPULATION</strong></div>
                <div className="economy-table-head"><span>COMMODITY</span><span>LOCAL STOCK</span><span>PRODUCTION / DAY</span><span>USE / DAY</span><span>NET FLOW / DAY</span></div>
                {COMMODITIES.filter((item) => (location.inventory[item.id] ?? 0) > 0 || (location.targetStock[item.id] ?? 0) > 0 || (location.productionPerDay[item.id] ?? 0) > 0 || (location.consumptionPerDay[item.id] ?? 0) > 0).map((commodity) => {
                  const production = location.productionPerDay[commodity.id] ?? 0;
                  const consumption = location.consumptionPerDay[commodity.id] ?? 0;
                  const net = production - consumption;
                  return <div className="economy-table-row" key={commodity.id}>
                    <span>{commodity.shortName}</span>
                    <strong>{tonnes(location.inventory[commodity.id] ?? 0)}</strong>
                    <span>{production.toFixed(3)} t</span>
                    <span>{consumption.toFixed(3)} t</span>
                    <strong className={net >= 0 ? "positive" : "negative"}>{net >= 0 ? "+" : ""}{net.toFixed(3)} t</strong>
                  </div>;
                })}
              </section>)}
            </section>
          </div>
        )}

        {page === "industry" && (
          <div className="industry-layout">
            <section className="panel">
              <div className="panel-top"><div><span className="eyebrow">SETTLEMENTS & RESOURCE BASE</span><h1>Industry and colonies</h1><p>Local development is constrained by environmental potential, deposits, power, workforce, finances and physical supply chains.</p></div></div>
              <div className="location-switcher">{game.locations.map((location) => <button key={location.id} onClick={() => selectLocationContext(location.id)} className={selectedLocation.id === location.id ? "selected" : ""}>{location.name}</button>)}</div>
              <div className="industry-dossier">
                <div className="panel-top compact"><div><span className="eyebrow">{selectedLocation.kind.toUpperCase()} · DEVELOPMENT DOSSIER</span><h2>{selectedLocation.name}</h2><p>{selectedLocation.subtitle}</p></div>{selectedLocation.colony && <span className="cdl-pill">CDL {selectedLocation.colony.cdl}</span>}</div>
                <LocationFacts location={selectedLocation}/>
                {selectedLocation.colony && <div className="finance-grid">
                  <div><span>OPERATING FUNDS</span><strong>{currency(selectedLocation.colony.finances.operatingFunds)}</strong></div><div><span>COMMITTED FUNDS</span><strong>{currency(selectedLocation.colony.finances.committedFunds)}</strong></div><div><span>AVAILABLE CAPITAL</span><strong>{currency(selectedLocation.colony.finances.availableCapital)}</strong></div>
                </div>}
                <div className="section-line"><span>KNOWN RESOURCE DEPOSITS</span><strong>REMAINING RESERVE</strong></div>
                {knownDeposits.map((deposit) => <div className="deposit-row" key={deposit.id}>
                  <div><strong>{deposit.name}</strong><small>{COMMODITIES.find((item) => item.id === deposit.commodityId)?.shortName} · {deposit.extractionDifficulty} extraction</small></div>
                  <div><strong>{tonnes(deposit.remainingReserveT)}</strong><small>{Number.isFinite(getDepositLifeYears(deposit)) ? `${getDepositLifeYears(deposit).toFixed(1)} years at basic rate` : "No current extraction"}</small></div>
                  <div className="deposit-lifespan"><i style={{ width: `${Math.min(100, getDepositLifeYears(deposit) / 100 * 100)}%` }}/></div>
                </div>)}
                {knownDeposits.length === 0 && <p className="empty-note">No confirmed deposits are recorded. Unclassified geological targets remain hidden until a survey resolves them.</p>}
                {selectedLocation.id !== "earth-surface" && <div className="survey-control">
                  <div className="section-line"><span>RESOURCE SURVEY</span><strong>{undiscoveredDeposits.length} UNCLASSIFIED TARGETS</strong></div>
                  {activeSurvey && <p>Survey {activeSurvey.id} in progress · {formatDuration(Math.max(0, activeSurvey.completesAtHours - game.simHours))} remaining · cost {currency(activeSurvey.costCredits)}.</p>}
                  {!activeSurvey && undiscoveredDeposits.length > 0 && <><p>A survey examines one pre-existing local geological target. It takes time and company funds; results may be inconclusive.</p><button disabled={!localSurveyVessel} onClick={() => localSurveyVessel && perform(() => startResourceSurvey(game, selectedLocation.id, localSurveyVessel.id))}>Begin {selectedLocation.kind === "asteroid" ? "7-day · ₡ 2,500" : selectedLocation.kind === "moon" ? "14-day · ₡ 5,000" : "21-day · ₡ 15,000"} survey</button>{!localSurveyVessel && <small>Bring a player vessel to this location before starting the survey.</small>}</>}
                  {!activeSurvey && undiscoveredDeposits.length === 0 && <p>No unclassified local targets remain. A survey cannot create additional deposits.</p>}
                  {localSurveyHistory.filter((mission) => mission.status !== "active").slice(-3).map((mission) => <small key={mission.id}>{mission.id}: {mission.status === "revealed" ? "resource target confirmed" : "no commercial reserve confirmed"}</small>)}
                </div>}
                <div className="section-line"><span>LOCAL FACILITIES</span><strong>{selectedLocation.facilities.length} INSTALLED · {tonnes(selectedLocation.inventory.machinery ?? 0)} MACHINE PARTS LOCAL</strong></div>
                {selectedLocation.facilities.map((facility) => <div className="facility-row" key={facility.id}><div className="facility-icon"><Factory size={16}/></div><div><strong>{facility.name}</strong><small>{FACILITY_DEFINITIONS.find((item) => item.id === facility.definitionId)?.name ?? facility.definitionId}</small>{facility.activeBatch && <small>Batch: {facility.activeBatch.remainingHours <= 0 ? "complete · awaiting storage" : `${formatDuration(facility.activeBatch.remainingHours)} remaining`}</small>}{facility.repairCompletesAtHours !== undefined && <small>Repair underway · {formatDuration(Math.max(0, facility.repairCompletesAtHours - game.simHours))} remaining</small>}{facility.failureStartedAtHours !== undefined && facility.repairCompletesAtHours === undefined && <small className="facility-state">Failed · requires {(facility.replacementPartsRequiredT ?? 1).toFixed(2)} t Machine Parts</small>}{facility.lastBlockedReason && facility.lastBlockedReason !== "repairing" && <small className="facility-state">Paused: {facility.lastBlockedReason.replaceAll("-", " ")}</small>}</div><span>{facility.operatingMode.toUpperCase()}</span><b>{Math.round(facility.condition * 100)}%</b>{facility.failureStartedAtHours !== undefined && facility.repairCompletesAtHours === undefined && <button className="text-action" disabled={(selectedLocation.inventory.machinery ?? 0) + 0.0001 < (facility.replacementPartsRequiredT ?? 1)} onClick={() => perform(() => startFacilityRepair(game, selectedLocation.id, facility.id))}>Repair · { (facility.replacementPartsRequiredT ?? 1).toFixed(1)} t</button>}</div>)}
                {selectedLocation.facilities.length === 0 && <p className="empty-note">No industrial facilities currently installed.</p>}
                {selectedLocation.energy && <div className="energy-line"><Gauge size={15}/><span>POWER BALANCE</span><strong>{selectedLocation.energy.generationMwhPerWeek - selectedLocation.energy.consumptionMwhPerWeek >= 0 ? "+" : ""}{(selectedLocation.energy.generationMwhPerWeek - selectedLocation.energy.consumptionMwhPerWeek).toFixed(1)} MWh / week</strong><small>{selectedLocation.energy.storageMwh.toFixed(0)} / {selectedLocation.energy.storageCapacityMwh} MWh stored</small></div>}
              </div>
            </section>
            <aside className="panel event-panel">
              <span className="eyebrow">SIMULATION LOG</span><h2>Recent activity</h2>
              {events.map((event) => <div className="event-row" key={event.id}><time>{formatGameDate(event.simHours)} · {formatGameClock(event.simHours)}</time><p>{event.message}</p></div>)}
            </aside>
          </div>
        )}
      </main>

      <footer className="status-footer"><span><i/> STARWAYS SIMULATION ENVIRONMENT</span><span>PHYSICAL INVENTORY · LOCAL MARKETS · CONTINUOUS CLOCK</span><span>PRE-ALPHA · 0.6.3 INTERFACE ITERATION</span></footer>
    </div>
  );
}

export default App;
