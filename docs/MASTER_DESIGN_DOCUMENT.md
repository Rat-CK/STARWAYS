# STARWAYS — Master Design Document

**Version:** 1.0  
**Project build target:** 0.5.5 — Bundled Alpha Overhaul  
**Document status:** Authoritative design baseline for implementation  
**Date:** 29 November 2026  
**Repository:** `Rat-CK/STARWAYS`  
**Design reference study:** Prosperous Universe (official site, APEX Handbook and publicly documented FIO ecosystem)

---

## 0. Purpose and authority of this document

This document consolidates the STARWAYS design decisions made across the project's design discussions and the findings from the Prosperous Universe research review. It is the source of truth for the 0.5.5 overhaul and the implementation work that follows it.

The user should not have to repeat or re-approve the established fundamentals. Where a rule is explicitly recorded as agreed below, implementation should follow it. Numerical values that were discussed as examples, proposed balances or initial test baselines are identified as **provisional**; they may be tuned during simulation testing without reopening the underlying design principle.

The existing 0.5 build is a preserved stepping stone. It is not the finished game, and this document does not redefine it as complete. Development for 0.5.5 should proceed on a separate branch from the tested 0.5 branch. Do not overwrite or silently rewrite the preserved 0.5 test build.

### 0.1 What this document must achieve

- Preserve the core design: a player-operated interplanetary transport company inside a living Solar System economy.
- Specify the major interconnected systems: worlds, environments, colonies, population, industry, physical goods, local demand, purchasing, markets, AI companies, fleet operations and time.
- Define the minimum complete gameplay loop that makes an Alpha build worth playing.
- Provide implementation rules, invariants, acceptance criteria and test scenarios so that coding can proceed without another multi-day design workshop.
- Distinguish established decisions from provisional balance numbers and later expansion ideas.

### 0.2 Design status vocabulary

| Status | Meaning |
|---|---|
| **Established** | A core design decision already made and to be implemented. |
| **Baseline** | A concrete starting value or example that should be used unless implementation testing proves it needs adjustment. |
| **Provisional** | A proposed number, formula or detail that needs balancing, but does not require a new design conversation before implementation. |
| **Alpha simplification** | A deliberately simplified implementation of an agreed system. It must still produce the intended gameplay effect and must not be a blank placeholder. |
| **Later expansion** | A feature outside the minimum 0.5.5 playable scope. It must not be confused with a missing core requirement. |

---

# PART I — PRODUCT VISION

## 1. Game identity

STARWAYS is a single-player, continuous-time Solar System transport and economic simulation beginning in **2080**. The player owns an independent space transport and logistics business. The player is not the government, ruler or direct manager of every colony.

The wider system develops independently. Colonies employ people, purchase goods, operate facilities, develop infrastructure, respond to shortages, invest in expansion, contract external labour, commission surveys and sometimes decline. Other commercial companies compete for freight, trade and industrial opportunities. The player makes money by identifying and serving the needs of this changing economy.

The player may eventually diversify into related commercial activity, but the central identity remains transport, trade and logistics within an economically simulated Solar System.

## 2. Core pillars

1. **A living economy.** Locations have real inventories, demand, production, consumption, reserves, finances and constraints. Economic activity must be caused by the simulation, not by arbitrary background stock changes.
2. **Physical goods and logistics.** Material exists in a specific location, company inventory, warehouse, shipment or ship hold. A sale, purchase, loading operation or arrival must move or transfer the correct physical quantity exactly once.
3. **Independent colonies.** Colonies are actors with their own needs and priorities. They are not static demand tables and are not controlled by the player.
4. **Worlds matter.** A body's physical environment and resources shape what is possible, what it costs and what kind of economy can emerge there.
5. **Commercial choice.** The player can buy, sell, carry cargo, fulfil contracts, transport passengers, establish routes, invest in ships and choose where to operate.
6. **Emergent complexity from understandable rules.** The simulation should be deep because several simple systems interact. Avoid unnecessary employee personalities, opaque modifiers and layers of management that do not create meaningful decisions.
7. **An information-first interface.** Flat 2D, readable, restrained, operational. The interface should feel like a commercial command system rather than a decorative space-game dashboard.
8. **Time that flows naturally.** The displayed simulation clock is fluid and minute-resolved. Internal economic processing uses fixed six-hour intervals without making time jump in visible blocks.

## 3. Design influences and boundaries

STARWAYS takes useful design principles from:

- **Aurora 4X:** systemic causality, logistics, resources, production and a universe that can be reasoned about.
- **Interstellar Transport Company:** the commercial focus on transport networks and operating a carrier business.
- **Distant Worlds 1 and 2:** autonomous economic actors and an economy that continues beyond the player's direct control.
- **EVE Online:** local markets, contracts, physical logistics, trade opportunities and the idea that location and delivery matter.
- **Elite Dangerous:** the legibility of local supply, demand, markets and shipping opportunities.
- **Prosperous Universe:** a coherent company-management interface, supply chains in which facilities need inputs and labour, the separation between market exchange and negotiated contracts, and repeatable ship routes.

These are design references, not templates to reproduce. STARWAYS is not an MMO, does not rely on a human-player-driven economy, and does not require subscription-gated systems. It must simulate non-player companies and colonies capable of generating trade opportunities in a self-contained game.

## 4. The intended player experience

The player should be able to open the game, inspect the state of the Solar System, identify a market imbalance or transport opportunity, make a commercial decision, operate one or more vessels, and see the economic consequence of that decision.

A satisfying early loop is:

1. Inspect local market conditions and colony needs.
2. Compare prices, demand, stock coverage, supply and available freight work.
3. Buy goods or accept a shipment contract.
4. Plan a route and load a ship within its mass and handling limits.
5. Travel, refuel or wait where required.
6. Deliver goods or passengers; the destination accepts only what it can use or store.
7. Receive payment and update the relevant contract or market transaction.
8. Review profit, time, fuel and future demand.
9. Reinvest in better ships, capacity or more reliable routes.

As the simulation matures, the player should see demand shift as colonies expand, facilities fail, deposits decline, industrial chains develop and competitors respond.

---

# PART II — THE SOLAR SYSTEM AND ITS WORLDS

## 5. Setting and start conditions

The game begins in 2080. Humanity has expanded beyond Earth, but remains recognisably industrial and constrained by energy, materials, transport time, labour and capital. Robotics, solar power, fission, chemical industry, orbital infrastructure, habitats, mining and hydroponics are established or developing. Commercial fusion is not assumed to exist. Replicators, effortless matter conversion and magical resource creation are not permitted.

### 5.1 Recent history

| Period | Historical context |
|---|---|
| 2035–2055 | AI golden age: major advances in tools, automation and industrial productivity. AI remains a tool used by people. |
| 2055–2065 | Great Exhaustion: resource, social and economic strain after rapid technological and industrial change. |
| 2065–2075 | Recovery: renewed investment and stabilisation. |
| 2075–2080 | Second Space Race: renewed industrial competition and permanent off-world activity. |

### 5.2 Earth political and economic abstraction

Earth contains several political and economic blocs: Nordic Pact and UK, EU, East Asia Alliance, South Asia Union, Saharan Alliance, Northern American Corporations and South America Alliance.

For gameplay, Earth behaves as one consolidated market rather than a set of competing national commodity exchanges. Governments manage domestic food and water supply at the scale relevant to the game. Earth food, water and medicine are abundant for the player's commercial purposes and should not become routine shortage-trading opportunities. Earth industrial goods may become scarce as off-world industrial demand grows.

### 5.3 Early off-world geography

- **Earth and Earth orbit:** the main industrial, financial and commercial hub.
- **Luna:** early enclosed settlement, industrial development, metals and constrained water resources.
- **Mars:** research and developing settlement, higher water potential than Luna, moderate metals, some luxury potential, and a portion of local resources committed to internal use.
- **Asteroids:** distributed resource deposits and feeder depots; generally smaller, shorter-lived and more numerous than major lunar deposits.
- **Jupiter and Saturn systems:** later frontier expansion, not required to dominate the initial playable scenario.

A working 0.5.5 Alpha must make Earth, Luna and multiple asteroid opportunities useful and connected by actual freight demand. Mars should be represented in the world model and available for early research/survey activity, even if its larger population economy starts later.

## 6. World physical model

A world is not just a name, a market and a production number. It has a physical profile that affects environmental classification, settlement options, production capability, cost and long-term development.

Each body should carry data for:

