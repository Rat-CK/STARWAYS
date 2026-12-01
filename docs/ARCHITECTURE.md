# STARWAYS — Architecture

**Current architecture:** aggregate planetary economy, company-only monetary economy  
**Save schema:** 20  
**Implementation branch:** `feature/0.8-aggregate-productive-capacity`  
**Design authority:** [Master Design Document](MASTER_DESIGN_DOCUMENT.md), [Colony Finance Removal amendment](DESIGN_AMENDMENT_COLONY_FINANCE_REMOVAL.md)

This document describes current implementation. The Planetary Economy & World System Workbook remains authoritative for all agreed design not explicitly superseded by the finance-removal amendment. Intended design and implemented behaviour remain distinct.

## 1. Economic boundaries

Earth and colonies are physical economic systems with population, workforce, inventories, reserves, productive capacities, infrastructure/energy, finite deposits, local demand and logistics. They have no monetary account, revenue, expenditure, solvency, budget, purchasing power, monetary reserves, funded procurement or financial approval.

Only commercial companies own credits: the player's account is `GameState.credits`; rival accounts are `AICompany.credits`. Companies acquire and sell goods, own vessels, transport physical cargo and incur operating losses. Sales create company credits after valid physical delivery; purchases and operating losses destroy company credits. Failed, rejected and cancelled transactions have no monetary side effects. Money is an abstract settlement measure, not conserved physical stock.

There is no colony treasury, universal treasury, hidden colony budget or conversion of old colony balances into company credits.

## 2. Main simulation modules

- `src/sim/types.ts` — runtime state, physical colony profiles, aggregate productive capacities, physical capacity projects, companies, ships, markets, cargo and save schema.
- `src/sim/seed.ts` — commodity catalogue/Base Price Units, starting bodies, physical inventories, capacities, vessels and rival companies. No colony finance or colony-funded transport offers are seeded.
- `src/sim/engine.ts` — deterministic tick advancement, six-hour production/consumption, scheduled physical reviews, colony controller execution, market matching, ship operations, physical cargo transfers and company settlement.
- `src/sim/companySettlement.ts` — company-only settlement boundary for sale income, purchase debits, inter-company trade and operating losses.
- `src/sim/markets.ts` and `src/sim/marketOrderMatching.ts` — local price quotes, supply/demand valuation, order matching and physical stock reservation/transfer.
- `src/sim/inventory.ts` — physical stock buckets, essential reserves and development/market/freight commitments.
- `src/sim/capacityProduction.ts` — aggregate productive-capacity output under technology, inputs, workforce, energy, machinery, storage and finite-resource constraints.
- `src/sim/development.ts` — potential-relative development/readiness and work-unit progression with physical machinery, robotics and labour constraints. Legacy `fundedWorkUnits` means configured physical work units, not colony money.
- `src/sim/productiveCapacityProjects.ts` — material reservation, worker-day construction, commissioning and release of physical reservations on cancellation. No money-based approval.
- `src/sim/colonies.ts` — population-group updates and physical CDL/readiness indicators. Essential-supply security and infrastructure readiness replace economic surplus and financial health.
- `src/sim/colony-ai/` — deterministic physical observation, forecasting, risk assessment, goal ranking, planning and project execution. It cannot create money, goods, labour or capacity.
- `src/sim/contracts.ts` — legacy physical transport compatibility; no new colony-funded offers or escrow settlement.
- `src/sim/persistence.ts` — schema-20 save/load and migration, removing legacy colony finance and monetary contract/project fields without converting them into company credits.
- `src/App.tsx` — simulation UI, company market/ship actions, physical colony information, legacy transport history and browser save integration.

## 3. Deterministic time

`simTick` is authoritative at 15-minute resolution. Travel, arrivals and due events resolve against integer ticks. Production, consumption, energy, extraction, inventory changes and market matching retain their configured six-hour cadence. Daily physical/population reviews and weekly strategic colony reviews remain separate scheduled jobs.

## 4. Physical inventory and conservation

Each economic location has one local physical stockpile; each ship has an independent physical cargo inventory. Goods move only through validated atomic transfer operations. Production and finite deposits are explicit sources.

Essential reserves, physical project materials, market sell orders and already accepted legacy freight may reserve stock. Reservations are metadata over existing inventory, never goods. One process cannot consume stock committed to another. Failed transfers cannot partially mutate source or destination. Storage, throughput, cargo capacity and actual travel constrain acceptance.

