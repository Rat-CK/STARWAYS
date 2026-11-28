# STARWAYS

A continuous Solar System transportation and economic simulation beginning in 2080.

## Development

STARWAYS is a browser-based game designed to run locally. The simulation engine is kept separate from the presentation layer so that the economy, inventories, ships and journeys remain authoritative regardless of how the interface evolves.

## Current prototype scope

- Earth, Earth orbit and Luna
- Simulation clock with pause and speed controls
- Physical inventories and simple local production/consumption
- Government shipyard with limited vessel stock
- Small Solar Vessel: six 1-tonne cargo slots, compatible with light goods and passenger modules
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

Open the local URL printed by Vite.

## Project status

The repository is being initialised. Prototype values are tuning assumptions, not fixed world lore.
