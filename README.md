# STARWAYS 0.5.5 development

## Status

STARWAYS is **Pre-Alpha**. The 0.5 prototype is a preserved stepping stone; work towards the bundled 0.5.5 overhaul is governed by the [Master Design Document](docs/MASTER_DESIGN_DOCUMENT.md). The project must not be labelled Alpha until the integrated behaviour and playtest criteria in §48 are met.

A continuous Solar System transport and economic simulation beginning in 2080. The player operates an independent interplanetary carrier inside a developing, autonomous economy.

## Current implemented foundations

- A minute-resolved simulation clock with 1×–4× playback and manual time steps.
- Earth, Luna, Mars and asteroid world/market profiles, with environmental class data and finite resource deposits.
- Aggregate lunar population, six colony capability indicators, colony finances and an early facility/production simulation.
- Local physical market inventories, marginal purchase quotations and fair allocation of same-minute deliveries.
- Player ships with physical manifests, manual loading/dispatch, physical propellant tanks, local-market refuelling, basic repeatable round trips and time/material-based ship commissioning.
- Two rival commercial actors with finite accounts and basic physical-market trading.
- A working one-off freight-contract slice: colony-funded offers, escrow, physical stock reservation, pickup, ship transport, delivery, payment and expiry handling.
- Passenger and fixed-term workforce transport: aggregate people occupy berths, leave the origin, arrive physically, work at a colony for its baseline term and return aboard the assigned ship.
- Autonomous colony procurement: shortages and coverage drive funded, price-limited local buy orders; player and rival carriers can physically fulfil them, with proportional settlement for simultaneous arrivals.
- Player buy/sell limit orders with reserved cash or stock, partial fills, price priority, cancellation and expiry.
- Ordered multi-waypoint player routes that purchase cargo at each origin and return to base or finish at an explicit final stop.
- Whole-state local persistence with current-schema migration, tested JSON round-trip, legacy-save defaults and corrupt-save fallback.
- A confirmed New Game action that replaces the single autosave with a clean 2080 campaign and pauses the simulation for a controlled playtest.
- A Solar System viewer with prograde planetary motion displayed anti-clockwise, a dismissible vessel tracker and a persistent camera lock for following the selected body or vessel.
- A revised 400,000-credit starting account alongside one company vessel; the 148,000-credit Small Solar Vessel price means two additional solar vessels are within starting-capital reach before other expenditure.
- Deterministic 1-, 5- and 10-year simulation invariant checkpoints, alongside industrial, survey, passenger/workforce, market-order and procurement integration scenarios in the 61-test regression suite.
- Navigation to System, Worlds, Colonies, Markets, Economy, Companies, Contracts, Fleet, Shipyard and Industry views, including a dedicated player Company account and operations dossier.

The implemented systems are deliberately bounded. They do not yet constitute the complete game loop described by the Master Design Document.

## Interface and design direction

The command interface is flat 2D, information-first and restrained. The orbital/system view is a strategic spatial tool; markets, worlds, colonies, industry and commercial operations remain accessible through their own dossiers.

## Remaining 0.5.5 work

The major outstanding areas are a unified deterministic event scheduler with exact-boundary tests; AI resting orders and inter-company order crossing; richer procurement forecasting, substitution and interrupted-shipment handling; deeper power allocation, maintenance and industrial-chain validation; autonomous survey and replacement-supply planning; route waits and explicit waypoint action queues; wider colony crisis/recovery and rival-company strategies; browser restart/manual save validation; and richer multi-seed economic reports and balance analysis.

See the [Implementation Status](docs/IMPLEMENTATION_STATUS.md) for requirement-by-requirement progress and evidence.

## Local development

Requires Node.js 24 or newer (CI uses Node.js 24).

```bash
npm install
npm run test:sim
npm run build
npm run dev
```
