# STARWAYS — Current architecture (aggregate economy, schema 19)

## Guiding rule

The simulation engine is authoritative. UI actions submit explicit simulation commands; the interface does not invent economic outcomes or move goods between locations. Player and AI transactions must use the same validation and settlement path.

## Main modules

- `src/sim/types.ts` — shared simulation, commodity, market, deposit, aggregate productive-capacity/project, colony, ship, celestial-body and freight-contract types; legacy facility shapes are migration-only.
- `src/sim/celestialBodies.ts` — canonical system-object identities, parent relationships, physical-profile links and economic-location resolution; validates family/body-kind/orbit compatibility.
- `src/sim/bodyArchetypes.ts` — data-driven body-family and I–X class-band definitions, environmental eligibility, productive-capability eligibility, legacy-family inference and deterministic seeded family/class selection. Physical parameter ranges and weights remain explicitly provisional/open.
- `src/sim/development.ts` — relative development-potential/readiness calculations, funded-work progression, labour-limited installation of physically committed machinery, and distinct delivered-robotics installation.
- `src/sim/seed.ts` — commodity catalogue, vessels, Earth/Luna markets, asteroid depots and rival companies; converts authored starting installations into aggregate capability records before runtime.
- `src/sim/worlds.ts` — authored physical body instances, explicit archetype/class assignments, environmental class validation and terraformability metadata. Environmental class remains independent from body family/class.
- `src/sim/colonies.ts` — aggregate population updates, six colony-capability indicators and CDL evaluation.
- `src/sim/colony-ai/` — deterministic observation, forecasting, risk assessment and strict survival/security/growth ranking. Weekly reports persist; the daily project executor funds approved colony proposals from Available Capital, reserves local surplus, advances only unallocated workforce and commissions aggregate capacity through shared project functions. Blueprint creation remains configuration-gated on open cost/payback policy.
- `src/sim/economy.ts` — legacy facility definitions/recipes used only by the one-time save migration adapter, plus deposit life profiles and resource-lifespan helpers.
- `src/sim/productiveCapacity.ts` — one-time conversion of legacy installations into aggregate productive-capacity records; the source adapter for seeded and saved capability catalogues.
- `src/sim/capacityProduction.ts` — deterministic six-hour aggregate production: capability priority, maturation, labour/energy/input/storage limits, and per-deposit extraction allowances. The active path does not execute legacy facility records.
- `src/sim/colonies.ts` — population-scaled consumption refresh from explicit per-person rates; unset commodity rates retain the authored daily baseline.
- `src/sim/productiveCapacityProjects.ts` — aggregate capability investment projects: explicit capital funding, local physical-material reservation, worker-day construction, commissioning into a capacity record and cancellation/refunds. It does not dispatch freight or create buildings.
- `src/sim/markets.ts` — marginal purchase quotes and proportional same-minute delivery allocation.
- `src/sim/marketOrderMatching.ts` — pure deterministic cross-company price-time matching; settlement remains in the engine.
- `src/sim/marketHistory.ts` — bounded daily local price observations.
- `src/sim/transactions.ts` — atomic physical commodity transfers.
- `src/sim/procurement.ts` — extracted local market demand-profile policy.
- `src/sim/contracts.ts` — colony-funded freight-board generation, inbound-capacity reservations and escrow release.
- `src/sim/persistence.ts` — schema-19 save/load, aggregate capacity/project/development/controller validation, body-archetype config version metadata (unknown for historic saves), one-time legacy facility conversion, and existing contract/market/freight/inventory migrations.
- `src/sim/engine.ts` — aggregate six-hour production, scheduled daily/weekly reviews, persisted colony-controller assessment/planning, physical inventory, market transactions, ship control, freight transitions and integer tick clock.
- `src/components/mapNavigation.ts` — pure cursor-anchored zoom and viewport-centering transforms used by the strategic system map.
- `src/components/SolarSystemView.tsx` — orbital plotting, planetary positions, asteroid depots, ship tracks and selection.
- `src/App.tsx` — command interface, screen navigation, player actions, contract board and browser save integration.
- `src/styles.css` — restrained, flat command-interface design system.

## Planetary data model — Stage 0 foundation

Reusable body-family definitions live in `src/sim/bodyArchetypes.ts`; named physical instances live in `src/sim/worlds.ts` and are linked to stable identities in `src/sim/celestialBodies.ts`. The six configured families are Asteroid, Moon, Planetoid, Planet, Gas Giant and Asteroid Ring. Their class bands and allowed environmental classes are configuration data rather than planet-name branches. Body class (I–X), environmental class (0–V), settlement development and CDL are separate concepts.