- Body type and physical structure.
- Gravity and surface conditions.
- Atmospheric composition, pressure and atmospheric retention where relevant.
- Surface and subsurface temperature profile.
- Climate and weather severity where relevant.
- Radiation exposure and shielding burden.
- Accessible liquid water and other volatiles.
- Geology, mineral deposits, ore concentration and extraction constraints.
- Solar availability, eclipse exposure and other energy factors.
- Terrain and available industrial/settlement sites.
- Intrinsic environmental class and terraforming potential.
- Local resource deposits, reserve quantities, extraction rate and uncertainty.

Do not use a single additive habitability score to replace these physical properties. The classification is the result of constraints and thresholds across several physical dimensions. The UI may summarise the result, but the simulation should retain the underlying reasons.

## 7. Environmental classification

Environmental class is an intrinsic description of a body's long-term environmental potential. It is independent of current settlement maturity, population, installed infrastructure or terraforming progress.

| Class | Name | What it permits | Body eligibility |
|---|---|---|---|
| 0 | Inhospitable | Automated mines, robots and uncrewed industrial activity only. | Any body type. |
| I | Inviable Terraformer | Small staffed research or industrial bases with permanent life support; no normal civilian settlement. | Any body type. |
| II | Enclosed Habitat Viable | Enclosed settlements, services, tourism and long-term residents are possible, but life support remains permanent. | Moons and larger; exceptionally rare asteroids. |
| III | Limited Habitat | Baseline conditions plus technology can provide limited environmental surplus. Cities, expansion and civilian growth become possible. | Planets and larger. |
| IV | Sustainable | Genuine long-term sustainability potential and meaningful population growth. | Planets and larger. |
| V | Earthlike Potential | Very rare, near-Earth or better potential; an immense 100–200 year, multi-generational undertaking. | Planets and larger. |

### 7.1 Classification rules

- Asteroids are capped at Class II. A very rare enclosed-habitat asteroid may exist, but not a naturally sustainable open-air world.
- Moons are capped at Class II for the initial design baseline.
- Planets may range from Class 0 to Class V.
- Class 0 and I permit remote and staffed industrial uses respectively, but not normal civilian settlement.
- Class II supports enclosed civilian life, but every resident depends on life-support systems.
- Class III is a limited environmental opportunity, not a fully Earthlike world.
- Class IV indicates genuine sustainable potential.
- Class V is exceptionally rare and should be a long-term strategic objective, not a routine upgrade.
- A body's intrinsic class does not increase simply because the colony becomes more mature or terraforming progresses. Terraforming progress and civilisation development are separate state variables.
- Terraformability is intrinsic. Research and investment can unlock a body's viable path, but cannot make every body suitable for every outcome.
- Methane and other non-water volatiles must not be represented or treated as water.

### 7.2 Environmental variety

Volcanic, highly radioactive, methane-rich, airless, high-radiation and otherwise unusual worlds should have distinct strengths and penalties. A volcanic world may have valuable research or industrial resources but be poor for large populations. A radioactive world may be useful for specialised materials while remaining unsuitable for broad agriculture and large cities. Environmental constraints should create specialisation, not simply mark a body as useless.

---

# PART III — CIVILISATION, COLONIES AND PEOPLE

## 8. Civilisation Development Level (CDL)

CDL describes the maturity and capability of a civilisation or settlement. It is not a direct population-size label and is not the same as environmental class.

| CDL | Name | Functional meaning |
|---|---|---|
| 0 | Operations / New Settlement | A new outpost, automated operation or newly established site with minimal civic capability. |
| 1 | Colony | A recognised operating colony with a small population and basic life-support or industrial organisation. |
| 2 | Established Colony | Reliable recurring operations, broader services and potential for modest civilian life. |
| 3 | Settlement | A durable settlement with wider infrastructure, a more diverse economy and an established population. |
| 4 | Major Settlement | A substantial administrative, economic and research capability; may formally investigate terraforming feasibility. |
| 5 | Planetary Administration | Mature administration able to authorise and sustain a formal terraforming programme where the world is eligible. |

CDL is dynamic and reversible. A small asteroid habitat may achieve CDL4 through specialised infrastructure and capable administration. A large planet with weak institutions and fragile supply chains may remain CDL2. A colony can stagnate, decline, shrink, recover, transform or be abandoned.

### 8.1 Six CDL indicators

CDL is assessed using six indicators. The system is threshold-based and scale-relative; it is not a simple additive score where one strong category can hide a catastrophic weakness.

1. **Population and civic capability:** population, workforce skills, housing and services relative to the settlement's environmental and economic context.
2. **Production and infrastructure reliability:** diversity and dependability of production, maintenance, power and essential facilities.
3. **Economic surplus:** productive capacity and revenue remaining after necessary commitments and operating costs.
4. **Financial health:** income, expenditure, operating balance, available funds, reserves and debt burden.
5. **Resilience and logistics:** essential reserves, supply reliability, resource longevity and the ability to survive disruption.
6. **Administration and research:** capacity to plan and complete major projects, coordinate development and sustain research.

Use minimum thresholds and contextual benchmarks. Do not penalise a small asteroid settlement for not producing its own food if its viable economic model is based on imported provisions and specialised industry. Do penalise it if food imports are unreliable and it has no reserve or financial capacity to secure them.

## 9. Colony development path

The intended general development path is:

1. Automated outpost.
2. Small staffed operation (approximately 5–10 people as an early example).
3. Reliable staffed industrial operations.
4. Enclosed habitat and services where environmental Class II or higher permits it.
5. Civilian residents and a modest local economy.
6. Expanding colony with more diverse facilities and services.
7. Established settlement with larger population, administration and specialisation.

This path is not mandatory or identical everywhere. Some sites remain industrial feeder depots. Some grow into research, tourism, manufacturing or resource hubs. Others become uneconomic and contract.

## 10. Population model

Population must be simulated as groups and aggregate needs, not as thousands of individually managed people. All physical people consume resources, occupy capacity and influence labour availability.

Population groups:

- Permanent residents.
- Contract workers.
- Rotational workers.
- Dependants.
- Visitors and tourists.

Population changes through:

`Population(next) = Population(now) + births + immigration - deaths - emigration`

The population model must account for:

- Housing capacity.
- Life-support capacity and local environmental constraints.
- Food, water and medicine supply.
- Energy and essential services.
- Employment and workforce demand.
- Financial capacity to support residents and infrastructure.
- Health, safety and long-term attractiveness of the settlement.

Capacity is bounded by the tightest relevant constraint; available housing alone does not permit growth if water, life support, food, medicine, energy or finances cannot support it.

### 10.1 Family formation and natural population change

- CDL1 is generally unattractive for family formation.
- At CDL2, births and family formation become possible depending on housing, health, reserves and stability.
- CDL3 represents a more established family environment.
- Asteroid habitats are poor environments for raising children, but birth rates are not forced to zero.
- At meaningful populations (for example, 25,000), births and deaths must have visible and measurable impact.
- Rates should be aggregate and deterministic or smoothly stochastic at population scale. Do not simulate every individual biography.

## 11. Workforce and human contracts

Workforce is an economic and operational constraint, not a free number that appears when a facility is constructed.

- Facilities specify the labour units and skill categories they require.
- Residents and available contracted workers supply labour.
- Shortages reduce facility output or prevent operation, depending on the role and minimum staffing requirement.
- Idle workers still require support and continue to consume resources.
- Contract workers are physically present at the host location during their contract.
- Contract terms typically run 1–2 years; 18 months is a useful initial sandbox average, not a fixed universal duration.
- At expiry, workers leave and must physically return to their origin. Return transport, wages and any related costs are part of the contract economics.
- A colony cannot permanently import unbounded labour without dealing with housing, logistics, contracts and return transport.
- Labour is aggregated by skill/role rather than tracked as named characters. No employee personality system is required.

---

# PART IV — COMMODITIES, FACILITIES AND INDUSTRY

## 12. Commodity families

The commodity catalogue should be recognisable and compact. It must support a meaningful physical supply chain without modelling every industrial chemical or waste by-product.

| Family | Core commodities |
|---|---|
| Raw feedstocks | Standard Metal Feedstock, Rare Metal Feedstock, Volatile Resources, Raw Fuels |
| Refined / industrial | Refined Metals, Machine Parts, Habitation Parts, Ship Parts, Refined Fuels |
| Essentials | Food, Water, Medicine |
| Consumer / luxury | Luxury I, Luxury II, Luxury III |

Water is a usable commodity in its own right. Do not hide it inside a generic volatile resource category. Standard and rare feedstock are standardised after extraction; geological ore quality and recoverable yield are resolved at the mine. Shipments do not carry arbitrary ore grades that require a second mining calculation at the destination.

### 12.1 Earth market exception

Earth has gameplay-scale abundance in Food, Water and Medicine. These categories should not be a routine Earth-side shortage loop for the player. Off-world colonies create the transport opportunity. Earth may still have industrial shortages and a growing need for off-world inputs.

