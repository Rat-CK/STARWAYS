# STARWAYS — Implementation Discrepancy Register

**Current implementation:** `9a5ece60a097e0e13e85813878870fe7ccae311c` on `feature/0.8-aggregate-productive-capacity`  
**Integration:** [PR #12](https://github.com/Rat-CK/STARWAYS/pull/12), not merged  
**Verification:** Node.js 24 Actions run #881 — 79/79 simulation tests, strict TypeScript and production build passed.

The rows below describe open work after the 1 December 2026 company-only money amendment. Historical entries are retained below where not superseded. The amendment removes colony money; it does not remove the Workbook's unaffected physical economy, production, population, capacity, logistics or development rules.

# STARWAYS Implementation Discrepancy Register

**Purpose:** Permanent record of material gaps between agreed STARWAYS design and verified implementation.
**Design authorities:** `docs/MASTER_DESIGN_DOCUMENT.md`, Planetary Economy & World System Workbook v1.0, and explicit design amendments.
**Implementation authority:** Current repository code and reproducible test/playtest evidence.
**Rule:** An item remains open until its acceptance criteria are demonstrated. Code presence or passing compilation alone is not completion.

## Baseline at register creation

- Repository: `Rat-CK/STARWAYS`
- Main: `aeb0c7e841065d53e31772b00a4ef66d26af042e` (0.6.4 baseline)
- Aggregate-economy candidate: `feature/0.8-aggregate-productive-capacity`
- PR: [#12](https://github.com/Rat-CK/STARWAYS/pull/12), open, base `main`.
- Stage 0 candidate verification: CI run #855 passed 113/113 simulation tests, TypeScript check and Vite production build under Node.js 24. This predates the design amendment and does not verify the new economic model.
- Browser/manual acceptance and historical-save fixture validation remain outstanding.

## Agreed design change — 2026-12-01

See [Design Amendment — Colony Finance Removal](DESIGN_AMENDMENT_COLONY_FINANCE_REMOVAL.md).

Colonies and locations have physical economies but no money or monetary accounts. Commercial companies are the only monetary actors. Every good has a base price unit; local supply and demand determine local prices. Company money is created at completed sale settlement and destroyed at completed purchase/loss settlement. Physical goods remain finite and must transfer exactly once.

The original Workbook/MDD colony finance, colony-funded procurement and financial project-approval mechanics are superseded where they conflict with this amendment. The amendment is agreed design, not yet implemented behaviour.

## Active discrepancies

| ID | Area | Status | Design reference | Current evidence / gap | Acceptance criteria |
|---|---|---|---|---|---|
| ECON-01 | Remove colony monetary economy | Runtime migration implemented; acceptance in progress | Design Amendment §§1–5 | Runtime colony finance/procurement/project-finance types and decisions removed; schema 20 strips legacy balances/commitments without minting company credits. Run #881 passes. | Validate a real legacy save; keep all controller, project, CDL, UI and engine paths free of colony money while preserving physical goods, population, capacities, infrastructure, deposits, ships and cargo. |
| ECON-02 | Company monetary settlement and local prices | In progress | Design Amendment §2 | `companySettlement.ts` is wired into physical purchase fills, sales, ship/fuel purchases and operating overhead. Buy-order credits remain reservations until physical fill. Run #881 passes. Explicit Base Price Unit and broad price-scenario acceptance remain. | Configurable Base Price Units; local supply/demand response; completed-sale income exactly once; purchase/loss destruction exactly once; rejected/partial/cancelled atomicity; integrated buyer/seller and player/AI parity. |
| ECON-03 | Physical colony growth and infrastructure provision | In progress | Design Amendment §3; Workbook §§4–8 | Controllers are physical-only. Capacity projects reserve existing local materials and progress with real workforce/time. Company-facing shortage fulfilment and physical infrastructure provision require wider acceptance. | No invented goods, workforce or capacity; reserve/consume only existing stock; wait for materials, workers, energy and support; test explainable growth/decline on Earth, Luna and Mars. |
| ECON-04 | Company-facing market demand and competitor parity | Open | Design Amendment §4 | Colony buy orders are retired. Player and AI order-book paths use shared matching and company settlement; autonomous competitor interplanetary freight activity and visible strategy remain insufficiently demonstrated. | Player and AI companies encounter identical prices, stock, demand, fuel, vessel constraints and settlement; activity is observable and creates no privileged stock, credits or logistics. |
| SHIP-01 | Automatic paid refuelling | Open | MDD travel/logistics; Design Amendment §4 | Player expects docked vessels to top up automatically from local stock where configured; current behaviour is manual. | Refuelling purchases only available local refined fuel, debits the owning company once, respects tank capacity, price and affordability; no free or remote fuel. |
| PROD-01 | Luna metal production efficiency and realism | Open | Workbook §§4–6; player clarification | Player reports ~90% efficiency at 120 people. Metal efficiency is a 0–100% measure: 100% is full rated metal output; 0% is none. It is not CDL, development or population. | Inspectable metric; actual tonnes remain constrained by rated capacity, workforce, inputs, energy, machinery, deposit and operating conditions; Luna's start is justified by seeded conditions. |
| TEST-01 | Integrated economic/gameplay verification | In progress | Design Amendment §6 | Node 24 run #881 passes 79/79 simulation tests, strict TypeScript and build. Settlement, physical project, long-run conservation and schema-20 migration tests are present. | Add explicit Base Price Unit/local price scenarios, integrated player/AI route parity, multi-year seeded economy and manual browser/save acceptance. |

## Baseline and documentation discrepancies

| ID | Area | Status | Evidence | Required resolution |
|---|---|---|---|---|
| BASE-01 | Main branch behind aggregate-economy candidate | Open | Main remains the 0.6.4 baseline; PR #12 is the cumulative integration candidate. | Continue on the candidate; do not develop against old main or merge stacked predecessors independently. |
| DOC-01 | MDD conflicts with new finance model | In progress | MDD v1.0 and Design Amendment | MDD is being aligned to the company-only monetary boundary and physical CDL/controller rules. | Ensure all remaining references to funding/capital/cost clearly describe company money or physical inputs, never a colony account; leave unaffected Workbook rules intact. |
| DOC-02 | Implementation Status requires refresh | Updated at Stage 9 | Implementation Status.md | Branch, code revision, schema 20 and Node 24 run #881 are recorded. | Refresh on each subsequent verified implementation stage and keep manual acceptance open until performed. |
| DOC-03 | README stale | Updated in this stage | README.md | README now describes the aggregate economy and company-only migration state. | Keep all feature/verification claims consistent with implementation and current CI. |
| DOC-04 | Workbook v1.0 absent from repository | Open | Workbook is available as a Project document but not yet versioned in repository docs. | Add a durable versioned reference/copy; preserve original content and annotate superseded finance rules through the amendment. |
| DOC-05 | Discrepancy register | In progress | Permanent register created during Stage 0. | Keep current at each implementation stage and link from Implementation Status. |

## Verified candidate foundations (not a claim of full gameplay completion)

- Aggregate productive capacities replace live facility-based production; legacy facility records remain only at the save-migration boundary.
- Production is constrained by workforce, energy, inputs, storage, maturation and finite extraction allowances.
- Population-scaled food and water demand follows the prior Workbook's 0.002 tonnes/person/day baselines for Luna; validate these in the redesigned model.
- Colony controller observation, forecasting and priority evaluation exist, but finance-dependent decisions require removal/rework.
- Local market stock and project/freight/market reservations share physical stock; inter-location freight remains player/carrier-directed.
- Schema-19 persistence and legacy facility migration have regression coverage.
- CI run #855 passed 113/113 tests, TypeScript and production build on the pre-amendment candidate. It is not evidence for the new design.

## Implementation sequence

1. Establish company-only monetary settlement and configurable base/local price model.
2. Remove colony finance from state, controller, procurement, projects, contracts, CDL, UI and save schema.
3. Replace colony-funded procurement with physical demand and company-facing opportunities.
4. Implement physical infrastructure provision and construction prerequisites.
5. Migrate saves; discard obsolete colony money without minting company money.
6. Add integrated conservation and long-run tests; refresh MDD, Workbook reference, README and Implementation Status.

## Change log

- **2026-11-30 — Stage 0 recovery audit:** Register created on the aggregate-economy candidate. Recorded baseline, playtest issues and documentation drift.
- **2026-12-01 — Colony finance removal agreed:** Added ECON-01–04. Retired the previous colony profitability/investment acceptance targets in favour of company-only money and physical colony development. Added the agreed design amendment. No simulation code changes are claimed by this documentation update.


## Implementation progress — 2026-12-01

- **Stage 1 foundation committed:** `src/sim/companySettlement.ts` introduces company-only sale, purchase/trade and loss settlement primitives. It validates accounts and affordability before mutation; no colony type is accepted. The helper is intentionally not yet wired into market-order execution, contracts or operating-cost processing.
- **Tests added:** four focused simulation tests cover sale credit creation, buyer debit/seller credit, loss destruction and rejected settlement atomicity.
- **Commit:** `e6a0162ea998a4ca1175bacc78237a68591765b5` (test commit; includes the new helper from preceding commit `c7866e438e72ee0213d518ffea2c7b6ce77e4afb`).
- **Verification:** repository file and commit diff were inspected. GitHub Actions results for this commit have not yet been retrieved; no local test, type-check or build result is claimed.
- **Next:** integrate monetary settlement into the actual market/contract transaction boundary, then remove colony-finance dependencies from observation, forecasting, assessment, CDL, procurement, projects and persistence. Do not treat the helper-only stage as completion.



## Additional open discrepancy records

| ID | Issue | Status | Design reference | Evidence / current finding | Acceptance criteria |
|---|---|---|---|---|---|
| ECON-05 | Company-side passenger and workforce transport | Deferred design | Workbook physical passenger/workforce logistics; Design Amendment §§1–2 | New colony-paid offers are disabled; legacy in-flight physical journeys are preserved without escrow/reward. | Define a company-side revenue/acquisition model before restoring new offers. Passenger counts, berths, workers, cargo, travel and return journeys remain physically conserved. No colony account. |
| ECON-06 | Configurable Base Price Units and local market response | In progress | Workbook local markets; Design Amendment §2 | Commodity catalogue provides base-price data and local supply/demand prices; explicit cross-location acceptance remains. | Verify editable per-good Base Price Units and price movement under controlled local scarcity/surplus; prove local markets remain independent. |
| SAV-02 | Real campaign migration and browser persistence | Open | Design Amendment §6 | Schema 20 synthetic legacy fixtures pass. No real historic user save/browser restart has been validated in this stage. | Load at least one actual pre-schema-20 campaign, save/reload/restart browser, and compare physical stock, population, ships/cargo/passengers, capacities, infrastructure, deposits, surveys, projects and company credits. |
| AI-05 | Observable competitor freight and trade activity | Open | Design Amendment §§2, 4 and 7 | AI firms share company accounts and market settlement, but player-observed interplanetary activity remains insufficiently visible. | Demonstrate AI opportunity selection, physical cargo acquisition, company vessel loading/travel, destination sale and identical settlement without privileged resources. |

### Retained player-observed issues

- Ships should automatically top up fuel from locally available company-accessible reserves, subject to available stock and company credits.
- AI competitors show insufficient observable economic activity.
- Luna's metal-production efficiency should be an inspectable 0–100% measure: 100% is full rated output before workforce, energy, machinery, inputs and deposit constraints.
- Essential food consumption must follow the Workbook baseline of 0.002 tonnes per person per day (subject to configuration); continue checking actual stock changes against population and simulation interval.
- Keep previously recorded survey-time display and freight/logistics concerns open until validated; do not infer survey duration while that system is intentionally unconfigured.

