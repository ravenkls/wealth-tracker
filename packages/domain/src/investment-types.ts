export const investmentTypes = [
  "shares",
  "bonds",
  "crypto",
  "commodities",
  "cash",
  "other",
] as const;
export type InvestmentType = (typeof investmentTypes)[number];

export const investmentTypeLabels: Record<InvestmentType, string> = {
  shares: "Shares & funds",
  bonds: "Bonds",
  crypto: "Crypto",
  commodities: "Commodities",
  cash: "Cash",
  other: "Other",
};

/** The types a user chose, keyed by holding: a broker ticker, or `accountTypeKey` of an account. */
export interface InvestmentTypeChoices {
  types: Record<string, InvestmentType>;
}
export const accountTypeKey = (accountId: string) => "account:" + accountId;

// Whole words only, so "Goldman" is not gold and "Ethan" is not ether.
const word = (terms: string) => new RegExp(`\\b(?:${terms})\\b`, "i");
const crypto = word("bitcoin|btc|ethereum|ether|eth|solana|xrp|crypto\\w*|blockchain");
const exchanges = word("coinbase|binance|kraken|gemini|bitstamp|ledger|metamask");
const cash = word("money market|cash|liquidity|overnight");
const bonds = word("bonds?|gilts?|treasury|treasuries|govt|fixed income|aggregate");
const commodities = word(
  "gold|silver|platinum|palladium|copper|oil|brent|wti|commodity|commodities|physical",
);

/**
 * A first guess at what a holding is, from its name alone. A broker lists a company called
 * Coinbase as a share, while an account called Coinbase holds crypto, so the two are read apart.
 */
export function guessInvestmentType(name: string, held: "position" | "account"): InvestmentType {
  if (crypto.test(name) || (held === "account" && exchanges.test(name))) return "crypto";
  if (cash.test(name)) return "cash";
  if (bonds.test(name)) return "bonds";
  if (commodities.test(name)) return "commodities";
  return "shares";
}
