"""Outside watchdog for the solar app (automation audit phase 1, 9 Dec 2026).

Reads live/heartbeat.json (written by the app every 30 minutes) and decides:
  - the app has not run for more than APP_LIMIT_MIN minutes  -> Google has probably stopped it
  - no good inverter reading for more than READ_LIMIT_MIN     -> SolisCloud or the logger is down
  - FAILS_LIMIT failed reads in a row
When something is wrong it opens one issue labelled 'watchdog' (or leaves the open one as it is);
when everything is fine again it closes that issue with a note. It never changes anything in the house.
Run with --test to check the decision logic only (no GitHub calls).
"""
import json, os, subprocess, sys, time
from datetime import datetime, timezone
from zoneinfo import ZoneInfo

APP_LIMIT_MIN = 50       # heartbeat every 30 min, reading job every 10 min: 50 min means at least one heartbeat was missed
READ_LIMIT_MIN = 60      # Solis readings every 10 min
FAILS_LIMIT = 6          # an hour of failed reads (the app itself emails at 3)
GATEWAY_LIMIT_MIN = 30   # campbell-gateway reads every 10 s (18 Dec 2026)
LOGGER_LIMIT_MIN = 15    # the gateway pings the logger every minute
SERVER_LIMIT_MIN = 50    # Dad's Oracle server reports every 15 min (live/server.json)
LABEL = 'watchdog'
OWNER = '@billycampbell1302'
UK = ZoneInfo('Europe/London')


def uk(ms):
    return datetime.fromtimestamp(ms / 1000, tz=timezone.utc).astimezone(UK).strftime('%a %d %b %H:%M')


def problems(hb, now_ms, srv=None):
    """Pure: the list of things wrong, each a plain sentence. Empty when all is well."""
    out = []
    if srv and srv.get('at'):
        sa = (now_ms - datetime.fromisoformat(srv['at'].replace('Z', '+00:00')).timestamp() * 1000) / 60000
        if sa > SERVER_LIMIT_MIN:
            out.append('Dad\'s Oracle server has not reported for %d minutes (last at %s). The home-energy box may be down or restarting.' % (sa, uk(now_ms - sa * 60000)))
    if not hb or not hb.get('t'):
        return out   # no heartbeat yet (first deploy): nothing more to judge
    app_age = (now_ms - hb['t']) / 60000
    if app_age > APP_LIMIT_MIN:
        heater = hb.get('heater') or {}
        h = ''
        if heater.get('want') is not None:
            h = ' The summerhouse heater keeps its last setting until the app is back (it was on "%s", %s °C).' % (heater.get('block') or 'plan', heater.get('want'))
        who = 'Dad\'s server has probably stopped it' if hb.get('from') == 'server' else 'Google has probably stopped it, for example because the daily runtime allowance ran out'
        out.append('The app has not run for %d minutes (last at %s). %s.%s' % (app_age, uk(hb['t']), who, h))
        return out   # the other checks are meaningless while the app is not running
    ra = hb.get('readingAgeMin')
    if ra is not None and ra + app_age > READ_LIMIT_MIN:
        out.append('No good inverter reading for %d minutes. SolisCloud or the inverter\'s data logger may be down; the battery carries on with Solis AI.' % (ra + app_age))
    if (hb.get('fails') or 0) >= FAILS_LIMIT:
        out.append('%d inverter reads have failed in a row.' % hb['fails'])
    ld = hb.get('loggerDownNowMin')
    if ld is not None and ld >= LOGGER_LIMIT_MIN:
        out.append('The Solis logger has not answered the gateway for %d minutes. It may have dropped off Dad\'s Wi-Fi; SolisCloud readings will stop too.' % ld)
    ga = hb.get('gatewayAgeMin')
    if ga is not None and ga + app_age > GATEWAY_LIMIT_MIN:
        out.append('campbell-gateway has not sent a reading for %d minutes. It may have lost Dad\'s Wi-Fi or power; the app falls back to SolisCloud.' % (ga + app_age))
    return out


def gh(*args):
    return subprocess.run(['gh'] + list(args), capture_output=True, text=True, check=False)


def main():
    now_ms = time.time() * 1000
    try:
        hb = json.load(open('live/heartbeat.json'))
    except Exception:
        hb = None
    try:
        srv = json.load(open('live/server.json'))
    except Exception:
        srv = None
    found = problems(hb, now_ms, srv)
    repo = os.environ['REPO']
    r = gh('issue', 'list', '-R', repo, '--label', LABEL, '--state', 'open', '--json', 'number', '-q', '.[0].number')
    open_no = (r.stdout or '').strip()
    if found:
        print('PROBLEM:', ' | '.join(found))
        if open_no:
            return 0   # already raised: one notification, not one every half hour
        gh('label', 'create', LABEL, '-R', repo, '--color', 'D93F0B', '--description', 'The outside watchdog found the app quiet', '--force')
        extra = '' if (hb or {}).get('alertEmailSet') else '\n\nThe app has no alert email set (Settings, Alerts), so it cannot email you itself.'
        body = OWNER + ' the solar app needs a look.\n\n- ' + '\n- '.join(found) + extra + '\n\nThis closes by itself once the app is running and reading again.'
        r = gh('issue', 'create', '-R', repo, '--label', LABEL, '--title', 'Solar app has gone quiet', '--body', body)
        print(r.stdout or r.stderr)
    else:
        print('OK: app ran at', uk(hb['t']) if hb and hb.get('t') else 'unknown (no heartbeat yet)')
        if open_no:
            gh('issue', 'close', open_no, '-R', repo, '--comment', 'Back to normal: the app ran at %s and is reading the inverter again.' % uk(hb['t']))
    return 0


def test():
    now = 1796900000000
    assert problems(None, now) == []
    ok = {'t': now - 20 * 60000, 'readingAgeMin': 5, 'fails': 0}
    assert problems(ok, now) == []
    quiet = {'t': now - 80 * 60000, 'readingAgeMin': 5, 'fails': 0, 'heater': {'block': 'Night soak at the 9.4p rate', 'want': 22}}
    p = problems(quiet, now)
    assert len(p) == 1 and 'not run for 80 minutes' in p[0] and '22' in p[0], p
    noread = {'t': now - 10 * 60000, 'readingAgeMin': 70, 'fails': 7}
    p = problems(noread, now)
    assert len(p) == 2 and 'No good inverter reading for 80 minutes' in p[0] and '7 inverter reads' in p[1], p
    gw = {'t': now - 10 * 60000, 'readingAgeMin': 5, 'fails': 0, 'gatewayAgeMin': 40}
    p = problems(gw, now)
    assert len(p) == 1 and 'campbell-gateway' in p[0], p
    assert problems(dict(gw, gatewayAgeMin=2), now) == []
    p = problems(dict(gw, gatewayAgeMin=2, loggerDownNowMin=20), now)
    assert len(p) == 1 and 'logger has not answered' in p[0], p
    old = datetime.fromtimestamp((now - 90 * 60000) / 1000, tz=timezone.utc).isoformat().replace('+00:00', 'Z')
    p = problems(ok, now, {'at': old})
    assert len(p) == 1 and 'Oracle server has not reported for 90' in p[0], p
    print('watchdog tests ok')


if __name__ == '__main__':
    if '--test' in sys.argv:
        test()
    else:
        sys.exit(main())