The deterministic selector currently chooses a family and class band/class from a seed and returns the generator configuration version. It does not yet generate physical measurements, resources, orbital relationships or settlement state: the workbook marks the corresponding parameter ranges and weights OPEN. Authored Earth is Planetoid X and Mars is Planetoid VIII; Luna is a Moon with its exact body class intentionally unassigned; asteroid prospects are Asteroid instances with numeric classes unassigned.

## Planetary development model — Stage 1 foundation

Development state belongs to an economic `Location`, not to an individual building. `SettlementDevelopment.levelPercent` measures the fraction of that location's own configured potential realised; `DevelopmentParameters.potentialScaleUnits` carries the separate absolute scale. Identical percentages therefore do not imply identical absolute output potential.

Class-specific parameters are looked up through the archetype catalogue. They remain unset while the workbook's numerical machinery, population/service, infrastructure, investment and robotics values are OPEN. The readiness report keeps machinery, population, services, workforce, infrastructure, environmental support, technology and logistics as separate factors; its weakest factor is diagnostic only, not a locked progression formula.

Progress requires already-funded project work and a caller-supplied constraint factor. Elapsed time alone cannot increase development. Machinery installation transfers committed tonnes out of the local physical stockpile into the installed-machinery asset account, limited by the remaining requirement, available committed stock and configured worker-day rate. Robotics is separately tracked and can only be installed from units already delivered by a project; output modifiers and replacement lifecycle remain open.

This is a domain/calculation foundation, not yet the scheduled project execution loop or a live UI. Class parameters, scenario initialization, save migration and production integration remain later work.

## Productive-capacity investment — Stage 2 foundation

A proposed aggregate capability is stored as a `ProductiveCapacityProject`, not an individual building. Project creation only records the proposal. Capital is explicitly funded from either player credits or the colony's available-capital account. Materials are reserved from the destination location's already-present unreserved physical stock; this workflow never sends goods between locations. Construction advances only from explicitly allocated worker-days. Commissioning consumes the project's reserved tonnes and creates the aggregate `ProductiveCapacity` record with its installation tick, installed material mass and committed capital. Cancellation releases reserved stock and refunds committed capital.

Seed creation converts authored installation data into aggregate capability records and discards facility instances before runtime. The save loader performs the same one-time conversion for older facility-only campaigns; the live engine has no facility-production fallback.

## Aggregate production and population demand — Stage 3

Locations with a `productiveCapacities` catalogue execute the aggregate production path on the existing six-hour economic cadence. The engine sorts capabilities deterministically by configured priority and stable capacity ID; it shares available contract/rotational workforce and energy across capacities, applies maturation, and constrains production by unreserved physical inputs, discovered deposit reserves and per-interval annual extraction limits, and output storage. Feedstock consumption is debited only after the capacity's operating constraints are resolved. A capacity that cannot run does not consume its allocated workforce, leaving those workers available to later priorities.

Population demand is refreshed from explicit per-person rates when present. Earth rates preserve the authored aggregate baseline at the starting population. Luna's configured food, water and medicine rates scale with its population; commodities without agreed per-person rates retain their authored daily demand. Population consumption is fulfilled before production and can reallocate development-committed stock under the existing essential-reserve protection rule. Industrial production inputs, by contrast, can only consume unreserved surplus.

Energy generation is location-level `EnergyProfile` data. Luna's existing 50 MWh/week solar supply is carried by its energy profile rather than executed from a solar-farm facility. All runtime locations use the aggregate capacity path; legacy facility records are migration input only and are not simulated. Seeded `productionPerDay` remains an external/baseline supply only for commodities without an aggregate capacity output; it cannot override a stopped capacity for a commodity that has one.

The handover's long-run behaviour is now a regression: advancing the initial scenario 696 days to 27 November 2081 leaves Luna below seven days of food and water demand and with a declining population. This is an intentional shortage, not a test failure.

## Market and logistics integration — Stage 4

Aggregate capacities write finished commodities into the same location-specific physical inventory used by market valuation, player/AI orders, colony procurement and cargo handling. Market prices and procurement need profiles therefore react to aggregate stock, consumption and storage without a second "capacity stock" or global commodity pool.

Stock allocations remain reservations over physical stock: market sell orders reserve their unfilled quantity; accepted freight reserves source stock; funded capacity projects reserve locally available development stock. Production inputs are debited only from unreserved surplus. Market and freight commitments cannot be taken by a refinery or other process. Newly produced output can be listed at its source location, but placing the order does not remove the physical stock; settlement consumes or transfers it only when the existing matching workflow executes.

A location does not satisfy another location's input requirement by itself. The user/logistics workflow must arrange and execute physical freight through ships, contracts and destination unloading. No direct remote inventory reads or automatic shipment have been added to capacity projects or production. Separate planetary markets and stocks remain separate.

## Colony Development Level — Stage 5

