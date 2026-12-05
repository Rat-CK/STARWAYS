# STARWAYS — Implementation Status

## Stage 11 — Repeated commercial routes and seeded competitor behaviour

**Branch:** `feature/0.8-aggregate-productive-capacity`  
**Verified code revision:** `5fed4fa39ef62388e2975090a7e6e7069e9ed24b`  
**Documentation content revision:** `dd6aafaae345d47b01f55fd382a7f79c3522e9c3`  
**Verification:** [Node.js 24 Actions run #928](https://github.com/Rat-CK/STARWAYS/actions/runs/46683219424) — 84/84 simulation tests, strict TypeScript and Vite production build passed. [PR run #929](https://github.com/Rat-CK/STARWAYS/actions/runs/46683236092) also passed.  
**Integration:** [PR #12](https://github.com/Rat-CK/STARWAYS/pull/12), open against `main` and not merged.

### Implemented and demonstrated

- AI buy orders no longer consume unowned local stock as though it had a seller. They can still match another company's sell offer through the shared inter-company order book. A local-stock freight purchase is made by the AI route planner only when it can be dispatched to a viable destination.
- The AI route planner can assign a destination to cargo already acquired through a genuine inter-company order. Dispatch validates that the manifest exactly matches the physical cargo aboard, preventing duplicate purchases or stranded cargo.
- A one-year default-seed regression proves Helios Freight completes at least two distinct remote deliveries, remains solvent, preserves its operating reserve and recovers cargo/fuel variable spend after daily overhead.
- Beltline Materials is not forced to dispatch at a loss. Under current seed prices, its 4 t asteroid handling limit, fuel costs and daily overhead, no tested feasible export route reaches its configured minimum margin. It remains active, preserves its mined raw-metal stock and leaves its vessel empty and docked rather than buying local stock into an unassigned hold.
- A separate physical market test demonstrates the intended Beltline sale: the player must have a vessel at the depot and place a buy order; one tonne of mined raw metal transfers into that vessel, the player pays once and Beltline receives the sale proceeds.
- The seeded asteroid handling limit remains 4 t. No free fuel stock, artificial destination, forced route or phantom shipment was added.
- The Luna 27 November 2081 shortage regression now explicitly models the no-carrier-supply condition by disabling carriers for that scenario. It does not claim Luna must collapse while a viable carrier is actively delivering essentials.

### What this proves — and what it does not

The AI no longer self-loads undirected local stock. One seeded carrier completes repeated profitable remote journeys; the second seeded company conserves its physical output and offers it for player collection because its current automatic export candidates do not meet the configured margin. This is explainable commercial behaviour, not proof that both firms can sustain long-haul routes in every seeded market.

### Remaining acceptance work

1. Revisit Beltline's intended role and commercial balance if it is meant to operate as an autonomous long-haul exporter. Its current default market opportunities do not cover fuel and operating overhead; do not lower costs or create fuel supply without a documented design decision.
2. Test player-supplied fuel and other physical inputs at asteroid depots, including whether a carrier can repeat journeys without free or remote refuelling.
3. Run multi-year seeded Earth, Luna and Mars scenarios and inspect population, essential stocks, production, finite deposits, CDL, infrastructure and company accounts.
4. Expand price-response acceptance across commodities and locations; confirm Base Price Units and local market curves remain editable.
5. Complete browser acceptance for repeated player routes, paid fuel management, save/reload and continued simulation.
6. Validate a real pre-schema-20 campaign save and design a company-side passenger/workforce transport model.

**Release gate:** PR #12 remains unmerged. Sustained commercial balance, browser play and historical-save acceptance are still open.

---

## Stage 10 — End-to-end commercial trade verification

**Branch:** `feature/0.8-aggregate-productive-capacity`  
**Verified code revision:** `61e8199fd64ee58688ae6533caf90ba37ca8d081`  
**Documentation revision:** `b26f0b9466405b5974230e8628195de24fc7961d`  
**Integration:** [PR #12](https://github.com/Rat-CK/STARWAYS/pull/12), open against `main`  
**Save schema:** 20

### Implemented and demonstrated

- The player company can buy real local stock, load it directly into a vessel, travel, sell accepted cargo into destination-market demand and receive sale proceeds after physical delivery.
- The player trade journey is covered by an end-to-end regression that saves/reloads with cargo in transit, verifies the ship and cargo survive, checks destination stock receives the same physical quantity, and confirms the sale settles exactly once.
- Accepted automatic-arrival sales now create a `MarketTrade` ledger record as well as transferring goods and crediting the company. This closes a reporting gap found by the end-to-end test.
- Reserve-replenishment bids use the local stock-coverage price curve instead of a fixed below-base-price multiplier. Scarce markets pay more; well-supplied markets pay less. A controlled test verifies scarcity tiers and Base Price Unit scaling.
- A seeded AI acceptance scenario demonstrates Helios Freight selecting a profitable Earth-to-Luna food route from physical stock/demand, purchasing cargo and fuel with its own credits, loading its own vessel, travelling, selling accepted cargo at Luna and receiving proceeds only after arrival.
- The same company settlement and physical market/travel functions are used by the player and AI. The AI test does not assign a route, inject cargo or grant a trade subsidy.

### Verification

GitHub Actions [run #892](https://github.com/Rat-CK/STARWAYS/actions/runs/46648908894) completed successfully on the verified code revision under Node.js 24:

- **82/82 simulation tests** passed.
- Strict TypeScript checking passed.
- Vite production build passed.

The preceding failures on run #886 were useful test findings: arrival proceeds were credited but the destination sale was missing from `marketTrades`. The arrival settlement now records the accepted physical sale, and the end-to-end player test passes on the subsequent green run.

### What this proves — and what it does not

The first player and seeded-AI commercial journeys now complete under company-only money rules. This is not proof of balanced long-running trade, sustained AI competition or a complete autonomous economy. The AI acceptance currently proves one seeded profitable route for Helios Freight under controlled scenario conditions.

### Remaining acceptance work

1. Run multi-year seeded Earth, Luna and Mars economic scenarios and inspect stock, consumption, capacity, deposits, population, CDL and company accounts.
2. Test repeated AI trade cycles, return journeys, route starvation, rejected deliveries, changing local prices, operating reserves and company failure/recovery across both seeded competitors.
3. Expand price-response acceptance across commodities and locations. Confirm the catalogue's Base Price Units and local market curves remain editable and produce explainable outcomes.
4. Complete browser acceptance for the full player loop, including repeated routes, fuel management, save/reload and continued simulation.
5. Validate a real pre-schema-20 campaign save in addition to synthetic migration fixtures.
6. Design a company-side passenger/workforce transport model without introducing colony money.
7. Resolve automatic paid refuelling, Luna metal-efficiency reporting and the other player-observed discrepancies in the permanent register.

**Release gate:** PR #12 remains unmerged. Do not merge until the remaining integration, balance and browser acceptance criteria are demonstrated.

---

## Stage 9 — Company-only monetary economy migration (previous stage)

**Branch:** `feature/0.8-aggregate-productive-capacity`  
**Latest code revision:** `9a5ece60a097e0e13e85813878870fe7ccae311c` (finance migration)  
**Documentation revision verified:** `34465d29bd0dac9bd764b8b64cb42474d71c79ac`  
**Integration:** [PR #12](https://github.com/Rat-CK/STARWAYS/pull/12), open against `main`  
**Current state:** First integrated migration slice implemented; wider economic and browser acceptance remains open. Do not merge on this CI result alone.

### Binding economic boundary

Only commercial companies own money. The player and AI competitors have company credit accounts. Colonies and Earth locations are physical economic systems: they have no balances, bank accounts, revenue, expenditure, cash flow, solvency, budgets, purchasing power, monetary reserves or financial approval. This is governed by `docs/DESIGN_AMENDMENT_COLONY_FINANCE_REMOVAL.md`. The original Workbook remains authoritative for every unaffected physical, population, production, infrastructure, market, logistics and development rule.

### Implemented in the current branch

- Company-only settlement is wired into physical purchase fills, completed sales, ship/fuel acquisition and recurring company operating losses. Inter-company fills debit the buyer and credit the seller once.
- Buy-order credits are reservations, not premature debits. A completed physical fill destroys the paid amount; cancellation/expiry releases only the remaining reservation.
- Colony balances, cash observations, finance-dependent controller rules, monetary CDL indicators, colony-funded procurement, financial capacity-project approval and colony-funded freight/passenger offer generation have been removed from live simulation.
- CDL uses physical indicators including essential-supply security and infrastructure readiness. Population decline is not triggered by an exhausted colony balance.
- Productive-capacity projects reserve existing local materials, progress with available workforce, consume materials at commissioning and release reservations on cancellation.
- New colony-funded cargo/passenger offers are not generated. Legacy in-flight transport records retain physical cargo/passenger state; old rewards/escrow are discarded. A company-side passenger/workforce business model is not yet implemented.
- Save schema 20 removes legacy colony balances/commitments and contract/project monetary fields without converting them to company credits. It preserves physical stocks, populations, capacities, infrastructure, deposits, companies, ships, cargo and passenger state.
- Colony finance/procurement/payment UI has been removed or changed to physical/legacy transport information.

### Verification

GitHub Actions [run #881](https://github.com/Rat-CK/STARWAYS/actions/runs/46549085248) verified the code revision under Node.js 24: **79/79 simulation tests**, strict TypeScript and Vite production build passed. The subsequent documentation-head runs [#882](https://github.com/Rat-CK/STARWAYS/actions/runs/46550073130) and [#883](https://github.com/Rat-CK/STARWAYS/actions/runs/46550079730) also passed both the simulation regression step and TypeScript/production build step.

This is an automated regression result, not full integrated acceptance. Legacy colony-funded procurement/reward tests were retired and replaced by physical project/controller/migration coverage; the 79-test suite is not directly comparable to the old pre-amendment 113-test suite.

### Remaining acceptance work

1. Verify configurable Base Price Units and local supply/demand pricing with explicit integrated scenarios.
2. Verify player/AI parity end-to-end across local purchases, destination sales, fuel and operating losses; improve visible AI commercial activity without privileged stock, credits or logistics.
3. Run seeded multi-year Earth, Luna and Mars scenarios after finance removal and inspect physical conservation, essential consumption, production and colony growth/decline.
4. Design and implement company-side passenger/workforce transport before restoring new passenger offers. Never reintroduce colony money.
5. Complete browser acceptance for new campaign, markets, physical loading, travel, delivery/sale, save/reload and continued simulation.
6. Validate a real pre-migration campaign save as well as synthetic schema-20 fixtures.
7. Resolve the player-observed discrepancies listed in the permanent register.

**Release gate:** PR #12 remains unmerged. The green CI run is necessary but not sufficient.

---


## Historical implementation log (pre-1 December 2026 finance amendment)

The stage records below are retained for traceability. Any earlier statements about colony balances, funded procurement, financial-health CDL indicators, colony-funded projects, escrow payments or schema 19 are historical and superseded by Stage 9 and the finance-removal amendment; they do not describe current runtime behaviour.

## Historical Stage 8 — Pre-amendment verification snapshot (superseded)

**Branch:** `feature/0.8-aggregate-productive-capacity`  
**Current head:** `0395ac63bb840092bc4289013a5212d3ff8585b0`  
**Status:** Integrated simulation and build gates pass. This is not yet a complete manual/browser acceptance sign-off.

### Verified on the current branch head

GitHub Actions run **#847** on the code head completed successfully under Node.js 24. Documentation-only reconciliation is being rechecked by run **#853**:
- **113/113** simulation tests passed; 0 failed, skipped or cancelled.
- Strict TypeScript check passed.
- Vite production build passed.

The integrated regression coverage includes:
- Legacy facility-only save conversion, one-time recovery of reserved unfinished-batch inputs, and aggregate capacity save/load.
- Aggregate production constrained by workforce, energy, inputs, storage and finite deposit extraction allowances.
- Population-scaled essential demand and the 27 November 2081 Luna food/water shortage with declining population.
- Shared physical stock and independent development, market and freight reservations.
- Local market settlement and player-directed physical freight; no automatic shipment or remote stock access from colony projects.
- Colony observation, forecasting, strict Survival → Future Security → Growth ranking, procurement escrow and approved project execution.
- Capacity project funding, local material reservation, worker-day construction, commissioning and survival-priority blocking.
- CDL policy injection and non-circular administration/research scoring.
- SimTick determinism, legacy deadline migration and long-duration physical economy invariants.

### Final acceptance items

1. **Browser smoke test — outstanding.** Open a fresh campaign and verify world selection, colony inspection, capability/project displays, market interaction, player-directed freight and passenger movement, save/reload, and continued simulation after reload. Automated CI does not prove these UI flows.
2. **Historical save fixture — outstanding.** When a pre-migration local campaign is available, test it as a compatibility/migration fixture, especially an active project and cargo in transit if present. This is separate from validating new-economy behaviour.
3. **Economic balance review — outstanding by design.** Review provisional CDL/procurement policy values and workbook OPEN parameters through controlled fresh-world scenarios. Do not change values merely to make tests pass.
4. **Automatic investment candidate generation — intentionally gated.** The controller executes explicitly authored/approved project blueprints. It must not invent capability recipes, material requirements, support infrastructure, delivery costs, labour, operating costs, payback or risk. Enable general candidate generation only when those inputs are defined in editable capability/project data.

### Release decision

The implementation and automated verification are ready for the final manual acceptance pass. Do not describe browser testing or real historical-save testing as complete until actually performed. Do not block fresh-world economy testing on the availability of an old save.

---

## Stage 7 — Persistence and legacy cleanup

**Status:** Schema-19 migration and retirement of facility-based runtime behaviour are implemented. The current runtime uses aggregate productive capacities and capacity projects.

Implemented:
- Schema 19 persists aggregate productive capacities, capacity projects, settlement development assets, colony-controller review state and body-archetype generator configuration version. Historic saves without a known generator version retain `null`.
- Legacy facility-only saves are converted once through the migration adapter. Facility identities, condition and active batch state do not enter the current simulation.
- Inputs reserved by an unfinished legacy production batch are restored to the physical location stockpile exactly once. No incomplete output is fabricated.
- New campaigns convert authored starting installations into aggregate capacity records before simulation begins.
- The active engine does not execute facility production, facility power, repair or maintenance. Colony and industry views display aggregate capabilities and projects.
- Legacy facility definitions and records remain isolated at the persistence migration boundary solely to read older campaigns. Cargo-handling limits are separate location logistics data.

Remaining:
- Remove the compatibility decoder only when the project formally drops support for pre-schema-19 campaigns. Until then, migration-only legacy definitions are not live gameplay systems.
- Validate a real historical campaign when one is supplied; synthetic migration tests are not a substitute for a real-world fixture.

## Stage 6 — Autonomous Colony Controller rebuild

**Branch:** `feature/0.8-aggregate-productive-capacity`  
**Status:** Observation, diagnosis, strict goal priority, weekly persistence, daily procurement and execution of approved aggregate-capacity projects are integrated. The agreed controller priority now also governs expansion demand. Automatic creation of new capacity blueprints remains gated on the workbook's genuinely OPEN capability-specific recipes, support requirements and numerical project inputs; the controller does not fabricate them.

Implemented:
- The observer reads population groups, workforce, essential stocks and coverage, inbound shipments, aggregate productive capacities, energy, deposits, local prices, colony finances, development assets and active projects.
- Assessment and goal evaluation diagnose supply, capacity, workforce, energy, finance and finite-resource risks. Survival → future security → growth is a strict priority order; scores only rank goals within a priority.
- Weekly review persists status, highest priority, primary goal, explanations and proposed plans. Unchanged reviews do not flood the activity log.
- Existing daily procurement creates escrow-funded colony buy orders within storage and operating-cash limits. Physical delivery still requires a real carrier and market settlement; the controller does not teleport goods.
- A pre-authored colony-funded capacity project is automatically considered only when it addresses the current highest-priority capacity-continuity goal or the colony has reached growth readiness. The controller fully funds it from Available Capital, reserves all required local unreserved materials, advances construction using workforce not already required by installed capacities, and commissions it through the shared project functions.
- Fully funded projects wait safely for local physical materials; already committed projects resume when materials become available. Player-funded planning proposals are never funded from colony capital.
- Survival and future-security goals block new growth investment. Project transitions are recorded in the activity log.
- Growth-related market demand is not inferred from CDL or an arbitrary capital threshold; it is enabled only after the controller's current strategic review ranks growth highest.
- Procurement strategy inputs are isolated in `src/sim/colony-ai/configuration/procurement-policy.ts` and remain explicitly provisional.
- No direct inter-location transfer, free stock, invented funds or unpriced capacity blueprint is introduced.

Remaining:
- The workbook agrees that investment options must estimate capital, material, delivery, operating, workforce, infrastructure, payback and risk. It does not yet provide the capability-specific recipes, support requirements or numerical parameters needed to calculate every candidate. Implement the selector against editable capability/project data; do not invent missing data. The execution lifecycle is complete for explicitly authored/approved project blueprints.
- Real historical campaign fixtures and browser inspection remain part of Stage 8 acceptance.

**Verification:** 113/113 simulation tests, strict TypeScript and Vite production build passed in Node.js 24 GitHub Actions PR run #842 on commit `f3132918353d2a2172f15be5b23427b30103ef19`. Browser inspection remains outstanding.

## Stage 5 — Colony Development Level rebuild

**Branch:** `feature/0.8-aggregate-productive-capacity`  
**Status:** Six-indicator CDL evaluation uses aggregate capabilities and scale-relative civic capacity; a circular administration/research score has been removed. Provisional indicator weights, project-execution scores and progression gates now live in an injectable editable policy (`src/sim/colony-ai/configuration/cdl-policy.ts`), separate from calculation logic.

Implemented:
- Preserved the six separate minimum-gate indicators and next-level eligibility requirements.
- Removed universal absolute-population progression thresholds. Population/civic capability is assessed against local housing, life-support and service capacity.
- Production reliability uses aggregate rated/effective output and location energy coverage; staffing demand uses productive-capacity workforce requirements.
- Research presence comes from the configured research capability. Essential-stock resilience and finite-deposit longevity remain separate indicators.
- Administration/research now uses observable founding-grant status, recorded capacity-project execution and research capability, not the current CDL value. Raising CDL alone cannot improve the indicator used to qualify for the next level.
- Added a regression assertion for the non-circular administration/research score.

Remaining:
- Numeric CDL thresholds and class-specific development potential remain OPEN in Workbook v1.0; the existing starting values are isolated in `src/sim/colony-ai/configuration/cdl-policy.ts` and remain provisional.
- Robotics scope, lifecycle, modifiers and funded settlement-development progression remain subject to the workbook's OPEN decisions and integrated verification.

**Verification:** Non-circular CDL indicator regression, 106-test simulation suite, strict TypeScript and production build passed in GitHub Actions run #788 on commit `54277d`. Threshold balancing remains open.

## Stage 4 — Market and logistics integration

**Branch:** `feature/0.8-aggregate-productive-capacity`  
**Status:** Aggregate production, physical stock reservations, local markets and existing freight workflows verified together under Node.js 24.

Implemented and verified:
- Aggregate output is added to the same physical location inventory used by the existing price, procurement and market-order systems. No parallel market stock is maintained.
- New output can be listed for local sale. The unfilled sell quantity is marked as `marketReservedT`; physical tonnes remain in inventory until the existing market matching workflow executes.
- Industrial process inputs are consumed only from unreserved surplus. Regression coverage confirms project-committed, market-reserved and freight-reserved tonnes remain unavailable to refining.
- The earlier Stage 2 reservation fix preserves all three independent allocation buckets for the same commodity.
- Location-specific physical inventories and planetary markets remain separate. Capacity production does not inspect remote stocks, dispatch freight or teleport goods; existing ship/cargo contracts and unloading remain responsible for inter-location movement.

**Verification:** GitHub Actions run #706 at commit `7d27a9f2e316d002278e619f10f1282c023f6afc` passed all 110/110 simulation tests, TypeScript type-check and Vite production build under Node.js 24.

Remaining:
- Continue the colony progression rebuild using aggregate capacity and location-level development data in Stage 5.
- Keep procurement and freight decisions within the colony controller (Stage 6); no new hard-coded transport route is introduced here.
- Long-duration inter-location trade balance and stock flow are part of Stage 8 integrated verification.

## Stage 3 — Production and population-driven demand

**Branch:** `feature/0.8-aggregate-productive-capacity`  
**Status:** Aggregate production engine connected to the six-hour simulation cadence and verified under Node.js 24.

Implemented:
- New aggregate production execution for any location carrying a productive-capacity catalogue. Stage 7 converts older facility-only saves before runtime; there is no active facility-production fallback.
- Deterministic priority order across water, agriculture, medicine, extraction, refining, manufacturing and research capability records, with stable capacity-ID tie-breaks.
- Shared contract/rotational workforce and energy budget; workers are committed only when a capacity actually produces output.
- Six-hour production constrained by capacity maturation, unreserved inputs, energy, output storage and discovered finite deposits. Extraction is bounded by each deposit's remaining reserve and annual extraction rate.
- Industrial process inputs consume only unreserved local surplus. Market, freight and development allocations remain physical reservation metadata; no automatic transport is introduced.
- Population demand scales from explicit per-person rates. Earth retains its authored starting demand baseline; Luna food and water use the agreed 0.002 t/person/day rate, while medicine remains at its separately configured provisional rate. Other commodity rates remain static until configured.
- Luna solar generation is represented in the location energy profile, not executed from a facility instance.
- Added aggregate production, extraction, workforce, input-reservation, energy and population-demand regression tests.
- Added the 696-day Luna acceptance test: at 27 November 2081, food and water are both below seven days of current essential demand and population has declined.

**Verification:** GitHub Actions run #690 at commit `07b9e89a9ae960b09e89d1fce9f892fd7975d5e4` passed all 108/108 simulation tests, TypeScript type-check and Vite production build under Node.js 24.

Remaining:
- Add explicit technology and infrastructure requirement parameters when their configuration is agreed and the relevant location research/infrastructure model is rebuilt.
- Extend the aggregate engine to non-commodity research output when the workbook defines its units and conversion.
- Pre-migration save conversion and facility-runtime retirement are implemented in Stage 7; real historic campaign fixtures remain part of integrated verification.
- Market/logistics integration is implemented in Stage 4; long-duration trade balance remains subject to further scenario review.

## Stage 2 — Productive capacities

**Branch:** `feature/0.8-aggregate-productive-capacity`  
**Status:** Aggregate capacity investment and seed compatibility foundation implemented and verified under Node.js 24; seed and runtime now use aggregate capacities, with legacy data retained only at the save-migration boundary.

Implemented:
- Added aggregate investment-project state and lifecycle without per-building identities: planning, partial/full funding, local materials-ready, construction, ready-to-commission, commissioned and cancelled.
- Projects explicitly state capital, required physical commodities, workforce-day construction requirement and target capacity. The capacity blueprint carries rated/effective outputs, inputs, energy, workforce and capability.
- Funding deducts real credits from either the player account or colony available capital; partial funding cannot unlock materials or construction.
- Project materials are preflighted and reserved atomically from the destination's local unreserved stock. No freight, remote inventory access or automatic shipment is performed.
- Construction advances only through supplied worker-days. Commissioning consumes reserved materials and installs an aggregate capacity with its actual commissioning tick, installed material mass and committed capital value.
- Cancellation releases material allocations and refunds committed funding.
- Seed creation converts the seven authored Luna installations into aggregate capacity records. Stage 7 subsequently discards facility instances before runtime; the six-hour engine now executes aggregate capabilities only.
- Fixed development reservation updates so they preserve any simultaneous market and freight reservations in the same stock account.

**Verification:** GitHub Actions run #657 at commit `85fc273b8f4bb7956055e3c721328d1486bd2e15` passed all 104/104 simulation tests, TypeScript type-check and Vite production build under Node.js 24.

Remaining:
- Production, extraction and energy/workforce/input/storage constraints were moved to the aggregate engine in Stage 3.
- Populate class-specific capacity potential and investment cost/rates only when workbook OPEN parameters are agreed.
- Development progression and machinery/robotics installation remain separate funded-work foundations; no implicit progress is added.
- Stage 7 persists capacity/project/development/controller state and converts legacy facilities once.

## Stage 1 — Development model

**Branch:** `feature/0.8-aggregate-productive-capacity`  
**Status:** Core development model implemented and verified under Node.js 24. Numerical class values remain intentionally OPEN; capacity-project funding and construction are represented in Stage 2, while settlement-level percentage progression remains a separate OPEN policy.

Implemented:
- Added separate location-level development state and class-specific, data-driven development parameters. No class values are populated while the workbook's machinery, population/service, infrastructure and scale parameters remain OPEN.
- Added absolute potential scale distinct from realised development percentage; verified that a fully developed asteroid and planet can have different absolute potential.
- Added separate readiness factors for machinery, population, services, workforce, infrastructure, environmental support, technology and logistics. The weakest factor is exposed as a diagnostic, not imposed as a final aggregation policy.
- Development progression accepts only already-funded project work and an explicit constraint factor; elapsed time alone cannot advance development. The policy factor remains explicit while the workbook aggregation decision is OPEN.
- Machinery installation consumes development-committed physical stock into an installed-machinery asset, bounded by stock, workforce-days and the class requirement.
- Robotics is tracked separately and installation requires already-delivered units, workforce-days and a configured maximum. Robotics output effects and replacement lifecycle remain OPEN.
- Location-level readiness reads the actual population and weakest configured housing/life-support/services capacity, while available workforce is supplied explicitly.

Remaining:
- Populate class-specific development requirements only after balancing the workbook's OPEN values.
- Connect already-funded development work to the investment-project execution path introduced in Stage 2 and the scheduled economic processing; project funding and material reservation are now represented, while development-percentage allocation remains a separate workbook-open policy.
- Populate class-level parameters only after numerical balance decisions are agreed; the current OPEN values are not guessed.
- Complete robotics production/delivery, modifiers and replacement/maintenance policy as the capacity/production model is completed.
- Add player inspection/command surfaces; persistence migration is Stage 7.

**Verification:** GitHub Actions run #629 at commit `9a09fcaebb5a328edac53c2309b0475d17409a9c` passed all 100/100 simulation tests, TypeScript type-check and Vite production build under Node.js 24.

## Stage 0 — Data foundations and celestial-body archetypes

**Branch:** `feature/0.8-aggregate-productive-capacity`  
**Status:** Archetype configuration, deterministic family/class selection and compatibility validation implemented and verified under Node.js 24. Full physical world generation remains incomplete.

Implemented:
- Added reusable data definitions for Asteroid, Moon, Planetoid, Planet, Gas Giant and Asteroid Ring, retaining the workbook's proposed class bands without collapsing the distinct Planet and Planetoid labels.
- Added allowed physical types, celestial kinds, parent kinds, environmental classes and productive-capability eligibility to each archetype.
- Added deterministic seeded family/class-band/class selection and generator configuration version 1. The selector deliberately does not invent physical ranges, resources, or orbit values whose parameters remain OPEN in Workbook v1.0.
- Assigned Earth to Planetoid X and Mars to Planetoid VIII. Luna is a Moon and the four authored asteroid prospects are Asteroids; their numeric body classes remain unassigned where the scenario data does not settle them.
- Added world-profile and celestial-catalogue validation for family/type, body class, environmental class, celestial kind and parent-kind compatibility.
- Preserved legacy saves by inferring missing archetype IDs from their existing physical type. Campaign generator-version persistence was subsequently added in Stage 7; historic saves without a known version remain explicitly unknown.

Remaining:
- Configure physical/development/machinery/population/resource parameter ranges and meaningful generation weights after the workbook's OPEN decisions are resolved.
- Generate complete physical body instances and scenario overrides from those definitions.
- Complete physical body-profile generation and scenario overrides after the workbook's OPEN physical parameter ranges and generation weights are agreed.
- **Verification:** GitHub Actions run #611 at commit `319b02c505d64c42253eaacc96a971674e7a1cc0` passed all 94/94 simulation tests, TypeScript type-check and Vite production build under Node.js 24.

## 0.8 — Aggregate productive-capacity migration (historical foundation; superseded by Stages 1–8)

**Branch:** `feature/0.8-aggregate-productive-capacity`  
**Status:** The original aggregate-capacity domain and conversion adapter have since been integrated into seed generation, six-hour production, save migration, colony review and the interface.

- Added an aggregate `ProductiveCapacity` domain record with rated/effective outputs, input rates, energy demand, workforce requirement, commissioning tick and capability family.
- Added the one-time adapter from authored/legacy installations to capability-level output. It excludes power generation and construction assets from production capacity and keeps water extraction distinct from mineral extraction.
- Subsequent stages replaced facility production, repair and per-facility power/maintenance execution with aggregate capability processing.
- Current campaign saves use schema 19. Older facility-only saves are converted once, and unfinished legacy batch inputs are restored to physical stock without inventing partial output.
- The active engine and colony interface no longer depend on facility instances. The empty compatibility property remains only for the migration window.

> **Historical implementation log:** Sections below this marker record earlier branch snapshots and are retained for traceability. They are not the current implementation status. For the current aggregate-capacity architecture, persistence schema, verification and outstanding acceptance items, use Stages 0–8 above and `docs/ARCHITECTURE.md`.

## 0.7.6 — Authoritative SimTick migration (in progress)

**Implementation branch:** `feature/0.7.6-authoritative-sim-ticks`
**Base:** PR #10 head `0eb40ab` (0.7.5 clock stabilisation; not merged).

Initial implementation slice:
- Added central 15-minute tick conversion utilities in `src/sim/time.ts`.
- Added integer `GameState.simTick`; new campaigns initialise at tick zero.
- Engine advancement increments SimTick and derives `simHours` for existing physical/economic calculations and player-facing calendar display.
- Survey completion and facility repair completion now store integer due ticks and are resolved exclusively against `simTick`; legacy hour timestamps are retained for compatibility/display and backfilled on load.
- Added safe-integer validation and checked tick addition in `sim/time.ts`; clock advancement and scheduled deadlines reject unsafe values rather than silently losing integer precision.
- Market-order and colony-procurement expiries now use integer due ticks, including player and AI market-order creation. Legacy hour-based expiries are backfilled during save migration.
- Cargo pickup/delivery deadlines and passenger/workforce departure/arrival deadlines now use integer due ticks. Workforce employment terms also resolve against an integer end tick; legacy contract deadlines are backfilled on load.
- Ship journeys now carry an integer arrival tick; physical trajectory and fuel calculations continue in elapsed hours, while arrival is resolved on its due tick. Legacy in-flight saves backfill the remaining arrival deadline.
- Shipyard production orders now carry integer completion ticks rather than resolving from repeated floating-point hour countdowns. Legacy production orders are migrated from remaining hours.
- Daily and weekly reviews run on exact 96- and 672-tick boundaries. People-offer cooldowns and 30-day employment terms use 2,880-tick month intervals; strategic review and workforce return retries use weekly/daily tick intervals. Cargo deadlines resolve on their exact due tick, with a cached next-deadline tick to avoid rescanning contract history every tick. People-contract and procurement deadlines are generated on whole-day boundaries and resolve on those exact daily ticks.
- Save schema is now 17.
- Legacy saves without SimTick retain their stored game-hour value and resume from the corresponding completed tick, advancing to the next quarter-hour boundary on the next tick.
- Added 8× and 16× playback controls; speed remains a UI cadence setting and the engine still processes each tick.
- Physical stock transfers preserve six-decimal account balances while transaction quantities retain the three-decimal cargo/market rule. This prevents existing fractional inventory from being rounded away during freight and other transfers.
- The 15-minute SimTick remains the authoritative clock and resolves due events and physical travel each tick. Production, consumption, extraction, power, stock updates and market-order matching retain the mainline six-hour economic schedule (00:00, 06:00, 12:00 and 18:00); daily and weekly reviews remain separately scheduled.

**Verification history:** GitHub Actions run #588 at commit `fdd6dbe6bc403490111c14b473d8e3cadfbe225c` passed all 88/88 simulation tests, TypeScript type-check and Vite production build under Node.js 24.22.3 (npm 11.19.1). Coverage includes the six-hour economic cadence, schema-18 migration of legacy stock accounts and active reservations, single-stockpile market/freight settlement, AI/player order matching, independent ship cargo and long-run physical invariants. Manual browser smoke testing remains outstanding before merge.

**Remaining:** remove legacy hour-based compatibility fields only after save compatibility coverage proves they are no longer needed. Physical journey, production-rate, facility-age and historical timestamps intentionally remain in physical/display units. Browser testing remains outstanding; automated CI does not verify the integrated browser flows.

## 0.6.4 stabilisation audit — 29 November 2026

The initial branch CI run completed the type-check and production build under Node.js 24, with 55/61 simulation tests passing. The six failing tests were traced before changes were made.

### Audit findings and corrective work

- **AI market-order scheduling:** AI buy orders were published after the same review had already dispatched autonomous vessels. Freight and colony-procurement dispatch now retain priority. Before speculative AI trade dispatch, a compatible docked vessel is held for a price-compatible player sell order; local buy-order publication/matching then runs after higher-priority dispatch decisions.
- **Physical market collection tests:** buy-order fills load the collecting vessel directly; they do not credit the legacy location company-inventory field. Tests now assert vessel cargo and ensure cancellation refunds only the unfilled escrow.
- **Refinery travel accounting:** the refinery integration assertion now calculates expected metal consumption over the complete simulated timeline, including both travel legs and processing, rather than assuming only sixteen days elapsed.
- **Repeat-route reserve fixture:** the Luna fixture now sets both the daily water-use field and the colony per-person consumption input to zero, preventing the daily review from restoring consumption during the journey.
- **Freight reserve fixture:** the vessel is returned to Earth before the test checks an Earth-origin contract, so the assertion reaches the intended surplus-stock guard.

### Verification state

The corrections are committed to the 0.6.4 iteration branch. GitHub Actions run #465 at commit `c903c94ed5e46dee7021d6785dab098f690bd8c8` passed all 61/61 simulation tests, TypeScript type-check and Vite production build under Node.js 24. This includes the market-order price-priority, expiry and escrow-refund assertions. Automated CI is green; browser playtesting remains outstanding. A confirmed New Game control now replaces the single local autosave with a clean 2080 seed, resets campaign-facing interface selections and pauses the simulation for controlled playtesting. The branch remains pre-merge; no changes are made to main.

# STARWAYS 0.6.4 — Implementation Status

**Snapshot:** 29 November 2026  
**Application package version:** `0.5.3`  
**Working branch:** `rebuild/0.6.4-universal-travel-propulsion`  
**Design authority:** [Master Design Document v1.0](MASTER_DESIGN_DOCUMENT.md)  
**Current state:** Pre-Alpha — the §48 Alpha quality gate is not met.

**Latest inherited verification:** GitHub Actions run #359 passed on the 0.6.2 code at commit `991ad1cf07514e950a39e94630a821dcb0e3a441`: 55/55 simulation tests, TypeScript type-check and Vite production build. The 0.6.3 interface and 0.6.4 travel changes require fresh branch verification.

This is the implementation checklist required by §50 of the Master Design Document. Status describes verified behaviour, not the presence of a type, data field or screen. “Implemented slice” is deliberately bounded to the behaviour listed; it does not mean the whole requirement or Alpha scope is complete.

## 0.6.4 — Universal Travel & Propulsion Mechanics

**Implementation branch:** `rebuild/0.6.4-universal-travel-propulsion`  
**Status:** Implementation and automated branch verification passed; in-browser playtesting pending.

Implemented slice:
- A shared analytical orbital ephemeris provides deterministic AU positions for Mercury, Venus, Earth, Luna, Mars and authored belt prospects at arbitrary simulation timestamps. The solar-system map and voyage calculations use the same body/location position source.
- A central travel calculator iterates journey duration against future origin and destination positions. Each dispatched leg stores its own mass, distance, estimated arrival, predicted interception position, acceleration/braking/coasting/approach/docking durations and planned propellant.
- The four locked propulsion families are Solar, Chemical, Nuclear and Ion. Solar is the family; `solarSail` is an explicit ship-design capability, so sail orientation and the conventional-propellant exemption apply only to actual sail vessels. Chemical uses high-thrust acceleration/braking and physical tank consumption. Nuclear has a first-class nuclear-thermal freighter design with its own thrust, velocity, propellant and tank profile. Ion retains its low-thrust continuous acceleration/braking model and propellant requirement.
- Journey progression is authoritative in the minute tick. It records phase, elapsed/remaining time, speed, map position and propellant consumed; delivery, arrival and docking settlement happens only after the planned lifecycle completes.
- Manual dispatch, automated route previews, independent return legs, workforce returns, rival freight contracts, rival trade profitability and contract deadlines now reference calculated travel. Cargo and passenger mass contribute to the calculation.
- The Company Fleet and System Map displays use the stored journey plan and current simulation telemetry rather than a separate UI timer.
- Save schema version 14 preserves new journey plans and migrates 0.6.3 vessels already in transit without charging the legacy departure fuel cost twice.

**Verification required before marking this iteration complete:** run the full simulation suite, strict TypeScript check and production build on this branch; then exercise actual manual dispatch, route repetition, orbital interception, arrival/docking and save/reload in the browser. The new regression cases have been authored but are not yet recorded as passing.

Known model boundaries:
- Orbits are deterministic analytical approximations suitable for the current simulation scale; this is not an n-body gravity solver.
- Transfer motion is a simplified acceleration/coast/braking model. Gravity assists, atmospheric entry and detailed spacecraft engineering remain out of scope.
- Course corrections are not yet simulated as independent manoeuvre events; ideal planned transfer trajectories are used.

## 0.6.3 — World, Colony & Market Interface

Implemented slice:
- The System workspace keeps the solar-system map visible beside one persistent information panel. Map zoom ranges from 35% to 1200%, allowing close inspection of individual bodies while retaining the same map and information panel. World, Colony and Market are internal tabs within that panel, not separate destinations or full-page views.
- Selecting a celestial body updates the panel's physical-world context and its associated economic location. Selecting a listed economic location updates the shared body/location context.
- The World tab presents intrinsic environmental characteristics, class, terraforming potential, constraints and associated economic locations without conflating physical bodies and economic sites.
- The Colony tab is enabled only when an associated economic location has a colony. It summarises population, deposits, facilities, power, facility operating state, essential supply coverage and colony finances.
- The Market tab is enabled only when the selected body has an associated economic location. It lists every commodity with its current local price, physical stock, available stock and an individual local price chart.
- Price charts support 30-day, six-month and one-year windows. Daily observations are retained for up to 365 days; older saves naturally show only the history they already contain.
- Market purchases from ship loading transfer goods directly from local market inventory to the docked vessel and debit funds at pickup. Player buy orders and AI buy orders only settle when a compatible, assigned buyer vessel is physically docked at that market; fills go directly into ship cargo rather than into a separate company stock account.
- World and celestial-body records now display short flavour descriptions below their names. These are presentation text only and do not alter physical simulation data.
- The tab strip remains in a fixed position above a vertically scrollable content area, so changing tabs does not navigate away from the map or lose the selected body.
- A docked vessel can sell cargo directly into the local general market. The market accepts only the quantity supported by its demand and storage quote, credits the company, and leaves rejected goods aboard the ship.
- The tabbed summaries use existing simulation state and do not create placeholder colonies, markets, demand or pricing behaviour. Celestial identity, world profile and economic location remain separate model entities.

Verification: implementation and regression tests are committed; branch CI and browser playtesting are pending.

## 0.6.2 — System Map & Interaction

Implemented slice:
- Map zoom range is expanded to 0.35×–8×, with cursor-anchored wheel zoom so the world point beneath the pointer remains stationary.
- Persistent zoom-in and zoom-out controls expose the current zoom percentage; reset restores the original system framing.
- Focus Selected Body centres the selected planet, moon, asteroid prospect, star or orbital station and enters a high-magnification local view; body markers scale up with zoom so Earth and Luna become inspectable rather than remaining fixed-size dots.
- The map zoom range extends to 20,000%, with Focus Selected Body entering a 16,000% close-up; the Earth–Luna vessel trajectory uses a proportional curve instead of a fixed minimum bend, preventing short lunar legs from appearing to loop around the Moon.
- Solar-sail vessel nominal leg time is four days. Automated trade routes support separate origin-to-destination and destination-to-origin manifests, with physical purchase at each departure and delivery at the opposite end.
- The System information panel includes a Company Fleet tab with vessel selection, live journey status, refuelling, manual dispatch and the two-way route configurator. Selecting a ship on the map opens this tab without leaving the System workspace.
- Ship hit targets take priority in near-overlap cases, reducing accidental body selection where vessels are plotted close to infrastructure or settlements.
- Navigation controls are keyboard-focusable, labelled for assistive technology and adapted for narrow viewports.
- Pan, zoom and focus are display-only transforms; simulation time, orbital calculations, ship positions and save data are not modified by map navigation.
- Pure navigation transforms are isolated in `src/components/mapNavigation.ts` and covered by regression tests for cursor anchoring, zoom bounds and focus centring.

The map interaction update is additive; the celestial identity model and economic-location separation from 0.6.1 are preserved.

## 0.6.1 — Celestial Body Foundation

Implemented slice:
- A canonical, static celestial-object catalogue registers Sol, Mercury, Venus, Earth, Luna, Mars, the four existing asteroid prospects and the Earth orbital station.
- Stable object IDs and parent-body relationships are separate from economic Location IDs.
- Earth, Luna, Mars and asteroid identities link to their existing physical WorldProfile records; Mercury and Venus remain selectable without fabricated physical profiles.
- Economic locations resolve through the optional WorldProfile link, allowing zero, one or multiple economic locations per body.
- System-map hit targets select celestial identities. The selected-body panel reports identity, parent, profile availability and associated economic locations; bodies without an economic location receive an explicit unavailable state.
- The catalogue is static application data, not duplicated in GameState or persisted saves; no save-schema migration is required.
- Regression coverage is added for identity uniqueness, parent/profile associations and bodies without economic locations.

Branch CI verification: GitHub Actions run #355 passed at commit `616c4f406eca325fcb3712df145083fd54372167`.

## Verified evidence in the current branch

The current simulation suite contains 61 tests. Run #359 at commit `991ad1cf07514e950a39e94630a821dcb0e3a441` is historical 0.6.2 verification; current 0.6.4 branch verification is recorded in the stabilisation audit above.

- World catalogue validation rejects environmental classes above the asteroid and moon limits.
- Marginal market purchases are limited by physical stock and price progressively as stock coverage falls.
- Simultaneous delivery allocations share a scarce demand tier proportionally.
- Player market purchases debit credits and move the corresponding physical inventory.
- Local buy orders escrow the full limit value; sell orders reserve uncommitted physical stock in the location's single stockpile. Price-priority partial matching, cancellation and exact-time expiry return unused funds or release stock reservations without creating or moving goods.
- Colony capability indicators are represented as six separate minimum-gate measures.
- A one-week simulation advances the lunar mine, population review and rival operating costs without negative deposit reserves.
- A funded raw-feedstock offer originates at a finite asteroid and physically delivers four tonnes to Luna; an integration test carries this into the refinery input threshold.
- The 20 t lunar refinery batch consumes reserved feedstock and yields exactly 16 t refined metal at the baseline 80% recovery.
- Recipe facilities expose missing-input and storage-full stoppage reasons; a completed batch waits at zero progress when output storage is full.
- Failed facilities can be repaired only with physically local Machine Parts and a funded specialist crew; parts and funds are reserved at repair start, the 24-hour job persists across saves, and exact-time completion restores operating condition.
- Dedicated extraction cannot fall back to seeded daily production when its extractor is stopped, and deposits are debited only for output that fits local storage.
- A seven-day asteroid survey costs company funds and can reveal a pre-existing hidden reserve or fail; undiscovered deposits do not contribute to extraction and survey missions survive save/load.
- New-game freight offers are funded from Luna's available capital and escrow the advertised payment.
- One-off cargo contracts have a tested accept → reserve → pickup → travel → deliver → payment path.
- Uncollected contracts expire, return reserved goods to the origin market and release escrow back to the issuer.
- Simulation JSON round-trip preserves dynamic location, colony, facility, deposit, ship, company, shipyard, production-order, survey, contract and market-order state; legacy and corrupt save handling are tested.
- The same deterministic seeded scenario advances through 1-, 5- and 10-year checkpoints while checking inventory, deposit, facility, population, fleet-capacity, contract/escrow and company-state invariants.
- Ship arrival is triggered at the nominal minute boundary despite tiny floating-point remainders.
- Ships carry design-specific physical refined-propellant tanks. Departures consume propellant based on the vessel design and local departure multiplier; insufficient tanks prevent launch. Refuelling purchases local surplus refined fuel, debits the owning company and transfers stock aboard, including partial refuelling when the market cannot fill the tank. Fuel persists in saves and older schemas migrate to full tanks.
- Automated routes retain blocked-step reasons instead of discarding the route plan. Player refuelling can resume blocked outbound or return legs; rival carriers can purchase propellant and resume blocked journeys during their autonomous review.
- Automated player routes execute ordered sequences of up to eight unique delivery stops, purchasing physical cargo at each departure location before returning to base.
- Funded passenger transfers remove aggregate people from the origin, occupy explicit vessel berths, and add visitors to the destination only on physical arrival; the player receives escrow only after on-time arrival.
- Funded workforce contracts move workers into a colony's contract workforce, hold the assigned vessel for the colony's 18-month baseline term, then physically return the workers before settling payment. Passenger/workforce obligations and occupied berths survive save/load.
- People-contract offers use colony finance and housing/employment capacity, have a 30-day repeat-posting cooldown, and maintain a bounded 300-record history.
- Colony procurement reviews calculate local stock coverage, reserved inbound shipments, usable storage and operating cash; they publish up to two funded, price-limited local buy orders per day, with emergency/operational/reserve pricing and a protected 14-day operating-cost reserve.
- A player physically purchases and ships cargo to a colony buy order; accepted quantities consume escrow, pay the carrier and enter the destination inventory, while the next six-hour population consumption remains simulated.
- Two simultaneous carriers share a scarce colony buy order proportionally; unfilled demand stays funded and open, and order expiry returns unspent escrow to operating funds.
- Rival freight AI considers funded colony procurement bids in its delivery quote, checks a real purchase and departure costs, transports its own cargo and receives the buy-order payment only after arrival.
- The player Company view provides a consolidated account, assets, operating costs, committed obligations, fleet assignments, shared local stockpile and recent company activity; it remains an information surface over the current account model, not a full accounting ledger.
- Physical stock movement now passes through a shared atomic transaction service for player purchases, player cargo loading, automated-route purchases, player and rival contract pickup, contract delivery/expiry returns, and market/procurement arrival settlement. Transfers reject invalid quantities and overdrafts without partial mutation; account zero balances are preserved while depleted ship-manifest entries are pruned. Regression tests cover mass conservation, rejected transfers and invalid operations.
- Daily market demand profiles are calculated by a separate procurement policy module, partitioning one shortage into emergency and operational demand while respecting storage capacity and colony expansion eligibility. The policy has a direct regression test.
- Local market price history records daily physical stock, reference price, marginal buy price and marginal sell price separately for each location and commodity. Histories are bounded to 365 daily observations, survive save/load, and the System Market tab plots per-commodity prices over 30-day, six-month and one-year windows.
- Rival companies publish funded local buy and sell limit orders. A shared price-time matcher crosses player and rival orders in either direction, prevents self-trading, and executes at the earlier resting order's price. Buy-side escrow and sell-side physical stock are reserved and settled atomically; rival buyers collect physical goods directly into a docked vessel's independent cargo inventory, while rival sellers reserve goods in the shared local stockpile and receive proceeds only for goods actually sold. AI sell limits protect the company's configured minimum margin. Rival buying requires a funded order and a compatible docked vessel.
- Market fills are recorded in a persistent local trade tape with buyer, seller, commodity, quantity, price and value. The Markets screen displays the latest ten local trades; the trade tape is save/load validated and bounded to 300 records.
- Location inventory is still one physical pool, now allocated into derived essential reserve, explicit development commitment and surplus buckets. Market withdrawals and industrial inputs use surplus only; essential consumption can use reserves and release project commitments when required for continuity. Three new regression tests cover the bucket calculation, protected withdrawals, development allocation and save/load.

## 0.6.2 verification

The 0.6.2 branch adds two navigation regression tests. Final CI evidence is pending the branch build and simulation suite.

## Requirements traceability

| ID | Current status | Evidence / remaining work |
|---|---|---|
| TIME-01 | Implemented slice (verification pending) | Authoritative 15-minute tick; ×1 is one tick per real second and higher speeds process multiple ticks. Advancement processes every intervening tick; clock-boundary regression coverage added. |
| TIME-02 | Implemented slice (verification pending) | Production, consumption, extraction, facility batches and market matching now use elapsed time on each 15-minute tick; no six-hour economy cadence remains. |
| TIME-03 | Implemented slice (verification pending) | Daily reviews remain midnight-aligned jobs on the central 15-minute clock. |
| TIME-04 | Partial | Weekly colony review exists; add deterministic seven-day boundary and multi-year tests. |
| TIME-05 | Implemented slice (verification pending) | Ship arrivals, construction completion, surveys, repairs and order expiry resolve on the first 15-minute tick at or after their due timestamp. |
| INV-01 | In progress | Market, contract, route, repair and industrial withdrawals use one shared surplus calculation; major market, cargo, contract and delivery movements now use atomic stock transactions. A complete auditable transaction ledger and remaining industrial transaction integration are outstanding. |
| INV-02 | Implemented slice | Essential reserves derive from local consumption and colony reserve policy, development commitments allocate existing stock, and surplus is the ordinary market/industrial pool. Crisis reallocation and stock-bucket regression coverage are verified; project catalogue integration remains. |
| WRL-01 | Partial | Physical world profiles and environmental data are present; validate full environmental constraints across all bodies. |
| WRL-02 | Implemented slice | Catalogue validation and body-type class caps are tested; broaden the class 0–V eligibility matrix. |
| WRL-03 | Implemented slice | Finite per-deposit reserves, sustainable extraction limits and hidden pre-seeded deposits are tested; broader survey geography, confidence and mass-balance scenarios remain. |
| WRL-04 | Not implemented | No staged terraforming programme or milestone progression. |
| CDL-01 | Partial | Six separate indicators and minimum-gate evaluation exist; threshold transition, reversal and contextual tests remain. |
| CDL-02 | Partial | Body/colony context is represented; comparative asteroid, moon and planet benchmark tests remain. |
| POP-01 | Partial | Aggregate population groups and daily updates exist; population conservation tests remain. |
| POP-02 | Partial | Housing, life-support and service capacities are represented; shortage and hard-cap tests remain. |
| POP-03 | Partial | Aggregate demographic rates and updates exist; multi-year birth, death and migration tests remain. |
| POP-04 | Implemented slice | Aggregate workers are removed from origin, counted in the colony contract workforce for its 18-month baseline term, and physically returned by the assigned ship before escrow payment; late/failed return and alternate origin cases remain. |
| FAC-01 | Implemented slice | Recipe facilities reserve inputs, respect output storage and report stoppages; failed facilities can consume physical Machine Parts and timed labour for repair; preventive maintenance and broader lifecycle remain. |
| FAC-02 | Implemented slice | Recipe operation is constrained by staffing, condition, power, inputs and storage; failed facilities pause and require funded, timed physical repair; broader curtailment and maintenance cycles remain. |
| FAC-03 | Partial | Condition and commissioning data exist; full degradation, failure, repair and service-cycle validation remains. |
| IND-01 | Implemented slice | Dedicated extraction requires a real deposit and is bounded by extraction rate, reserve and physical storage; multi-deposit scenarios remain. |
| IND-02 | Implemented slice | Integrated 20 t → 16 t lunar refinery batch is tested through a physical asteroid freight delivery; advanced yields and broader batch-boundary tests remain. |
| IND-03 | Partial | Machine Parts, Habitation Parts and Ship Parts use separate executable mass-accounted recipes; demand allocation, technology and chain tests remain. |
| IND-04 | Partial | Hydroponic and water facilities are represented; essential production/consumption integration tests remain. |
| IND-05 | Partial | Facility energy profiles exist; local generation/load priority and curtailment tests remain. |
| MKT-01 | Implemented slice | Player and rival buy/sell limit orders reserve funds or local stockpile quantities; a shared matcher applies price-time priority and crosses orders between distinct companies in either direction. AI orders use the same local stockpile and require docked vessels for physical collection; cancellation, expiry and settlement release the correct escrow and reservations. Wider order types and full market-depth analytics remain. |
| MKT-02 | Partial | Buy/sell limit prices filter marginal price tiers and deliveries consume emergency/expansion/operational/reserve/surplus tiers; broader tier-boundary and price-history tests remain. |
| MKT-03 | Implemented slice | Same-minute scarce delivery is allocated proportionally and covered by a regression test. |
| MKT-04 | Implemented slice | Daily local price observations are stored separately by location and commodity, bounded to 365 points, validated on load and preserved in saves; the System Market tab plots per-commodity local prices over 30-day, six-month and one-year windows. Cross-location comparison and longer-term analysis remain. |
| BUY-01 | Implemented slice | Colony daily reviews place funded local buy orders based on shortage, coverage, incoming cargo, storage, priority and operating-fund reserves; player and rival carriers can fulfil the bids with physical shipments, proportional same-minute settlement and escrow payment. Full procurement substitution, local production forecasting and more complex budgets remain. |
| BUY-02 | Implemented slice | Freight contracts and colony procurement reserve receiving capacity; ordinary in-transit ship cargo is included in procurement forecasts until physical arrival. Diversion, damage/loss and more detailed arrival forecasts remain. |
| AI-01 | Partial | Rule-based colony reviews exist; complete survival, future-security and growth priority scenarios remain. |
| AI-02 | Partial | Colony finance buckets and limited development commitments exist; project viability, payback and solvency testing remain. |
| AI-03 | Partial | Player survey missions consume funds and time, with deterministic success/failure against pre-existing deposits; autonomous survey and replacement-supply planning remain. |
| AI-04 | Implemented slice | Rival carriers pay their own stock purchases, fuel and overhead, fulfil colony freight contracts and evaluate funded colony procurement bids. AI companies post escrow-backed buy and reserved-stock sell orders, trade physical goods with the player and other firms through the shared order book, and obey fleet availability and minimum-margin rules. Autonomous investment, extraction/processing strategies and broader strategic competition remain. |
| SHP-01 | Implemented slice | Design-specific tank capacity and per-leg propellant consumption are physical ship state; launch consumes fuel, capacity is enforced and schema migration preserves or safely defaults tank state. Hull condition, broader engine/performance and maintenance/refit state remain. |
| SHP-02 | Implemented slice | Manual controls expose tank level and per-leg propellant requirement, allow local-market refuelling and prevent unfuelled departures; manual playtesting and broader operational controls remain. |
| SHP-03 | Implemented slice | Two-way automated trade routes support distinct outbound and return cargo manifests, physical purchases at both ends, delivery on arrival and repeat-cycle dispatch. Multi-waypoint simulation support remains; richer action queues and wait conditions remain. |
| CON-01 | Implemented slice | One-off colony-funded physical cargo contracts, escrow, pickup, delivery, deadline and expiry are tested; recurring, bilateral and AI-carried contracts remain. |
| CON-02 | Implemented slice | Passenger transfers reserve funded colony rewards, occupy explicit passenger berths, remove people from origin and add destination visitors on physical arrival; service classes and multi-leg passenger itineraries remain. |
| YRD-01 | Partial | Ship purchase and material/time-based commissioning exist; construction progression and completion tests remain. |
| UI-01 | Partial | System map and persistent World / Colony / Market information tabs are present alongside Economy, Companies, Contracts, Fleet, Shipyard and Industry workspaces; browser-level usability and authoritative-state audit remains. |
| SAV-01 | Partial | Full-state JSON round-trip includes freight/people contracts, passenger berth occupancy, resource surveys, player market orders, colony procurement orders/escrow and development stock allocation metadata; legacy migration and corrupt-save fallback are automated; browser restart/manual validation and broader no-duplication tests remain. |
| TEST-01 | Partial | Deterministic 1-, 5- and 10-year checkpoints plus industrial, survey, passenger/workforce, market order, colony procurement and rival fulfilment scenarios run; richer metric reports, balance analysis and multi-seed scenarios remain. |
| TEST-02 | Not met | The integrated §48 Alpha quality gate has not been demonstrated. |

## 0.6.2 verification

GitHub Actions run #359 passed at commit `991ad1cf07514e950a39e94630a821dcb0e3a441`: 55/55 simulation tests, TypeScript type-check and Vite production build. The production bundle completed successfully in 1.98 seconds.

## 0.6.4 verification sequence

1. **Passed —** GitHub Actions run #465 executed the full 61-test simulation suite, TypeScript type-check and production build on `rebuild/0.6.4-universal-travel-propulsion` under Node.js 24.
2. Exercise manual Earth–Luna and Earth–Mars dispatch, loaded-mass changes, propellant starvation, time acceleration, arrival settlement and docking in the browser.
3. Validate automated outbound/return legs, route repetition, rival freight deadlines and save/reload of an in-flight vessel.
4. Tune vessel performance and freight economics only after observing actual calculated journeys; do not restore fixed route durations to solve balance problems.

Do not promote this branch to Alpha based on build success or interface completeness. The acceptance gate remains the behaviour and playtest evidence defined in §48 of the Master Design Document.


## Browser startup regression follow-up

The initial route preview now skips journey calculation when a restored vessel's current location matches the selected route destination. The travel calculator retains its same-origin/destination validation; only the UI preview guards the unconfigured route. Browser reload verification remains outstanding.


## Solar System viewer and starting-economy iteration

- **Orbital display direction:** the map's final canvas projection now inverts its vertical axis so prograde planetary motion appears anti-clockwise when viewed from above the Sun's north pole. The underlying orbital elements, periods and travel coordinates are unchanged. Venus's retrograde axial spin is not an orbital-direction exception.
- **Starting account:** fresh campaigns begin with 400,000 credits rather than 620,000, retaining one player-owned Wayfarer 01 as a safety-net vessel. The Small Solar Vessel is priced at 148,000 credits; two additional units therefore cost 296,000 credits before operating expenses, leaving 104,000 credits from the initial balance.
- **Vessel tracker:** tracker visibility is now explicit UI state. Dismissing the inspector no longer causes the fallback first player vessel to reopen it. Starting a new campaign resets the inspector to closed.
- **Camera lock:** the map now has a persistent lock toggle that follows the selected celestial body or selected player vessel as its position changes. Manual dragging releases the lock; reset also unlocks.
- **Verification still required:** run the full Node.js 24 CI suite and browser-playtest orbital direction, selection/dismissal, body/vessel camera lock, and new-campaign starting balance. No merge until these checks pass.

## 0.7.1 — Autonomous Colony Controller, Part 1

**Implemented on the iteration branch:** `feature/0.7.1-colony-observer-forecasting`

- Added a read-only colony observer that snapshots population groups, capacity, finance, capability indicators, energy, facility condition/blockers, commodity stock/consumption/targets, discovered and undiscovered deposits, physical inbound ship cargo, and active funded procurement orders.
- Added deterministic forecasts for operating cash runway, annual operating result, commodity stock coverage and gaps, known inbound stock, discovered deposit longevity, facility constraints and energy coverage.
- Added an explainable colony assessment with configurable thresholds for essential supply, operating cash, deposit longevity and capability-readiness signals.
- Added focused regression tests for read-only observation, inbound cargo and procurement visibility, forecasts, and critical risk reporting.
- This slice is deliberately observational: it does not issue orders, spend funds, alter colony state, start projects or change the simulation scheduler.
- **Verification pending:** Node.js 24 simulation tests, TypeScript check and production build via CI. PR targets `main` so the repository's pull-request workflow runs. No browser behaviour or strategic decision-making is claimed as implemented.


## 0.7.2 — Autonomous Colony Controller, Part 2: Goal Evaluation

**Implementation branch:** `feature/0.7.2-colony-goal-evaluation` (stacked on the 0.7.1 observer branch).

Implemented slice:
- Added an editable colony goal policy with thresholds and relative utility weights; these values affect strategic preference only and do not alter physical simulation rules.
- Added deterministic goal evaluation using the MDD's strict order: survival and continuity, future security, then growth. Utility scores rank goals within a priority; no lower-priority goal can outrank a higher-priority one.
- Survival goals cover low essential-stock coverage, short operating-cash runway, failed/disabled/blocked facilities, insufficient energy generation and pressure on housing, life-support or services capacity.
- Future-security goals identify discovered finite deposits whose forecast reserve runway falls below the configured target.
- Growth is surfaced only as a review signal when production reliability, financial health and resilience indicators meet the configured readiness threshold. It does not assume a viable project, available funds or spare capacity.
- Each goal includes a stable identifier, priority, category, subject, utility score and human-readable evidence.
- Added regression tests for deterministic read-only evaluation, strict priority ordering despite deliberately extreme weights, within-priority scoring, configurable thresholds and growth readiness.
- No autonomous action, procurement, spending, construction, project creation, scheduler integration or save-schema change is included.
- **Verification pending:** Node.js 24 simulation tests, TypeScript check and production build via CI.


## 0.7.3 — Autonomous Colony Controller, Part 3: Conservative Planning

**Implementation branch:** `feature/0.7.3-colony-planning` (stacked on 0.7.2 goal evaluation).

Implemented slice:
- Added a read-only planning layer that converts ranked goals into explicit, ordered action proposals.
- Plans preserve the MDD priority order inherited from goal evaluation.
- Each step records its purpose, prerequisites and readiness state. Plans are classified as ready, conditional or blocked.
- Essential-supply planning considers known physical inbound shipments and their arrival times against current stock coverage. When a shipment is due in time, the controller proposes waiting for receipt and reassessing rather than duplicating a purchase.
- Where supply is not confirmed, the plan explicitly requires supplier/price/quantity verification, funding checks and a physically feasible transport arrangement.
- Other goal types receive conservative assessment sequences for finance, facility repair, power, capacity, resource security and development. Unknown requirements remain explicit prerequisites; the planner does not invent costs, suppliers, ships, construction options or project returns.
- Rejects a goal evaluation associated with a different colony observation.
- Added regression tests for inbound-aware wait/reassess, conditional supply planning, location consistency and read-only behaviour.
- **No execution:** no spending, procurement, repair, construction, surveys, route assignment, scheduler integration or save-schema changes.
- **Verification pending:** Node.js 24 simulation tests, TypeScript check and production build via CI.


## 0.7.4 — Autonomous Colony Controller, Part 4: Controlled Facility Repair

**Implementation branch:** `feature/0.7.4-colony-repair-execution` (built on the verified 0.7.3 planning branch).

- Extended read-only facility observations with failure, replacement-parts and active-repair state.
- Added a colony-funded repair entry point using local surplus Machine Parts and the existing 24-hour-per-ton repair lifecycle.
- Colony repairs pay specialist labour from colony operating funds while protecting a 14-day operating reserve and already committed funds. Player-initiated repairs retain their existing player-account payment behaviour.
- Added a narrowly-scoped executor for the highest-ranked survival goal when it is a failed facility repair. It re-observes and re-evaluates the colony immediately before acting, checks the matching advisory plan, and uses the existing in-progress repair guard to prevent duplicate orders.
- Repair initiation is recorded in the existing activity history. Rejected proposals return an explicit reason and do not mutate simulation state.
- No automatic purchasing, freight booking, construction, surveys, growth action, scheduler integration or save-schema change is included.
- **Verification pending:** Node.js 24 simulation tests, TypeScript check and production build via CI.


## 0.7.5 — Universal 15-minute simulation clock

**Implementation branch:** `feature/0.7.5-universal-15-minute-clock` (based on the 0.7.4 colony-controller branch).

- Replaced the minute-by-minute engine loop with one authoritative 15-minute simulation tick.
- At Speed ×1, the application processes one 15-minute tick per real-world second; ×2–×4 process the corresponding multiple of ticks.
- Every intervening tick is processed, including quiet ticks. The engine does not skip to the next event.
- Ship travel, shipyard construction, surveys, repairs, production batches, extraction, consumption and market matching advance from the same measured elapsed interval.
- Daily and weekly reviews remain aligned to their calendar boundaries on the central clock. Due events between ticks resolve on the first tick at or after their timestamp.
- Legacy minute-resolution save timestamps advance to the next quarter-hour boundary; the first interval uses its actual elapsed duration.
- Manual stepping now starts at +15 minutes; hour/day steps remain composed of 15-minute ticks.
- **Maintenance design recorded:** deterministic 30-day interval from commissioning and from the previous completed maintenance; Mine 1 baseline example requires one maintenance part per interval. Other facility requirements, technology modifiers and unavailable-stock behaviour remain to be configured.
- **Verification pending:** Node.js 24 simulation suite, TypeScript check, production build and boundary/event regression tests. CI will run against the combined stack on PR #10. No merge.


## 0.7.6 — SimTick regression corrections

- Tick-level local consumption now retains gram-level internal stock precision. The previous 0.001 t rounding at every 15-minute tick could accumulate systematic consumption error; market and cargo transactions retain their existing tonne/0.001 t transaction precision.
- Survey save migration now omits `resolvedAtTick` when a mission is still active, preserving the optional-field shape. Completed missions retain or migrate their actual resolution tick; survey duration remains the existing seven-day provisional mechanic, not an arbitrary one-year delay.
- Freight boundary audit: player freight remains player-directed. The player selects/loads cargo, chooses a destination and launches the vessel; arrival performs physical market/procurement settlement. Player-programmed automated routes are explicit player orders. Autonomous route/contract dispatch is restricted to AI-owned company vessels. Colony procurement creates funded demand but does not dispatch player vessels.
- **Verification pending:** rerun the full Node.js 24 simulation suite, type-check and production build after these corrections. PR #11 remains draft and unmerged.


**Integrated verification note (30 November 2026):** GitHub Actions run #788 passed all 106 simulation tests, strict TypeScript checking and the Vite production build on commit `54277d4afd0d7bafb59a2ce05b40ad3b0919a93d`. The branch remains unmerged; browser playtesting and real historical-save fixture checks are still required before promotion.
