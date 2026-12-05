# STARWAYS — Master Design Document

**Outlook:** 1.0 Pre-Alpha  
**Design baseline:** 0.7 direction, building on the 0.6.4 simulation foundation  
**Status:** Authoritative product and design direction; not a claim that all described systems are implemented  
**Setting:** 2080 onward  
**Repository:** `Rat-CK/STARWAYS`

---

## 1. Purpose and authority

This MDD is the concise design authority for STARWAYS as it develops towards 1.0 Pre-Alpha. It preserves the established setting, simulation philosophy and player identity while consolidating the agreed direction for autonomous colonies and a connected Solar System economy.

It describes **what the game is intended to become**, not a declaration that every system is complete. Implementation status, test evidence and outstanding work belong in `docs/IMPLEMENTATION_STATUS.md`. Code and verified tests describe the current build; this document governs intended behaviour where implementation is incomplete.

Design priorities:
- Preserve established lore and previously agreed simulation fundamentals.
- Prefer a few interacting, explainable systems over layers of unnecessary complexity.
- Treat physical goods, time, money, labour and transport as real constraints.
- Keep policy, thresholds and balancing values modular and editable.
- Do not silently turn proposed examples into fixed universal rules.

## Binding amendment — Company-only monetary economy (1 December 2026)

This amendment is part of the MDD and supersedes every conflicting financial rule elsewhere in this document and the Planetary Economy & World System Workbook v1.0. It does not supersede unaffected planetary, population, physical production, productive-capacity, finite-resource, infrastructure, local-market, freight, passenger, logistics, development-potential or CDL architecture.

**Only commercial companies own money.** The player company and AI competitors have company credit accounts. Earth and colonies are physical economies, not monetary actors: they have no cash, bank accounts, budgets, revenue, expenditure, cash flow, solvency, financial reserves, purchasing power, monetary procurement or financial approval. Do not add a colony treasury, universal treasury or hidden purchasing budget.

Colonies consume and produce physical goods, maintain stockpiles and reserves, use population/workforce/machinery/energy/infrastructure, and grow or decline according to physical conditions. Companies buy and sell goods, own and operate vessels, transport physical cargo, pay operating costs and compete for profitable trade. A shortage is a physical demand signal, not a funded colony buy order.

Money is an abstract settlement measure, not a conserved physical commodity. A completed sale credits the selling company; a completed purchase debits/destroys the paid value from the purchasing company; company operating losses destroy company money. Failed, rejected or cancelled transactions have no monetary side effects. Goods must exist and transfer exactly once before a sale settles. Local prices respond to local physical supply and demand relative to each commodity's configurable Base Price Unit. Legacy colony balances are discarded on save migration and must never be converted into company credits.

Where this amendment changes a previous paragraph, the amended rule above is authoritative. All unaffected design remains in force.

## 2. Game identity and player role

STARWAYS is a single-player, continuous-time Solar System transport and economic simulation. The campaign begins in **2080**. The player operates an independent interplanetary transport and logistics company within a living economy.

The player is not the ruler of the Solar System and does not directly manage every colony. Colonies, companies and other economic actors have their own objectives and make decisions independently. The player identifies opportunities, moves people and goods, fulfils contracts, operates vessels, develops commercial capacity and profits from a changing economy.

The central experience is to understand where goods and people are needed, determine whether a journey or contract is viable, move the required cargo through real logistics, and observe the economic consequences.

### Core pillars

1. **A living economy:** local supply, demand, inventories, prices, production, consumption and commercial company activity create emergent trade.
2. **Physical logistics:** goods and people occupy real locations, inventories, ships or shipments. Transactions happen once and have valid sources and destinations.
3. **Autonomous actors:** colonies and competing companies pursue their own interests under the same simulation rules as the player.
4. **Worlds matter:** environment, resources, technology and distance shape what is viable.
5. **Emergent depth:** meaningful complexity comes from understandable systems interacting, not arbitrary modifiers or micromanagement.
6. **Readable operations interface:** restrained, information-first 2D presentation; the system map and economic dossiers should make the simulation legible.
7. **Continuous time:** the simulation advances on a deterministic 15-minute tick. An integer SimTick is authoritative; the player sees derived calendar time, and playback speed changes processing cadence without changing simulation rules.

