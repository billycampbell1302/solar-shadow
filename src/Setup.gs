/**
 * Setup.gs - lets the dashboard's Setup tab enter keys and run checks, so nobody has to edit Script Properties or run functions by hand.
 * READ-ONLY with respect to the inverter. Everything here either stores a setting, or runs a function that only reads.
 * Secrets are write-only: once saved they are never sent back to the page, never logged, and never put in an error message.
 */
var SETTINGS = [
  { name: 'SOLIS_KEY_ID', label: 'Solis API KeyID', group: 'Solis (the inverter readings)', secret: true, help: 'From SolisCloud, API Management, after the API request is approved.' },
  { name: 'SOLIS_KEY_SECRET', label: 'Solis API KeySecret', group: 'Solis (the inverter readings)', secret: true, help: 'Same place. Treat it like a password.' },
  { name: 'SOLIS_INVERTER_SN', label: 'Inverter serial number', group: 'Solis (the inverter readings)', help: 'Use "Test Solis" below: it finds this for you.' },
  { name: 'OCTOPUS_API_KEY', label: 'Octopus API key', group: 'Octopus meter check (optional)', secret: true, help: 'A NEW key from Dad\'s Octopus account (the earlier one was exposed and must be replaced).' },
  { name: 'OCTOPUS_ACCOUNT', label: 'Octopus account number (optional)', group: 'Octopus meter check (optional)', pattern: '^A-[A-Za-z0-9]{6,10}$', help: 'Looks like A-1234ABCD. Only needed if the app cannot find it itself from the API key.' },
  { name: 'OCTOPUS_MPAN', label: 'Electricity MPAN', group: 'Octopus meter check (optional)', pattern: '^\\d{13}$', help: '13 digits, on the Octopus account page.' },
  { name: 'GAS_UNIT', label: 'Gas meter units (optional)', group: 'Octopus meter check (optional)', pattern: '^(m3|kwh)$', help: 'm3 or kwh. Leave empty and the app guesses from the size of the readings; set it if the gas use looks wrong.' },
  { name: 'OCTOPUS_METER_SERIAL', label: 'Meter serial number', group: 'Octopus meter check (optional)', help: 'Same page.' },
  { name: 'OCTOPUS_EXPORT_MPAN', label: 'Export MPAN (optional)', group: 'Octopus meter check (optional)', pattern: '^\\d{13}$', help: 'Only if the app cannot find the export meter itself. 13 digits, on the Octopus account page under export.' },
  { name: 'OCTOPUS_EXPORT_SERIAL', label: 'Export meter serial (optional)', group: 'Octopus meter check (optional)', help: 'Usually the same as the meter serial above.' },
  { name: 'AXLE_TOKEN', label: 'Axle Energy token', group: 'Axle Energy grid events (optional)', secret: true, help: 'From the Axle portal, the Home Assistant section. The app only reads the event times with it; Axle runs the battery during an event, not this app. Treat it like a password.' },
  { name: 'GEMINI_API_KEY', label: 'Google Gemini API key (free)', group: 'Ask Helm (questions about the app\'s data, optional)', secret: true, help: 'Free: from aistudio.google.com, Get API key (no card needed). The free tier has a daily question allowance, and Google may use free-tier questions and answers to improve its products: the app sends readings, plans and scores, never keys, serials or addresses.' },
  { name: 'GEMINI_MODEL', label: 'Gemini model', group: 'Ask Helm (questions about the app\'s data, optional)', pattern: '^gemini-[a-z0-9.-]+$', help: 'Default gemini-flash-latest (always the current free Flash model).' },
  { name: 'ASK_PROVIDER', label: 'Which AI answers', group: 'Ask Helm (questions about the app\'s data, optional)', pattern: '^(gemini|anthropic)$', help: 'gemini or anthropic. Empty = whichever key is saved, Gemini first.' },
  { name: 'ANTHROPIC_API_KEY', label: 'Anthropic API key (Ask Helm)', group: 'Ask Helm (questions about the app\'s data, optional)', secret: true, help: 'Optional, paid. From console.anthropic.com, API keys. Billed per question by Anthropic, separately from any Claude subscription. Ask Helm only reads the app\'s data; it cannot change anything.' },
  { name: 'ASK_MODEL', label: 'Ask Helm model', group: 'Ask Helm (questions about the app\'s data, optional)', pattern: '^claude-[a-z0-9.-]+$', help: 'Default claude-sonnet-5-5. claude-haiku-5-5 is cheaper, claude-opus-5-5 more thorough.' },
  { name: 'ASK_DAILY_MAX', label: 'Ask Helm questions a day', group: 'Ask Helm (questions about the app\'s data, optional)', pattern: '^[0-9]{1,3}$', help: 'Default 30.' },
  { name: 'TESSIE_TOKEN', label: 'Tessie access token', group: 'Tessie (car battery and odometer, optional)', secret: true, help: 'From dash.tessie.com, Settings, API. Reads only. Treat it like a password.' },
  { name: 'CAR_BILLY_VIN', label: 'Billy\'s car VIN', group: 'Tessie (car battery and odometer, optional)', secret: true, help: 'The 17-character VIN, from the Tesla app or the car\'s windscreen corner.' },
  { name: 'CAR_CHARGER_KW', label: 'Charger power (kW)', group: 'Plan assumptions (these change what the plan assumes, not the inverter)', pattern: '^\\d+(\\.\\d+)?$', help: 'The most the charger can deliver, in kW (empty = 7). The car plan cannot charge more than this times the cheap-rate hours in one night.' },
  { name: 'ZAPPI_HUB', label: 'myenergi hub serial number', group: 'Zappi (charging history, optional)', secret: true, help: 'The 8-digit hub serial from the myenergi app (Dad, as account holder).' },
  { name: 'ZAPPI_KEY', label: 'myenergi API key', group: 'Zappi (charging history, optional)', secret: true, help: 'Made by the account holder in the myenergi app. Reads only. Treat it like a password.' },
  { name: 'ZAPPI_SEEN', label: 'Inverter sees the zappi', group: 'Zappi (charging history, optional)', toggle: true, help: 'Leave off while the zappi is wired outside the inverter\'s grid sensor: the app then takes the car\'s charging out of the inverter\'s export, so export matches Octopus. Turn on once the installer moves the sensor.' },
  { name: 'ZAPPI_CAR', label: 'Car the Zappi charges', group: 'Zappi (charging history, optional)', pattern: '^(billy|dad)$', help: 'billy or dad (empty = billy). The Zappi cannot tell cars apart, so its charging is billed to this one.' },
  { name: 'CAR_DAD_VIN', label: 'Dad\'s car VIN', group: 'Tessie (car battery and odometer, optional)', secret: true, help: 'Same, for Dad\'s car. Leave empty until it is on Tessie.' },
  { name: 'SOLCAST_API_KEY', label: 'Solcast API key', group: 'Solcast forecast (optional, free)', secret: true, help: 'From your Solcast hobbyist account.' },
  { name: 'SOLCAST_SITE_IDS', label: 'Solcast site IDs', group: 'Solcast forecast (optional, free)', pattern: '^[\\w-]+(\\s*,\\s*[\\w-]+)*$', help: 'One per roof, comma separated (east then west).' },
  { name: 'GITHUB_TOKEN', label: 'GitHub token', group: 'Predbat replay (optional, free)', secret: true, help: 'Fine-grained token for ONE private repo, Contents read and write.' },
  { name: 'GITHUB_REPO', label: 'GitHub repo', group: 'Predbat replay (optional, free)', pattern: '^[\\w.-]+/[\\w.-]+$', help: 'owner/name, for example billy/solar-shadow.' },
  { name: 'APP_URL', label: 'Phone site address', group: 'Phone site (optional)', pattern: '^https://[A-Za-z0-9./_-]+$', help: 'The GitHub Pages address of the phone site, e.g. https://yourname.github.io/solar-shadow-web/ . Used when making the view link for Dad.' },
  { name: 'TARIFF_POSTCODE', label: 'Postcode for the tariff search', group: 'Tariff comparison (optional)', pattern: '^[A-Za-z]{1,2}[0-9][A-Za-z0-9]? ?[0-9][A-Za-z]{2}$', help: 'The postcode of the house whose tariffs to search (it only picks the region). Leave empty to use region A, Eastern England.' },
  { name: 'CAR_ADVISOR', label: 'Car charging advisor', group: 'Electric cars (advisor only)', pattern: '^(on|off|ON|OFF|On|Off)$', help: 'on or off. On by default. It only gives advice (Intelligent Go does the charging) and never talks to a car or a charger.' },
  { name: 'CAR_DAD', label: 'Dad has an electric car', group: 'Electric cars (advisor only)', pattern: '^(on|off|ON|OFF|On|Off)$', help: 'Type on once Dad has his car. Until then only Billy\'s car is planned. Then fill in the three lines below.' },
  { name: 'CAR_DAD_MODEL', label: 'Dad\'s car: model', group: 'Electric cars (advisor only)', help: 'For example Tesla Model 3 LFP.' },
  { name: 'CAR_DAD_KWH', label: 'Dad\'s car: battery size (kWh)', group: 'Electric cars (advisor only)', pattern: '^\\d{2,3}(\\.\\d)?$', help: 'Usable battery in kWh, for example 60.' },
  { name: 'CAR_DAD_MPKWH', label: 'Dad\'s car: miles per kWh', group: 'Electric cars (advisor only)', pattern: '^\\d(\\.\\d{1,2})?$', help: 'Real-world efficiency, for example 3.5. Leave empty for 3.5.' },
  { name: 'CAR_DAD_WEEK_MILES', label: 'Dad\'s car: miles a week (estimate)', group: 'Electric cars (advisor only)', pattern: '^\\d{1,4}$', help: 'Used until odometer readings are logged. Leave empty for 154, which is 8,000 miles a year.' },
  { name: 'CAR_BILLY_MPKWH', label: 'Billy\'s car: miles per kWh', group: 'Electric cars (advisor only)', pattern: '^\\d(\\.\\d{1,2})?$', help: 'Real-world efficiency of the Tesla, for example 3.8. Leave empty for 3.8.' },
  { name: 'CAR_BILLY_WEEK_MILES', label: 'Billy\'s car: miles a week (estimate)', group: 'Electric cars (advisor only)', pattern: '^\\d{1,4}$', help: 'Used until odometer readings are logged. Leave empty for 154, which is 8,000 miles a year.' },
  { name: 'CAR_MIN_PCT', label: 'Never let a car drop below (%)', group: 'Electric cars (advisor only)', pattern: '^\\d{1,2}$', help: 'The advisor plans charging so neither car falls below this. Leave empty for 20.' },
  { name: 'CAR_TARGET_PCT', label: 'Normal charge level (%)', group: 'Electric cars (advisor only)', pattern: '^\\d{2,3}$', help: 'How high a normal charge goes. Leave empty for 90.' },
  { name: 'SYSTEM_COST', label: 'What the solar system cost (£)', group: 'Daily log comparison (optional)', pattern: '^\\d{3,6}(\\.\\d{1,2})?$', help: 'Everything Dad paid for the panels, inverter and battery, e.g. 12500. Money then shows how much of it has been saved so far.' },
  { name: 'FIXED_UNIT_P', label: 'Best fixed rate: unit rate (p/kWh)', group: 'Daily log comparison (optional)', pattern: '^\\d{1,3}(\\.\\d{1,3})?$', help: 'The unit rate of the best fixed tariff Dad could have taken instead, for the "best fixed" comparison. Pence, for example 24.5.' },
  { name: 'FIXED_STANDING_P', label: 'Best fixed rate: standing charge (p/day)', group: 'Daily log comparison (optional)', pattern: '^\\d{1,3}(\\.\\d{1,3})?$', help: 'Its standing charge in pence a day, for example 52.' },
  { name: 'FIXED_LABEL', label: 'Best fixed rate: name and date', group: 'Daily log comparison (optional)', help: 'For example "Octopus 12M fixed, 24 Nov 2026".' },
  { name: 'TUYA_USER_CODE', label: 'Smart Life User Code', group: 'Summerhouse heater (optional)', secret: true, pattern: '^[A-Za-z0-9]{6,24}$', help: 'In the Smart Life app: Me, Settings, Account and Security, User Code. Save it, then press "Start Smart Life sign-in" below, scan the QR code in the app, and press "Finish Smart Life sign-in".' },
  { name: 'TUYA_DEVICE_ID', label: 'Heater device ID', group: 'Summerhouse heater (optional)', pattern: '^[A-Za-z0-9]{10,40}$', help: 'Press "Show my Smart Life devices" below and copy the ID of the heater from the list. Only this device is ever read.' },
  { name: 'TAPO_CODE', label: 'Tapo verification code', group: 'Tapo plugs (optional)', secret: true, pattern: '^[0-9 ]{4,10}$', help: 'Only if Read the Tapo plugs says TP-Link has emailed a code: type it here, save, and press Read the Tapo plugs again. It is passed to GitHub once and then forgotten.' },
  { name: 'TAPO_LOCAL_EMAIL', label: 'Tapo app email (for reading the plugs at home)', group: 'Tapo plugs (optional)', pattern: '^[^@\\s]+@[^@\\s]+$', help: 'The email you sign in to the Tapo app with. With the password below, campbell-gateway reads the four plugs over Dad\'s Wi-Fi every minute instead of TP-Link\'s cloud every hour. Read only: the gateway can only ask a plug for its power and energy.' },
  { name: 'TAPO_LOCAL_PASSWORD', label: 'Tapo app password', group: 'Tapo plugs (optional)', secret: true, help: 'Stored privately, never shown again. Only a scrambled form (a hash the plugs check) is passed to the gateway, never the password itself.' },
  { name: 'PLUG_IPS', label: 'Plug addresses on Dad\'s Wi-Fi', group: 'Tapo plugs (optional)', pattern: '^[^=,]{1,40}=\\d{1,3}(\\.\\d{1,3}){3}(\\s*,\\s*[^=,]{1,40}=\\d{1,3}(\\.\\d{1,3}){3}){0,7}$', help: 'Name=address pairs, as reserved in the Deco app. Set from Billy\'s screenshots on 18 Dec 2026.' },
  { name: 'BRIGHT_EMAIL', label: 'Bright app email', group: 'Bright smart meter (optional)', pattern: '^[^@\\s]+@[^@\\s]+$', help: 'The email you sign in to the Bright app with, on the account that shows Dad\'s meter. Read only: the app reads the meter\'s half-hours, usually within an hour or two, where Octopus\'s own figures come the next day, and loads the history back to when the meter started reporting.' },
  { name: 'BRIGHT_PASSWORD', label: 'Bright app password', group: 'Bright smart meter (optional)', secret: true, help: 'Stored privately, never shown again. Used to sign in; after that a sign-in token is kept for a few days at a time.' },
  { name: 'CANDY_EMAIL', label: 'simply-Fi app email', group: 'Washing machine (optional)', help: 'The email you sign in to the Candy simply-Fi app with (the account the washer is on). Read only: the app can\'t start or stop the machine.' },
  { name: 'CANDY_PASSWORD', label: 'simply-Fi app password', group: 'Washing machine (optional)', secret: true, help: 'Stored privately, never shown again. Used once to sign in; after that a sign-in token is kept. Then press Test the washing machine in Tools.' },
  { name: 'TUYA_AUTO_REFRESH', label: 'Refresh the heater reading automatically', group: 'Summerhouse heater (optional)', pattern: '^(on|off|ON|OFF|On|Off)$', help: 'On unless you type off. Before each reading (every ' + CONFIG.readEveryMin + ' minutes) it re-sends the heater\'s own target temperature, unchanged, which makes the heater report its real room temperature. It is the only thing the app ever sends to the heater.' },
  { name: 'SH_CONTROL', label: 'Let the app run the heating plan', group: 'Summerhouse heater (optional)', pattern: '^(on|off|ON|OFF|On|Off)$', help: 'on or off (off by default). On: every 10 minutes the app checks the summerhouse heater is at the plan\'s temperature (Summerhouse tab) and sets it if not. Nothing else is ever switched. Delete any Smart Life schedules for the heater first, and leave it in its normal heating mode.' },
  { name: 'SH_MORNING_C', label: 'Morning temperature, 7am to noon (°C)', group: 'Summerhouse heater (optional)', pattern: '^\\d{1,2}(\\.\\d)?$', help: 'Empty = 19.' },
  { name: 'SH_AFTERNOON_C', label: 'Afternoon temperature, noon to 5pm (°C)', group: 'Summerhouse heater (optional)', pattern: '^\\d{1,2}(\\.\\d)?$', help: 'Empty = 16. Stored heat, sun and people usually keep it near 18 to 19.' },
  { name: 'SH_EMPTY_C', label: 'Nobody in: hold at (°C)', group: 'Summerhouse heater (optional)', pattern: '^\\d{1,2}(\\.5)?$', help: 'Default 15. On a working day, once the desk plugs have been at standby and the door shut for 90 minutes (from 09:30), the heater holds this instead of the morning or afternoon temperature, until someone is back.' },
  { name: 'TUYA_TEMP_CODE', label: 'Temperature value name (only if needed)', group: 'Summerhouse heater (optional)', pattern: '^[\\w]{2,40}$', help: 'Leave empty unless "Test Smart Life heater" says it could not find the room temperature. Use the name it lists.' },
  { name: 'TUYA_TEMP_DIVISOR', label: 'Temperature divisor (only if needed)', group: 'Summerhouse heater (optional)', pattern: '^\\d{1,3}$', help: 'Use 10 if the heater reports 215 for 21.5 degrees. Empty = automatic.' },
  { name: 'TUYA_POWER_CODE', label: 'Power value name (only if needed)', group: 'Summerhouse heater (optional)', pattern: '^[\\w]{2,40}$', help: 'If the heater reports its power in watts, the name of that value.' },
  { name: 'TUYA_POWER_DIVISOR', label: 'Power divisor (only if needed)', group: 'Summerhouse heater (optional)', pattern: '^\\d{1,4}$', help: 'Use 10 if it reports 20 for 2.0 W. Empty = 1.' },
  { name: 'PLUG_CONTROL', label: 'Plugs the app may switch', group: 'Summerhouse desk and TV plugs (optional)', pattern: '^[^,]{1,40}(,[^,]{1,40}){0,3}$', help: 'Tapo plug names exactly as in the Tapo app, separated by commas, e.g. Summerhouse desk,Summerhouse TV. Only these can be switched; anything named like a heater, dishwasher, fridge or freezer never can.' },
  { name: 'PLUG_NO_GATEWAY', label: 'Don\'t switch through the gateway', group: 'Summerhouse desk and TV plugs (optional)', toggle: true, help: 'Normally the app switches the plugs through campbell-gateway on Dad\'s Wi-Fi first (when it is reading them), checks they changed, and uses Alexa (or GitHub for one plug) only if that fails within 45 seconds. Turn this on to skip the gateway.' },
  { name: 'PLUG_AUTO', label: 'Switch off when nobody is there', group: 'Summerhouse desk and TV plugs (optional)', toggle: true, help: 'At any time of day, the plugs above go off once they have been at standby power for 30 minutes (sooner just after the door opens), and come on again on working mornings or when the door opens. From Friday 18:00 to Monday 06:00, and on bank holidays and days off, nothing switches them on, not even the door.' },
  { name: 'PLUG_ON_AT', label: 'On at (working days)', group: 'Summerhouse desk and TV plugs (optional)', pattern: '^([01]\\d|2[0-3]):[0-5]\\d$', help: 'Default 08:00. Before this, press the plug\'s button or use the app.' },
  { name: 'PLUG_OFF_FROM', label: 'Watch for nobody there from', group: 'Summerhouse desk and TV plugs (optional)', pattern: '^([01]\\d|2[0-3]):[0-5]\\d$', help: 'Default 17:00. From this time (and all weekend) the plugs go off once nobody is using them.' },
  { name: 'PLUG_IDLE_W', label: 'Standby below (W)', group: 'Summerhouse desk and TV plugs (optional)', pattern: '^[\\w ,=:.-]{1,200}$', help: 'Per plug, like Dad Summerhouse Plugs=20, Billy Summerhouse Plugs=60 (each under its own limit), or one number for all of them together. Under the limit for 30 minutes means nobody is there.' },
  { name: 'ALEXA_ON_URL', label: 'Alexa link: desk and TV on', group: 'Summerhouse desk and TV plugs (optional)', secret: true, pattern: '^https://\\S+$', help: 'From URL Routine Trigger (Virtual Smart Home): the link that starts the Alexa routine turning the desk and TV plugs on. Switching then takes seconds instead of 1-2 minutes.' },
  { name: 'ALEXA_OFF_URL', label: 'Alexa link: desk and TV off', group: 'Summerhouse desk and TV plugs (optional)', secret: true, pattern: '^https://\\S+$', help: 'The same, for the routine turning them off.' },
  { name: 'TUYA_SWITCH_CODE', label: 'Switch value name (only if needed)', group: 'Summerhouse heater (optional)', pattern: '^[\\w]{2,40}$', help: 'Only if the on/off value is not called switch.' },
  { name: 'ALERT_EMAIL', label: 'Alert email', group: 'Alerts', pattern: '^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$', help: 'Where to email if three runs in a row fail.' },
  { name: 'SOLAR_MODEL_TOKEN', label: 'Solar-Model GitHub token', group: 'Solar forecast engine (separate app, optional)', secret: true, help: 'Fine-grained token for the Solar-Model repo only: Actions read and write, Contents read-only. Lets this app start the engine\'s runs and email you its daily summary.' },
  { name: 'RUNNER_CODE', label: 'One-time code from GitHub', group: 'GitHub jobs on Dad\'s server (optional)', secret: true, pattern: '^[A-Z0-9]{20,60}$', help: 'In Safari: github.com, the Solar-Model repo, Settings, Actions, Runners, New self-hosted runner, Linux, ARM64. Under Configure, copy only the capital letters and numbers after --token. It works once, for an hour. Save it here and the server connects itself within about 10 minutes, then clears the code. Works for private repos only.' },
  { name: 'DIGEST_EMAIL', label: 'Daily forecast email to', group: 'Solar forecast engine (separate app, optional)', pattern: '^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$', help: 'Where the morning forecast email goes. Empty = the alert email, or this Google account.' },
  { name: 'PV_SOURCE', label: 'Solar forecast the plan uses', group: 'Plan assumptions (these change what the plan assumes, not the inverter)', pattern: '^(blend|ours|engine|BLEND|OURS|ENGINE)$', help: 'blend (default): our forecast, Solcast and the other weather models mixed by how well each has done lately. ours: our own forecast only. engine: the separate Solar-Model engine (needs its token below; falls back to blend if its forecast is missing or over 3 hours old by day, 6 hours overnight).' },
  { name: 'HELM_LOW_POWER', label: 'Helm charges overnight only as fast as it needs to', group: 'Plan assumptions (these change what the plan assumes, not the inverter)', pattern: '^(on|off)$', help: 'on (default): one gentle charge across the cheap night, full 30 minutes before it ends, leaving the main fuse clear for the cars. off: full power, then sit full.' },
  { name: 'PV_RANGE_CASES', label: 'Cautious planning uses the engine\'s range', group: 'Plan assumptions (these change what the plan assumes, not the inverter)', pattern: '^(auto|on|off)$', help: 'auto (default): Helm tests planning on how sure each day\'s solar forecast is, and uses it only while it saves money. off: always the fixed solar cases (40%, 70%, 100%, 125% of the forecast). on: always the engine\'s plain range.' },
  { name: 'LOAD_SOURCE', label: 'House-use forecast the plan uses', group: 'Plan assumptions (these change what the plan assumes, not the inverter)', pattern: '^(auto|helm|engine|AUTO|HELM|ENGINE)$', help: 'auto (default): whichever method is winning the engine\'s nightly contest. helm: always the app\'s own learned house use. engine: the Solar-Model house-use engine (needs its token; only while the app runs the summerhouse heater; falls back to helm if the engine\'s forecast is missing or over 36 hours old).' },
  { name: 'GRID_IMPORT_A', label: 'Grid import limit (A)', group: 'Plan assumptions (these change what the plan assumes, not the inverter)', pattern: '^\\d{2,3}$', help: 'The inverter\'s own import limit the installer set (60 A): the house plus battery charging, not counting the car charger. Empty = no limit.' },
  { name: 'SUPPLY_FUSE_A', label: 'Main fuse (A)', group: 'Plan assumptions (these change what the plan assumes, not the inverter)', pattern: '^\\d{2,3}$', help: 'The house\'s main fuse (80 A at Dad\'s). Everything together, the car included, stays under it.' },
  { name: 'BATTERY_CAL', label: 'Battery calibrated from its gauge', group: 'Plan assumptions (these change what the plan assumes, not the inverter)', pattern: '^(on|off|ON|OFF)$', help: 'on (default): Helm\'s battery charges, drains and stops where the real one did over the last three weeks (learned from the battery gauge on each scored day). off: the measured 92.4% each way and an 11% floor.' },
  { name: 'SELL_RESERVE_KWH', label: 'Keep back when selling (kWh)', group: 'Plan assumptions (these change what the plan assumes, not the inverter)', pattern: '^\\d(\\.\\d)?$', help: 'Helm sells spare battery energy at the best export prices before the next cheap window. It keeps this much back in case the house uses more than forecast. 0 sells right down to the forecast. Empty = 0 (sell down to the forecast; a replay of 4-12 Dec found keeping 1 kWh back cost about 8p a day and never paid).' },
  { name: 'CAR_YIELDS', label: 'Car gives way to the battery', group: 'Plan assumptions (these change what the plan assumes, not the inverter)', pattern: '^(on|off|ON|OFF)$', help: 'on (default): under the grid import limit the battery charges at full power and the car takes what is left; the zappi\'s own grid limit must be set for this. The car catches up later in the cheap window. off: the car keeps its full rate and the battery fits around it.' },
  { name: 'LOCAL_LIVE', label: 'Live figures from the gateway', group: 'Live readings from campbell-gateway (port 502, read only)', toggle: true, help: 'When on, the app\'s live figures come from campbell-gateway\'s once-a-minute local reading, and SolisCloud is used only when the gateway has not sent one for over 2.5 minutes. Off: SolisCloud only.' },
  { name: 'EXPORT_ENABLED', label: 'Export approved', group: 'Plan assumptions (these change what the plan assumes, not the inverter)', toggle: true, help: 'Turn on only once Agile Outgoing is approved.' },
  { name: 'EXPORT_LIVE_FROM', label: 'Export paid from (date)', group: 'Plan assumptions (these change what the plan assumes, not the inverter)', pattern: '^\\d{4}-\\d{2}-\\d{2}$', help: 'The first day Agile Outgoing paid for exports, as YYYY-MM-DD (empty = 2026-11-28). Days before it count exports as earning nothing, so past costs match the real bills.' },
  { name: 'BROWN_EXPORT_OK', label: 'Grid-charged export paid', group: 'Plan assumptions (these change what the plan assumes, not the inverter)', toggle: true, help: 'Turn on only after Octopus confirms in writing that grid-charged battery export is paid.' }
];

