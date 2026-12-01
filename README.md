# STARWAYS

**Pre-Alpha interplanetary economic and logistics simulation.**

STARWAYS models a developing Solar System economy through physical production, consumption, infrastructure, population, companies and logistics. The player operates a commercial company alongside AI competitors.

## Design and implementation records

- [Master Design Document](docs/MASTER_DESIGN_DOCUMENT.md)
- [Colony Finance Removal amendment](docs/DESIGN_AMENDMENT_COLONY_FINANCE_REMOVAL.md)
- [Implementation Status](docs/IMPLEMENTATION_STATUS.md)
- [Implementation Discrepancy Register](docs/IMPLEMENTATION_DISCREPANCIES.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Integration PR #12](https://github.com/Rat-CK/STARWAYS/pull/12), branch `feature/0.8-aggregate-productive-capacity`

The binding economic rule, agreed on 1 December 2026, is that **only commercial companies own money**. Colonies and Earth are physical economic systems: they maintain populations, workforce, inventories, productive capacity, infrastructure, deposits and local markets, but have no balances, budgets, revenue, expenditure or purchasing power. Companies own credits and settle purchases, sales and operating losses. The amendment supersedes conflicting colony-finance rules while retaining unaffected planetary, production, population, market, logistics and development architecture.

## Implemented foundations

- Deterministic 15-minute simulation clock with scheduled production/consumption and reviews.
- Location-specific physical inventories and markets, finite deposits and body/environment classifications.
- Aggregate productive capacity constrained by workforce, energy, inputs, machinery, storage and extraction.
- Population-scaled essential consumption and physical survival/security/growth assessments.
- Physical capacity projects using existing materials, workforce and commissioning time.
- Company-only settlement connected to physical market purchases, destination sales, ship/fuel acquisition and operating losses.
- Verified player Earth–Luna cargo trade with save/reload during flight and one-time destination sale settlement.
- Verified repeated seeded Helios Freight deliveries over a one-year simulation, with company-funded cargo/fuel and variable-cost recovery.
- Verified Beltline's mined stock is sold only when the player places a buy order and physically collects it; uneconomic automatic exports are not dispatched.
- Local reserve-replenishment bids respond to scarcity and the commodity Base Price Unit.
- Player and AI company accounts, local order books, company-credit reservations and sell-stock reservations.
- Physical vessel cargo, travel, fuel burn, loading/unloading and destination-market delivery.
- Schema-20 migration that removes legacy colony balances without converting them into company credits, while preserving physical state.
- Command-style UI for system, worlds, colonies, markets, companies, fleet, shipyard, industry and legacy transport history.

## Verification

GitHub Actions [run #928](https://github.com/Rat-CK/STARWAYS/actions/runs/46683219424) passed under Node.js 24: 84/84 simulation tests, strict TypeScript checking and Vite production build. The corresponding [PR run #929](https://github.com/Rat-CK/STARWAYS/actions/runs/46683236092) also passed.

This is automated regression evidence, not Alpha readiness. Repeated profitable Helios routes and Beltline's physical player-collection sale are covered; Beltline's current seed does not support a profitable autonomous export route after fuel and overhead. Multi-year Earth/Luna/Mars balancing, a sustainable asteroid fuel loop, real historical-save validation, browser acceptance and other open discrepancies remain.

## Local development

Node.js 24 or newer (CI uses Node.js 24):

```bash
npm install
npm run test:sim
npm run build
npm run dev
```

STARWAYS remains Pre-Alpha until the integrated gameplay loop and acceptance criteria in the MDD are satisfied.
