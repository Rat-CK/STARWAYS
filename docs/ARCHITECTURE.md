# STARWAYS — Prototype architecture

## Guiding rule

The simulation engine is the authority. The interface reads and changes simulation state through explicit operations; it must not invent economic outcomes or move goods on its own.

## Current modules

- `src/sim/types.ts` — shared simulation data structures.
- `src/sim/seed.ts` — prototype commodity, ship-design and starting-world data.
- `src/sim/engine.ts` — transactions, cargo loading, ship purchasing, shipyard commissions, time advancement and arrivals.
- `src/App.tsx` — browser interface and player controls.
- `src/styles.css` — presentation.

## Physical inventory model

Every location has a local market inventory and a separate company-owned inventory.

1. A market purchase transfers ownership from local market stock to the company's warehouse at that same location.
2. Loading cargo transfers quantities from the company's local warehouse into a ship manifest.
3. Goods remain in the manifest while the ship is travelling.
4. Arrival transfers those goods into the destination market and settles a sale.
5. Market production and consumption change local stock over simulation time.

No operation should teleport goods between locations.

## Prototype assumptions

These numbers are deliberately provisional and exist to make the first playable loop testable:

- Simulation starts on 1 January 2080.
- At 1×, one simulation hour passes per real second.
- Small Solar Vessel: 6 t, one-tonne cargo positions, food and water compatibility, 72-hour Earth–Luna prototype journey.
- Heavy Chemical Thrust: 18 t, mixed freight compatibility, 54-hour prototype journey.
- The government shipyard begins with 12 Small Solar Vessels and 6 Heavy Chemical Thrust vessels.
- The shipyard has finite stocks of metals and machinery; commissioning deducts those physical inputs and creates a timed production order.
- Market prices respond to local market stock relative to a desired stock level.
- Arrival sells the delivered cargo into the destination market. Passenger handling, signed transport contracts and competitor carriers are not implemented yet.

These are balancing placeholders, not fixed world lore or a claim of precise orbital mechanics.

## Next simulation work

1. Add automated tests for buying, loading, capacity limits, compatibility, transit and arrival.
2. Introduce passenger manifests as people and workforce flows, not as ordinary commodities.
3. Add more granular transfer facilities between planetary surfaces and orbital infrastructure.
4. Add production recipes, factories and material conversion.
5. Add scheduled services, open transport demand and contracts.
6. Add independent competitors and manufacturer behaviour.
7. Replace prototype journey times with date- and propulsion-dependent orbital travel calculations.

## Local development

Requires Node.js 20 or newer.

```bash
npm install
npm run dev
```

Run the production build check with:

```bash
npm run build
```
