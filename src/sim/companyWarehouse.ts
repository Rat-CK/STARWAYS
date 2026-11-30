import type { AICompany, CommodityId } from "./types";

export type CompanyWarehouseStock = Record<string, Partial<Record<CommodityId, number>>>;
export type CompanyWarehouseAverageCost = Record<string, Partial<Record<CommodityId, number>>>;

export function getCompanyWarehouseTotalT(company: AICompany): number {
  return Object.values(company.warehouseInventory ?? {}).reduce((locationTotal, stock) =>
    locationTotal + Object.values(stock).reduce((sum, quantity) => sum + Math.max(0, quantity ?? 0), 0), 0);
}

export function getCompanyWarehouseStockT(
  company: AICompany,
  locationId: string,
  commodityId: CommodityId
): number {
  return Math.max(0, company.warehouseInventory?.[locationId]?.[commodityId] ?? 0);
}

export function getCompanyWarehouseAverageCost(
  company: AICompany,
  locationId: string,
  commodityId: CommodityId,
  fallbackCreditsPerT: number
): number {
  const cost = company.warehouseAverageCostCreditsPerT?.[locationId]?.[commodityId];
  return Number.isFinite(cost) && (cost ?? 0) >= 0 ? cost! : Math.max(0, fallbackCreditsPerT);
}

/** Add real stock and maintain a quantity-weighted average acquisition cost. */
export function addCompanyWarehouseStock(
  company: AICompany,
  locationId: string,
  commodityId: CommodityId,
  quantityT: number,
  unitCostCreditsPerT: number
): void {
  if (!Number.isFinite(quantityT) || quantityT <= 0 || !Number.isFinite(unitCostCreditsPerT) || unitCostCreditsPerT < 0) {
    throw new Error("Invalid company warehouse receipt.");
  }
  company.warehouseInventory ??= {};
  company.warehouseAverageCostCreditsPerT ??= {};
  const stock = company.warehouseInventory[locationId] ?? (company.warehouseInventory[locationId] = {});
  const costs = company.warehouseAverageCostCreditsPerT[locationId]
    ?? (company.warehouseAverageCostCreditsPerT[locationId] = {});
  const currentT = Math.max(0, stock[commodityId] ?? 0);
  const currentCost = getCompanyWarehouseAverageCost(company, locationId, commodityId, unitCostCreditsPerT);
  const nextT = Math.round((currentT + quantityT) * 1000) / 1000;
  stock[commodityId] = nextT;
  costs[commodityId] = nextT > 0
    ? Math.round(((currentT * currentCost + quantityT * unitCostCreditsPerT) / nextT) * 100) / 100
    : 0;
}

/** Reserve stock for a sell order, returning its average cost basis per tonne. */
export function reserveCompanyWarehouseStock(
  company: AICompany,
  locationId: string,
  commodityId: CommodityId,
  quantityT: number,
  fallbackCostCreditsPerT: number
): number {
  const availableT = getCompanyWarehouseStockT(company, locationId, commodityId);
  if (!Number.isFinite(quantityT) || quantityT <= 0 || availableT + 0.0001 < quantityT) {
    throw new Error("Company sell order exceeds available warehouse stock.");
  }
  const unitCost = getCompanyWarehouseAverageCost(company, locationId, commodityId, fallbackCostCreditsPerT);
  const stock = company.warehouseInventory![locationId]!;
  stock[commodityId] = Math.round(Math.max(0, availableT - quantityT) * 1000) / 1000;
  if (stock[commodityId] <= 0.0001) {
    delete stock[commodityId];
    const costs = company.warehouseAverageCostCreditsPerT?.[locationId];
    if (costs) delete costs[commodityId];
  }
  return unitCost;
}
