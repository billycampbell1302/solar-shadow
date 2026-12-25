/**
 * Actions.gs - the to-do list on Home (24 Dec 2026, Billy: "an actions part in the app, to show remaining actions with a tick off or buttons").
 * Billy's link only. The built-in ones are below; he can add his own. What is ticked, and his own ones, are kept in one setting (ACTIONS_STATE).
 * It only lists and remembers: ticking something never changes anything else. This file is public, so nothing private goes in the wording.
 */
var ACTIONS_ = [   // id, t (what), d (how or why), due (a date, optional), go (a screen in the app) or url, auto (a check that ticks it by itself)
  { id: 'oracle-limit', t: 'Check the server limit at Oracle', d: 'Governance, then Limits, Quotas and Usage. Service: Compute, search for A1. It should allow 4 cores and 24 GB.', due: '2026-12-28', url: 'https://cloud.oracle.com/limits' },
  { id: 'edf-export', t: 'Ask EDF five things before switching', d: '1. Is 13p paid on all his solar when the battery also charges from the grid? 2. Can he keep Axle\'s standard events? 3. Does he qualify if the car isn\'t his? 4. Can he sell his export to another supplier? 5. Is the price held from sign-up, and how long until the meter connects?', due: '2026-12-31', go: 'tariffs' },
  { id: 'fuse-confirm', t: 'Email Fuse with a photo of the meter', d: 'Show the export reading, and send a second photo a few days later. Ask: will it take the meter, does it pay 13p for battery power bought from the grid, is there a limit, and is Axle all right?', go: 'tariffs' },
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
  var auto = { bright: !!prop_('BRIGHT_OK_AT') && !prop_('BRIGHT_ERR') };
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
