'use strict';
// Where the power is going this moment, from the four readings. The sun runs the house first, then fills the battery, then is sold; the battery covers what the sun doesn't; the grid the rest.
const r = v => Math.round(Math.max(0, v) * 100) / 100, has = v => v !== null && v !== undefined && isFinite(v);
/** kW. grid: + buying, - selling; battery: + charging, - giving out. Null if a reading is missing. */
function flow({ solar, house, grid, battery }) {
  if (![solar, house, grid, battery].every(has)) return null;
  const sun = Math.max(0, solar), use = Math.max(0, house), into = Math.max(0, battery), out = Math.max(0, -battery), sell = Math.max(0, -grid);
  const sunHouse = Math.min(sun, use), sunBattery = Math.min(sun - sunHouse, into), sunGrid = Math.min(sun - sunHouse - sunBattery, sell);
  const batteryHouse = Math.min(use - sunHouse, out), batteryGrid = Math.min(out - batteryHouse, sell - sunGrid);
  return { sunHouse: r(sunHouse), sunBattery: r(sunBattery), sunGrid: r(sunGrid), batteryHouse: r(batteryHouse), batteryGrid: r(batteryGrid), gridHouse: r(Math.min(use - sunHouse - batteryHouse, Math.max(0, grid))), gridBattery: r(Math.min(into - sunBattery, Math.max(0, grid))) };
}
module.exports = { flow };
