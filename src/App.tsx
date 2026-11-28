import { useEffect, useMemo, useState } from "react";
import {
  ArrowLeftRight,
  ArrowUpRight,
  Boxes,
  Building2,
  CalendarClock,
  CheckCircle2,
  Factory,
  Globe2,
  Home,
  Info,
  Package,
  Pause,
  Play,
  RadioTower,
  Rocket,
  Ship as ShipIcon,
  ShoppingCart,
  Truck,
} from "lucide-react";
import { advanceHours, buyShip, commissionShip, formatDuration, formatGameDate, getDesign, getMarketPrice, launchShip, loadCargo, purchaseGoods } from "./sim/engine";
import { COMMODITIES, createInitialState, SHIP_DESIGNS } from "./sim/seed";
import type { CommodityId, GameState } from "./sim/types";
import SolarSystemView from "./components/SolarSystemView";

type Page = "overview" | "markets" | "fleet" | "shipyard";

const currency = (value: number) => `₡ ${Math.round(value).toLocaleString("en-GB")}`;
const tonnes = (value: number) => `${value.toFixed(value % 1 === 0 ? 0 : 1)} t`;

function readSavedState(): GameState {
  try {
    const raw = localStorage.getItem("starways-save-v1");
    return raw ? JSON.parse(raw) as GameState : createInitialState();
  } catch {
    return createInitialState();
  }
}

function SystemMap(props: {
  ships: GameState["ships"];
  locations: GameState["locations"];
  simHours: number;
  speed: number;
  paused: boolean;
  selectedShipId: string;
  hoveredShipId: string;
  selectedLocationId: string;
  onSelectLocation: (id: string) => void;
  onSelectShip: (id: string) => void;
  onHoverShip: (id: string) => void;
  onOpenShip: (id: string) => void;
}) {
  return <SolarSystemView {...props} />;
}