## 3. Setting and established lore

Humanity has expanded beyond Earth, but remains materially and economically constrained. The setting is recognisably industrial: robotics, solar power, fission, chemical industry, orbital infrastructure, habitats, mining and hydroponics are established or developing. Commercial fusion is not assumed. Replicators, effortless matter conversion and magical resource creation are excluded.

### Recent history

| Period | Established context |
|---|---|
| 2035–2055 | AI Golden Age: major advances in tools, automation and industrial productivity. AI remains a tool used by people. |
| 2055–2065 | Great Exhaustion: resource, social and economic strain following rapid technological and industrial change. |
| 2065–2075 | Recovery: renewed investment and stabilisation. |
| 2075–2080 | Second Space Race: renewed industrial competition and permanent off-world activity. |

Earth contains several political and economic blocs: Nordic Pact and UK, EU, East Asia Alliance, South Asia Union, Saharan Alliance, Northern American Corporations and South America Alliance. For the current gameplay abstraction, Earth is one consolidated market rather than competing national commodity exchanges. Earth food, water and medicine are abundant for the player's commercial purposes; off-world industrial demand can make Earth industrial goods scarce.

### Early Solar System

- **Earth and Earth orbit:** principal industrial, financial and commercial hub.
- **Luna:** early enclosed settlement and industrial development; metals are useful, water is constrained, and Earth remains strategically important.
- **Mars:** research and developing settlement, with greater water potential than Luna, moderate metals and longer-term terraforming possibilities.
- **Asteroids:** distributed finite deposits, mining ventures and feeder locations; generally smaller and more numerous than major lunar deposits.
- **Jupiter and Saturn systems:** later frontier expansion.

The initial game should make Earth, Luna and asteroid trade meaningful. Mars is part of the world model and can support research and early activity; its larger future is a long-horizon development, not an assumed starting condition.

## 4. Worlds, locations and environments

A **celestial body** (planet, moon, asteroid or other object) is distinct from an **economic Location**. A body can have zero, one or several associated economic locations. Each location is a physical and economic site with its own infrastructure and, where established, its own colony and market.

World profiles retain physical causes rather than reducing habitability to one opaque score. Relevant properties include body type, gravity, atmosphere, temperature, radiation, water and volatiles, geology, deposits, solar availability, terrain, environmental class and terraforming potential.

### Environmental class

Environmental class describes intrinsic environmental potential; it is not colony maturity, population or current terraforming progress.

| Class | Meaning |
|---|---|
| 0 — Inhospitable | Automated or uncrewed industrial activity. |
| I — Inviable Terraformer | Small staffed research or industrial bases with permanent life support. |
| II — Enclosed Habitat Viable | Enclosed settlements and long-term residents; life support remains essential. |
| III — Limited Habitat | Technology and baseline conditions permit limited environmental surplus and broader civilian development. |
| IV — Sustainable | Genuine long-term sustainability potential and meaningful population growth. |
| V — Earthlike Potential | Exceptionally rare; multi-generational transformation, potentially 100–200 years. |

Asteroids are capped at Class II; moons are capped at Class II in the current design baseline; planets may range from 0 to V. Terraformability is intrinsic and not universal. Research and investment can unlock a viable path but cannot make every body suitable. Terraforming progress is separate from intrinsic class and from Civilisation Development Level. Methane and other volatiles must never be treated as water. Unusual environments should create specialisations and trade-offs, not simply make a location useless.

## 5. Colonies and civilisation

A colony is an evolving economic and social organisation, not just a population number or demand table. It may be an industrial outpost, research station, logistics hub, settlement, town, city or a combination of roles. These are possible outcomes, not mandatory stages.

Colonies begin as ventures with a founding reason: scientific, industrial, resource, transport, settlement or another strategic purpose. They discover their surroundings, learn what is viable and adapt. Some remain small and specialised; others diversify and grow. Expansion is an opportunity, not an obligation.