## 13. Physical inventory and ownership

The simulation must maintain distinct physical and ownership locations:

- Location market stock.
- Colony essential reserves.
- Colony development commitments.
- Colony surplus available for sale.
- Cargo aboard a specific vessel. Company warehouses may exist only where explicitly modelled as physical facilities; they are not a default destination for player market purchases.
- Material consumed by a production batch or project.

A unit of material must never simultaneously exist in two inventories or be sold, consumed or committed twice.

Every transaction must have an auditable source and destination. Goods in transit do not count as stock at their origin or destination. Incoming goods may be included in forecasts, but they do not become physical local stock until arrival and acceptance.

### 13.1 Three stock allocation buckets

1. **Essential reserves:** protected stock held against survival and continuity requirements. This is not normally tradable.
2. **Development commitments:** stock allocated to an approved build, repair, expansion or other project.
3. **Surplus:** stock that may be sold, exported, transferred or used for discretionary activity.

Under a serious crisis, a colony may reallocate some development commitments if the value of preserving essential operations justifies it. Essential reserve protection should be explicit and auditable.

## 14. Facility operation model

Facilities must be operational simulation entities. A list of facility definitions that does not affect output, consumption, staffing, power, stock or finance is not sufficient.

Each commissioned facility stores at minimum:

- Facility type and unique ID.
- Location.
- Commissioning date and last-service date.
- Current condition and operating mode.
- Rated capacity and actual output.
- Required workers by skill category.
- Energy demand or generation.
- Input commodities and output commodities.
- Storage or throughput limits where relevant.
- Operating costs, maintenance requirements and failure state.
- Current production batch and progress, if applicable.

The actual operating rate is constrained by facility condition, staffing, power, available inputs, storage capacity, local environment and maintenance state. Do not apply one global multiplier that silently combines unrelated causes without reporting them.

### 14.1 Automation and staffing baseline

For small mining:

| Mode | Output baseline | Labour | Energy baseline |
|---|---:|---:|---:|
| Basic automation | 0.1 t/week (10% designed output) | None | To be balanced; low automation draw |
| Maintained automation | 0.4 t/week (40% designed output) | None or minimal technical oversight | 15 MWh/week |
| Fully staffed | 1.0 t/week (100% designed output) | 2 workers as initial test baseline; 2–3 allowed by facility scale | 10 MWh/week |

Automation requires spare parts and maintenance. If replacement parts are unavailable, condition and output decline toward zero. Humans cannot replace the underlying mining hardware by hand.

### 14.2 Facility starting baselines

These are initial balancing values. Where a complete manufacturing recipe has not yet been fixed, implement a mass-balanced recipe and mark its coefficients as tuneable data rather than blocking the system.

| Facility | Baseline operation | Initial construction / setup |
|---|---|---|
| Small mine | 1.0 t/week staffed; 0.4 t/week maintained automation; 0.1 t/week basic automation. 2–3 staff. | Recipe and installation costs to be completed in the facility data catalogue. |
| Small water station | 1.0 t/week staffed; 1 worker; 8 MWh/week. | Recipe and installation costs to be completed in the facility data catalogue. |
| Small habitation pod | Capacity for 5 people. | 1 t Machine Parts + 3 t Refined Metals + 1 t initial Water. |
| Small hydroponic farm | 10 MWh/week; after 5–6 week establishment, 0.1 t Food/week; one agricultural technician supports up to 5 farms. Water recirculates; only losses are replenished. | 1 t Machine Parts + 1 t Habitation Parts + 1 t initial Water + 0.5 t commissioning Food reserve. |
| Solar farm | 50 MWh per 7-day cycle before local modifiers. | Vacuum: 20 t Machine Parts + 5 t Refined Metals. Atmospheric site: +20% construction material requirement (24 t + 6 t). |
| Lunar refinery | 20 t feedstock throughput per 7 days; produces a complete batch only; progresses in daily increments. | Full recipe and installation costs to be balanced and represented as data. |

A facility's weekly rating is a reference capacity. The engine distributes its output, input draw and energy use over the six-hour simulation cycles. One energy unit is 1 MWh.

### 14.3 Power

Power must be a physical local balance:

`Available generation - required load = net power balance`

Generation is affected by installed capacity, location, solar distance, atmosphere, dust, eclipses, orientation and facility condition where relevant. Storage and conditioning can be added as specific facilities later; do not assume every location has unlimited power.

When generation is insufficient, the simulation applies a documented priority order (life support and essential continuity before discretionary industry). It must report which facilities were curtailed and how this affected output.

### 14.4 Commissioning, degradation and failure

- New equipment receives a 28-day normal operating grace period as the starting baseline.
- There is no age-based failure chance in the first 20 days.
- From day 21, daily failure hazard begins; after day 31 the hazard rises.
- The exact probabilities are provisional and should be tuned from simulation runs.
- A failure creates a repair or replacement requirement, normally involving Machine Parts and labour/time.
- Timers are per facility and based on its own commissioning or service date, not a universal calendar reset.
- Condition can decline gradually before failure. Maintenance and spare parts matter.

## 15. Resource extraction and deposits

Deposits are finite physical stocks with local extraction limits. Extraction depletes the deposit when the extraction process runs, not when goods are sold or shipped.

A deposit should include:

- Commodity / resource type.
- Estimated and remaining reserve.
- Recoverable extraction rate and quality.
- Extraction difficulty and relevant facility requirements.
- Confidence / survey state.
- Local environmental and power constraints.
- Reserve longevity under current and planned production rates.

### 15.1 Starting reserve profiles

- Luna begins with deposits on the order of **2,044 t each** for its baseline metal and water test deposits, with approximately **29.2 t/year** extraction rate per corresponding deposit. This yields roughly 70 years at the baseline rate.
- Advanced extraction and recovery technologies may extend useful longevity toward 100 years; technology changes effective yield or sustainable draw, not the initial physical reserve.
- Asteroid opportunities are shorter-lived feeder deposits, commonly around 3–12 years at baseline extraction rates. Individual sites may vary. The prototype's smaller asteroid starter profiles are balancing seeds, not fixed geology.
- A location with multiple deposits may have different longevity for each resource. A single generic “years remaining” figure should not hide the distinction.

### 15.2 Reserve longevity response

| Estimated remaining life | Colony planning posture |
|---|---|
| 5+ years | Expansion generally comfortable if other conditions support it. |
| 4–5 years | Expansion permitted with attention to replacement supply. |
| 2–4 years | Survey, exploration, diversification and replacement sources become priorities. |
| 1–2 years | Replacement supply is urgent; reduce dependence on new long-term commitments. |
| Depleted | Stop extraction from that deposit; switch to another source, repurpose or close the site. |

These bands drive colony AI decisions and should be visible to the player.

## 16. Processing and manufacturing chains

Industrial production is a network of specific transformations. There is no universal factory that turns any input into any output.

The core early chain is:

`Asteroid extraction -> raw feedstock stockpile -> ship transport -> Luna input stock -> refinery batch -> Refined Metals -> specialist fabrication -> Machine Parts / Habitation Parts / Ship Parts -> reserves, projects, local use or sale`

Other chains include:

- Water / volatile extraction and treatment.
- Raw fuel extraction and refining.
- Food production and hydroponics.
- Medicine and later pharmaceuticals.
- Specialist components and shipyard supply.

### 16.1 Refining yield

A refinery takes 20 t of standardised feedstock per full batch and yields:

| Technology | Refined output | Yield |
|---|---:|---:|
| Early | 16 t | 80% |
| Improved | 17 t | 85% |
| Advanced | 18 t | 90% |
| Highly advanced | 19 t | 95% |

The ceiling is 95%. The remaining mass represents process loss and is not automatically converted into another valuable commodity.

### 16.2 Batch behaviour

- The lunar refinery baseline is 20 t throughput per 7-day cycle.
- A batch accumulates only when the required inputs, power, facility condition and operational requirements are satisfied.
- A complete batch is processed; partial input does not create a fractional batch output unless the facility recipe explicitly permits it.
- Progress is accumulated in daily increments while the engine itself updates every six hours.
- A batch pauses transparently when an input, power or maintenance condition fails.
- Outputs are credited to local physical stock only upon completion.

### 16.3 Specialist manufacturing

Machine Parts, Habitation Parts and Ship Parts use separate specialist lines. Recipes must declare all inputs, outputs, cycle time, labour, energy, condition and mass balance.

An example allocation from an 18 t refined batch is 14 t to Machine Parts and 4 t to Habitation Parts. This is an example of demand-driven allocation, not a fixed quota. The colony controller should choose what to manufacture based on committed projects, essential maintenance, local demand and expected sales.

