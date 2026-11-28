# STARWAYS 0.3

A continuous Solar System transportation and economic simulation beginning in 2080. Version 0.3 stabilises the live Solar System command panel and keeps planetary motion, ship traffic and economic simulation running in one persistent 2.5D environment.

## Development

STARWAYS is a browser-based game designed to run locally. The simulation engine is kept separate from the presentation layer so that the economy, inventories, ships and journeys remain authoritative regardless of how the interface evolves.

## Current prototype scope

- Earth, Earth orbit and Luna
- Fixed-perspective 2.5D Solar System panel: camera orientation and framing are stable; planets, orbital tracks, axial rotations and spacecraft continue moving with simulation time
- Clickable planets, orbital facilities and spacecraft with floating inspection panels
- Simulation clock with pause and speed controls
- Physical inventories and simple local production/consumption
- Government shipyard with limited vessel stock
- Small Solar Vessel: six 1-tonne cargo positions for light goods (food and water); three positions are reserved conceptually for a future passenger refit, but passenger manifests are not yet implemented
- Heavy Chemical Thrust vessel: heavier industrial freight capability
- Cargo configuration, loading, transit and delivery
- Basic company finances and market prices

## Core simulation rules

- Goods have physical quantities and locations.
- Purchasing goods changes ownership; it does not teleport them.
- Loading moves goods from a facility inventory into a ship manifest.
- Goods remain aboard ships during transit.
- Delivery moves cargo into the destination inventory.
- Production consumes physical inputs and creates physical outputs.
- The simulation engine is independent of the user interface.

## Local development

Install Node.js (LTS), then:

```bash
npm install
npm run dev
```

Open the local URL printed by Vite (normally http://localhost:5173). You can also download the source as a ZIP from the repository's Code → Download ZIP menu.

## Project status

Version 0.3.0 is a playable goods-transport prototype with a stable 2.5D system display. The camera is intentionally fixed: there is no pan, tilt, rotation, zoom or selection-driven camera movement. The planetary ephemeris and axial rotation continue to follow the simulation clock. Passenger manifests, formal transport contracts, competitor companies, full outer-planet coverage, N-body gravitational interactions and deeper production chains remain future work. Prototype values are tuning assumptions, not fixed world lore.
