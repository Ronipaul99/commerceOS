// India market policy for new business activity. Historical documents retain
// their original currency and precision. No exchange or relabelling is implied.
export const marketCurrency = Object.freeze({ code: "INR", exponent: 2 });

export function isMarketCurrency(currency: string, exponent: number): boolean {
  return currency === marketCurrency.code && exponent === marketCurrency.exponent;
}
