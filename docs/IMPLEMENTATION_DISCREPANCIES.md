# STARWAYS Implementation Discrepancy Register

**Purpose:** Permanent record of material gaps between agreed STARWAYS design and verified implementation.
**Design authorities:** `docs/MASTER_DESIGN_DOCUMENT.md` and the Planetary Economy & World System Workbook v1.0.
**Implementation authority:** Current repository code and reproducible test/playtest evidence.
**Rule:** An item remains open until its acceptance criteria are demonstrated. Code presence or passing compilation alone is not completion.

## Baseline at register creation

- Repository: `Rat-CK/STARWAYS`
- Main: `aeb0c7e841065d53e31772b00a4ef66d26af042e` (0.6.4 baseline)
- Aggregate-economy candidate: `feature/0.8-aggregate-productive-capacity`
- Candidate head: `670409065f9cc1d53c3d8579296391fd3ccf6538`
- PR: [#12](https://github.com/Rat-CK/STARWAYS/pull/12), open, base `main`, 334 commits ahead, 0 behind at audit.
- Latest candidate CI: [run #855](https://github.com/Rat-CK/STARWAYS/actions/runs/46525609673), completed successfully on 30 November 2026. Node.js 24; 113/113 simulation tests passed; TypeScript check and Vite production build passed.
- Browser/manual acceptance is not established by this CI result.

## Register conventions

Statuses: **Open** (known gap or unverified playtest defect), **In progress**, **Verified**, **Deferred by design**.
Evidence distinguishes repository findings from player-observed behaviour. Player observations are valid defect reports but are not described as independently reproduced until a controlled test confirms them.

## Active discrepancies

| ID | Area | Status | Design reference | Current evidence / gap | Acceptance criteria |
|---|---|---|---|---|---|
| ECON-01 | Colony financial health and profitability | Open | MDD: CDL financial health; Workbook §§12–13 | Player playtest reports that a colony meeting its needs still loses money. Candidate has operating funds, committed funds and available capital, but integrated long-duration profitability has not been demonstrated. | Revenue, operating costs, reserves and commitments reconcile; a viable colony can become sustainably profitable; an unviable colony can run deficits and respond credibly; no invented credits. |
| ECON-02 | Autonomous investment and growth | Open | MDD: autonomous colonies; Workbook §§12–13 | Candidate controller observes and ranks survival/security/growth and executes approved capacity blueprints. Candidate documentation explicitly gates general candidate generation because capability-specific cost, support, payback and risk data remain open. Player reports no meaningful aspiration to grow. | Controller evaluates feasible imports versus investment using real funds, goods, labour, capacity, operating costs, payback and risk; it proposes/funds viable investments when appropriate, waits when not viable, and does not grow merely to grow. |
| SHIP-01 | Automatic paid refuelling | Open | MDD: physical logistics/travel; Workbook §10 | Candidate retains physical propellant and local-market refuelling. Current design/status describes player refuelling as manual; player expects vessels to top up automatically from company reserves. | A docked vessel automatically tops up when configured to do so, purchasing only available local refined fuel, paying the correct company account, respecting price, stock, tank capacity and affordability. No free fuel or remote stock. |
| AI-01 | Competitor economic activity and visibility | Open | MDD: autonomous actors; Workbook §§10, 12 | Candidate contains rival market/freight routines and tests, but player playtest reports no observable competitor activity. Routine existence is not evidence of a living competitive economy. | At least one seeded rival performs real, funded, physical market or freight transactions under shared rules; activity and resulting stock, money, orders, cargo and shipments are visible and auditable in-game. |
| PROD-01 | Luna metal production efficiency and realism | Open | Workbook §§4–6; MDD: Luna setting | Player reports Luna begins at around 90% efficiency despite only 120 people. Clarification: metal-production efficiency is a 0–100% measure where 100% means full rated metal output and 0% means no metal output. Do not conflate this with development level, CDL or absolute capacity. | Metric is explicitly defined and inspectable; 100% means full rated output for installed metal capacity, 0% means none; actual tonnes remain constrained by rated capacity, workforce, inputs, energy, machinery, deposit and operating conditions. Luna's starting value/output is justified by its actual seeded conditions, not inherited arbitrary facility assumptions. |
| TEST-01 | Integrated economic/gameplay verification | Open | MDD: integrated game loop; Workbook §§5, 12, 14–16 | Candidate CI passes 113 simulation tests, but documented browser smoke test, real historical-save fixture and balance review remain outstanding. Player playtest has surfaced behaviour not adequately caught by current suite. | Add scenario tests for colony survival/profit/investment, unaffordable expansion, paid auto-refuelling, active rivals, realistic Luna metal output, and conservation of money/goods/population over meaningful simulated periods; complete browser playtest. |

## Baseline and documentation discrepancies

| ID | Area | Status | Evidence | Required resolution |
|---|---|---|---|---|
| BASE-01 | Main branch behind aggregate-economy candidate | Open | Main is `aeb0c7e`; PR #12 candidate is `6704090`, 334 commits ahead and 0 behind. | Review PR #12 as the cumulative integration candidate. Do not develop fixes against the older main baseline or merge stacked predecessors independently. |
| DOC-01 | MDD mismatch between main and candidate | Open | Main `docs/MASTER_DESIGN_DOCUMENT.md` is the older 0.5.5-target document; candidate contains the concise 1.0 Pre-Alpha MDD. PR #5 is separately open, while PR #12 also includes the updated MDD. | Treat the concise 1.0 Pre-Alpha MDD as the intended authority and ensure it lands once through the cumulative integration path. Resolve/close superseded documentation PR as appropriate after integration. |
| DOC-02 | Implementation Status stale branch/head references | Open | Candidate status header reports head `0395ac6`, while actual branch head is `6704090`; its verification section cites earlier runs #847/#853 while run #855 verifies the current head. | Update status to exact branch/head, current CI evidence and outstanding manual acceptance. |
| DOC-03 | README stale | Open | Candidate README still calls the project “0.5.5 development” and describes facility/production foundations despite aggregate-capacity migration. | Reconcile README with current MDD, aggregate-capacity architecture and actual verified status. |
| DOC-04 | Workbook not present in repository docs | Open | Workbook v1.0 is available as a Project document but was not found in the candidate repository tree. | Decide and implement a durable repository reference/copy or explicit versioned reference so future work can consult the same authority. Do not alter its agreed content during this transfer. |
| DOC-05 | Discrepancy register missing | In progress | This file establishes the permanent register on the aggregate-economy candidate branch. | Keep this file updated at every implementation stage; link it from Implementation Status and future handovers. |

## Verified candidate foundations (not a claim of full gameplay completion)

The candidate's current code and CI evidence support these bounded claims:

- Aggregate productive capacities replace live facility-based production; legacy facility records remain only at the save-migration boundary.
- Production is constrained by workforce, energy, inputs, storage, maturation and finite extraction allowances.
- Population-scaled food and water demand follows the Workbook's 0.002 tonnes/person/day baselines for Luna.
- Colony controller observation, forecasting, strict survival → future security → growth priority, procurement and execution of explicitly approved capacity projects are covered by tests.
- Local market stock and project/freight/market reservations share physical stock; inter-location freight remains player/carrier-directed rather than being teleported by colony projects.
- Schema-19 persistence and legacy facility migration have regression coverage.
- CI run #855 on candidate head passed 113/113 simulation tests, TypeScript and production build.

These do not establish profitable autonomous growth, observable rival activity in a fresh playthrough, automatic player refuelling, realistic Luna metal efficiency, browser acceptance or final economic balance.

## Change log

- **2026-11-30 — Stage 0 recovery audit:** Created on `feature/0.8-aggregate-productive-capacity` at candidate head `6704090`. Recorded current branch/PR/CI state, player-reported gameplay defects, and documentation drift. No simulation code or design rules changed.