Exact manufacturing coefficients not already established are provisional balance data. Implement complete recipes rather than leaving production as metadata only. Do not apply the refinery's yield ratio to every other production type.

### 16.4 Industry categories

- Resource extraction.
- Metal processing and refining.
- Water and volatile processing.
- Fuel processing.
- Specialist fabrication.
- Agriculture and food processing.
- Medicine and pharmaceuticals.
- Power generation and storage.
- Construction and habitation.
- Shipyard and ship maintenance.

Tooling or facility specialisation changes require time, capital and training. Facilities cannot be reconfigured instantly without cost.

---

# PART V — MARKETS, LOCAL DEMAND AND PURCHASING

## 17. Market architecture

Each location has a distinct local economy. Prices and stock should not automatically equalise across the Solar System. Transport time, costs, risk, storage capacity, resource access and local development create meaningful price differences.

A market is a view and transaction interface over local economic state. It is not a magical inventory. Market information may aggregate local buy/sell intentions, but every executable transaction must settle against real physical stock, capacity and ownership.

The market system needs to support:

- Local reference prices and price history.
- Available sell stock and buy demand.
- Buy and sell orders with quantity and limit price.
- Partial order fulfilment where appropriate.
- Marginal demand tiers for colony procurement.
- Reserved / committed stock and projected inbound shipments.
- Competing company supply and demand.
- Contracts for guaranteed freight or bilateral terms.
- Storage caps and rejected deliveries.

## 18. Local demand model

Each colony/location calculates needs from its actual state, not from a single hard-coded market demand value.

Demand sources include:

1. Population consumption.
2. Facility operating inputs.
3. Maintenance and replacement requirements.
4. Reserve replenishment.
5. Approved construction and development projects.
6. Research and survey activity.
7. Passenger and visitor services where supported.
8. Strategic stockpiles for known supply risk.

For each commodity the market/colony controller should know:

- Current physical stock.
- Essential reserve target.
- Development commitments.
- Projected consumption over a defined horizon.
- Current production and expected delivery.
- Storage capacity and usable free space.
- Procurement budget and affordability.
- Urgency / demand tier.
- Expected local output or imports.

### 18.1 Demand coverage and horizons

Use stock coverage and reserve longevity rather than a simplistic low-stock trigger. A colony with 100 t and consumption of 1 t/day has 100 days of coverage; a colony with 100 t and consumption of 10 t/day has only 10 days.

Incoming shipments may reduce forecast buying urgency, but they must remain marked as “in transit” until arrival. A shipment that is delayed, diverted, lost or refused must not have been counted as delivered inventory.

## 19. Marginal local pricing

A location's willingness to pay changes with how much of its demand has already been satisfied. A delivery may cross several price tiers.

The behavioural tiers are established:

1. **Emergency demand:** a critical shortage or near-term continuity risk. Highest willingness to pay.
2. **Expansion demand:** materials needed for profitable or approved growth. Elevated willingness to pay.
3. **Operational demand:** recurring facility, workforce and service requirements. Around the local reference price.
4. **Reserve replenishment:** stock top-up when normal operations are covered. Slightly discounted willingness to pay.
5. **Surplus absorption:** optional excess accepted only at a low price and only while capacity/need remains.
6. **Saturated / oversupplied:** refuse further goods or seek to export local surplus.

Exact multipliers are provisional and must be stored as balance data. Early proposed ranges are:

| Tier | Initial suggested multiplier range |
|---|---:|
| Emergency | 150–200% of reference |
| Expansion | 115–140% |
| Operational | 100% |
| Reserve top-up | 95–99% |
| Surplus absorption | Below 50% |
| Oversaturated | No buy offer / refusal |

These percentages are not locked design decisions. The behaviour and ordered priority of tiers are.

### 19.1 Marginal delivery calculation

A market quote must calculate the quantity that fits each unmet tier, then price only that quantity at the corresponding tier. It must continue to lower tiers until the delivery is exhausted or the market reaches capacity. Anything beyond accepted demand/capacity is rejected.

For every quote, provide a breakdown:

- Quantity accepted in each tier.
- Price per unit in each tier.
- Total payment.
- Quantity refused and why.
- Resulting inventory and reserve coverage.

### 19.2 Simultaneous suppliers and fairness

When multiple companies deliver to the same scarce demand in the same processing window, avoid order-processing bias. The market clears at the demand tier level and allocates accepted quantities proportionally or by an explicitly defined fair matching rule.

Example: the market requires 500 t at the highest-value tier. The player delivers 480 t while an AI supplier delivers 300 t. The system should allocate 500 t to the high tier and the remaining accepted 280 t to the next eligible tier (subject to capacity), rather than allowing whichever transaction is processed first to claim all premium demand.

## 20. Market orders and purchasing

The market must provide executable buy and sell orders, not only an estimated delivery quote.

- A sell order is backed by available physical stock or an enforceable company inventory reservation.
- A buy order is backed by available funds and local storage capacity, and its quantity is bounded by actual need or trading intent. A buy order does not acquire goods merely by matching: a purchasing vessel must be physically docked at the market to collect the goods.
- Matching may partially fill orders.
- Price-time priority is a reasonable Alpha matching rule, with the exact matching policy documented and unit-tested.
- A transaction updates buyer funds, seller funds and both inventory locations atomically. For market purchases, stock transfers directly from the local market to the purchasing vessel; it must not be silently accumulated in a company-wide stockpile.
- AI trading companies must have an eligible vessel physically present, compatible cargo capacity and sufficient funds before they can collect market goods. They cannot sweep local stock simply because an order is affordable.
- Orders must be cancellable or expire according to their stated rules.
- AI procurement and sales use the same market rules as the player.
- An AI cannot fulfil an order with goods it does not physically possess or produce within the allowed settlement rules.

### 20.1 Autonomous purchasing controller

Each colony and AI company should forecast needs and decide whether to:

- Buy now from available local offers.
- Place a standing buy order.
- Wait for cheaper stock if reserves allow.
- Accept a contracted shipment.
- Use local production.
- Substitute or reduce discretionary production/consumption.
- Reallocate funds from lower-priority activities.

Purchasing should consider urgency, price, available cash, inventory coverage, incoming shipments, source reliability, travel time, storage and criticality. Do not make AI purchase every missing unit immediately at any price. That would remove economic strategy and make prices meaningless.

## 21. Contracts and freight demand

STARWAYS needs both exchange-style transactions and negotiated contracts.

Contract types in the Alpha scope:

- One-off cargo transport.
- Recurring cargo transport.
- Purchase/sale with a delivery condition.
- Passenger transport.
- Later, workforce rotation and project logistics can use the same contract framework.

A contract records parties, origin, destination, commodity or passenger group, quantity, agreed price, schedule/deadline, payment conditions, delivery conditions, status and breach/cancellation rules.

Acceptance of a contract creates an obligation; it does not teleport the goods. Pickup, loading, travel and delivery are separate state transitions. Missed deadlines, insufficient capacity, refused cargo and partial deliveries must have defined effects.

Local notice-board style offers are useful for nearby freight discovery. The difference between an exchange order and a transport contract should be clear: an exchange order matches goods and money at a market; a transport contract pays the carrier for moving goods between locations.

---

# PART VI — COLONY AI, COMPANIES AND THE WIDER ECONOMY

## 22. Autonomous colony controller v1

Every colony uses a straightforward rule-based controller. It is not a personality simulation and does not need dialogue or individual management screens.

The controller monitors five operational indicators:

1. **Essentials:** food, water, medicine and replacement parts coverage.
2. **Production:** produced, consumed and imported quantities; facility state and bottlenecks.
3. **Reserve longevity:** known years remaining for local deposits and resilience of external supply.
4. **Finance:** available funds, recurring costs, revenue, committed funds and target surplus.
5. **Development capacity:** workers, housing, energy, storage, infrastructure and industrial inputs.

It applies three priorities in order:

### Priority 1 — Survival and continuity

Protect essential reserves, life support, power, maintenance and facilities necessary to keep the settlement operating. Prevent avoidable insolvency or cascading shutdowns. Rebalance funds and purchase essential goods before discretionary expansion.

### Priority 2 — Future security

Respond to finite resources, declining reserve longevity, fragile supply chains and single-source dependency. Survey nearby deposits, seek alternative suppliers, diversify imports and commission replacement infrastructure.

### Priority 3 — Growth

Only after survival and future security are acceptably covered, pursue profitable projects, hire, build, expand and develop new local industry.

The same controller can produce very different outcomes at Luna, Mars and an asteroid because the underlying constraints differ.

## 23. Colony finance and investment

Colony finance must be understandable and connected to real activity.

