// 21shares renamed ARKB to TBIT on 15 Dec 2026. Do not count both tickers.
export function currentFundNames(values) {
  if (!values || !Object.hasOwn(values, 'ARKB')) return values;
  const { ARKB, ...other } = values;
  return { ...other, TBIT: other.TBIT ?? ARKB };
}

export function normalizeFundRow(row) {
  return { ...row, funds: currentFundNames(row.funds),
    ...(row.tradedFunds && { tradedFunds: currentFundNames(row.tradedFunds) }) };
}
