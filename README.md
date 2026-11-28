# STARWAYS 0.4

A continuous Solar System transportation and economic simulation beginning in 2080.

## 0.4 direction

STARWAYS uses a restrained Aurora-style top-down plotting map: orbital tracks, small planetary markers, vessel symbols and dense labels. The map is 2D; there is no free 3D camera or textured planet renderer. Planetary positions, orbital progression, axial rotations and ship movement still follow the simulation clock.

Earth is one unified planetary market. Its orbital station network is an infrastructure perk attached to that market, not a second market called Earth Orbit. Luna remains its own market and currently has basic surface loading facilities.

## Logistics infrastructure

- Earth station network: supports cargo handling up to 24 t per vessel departure and reduces departure fuel charges to 80% of the vessel's standard cost.
- Luna surface facilities: support up to 8 t per vessel departure and charge standard departure fuel costs.
- Vessel hull capacity remains unchanged. The local facility limit may restrict how much can be loaded at a particular market.
- The former Earth Orbit inventory is consolidated into the Earth market. Existing local saves are migrated automatically, including ships and route orders that referenced Earth Orbit.

## Simulation foundations

- Physical market inventory and company-owned inventory are separate.
- Buying transfers ownership at the current market; loading moves goods into a ship manifest.
- Goods remain aboard ships during transit; arrivals transfer them to the destination market.
- Local production and consumption change inventory over simulation time.
- Prices respond to physical market stock relative to local target stock.
- The market dossier displays net daily flow and current stock coverage.
- Automated routes buy and load a configured manifest on departure and can repeat.
- Government shipyard stock is finite; commissioned ships consume physical materials and production time.

## Current prototype scope

- Earth and Luna markets, with Earth orbital logistics infrastructure represented as a market perk.
- Mercury, Venus, Earth, Luna and Mars in the live system plotting map.
- 2D orbital plotting and labelled ship positions; drag to pan, scroll to zoom, click to inspect.
- Simulation clock with pause and speed controls.
- Small Solar Vessel: 6 t nominal hull capacity, food and water compatibility.
- Heavy Chemical Thrust vessel: 18 t nominal hull capacity, mixed freight compatibility.
- Location facility limits can restrict usable cargo load per departure.
- Cargo loading, automated purchases, transit and delivery.
- Basic local production, consumption, stockpile targets and scarcity pricing.

## Local development

Requires Node.js 20 or newer.

```bash
npm install
npm run dev
```

Build check:

```bash
npm run build
```

Version 0.4 remains an early playable prototype. Passenger manifests, production recipes, workforce flows, signed transport contracts, competitor carriers, full outer-planet coverage and high-precision multi-body gravity remain future work.