var SETUP_ACTIONS = {
  plugPresenceLink: { label: 'Show the Alexa presence link', help: 'The link to paste into URL Switch, so the summerhouse door (via an Alexa routine) tells the app someone came in. Keep it private.' },
  gatewayConnect: { label: 'Connect the gateway', help: 'Accepts campbell-gateway\'s key (the one waiting, or the next one in 15 minutes) and shows its 6-letter code to check against the gateway. Reads only.' },
  serverConnect: { label: 'Connect the server', help: 'Accepts Dad\'s new Oracle server (the one waiting, or the next one in 15 minutes) and shows its 6-letter code to check against the server\'s own page. The server then copies the app\'s data.' },
  serverHandover: { label: 'Hand over to the server', help: 'Stops Apps Script\'s timed jobs and lets Dad\'s Oracle server run the app. The app switches to it by itself within 5 minutes.' },
  serverHandback: { label: 'Hand back to Apps Script', help: 'The way back: restarts Apps Script\'s timed jobs and puts Dad\'s server back to watch-only.' },
  serverStatus: { label: 'Server status', help: 'Whether Dad\'s Oracle server is waiting, connected or not seen yet. Reads only.' },
  gatewayStatus: { label: 'Gateway status', help: 'What campbell-gateway last read from the inverter. Reads only.' },
  testSolis:   { label: 'Test Solis', help: 'Finds the inverter and shows one mapped reading. Reads only.' },
  tick:        { label: 'Take a reading now', help: 'One read of the inverter, then a plan. Reads only.' },
  solisFields: { label: 'Show inverter field names', help: 'Lists the energy and power fields the inverter reports (names and values), so any total that shows a dash can be matched. Reads only.' },
  scoreToday:  { label: 'Score today so far', help: 'Refreshes the scoreboard.' },
  checkRates:  { label: 'Check tariff rates', help: 'Compares our configured rates with the published ones.' },
  solcastFetch: { label: 'Fetch Solcast now', help: 'Uses 2 of the daily Solcast calls.' },
  pushPredbatInputs: { label: 'Send days to Predbat', help: 'Hands finished days to the GitHub replay.' },
  pullPredbat: { label: 'Collect Predbat results', help: 'Reads finished replays into the sheet.' },
  solisHistoryLoad: { label: 'Load past days from Solis', help: 'Fills in the part of a day from before the app started (such as yesterday morning) and loads earlier days so you can look back on the dashboard. Five days per click: press it again until it says there is nothing left.' },
  weatherActual: { label: 'Save past weather', help: 'Saves what the weather really was for the last few days, so the Weather and sunlight tab can draw the solid line for a finished day. Normally runs each morning. Safe to press more than once.' },
  brightTick: { label: 'Load from Bright now', help: 'Signs in to Bright, reads Dad\'s meter half-hours for the last 3 days, and loads up to 4 months more history (it carries on every hour until the history is all in). Read only.' },
  washerTest: { label: 'Test the washing machine', help: 'With no login saved yet, checks Candy\'s sign-in and the simply-Fi service answer. With the login, signs in to Candy simply-Fi, finds the washer and reads its state, phase and time left. Read only: it never starts, stops or changes the machine. Once it works the washer is read every 10 minutes.' },
  runnerStatus: { label: 'Check the GitHub jobs set-up', help: 'Shows what the server last said about connecting to GitHub. Changes nothing.' },
  tapoTest: { label: 'Read the Tapo plugs', help: 'Shows the latest plug readings (power now, energy today) that GitHub saved, and asks GitHub for a fresh read if they are old. Read only: never switches a plug. The Tapo login lives only in the GitHub repo\'s Actions secrets.' },
  axleTest: { label: 'Test the Axle connection', help: 'Asks Axle for the grid event schedule now and shows exactly what came back: the answer, the event it found (if any) and the events saved so far. Read only.' },
  zappiNow: { label: 'Read the Zappi now', help: 'Reads the last 7 days of charging from the Zappi (read only) and shows what came back or what went wrong.' },
  tessieNow: { label: 'Read the cars now (Tessie)', help: 'Reads each car\'s battery % and odometer from Tessie right now, saves them to the car log, and shows what came back or what went wrong.' },
  swapStrings: { label: 'Swap east and west panel strings', help: 'Only if the Solar tab says the strings look swapped. Treats the inverter\'s first string as the other roof and swaps the saved roof readings to match, so the forecast learns the right roof. Press again to undo.' },
  restoreHistory: { label: 'Restore results history', help: 'Re-scores the last 7 finished days from the data still held, so a missing day (such as a night the evening job failed) appears again in Daily results. Safe to press more than once.' },
  octopusExportLoad: { label: 'Load export meter data from Octopus', help: 'Reads what the smart meter says Dad exported each finished day, and what Agile Outgoing paid for it. One read-only request. Not scored.' },
  octopusDaysLoad: { label: 'Load meter data from Octopus', help: 'Reads Dad\'s finished days from the Octopus smart meter for the Daily log. One read-only request. Not scored.' },
  tuyaLoginStart: { label: 'Start Smart Life sign-in', help: 'Shows a QR code. Scan it in the Smart Life app (Me, scan icon, top right) and approve. This only signs the app in to read.' },
  tuyaLoginFinish: { label: 'Finish Smart Life sign-in', help: 'Press after scanning. Saves the login; the app renews it by itself.' },
  tuyaListDevices: { label: 'Show my Smart Life devices', help: 'Lists the devices on the Smart Life account (names and IDs) so you can pick the heater. Only the one you pick is ever read.' },
  summerhouseCapabilities: { label: 'Show what the heater can report', help: 'Lists every value the heater can report and be told, and how old its last report is. Reads only; sends nothing.' },
  summerhouseRefresh: { label: 'Ask heater to report now', help: 'Re-sends the heater\'s own current target temperature, unchanged, which makes it report its real room temperature. This now also happens automatically before every reading (turn that off with the "Refresh the heater reading automatically" setting). Check once that the heater still shows its schedule.' },
  summerhouseTest: { label: 'Test Smart Life heater', help: 'Reads the heater once and shows everything it reports. Reads only; it switches nothing.' },
  installTriggers: { label: 'Start the schedule', help: 'Creates the timers (read every 10 min, scoring, learning). Safe to run again.' }
};