- **Operating Funds:** cash for recurring wages, imports, power, facility operation and maintenance.
- **Committed Funds:** cash reserved for approved projects and contractual obligations.
- **Available Capital:** uncommitted funds that may be invested or used to respond to needs.

The initial founding grant is **50,000 Credits**, once per newly established qualifying colony at CDL0. Falling back to CDL0 must not generate another grant.

Every expansion decision should consider:

- Expected additional revenue or strategic value.
- New operating and maintenance costs.
- Workforce availability and support consumption.
- Resource longevity and input availability.
- Power, storage, housing and transport capacity.
- Payback time and financial resilience.

A colony may accept or reject external sponsorship or investment. External firms must also decide whether the expected commercial return justifies their investment. Do not create endless colonies solely to collect founding grants; colony creation needs sponsor capacity, cost, readiness and a cooldown/viability rule.

## 24. Surveys and exploration

Surveys reveal resource opportunities; they do not create resources.

- Asteroid surveys reveal local or nearby asteroid deposits only. A survey cannot invent a new deposit on the same already-surveyed asteroid.
- Moon and planet surveys may reveal up to two nearby lower-yield deposits under the current design baseline.
- A survey can fail or return uncertain results.
- Surveying consumes time, equipment/resources and finances.
- Survey output should update a location's known resource data and create possible future freight/industrial opportunities.
- The AI should survey when reserve longevity and expected economic return warrant it, not spam every nearby body.

## 25. Competing AI companies

The wider economy requires non-player commercial actors. At minimum, model competing carriers and industrial suppliers that participate in the same physical markets.

AI companies should have:

- A defined business role or simple strategy archetype (carrier, extractor, processor, general trader).
- A finite fleet and/or industrial capacity.
- Physical inventories, funds and costs.
- A limited number of routes, contracts and priorities.
- Purchase, sale and investment decisions.
- Basic risk and profitability evaluation.

AI is allowed to be simple, but it must obey the same rules as the player. It cannot conjure cargo, ignore distance, teleport money or bypass market saturation. The economy should not need thousands of highly detailed companies. A small number of competent actors with distinct constraints is preferable to a large number of fake traders.

---

# PART VII — PLAYER FLEET AND COMMERCIAL OPERATIONS

## 26. Player role and business interface

The player is the owner/operator of an independent interplanetary transport business. The player does not micromanage colony construction directly. They interact with the economy through market purchases, sales, freight/passenger contracts, ship operations and commercial investment.

The business interface should clearly show:

- Company cash and liabilities.
- Fleet size, condition and current assignments.
- Cargo and warehouse inventory.
- Active contracts and deadlines.
- Route profitability and running costs.
- Market opportunities and price history.
- Recent transactions, deliveries and incidents.

## 27. Ship model

A ship is a physical transport asset with:

- Design and role.
- Cargo mass/volume capacity and compatibility.
- Fuel capacity and consumption.
- Engine/performance values.
- Hull condition and operating state.
- Current location and travel state.
- Current manifest.
- Crew/operating cost where applicable.
- Maintenance and refit requirements.

Cargo must never exceed ship capacity. Ship compatibility and port handling constraints must be enforced.

## 28. Ship control and route system

The ship control system is rebuilt as a real operating interface, not a cosmetic fleet list.

Manual controls support selecting a vessel, selecting a destination, inspecting fuel/time estimates, setting loading and unloading actions, departure and arrival state, and reviewing the manifest.

Repeatable routes use ordered waypoints with actions such as:

- Travel to destination.
- Load or unload eligible cargo.
- Refuel.
- Wait for a specified time or condition.
- Continue to the next waypoint or repeat the route.

Routes are reusable plans. A route step that cannot execute should block or report why rather than silently discard cargo or skip obligations. Ship arrival is a time-based event. Loading and unloading are actual inventory transfers.

## 29. Cargo, delivery and physical settlement

- Buying goods at a market requires a vessel to be docked there; the purchase transfers physical stock directly from the local market into that vessel's manifest.
- A company cannot buy unlimited local stock into an abstract company-wide inventory. Orders may reserve funds while awaiting a vessel, but goods remain in the market until physical pickup.
- Transit keeps the goods aboard the ship.
- Arrival only offers cargo to the destination; the destination market accepts a quantity based on demand, storage and price rules. A general-market sale is a physical delivery: accepted goods enter local market stock and payment is credited to the selling company.
- Accepted cargo is transferred to destination stock and paid for.
- Rejected cargo remains aboard the ship.
- A carrier contract is fulfilled only after its delivery conditions are met. Merely reaching the destination does not automatically fulfil a separate payment or contract condition.

## 30. Passenger transport

Passenger transport belongs in the 0.5.5 bundled Alpha scope as a basic but functioning commercial system.

Passenger groups are aggregate rather than individual NPCs. A passenger transport job records:

- Origin and destination.
- Passenger count or group size.
- Departure window and deadline.
- Required capacity/class if relevant.
- Fare or contract payment.
- Any service or handling requirement.

Passengers consume appropriate ship capacity and must be physically aboard during transit. Arrival disembarks them at the destination, updates the contract and changes population/visitor state where appropriate. Passenger transport must not be a simple credit reward with no movement or capacity consequence.

## 31. Shipyard and fleet growth

Shipbuilding is a production/industrial activity with material, labour, yard capacity and build time. The shipyard should not be a free instant purchase menu once shipbuilding is integrated.

The Alpha version must allow the player to obtain/commission at least one additional vessel through a functioning purchase or build process. Ship design complexity can be simplified, but construction cost, time, capacity and compatibility must be real.

---

# PART VIII — TIME AND SIMULATION ENGINE

## 32. Clock and player time controls

The simulation clock remains fluid and has minute resolution.

Player controls:

- 1×, 2×, 3× and 4× playback speed.
- Manual step: +1 minute.
- Manual step: +1 hour.
- Manual step: +6 hours.
- Manual steps: +1, +2, +3 or +4 days.

Playback speed changes the rate at which simulation minutes advance. Six hours is an internal processing interval, not a visible time jump. Manual stepping pauses or otherwise clearly synchronises the real-time clock so that the user can inspect a controlled state.

## 33. Processing cadence

There are four principal six-hour economic processing intervals per day: 00:00, 06:00, 12:00 and 18:00.

### Every six hours

- Facility production and batch progress.
- Commodity inputs and outputs.
- Population and workforce consumption.
- Power generation and allocation.
- Deposit extraction and reserve depletion.
- Inventory/reserve updates.
- Market demand and procurement coverage.
- Operating costs and immediate cash changes where due.
- Facility condition and operational state.

### Midnight daily review

- Facility failure hazard and failure events.
- Resource longevity and extraction outlook.
- Procurement and production priority review.
- Market and price comparisons.
- Daily finance review and continuity assessment.
- Daily population changes where applicable.

### Weekly strategic review (every 7 days)

- Colony AI strategy and development priorities.
- Expansion, survey and replacement supply decisions.
- CDL indicator evaluation.
- Longer-horizon financial and resource planning.
- Commercial opportunities and route/contract review.

### Immediate events

Some events execute at their actual timestamp rather than waiting for a daily or weekly batch:

- Ship arrivals and departures.
- Accepted cargo delivery and passenger disembarkation.
- Construction or shipyard completion.
- Contract deadline or completion.
- Survey completion/discovery.
- Major failure, shortage or discovery.
- New facility/person/ship entering service.

A newly commissioned facility or newly arrived person begins consuming resources from the next applicable processing interval, not retroactively.

## 34. Simulation architecture and causality

The engine is authoritative. UI actions call explicit simulation operations; the interface must not invent outcomes.

All state-changing actions should be represented as deterministic commands or scheduled events with clear timestamps. The engine should be able to process the same scenario with the same initial state and produce reproducible results for testing.

Separate:

- Continuous clock and travel progress.
- Scheduled six-hour economic batches.
- Daily and weekly review events.
- Immediate event queue.
- Physical inventory ledger.
- Market matching and contract state.
- AI decision phases.

Use a single authoritative state transition path for player and AI transactions. Avoid separate code paths that let AI bypass physical or economic constraints.

---

# PART IX — USER INTERFACE AND INFORMATION DESIGN

## 35. Visual direction

- Flat 2D command interface.
- Dark, restrained palette with clear contrast and limited accent colours.
- Thin dividers and compact data tables.
- Minimal decorative gradients, cards or excessive rounded containers.
- Clear typography, readable numbers, meaningful units and consistent alignment.
- Information hierarchy takes precedence over visual spectacle.
- Orbital/system view is a strategic spatial tool, not the only way to understand the economy.

## 36. Core screens for the Alpha