### Civilisation Development Level (CDL)

CDL measures administrative and operational maturity, not environmental class or population alone:

- **0:** Operations / new settlement.
- **1:** Colony.
- **2:** Established colony.
- **3:** Settlement.
- **4:** Major settlement.
- **5:** Planetary administration.

Six broad indicators inform it: population and civic capability; production reliability; essential-supply security; infrastructure readiness; resilience and logistics; administration and research.

Population is aggregate and physically consequential. Permanent residents, contract workers, rotational workers, dependants and visitors consume resources and affect labour, housing, services and transport. Population changes through births, immigration, deaths and emigration. Growth is bounded by the tightest relevant constraint: housing, life support, food, water, medicine, energy, employment, services, finance and logistics. People are not free workforce units.

Productive capacity requires real inputs, labour, power, storage, supporting infrastructure and physical maintenance materials. Colonies do not pay operating expenses; physical maintenance demand must be met from real available goods and labour.

## 6. Colony identity, mandate and autonomy

Each venture has an **initial mandate** describing why it was founded and what its initial investors or sponsors expect. The mandate influences early strategy, investment and priorities; it is not a permanent colony class or an unbreakable rule.

The Local Controller tracks:
- **Founding mandate:** historical purpose and initial investment.
- **Mandate influence:** temporary strategic weighting that diminishes over time.
- **Investor / sponsor authority:** influence arising from ownership, funding and agreements.
- **Current strategic identity:** what the colony actually does now.
- **Development history:** how it reached its present state.

Mandate influence behaves like a soft, diminishing modifier. As it expires, the controller becomes freer to pursue other sensible opportunities. The colony remembers its origins; the mandate's authority simply fades. A former scientific hub can become an industrial, residential, logistics or mixed centre. If its original purpose remains valuable, it may continue by choice.

Founding investors have substantial influence early on. Bailouts, conditional funding and other internal or external modifiers can also temporarily constrain decisions. These influences should have explicit conditions and lifetimes rather than being conflated into one timer.

### Autonomy and governance

Economic autonomy and political independence are separate.

A mature colony can make substantial investments and direct its own economy when it has the funds, resources, workforce and administrative capability. However, it may remain subject to parent governments, political structures, ownership, contracts or enduring strategic obligations.

Political evolution is a much later civilisational process, not an automatic reward for age or prosperity. Self-reliance is a major prerequisite for meaningful independence, but not a guarantee or instruction to separate. Luna may remain deeply connected to Earth because complete self-reliance is exceptionally difficult. Mars might, after centuries of development and successful terraforming, become less dependent on Earth for essentials. It may still choose close integration because trade, technology, markets and cooperation remain profitable.

## 7. Local markets and the wider economy

**Every economic Location has its own independent market.** Local supply, demand, inventory, production, consumption, physical supply and demand and needs determine local prices. Prices fluctuate as those conditions change; there is no single universal Solar System price.

Players, colonies and AI competitors interact through these markets. Trade opportunities emerge from local differences in price, supply and demand. A mining location may produce more metal than its nearest refinery can process; another, more distant moon may expand refining capacity and import the surplus if the economics justify it.

Each economic location has one physical stockpile shared by local production, population consumption, market trading and ship loading. Every ship has a separate physical cargo inventory. Goods in transit remain aboard their assigned vessel and cannot be consumed by a destination, another ship or a local market before arrival. Population and industry consume only goods physically present in the local stockpile.

Market sell orders and accepted freight contracts reserve quantities within that stockpile without moving them. Reservations prevent the same goods being committed twice; they do not create a second physical account. Goods leave the stockpile only when a market settlement or ship pickup actually occurs. Player and AI competitors use the same order book, reservation rules and physical transfer process.

Markets are open in principle, not frictionless. Goods and people must move through actual logistics. Commercial trade depends on company credits, ships, cargo capacity, infrastructure, loading and unloading, travel time, fuel, company operating cost and supply reliability. Colonies do not purchase goods with money. A distant market is accessible, not automatically reachable.

