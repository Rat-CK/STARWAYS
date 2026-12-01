/**
 * Monetary settlement for commercial companies.
 *
 * Money is deliberately not a conserved physical resource in STARWAYS:
 * completed sales create credits for the seller, while purchases and
 * operating losses destroy credits. Colony state is never accepted here.
 * Callers must perform the corresponding physical stock/cargo transfer in
 * the same enclosing GameState transaction.
 */

export interface CompanyCreditAccount {
  credits: number;
}

export interface CompanyTradeSettlement {
  valueCredits: number;
  buyerCreditsAfter: number;
  sellerCreditsAfter: number;
}

/** Round monetary values to whole Credits, matching the market price unit. */
export function roundCredits(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function assertValidAccount(account: CompanyCreditAccount, label: string): void {
  if (!Number.isFinite(account.credits) || account.credits < 0) {
    throw new Error(`${label} company credits must be finite and non-negative.`);
  }
}

/**
 * Settles a completed company-to-company goods sale atomically.
 * The buyer's payment is destroyed and the seller's sale proceeds are
 * created. This is not a transfer of money between accounts.
 */
export function settleCompanyTrade(
  buyer: CompanyCreditAccount,
  seller: CompanyCreditAccount,
  valueCredits: number
): CompanyTradeSettlement {
  if (buyer === seller) throw new Error("A company cannot trade with itself.");
  assertValidAccount(buyer, "Buyer");
  assertValidAccount(seller, "Seller");
  const value = roundCredits(valueCredits);
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error("Company trade value must be finite and greater than zero.");
  }
  if (buyer.credits + 1e-9 < value) {
    throw new Error("Buyer company has insufficient credits.");
  }

  const buyerAfter = roundCredits(buyer.credits - value);
  const sellerAfter = roundCredits(seller.credits + value);
  buyer.credits = buyerAfter;
  seller.credits = sellerAfter;
  return {
    valueCredits: value,
    buyerCreditsAfter: buyerAfter,
    sellerCreditsAfter: sellerAfter
  };
}

/** Creates company credits only when a sale has physically settled. */
export function settleCompanySale(
  seller: CompanyCreditAccount,
  saleValueCredits: number
): number {
  assertValidAccount(seller, "Seller");
  const value = roundCredits(saleValueCredits);
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error("Company sale value must be finite and greater than zero.");
  }
  const next = roundCredits(seller.credits + value);
  if (!Number.isFinite(next)) throw new Error("Company sale would overflow its credit account.");
  seller.credits = next;
  return value;
}

/** Destroys company credits when a purchase or operating loss is incurred. */
export function settleCompanyLoss(
  company: CompanyCreditAccount,
  lossValueCredits: number
): number {
  assertValidAccount(company, "Company");
  const value = roundCredits(lossValueCredits);
  if (!Number.isFinite(value) || value < 0) {
    throw new Error("Company loss must be finite and non-negative.");
  }
  if (company.credits + 1e-9 < value) {
    throw new Error("Company has insufficient credits to settle this loss.");
  }
  company.credits = roundCredits(company.credits - value);
  return value;
}