1. **System:** orbital map, bodies, ports, locations, ship positions, route context and selection dossier.
2. **Markets:** local market stock, buy/sell orders, price history, marginal demand tiers, capacity and recent trades.
3. **Economy:** commodity families, local supply/demand, price movement, flows and economic state.
4. **Colonies:** environmental class, CDL, population, workforce, essentials, reserves, finance, infrastructure and current priorities.
5. **Worlds:** physical/environmental dossier, deposits, surveys, resources, suitability and terraforming potential.
6. **Industry:** facilities, production recipes, inputs, outputs, condition, workforce, power, batch progress and bottlenecks.
7. **Fleet:** ship register, status, manifest, route, fuel, condition and contracts.
8. **Ship control:** destination, travel estimate, cargo handling, departure, arrival and route management.
9. **Contracts:** cargo, passenger and delivery obligations, deadlines, payments and status.
10. **Company:** funds, assets, expenses, revenue, contracts, fleet performance and transaction log.
11. **Time controls:** fluid clock, 1×–4× rate and manual stepping.

The screens must be backed by working simulation data. If a field is unavailable because its system is not implemented, it should not be displayed as though it were active.

---

# PART X — PROSPEROUS UNIVERSE RESEARCH: WHAT STARWAYS SHOULD LEARN

## 37. Why Prosperous Universe is relevant

Prosperous Universe is a browser-based space economy MMO in which the player operates a spacefaring company through its APEX interface. Its official site describes an open-ended company-management experience centred on production, trade, shipping and contracts. This is close to STARWAYS' commercial lens and information-first interface direction.

Its public documentation is valuable because it explains how several interconnected systems actually work, rather than merely presenting a thematic resemblance.

## 38. Patterns to adopt or adapt

### 38.1 Company-first interface

PU frames nearly all interaction through managing a company, with commercial decisions as the player's lens. STARWAYS should likewise keep the player focused on their carrier company and its business choices. The wider economy should be inspectable without turning the player into the manager of every colony.

### 38.2 Production efficiency is constrained by real operations

PU's APEX Handbook describes production efficiency as being affected by building condition, worker availability, workforce satisfaction and, for relevant facilities, environmental factors such as soil fertility. It also documents that workers consume goods even when production is idle. Its FAQ lists missing habitation capacity, consumables, recipe inputs, funds and available workers among reasons a production line may halt.

STARWAYS should adapt the principle, not copy every workforce class or satisfaction mechanic: facilities need condition, labour, power, inputs, storage and funding. Colonies and residents have real ongoing consumption. The engine should surface the bottleneck that reduced or stopped production.

### 38.3 Separate commodity exchange from local contracts

PU's Locality release explains that Local Markets work like local bulletin boards. An accepted ad creates a contract rather than automatically transferring goods, and the trust/reliability of counterparties matters. Its handbook separately describes custom contracts with conditions and deadlines.

STARWAYS should distinguish market orders from freight contracts. Buying or selling at a market settles a goods transaction; accepting a transport contract creates a delivery obligation which requires physical loading, travel and delivery.

### 38.4 Route orchestration

PU's route handbook documents reusable routes with waypoints and steps such as waiting, refuelling, loading and unloading shipments. STARWAYS should use this as a strong reference for ship automation. Route steps must have explicit state and blocking reasons so that ships do not silently skip work.

### 38.5 Locality and location-based economics

PU demonstrates that local markets can extend trading beyond central hubs. STARWAYS' entire local economy should be spatially meaningful: different deposits, facilities, inventories, storage, transport cost and arrival time create local prices and profitable routes.

## 39. What STARWAYS should deliberately do differently

- PU's world is primarily player-driven and persistent; STARWAYS must simulate colonies and rival firms autonomously in a self-contained single-player world.
- STARWAYS' six-hour economic processing cadence and fluid game clock are explicit design requirements, rather than adopting PU's real-time pacing.
- STARWAYS requires environmental classes, CDL, resource longevity, finite deposits and staged terraforming as interconnected simulation systems.
- The player is principally a carrier/operator, not necessarily a producer or governor. Industry exists to generate demand and supply for transport opportunities.
- No multiplayer trust-rating, subscription gating or human-counterparty dependency is required. NPC reliability and contract enforcement can be modelled transparently and simply.
- STARWAYS should not reproduce PU's exact commodities, recipes, UI assets, text or proprietary data. The reference is to public mechanics and design patterns.

## 40. Publicly accessible information sources

The research baseline uses public official documentation and the public FIO community documentation ecosystem. FIO is a community-built data/API project, not the official game API. Its public API documentation lists data categories/endpoints for commodity orders and bids, recipes, planetary resources, planet details, systems, production and building information. The FIO project describes public retrieval endpoints for common game data and states that many public endpoints do not require login; user-specific/private data has separate permission and authentication constraints.

Potential future research uses:

- PU official website and releases for product direction and feature intent.
- APEX Handbook for mechanics, production, contracts, routes, local markets and population/workforce behaviour.
- FIO public API documentation for understanding how a mature space-economy tool exposes market, recipe, resource and location data.
- Community tools listed by the Handbook (for example planet/resource search, map, logistics and planning tools) as examples of the analysis and information players value.

Do not make STARWAYS dependent on a live third-party API. Use public data only as a research/reference input, respect source terms, attribution and rate limits, and independently author STARWAYS' game data and balance. Avoid copying proprietary game assets or text.

---

# PART XI — 0.5.5 BUNDLED ALPHA SCOPE

## 41. Definition of “worth playing”

0.5.5 is not required to contain every imaginable late-game feature at production-game depth. It is required to contain a coherent, end-to-end game loop with all of the agreed core systems represented by functioning mechanics rather than mock screens or disconnected metadata.

An Alpha simplification is acceptable when it preserves the decision and consequence. A placeholder that merely displays a number or a future feature label is not.

## 42. Required 0.5.5 systems

| System | Minimum functioning Alpha requirement |
|---|---|
| Simulation time | Fluid minute clock, 1×–4× speed, manual stepping, six-hour processing, daily and weekly events. |
| Worlds | Physical body data, environmental class, resources, deposits, survey state and world dossier. |
| Colonies | CDL, six indicators, population groups, housing/life-support constraints, workforce, finance and independent development state. |
| Population | Aggregate consumption, immigration/emigration, deaths/births at scale, visitors and timed contract workers. |
| Facilities | Operational production entities with recipes, inputs, outputs, condition, power, labour, throughput and failures/maintenance. |
| Industry | Working extraction, refining, fabrication, food/water and power chains with physical mass accounting. |
| Markets | Local buy/sell orders, matching/partial fills, local reference prices, marginal demand tiers, storage constraints and price history. |
| Purchasing | Autonomous colony procurement and AI company market participation using budgets, forecasts and stock coverage. |
| Colony AI | Survival, future security and growth priorities; projects, reserves, surveys and limited expansion decisions. |
| AI companies | At least a small set of rival carriers/extractors/processors with funds, stock, capacity and real market/transport behaviour. |
| Fleet | Multiple ships, manifests, fuel, condition, travel, manual control and reusable routes. |
| Contracts | Cargo shipment and passenger contracts with acceptance, fulfilment, deadlines and payment. |
| Shipyard | At least one functioning vessel acquisition/commissioning process with cost, time and capacity. |
| UI | System, markets, economy, colonies, worlds, industry, fleet/ship control, contracts, company and time screens backed by engine state. |
| Persistence | Save/load the simulation state reliably, including time, inventories, market orders, contracts, ships and world/colony state. |

## 43. Alpha starting scenario

A new game should begin with a useful, playable commercial situation in 2080 rather than an empty map with inert systems.

Required content:

- Earth as the main market and industrial hub.
- Luna as a small Class II enclosed colony, initially CDL1.
- Multiple asteroid feeder opportunities with finite reserves and distinct remaining lifetimes.
- Mars present as a research/frontier world with its own environmental and resource dossier.
- A player-owned starter carrier and a clear initial cash position.
- At least two AI commercial actors with distinct roles and the ability to compete for/offer transport or goods.
- Local market demands that create at least one obvious but not guaranteed profitable early freight opportunity.
- A functioning industrial chain at Luna that consumes imported raw feedstock and produces industrial goods.
- A working essential supply chain so the player can observe what happens when shipments are late or insufficient.
The player should be able to make money from freight or market arbitrage, improve their fleet, and observe the consequences of economic changes without needing to manage the colonies directly.

## 44. Required demonstration scenarios

The 0.5.5 build must be able to demonstrate these scenarios through actual simulation state changes:

