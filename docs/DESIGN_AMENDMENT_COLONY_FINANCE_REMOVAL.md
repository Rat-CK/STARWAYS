# STARWAYS Design Amendment — Colony Finance Removal

**Status:** Agreed design; supersedes conflicting colony-finance rules in MDD 1.0 Pre-Alpha and Planetary Economy & World System Workbook v1.0.
**Agreed:** 2026-12-01
**Implementation baseline:** PR #12, `feature/0.8-aggregate-productive-capacity`. This amendment records intended behaviour; it does not claim implementation is complete.

## 1. Core rule

Colonies and celestial economic locations do not own or use money. Transport and commercial companies are the only monetary actors. Remove colony bank balances, operating funds, committed funds, available capital, colony revenue, colony expenditure, payroll accounting, financial escrow, and colony-funded procurement or projects.

Colonies remain full physical and social economic systems. They have population, workforce, demand, production, productive capacity, physical inventories, infrastructure, research/development state, and the ability to grow, stagnate, specialise, contract or fail.

## 2. Prices and monetary settlement

Every tradable good has an editable base price unit. Each local market derives a local price from that base price and local supply/demand conditions. Local prices are independent and may differ between locations.

Money is an abstract commercial settlement measure, not a conserved physical commodity:
- At a completed sale, the selling company's account is credited with the sale value; the corresponding money is created at that point.
- At a completed purchase, the purchasing company's account is debited by the purchase value; the corresponding money is destroyed at that point.
- Company operating losses and other defined monetary losses destroy money when incurred.
- No colony receives, holds, earns, spends, borrows or transfers credits.
- Rejected, cancelled or incomplete transactions must not create or destroy money.
- Physical goods still transfer exactly once from a valid source to a valid destination. Monetary creation never creates goods, inventory, cargo, capacity or demand fulfilment.

The implementation must define transaction direction consistently so a purchase and sale are not double-counted as two independent sources of money. The company ledger records the monetary side of each completed transaction; physical inventory records the goods side.

## 3. Colony operation and growth

The colony controller is driven by physical observations and constraints, not financial health or budget:
- population needs and stock coverage;
- workforce availability and capability;
- productive capacity, actual output and input requirements;
- energy, storage and infrastructure;
- finite deposits and resource longevity;
- local physical inventories and known incoming shipments;
- research, development and construction prerequisites.

Colonies grow when conditions and delivered resources support growth. They do not purchase goods with money. Goods needed by a colony enter its physical stock through production, player/competitor delivery, or another explicitly modelled physical source. A shortage cannot be solved by an unfunded or teleporting buy order.

Infrastructure is a physical asset. Its provision requires real materials, labour, time, capacity and physical delivery. It may be built by a company, sponsor, player or colony workforce under explicit ownership/commissioning rules, but must not be paid for from a colony bank account. The ownership and contract model must not be invented as a shortcut; retain only existing supported mechanisms until the detailed provision path is implemented.

## 4. Companies and competition

Player and AI transport companies use the same monetary and physical transaction rules. They own money, ships and cargo; buy goods at local prices; transport goods physically; sell goods at destination prices; and pay operating costs. Commercial profit comes from the difference between realised sales and purchase/operating costs.

Company-to-company transactions and market settlement must use the same accounting rules. No AI company receives free money, goods, fuel, ships or privileged market access.

## 5. Removal and migration

Retire colony finance as a gameplay mechanic, not merely as a hidden UI field. Remove colony finance from controller decisions, procurement, project approval, contracts, market settlement, CDL assessment, save state and UI wherever it exists.

Existing saves require an explicit schema migration: discard obsolete colony monetary balances and commitments without converting them into company money or physical stock. Preserve population, goods, capacities, projects and other non-financial state. Do not silently mint company credits from retired colony balances.

## 6. Required verification

Tests must demonstrate:
1. Colonies have no monetary account or monetary decision dependency.
2. A company selling goods receives the correct local sale value at settlement.
3. A company buying goods is debited correctly; money is destroyed once.
4. Failed, rejected and cancelled trades have no monetary or physical side effects.
5. Supply/demand changes local prices relative to configured base price units.
6. The same rules apply to player and AI companies.
7. Goods, population, deposits, capacity and cargo remain physically conserved.
8. Colonies consume, produce, develop and change population from physical conditions without colony finance.
9. Save migration removes legacy colony finance without creating money or goods.
10. Infrastructure and growth cannot appear without the required physical inputs, labour, time and delivery.

## 7. Implementation sequence

1. Introduce and test the explicit company monetary settlement boundary while retaining physical transaction atomicity.
2. Remove colony financial state and all controller/market/procurement/project dependencies on it.
3. Replace colony-funded procurement/contracts with physical demand and company-facing market opportunities under the agreed market model.
4. Rework infrastructure provision without colony cash.
5. Migrate persistence and remove obsolete UI/finance displays.
6. Run full simulation tests, type-check, production build and long-run conservation scenarios; update Implementation Status and discrepancy register.

This is a cross-cutting economic migration. Do not claim completion until the integrated acceptance tests pass.
