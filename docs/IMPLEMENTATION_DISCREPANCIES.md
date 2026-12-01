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
| ECON-01 | Remove colony monetary economy | In progress | Design Amendment §§1–5 | Candidate still has colony operating/committed funds, funded procurement and project-finance assumptions. | No colony balances, revenue, costs, escrow, monetary procurement or financial-health controller dependency remains in live simulation, UI or persistence. Legacy balances are discarded safely on migration. |
| ECON-02 | Company monetary settlement and local prices | Open | Design Amendment §2 | Existing transactions are coupled to the former colony-funded/escrow model; the agreed creation/destruction boundary has not been implemented or verified. | Base price units are configurable; local prices respond to supply/demand; completed sales credit the seller once; purchases debit the buyer once; losses destroy money once; rejected/partial/cancelled transactions are atomic and correctly accounted. |
| ECON-03 | Physical colony growth and infrastructure provision | Open | Design Amendment §3 | Existing colony growth/procurement/project paths rely partly on colony funds. The physical replacement path must be integrated without teleporting goods or inventing assets. | Colony growth responds to physical needs, goods, workforce, capacity and infrastructure. Construction consumes real materials/labour/time; no colony cash is required and no physical inputs are fabricated. |
| ECON-04 | Company-facing market demand and competitor parity | Open | Design Amendment §4 | Current colony procurement bids and settlement assumptions require redesign. Rival routines exist but player reports limited visible activity. | Player and AI companies face the same local prices, physical inventories, demand, logistics and monetary rules; market activity is visible and auditable. |
| SHIP-01 | Automatic paid refuelling | Open | MDD travel/logistics; Design Amendment §4 | Player expects docked vessels to top up automatically from local stock where configured; current behaviour is manual. | Refuelling purchases only available local refined fuel, debits the owning company once, respects tank capacity, price and affordability; no free or remote fuel. |
| PROD-01 | Luna metal production efficiency and realism | Open | Workbook §§4–6; player clarification | Player reports ~90% efficiency at 120 people. Metal efficiency is a 0–100% measure: 100% is full rated metal output; 0% is none. It is not CDL, development or population. | Inspectable metric; actual tonnes remain constrained by rated capacity, workforce, inputs, energy, machinery, deposit and operating conditions; Luna's start is justified by seeded conditions. |
| TEST-01 | Integrated economic/gameplay verification | Open | Design Amendment §6 | Existing 113-test CI predates this design change. | Tests cover money creation/destruction, transaction atomicity, local pricing, player/AI parity, physical conservation, colony survival/growth without money, infrastructure inputs and save migration. Complete browser playtest and long-run scenarios. |

## Baseline and documentation discrepancies

| ID | Area | Status | Evidence | Required resolution |
|---|---|---|---|---|
| BASE-01 | Main branch behind aggregate-economy candidate | Open | Main remains the 0.6.4 baseline; PR #12 is the cumulative integration candidate. | Continue on the candidate; do not develop against old main or merge stacked predecessors independently. |
| DOC-01 | MDD conflicts with new finance model | In progress | MDD 1.0 still describes colony financial health, colony finance and financial investment. | Incorporate this amendment into the authoritative MDD and mark superseded rules clearly. |
| DOC-02 | Implementation Status requires refresh | Open | Previous status references stale heads and CI runs. | Record exact current branch/head, design transition, CI evidence and outstanding manual acceptance. |
| DOC-03 | README stale | Open | Candidate README still describes 0.5.5/facility-era behaviour. | Reconcile with current architecture and verified status. |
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
