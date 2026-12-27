/**
 * Checker.gs - shows what the separate checker found (27 Dec 2026, Billy: the app "marks its own homework"). The checker itself is checker/checker.py: another
 * program, run by GitHub, that works each finished day out again from the raw records without any of this code. This file only reads its report.
 */
var CHECKER_LATE_H = 50, CHECKER_BILL = { p: 12, share: 0.03 };

/** Pure: the bills shown in the app against the ones the checker made. rows: the daily log; bills: { date: { bill, dad } } pence. Only days on the smart meter in both. */
function checkerBills_(rows, bills) {
  var out = [], gb = function (p) { return (p < 0 ? '-' : '') + '\u00a3' + (Math.abs(p) / 100).toFixed(2); }, n = 0;
  (rows || []).forEach(function (r) {
    var b = (bills || {})[r.date]; if (!b || r.src !== 'meter') return;
    [['bill', r.actual_bill_p, 'The electricity bill'], ['dad', r.dad_p, 'Dad\'s cost']].forEach(function (x) {
      var mine = b[x[0]], a = x[1]; if (typeof mine !== 'number' || typeof a !== 'number' || !isFinite(a)) return; n++;
      if (Math.abs(a - mine) > Math.max(CHECKER_BILL.p, CHECKER_BILL.share * Math.abs(mine))) out.push({ date: r.date, k: x[0], say: x[2] + ': the app shows ' + gb(a) + ', worked out separately it is ' + gb(mine) });
    });
  });
  return { n: n, bad: out };
}
/** Pure: one line for the System page (and Home when something doesn't match). J: live/checker.json. */
function checkerItem_(J, rows, nowMs) {
  if (!J || !J.made) return { ok: false, detail: 'No report from it yet' };
  var h = Math.round((nowMs - J.made) / 3600e3); if (h > CHECKER_LATE_H) return { ok: false, detail: 'It last ran ' + Math.round(h / 24) + ' days ago, so nothing outside the app is checking its figures' };
  var B = checkerBills_(rows, J.bills), bad = (J.bad || []).concat(B.bad).sort(function (a, b) { return a.date < b.date ? 1 : -1; }), n = (J.matched || 0) + B.n - B.bad.length;
  if (!bad.length) return { ok: true, detail: n + ' figures from the last ' + J.days + ' days worked out again by another program: all match' + (J.ownPrices === false ? ' (Octopus\'s prices couldn\'t be fetched separately)' : '') };
  return { ok: false, detail: bad.slice(0, 3).map(function (x) { return helmDay_(x.date) + ': ' + x.say; }).join('. ') + (bad.length > 3 ? '. And ' + (bad.length - 3) + ' more' : ''), bad: bad };
}
function checkerHealth_(nowMs) {
  var J = null; try { J = ghReadJson_('live/checker.json'); } catch (e) { J = null; }
  var rows = []; try { rows = dashHist_(nowMs).log; } catch (e2) { rows = []; }
  return checkerItem_(J, rows, nowMs);
}

if (typeof module !== 'undefined') module.exports = { checkerBills_: checkerBills_, checkerItem_: checkerItem_ };