## 5. Local markets and company settlement

Each location has its own market. The commodity catalogue provides a configurable Base Price Unit; local prices respond to local physical supply and demand. Purchase quotes and reserve-replenishment bids use stock coverage to apply scarcity/surplus pricing rather than a universal Solar System price. There is no single universal price.

Player and AI firms share account selection and settlement paths:
- Market purchases debit the buyer only when physical transfer to the buyer's vessel completes.
- Cross-company order fills debit the buyer and credit the seller once.
- Company sales into local physical demand create seller proceeds when accepted goods enter the destination stockpile; no colony is charged. Automatic ship arrivals record each accepted sale in the market-trade ledger as well as transferring the physical goods.
- Ship acquisition, fuel acquisition and recurring company overhead destroy company credits.
- An active buy order reserves company credits but does not destroy them. A fill destroys the paid amount; cancellation/expiry only releases the reservation.
- Sell orders reserve real physical stock. Rejected orders and failed transfers have no stock or monetary side effects.
- AI buy orders can fill against another company's sell order and load that buyer's own vessel. They do not buy unowned local stock without a seller; AI purchases from local stock are selected by its route planner and dispatched only with a viable destination.
- AI route planning values destination acceptance, local purchase price, propellant and journey-time operating overhead, and the company's required margin/reserve. A route that cannot meet those conditions is left undispatched; previously acquired cargo can be assigned a route only when the manifest matches the physical hold.

## 6. Production, development and projects

Productive capacity is aggregate, not an individual-building simulation. Output is limited by installed capacity, technology, workforce/skills, energy, machinery/robotics, inputs, finite deposits, reliability, storage and throughput. The configured food/water baseline is 0.002 tonnes per person per day for each commodity, subject to balancing configuration.

Development is relative to each location's own potential and distinct from population, environmental class, body class, resource extraction and CDL. It requires physical work, machinery/robotics, infrastructure and enabling conditions.

A productive-capacity project validates a blueprint, confirms existing local materials are unreserved surplus, reserves them atomically, advances only with available worker-days, waits for supporting physical requirements, consumes reserved materials at commissioning and releases reservations on cancellation. No project can spend colony money, conjure remote materials or bypass commissioning time.

## 7. Autonomous Colony Controller

The deterministic priority order is survival and continuity, future security, then growth. Observation and forecasts are physical: population/workforce, essential stock coverage, actual production, capacities, machinery, energy, infrastructure, deposits, inbound shipments, local market conditions, development and CDL. Cash, solvency, budgets and monetary approval are not inputs.

The controller cannot invent goods, credits, population, workforce, capacity or infrastructure. A shortage is not resolved until real goods are delivered through the simulation. Growth must remain subordinate to survival/security and pass physical feasibility checks.

## 8. Cargo, passengers and legacy transport

New colony-funded freight/passenger offers are disabled because colonies do not own money. Historical in-flight records preserve physical cargo and passenger occupancy; legacy rewards and escrow are stripped and never credited to companies. New commercial cargo movement uses company-owned vessels, physical goods acquired through local markets, loading, travel and destination-market sale settlement. A company-side passenger/workforce transport model remains open.

The Contracts UI represents legacy physical transport history, not a live colony-funded commercial board.

## 9. Persistence and verification

Schema 20 strips legacy colony balances/commitments, financial CDL/controller data, project capital fields, contract rewards/escrow and colony procurement orders. It never converts colony money into company credits. It preserves company accounts, physical inventory, population, ships, cargo, passengers, productive capacity, infrastructure, deposits, surveys and valid physical project reservations. The one-time legacy facility-to-aggregate-capacity migration remains separate.

GitHub Actions run [#928](https://github.com/Rat-CK/STARWAYS/actions/runs/46683219424) passed 84/84 simulation tests, strict TypeScript checking and the Vite production build under Node.js 24; the corresponding PR run [#929](https://github.com/Rat-CK/STARWAYS/actions/runs/46683236092) also passed. Coverage includes the player Earth–Luna trade through save/reload, repeated one-year Helios deliveries, Beltline's no-loss route decision and a physical player collection of Beltline's mined stock. Beltline's autonomous export economics and fuel replenishment, real historical-save validation, browser acceptance and multi-year planetary balance scenarios remain outstanding.

Do not merge PR #12 until the remaining acceptance criteria and discrepancy register are addressed.
