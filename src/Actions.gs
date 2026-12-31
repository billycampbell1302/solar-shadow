/**
 * Actions.gs - the to-do list on Home (24 Dec 2026, Billy: "an actions part in the app, to show remaining actions with a tick off or buttons").
 * Billy's link only. The built-in ones are below; he can add his own. What is ticked, and his own ones, are kept in one setting (ACTIONS_STATE).
 * It only lists and remembers: ticking something never changes anything else. This file is public, so nothing private goes in the wording.
 */
var ACTIONS_ = [   // id, t (what), d (how or why), due (a date, optional), go (a screen in the app) or url, auto (a check that ticks it by itself)
  { id: 'oracle-limit', t: 'Check the server limit at Oracle', d: 'Governance, then Limits, Quotas and Usage. Service: Compute, search for A1. It should allow 4 cores and 24 GB.', due: '2026-12-28', url: 'https://cloud.oracle.com/limits' },
  { id: 'octopus-export', t: 'Ask Octopus what happens to the export on 1 January', d: 'Agile Outgoing needs Octopus to supply the house. Ask if anything is paid after that, and if taking its 4.1p deal means a £100 fee for moving the export to EDF within a year.', due: '2026-12-31' },
  { id: 'edf-export-13', t: 'Apply for EDF\'s 13p export', d: 'Email EDF and name the deal: Export 12m V2. It wants the MCS certificate, the DNO letter and a photo of the export reading. Ask if solar is still paid when the battery also charges from the grid, and if Axle\'s standard events are all right.', due: '2027-01-01', go: 'tariffs' },
  { id: 'solis-flat', t: 'Set the battery for the full-price days', d: 'From 1 January, until EDF\'s cheap rate starts: no charging from the grid and no selling, just run the house. Stop the car\'s and the charger\'s night timers too.', due: '2027-01-01' },
  { id: 'edf-cheap', t: 'Tell the app when EDF\'s cheap rate starts', d: 'Settings, Dad\'s tariffs: pick EDF Go Electric and the day it started. EDF usually takes a few days. Then set the car to the new cheap hours, 11pm to 6am.', due: '2027-01-08', go: 'settings', auto: 'dealOn' },
  { id: 'mcs-dno', t: 'Find the MCS certificate and the network (DNO) letter', d: 'Any 13p export deal will want both.', due: '2026-12-31' },
  { id: 'bright', t: 'Connect Bright', d: 'Settings, Bright smart meter: the email and password from the Bright app.', go: 'settings', auto: 'bright' },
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
