import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  ArrowDownRight,
  ArrowLeftRight,
  ArrowUpRight,
  Boxes,
  Building2,
  CalendarClock,
  CheckCircle2,
  CircleDollarSign,
  Clock3,
  Factory,
  Gauge,
  Globe2,
  Home,
  Info,
  Layers3,
  Package,
  Pause,
  Play,
  Plus,
  RadioTower,
  Rocket,
  Ship as ShipIcon,
  ShoppingCart,
  Sparkles,
  Truck,
  Wallet
} from "lucide-react";
import { advanceHours, buyShip, commissionShip, formatDuration, formatGameDate, getDesign, getMarketPrice, launchShip, loadCargo, purchaseGoods } from "./sim/engine";
import { COMMODITIES, createInitialState, SHIP_DESIGNS } from "./sim/seed";
import type { CommodityId, GameState, Location } from "./sim/types";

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

function SystemMap() {
  return (
    <div className="system-map">
      <div className="map-stars" />
      <div className="map-topline"><span>SOL SYSTEM / INNER ROUTES</span><span>2080 · COMMERCIAL FRONTIER</span></div>
      <svg className="orbit-map" viewBox="0 0 780 300" role="img" aria-label="Earth to Luna transport corridor">
        <defs>
          <linearGradient id="routeGlow" x1="0" x2="1">
            <stop offset="0%" stopColor="#5b9dff" stopOpacity=".1" />
            <stop offset="50%" stopColor="#8bc8ff" stopOpacity=".95" />
            <stop offset="100%" stopColor="#d4b2ff" stopOpacity=".35" />
          </linearGradient>
          <radialGradient id="earthGlow">
            <stop offset="0%" stopColor="#4eafff" stopOpacity=".55" />
            <stop offset="100%" stopColor="#4eafff" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="moonGlow">
            <stop offset="0%" stopColor="#b8c8dc" stopOpacity=".3" />
            <stop offset="100%" stopColor="#b8c8dc" stopOpacity="0" />
          </radialGradient>
        </defs>
        <ellipse cx="205" cy="154" rx="105" ry="88" className="orbit-ring" />
        <ellipse cx="205" cy="154" rx="172" ry="132" className="orbit-ring faint" />
        <ellipse cx="570" cy="154" rx="61" ry="48" className="orbit-ring faint" />
        <path d="M205 154 C310 52 455 52 570 154" className="route-shadow" />
        <path d="M205 154 C310 52 455 52 570 154" className="route-line" />
        <circle cx="205" cy="154" r="73" fill="url(#earthGlow)" />
        <circle cx="205" cy="154" r="32" className="planet-earth" />
        <path d="M190 138 Q203 129 213 140 L220 153 L209 160 L213 174 L196 169 L187 153Z" className="earth-land" />
        <circle cx="570" cy="154" r="48" fill="url(#moonGlow)" />
        <circle cx="570" cy="154" r="19" className="planet-moon" />
        <circle cx="562" cy="148" r="4" className="moon-crater" />
        <circle cx="578" cy="160" r="3" className="moon-crater" />
        <circle cx="567" cy="165" r="2.5" className="moon-crater" />
        <circle cx="386" cy="84" r="5" className="route-node" />
        <circle cx="386" cy="84" r="11" className="route-node-halo" />
        <text x="205" y="214" textAnchor="middle" className="map-label">EARTH</text>
        <text x="205" y="230" textAnchor="middle" className="map-sub">Primary market</text>
        <text x="570" y="214" textAnchor="middle" className="map-label">LUNA</text>
        <text x="570" y="230" textAnchor="middle" className="map-sub">Research outpost</text>
        <text x="386" y="61" textAnchor="middle" className="map-route-label">EARTH – LUNA CORRIDOR</text>
        <text x="386" y="280" textAnchor="middle" className="map-distance">72 HOURS · SMALL SOLAR VESSEL · PROTOTYPE ROUTE</text>
      </svg>
      <div className="map-legend"><span><i className="legend-dot earth-dot" /> Established market</span><span><i className="legend-dot moon-dot" /> Early outpost</span><span><i className="legend-line" /> Commercial route</span></div>
    </div>
  );
}

function SectionHeading({ eyebrow, title, detail, icon: Icon }: { eyebrow: string; title: string; detail?: string; icon: typeof Globe2 }) {
  return (
    <div className="section-heading">
      <div className="section-icon"><Icon size={17} /></div>
      <div><div className="eyebrow">{eyebrow}</div><h2>{title}</h2>{detail && <p>{detail}</p>}</div>
    </div>
  );
}