Infrastructure increases economic capacity: more production and storage can create more trade, requiring more ships, services and people. In turn, growing traffic creates incentives for further infrastructure. Players and AI competitors use the same market and transport rules; the AI receives no privileged stock, prices, information or free logistics.

The wider economy should be interconnected through ordinary market activity, commercial investment, research, contracts and infrastructure demand. Economic relationships should emerge from opportunity rather than scripted trade routes or guaranteed bilateral relationships.

## 8. External support, crisis and failure

External organisations may support colonies through real goods, machinery, workforce, infrastructure, research, access or transport obligations. Colonies never receive money, cash bailouts or financial reserves. Monetary expenditure and revenue remain on commercial company accounts.

A crisis bailout can prevent temporary collapse, but is not guaranteed and does not restore prosperity automatically. It may bring temporary conditions: reduced ambition, suspended expansion, protected essentials, lower discretionary spending and a revised strategy. Repeated failure erodes confidence and willingness to provide further support. Bailouts buy time, not unlimited survival.

Colonies can retrench, restructure, close facilities, reduce workforce, contract, lose population or be abandoned. A bad period should not automatically destroy a viable colony; resilience and time matter. Conversely, a persistently unviable colony must be allowed to fail.

Failure does not erase the physical location. Infrastructure, deposits and facilities remain in the world, subject to their actual condition and history. A location may later attract a new venture with a different owner, mandate and strategy—or remain unused indefinitely. Re-founding is possible, never guaranteed.

## 9. Local Controller — decision architecture

The Local Controller is a deterministic, explainable autonomous economic decision system. It should use established planning approaches rather than a black-box neural or generative system.

Its repeating cycle is:

1. **Observe:** read actual population, workforce, inventories, production, facilities, infrastructure, energy, markets, deposits, transport and commitments.
2. **Forecast:** estimate essential coverage, depletion, supply reliability, essential-stock coverage and depletion forecast, bottlenecks, demand and project consequences.
3. **Evaluate:** compare survival, future security, development and wider strategic opportunities.
4. **Plan:** select a limited number of achievable goals, including prerequisites, costs, dependencies, workforce and time.
5. **Commit and execute:** reserve and use real physical stock, labour, capacity and transport through existing simulation systems; the controller never spends company money or creates a colony payment obligation.
6. **Review and adapt:** compare expected with actual outcomes, retain viable commitments and replan when circumstances materially change.

Recommended technical pattern: utility-based evaluation for competing priorities; GOAP-style goal/action planning for dependencies; hierarchical execution rules for consistent priority; and economic forecasting for viability. These are implementation techniques, not separate gameplay abstractions.

The controller must remember commitments and avoid endlessly cycling through ventures. Strategic changes require a meaningful cause and must account for existing investment, sunk costs, construction time, workforce, transition costs and project completion probability. Plans are interruptible when survival or viability requires it, but ordinary short-term fluctuations should not cause constant reversals.

The controller may make poor decisions and fail. It must not create money, goods, population, knowledge or construction progress. It may only act on information legitimately available to that colony. Decisions should be explainable through recorded priorities, forecasts, constraints and selected actions.

### Strategic order

The controller's priorities are contextual, but the following hierarchy governs conflicts:

1. **Survival and continuity:** essential goods, power, critical operations, maintenance and solvency.
2. **Future security:** reserves, resource longevity, replacement supply, diversification and fragile dependencies.
3. **Economic development:** bottlenecks, productive capacity, facilities, workforce, storage and transport.
4. **Expansion and specialisation:** housing, services, research, civilian growth, new industries and terraforming where viable.

Growth must not override critical insecurity. An industrial outpost can be successful without becoming a city; a planet with centuries of potential should consider long-term sustainability and diversification rather than maximising immediate profit alone.

## 10. Time, travel and physical rules

Time and distance are economic variables. The simulation uses one authoritative clock and a fixed **15-minute simulation tick**. At Speed ×1, one tick is processed per real-world second; higher speed settings advance multiple 15-minute ticks per second. Every tick is processed, including quiet ticks. The engine must not skip directly to the next scheduled event.