CDL continues to use six separate capability indicators and a minimum-gate progression rule: a high score in one area cannot compensate for a critical shortfall in another. The source of production reliability, staffing demand and research presence is now the aggregate productive-capacity catalogue rather than individual facility records. Production reliability compares rated and effective aggregate output and includes location energy coverage; workforce coverage compares available contracted/rotational workers with the combined workforce requirement of installed capabilities. Research presence is identified by the configured research capability. Essential-stock coverage and remaining finite-deposit longevity continue to inform resilience.

The next-CDL gates remain explicit requirements for population, workforce coverage and all six minimum indicators. The administration/research indicator uses observable institutional foundations, project execution and research capability; it does not reference current CDL. Numeric thresholds remain provisional/open and are not recalibrated by this migration. Population, housing, life-support and service capacity continue to be assessed separately.

## Autonomous Colony Controller — Stage 6

The colony controller now observes aggregate productive capacities, active capacity projects, location development assets, workforce, local stock and financial state. Its forecast compares rated/effective output by capability and its risk assessment identifies stopped or degraded capacities; it no longer reads legacy facility health, operating mode or per-building repair state.

Goal evaluation retains the configured survival → security → growth hierarchy and deterministic priority ordering. Capability continuity goals are survival-class goals, with the affected capability and capacity ID retained in their explanation. Planning inspects local unreserved inputs, workforce, energy, storage and finite deposits and reviews existing capacity projects before suggesting investment.

Weekly strategic review persists the colony's assessment, highest-priority goal, explanations and proposed plans. The planning/execution boundary revalidates submitted plans against authoritative state. With an explicit capacity blueprint it can record a planning-only aggregate-capacity proposal. This action spends no capital, reserves no materials, advances no construction and dispatches no freight. Automatic investment/import execution remains blocked on open cost, capital-reserve, lead-time and payback policy. Existing procurement, local market and physical freight systems remain the only routes for acquiring and moving goods.

## Time model

**Authoritative clock:** `GameState.simTick` is an integer count of 15-minute simulation intervals. `simHours` is a derived compatibility and presentation value; it must not be independently advanced. The conversion boundary is centralised in `src/sim/time.ts`. Playback speed changes how many ticks the UI submits per real second, never the duration or rules of a tick. Current playback controls expose 1×, 2×, 3×, 4×, 8× and 16×.

The engine clock advances only from `simTick`. All gameplay deadlines and completion schedules are resolved against integer due ticks: surveys, market and colony procurement expiry, cargo and people-contract deadlines, workforce term completion, ship arrival and shipyard production. AI freight feasibility, people-offer cooldowns, workforce return retries, colony expansion cooldowns and strategic review intervals also use tick comparisons. Longer recurring intervals are represented as exact calendar tick counts (672 ticks per week; 2,880 ticks per 30 days), never as separately advancing hour clocks. Legacy hour fields remain only as migration/display/physical-history compatibility where needed. Tick arithmetic is guarded by safe-integer validation and checked addition.

The engine owns one authoritative simulation clock with a fixed **15-minute tick**. At Speed ×1 the application processes one tick per real-world second; higher speed settings process the corresponding number of 15-minute ticks per second. Every tick is processed, including quiet ticks. The engine never skips to a future event timestamp.

Each tick:
1. Advances simulation time to the next 15-minute boundary.
2. Resolves due events (market-order expiry, surveys, shipyard completion and arrivals) against that timestamp.
3. Advances continuously timed physical movement, including ship trajectory, fuel burn and arrival checks.
4. At each 24-tick boundary (six simulation hours: 00:00, 06:00, 12:00 and 18:00), runs one complete economic interval: production batches, inputs and outputs, population/workforce consumption, power, extraction, inventory updates and market-order matching.
5. Runs daily or weekly reviews when the tick lands on those calendar boundaries.

The 15-minute interval is the authoritative clock resolution, not the economic processing interval. Economic production and consumption retain the six-hour schedule. Quiet ticks still advance time, resolve due events and advance physical travel without prematurely applying economic work. UI rendering is separate from simulation execution.

The public engine advancement API accepts a requested duration and processes every intervening 15-minute tick. If a legacy save is at a minute that is not divisible by 15, the next tick advances to the next quarter-hour boundary; elapsed-time systems receive the actual partial interval, so no work is invented or skipped. Events due between ticks resolve on the first tick at or after their due time.

Daily reviews remain aligned to midnight; weekly strategic reviews remain aligned to the seven-day boundary. Market price history remains a daily observation. These are scheduled jobs on the central clock, not separate clocks.

Legacy facility maintenance is no longer an active runtime system. Aggregate productive capacities and infrastructure reliability are represented at capability/location level; machinery and robotics replacement rules remain open configuration work.

## Physical inventory and market settlement

Each economic location has exactly one physical local stockpile. Every ship has its own independent physical cargo inventory. Goods move between a location stockpile and a ship only through an atomic transfer; production and deposits are explicit sources. Development, market and freight reservations are metadata over the stockpile and never create or move goods.