1. **Normal trade loop:** purchase or source cargo, load a ship, travel, deliver and receive payment.
2. **Marginal demand:** one delivery crosses two or more price tiers, with accepted and rejected quantities shown correctly.
3. **Competing suppliers:** player and AI deliveries share scarce demand without processing-order bias.
4. **Local purchasing:** a colony places or fulfils a buy order based on stock coverage and budget.
5. **Production bottleneck:** a facility stops or slows due to missing input, power, labour, storage or condition; the reason is reported.
6. **Refining batch:** feedstock accumulates, a batch progresses, completes and adds refined output with the correct yield.
7. **Population support:** a colony's people consume essentials whether or not industrial production is active; shortage affects settlement/industry.
8. **Workforce contract:** workers arrive, work for a defined term and return to origin after expiry, with physical transport and cost.
9. **Resource decline:** extraction depletes a finite deposit; reserve longevity changes; colony AI begins replacement planning.
10. **Colony development:** a colony evaluates and undertakes a viable project only when inputs, funds, labour and capacity allow.
11. **Colony decline/crisis:** a shortage, failure or financial shock causes a visible response; the colony may recover, stagnate or contract.
12. **Survey:** a survey takes time/resources and reveals or fails to reveal a plausible nearby deposit.
13. **Passenger job:** passengers occupy ship capacity, travel and disembark at the correct destination.
14. **Time processing:** fast-forward several years with events at correct six-hour, daily, weekly and immediate boundaries.
15. **Save/load:** save, close/reload and confirm no duplication, loss or skipped event in physical inventory, finance, ships, markets and contracts.

---

# PART XII — ENGINEERING GUIDELINES AND ACCEPTANCE

## 45. Architecture principles

1. The simulation engine owns truth; UI components display state and submit commands.
2. Use typed domain entities for bodies, deposits, locations, colonies, populations, facilities, recipes, commodities, inventories, markets, orders, contracts, companies, ships, routes and events.
3. Store balance data (recipes, facility ratings, demand parameters, price curves and failure rates) in declarative data files or structured seed data, not buried in view components.
4. Use a consistent inventory ledger and transaction service for every physical transfer and market settlement.
5. Use one time/event scheduler. Do not scatter unrelated `setInterval`-style economics across UI components.
6. Keep player and AI actions on the same validation and transaction path.
7. Ensure all important states have reason codes for UI explanation and debugging.
8. Use deterministic seeds and reproducible test fixtures for economy simulation.
9. Keep performance bounded. Aggregate people and industry where individual simulation would not create value.
10. Keep modules focused and test domain logic independently of React/UI.

### 45.1 Suggested domain module boundaries

- `worlds`: celestial body properties, environmental class, terraforming potential and survey data.
- `resources`: deposits, extraction rates, remaining reserves, survey confidence and longevity.
- `commodities`: commodity catalogue, unit definitions and conversion rules.
- `inventory`: physical stock, reservations, transfers and mass-accounting invariants.
- `facilities`: facility definitions, commissioned facility state, degradation, maintenance and failures.
- `recipes`: production inputs/outputs, yield, throughput, batch state and technology modifiers.
- `power`: generation, demand, allocation, curtailment and energy storage.
- `population`: population groups, housing, life support, consumption, natural growth and movement.
- `workforce`: labour categories, staffing, contracts, wages and return transport.
- `colonies`: CDL, indicators, finance buckets, autonomous priorities and projects.
- `markets`: local order books, matching, marginal demand, stock, capacity and price history.
- `companies`: player and AI company assets, cash, strategy and trading decisions.
- `contracts`: freight, purchase/sale delivery conditions, passengers, deadlines and settlement.
- `fleet`: ship designs, condition, manifests, travel and shipyard operations.
- `routes`: reusable waypoints, route actions and blocked-step reasons.
- `simulation`: clock, six-hour processing, daily/weekly phases, event queue and save/load.
- `ui`: read-only presentation and command entry points.

These are logical boundaries, not a demand for an excessive number of packages. Combine files where it improves clarity, but do not collapse the domain model into a single UI component or one opaque engine function.

## 46. Non-negotiable invariants

These invariants should be implemented as tests and, where practical, runtime assertions.

- No commodity quantity becomes negative.
- No physical commodity exists simultaneously in two locations after a transfer.
- Loading removes goods from the source inventory and adds the same quantity to one ship manifest.
- Delivery removes accepted quantity from the ship and adds exactly that quantity to destination stock.
- Rejected cargo remains on the ship.
- Market settlement changes buyer and seller funds by equal and opposite amounts, apart from explicitly modelled fees/taxes.
- A sell order cannot exceed the seller's available unreserved stock.
- A buy order cannot exceed its funds or available receiving capacity.
- A production batch cannot consume more inputs than are present and reserved for that batch.
- A recipe's inputs and outputs are mass-accounted, including explicit process losses.
- Deposit reserve declines only through successful extraction.
- A facility cannot produce above capacity or without required power/inputs/labour/condition.
- A person or passenger cannot be in two locations at once.
- Contract completion cannot occur before its actual pickup/delivery or passenger movement conditions are met.
- Time events execute once, in timestamp order, and are not skipped or duplicated by playback-speed changes or manual stepping.
- Save/load preserves all state required to continue without duplication or reset.
- AI actors use the same inventory, market, contract, capacity and time constraints as the player.

## 47. Testing strategy

### 47.1 Unit tests

- Environmental class eligibility and body caps.
- CDL indicator thresholds and reversibility.
- Population balance and essential consumption.
- Workforce availability and contract expiry.
- Facility capacity, energy, condition and failure hazard.
- Recipe yields, batch completion and input reservation.
- Deposit depletion and longevity calculation.
- Marginal price tiers and storage refusal.
- Order matching and fair allocation.
- Contract state transitions.
- Ship capacity, route steps, travel and arrival.
- Save/load serialisation.

### 47.2 Integration tests

Run the demonstration scenarios in Section 44. Include edge cases such as simultaneous delivery, full storage, insufficient funds, partial market fills, delayed ships, exhausted deposits, failed facilities and contract deadlines.

### 47.3 Multi-year simulation tests

Run controlled worlds for at least 1, 5 and 10 simulated years. Monitor:

- Inventory mass balance.
- Colony solvency and essential coverage.
- Facility utilisation and downtime.
- Deposit longevity and extraction.
- Market prices and transaction volumes.
- AI company cash and asset state.
- Player freight revenue, costs and route profitability.
- Population stability and workforce composition.

A simulation run is not successful merely because it does not crash. Check whether the world creates visible opportunities, constraints and responses rather than converging to static values or exploding economically.

## 48. Alpha quality gate

0.5.5 may be labelled **Alpha** only when:

- Every required system in Section 42 exists as a functioning game system.
- The start scenario has a meaningful player objective/opportunity without requiring tutorial-only scripted outcomes.
- The player can complete multiple profitable or strategic business cycles.
- Local prices, deliveries and industry respond causally to one another.
- Colonies and AI companies act without player micromanagement.
- The simulation can advance multiple years with no known duplication, inventory corruption or event-scheduler failures.
- Save/load works across active ships, cargo, contracts and market state.
- Core screens accurately report engine state.
- Type checks, build and automated tests pass.
- Manual playtesting confirms the game is understandable and has meaningful decisions.

Until then, the project should honestly remain Pre-Alpha, regardless of how polished the interface looks.

---

# PART XIII — IMPLEMENTATION ORDER

## 49. Build order for 0.5.5

This order minimises rework by creating foundational truth before layering screens and AI on top.

### Phase A — Domain foundation and deterministic time

- Finalise domain types and seeded scenario data.
- Implement event queue, fluid minute clock, six-hour boundaries, daily and weekly processing.
- Implement physical inventories, reservations, transaction ledger and save/load.
- Add invariant tests before expanding the simulation.

**Exit condition:** deterministic time and inventory operations work, and the existing 0.5 UI can still be used as a shell without being treated as the simulation itself.

### Phase B — Worlds, deposits, facilities and production

- Implement complete world and environment profiles.
- Implement finite deposits, extraction, survey state and longevity.
- Implement commissioned facility entities with staffing, power, condition and failures.
- Implement recipes, batch processing, refining and specialist manufacturing.
- Implement population consumption and baseline workforce constraints.

**Exit condition:** Luna and asteroid sites produce/consume real physical goods through facilities and finite resources.

### Phase C — Markets, demand and purchasing

- Implement local stock/reserve/commitment/surplus buckets.
- Implement local order books, buy/sell orders and partial matching.
- Implement demand forecasts, marginal demand tiers and price history.
- Implement autonomous purchases and AI company trading with real funds and stock.

**Exit condition:** market prices and fills change as a result of real production, consumption, stock, demand and competition.

### Phase D — Colonies, population and AI

- Implement CDL indicators and contextual thresholds.
- Implement colony finance, needs and the three-priority controller.
- Implement worker contracts, population movement and aggregate demographic changes.
- Implement surveys, investment and constrained development decisions.
- Implement a small set of AI companies with distinct economic roles.