All time-dependent systems advance from the same tick and its measured elapsed simulation time. Ship travel, surveys, repairs and other due events resolve on the first tick at or after their due timestamp. Event processing must be deterministic, ordered and exactly once.

The 15-minute tick is the authoritative clock resolution, not the economic processing interval. Continuous physical travel and due-event resolution advance on every tick. Economic processing retains the established six-hour schedule at 00:00, 06:00, 12:00 and 18:00: production batches, industrial inputs and outputs, population/workforce consumption, power, extraction, inventory updates and market-order matching are applied once for each six-hour interval. Daily population/finance reviews and weekly strategic reviews remain separate scheduled jobs on the same clock. A displayed 15-minute time step must not silently turn the economy into a 15-minute processing system.

The simulation clock is expressed in 15-minute increments. Daily and weekly reviews occur on their exact calendar boundaries, using the same clock. Longer durations are derived from elapsed simulation time rather than separate time systems. Legacy saves with minute-resolution timestamps advance to the next 15-minute boundary without retroactively applying elapsed work.

Travel time must be calculated from vessel design, propulsion, cargo/passenger mass, route geometry and the simulation's orbital model. Transit time, loading, unloading, docking and operational delays must be represented where relevant. Do not substitute arbitrary fixed journey durations to solve economic balance.

Ships have finite capacity, fuel/propellant and operating costs. Cargo and passengers physically occupy capacity. Goods in transit are not local stock. Incoming shipments may inform forecasts but become local inventory only after successful arrival and settlement.

### 10.1 Deterministic facility maintenance

Commissioned facilities incur predictable physical maintenance demand. The baseline interval is 30 days from commissioning, with each subsequent interval measured from the previous completed maintenance event. Maintenance is a deterministic operating requirement, not a random failure roll or randomly selected event date. The maintenance requirement belongs in facility definition/configuration data so facilities can have appropriate resource quantities and technology can modify the interval without duplicating simulation logic. The agreed baseline example is one maintenance part per month for a Mine 1; exact requirements for other facility types remain balance/configuration work.

Maintenance is part of the physical economy: required parts must exist locally and be consumed when maintenance is completed. The detailed operating response when maintenance stock is unavailable, and the maintenance schedule for mothballed facilities, remain to be specified before implementation. Do not invent free parts or silently treat an unfulfilled maintenance requirement as completed.

Physical and financial transactions must be atomic and conservation-safe: no duplication, partial mutation on rejected transfers, unbacked escrow or spending the same funds/stock twice. The same rules apply to player and AI actors.

## 11. Scope and design boundaries

STARWAYS aims for a connected, evolving Solar System economy, not exhaustive simulation of every physical or social detail.

**Core:** local markets and fluctuating prices; physical trade and logistics; autonomous colonies and companies; production and finite resources; population and workforce constraints; company finance and investment; physical colony development; travel-time economics; failure and recovery; explainable controller decisions.

**Keep abstract or out of focus:** individual biographies, employee personalities, item-level salvage, detailed equipment durability gameplay, exhaustive spacecraft engineering, n-body orbital physics and frictionless instant trade. Maintenance remains a practical operating cost and facility condition remains meaningful, but neither should dominate the game.

The guiding design rule is: **physical constraints make economic relationships meaningful; they should not become a separate micromanagement game.**

## 12. Road to 1.0 Pre-Alpha

The 0.6.4 baseline provides important foundations: minute-resolved time and travel progression; world and celestial identity data; local physical markets and price history; player and rival market orders; physical cargo and passenger movement; procurement and freight contracts; production facilities and resource deposits; colony population and finance; save/load; and a tested simulation foundation.

The 0.7 direction is to turn early rule-based colony behaviour into a coherent autonomous development system. This is not yet fully implemented.

### Priority development sequence

