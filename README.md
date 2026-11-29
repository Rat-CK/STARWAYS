# STARWAYS 0.5

## 0.5.5 development baseline

The 0.5 prototype is a stepping stone, not a playable release. Work toward the bundled 0.5.5 Alpha overhaul is governed by the [STARWAYS Master Design Document](docs/MASTER_DESIGN_DOCUMENT.md). The project remains **Pre-Alpha** until the integrated simulation, economic loop, independent colonies, local markets, industry, logistics and persistence meet the document's acceptance criteria.

A continuous Solar System transport and economic simulation beginning in 2080. The player operates an independent interplanetary carrier in a developing commercial system.

## Design direction

STARWAYS is built around a simple, flat 2D command interface: clear information hierarchy, restrained colour, thin borders, compact tables and a strategic orbital plot. The interface is intended to feel like an operational tool, not a decorative dashboard.

## Simulation clock

- The displayed clock has minute resolution and remains fluid while running.
- Playback rate is adjustable from 1× to 4×.
- Manual time controls advance by one minute, one hour, six hours, or one to four days.
- Six-hour boundaries are internal economic-processing intervals, not forced date jumps.
- Daily reviews run at midnight; strategic colony reviews run every seven days.
- Ships progress continuously in minute increments and arrive only when their travel time expires.

## Economy foundations

- Earth remains one consolidated market with food, water and medicine effectively abundant at gameplay scale.
- Luna begins as a small enclosed settlement with an environmental Class II profile and CDL 1.
- Major moon deposits begin with approximately 60–80 years of baseline extraction life. Advanced extraction and recovery technology can extend useful life toward 100 years.
- Asteroid deposits are smaller, more numerous feeder opportunities, generally around 3–12 years at their baseline extraction rate.
- Deposits are local physical reserves. Extraction reduces the reserve; stock is not created by market orders.
- The commodity catalogue distinguishes raw feedstocks, refined and manufactured industrial goods, essential provisions and three luxury tiers.
- Local market pricing responds to essential reserves, operational demand, expansion needs, emergencies, stock coverage and over-supply.
- Deliveries are priced marginally. A local market may buy high-priority quantities at a premium, accept top-ups at discounts, or refuse deliveries when storage is saturated.
- Goods remain at their physical location, in company warehouses or aboard ships. They are never transferred by market abstraction.

## Fleet and logistics

- Ships have physical cargo, design compatibility, hull limits, port handling limits and departure costs.
- Manual cargo handling and repeatable round-trip orders are supported.
- Arrival transfers only accepted cargo into the destination's market stock. Refused cargo remains aboard the vessel.
- The system view is a top-down orbital plot with selectable bodies and company ships.

## Industry foundations

- Facility definitions describe dedicated power, extraction, processing, manufacturing and life-support roles.
- The starting lunar site includes a solar installation, mining, water extraction and hydroponics.
- Small asteroid feeder depots use maintained automated extraction.
- Facility condition and failure timers are local to each commissioned installation.
- Colony finance separates operating funds, committed funds and available capital. Colony maturity (CDL) is independent of environmental class.

## Current prototype scope

The 0.5 rebuild establishes the new simulation types, expanded market catalogue, resource deposit profiles, facility definitions, minute-resolution clock, six-hour economic processing, marginal delivery pricing and rebuilt flat interface. Detailed recipes, workforce contracts, complete AI-company trading, passenger transport, ship-part construction and full terraforming remain staged development areas rather than completed features.

## Local development

Requires Node.js 20 or newer.

```bash
npm install
npm run dev
npm run build
```