function App() {
  const [game, setGame] = useState<GameState>(readSavedState);
  const [page, setPage] = useState<Page>("overview");
  const [paused, setPaused] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [notice, setNotice] = useState("");
  const [marketLocationId, setMarketLocationId] = useState("earth-surface");
  const [selectedShipId, setSelectedShipId] = useState("");
  const [destinationId, setDestinationId] = useState("luna-surface");
  const [cargoId, setCargoId] = useState<CommodityId>("food");
  const [cargoQuantity, setCargoQuantity] = useState(1);
  const [marketQuantity, setMarketQuantity] = useState(1);

  useEffect(() => {
    if (paused) return;
    const timer = window.setInterval(() => {
      setGame((current) => advanceHours(current, 6 * speed));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [paused, speed]);

  useEffect(() => {
    try { localStorage.setItem("starways-save-v1", JSON.stringify(game)); } catch { /* Local saves are optional. */ }
  }, [game]);

  const currentDate = formatGameDate(game.simHours);
  const selectedShip = game.ships.find((ship) => ship.id === selectedShipId) ?? game.ships[0];
  const selectedDesign = selectedShip ? getDesign(selectedShip.designId) : undefined;
  const marketLocation = game.locations.find((location) => location.id === marketLocationId) ?? game.locations[0];
  const fleetInTransit = game.ships.filter((ship) => ship.status === "in_transit").length;
  const totalCargo = game.ships.reduce((sum, ship) => sum + Object.values(ship.cargo).reduce((acc, value) => acc + (value ?? 0), 0), 0);
  const lunarLocation = game.locations.find((location) => location.id === "luna-surface")!;
  const earthLocation = game.locations.find((location) => location.id === "earth-surface")!;
  const lastEvents = useMemo(() => game.activities.slice(0, 5), [game.activities]);

  function perform(action: () => GameState) {
    try {
      setGame(action());
      setNotice("");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "The operation could not be completed.");
    }
  }

  function buyFromMarket(location: Location, commodityId: CommodityId) {
    perform(() => purchaseGoods(game, location.id, commodityId, marketQuantity));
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
    <div className="app-shell">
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

        <div className="page-wrap">
          <div className="page-title-row">
            <div><div className="eyebrow">COMMERCIAL FRONTIER · SOL SYSTEM</div><h1>{page === "overview" ? "Command centre" : page === "markets" ? "Markets & trade" : page === "fleet" ? "Fleet operations" : "Government shipyard"}</h1><p>{page === "overview" ? "A small company. A vast frontier. Every tonne has a destination." : page === "markets" ? "Physical stock, local demand and prices across the first off-world markets." : page === "fleet" ? "Configure your vessels, load physical cargo and manage active journeys." : "Completed vessels, limited inventory and commissioned production."}</p></div>
            <div className="page-title-actions"><div className="year-token"><span>SIMULATION YEAR</span><strong>2080</strong></div></div>
          </div>

          {notice && <div className="notice"><Info size={16} /><span>{notice}</span><button onClick={() => setNotice("")}>Dismiss</button></div>}

          {page === "overview" && (
            <>
              <div className="metric-grid">
                <div className="metric-card"><div className="metric-top"><span>Company balance</span><Wallet size={16} /></div><strong>{currency(game.credits)}</strong><div className="metric-foot"><span className="metric-positive"><ArrowUpRight size={13} /> Operating capital</span><span>Available</span></div></div>
                <div className="metric-card"><div className="metric-top"><span>Active fleet</span><ShipIcon size={16} /></div><strong>{game.ships.length.toString().padStart(2, "0")} <small>vessels</small></strong><div className="metric-foot"><span>{fleetInTransit} currently in transit</span><span>Owned</span></div></div>
                <div className="metric-card"><div className="metric-top"><span>Cargo in transit</span><Boxes size={16} /></div><strong>{tonnes(totalCargo)}</strong><div className="metric-foot"><span>Across active journeys</span><span>Physical cargo</span></div></div>
                <div className="metric-card"><div className="metric-top"><span>Luna population</span><RadioTower size={16} /></div><strong>{lunarLocation.population.toLocaleString("en-GB")}</strong><div className="metric-foot"><span className="metric-muted">Research outpost</span><span>Residents & workers</span></div></div>
              </div>

              <div className="overview-grid">
                <section className="panel map-panel">
                  <div className="panel-heading"><div><div className="eyebrow">NAVIGATION CHART</div><h3>Inner Solar System</h3></div><span className="panel-chip"><span className="live-dot" /> LIVE NETWORK</span></div>
                  <SystemMap />
                  <div className="map-footer"><div><span className="footer-label">ACTIVE LOCATIONS</span><strong>03</strong></div><div><span className="footer-label">ESTABLISHED ROUTES</span><strong>01</strong></div><div><span className="footer-label">NEXT FRONTIER</span><strong>Mars · Survey</strong></div></div>
                </section>

                <section className="panel market-snapshot">
                  <div className="panel-heading"><div><div className="eyebrow">LOCAL ECONOMY</div><h3>Luna market</h3></div><span className="market-location-tag">LUN</span></div>
                  <div className="market-summary"><div><span>Population</span><strong>{lunarLocation.population.toLocaleString("en-GB")}</strong></div><div><span>Market status</span><strong className="status-amber">Developing</strong></div></div>
                  <div className="table-head"><span>COMMODITY</span><span>STOCK</span><span>PRICE / T</span></div>
                  {COMMODITIES.map((commodity) => {
                    const stock = lunarLocation.inventory[commodity.id];
                    const target = lunarLocation.targetStock[commodity.id];
                    const ratio = Math.min(100, stock / target * 100);
                    return <div className="stock-row" key={commodity.id}><div className="stock-name"><span className={`commodity-icon ${commodity.category}`}>{commodity.id === "food" ? "F" : commodity.id === "water" ? "W" : commodity.id === "metals" ? "M" : "I"}</span><span>{commodity.shortName}</span></div><div className="stock-value"><strong>{tonnes(stock)}</strong><div className="stock-bar"><span style={{ width: `${ratio}%` }} /></div></div><strong className="stock-price">{currency(getMarketPrice(lunarLocation, commodity.id))}</strong></div>;
                  })}
                  <button className="text-link" onClick={() => setPage("markets")}>Open market overview <ArrowUpRight size={14} /></button>
                </section>
              </div>

              <div className="bottom-grid">
                <section className="panel activity-panel">
                  <div className="panel-heading"><div><div className="eyebrow">COMPANY LOG</div><h3>Recent activity</h3></div><span className="small-muted">LATEST EVENTS</span></div>
                  <div className="activity-list">
                    {lastEvents.map((event) => <div className="activity-item" key={event.id}><div className={`activity-icon ${event.kind}`}>{event.kind === "arrival" ? <CheckCircle2 size={15} /> : event.kind === "trade" ? <ShoppingCart size={15} /> : event.kind === "ship" ? <Rocket size={15} /> : <Activity size={15} />}</div><div className="activity-copy"><p>{event.message}</p><span>{formatGameDate(event.simHours)} · {String(Math.floor(event.simHours % 24)).padStart(2, "0")}:00</span></div></div>)}
                  </div>
                </section>
                <section className="panel quick-actions">
                  <div className="panel-heading"><div><div className="eyebrow">OPERATIONS</div><h3>Quick actions</h3></div><Sparkles size={17} className="muted-icon" /></div>
                  <button className="quick-action" onClick={() => setPage("markets")}><div className="quick-icon blue"><ShoppingCart size={16} /></div><div><strong>Purchase supplies</strong><span>Acquire goods at local markets</span></div><ArrowUpRight size={15} /></button>
                  <button className="quick-action" onClick={() => setPage("fleet")}><div className="quick-icon violet"><Truck size={16} /></div><div><strong>Manage transportation</strong><span>Load, configure and dispatch ships</span></div><ArrowUpRight size={15} /></button>
                  <button className="quick-action" onClick={() => setPage("shipyard")}><div className="quick-icon amber"><Factory size={16} /></div><div><strong>Visit shipyard</strong><span>Purchase or commission vessels</span></div><ArrowUpRight size={15} /></button>
                  <div className="design-note"><Info size={14} /><span>Prototype values are tuning assumptions. The simulation clock advances six hours per second at 1×.</span></div>
                </section>
              </div>
            </>
          )}

          {page === "markets" && (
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
          )}

          {page === "fleet" && (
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
                    <button className="primary-button full-width" disabled={Object.values(selectedShip.cargo).every((value) => !value || value <= 0)} onClick={launchSelectedShip}><Rocket size={15} /> Launch journey <ArrowUpRight size={14} /></button>
                  </div> : <div className="journey-card"><div className="journey-card-icon"><Truck size={19} /></div><div><span className="eyebrow">CURRENT JOURNEY</span><strong>{game.locations.find((location) => location.id === selectedShip.locationId)?.name} <ArrowUpRight size={13} /> {game.locations.find((location) => location.id === selectedShip.destinationId)?.name}</strong><p>{formatDuration(selectedShip.journeyRemainingHours)} remaining · cargo will be sold into the destination market on arrival.</p></div><div className="journey-progress"><span style={{ width: `${Math.max(0, 100 - selectedShip.journeyRemainingHours / selectedShip.journeyTotalHours * 100)}%` }} /></div></div>}
                </>}
              </section>
            </div>
          )}

          {page === "shipyard" && (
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
          )}

          <footer className="page-footer"><span>STARWAYS SIMULATION ENVIRONMENT</span><span><span className="footer-green-dot" /> ALL SYSTEMS NOMINAL</span><span>LOCAL PROTOTYPE · BUILD 0.1.0</span></footer>
        </div>
      </main>
    </div>
  );
}

export default App;