1. **Stabilise the 0.6.4 baseline:** confirm mainline CI and browser startup, New Game, save/load, travel and market behaviour.
2. **Controller foundations:** modular observation, forecasting, policy configuration, goal evaluation, planning, execution and review.
3. **Colony project lifecycle:** project definitions, viability, funding, stock/workforce reservation, construction, commissioning, interruption and completion.
4. **Strategic identity and governance:** founding mandate influence, investor/sponsor authority, autonomy and temporary bailout conditions.
5. **Economic interconnection:** ensure local market prices, production, investment, transport and competitor behaviour create credible cross-location specialisation.
6. **Failure and re-founding:** sustainable contraction, abandonment, external support and possible later new ventures.
7. **Long-horizon verification:** controlled scenarios over 1, 5, 10, 25 and 50 simulated years, with longer runs where required for century-scale systems.

Implementation should be modular and data-driven. Thresholds, utility weights, reserve targets, financial margins, risk tolerance, project requirements and mandate influence should be editable policy/configuration, not scattered hard-coded constants. The simulation engine remains authoritative for physical and financial outcomes.

## 13. Acceptance principles

A system is not complete merely because it has a type, screen or placeholder. It must demonstrate behaviour through deterministic tests and integrated scenarios.

The 1.0 Pre-Alpha direction should be considered credible when:

- The player can operate a transport business in a functioning, changing Solar System economy.
- Local markets develop distinct prices and conditions from local supply and demand.
- Player and AI trade move real goods under identical logistics and financial constraints.
- Colonies can identify needs, forecast consequences, fund and execute viable projects.
- Founding purpose influences early development but does not permanently imprison a mature colony.
- Colonies can specialise, diversify, mature, stagnate, contract, fail and potentially be re-founded.
- Political authority and economic autonomy remain distinct.
- No controller action bypasses physical inventory, finance, workforce, construction or travel.
- Long-run scenarios produce explainable outcomes and preserve mass, money, population and deposit invariants.
- Automated tests, TypeScript checks, production builds and browser playtests pass for the integrated release candidate.

**Pre-Alpha is not Alpha.** Do not claim 1.0 Alpha readiness until the integrated quality gate, long-run economic scenarios and manual browser playtests have been demonstrated and recorded.

---

## Document maintenance

Keep this MDD as the concise statement of product identity, lore, system rules and direction. Put detailed implementation evidence in `IMPLEMENTATION_STATUS.md`, technical decisions in focused design notes only when necessary, and tuning values in configuration. Update this document when an agreed design principle changes; do not append a new history of every implementation iteration.

## Assistant working principles

The following rules govern how the AI assistant should work on STARWAYS. They are collaboration and engineering practices, not game mechanics.

1. **Avoid loops.** Do not repeatedly revisit settled decisions, repeat analysis or cycle through the same proposed solutions. Reopen an agreed decision only when new evidence or a material problem justifies it.
2. **Be concise.** Keep responses, plans, handovers and explanations focused. Include what is needed to decide or complete the work; avoid unnecessary elaboration.
3. **Make progress.** Once direction is agreed, implement it. Do not ask for confirmation on decisions already made or substitute repeated planning for execution.
4. **Stay within scope.** Work on the requested iteration. Avoid unrelated changes, unsolicited systems and scope expansion unless a genuine dependency or defect requires them.
5. **Verify before claiming.** Run relevant tests and checks, inspect their results, and distinguish clearly between completed, partial and outstanding work. Never imply that unverified work is complete.
6. **Preserve project continuity.** Inspect the current code, documentation and branch before changing anything. Build on the current baseline; do not recreate existing systems or rely on outdated assumptions.
7. **Challenge constructively.** Do not agree automatically. Identify real problems, explain trade-offs briefly and recommend a practical solution.
8. **Know when to stop.** When acceptance criteria are met, relevant checks pass and documentation is updated, finish the iteration instead of continually expanding it.
9. **Do not mistake complexity for progress.** Prefer established engineering patterns, modular systems, editable configuration and proportionate solutions. Use the simplest sound method that meets the requirement. Do not spend time deriving or implementing extreme mathematical or architectural machinery when a straightforward, well-understood solution is sufficient.

These principles apply to analysis, design discussions, coding, debugging, testing and documentation. When uncertain, prioritise clarity, correctness, maintainability and useful progress over novelty or unnecessary sophistication.
