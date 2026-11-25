# Solar shadow run: Apps Script code

`Code.gs`, `Index.html` and `appsscript.json` are what runs in the Google Apps Script project. Changing them on `main` runs
`.github/workflows/deploy-apps-script.yml`, which pushes them into the project (and, if a deployment ID is saved, updates the live web app).

## One-off setup (about 15 minutes, done by the owner)
1. Google account settings -> Apps Script -> switch on "Google Apps Script API": https://script.google.com/home/usersettings
2. On your own computer: `npm install -g @google/clasp@2.4.2`, then `clasp login` (a normal Google sign-in opens). It writes `~/.clasprc.json`.
3. In the repo, Settings -> Secrets and variables -> Actions -> New repository secret:
   - `CLASPRC_JSON`: the whole contents of `~/.clasprc.json`
   - `SCRIPT_ID`: Apps Script project -> Project Settings -> Script ID
   - `DEPLOYMENT_ID` (optional): Deploy -> Manage deployments -> the web app's Deployment ID. With it, each push also updates the live web app.
4. Run the workflow once from the Actions tab ("Deploy Apps Script" -> Run workflow) to check it.

The clasp token can reach your Apps Script projects and some Drive files. Keep it only in repo secrets, and delete the local copy if you like (`clasp logout`).
First time new permissions are needed (for example a new Google service), Apps Script asks you to approve them by hand once.