function setting_(name) { for (var i = 0; i < SETTINGS.length; i++) if (SETTINGS[i].name === name) return SETTINGS[i]; return null; }

function getSetup() {
  requireOwner_();
  var props = PropertiesService.getScriptProperties(), items = SETTINGS.map(function (s) {
    var v = props.getProperty(s.name), set = v !== null && v !== '';
    return { name: s.name, label: s.label, group: s.group, help: s.help, secret: !!s.secret, toggle: !!s.toggle, isSet: set,
      value: set && !s.secret ? v : (s.toggle ? 'false' : '') };
  });
  // Only problems from the last 3 hours are listed; older ones drop off by themselves (the full history stays in the Log tab).
  var lr = parseJson_(props.getProperty('LAST_READING'), null), lrMs = lr ? msOf_(lr.time) : 0, cutoff = new Date().getTime() - 3 * 3600e3;
  var recent = [], sh = sheet_('Log'), last = sh.getLastRow();
  if (last > 1) sh.getRange(Math.max(2, last - 29), 1, Math.min(30, last - 1), 3).getValues().forEach(function (r) {
    var t = msOf_(r[0]);
    if ((r[1] === 'WARN' || r[1] === 'ERROR') && t >= cutoff) recent.push({ time: t, level: r[1], msg: String(r[2]).slice(0, 200), recovered: lrMs > t });
  });
  return { viewLinkSet: !!prop_('VIEW_KEY'), items: items, triggers: ScriptApp.getProjectTriggers().length, triggersExpected: 9, recent: recent.slice(-6).reverse(),
    lastReadingMs: lr ? msOf_(lr.time) : null, actions: Object.keys(SETUP_ACTIONS).map(function (k) { return { name: k, label: SETUP_ACTIONS[k].label, help: SETUP_ACTIONS[k].help }; }),
    config: { tariff: currentTariff_().name, capKwh: CONFIG.planner.capKwh, exportLimitKw: CONFIG.planner.exportLimitKw, maxChargeKw: CONFIG.planner.maxChargeKw,
      reserveFrac: CONFIG.planner.reserveFrac, arrays: CONFIG.arrays.map(function (a) { return a.name.charAt(0).toUpperCase() + a.name.slice(1) + ' side: ' + a.kwp + ' kWp, ' + a.tilt + '° pitch, facing ' + ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'][Math.round(((a.azimuth + 180 + 360) % 360) / 45) % 8]; }), lat: CONFIG.lat, lon: CONFIG.lon } };
}

/** Store one setting. Returns the refreshed setup (never the secret). An empty value clears the setting. */
function saveSetting(name, value) {
  requireOwner_();
  var s = setting_(name);
  if (!s) throw new Error('Unknown setting');
  var v = String(value === null || value === undefined ? '' : value).trim(), props = PropertiesService.getScriptProperties();
  if (v === '') { props.deleteProperty(s.name); log_('INFO', 'Setting cleared: ' + s.name); return getSetup(); }
  if (v.length > 300) throw new Error('That value is too long');
  if (s.toggle) { if (v !== 'true' && v !== 'false') throw new Error('Must be on or off'); }
  else if (s.pattern) { if (!new RegExp(s.pattern).test(v)) throw new Error(s.label + ' does not look right. ' + (s.help || '')); }
  else if (/\s/.test(v)) throw new Error(s.label + ' should not contain spaces');
  props.setProperty(s.name, v);
  log_('INFO', 'Setting saved: ' + s.name + (s.secret ? ' (secret, not shown)' : ''));
  return getSetup();
}

/** A readable report of what Solis returns, for the Setup tab. Reads only. */
function solisTestReport_() {
  var list = solisPost_('/v1/api/inverterList', { pageNo: 1, pageSize: 20 }), recs = (list.page && list.page.records) || list.records || [];
  var out = { inverters: recs.map(function (r) { return { sn: r.sn, station: r.stationName }; }), mapped: null, missing: [], technical: '' };
  if (recs.length) {
    var d = solisPost_('/v1/api/inverterDetail', { sn: recs[0].sn }), m = mapDetail_(d);
    rawSheet_().appendRow([new Date(), JSON.stringify(d)]);
    out.mapped = m; Object.keys(m).forEach(function (k) { if (m[k] === null || m[k] === '' || m[k] === undefined) out.missing.push(k); });
    out.technical = JSON.stringify(d).slice(0, 2500);
  }
  return out;
}

/** Run one allowed check. Only the functions in SETUP_ACTIONS can be run; none of them can write to the inverter. */
function runSetupAction(name) {
  requireOwner_();
  if (!SETUP_ACTIONS.hasOwnProperty(name)) throw new Error('Unknown action');
  var t0 = new Date().getTime(), res;
  cacheDropBig_('dash');
  try {
    if (name === 'testSolis') { if (!prop_('SOLIS_KEY_ID') || !prop_('SOLIS_KEY_SECRET')) throw new Error('Save the Solis KeyID and KeySecret first'); res = solisTestReport_(); }
    else if (name === 'tick') { if (!prop_('SOLIS_INVERTER_SN')) throw new Error('Save the inverter serial first (use Test Solis)'); var f0 = Number(PropertiesService.getScriptProperties().getProperty('FAILS') || 0); tick();
      var f1 = Number(PropertiesService.getScriptProperties().getProperty('FAILS') || 0);
      if (f1 > f0) { var lg = sheet_('Log'), ln = lg.getLastRow(), why = 'unknown, see the Log tab in the Google Sheet'; for (var q = ln; q > 1 && q > ln - 8; q--) { var rr = lg.getRange(q, 1, 1, 3).getValues()[0]; if (rr[1] === 'ERROR') { why = String(rr[2]); break; } } throw new Error('The reading did not complete. ' + why); }
      res = 'Reading taken and saved. Latest battery level: ' + ((parseJson_(PropertiesService.getScriptProperties().getProperty('LAST_READING'), {}).m || {}).socPct) + '%.'; }
    else if (name === 'solisFields') { var rf = readSolis_().raw, ks = Object.keys(rf).filter(function (k) { return /energy|today|load|batt|power|psum|grid|pac/i.test(k) && !/Str$/.test(k) && rf[k] !== '' && rf[k] !== null; }).sort(); res = ks.map(function (k) { return k + '=' + rf[k]; }).join(', ').slice(0, 1800); }
    else if (name === 'gatewayConnect') res = gatewayConnect_();
    else if (name === 'gatewayStatus') res = gatewayStatus_();
    else if (name === 'serverStatus') res = serverStatus_();
    else if (name === 'serverConnect') res = serverConnect_();
    else if (name === 'serverHandover') res = serverHandover_();
    else if (name === 'serverHandback') res = serverHandback_();
    else if (name === 'scoreToday') { scoreToday(); res = 'Scoreboard refreshed.'; }
    else if (name === 'checkRates') { checkRates(); var rc = parseJson_(PropertiesService.getScriptProperties().getProperty('RATES_CHECK'), null); res = rc ? rc.text : 'Checked.'; }
    else if (name === 'solcastFetch') res = solcastFetch();
    else if (name === 'pushPredbatInputs') res = pushPredbatInputs();
    else if (name === 'pullPredbat') res = pullPredbat();
    else if (name === 'solisHistoryLoad') res = solisHistoryLoad();
    else if (name === 'tapoTest') res = tapoTest();
    else if (name === 'washerTest') res = washerTest();
    else if (name === 'brightTick') { res = brightTick(); try { cacheDropBig_('dash'); } catch (ec) { /* no cache */ } }
    else if (name === 'axleTest') res = axleTest();
    else if (name === 'zappiNow') { res = zappiCapture_(new Date(), 7); try { cacheDropBig_('cars'); } catch (ec) { /* none */ } }
    else if (name === 'tessieNow') { res = tessieCaptureCars_(new Date(), true).join(' '); try { cacheDropBig_('cars'); } catch (ec) { /* no cache to clear */ } }
    else if (name === 'weatherActual') { var nw = captureWeatherActual_(); res = nw ? 'Saved the real weather for ' + nw + ' day' + (nw === 1 ? '' : 's') + '. Reload the Weather and sunlight tab.' : 'Nothing new to save: the last days are already there.'; }
    else if (name === 'restoreHistory') res = restoreHistoryStart_();
    else if (name === 'swapStrings') res = swapRoofStrings_();
    else if (name === 'octopusDaysLoad') res = octopusDaysLoad();
    else if (name === 'octopusExportLoad') res = octopusExportLoad();
    else if (name === 'summerhouseTest') res = summerhouseTest();
    else if (name === 'summerhouseRefresh') res = summerhouseRefresh();
    else if (name === 'summerhouseCapabilities') res = summerhouseCapabilities();
    else if (name === 'runnerStatus') res = runnerStatus();
    else if (name === 'plugPresenceLink') res = plugPresenceLink();
    else if (name === 'tuyaLoginStart') res = tuyaLoginStart();
    else if (name === 'tuyaLoginFinish') res = tuyaLoginFinish();
    else if (name === 'tuyaListDevices') res = tuyaListDevices();
    else if (name === 'installTriggers') { installTriggers(); res = 'Schedule started: ' + ScriptApp.getProjectTriggers().length + ' timers.'; }
  } catch (e) {
    var msg = String(e && e.message ? e.message : e);
    ['SOLIS_KEY_SECRET', 'SOLIS_KEY_ID', 'OCTOPUS_API_KEY', 'SOLCAST_API_KEY', 'GITHUB_TOKEN', 'TUYA_USER_CODE', 'AXLE_TOKEN'].forEach(function (k) { var sv = prop_(k); if (sv && sv.length > 3) msg = msg.split(sv).join('[hidden]'); });
    return { ok: false, name: name, message: msg.slice(0, 300) };
  }
  return { ok: true, name: name, result: res, ms: new Date().getTime() - t0 };
}

/** Re-scoring 7 days takes longer than a phone will wait, so it runs in the background: this starts it and returns; pressing the button again reports how it went. */
function restoreHistoryStart_() {
  var props = PropertiesService.getScriptProperties(), st = parseJson_(props.getProperty('RESTORE_STATE'), null), now = new Date().getTime();
  if (st && st.state === 'running' && now - st.t < 8 * 60e3) return 'Still re-scoring in the background (started ' + Math.round((now - st.t) / 60e3) + ' min ago). Press again in a minute.';
  if (st && st.state === 'done' && now - st.t < 30 * 60e3 && !st.shown) { st.shown = true; props.setProperty('RESTORE_STATE', JSON.stringify(st)); return 'Finished: re-scored ' + st.n + ' days. Check Daily results.'; }
  if (st && st.state === 'error' && !st.shown) { st.shown = true; props.setProperty('RESTORE_STATE', JSON.stringify(st)); return 'It stopped with an error: ' + st.msg + ' Press again to retry.'; }
  props.setProperty('RESTORE_STATE', JSON.stringify({ state: 'running', t: now }));
  ScriptApp.getProjectTriggers().forEach(function (tr) { if (tr.getHandlerFunction() === 'restoreHistoryRun') ScriptApp.deleteTrigger(tr); });
  ScriptApp.newTrigger('restoreHistoryRun').timeBased().after(5000).create();
  return 'Started in the background. It takes a few minutes: press this button again shortly to see the result.';
}
function restoreHistoryRun() {
  var props = PropertiesService.getScriptProperties(), t0 = new Date().getTime();
  ScriptApp.getProjectTriggers().forEach(function (tr) { if (tr.getHandlerFunction() === 'restoreHistoryRun') ScriptApp.deleteTrigger(tr); });
  try { rescoreRecent(7); props.setProperty('RESTORE_STATE', JSON.stringify({ state: 'done', t: new Date().getTime(), n: 7 })); }
  catch (e) { props.setProperty('RESTORE_STATE', JSON.stringify({ state: 'error', t: t0, msg: String(e.message).slice(0, 160) })); }
}

/** Settings button: what Dad's server last said about running the GitHub jobs (runner.sh writes it; never the code). */
function runnerStatus() {
  var s = String(prop_('RUNNER_STATE', '') || '');
  if (prop_('RUNNER_CODE')) return 'The code is saved. The server picks it up within about 10 minutes.' + (s ? '\nBefore that: ' + s : '');
  return s || 'Not set up yet. Type the one-time code from GitHub above and save it.';
}