Market purchase quotes price successive quantities at marginal stock-coverage bands. Same-minute arrivals at a destination/commodity are cleared together so suppliers share scarce demand proportionally. The market accepts only eligible quantities within local demand and capacity; rejected cargo remains aboard. Contract-reserved inbound capacity is excluded from ordinary market deliveries.

Each location also has one executable order book. Buy orders escrow funds; sell orders reserve uncommitted tonnes in the same local stockpile. Player and AI orders cross between distinct companies using deterministic price-time priority, partial fills and the earlier resting order's price. Buy orders settle only when a compatible buyer vessel is docked; purchased goods transfer directly into that ship's cargo. Sell-order fills remove reserved stock from the location stockpile and credit the seller. Self-trading is prohibited. Unfilled buy escrow is refunded and unfilled sell reservations are released on expiry or withdrawal.

Rival companies participate in both sides of the same local order book. They do not create stock or funds: sell orders reserve existing local stockpile goods, while buy orders escrow funds and require a docked company vessel for physical collection. Acquired goods transfer directly into the collecting ship's independent cargo inventory; all firms use the same location stockpile, while each ship retains its own cargo inventory. Local price history records daily stock and marginal prices separately by location and commodity (180-point history); the Markets screen shows recent observations and the latest ten settled local trades. The persistent trade tape records counterparties, quantities, execution prices and values and is bounded to 300 entries.

## Competing companies

The seeded rival carriers maintain their own funds, operating reserves and fleets. They participate in freight and colony procurement, buy local stock and publish sell orders backed by physically reserved goods. Their market transactions use the same price-time matching, escrow and inventory settlement path as player orders. AI sell prices protect a configured minimum margin. This is a bounded Alpha-scale trading controller, not a complete simulation of extractors, processors, investment portfolios or complex commercial strategies.

## One-off physical freight contracts

The Alpha freight-board slice is implemented as a separate contract obligation rather than an ordinary sale:

1. A colony publishes an offer only when the origin has enough physical market stock, the destination has receiving capacity and the colony can fund the reward.
2. The reward moves from available colony capital into committed funds as escrow.
3. Acceptance reserves the required goods in the origin stockpile without moving them or loading the ship.
4. Pickup transfers the reserved quantity from the origin stockpile into the assigned ship's independent cargo inventory.
5. The ship can depart only after pickup and is constrained to the contract destination.
6. At arrival, the destination receives the contracted physical goods and escrow is credited to the carrier only when the deadline, manifest and capacity checks pass.
7. Expired or breached jobs release escrow back to the issuer; uncollected reserved stock is returned to the origin. A late-delivery breach leaves the physical cargo with the carrier.

The Contracts screen exposes offer acceptance, cargo pickup, dispatch and delivery state. The implementation is currently one-off cargo only; passenger, workforce, recurring and AI-accepted contracts are not implemented.

## Fleet and routes

Ships have a design, mass capacity, commodity compatibility, port-handling constraints, travel time, design-specific physical propellant tanks and per-leg fuel consumption, physical manifest and location/transit state. Departures consume fuel using the local departure multiplier; unfuelled launches are blocked. Player and rival carriers can buy local refined fuel to refuel and resume blocked route legs. Automated player routes support up to eight unique delivery stops and purchase physical cargo at each departure location. Blocked routes retain their reason. Explicit waypoint action queues, conditional waits, hull condition and maintenance/refit remain outstanding.

## User interface

The primary navigation exposes System, Worlds, Colonies, Markets, Economy, Companies, Contracts, Fleet, Shipyard and Industry. Ship control is part of Fleet. These screens provide the current operational views, but a manual cross-screen audit against authoritative simulation state is still required.

## Persistence and validation

The browser application saves state locally through the shared persistence adapter (schema 19). Current saves round-trip aggregate productive capacities, capacity projects, settlement development, colony-controller state, physical inventories, deposits, finances/population, ships and manifests, companies, contracts, market orders, price history, trade history and simulation counters. Pre-schema-19 facility-only saves are converted once at the migration boundary; legacy unfinished-batch inputs are restored without creating partial output. The live engine and UI do not execute or display individual facilities. Automated CI currently passes 113/113 simulation tests, strict TypeScript checking and the Vite production build on Node.js 24. Real historical-save validation and manual browser smoke testing remain outstanding. The deterministic invariant suite includes one-, five- and ten-year checkpoints; multi-seed balance analysis remains outstanding.

Run locally:

```bash
npm install
npm run test:sim
npm run build
npm run dev
```

The project remains Pre-Alpha until the complete requirements and acceptance gate in the [Master Design Document](MASTER_DESIGN_DOCUMENT.md) are satisfied.
