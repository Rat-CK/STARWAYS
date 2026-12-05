# STARWAYS — Implementation Discrepancy Register

**Latest verified code revision:** `513a872d8880ce02321a7483bbdc92ae306386c9` on `main`  
**Baseline source:** `STARWAYS-working-copy-2026-12-05-stage1-ui.zip`, extracted into the repository root; the archive itself is not retained  
**Integration:** fast-forwarded `main` from `ef52c126e3e1eab025360868f5256f8d9e42b76a`  
**Verification:** Node.js 24 GitHub Actions run [#938](https://github.com/Rat-CK/STARWAYS/actions/runs/47558470078) — 102/102 simulation tests, strict TypeScript check and Vite production build passed.

The active rows below describe the current post-amendment gaps. The company-only monetary boundary is implemented; acceptance of the broader planetary and commercial economy remains in progress. Historical Stage 0/Stage 1 records are retained for traceability and must not be mistaken for current status.

## Baseline at register creation

- Repository: `Rat-CK/STARWAYS`
- Main: `aeb0c7e841065d53e31772b00a4ef66d26af042e` (0.6.4 baseline)
- Aggregate-economy candidate: `feature/0.8-aggregate-productive-capacity`
- PR: [#12](https://github.com/Rat-CK/STARWAYS/pull/12), open, base `main`.
- The old Stage 0 run #855 (113/113 tests) and its original 0.6.4 baseline are historical only; they predate the finance amendment and do not verify the current economy.
- Current Node 24 acceptance evidence is run #928 (84/84 tests, TypeScript and production build); runs #881–#927 are historical stage checks.
- Browser/manual acceptance and historical-save fixture validation remain outstanding.

## Agreed design change — 2026-12-01

See [Design Amendment — Colony Finance Removal](DESIGN_AMENDMENT_COLONY_FINANCE_REMOVAL.md).

Colonies and locations have physical economies but no money or monetary accounts. Commercial companies are the only monetary actors. Every good has a base price unit; local supply and demand determine local prices. Company money is created at completed sale settlement and destroyed at completed purchase/loss settlement. Physical goods remain finite and must transfer exactly once.

The original Workbook/MDD colony-finance, colony-funded procurement, financial CDL and monetary project-approval mechanics are superseded where they conflict with this amendment. The first integrated migration slice is now implemented on the feature branch; wider economic and browser acceptance remains open.

## Active discrepancies

| ID | Area | Status | Design reference | Current evidence / gap | Acceptance criteria |
|---|---|---|---|---|---|
| ECON-01 | Remove colony monetary economy | Runtime migration implemented; acceptance in progress | Design Amendment §§1–5 | Runtime colony finance/procurement/project-finance types and decisions removed; schema 20 strips legacy balances/commitments without minting company credits. Integrated code and tests pass on Node 24 run #892. | Validate a real legacy save; keep all controller, project, CDL, UI and engine paths free of colony money while preserving physical goods, population, capacities, infrastructure, deposits, ships and cargo. |
| ECON-02 | Company monetary settlement and local prices | In progress | Design Amendment §2 | Purchase, sale, inter-company and operating-loss settlement use company accounts. Player Earth–Luna delivery is tested through save/reload and one-time sale settlement. Reserve-replenishment prices now respond to local coverage and Base Price Unit scaling (run #892: 82/82). | Expand controlled pricing tests across commodities and locations; verify catalogue Base Price Units are editable; test partial/rejected/cancelled trades and repeated settlement under changing local supply/demand. |
| ECON-03 | Physical colony growth and infrastructure provision | In progress | Design Amendment §3; Workbook §§4–8 | Controllers are physical-only. Capacity projects reserve existing local materials and progress with real workforce/time. Company-facing shortage fulfilment and physical infrastructure provision require wider acceptance. | No invented goods, workforce or capacity; reserve/consume only existing stock; wait for materials, workers, energy and support; test explainable growth/decline on Earth, Luna and Mars. |
| ECON-04 | Company-facing market demand and competitor parity | In progress | Design Amendment §4 | Run #928 proves repeated profitable Helios deliveries over a one-year seed. Beltline's tested remote raw-metal routes do not meet its configured margin after fuel and daily overhead, so it preserves stock and offers local mined goods for player collection; the physical player purchase/sale settlement is tested. AI firms no longer load unowned local stock without a route. | Sustain repeated routes for viable carriers; verify fuel procurement and return cycles, player/AI parity, changing local prices, operating reserves and multi-year behaviour. Resolve Beltline's intended commercial role without free fuel or loss-making dispatch. |
| SHIP-01 | Automatic paid refuelling | Open | MDD travel/logistics; Design Amendment §4 | Player expects docked vessels to top up automatically from local stock where configured; current behaviour is manual. | Refuelling purchases only available local refined fuel, debits the owning company once, respects tank capacity, price and affordability; no free or remote fuel. |
| PROD-01 | Luna metal production efficiency and realism | Open | Workbook §§4–6; player clarification | Player reports ~90% efficiency at 120 people. Metal efficiency is a 0–100% measure: 100% is full rated metal output; 0% is none. It is not CDL, development or population. | Inspectable metric; actual tonnes remain constrained by rated capacity, workforce, inputs, energy, machinery, deposit and operating conditions; Luna's start is justified by seeded conditions. |
| TEST-01 | Integrated economic/gameplay verification | In progress | Design Amendment §6 | Node 24 run #928 passes 84/84 tests, strict TypeScript and build. Coverage now includes repeated one-year Helios trade cycles, Beltline's loss-avoiding idle decision, a physical player collection from Beltline, and the no-carrier Luna shortage condition. | Complete multi-year Earth/Luna/Mars balance scenarios, broader trade rejection/partial/cancellation cases, real campaign migration and manual browser acceptance. |

## Baseline and documentation discrepancies

| ID | Area | Status | Evidence | Required resolution |
|---|---|---|---|---|
| BASE-01 | Main branch behind aggregate-economy candidate | Resolved 2026-12-05 | `main` now contains the extracted 2026-12-05 working-copy tree at `513a872d8880ce02321a7483bbdc92ae306386c9`. | Continue from current `main`; treat the earlier 0.7/0.8 PR branches as historical/superseded unless explicitly revived. |
| DOC-01 | MDD and runtime monetary model diverge | Open — identified 2026-12-05 | MDD §1; Design Amendment §§1–5 | The MDD says only commercial companies own money and prohibits a universal treasury. Runtime now has `centralCommitteeCredits`, `centralCommitteeTaxCollectedCredits`, committee-funded subsidies and a 5% sale tax paid to the Earth Central Committee. | Make an explicit design decision: amend the MDD/amendment to define the committee as a monetary exception, or remove the committee account, tax and funding flows. Update tests and all economic documentation consistently. |
| DOC-02 | Implementation Status requires refresh | Open — baseline promoted 2026-12-05 | `docs/IMPLEMENTATION_STATUS.md`; main commit `513a872d8880ce02321a7483bbdc92ae306386c9` | The status ledger still describes the prior aggregate-capacity/controller implementation and schema 19/20, while the promoted code has a different staged implementation and schema 25. | Reconcile the status ledger against the code now on `main`; distinguish implemented behaviour from historical stage notes and preserve remaining acceptance gaps. |
| DOC-03 | README stale | Open — identified 2026-12-05 | `README.md`; `src/sim/persistence.ts` | README describes a schema-20 migration and the prior Helios/Beltline commercial baseline. The promoted runtime uses schema 25 and has since changed its subsidy, tax and colony-controller model. | Rewrite the README's implemented-feature and verification claims to match the promoted source and run #938; do not carry forward obsolete Stage 11 claims. |
| DOC-04 | Workbook v1.0 absent from repository | Open | Workbook is available as a Project document but not yet versioned in repository docs. | Add a durable versioned reference/copy; preserve original content and annotate superseded finance rules through the amendment. |
| DOC-05 | Discrepancy register | In progress | Permanent register created during Stage 0. | Keep current at each implementation stage and link from Implementation Status. |

## 2026-12-05 baseline promotion audit

- The uploaded ZIP was unpacked into the repository root on a temporary integration branch. The ZIP file and temporary extraction workflow were removed before commit.
- `main` was fast-forwarded to `513a872d8880ce02321a7483bbdc92ae306386c9`; no force push or history rewrite was used.
- GitHub Actions run #938 passed 102/102 simulation tests, strict TypeScript checking and the Vite production build under Node.js 24.
- This is automated build/regression evidence only. Browser acceptance, design reconciliation and Alpha readiness are not claimed.
- Earlier PRs #11, #12 and #5 were made obsolete by the baseline replacement and closed as superseded. Their branches/history were retained.

### Newly recorded discrepancies

| ID | Area | Status | Design reference | Evidence / current finding | Acceptance criteria |
|---|---|---|---|---|---|
| ECON-07 | Earth Central Committee monetary actor | Open — identified 2026-12-05 | MDD §1; Design Amendment §§1–5 | `src/sim/types.ts` stores committee credits and cumulative tax; `src/sim/subsidies.ts` allows committee-funded mine subsidies; `src/sim/companySettlement.ts` applies a 5% tax to completed sales. This is a non-company monetary account and conflicts with the current company-only wording. | Decide whether the committee is an approved exception. If so, revise the authoritative design and monetary architecture. Otherwise remove the committee account/tax/subsidy funding path and its tests. |
| CTRL-01 | Colony controller removal versus documented architecture | Open — identified 2026-12-05 | MDD colony-autonomy direction; `docs/ARCHITECTURE.md` §§2–4; `docs/IMPLEMENTATION_STATUS.md` | The promoted source explicitly says the controller is removed: `src/sim/subsidies.ts`, `src/sim/projectCycle.ts`, `src/sim/procurement.ts` and `src/sim/engine.ts` describe market-posted wants and project rules “with no controller”. The architecture and status documents still describe `src/sim/colony-ai/` and controller execution, but that directory is absent from the promoted tree. | Decide whether the controller is intentionally retired or must be restored. Update the MDD/architecture/status or implement the agreed controller; do not describe removed behaviour as implemented. |
| DOC-06 | Save-schema version drift | Open — identified 2026-12-05 | `README.md`; `docs/ARCHITECTURE.md`; `docs/IMPLEMENTATION_STATUS.md`; persistence tests | `src/sim/persistence.ts` declares `CURRENT_SCHEMA_VERSION = 25`; tests explicitly cover schema 22 migrating to schema 25. README and architecture/status still describe schema 20. | Reconcile save-schema documentation with the actual migration code and test coverage. Record supported legacy versions and any migration limitations accurately. |

## Verified candidate foundations (not a claim of full gameplay completion)

- Aggregate productive capacities replace live facility-based production; legacy facility records remain only at the save-migration boundary.
- Production is constrained by workforce, energy, inputs, storage, maturation and finite extraction allowances.
- Population-scaled food and water demand follows the prior Workbook's 0.002 tonnes/person/day baselines for Luna; validate these in the redesigned model.
- Colony controller observation, forecasting, goals and project execution now use physical conditions only. Full growth behaviour and company-facing shortage fulfilment still require acceptance.
- Local market stock and project/freight/market reservations share physical stock; inter-location freight remains player/carrier-directed.
- Schema-20 migration strips obsolete colony finance and contract/project monetary fields while preserving physical state; legacy facility-to-aggregate-capacity migration remains a separate compatibility path.
- CI run #855 passed 113/113 tests, TypeScript and production build on the pre-amendment candidate. It is not evidence for the new design.

## Remaining implementation sequence

1. Expand configurable Base Price Unit and controlled local supply/demand price-response tests across commodities and locations.
2. Demonstrate repeated player/AI routes and sustained commercial competition across both seeded companies, including returns and operational failure.
3. Run seeded multi-year Earth, Luna and Mars balance scenarios and inspect survival, growth, CDL, stock and finite-deposit conservation.
4. Complete a company-side passenger/workforce transport design without any colony account.
5. Validate real pre-schema-20 campaign saves and browser save/reload acceptance.
6. Resolve automatic paid fuel top-up and Luna metal-efficiency reporting discrepancies.

## Change log

- **2026-11-30 — Stage 0 recovery audit:** Register created on the aggregate-economy candidate. Recorded baseline, playtest issues and documentation drift.
- **2026-12-01 — Colony finance removal agreed:** Added ECON-01–04 and the design amendment.
- **2026-12-01 — Stage 9 implementation:** Integrated company-only settlement, removed runtime colony finance/procurement/project-funding dependencies, added schema-20 retirement of legacy money/escrow, aligned controller/CDL/UI, and passed 79/79 simulation tests plus TypeScript/build on Node 24 (run #881).
- **2026-12-01 — Documentation reconciliation:** Updated MDD, architecture, README, Implementation Status and this permanent register. Runs #882 and #883 passed both CI jobs; PR #12 remains unmerged.
- **2026-12-01 — Stage 10 commercial loop:** Added end-to-end player Earth–Luna buy/load/save/reload/travel/sell coverage, arrival sale ledger recording, local-scarcity reserve pricing and a seeded Helios Freight route. Node 24 run #892 passed 82/82 tests, strict TypeScript and production build.
- **2026-12-01 — Stage 11 sustainable commercial checks:** Prevented AI buy orders from consuming unowned local stock without a route; allowed previously purchased cargo to enter the AI route planner; proved repeated Helios deliveries, Beltline's no-loss decision and a physical player collection from Beltline. Node 24 run #928 passed 84/84 tests, strict TypeScript and production build. Beltline's autonomous remote-export economics and fuel loop remain open.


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
| AI-05 | Observable competitor freight and trade activity | Partially demonstrated | Design Amendment §§2, 4 and 7 | Run #928 proves Helios completes repeated profitable remote deliveries over one year. Beltline's automatic export candidates fall below its minimum margin after fuel and overhead, so it retains local stock; a player buy order and vessel collection settle a real Beltline sale. AI purchase orders no longer consume unowned stock without a destination. | Establish the intended Beltline business model and fuel-supply loop; verify repeated cycles when a physically supplied, profitable opportunity exists; keep all trades tied to real stock, local prices, vessels, fuel and company accounts. |

### Retained player-observed issues

- Ships should automatically top up fuel from locally available company-accessible reserves, subject to available stock and company credits.
- AI competitors show insufficient observable economic activity.
- Luna's metal-production efficiency should be an inspectable 0–100% measure: 100% is full rated output before workforce, energy, machinery, inputs and deposit constraints.
- Essential food consumption must follow the Workbook baseline of 0.002 tonnes per person per day (subject to configuration); continue checking actual stock changes against population and simulation interval.
- Keep previously recorded survey-time display and freight/logistics concerns open until validated; do not infer survey duration while that system is intentionally unconfigured.

