# STARWAYS — 1.0 Pre-Alpha outlook

## Status

STARWAYS is **Pre-Alpha**. The current design outlook targets 1.0 Pre-Alpha, building on the 0.6.4 simulation foundation. The [Master Design Document](docs/MASTER_DESIGN_DOCUMENT.md) is the concise authority for the game's identity, established lore, simulation rules and forward direction. It describes intended design, not a claim that every system is implemented.

STARWAYS is a continuous-time Solar System transport and economic simulation beginning in 2080. The player operates an independent interplanetary carrier within a developing economy of autonomous colonies, markets and competing companies.

## Current implemented foundations

- Minute-resolved simulation time with accelerated playback and manual stepping.
- Earth, Luna, Mars and asteroid world/location foundations, environmental profiles and finite resource deposits.
- Aggregate colony population, capability indicators, finances and facility/production simulation.
- Independent local physical markets, fluctuating local prices and price history.
- Player and rival buy/sell orders, escrow, physical stock reservation and market matching.
- Physical ship cargo, propellant, calculated travel, arrival and docking progression.
- Freight, passenger and workforce transport, including contracts and settlement.
- Colony procurement and rival freight/trade behaviour.
- Production facilities, industrial recipes, resource extraction and maintenance/repair foundations.
- Multi-waypoint routes, ship commissioning and company operations views.
- Save/load migration, corruption handling and a confirmed New Game flow.
- Deterministic multi-year simulation checks and a 61-test regression baseline recorded for the 0.6.4 stabilisation work.

These are bounded implemented foundations, not a complete 1.0 game loop. See [Implementation Status](docs/IMPLEMENTATION_STATUS.md) for verified slices, evidence and outstanding work.

## Design direction

The 0.7 direction develops a modular Autonomous Colony Controller and a connected economy of independent local markets. Colonies should evolve beyond their founding mandates, invest and specialise within real constraints, and be capable of growth, stagnation, contraction, failure and possible re-founding. Economic autonomy is distinct from political independence.

The interface remains flat 2D, information-first and operational. STARWAYS prioritises economic causality and physical logistics over salvage, item-level durability or unnecessary micromanagement.

## Local development

Requires Node.js 24 or newer (CI uses Node.js 24).

```bash
npm install
npm run test:sim
npm run build
npm run dev
```
