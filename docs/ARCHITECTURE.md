# STARWAYS — 0.4 architecture

## Guiding rule

The simulation engine is the authority. The interface reads and changes simulation state through explicit operations; it must not invent economic outcomes or move goods on its own.

## Main modules

- `src/sim/types.ts` — shared simulation and location logistics types.
- `src/sim/seed.ts` — commodities, vessels, initial markets and station/outpost facilities.
- `src/sim/engine.ts` — market pricing, cargo handling limits, departure fuel costs, ship transactions and time advancement.
- `src/components/SolarSystemView.tsx` — 2D top-down orbital plot, planet positions, ship tracks and selection.
- `src/App.tsx` — market, fleet, shipyard and floating location/vessel panels.
- `src/styles.css` — restrained command-interface presentation.

## Market model

Earth is one consolidated market. Its former Earth Orbit stock and local activity are merged into Earth. The orbital station network is an infrastructure perk, not a separate market or separate stock location.

Luna remains a separate market. The market interface shows local stock, ownership, prices, production, consumption, net daily flow and stock coverage.

## Logistics profiles

A location may carry a logistics profile:

- `cargoHandlingLimitT`: maximum tonnes its facilities can load onto a vessel per departure.
- `departureFuelMultiplier`: location-specific multiplier applied to the ship design's standard departure fuel cost.
- `perk`: optional named infrastructure advantage.

The starting Earth market has a station-network perk: 24 t cargo handling limit and 0.8 fuel multiplier. Luna has basic surface facilities: 8 t cargo handling limit and standard fuel costs. The vessel's nominal hull capacity is unchanged; port infrastructure may restrict the usable payload for a particular departure.

All checks are enforced in the simulation engine for manual loading, automated route manifests and departure fuel payments.

## Physical inventory model

1. Market purchase transfers ownership from local market stock to company inventory.
2. Loading transfers quantities from company inventory into the ship manifest.
3. Goods remain aboard ships during transit.
4. Arrival transfers goods into the destination market and settles the sale.
5. Production and consumption change local inventory over simulation time.

No operation should teleport goods between markets.

## Local development

```bash
npm install
npm run dev
npm run build
```
