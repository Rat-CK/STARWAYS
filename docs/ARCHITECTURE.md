# STARWAYS 0.5 architecture

## Guiding rule

The simulation engine is authoritative. UI actions call explicit engine operations; the interface must not invent economic outcomes or move goods between locations.

## Main modules

- `src/sim/types.ts` — shared simulation, commodity, market, deposit, facility, colony and vessel types.
- `src/sim/seed.ts` — commodity catalogue, vessel designs, Earth and Luna markets, initial facilities and asteroid feeder depots.
- `src/sim/economy.ts` — facility definitions, deposit life profiles and resource-lifespan helpers.
- `src/sim/engine.ts` — physical inventory, marginal market pricing, delivery acceptance, fleet actions, minute clock and scheduled processing.
- `src/components/SolarSystemView.tsx` — top-down orbital plotting, planetary positions, asteroid depots, ship tracks and selection.
- `src/App.tsx` — flat 2D command shell, system dossier, local markets, fleet control and industry pages.
- `src/styles.css` — flat command-interface design system.

## Time model

The clock is minute-resolved. Playback speed changes the rate at which simulation minutes pass; manual stepping can advance by 1 minute, 1 hour, 6 hours or 1–4 days.

Simulation processing remains separate from display time:
- Every six simulation hours: local production, consumption, deposit extraction, energy balance and facility condition checks.
- Every midnight: colony operating-fund review and continuity/development priorities.
- Every seven days: strategic review of deposit longevity and expansion priorities.
- Journeys, arrivals and shipyard production progress continuously at minute resolution.

The six-hour cadence is not exposed as a forced clock jump. It is an internal processing boundary.

## Markets

Each location has its own physical stock, target reserves, storage capacity and need profile. Earth remains consolidated; Luna and individual asteroid feeder depots are separate markets.

A delivery is priced by marginal tier:
1. Emergency demand.
2. Expansion demand.
3. Operational requirement.
4. Reserve replenishment.
5. Discounted surplus absorption, up to local capacity.

Any quantity beyond market capacity is refused. Accepted quantities are added to local physical inventory and paid at their tier prices. Rejected quantities remain in the arriving vessel's cargo.

## Deposits and resource life

Deposit records are attached to locations. Remaining reserve is reduced by local extraction, not by shipment or sale. Major moon deposits use 60–80 years as the baseline range and can approach 100 years under advanced technology. Asteroid sites are deliberately shorter-lived and more numerous, providing feeder supply and recurring logistical opportunities.

These are simulation balance profiles, not geological claims about specific real-world bodies.

## Physical inventory flow

1. A market purchase transfers ownership from local stock into company inventory.
2. Loading moves company inventory into a ship's manifest.
3. Goods remain aboard during transit.
4. Arrival bids goods into the destination market; only accepted quantities are transferred and paid.
5. Rejected cargo remains aboard for another destination or later sale.

## Local development

```bash
npm install
npm run dev
npm run build
```