**Exit condition:** colonies can grow, stabilise, respond to shortages and decline without direct player control.

### Phase E — Player transport, routes, contracts and passengers

- Complete ship model, manifest and fuel.
- Implement market freight opportunities and transport contracts.
- Implement manual control and reusable route execution.
- Implement passenger contracts and movement.
- Implement functioning ship acquisition/shipyard progression.

**Exit condition:** the player can identify, accept, load, transport, deliver and settle commercial work in the living economy.

### Phase F — Interface, balance and Alpha validation

- Connect all core screens to the engine.
- Implement clear state/reason reporting and transaction history.
- Run demonstration scenarios and multi-year simulations.
- Balance starting capital, prices, ship operating costs, colony funding, facility output and demand.
- Resolve bugs and confirm save/load.

**Exit condition:** the Alpha quality gate in Section 48 is met.

## 50. Version discipline and preserved 0.5

- The tested 0.5 branch remains preserved as a reference and fallback.
- 0.5.5 development takes place on its own branch, starting from the preserved 0.5 state unless a specific bug-fix commit is intentionally carried forward.
- The master design document is stored in the repository and updated only when a genuinely new design decision is made or a provisional value is resolved by testing.
- Implementation status should be maintained separately in a requirements checklist with links to code and tests.
- Do not mark an item complete because a screen, type or static definition exists. It is complete only when the relevant behaviour is implemented and verified.
- Avoid announcing “complete” or “Alpha” based on compilation alone. A successful build verifies code compilation and bundling, not game-system completeness.

---

# APPENDIX A — REQUIREMENTS TRACEABILITY CHECKLIST

The following checklist is the implementation tracking baseline for 0.5.5. Status starts as **Not implemented / unverified** unless the item is explicitly confirmed in code and tests. The tested 0.5 prototype contains some scaffolding, but scaffolding is not completion.

| ID | Requirement | Acceptance evidence | Initial status |
|---|---|---|---|
| TIME-01 | Fluid minute-resolved clock and 1×–4× controls | Deterministic clock tests and manual verification | Partial in 0.5; revalidate |
| TIME-02 | Six-hour economic processing | Event-boundary tests | Partial in 0.5; incomplete |
| TIME-03 | Midnight daily review | Scheduler tests | Not implemented / unverified |
| TIME-04 | Seven-day strategic review | Scheduler tests | Not implemented / unverified |
| TIME-05 | Immediate event queue | Arrival/build/contract timestamp tests | Not implemented / unverified |
| INV-01 | Physical inventory ledger and atomic transfers | Invariant tests | Partial in 0.5; incomplete |
| INV-02 | Reserve, commitment and surplus buckets | Reservation tests | Not implemented / unverified |
| WRL-01 | Physical body properties and environmental constraints | World data validation | Partial metadata only |
| WRL-02 | Class 0–V eligibility rules | Class tests for body types | Not implemented / unverified |
| WRL-03 | Deposit quality, reserve, extraction and survey confidence | Deposit tests | Partial seed data only |
| WRL-04 | Staged terraforming | Progress/milestone tests | Not implemented |
| CDL-01 | Six indicator CDL evaluation | Threshold and reversal tests | Not implemented |
| CDL-02 | Environmental contextual benchmarks | Asteroid/moon/planet comparison tests | Not implemented |
| POP-01 | Grouped population model | Population conservation tests | Not implemented |
| POP-02 | Housing/life-support/essential constraints | Capacity and shortage tests | Not implemented |
| POP-03 | Births, deaths, immigration and emigration | Multi-year tests | Not implemented |
| POP-04 | Contract worker arrival and return | Timed movement tests | Not implemented |
| FAC-01 | Operational facility entities | Production integration tests | Metadata/scaffolding only |
| FAC-02 | Labour, energy, inputs and condition limits | Bottleneck tests | Incomplete |
| FAC-03 | Maintenance, degradation and failure | Hazard and repair tests | Partial design only |
| IND-01 | Extraction chain | Reserve-to-inventory mass-balance test | Partial seed production only |
| IND-02 | Refinery batches and yields | 20 t batch tests | Not implemented |
| IND-03 | Specialist manufacturing recipes | Recipe and mass-balance tests | Not implemented |
| IND-04 | Hydroponics, food and water operation | Facility tests | Not implemented |
| IND-05 | Power generation and allocation | Load-curtailment tests | Not implemented |
| MKT-01 | Local order books and order matching | Partial fill/price priority tests | Incomplete |
| MKT-02 | Marginal local demand pricing | Multi-tier quote and delivery tests | Partial prototype only |
| MKT-03 | Simultaneous competing suppliers | Fair allocation test | Not implemented |
| MKT-04 | Price history and local separation | Market history tests | Incomplete |
| BUY-01 | Colony purchasing forecasts and budgets | Procurement integration tests | Not implemented |
| BUY-02 | Incoming shipments affect forecasts only | In-transit accounting tests | Not implemented |
| AI-01 | Three-priority colony controller | Scenario tests | Not implemented |
| AI-02 | Colony finance and project viability | Solvency/payback tests | Partial data model only |
| AI-03 | Surveys and replacement supply | Survey/planning tests | Not implemented |
| AI-04 | Competing AI companies | Same-rule market/transport tests | Not implemented |
| SHP-01 | Complete ship state and manifests | Capacity/fuel/state tests | Partial prototype |
| SHP-02 | Manual ship control | Playtest verification | Partial UI; engine incomplete |
| SHP-03 | Reusable route actions | Route execution and blocked-step tests | Not implemented |
| CON-01 | Cargo transport contracts | Contract state tests | Not implemented |
| CON-02 | Passenger contracts and movement | Capacity/arrival tests | Not implemented |
| YRD-01 | Time/material-based ship acquisition | Build progression test | UI scaffolding only |
| UI-01 | Core screens connected to authoritative state | Manual cross-screen audit | Partial interface |
| SAV-01 | Full simulation save/load | Round-trip persistence test | Not implemented / unverified |
| TEST-01 | 1/5/10-year simulation suite | Reproducible report | Not implemented |
| TEST-02 | Alpha acceptance gate | Checklist evidence and manual playtest | Not met |

---

# APPENDIX B — RESEARCH REFERENCES

The following public sources informed the Prosperous Universe comparison. Accessed 29 November 2026. These are references for design research, not endorsements, code dependencies or permission to reproduce game assets.

1. **Prosperous Universe — About.** Official description of the APEX interface, company-management lens, supply chains, market selling and shipping contracts.  
   https://prosperousuniverse.com/about
2. **Prosperous Universe — Locality release.** Official description of Local Markets, bulletin-board offers, contract creation and trust ratings.  
   https://prosperousuniverse.com/releases/locality
3. **Prosperous Universe APEX Handbook — Efficiency factors.** Building condition, worker availability, worker satisfaction, workforce consumption and environmental productivity modifiers.  
   https://handbook.apex.prosperousuniverse.com/wiki/efficiency-factors/
4. **Prosperous Universe APEX Handbook — FAQ.** Production halt reasons and examples of workforce/production dependencies.  
   https://handbook.apex.prosperousuniverse.com/wiki/faq/
5. **Prosperous Universe APEX Handbook — Custom Contracts.** Contract drafts, conditions, templates, deadlines and contract state.  
   https://handbook.apex.prosperousuniverse.com/wiki/custom-contracts/
6. **Prosperous Universe APEX Handbook — Routes.** Reusable routes, waypoint steps, waits, refuelling, loading and unloading shipments.  
   https://handbook.apex.prosperousuniverse.com/wiki/routes/
7. **Prosperous Universe APEX Handbook — Community Resources.** Lists FIO, community planning/map/logistics tools and FIO API resources.  
   https://handbook.apex.prosperousuniverse.com/wiki/community-resources/
8. **FIO REST API documentation.** Public API reference listing endpoints for commodity orders and bids, recipes, planetary resources, detailed planets, systems, production and buildings. FIO is a community project, not the official PU API.  
   https://doc.fnar.net/
9. **FIO Projects & Tools.** Project description and notes on public and user-oriented data retrieval.  
   https://fnar.net/page/projects/

## Research caveats

- Prosperous Universe is an evolving live product. Its public website, handbook and APIs may change after this document's access date.
- FIO data is community-provided and should be checked against its own documentation, data freshness and usage terms before being used in any further research.
- STARWAYS should remain self-contained and should not rely on Prosperous Universe being online.
- The STARWAYS rules in Parts I–XIII are the project's design requirements. The Prosperous Universe section provides comparison and inspiration only; it does not override those requirements.

---

**End of Master Design Document v1.0**