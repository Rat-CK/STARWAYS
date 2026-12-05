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
  /** Step 16: the 5 percent trade tax taken from the sale, when a committee account was passed. */
  taxCredits: number;
}

// Step 16, 4 Dec 2026: a 5 percent tax on every completed sale, paid to
// the Earth Central Committee, which funds subsidies with it. A starting
// value, not a final rule. The tax is taken from the seller's proceeds:
// the buyer pays the full price, the seller keeps 95 percent, and the
// committee takes 5 percent. A purchase, a subsidy, a founding, or a
// failed, rejected or cancelled trade is never taxed, only a completed
// sale, following the rule that money is created at a completed sale
// and destroyed at a completed purchase or operating loss.
export const TRADE_TAX_RATE = 0.05;

/** The committee tax on one completed sale, in whole credits. */
export function tradeTaxCredits(valueCredits: number): number {
  return roundCredits(roundCredits(valueCredits) * TRADE_TAX_RATE);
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
 * Step 16: when a committee account is passed, 5 percent of the sale
 * is taken from the seller's proceeds as trade tax, and the committee
 * takes it. The buyer still pays the full price, and the seller keeps
 * 95 percent. Without a committee account, no tax is taken, so direct
 * unit tests of settlement keep their old behaviour.
 */
export function settleCompanyTrade(
  buyer: CompanyCreditAccount,
  seller: CompanyCreditAccount,
  valueCredits: number,
  committee?: CompanyCreditAccount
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
  const tax = committee ? tradeTaxCredits(value) : 0;
  if (committee) assertValidAccount(committee, "Committee");

  const buyerAfter = roundCredits(buyer.credits - value);
  const sellerAfter = roundCredits(seller.credits + value - tax);
  buyer.credits = buyerAfter;
  seller.credits = sellerAfter;
  if (committee) {
    committee.credits = roundCredits(committee.credits + tax);
  }
  return {
    valueCredits: value,
    buyerCreditsAfter: buyerAfter,
    sellerCreditsAfter: sellerAfter,
    taxCredits: tax
  };
}

/**
 * Creates company credits only when a sale has physically settled.
 * Step 16: when a committee account is passed, 5 percent of the sale
 * is taken from the seller's proceeds as trade tax, and the committee
 * takes it. The seller keeps 95 percent. Without a committee account,
 * no tax is taken, so direct unit tests of settlement keep their old
 * behaviour. The return is the gross sale value, as before.
 */
export function settleCompanySale(
  seller: CompanyCreditAccount,
  saleValueCredits: number,
  committee?: CompanyCreditAccount
): number {
  assertValidAccount(seller, "Seller");
  const value = roundCredits(saleValueCredits);
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error("Company sale value must be finite and greater than zero.");
  }
  const tax = committee ? tradeTaxCredits(value) : 0;
  if (committee) assertValidAccount(committee, "Committee");
  const next = roundCredits(seller.credits + value - tax);
  if (!Number.isFinite(next)) throw new Error("Company sale would overflow its credit account.");
  seller.credits = next;
  if (committee) {
    committee.credits = roundCredits(committee.credits + tax);
  }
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
