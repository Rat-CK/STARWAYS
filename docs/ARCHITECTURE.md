# STARWAYS 0.6.3 architecture

## Guiding rule

The simulation engine is authoritative. UI actions submit explicit simulation commands; the interface does not invent economic outcomes or move goods between locations. Player and AI transactions must use the same validation and settlement path.

## Main modules

- `src/sim/types.ts` — shared simulation, commodity, market, deposit, facility, colony, ship, celestial-body and freight-contract types.
- `src/sim/celestialBodies.ts` — canonical system-object identities, parent relationships, physical-profile links and economic-location resolution.
- `src/sim/seed.ts` — commodity catalogue, vessel designs, Earth and Luna markets, initial facilities, asteroid feeder depots, rival companies and initial scenario.
- `src/sim/worlds.ts` — physical body profiles, environmental class validation and terraformability metadata.
- `src/sim/colonies.ts` — aggregate population updates, six colony-capability indicators and CDL evaluation.
- `src/sim/economy.ts` — facility definitions, production recipes, deposit life profiles and resource-lifespan helpers.
- `src/sim/markets.ts` — marginal purchase quotes and proportional same-minute delivery allocation.
- `src/sim/marketOrderMatching.ts` — pure deterministic cross-company price-time matching; settlement remains in the engine.
- `src/sim/marketHistory.ts` — bounded daily local price observations.
- `src/sim/companyWarehouse.ts` — finite AI warehouse stock, weighted acquisition cost and sell-stock reservations.
- `src/sim/transactions.ts` — atomic physical commodity transfers.
- `src/sim/procurement.ts` — extracted local market demand-profile policy.
- `src/sim/contracts.ts` — colony-funded freight-board generation, inbound-capacity reservations and escrow release.
- `src/sim/persistence.ts` — whole-state JSON serialization, seeded-default migration, and validation of saved contracts, market orders, local price history, AI warehouse state and market trade history.
- `src/sim/engine.ts` — physical inventory operations, market transactions, ship control, freight-contract transitions, integer tick clock and scheduled processing.
- `src/components/mapNavigation.ts` — pure cursor-anchored zoom and viewport-centering transforms used by the strategic system map.
- `src/components/SolarSystemView.tsx` — orbital plotting, planetary positions, asteroid depots, ship tracks and selection.
- `src/App.tsx` — command interface, screen navigation, player actions, contract board and browser save integration.
- `src/styles.css` — restrained, flat command-interface design system.

## Time model

**Authoritative clock:** `GameState.simTick` is an integer count of 15-minute simulation intervals. `simHours` is a derived compatibility and presentation value; it must not be independently advanced. The conversion boundary is centralised in `src/sim/time.ts`. Playback speed changes how many ticks the UI submits per real second, never the duration or rules of a tick. Current playback controls expose 1×, 2×, 3×, 4×, 8× and 16×.

The engine clock advances only from `simTick`. All gameplay deadlines and completion schedules are resolved against integer due ticks: surveys, repairs, market and colony procurement expiry, cargo and people-contract deadlines, workforce term completion, ship arrival and shipyard production. AI freight feasibility, people-offer cooldowns, workforce return retries, colony expansion cooldowns and strategic review intervals also use tick comparisons. Longer recurring intervals are represented as exact calendar tick counts (672 ticks per week; 2,880 ticks per 30 days), never as separately advancing hour clocks. Legacy hour fields remain only as migration/display/physical-history compatibility where needed. Tick arithmetic is guarded by safe-integer validation and checked addition.

The engine owns one authoritative simulation clock with a fixed **15-minute tick**. At Speed ×1 the application processes one tick per real-world second; higher speed settings process the corresponding number of 15-minute ticks per second. Every tick is processed, including quiet ticks. The engine never skips to a future event timestamp.

Each tick:
1. Advances simulation time to the next 15-minute boundary.
2. Resolves due events (market-order expiry, surveys, repairs, shipyard completion and arrivals) against that timestamp.
3. Advances continuously timed physical movement, including ship trajectory, fuel burn and arrival checks.
4. At each 24-tick boundary (six simulation hours: 00:00, 06:00, 12:00 and 18:00), runs one complete economic interval: production batches, inputs and outputs, population/workforce consumption, power, extraction, inventory updates and market-order matching.
5. Runs daily or weekly reviews when the tick lands on those calendar boundaries.

The 15-minute interval is the authoritative clock resolution, not the economic processing interval. Economic production and consumption retain the six-hour schedule. Quiet ticks still advance time, resolve due events and advance physical travel without prematurely applying economic work. UI rendering is separate from simulation execution.

The public engine advancement API accepts a requested duration and processes every intervening 15-minute tick. If a legacy save is at a minute that is not divisible by 15, the next tick advances to the next quarter-hour boundary; elapsed-time systems receive the actual partial interval, so no work is invented or skipped. Events due between ticks resolve on the first tick at or after their due time.

Daily reviews remain aligned to midnight; weekly strategic reviews remain aligned to the seven-day boundary. Market price history remains a daily observation. These are scheduled jobs on the central clock, not separate clocks.

