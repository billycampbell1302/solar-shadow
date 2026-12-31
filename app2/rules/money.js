'use strict';
// Dad's money for one day. Money actually paid only: battery wear is never in here.
/**
 * The meter's own figures are used as soon as they are in. Until then the inverter's are, brought down by how much it has read above the meter lately.
 * hh: the day's half hours; T: the day's tariff; imp, exp: the meter's day or null; k: that scale; car: carDays()[date] or null.
 */
function dayMoney(hh, T, imp, exp, k, car) {
  const sum = f => hh.reduce((a, r) => a + f(r), 0), src = imp ? 'meter' : 'inverter', low = T.low + 0.01;
  const bought = imp ? imp.kwh : sum(r => r.imp) * k, cheap = imp ? imp.cheap : sum(r => (r.imp_p <= low ? r.imp : 0)) * k;
  let powerP;
  if (new Set(T.p48).size <= 2 || !imp) powerP = imp ? cheap * T.low + (bought - cheap) * Math.max(...T.p48) : sum(r => r.imp * r.imp_p) * k;
  else { const est = sum(r => r.imp * r.imp_p), e = sum(r => r.imp); powerP = e > 0 ? est / e * bought : bought * Math.max(...T.p48); }   // three rates or more: the meter's total at the day's own mix
  const sold = exp ? exp.kwh : sum(r => r.exp), soldP = exp && exp.p !== null ? exp.p : sum(r => r.exp * r.exp_p), c = car || { p: 0, battP: 0, sunP: 0 };
  // the meter sees the car, so all he owes comes off; the inverter doesn't, so only what came through the house does
  const creditP = imp ? c.p : c.battP + c.sunP, costP = powerP + T.standing - soldP - creditP;
  return { src, bought, boughtCheap: Math.max(...T.p48) - T.low > 0.05 ? cheap : 0, powerP, standingP: T.standing, sold, soldP, carP: c.p, creditP, costP };
}
module.exports = { dayMoney };
