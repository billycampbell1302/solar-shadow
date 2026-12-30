// Builds paste/Code.gs (all the code in one file), paste/App.html and paste/appsscript.json - the only three things to paste into Apps Script.
const fs = require('fs'), path = require('path');
const order = ['Config.gs', 'Deals.gs', 'Planner.gs', 'Score.gs', 'HelmReal.gs', 'Helm2.gs', 'Checker.gs', 'Battery2.gs', 'Battery.gs', 'Solis.gs', 'Octopus.gs', 'Forecast.gs', 'Learn.gs', 'Logger.gs', 'Shadow.gs', 'Tune.gs', 'Rates.gs', 'Reconcile.gs', 'DataCheck.gs', 'Extras.gs', 'Actions.gs', 'TariffYear.gs', 'Bright.gs', 'Github.gs', 'Solcast.gs', 'SolisHistory.gs', 'Activity.gs', 'Summerhouse.gs', 'Brain.gs', 'Helm.gs', 'Safety.gs', 'Control.gs', 'Why.gs', 'Axle.gs', 'SolisDays.gs', 'PvNow.gs', 'SolarModel.gs', 'Confidence.gs', 'Christmas.gs', 'Day.gs','Tariffs.gs','Projection.gs','Gas.gs','Capture.gs','Blend.gs','Solar.gs','Cars.gs', 'Tessie.gs', 'Zappi.gs', 'Tapo.gs', 'Washer.gs', 'Plugs.gs', 'ShPlan.gs', 'Loads.gs', 'AskHelm.gs', 'Local.gs', 'Server.gs', 'Push.gs', 'WebApp.gs', 'Setup.gs'];
fs.mkdirSync(path.join(__dirname, 'paste'), { recursive: true });
let code = order.map(f => '// ======== ' + f + ' ========\n' + fs.readFileSync(path.join(__dirname, f), 'utf8')).join('\n\n');
// version stamp: a fingerprint of everything that runs, so the app can tell whether the live copy is the newest one on GitHub
const buildId = require('crypto').createHash('sha1').update(code).update(fs.readFileSync(path.join(__dirname, 'appsscript.json'))).digest('hex').slice(0, 10);
// running build number: goes up by one each time the code really changes, so the app can show which build is live
const bnFile = path.join(__dirname, 'build_no.json'); let bn = { id: '', n: 0 }; try { bn = JSON.parse(fs.readFileSync(bnFile, 'utf8')); } catch (e) {}
if (bn.id !== buildId) { bn = { id: buildId, n: (bn.n || 0) + 1 }; fs.writeFileSync(bnFile, JSON.stringify(bn)); }
code = code.replace('__BUILD_NO__', String(bn.n)).replace('__BUILD_ID__', buildId).replace('__BUILD_TIME__', new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC');
fs.writeFileSync(path.join(__dirname, 'paste', 'Code.gs'), code);
['App.html', 'appsscript.json'].forEach(f => fs.copyFileSync(path.join(__dirname, f), path.join(__dirname, 'paste', f)));
console.log('build', bn.n, buildId); console.log('built paste/: Code.gs', fs.statSync(path.join(__dirname, 'paste', 'Code.gs')).size, 'bytes');
