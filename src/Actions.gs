/**
 * Actions.gs - the to-do list on Home (24 Dec 2026, Billy: "an actions part in the app, to show remaining actions with a tick off or buttons").
 * Billy's link only. The built-in ones are below; he can add his own. What is ticked, and his own ones, are kept in one setting (ACTIONS_STATE).
 * It only lists and remembers: ticking something never changes anything else. This file is public, so nothing private goes in the wording.
 */
var ACTIONS_ = [   // id, t (what), d (how or why), due (a date, optional), go (a screen in the app) or url, auto (a check that ticks it by itself)
  { id: 'solis-window', t: 'Send Solis the message about the missing window', d: 'Solis AI and Manual Schedule have gone from the Solis app. Dad raises a ticket with Solis, with the two screenshots from 1 January (Dispatch Status, and grid optimization scheduling). It needs sorting before Friday 8 January, 4pm: two test slots are still saved in the hidden schedule.', due: '2027-01-02', url: 'https://solis-service.solisinverters.com/en/support/tickets/new' },
  { id: 'fuse-verify', t: 'Check Dad\'s email is verified with Fuse', d: 'Fuse app: More, Settings, Account, Verify. They asked for it before they take the export.', due: '2027-01-03' },
  { id: 'solis-friday', t: 'Delete the two Friday slots in Solis, before 4pm', d: 'Charge 4pm to 4:30pm and discharge 4:30pm to 5pm, in Manual Schedule if the window is back. If it isn\'t, chase Solis. If they run it costs about 40p, and again every Friday.', due: '2027-01-08' },
  { id: 'octopus-energise', t: 'Chase Octopus about the export number', d: 'Two things to correct on the industry records: mark the export as switched on (energised), and add the meter\'s serial number. When Octopus says both are done, Dad tells Fuse. Say no to Octopus\'s own 4.1p export deal: it has a £100 exit fee.', due: '2027-01-08' },
  { id: 'export-pick', t: 'Pick who buys the export', d: 'When Fuse gives a start date, pick it in Settings, Dad\'s tariffs, from that day. Export only: not his electricity or gas supply. EDF\'s Export 12m V2 only if Fuse says no.', due: '2027-01-22', go: 'settings', auto: 'exportOn' },
  { id: 'edf-cheap', t: 'Tell the app when EDF\'s cheap rate starts', d: 'Settings, Dad\'s tariffs: pick EDF Go Electric and the day it started. If it hasn\'t started by the 8th, contact EDF.', due: '2027-01-08', go: 'settings', auto: 'dealOn' },
  { id: 'car-times', t: 'Set the car and the charger to 11pm to 6am', d: 'The same day EDF\'s cheap rate starts, not before.', due: '2027-01-08' },
  { id: 'helm-night', t: 'Try Helm for one night', d: 'Not until we know what switched a slot off on 1 January. Then, on a cheap-rate day before 10:30pm: Helm, Inverter schedule, Let Helm set the schedule. The next morning, check the battery filled in the cheap hours only and held until 6am.', due: '2027-01-09', go: 'helm' },
  { id: 'new-app-14', t: 'Check the new app: 14 days', d: 'Settings, The new app, Preview, then its Check tab. It should say 14 clean days in a row, with nothing different from this app. Then the next part can be signed off.', due: '2027-01-15', go: 'settings' },
  { id: 'night-load', t: 'Find what uses 2 to 2.7 kW for a few minutes every hour all night', d: 'It looks like a heater switching itself on and off. Until the cheap rate starts, every unit costs full price.', due: '2027-01-16' },
  { id: 'zappi-restart', t: 'Restart the charger and update its software', d: 'In the myenergi app, when no car is charging.', due: '2027-01-16' },
  { id: 'meter-photo', t: 'Take a photo of the meter\'s import reading', d: 'Keep it with the export photos, in case Octopus\'s last bill or EDF\'s first one looks wrong.', due: '2027-01-03' },
  { id: 'helm2-look', t: 'Look at Helm 2.0 again', d: 'It will have a month of days to compare by then. Ask Claude whether it should plan the night schedule.', due: '2027-01-18' },
  { id: 'cap-april', t: 'April\'s price cap is out', d: 'Ofgem announces it by 23 February. Ask Claude to put it in and check the deals again.', due: '2027-02-23' },
  { id: 'edf-clocks', t: 'Ask EDF if the cheap hours move when the clocks change', d: 'They go forward on 28 March. If EDF\'s hours don\'t follow, the cheap rate becomes midnight to 7am, and the car, the charger and Helm all need changing.', due: '2027-03-22' },
  { id: 'dad-car', t: 'Tell the app when Dad\'s car arrives', d: 'So its charging and the deals are worked out with it. Ask Claude to turn it on.', due: '2027-04-01' },
  { id: 'fuse-april', t: 'Check the export price', d: 'Fuse reviews its rate on 1 April, 1 July and 1 October. There is no exit fee, so Dad can move if another is better.', due: '2027-04-01' },
  { id: 'mcs-dno', t: 'Find the MCS certificate and the network (DNO) letter', d: 'Fuse doesn\'t need them for now. EDF\'s export deal would.' },
  { id: 'oracle-limit', t: 'Check the server limit at Oracle', d: 'Governance, then Limits, Quotas and Usage. Service: Compute, search for A1. It should allow 4 cores and 24 GB.', due: '2026-12-28', url: 'https://cloud.oracle.com/limits' },
  { id: 'bright', t: 'Connect Bright', d: 'Settings, Technical, Bright smart meter: the email and password from the Bright app.', go: 'settings', auto: 'bright' },
  { id: 'optimisers', t: 'Find the make and model of the optimisers', d: 'On the label or the installer\'s paperwork. It decides whether the gateway can read each panel.' }
];
/** Pure: the list to show. st: {done: {id: ms}, mine: [{id, t, due, at}]}, auto: {check: true/false}. Open ones first, soonest due first; then the done ones, newest first. */
function actionsList_(all, st, auto, today) {
  var D = (st && st.done) || {}, L = all.concat(((st && st.mine) || []).map(function (m) { return Object.assign({ mine: true }, m); })).map(function (a) {
    var self = !!(a.auto && auto && auto[a.auto]), o = { id: a.id, t: a.t, d: a.d || '', due: a.due || null, go: a.go || null, url: a.url || null, mine: !!a.mine, done: self ? 1 : Number(D[a.id]) || 0, self: self };
    o.late = !o.done && !!o.due && o.due < today; return o;
  });
  return L.sort(function (a, b) { if (!!a.done !== !!b.done) return a.done ? 1 : -1; if (a.done) return b.done - a.done; return (a.due || '9999') < (b.due || '9999') ? -1 : (a.due || '9999') > (b.due || '9999') ? 1 : 0; });
}
function actionsState_() { var s = parseJson_(prop_('ACTIONS_STATE', ''), null) || {}; return { done: s.done || {}, mine: s.mine || [] }; }
function actionsSave_(s) { PropertiesService.getScriptProperties().setProperty('ACTIONS_STATE', JSON.stringify(s)); }
function getActions(key) {
  requireView_(key); if (!isOwner_()) return { list: [] };
  var auto = { bright: !!prop_('BRIGHT_OK_AT') && !prop_('BRIGHT_ERR'), dealOn: deals_().imp.some(function (e) { return e.sid === 'edf' && !e.then && !/standard variable/i.test(e.name) && e.from <= localDate_(new Date().getTime()); }) };
  auto.exportOn = deals_().exp.some(function (e) { return e.kind !== 'none' && e.kind !== 'agile'; });
  return { list: actionsList_(ACTIONS_, actionsState_(), auto, localDate_(new Date().getTime())) };
}
function actionSet(key, id, done) {
  requireView_(key); requireOwner_();
  var s = actionsState_(), i = String(id || ''); if (!ACTIONS_.concat(s.mine).some(function (a) { return a.id === i; })) throw new Error('That one is no longer on the list');
  if (done) s.done[i] = new Date().getTime(); else delete s.done[i];
  actionsSave_(s); return getActions(key);
}
function actionAdd(key, text, due) {
  requireView_(key); requireOwner_();
  var t = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 140); if (!t) throw new Error('Type what needs doing first');
  var s = actionsState_(); if (s.mine.length >= 40) throw new Error('The list is full: remove some old ones first');
  s.mine.push({ id: 'm' + new Date().getTime(), t: t, due: /^\d{4}-\d{2}-\d{2}$/.test(String(due || '')) ? String(due) : null }); actionsSave_(s); return getActions(key);
}
/** Only his own can be removed; the built-in ones are ticked off. */
function actionRemove(key, id) {
  requireView_(key); requireOwner_();
  var s = actionsState_(), i = String(id || ''); s.mine = s.mine.filter(function (a) { return a.id !== i; }); delete s.done[i]; actionsSave_(s); return getActions(key);
}