Facility maintenance design: commissioning establishes a 30-day due interval; subsequent intervals run from the previous completed maintenance. The requirement is deterministic and configured per facility definition. Mine 1's agreed baseline example is one maintenance part per interval. Exact requirements for other facility types, technology interval modifiers, and the response to unavailable maintenance stock remain design/configuration work.

## Physical inventory and market settlement

Goods exist in a local market inventory, company inventory, finite AI warehouse, ship manifest or an explicitly modelled production/deposit state. Transfers use a shared atomic transaction service: quantity is removed from one physical account and added to the next exactly once, while rejected transfers leave both accounts unchanged.

Market purchase quotes price successive quantities at marginal stock-coverage bands. Same-minute arrivals at a destination/commodity are cleared together so suppliers share scarce demand proportionally. The market accepts only eligible quantities within local demand and capacity; rejected cargo remains aboard. Contract-reserved inbound capacity is excluded from ordinary market deliveries.

Each location also has an executable order book. Buy orders escrow funds; sell orders reserve uncommitted physical company stock. Player and AI orders cross between distinct companies using deterministic price-time priority, partial fills and the earlier resting order's price. AI buy orders may also acquire local market stock within their available funds and finite warehouse capacity. AI sell orders are backed by reserved warehouse stock and use weighted acquisition cost plus a configured minimum margin to set their limit price. Self-trading is prohibited. Unfilled buy escrow and sell stock are returned to the owning account on expiry; AI sell reservations also preserve and restore their cost basis.

Rival companies maintain local warehouses and participate in both sides of the market. They do not create stock or funds: receipts update the warehouse ledger and weighted average cost, sell orders remove physical inventory into reservation, and settlement transfers the exact quantity to the buyer. Speculative market buying is constrained by warehouse capacity and avoids goods already committed to fleet cargo. Local price history records daily stock and marginal prices separately by location and commodity (180-point history); the Markets screen shows recent observations and the latest ten settled local trades. The persistent trade tape records counterparties, quantities, execution prices and values and is bounded to 300 entries.

## Competing companies

The seeded rival carriers maintain their own funds, operating reserves, fleets, local warehouses and warehouse capacity. They participate in freight and colony procurement, buy local stock and publish sell orders backed by physically reserved goods. Their market transactions use the same price-time matching, escrow and inventory settlement path as player orders. AI warehouse receipts maintain weighted acquisition cost; sell prices protect a configured minimum margin. This is a bounded Alpha-scale trading controller, not a complete simulation of extractors, processors, investment portfolios or complex commercial strategies.

## One-off physical freight contracts

The Alpha freight-board slice is implemented as a separate contract obligation rather than an ordinary sale:

1. A colony publishes an offer only when the origin has enough physical market stock, the destination has receiving capacity and the colony can fund the reward.
2. The reward moves from available colony capital into committed funds as escrow.
3. Acceptance moves the required goods from origin market stock into company inventory, reserving them at the origin without loading the ship.
4. Pickup transfers the reserved quantity from company inventory into the assigned ship manifest.
5. The ship can depart only after pickup and is constrained to the contract destination.
6. At arrival, the destination receives the contracted physical goods and escrow is credited to the carrier only when the deadline, manifest and capacity checks pass.
7. Expired or breached jobs release escrow back to the issuer; uncollected reserved stock is returned to the origin. A late-delivery breach leaves the physical cargo with the carrier.

The Contracts screen exposes offer acceptance, cargo pickup, dispatch and delivery state. The implementation is currently one-off cargo only; passenger, workforce, recurring and AI-accepted contracts are not implemented.

## Fleet and routes

Ships have a design, mass capacity, commodity compatibility, port-handling constraints, travel time, design-specific physical propellant tanks and per-leg fuel consumption, physical manifest and location/transit state. Departures consume fuel using the local departure multiplier; unfuelled launches are blocked. Player and rival carriers can buy local refined fuel to refuel and resume blocked route legs. Automated player routes support up to eight unique delivery stops and purchase physical cargo at each departure location. Blocked routes retain their reason. Explicit waypoint action queues, conditional waits, hull condition and maintenance/refit remain outstanding.

## User interface

The primary navigation exposes System, Worlds, Colonies, Markets, Economy, Companies, Contracts, Fleet, Shipyard and Industry. Ship control is part of Fleet. These screens provide the current operational views, but a manual cross-screen audit against authoritative simulation state is still required.

## Persistence and validation

The browser application saves state locally through the shared persistence adapter. Automated tests cover round-trip preservation of dynamic inventories, deposits, facilities, colony finances/population, ships and manifests, companies, AI warehouse capacity/cost basis, shipyard stock, production orders, contract escrow, market orders, price history, the bounded trade tape and simulation counters. Legacy saves receive current schema defaults without inheriting phantom new-game escrow offers; corrupt saves fall back to a fresh scenario. Browser restart/manual validation and broader no-duplication invariants remain outstanding. The deterministic invariant suite now advances the same seeded world through 1-, 5- and 10-year checkpoints; detailed metric reports and multi-seed balance analysis remain outstanding.

Run locally:

```bash
npm install
npm run test:sim
npm run build
npm run dev
```

The project remains Pre-Alpha until the complete requirements and acceptance gate in the [Master Design Document](MASTER_DESIGN_DOCUMENT.md) are satisfied.