function App() {
  const [game, setGame] = useState<GameState>(readSavedState);
  const [page, setPage] = useState<Page>("overview");
  const [paused, setPaused] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [notice, setNotice] = useState("");
  const [marketLocationId, setMarketLocationId] = useState("earth-surface");
  const [selectedShipId, setSelectedShipId] = useState("");
  const [mapSelectedShipId, setMapSelectedShipId] = useState("");
  const [mapHoveredShipId, setMapHoveredShipId] = useState("");
  const [selectedLocationId, setSelectedLocationId] = useState("");
  const [destinationId, setDestinationId] = useState("luna-surface");
  const [cargoId, setCargoId] = useState<CommodityId>("food");
  const [cargoQuantity, setCargoQuantity] = useState(1);

  useEffect(() => {
    if (paused) return;
    const timer = window.setInterval(() => {
      setGame((current) => advanceHours(current, speed));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [paused, speed]);

  useEffect(() => {
    try { localStorage.setItem("starways-save-v1", JSON.stringify(game)); } catch { /* Local saves are optional. */ }
  }, [game]);

  const currentDate = formatGameDate(game.simHours);
  const selectedShip = game.ships.find((ship) => ship.id === selectedShipId) ?? game.ships[0];
  const selectedDesign = selectedShip ? getDesign(selectedShip.designId) : undefined;

  useEffect(() => {
    if (selectedDesign && !selectedDesign.compatible.includes(cargoId)) {
      setCargoId(selectedDesign.compatible[0]);
    }
  }, [selectedDesign?.id, cargoId]);
  const marketLocation = game.locations.find((location) => location.id === marketLocationId) ?? game.locations[0];
  const selectedLocation = selectedLocationId ? game.locations.find((location) => location.id === selectedLocationId) : undefined;
  const fleetInTransit = game.ships.filter((ship) => ship.status === "in_transit").length;
  const totalCargo = game.ships.reduce((sum, ship) => sum + Object.values(ship.cargo).reduce((acc, value) => acc + (value ?? 0), 0), 0);
  const lastEvents = useMemo(() => game.activities.slice(0, 5), [game.activities]);

  function perform(action: () => GameState) {
    try {
      setGame(action());
      setNotice("");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "The operation could not be completed.");
    }
  }

  function loadSelectedShip() {
    if (!selectedShip) return;
    perform(() => loadCargo(game, selectedShip.id, cargoId, cargoQuantity));
  }

  function launchSelectedShip() {
    if (!selectedShip) return;
    perform(() => launchShip(game, selectedShip.id, destinationId));
  }

  const tabs: { id: Page; label: string; icon: typeof Home }[] = [
    { id: "overview", label: "Command", icon: Home },
    { id: "markets", label: "Markets", icon: ArrowLeftRight },
    { id: "fleet", label: "Fleet", icon: Rocket },
    { id: "shipyard", label: "Shipyard", icon: Factory }
  ];

  return (
    <div className="app-shell immersive-shell">
      <aside className="sidebar">
        <div className="brand-lockup">
          <div className="brand-mark"><span /><span /><span /></div>
          <div><div className="brand-name">STARWAYS</div><div className="brand-tag">INTERPLANETARY LOGISTICS</div></div>
        </div>
        <div className="sidebar-label">OPERATIONS</div>
        <nav className="main-nav">
          {tabs.map(({ id, label, icon: Icon }) => (
            <button key={id} className={`nav-item ${page === id ? "active" : ""}`} onClick={() => setPage(id)}>
              <Icon size={17} strokeWidth={1.8} /><span>{label}</span>{page === id && <span className="nav-active-dot" />}
            </button>
          ))}
        </nav>
        <div className="sidebar-divider" />
        <div className="sidebar-label">FRONTIER</div>
        <div className="frontier-card">
          <div className="frontier-orb"><Globe2 size={18} /></div>
          <div className="frontier-title">Sol System</div>
          <div className="frontier-sub">1 active corridor</div>
          <div className="frontier-progress"><span /></div>
          <div className="frontier-foot"><span>2080</span><span>EARLY EXPANSION</span></div>
        </div>
        <div className="sidebar-spacer" />
        <div className="sidebar-profile">
          <div className="profile-avatar">SC</div>
          <div className="profile-copy"><strong>Starways Company</strong><span>Independent carrier</span></div>
          <span className="online-dot" />
        </div>
        <div className="sidebar-version">PROTOTYPE 0.1.0 <span>LOCAL SAVE</span></div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="breadcrumb"><span>STARWAYS</span><b>/</b><strong>{tabs.find((tab) => tab.id === page)?.label.toUpperCase()}</strong></div>
          <div className="topbar-right">
            <div className="date-chip"><CalendarClock size={14} /><span>{currentDate}</span></div>
            <div className={`sim-status ${paused ? "paused" : ""}`}><span />{paused ? "PAUSED" : "SIMULATION LIVE"}</div>
            <div className="time-controls">
              <button className="control-button" title={paused ? "Resume simulation" : "Pause simulation"} onClick={() => setPaused((value) => !value)}>{paused ? <Play size={14} /> : <Pause size={14} />}</button>
              {[1, 4, 16].map((value) => <button key={value} className={`speed-button ${speed === value ? "selected" : ""}`} onClick={() => setSpeed(value)}>{value}×</button>)}
            </div>
          </div>
        </header>

        <div className="page-wrap world-page-wrap">
          <div className="page-title-row">
            <div><div className="eyebrow">COMMERCIAL FRONTIER · SOL SYSTEM</div><h1>{page === "overview" ? "Command centre" : page === "markets" ? "Markets & trade" : page === "fleet" ? "Fleet operations" : "Government shipyard"}</h1><p>{page === "overview" ? "A small company. A vast frontier. Every tonne has a destination." : page === "markets" ? "Physical stock, local demand and prices across the first off-world markets." : page === "fleet" ? "Configure your vessels, load physical cargo and manage active journeys." : "Completed vessels, limited inventory and commissioned production."}</p></div>
            <div className="page-title-actions"><div className="year-token"><span>SIMULATION YEAR</span><strong>2080</strong></div></div>
          </div>

          {notice && <div className="notice"><Info size={16} /><span>{notice}</span><button onClick={() => setNotice("")}>Dismiss</button></div>}

          {(
            <div className="world-workspace">
              <div className="world-toolbar">
                <div className="world-identity">
                  <div className="world-brand-mark"><span/><span/><span/></div>
                  <div><strong>STARWAYS</strong><small>SOL SYSTEM · COMMERCIAL FRONTIER</small></div>
                </div>
                <nav className="world-nav" aria-label="Operations">
                  {tabs.map(({id,label,icon:Icon}) => (
                    <button key={id} className={`world-nav-button ${page===id?"active":""}`} onClick={()=>setPage(page===id && id!=="overview" ? "overview" : id)}>
                      <Icon size={15}/><span>{id==="overview"?"System":label}</span>
                    </button>
                  ))}
                </nav>
                <div className="world-status-cluster">
                  <span><i className="world-status-dot"/>{fleetInTransit} UNDERWAY</span>
                  <span>{game.ships.length} FLEET</span>
                </div>
                <div className="world-time-cluster">
                  <span className="world-time-date"><CalendarClock size={12}/>{currentDate}</span>
                  <span className={`sim-status ${paused ? "paused" : ""}`}><i/>{paused ? "PAUSED" : "LIVE"}</span>
                  <div className="time-controls">
                    <button className="control-button" title={paused ? "Resume simulation" : "Pause simulation"} onClick={()=>setPaused(value=>!value)}>{paused?<Play size={13}/>:<Pause size={13}/>}</button>
                    {[1,4,16].map(value=><button key={value} className={`speed-button ${speed===value?"selected":""}`} onClick={()=>setSpeed(value)}>{value}×</button>)}
                  </div>
                </div>
              </div>

              <div className="world-map-layer">
                <SystemMap
                  ships={game.ships}
                  locations={game.locations}
                  simHours={game.simHours}
                  speed={speed}
                  paused={paused}
                  selectedShipId={mapSelectedShipId}
                  hoveredShipId={mapHoveredShipId}
                  selectedLocationId={selectedLocationId}
                  onSelectLocation={(id)=>setSelectedLocationId(id)}
                  onSelectShip={(id)=>{setMapSelectedShipId(id);if(id)setSelectedShipId(id);}}
                  onHoverShip={setMapHoveredShipId}
                  onOpenShip={(id)=>{setSelectedShipId(id);setPage("fleet");}}
                />

                {selectedLocation && (
                  <aside className="world-location-panel">
                    <div className="world-panel-topline">
                      <span>LOCATION DOSSIER · {selectedLocation.kind.toUpperCase()}</span>
                      <button aria-label="Close location dossier" onClick={()=>setSelectedLocationId("")}>×</button>
                    </div>
                    <div className="world-location-heading">
                      <div><h2>{selectedLocation.name}</h2><p>{selectedLocation.subtitle}</p></div>
                      <span className="world-location-code">{selectedLocation.id==="earth-surface"?"EAR":selectedLocation.id==="luna-surface"?"LUN":"ORB"}</span>
                    </div>
                    <div className="world-population">
                      <div><span>POPULATION</span><strong>{selectedLocation.population.toLocaleString("en-GB")}</strong></div>
                      <div><span>LOCAL MARKET</span><strong>{selectedLocation.kind==="planet"?"ESTABLISHED":selectedLocation.kind==="moon"?"EARLY OUTPOST":"TRANSFER"}</strong></div>
                    </div>
                    <div className="world-data-section">
                      <div className="world-section-heading"><span>PHYSICAL INVENTORY</span><span>TONNES · LIVE</span></div>
                      <div className="world-commodity-list">
                        {COMMODITIES.map((commodity)=>{
                          const stock=selectedLocation.inventory[commodity.id];
                          const target=selectedLocation.targetStock[commodity.id]||1;
                          const production=selectedLocation.productionPerDay[commodity.id]??0;
                          const consumption=selectedLocation.consumptionPerDay[commodity.id]??0;
                          const net=production-consumption;
                          const percentage=Math.min(100,stock/target*100);
                          return (
                            <div className="world-commodity-row" key={commodity.id}>
                              <div className="world-commodity-title">
                                <span className={`commodity-icon ${commodity.category}`}>{commodity.shortName.slice(0,1)}</span>
                                <strong>{commodity.shortName}</strong>
                                <b>{tonnes(stock)}</b>
                              </div>
                              <div className="world-stock-track"><span style={{width:`${percentage}%`}}/></div>
                              <div className="world-commodity-meta">
                                <span>{currency(getMarketPrice(selectedLocation,commodity.id))} / t</span>
                                <span className={net>=0?"net-positive":"net-negative"}>{net>=0?"+":""}{net.toFixed(2)} t / day</span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                    <div className="world-panel-note"><Info size={13}/><span>Inventory is physically held at this location. Goods in transit are not included.</span></div>
                    <div className="world-panel-actions">
                      <button onClick={()=>{setMarketLocationId(selectedLocation.id);setPage("markets");}}>OPEN MARKET <ArrowUpRight size={13}/></button>
                      <button onClick={()=>setPage("fleet")}>FLEET OPERATIONS <Rocket size={13}/></button>
                    </div>
                  </aside>
                )}


                {page === "markets" && (
                  <section className="world-tool-panel market-tool-panel">
                    <div className="world-tool-panel-title">
                      <div><span>COMPANY OPERATIONS / COMMODITY EXCHANGE</span><strong>Markets & Trade</strong></div>
                      <button aria-label="Close markets panel" onClick={()=>setPage("overview")}>×</button>
                    </div>
                    <div className="content-grid markets-layout">
              <section className="panel market-main">
                <div className="panel-heading"><div><div className="eyebrow">COMMODITY EXCHANGE</div><h3>Local market inventory</h3><p>Buying transfers ownership to your company warehouse at the same location. Goods do not move until loaded.</p></div><div className="market-select-wrap"><label htmlFor="market-location">LOCATION</label><select id="market-location" value={marketLocationId} onChange={(event) => setMarketLocationId(event.target.value)}>{game.locations.map((location) => <option value={location.id} key={location.id}>{location.name}</option>)}</select></div></div>
                <div className="market-table">
                  <div className="market-table-head"><span>COMMODITY</span><span>MARKET STOCK</span><span>PRICE / T</span><span>COMPANY STOCK</span><span>TRADE</span></div>
                  {COMMODITIES.map((commodity) => {
                    const stock = marketLocation.inventory[commodity.id];
                    const owned = marketLocation.companyInventory[commodity.id];
                    return <div className="market-table-row" key={commodity.id}><div className="commodity-cell"><span className={`commodity-icon large ${commodity.category}`}>{commodity.shortName.slice(0, 1)}</span><div><strong>{commodity.name}</strong><small>{commodity.description}</small></div></div><div><strong>{tonnes(stock)}</strong><span className="row-sub">Available locally</span></div><div><strong>{currency(getMarketPrice(marketLocation, commodity.id))}</strong><span className="row-sub">Per tonne</span></div><div><strong>{tonnes(owned)}</strong><span className="row-sub">Company-owned</span></div><div className="trade-cell"><button className="mini-button" disabled={stock < 1} onClick={() => perform(() => purchaseGoods(game, marketLocation.id, commodity.id, 1))}>Buy 1 t</button><button className="mini-button ghost" disabled={stock < 5} onClick={() => perform(() => purchaseGoods(game, marketLocation.id, commodity.id, 5))}>Buy 5 t</button></div></div>;
                  })}
                </div>
                <div className="market-footnote"><Info size={15} /><span>Market prices respond to physical local stock. Goods in your company warehouse remain at this location until loaded aboard a vessel.</span></div>
              </section>
              <aside className="panel market-side">
                <div className="panel-heading"><div><div className="eyebrow">ACCOUNT</div><h3>Company warehouse</h3></div><Boxes size={17} className="muted-icon" /></div>
                <div className="warehouse-location">{marketLocation.name}<span>PHYSICAL INVENTORY</span></div>
                {COMMODITIES.map((commodity) => <div className="warehouse-row" key={commodity.id}><span>{commodity.shortName}</span><strong>{tonnes(marketLocation.companyInventory[commodity.id])}</strong></div>)}
                <div className="balance-card"><span>AVAILABLE CREDITS</span><strong>{currency(game.credits)}</strong></div>
              </aside>
            </div>
                  </section>
                )}
                {page === "fleet" && (
                  <section className="world-tool-panel fleet-tool-panel">
                    <div className="world-tool-panel-title">
                      <div><span>COMPANY OPERATIONS / REGISTERED VESSELS</span><strong>Fleet Operations</strong></div>
                      <button aria-label="Close fleet panel" onClick={()=>setPage("overview")}>×</button>
                    </div>
                    <div className="content-grid fleet-layout">
              <section className="panel fleet-list-panel">
                <div className="panel-heading"><div><div className="eyebrow">REGISTERED VESSELS</div><h3>Your fleet</h3></div><span className="count-pill">{game.ships.length} VESSELS</span></div>
                {game.ships.length === 0 ? <div className="empty-state"><div className="empty-icon"><ShipIcon size={24} /></div><strong>No vessels registered</strong><p>Purchase a completed vessel from the government shipyard to begin operating routes.</p><button className="primary-button" onClick={() => setPage("shipyard")}>Visit shipyard <ArrowUpRight size={14} /></button></div> : game.ships.map((ship) => {
                  const design = getDesign(ship.designId);
                  const cargo = Object.values(ship.cargo).reduce((sum, value) => sum + (value ?? 0), 0);
                  return <button className={`ship-list-item ${selectedShip?.id === ship.id ? "selected" : ""}`} key={ship.id} onClick={() => setSelectedShipId(ship.id)}><div className="ship-list-icon"><Rocket size={18} /></div><div className="ship-list-copy"><strong>{ship.name}</strong><span>{design.name}</span><small>{ship.status === "in_transit" ? `En route · ${formatDuration(ship.journeyRemainingHours)} remaining` : `Docked · ${game.locations.find((loc) => loc.id === ship.locationId)?.name}`}</small></div><div className="ship-list-capacity">{tonnes(cargo)}<span>/ {design.capacityT} t</span></div></button>;
                })}
              </section>
              <section className="panel fleet-detail-panel">
                {!selectedShip || !selectedDesign ? <div className="empty-detail"><ShipIcon size={30} /><h3>Fleet operations</h3><p>Your vessel details and cargo controls will appear here once you purchase a ship.</p></div> : <>
                  <div className="panel-heading"><div><div className="eyebrow">VESSEL DOSSIER · {selectedShip.id}</div><h3>{selectedShip.name}</h3><p>{selectedDesign.family} · {selectedDesign.propulsion}</p></div><span className={`ship-status ${selectedShip.status}`}>{selectedShip.status === "in_transit" ? "IN TRANSIT" : selectedShip.status.toUpperCase()}</span></div>
                  <div className="ship-spec-strip"><div><span>CAPACITY</span><strong>{selectedDesign.capacityT} t</strong></div><div><span>PROPULSION</span><strong>{selectedDesign.propulsion}</strong></div><div><span>CREW MODEL</span><strong>{selectedDesign.crewed ? "Crewed" : "Autonomous"}</strong></div><div><span>TRAVEL TIME</span><strong>{formatDuration(selectedDesign.travelHours)}</strong></div></div>
                  <p className="ship-description">{selectedDesign.description} {selectedDesign.limitation}</p>
                  <div className="cargo-section"><div className="subsection-heading"><div><span className="eyebrow">MANIFEST</span><h4>Current cargo</h4></div><span className="count-pill">{tonnes(Object.values(selectedShip.cargo).reduce((sum, value) => sum + (value ?? 0), 0))} / {selectedDesign.capacityT} T</span></div>
                    <div className="cargo-manifest">{COMMODITIES.filter((commodity) => selectedDesign.compatible.includes(commodity.id)).map((commodity) => <div className="manifest-row" key={commodity.id}><span>{commodity.name}</span><strong>{tonnes(selectedShip.cargo[commodity.id] ?? 0)}</strong></div>)}{selectedDesign.compatible.length < COMMODITIES.length && <div className="compatibility-note"><Info size={13} /> This design cannot carry heavy industrial commodities.</div>}</div>
                  </div>
                  {selectedShip.status === "docked" ? <div className="dispatch-controls"><div className="subsection-heading"><div><span className="eyebrow">CARGO HANDLING</span><h4>Load & dispatch</h4></div><span className="location-pill"><RadioTower size={12} /> {game.locations.find((loc) => loc.id === selectedShip.locationId)?.name}</span></div>
                    <div className="form-row"><label>Commodity<select value={cargoId} onChange={(event) => setCargoId(event.target.value as CommodityId)}>{COMMODITIES.filter((commodity) => selectedDesign.compatible.includes(commodity.id)).map((commodity) => <option value={commodity.id} key={commodity.id}>{commodity.name}</option>)}</select></label><label>Quantity (tonnes)<input type="number" min="1" max={selectedDesign.capacityT} step="1" value={cargoQuantity} onChange={(event) => setCargoQuantity(Number(event.target.value))} /></label></div>
                    <div className="warehouse-hint">Company-owned at this location: <strong>{tonnes(game.locations.find((loc) => loc.id === selectedShip.locationId)?.companyInventory[cargoId] ?? 0)}</strong></div>
                    <button className="secondary-button full-width" onClick={loadSelectedShip}><Package size={15} /> Load cargo from company warehouse</button>
                    <div className="form-row destination-row"><label>Destination<select value={destinationId} onChange={(event) => setDestinationId(event.target.value)}>{game.locations.filter((location) => location.id !== selectedShip.locationId).map((location) => <option key={location.id} value={location.id}>{location.name}</option>)}</select></label><div className="fuel-estimate"><span>DEPARTURE COST</span><strong>{currency(selectedDesign.fuelCostPerTrip)}</strong></div></div>
                    <button className="primary-button full-width" disabled={Object.values(selectedShip.cargo).every((value) => !value || value <= 0)} onClick={launchSelectedShip}><Rocket size={15} /> Launch cargo delivery <ArrowUpRight size={14} /></button>
                    {selectedShip.locationId === "luna-surface" && Object.values(selectedShip.cargo).every((value) => !value || value <= 0) && <button className="secondary-button full-width return-earth-button" onClick={() => perform(() => launchShip(game, selectedShip.id, "earth-surface"))}><ArrowLeftRight size={15} /> Return to Earth · empty</button>}
                    <div className="empty-return-note"><Info size={13} /><span>Empty repositioning does not buy or sell cargo. The vessel pays its departure cost and returns without a market transaction.</span></div>
                  </div> : <div className="journey-card"><div className="journey-card-icon"><Truck size={19} /></div><div><span className="eyebrow">CURRENT JOURNEY</span><strong>{game.locations.find((location) => location.id === selectedShip.locationId)?.name} <ArrowUpRight size={13} /> {game.locations.find((location) => location.id === selectedShip.destinationId)?.name}</strong><p>{formatDuration(selectedShip.journeyRemainingHours)} remaining · {Object.values(selectedShip.cargo).every((value) => !value || value <= 0) ? "empty repositioning; no goods will be bought or sold on arrival." : "cargo will be sold into the destination market on arrival."}</p></div><div className="journey-progress"><span style={{ width: `${Math.max(0, 100 - selectedShip.journeyRemainingHours / selectedShip.journeyTotalHours * 100)}%` }} /></div></div>}
                </>}
              </section>
            </div>
                  </section>
                )}
                {page === "shipyard" && (
                  <section className="world-tool-panel shipyard-tool-panel">
                    <div className="world-tool-panel-title">
                      <div><span>INDUSTRIAL AUTHORITY / VESSEL CONSTRUCTION</span><strong>Government Shipyard</strong></div>
                      <button aria-label="Close shipyard panel" onClick={()=>setPage("overview")}>×</button>
                    </div>
                    <div className="shipyard-layout">
              <section className="panel shipyard-intro"><div><div className="eyebrow">PUBLIC INDUSTRIAL AUTHORITY</div><h3>Earth Government Shipyard</h3><p>Early commercial vessel production remains concentrated in government facilities. Completed stock is limited; commissioned vessels consume physical materials and occupy production time.</p></div><div className="shipyard-emblem"><Building2 size={25} /><span>EARTH<br />INDUSTRIAL<br />AUTHORITY</span></div></section>
              <div className="shipyard-grid">{SHIP_DESIGNS.map((design) => {
                const stock = game.shipyardStock[design.id] ?? 0;
                const canAfford = game.credits >= design.price;
                const enoughMaterials = game.shipyardMaterials.metals >= design.metalRequirementT && game.shipyardMaterials.machinery >= design.machineryRequirementT;
                return <section className="panel shipyard-card" key={design.id}><div className="shipyard-card-top"><div className="ship-design-icon"><Rocket size={21} /></div><span className="stock-status">{stock > 0 ? "AVAILABLE" : "BUILD TO ORDER"}</span></div><div className="eyebrow">{design.family.toUpperCase()} · {design.propulsion.toUpperCase()}</div><h3>{design.name}</h3><p>{design.description}</p><div className="shipyard-specs"><div><span>CARGO CAPACITY</span><strong>{design.capacityT} t</strong></div><div><span>TRAVEL TIME</span><strong>{formatDuration(design.travelHours)}</strong></div><div><span>FUEL / DEPARTURE</span><strong>{currency(design.fuelCostPerTrip)}</strong></div></div><div className="ship-stock-line"><span>COMPLETED STOCK</span><strong>{stock} vessels</strong></div><div className="stock-meter"><span style={{ width: `${Math.min(100, stock / 12 * 100)}%` }} /></div><div className="shipyard-price"><span>UNIT PRICE</span><strong>{currency(design.price)}</strong></div><button className="primary-button full-width" disabled={stock < 1 || !canAfford} onClick={() => perform(() => buyShip(game, design.id))}><ShoppingCart size={15} /> Purchase completed vessel</button><button className="secondary-button full-width commission-button" disabled={!canAfford || !enoughMaterials} onClick={() => perform(() => commissionShip(game, design.id))}><Factory size={15} /> Commission new build <span>{formatDuration(design.productionHours)}</span></button>{!enoughMaterials && <div className="build-warning"><Info size={13} /> Insufficient shipyard materials for another build.</div>}</section>;
              })}</div>
              <section className="panel production-panel"><div className="panel-heading"><div><div className="eyebrow">INDUSTRIAL INPUTS</div><h3>Shipyard materials & production queue</h3><p>Vessel construction reserves real quantities of metals and machinery.</p></div><Factory size={19} className="muted-icon" /></div><div className="production-columns"><div className="material-balance"><div><span>Refined metals</span><strong>{tonnes(game.shipyardMaterials.metals)}</strong></div><div><span>Machinery</span><strong>{tonnes(game.shipyardMaterials.machinery)}</strong></div></div><div className="production-queue">{game.productionOrders.length === 0 ? <div className="queue-empty"><CheckCircle2 size={17} /><span>No active production orders</span></div> : game.productionOrders.map((order) => { const design = getDesign(order.designId); const progress = 100 - order.remainingHours / order.totalHours * 100; return <div className="queue-item" key={order.id}><div><strong>{order.id} · {design.name}</strong><span>{formatDuration(order.remainingHours)} remaining</span></div><div className="queue-bar"><span style={{ width: `${progress}%` }} /></div></div>; })}</div></div></section>
            </div>
                  </section>
                )}

                <div className="world-bottom-strip">
                  <div className="world-bottom-metrics">
                    <div><span>COMPANY CAPITAL</span><strong>{currency(game.credits)}</strong></div>
                    <div><span>SHIPS UNDERWAY</span><strong>{fleetInTransit.toString().padStart(2,"0")}</strong></div>
                    <div><span>CARGO IN TRANSIT</span><strong>{tonnes(totalCargo)}</strong></div>
                    <div><span>SIMULATION DATE</span><strong>{currentDate}</strong></div>
                  </div>
                  <div className="world-event-feed">
                    <span className="world-event-label">LATEST EVENT</span>
                    <span>{lastEvents[0]?.message??"The commercial frontier is open."}</span>
                  </div>
                </div>
              </div>
            </div>
          )}

          <footer className="page-footer"><span>STARWAYS SIMULATION ENVIRONMENT</span><span><span className="footer-green-dot" /> ALL SYSTEMS NOMINAL</span><span>LOCAL PROTOTYPE · BUILD 0.1.0</span></footer>
        </div>
      </main>
    </div>
  );
}

export default App;