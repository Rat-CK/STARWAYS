// UI stage 1, 5 Dec 2026: the data behind the left planet panel.
// Pure: it reads one location and its world profile and returns the
// numbers the panel shows, nothing more. No sim rates are changed here.
// Everything the panel shows comes from this data, so the panel is
// data driven: any colony, or any location, renders the same way, and
// nothing is hard coded to Earth, Luna or Mars.
//
// Deliberately absent: Company Reputation, Tourists and Business
// demand, and a spaceport level. None of those exist in the sim in the
// ITC form, and this helper invents no number for them. The panel shows
// a dash or leaves the line out instead.

import { buildColonyCargoList, EARTH_ABUNDANT_COMMODITIES, type EarthCargoRow } from "./earthCargoList";
import { getMaxMachineryT, ROBOTICS_MAXIMUM_UNITS } from "./developmentTerraforming";
import { habitabilityProductionFactor } from "./populationProduction";
import { getDepositAvailabilityPercent } from "./resourceGeneration";
import { COMMODITIES } from "./seed";
import type { CommodityId, Location, WorldProfile } from "./types";

export interface PlanetPanelDeposit {
  commodityId: CommodityId;
  name: string;
  availabilityPercent: number;
  remainingReserveT: number;
  discovered: boolean;
}

export interface PlanetPanelData {
  locationId: string;
  name: string;
  subtitle: string;
  /** Warmer, human copy: "1,250,000 residents live here". */
  residentsLine: string;
  population: number;
  developmentPercent: number;
  machineryInstalled: number;
  machineryCap: number;
  roboticsInstalled: number;
  roboticsCap: number;
  /** Environmental class 0 to 5, as a percent, 0 to 100. */
  habitabilityPercent: number;
  environmentalClass: number | undefined;
  populationSizeClass: number | undefined;
  deposits: PlanetPanelDeposit[];
  cargoRows: EarthCargoRow[];
  deficitCount: number;
  surplusCount: number;
  balancedCount: number;
  /** No Company Reputation number exists in the sim, so this stays undefined. */
  companyReputation: undefined;
}

export function buildPlanetPanelData(location: Location, profile?: WorldProfile): PlanetPanelData {
  const environmentalClass = location.colony?.environmentalClass ?? profile?.intrinsicEnvironmentalClass;
  const cargoRows = buildColonyCargoList(location, {
    abundantCommodities: location.homeWorld ? EARTH_ABUNDANT_COMMODITIES : []
  });
  const deposits: PlanetPanelDeposit[] = location.deposits
    .filter((deposit) => deposit.discovered)
    .map((deposit) => ({
      commodityId: deposit.commodityId,
      name: COMMODITIES.find((item) => item.id === deposit.commodityId)?.name ?? deposit.name,
      availabilityPercent: getDepositAvailabilityPercent(deposit),
      remainingReserveT: deposit.remainingReserveT,
      discovered: deposit.discovered
    }));
  return {
    locationId: location.id,
    name: location.name,
    subtitle: location.subtitle,
    residentsLine: `${location.population.toLocaleString("en-GB")} residents live here`,
    population: location.population,
    developmentPercent: location.development?.levelPercent ?? 0,
    machineryInstalled: location.development?.installedMachineryT ?? 0,
    machineryCap: profile ? getMaxMachineryT(profile) : 0,
    roboticsInstalled: location.development?.installedRoboticsUnits ?? 0,
    roboticsCap: ROBOTICS_MAXIMUM_UNITS,
    habitabilityPercent: environmentalClass === undefined
      ? 0
      : Math.round(habitabilityProductionFactor(environmentalClass) * 100),
    environmentalClass,
    populationSizeClass: profile?.populationSizeClass,
    deposits,
    cargoRows,
    deficitCount: cargoRows.filter((row) => row.status === "deficit").length,
    surplusCount: cargoRows.filter((row) => row.status === "surplus").length,
    balancedCount: cargoRows.filter((row) => row.status === "balanced").length,
    companyReputation: undefined
  };
}
