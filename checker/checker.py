"""The separate checker (27 Dec 2026, Billy: the app "marks its own homework").

A program of its own that shares no code with the app. For each finished day it starts again from
  - the inverter's raw records (archive/solis5), exactly as SolisCloud sent them,
  - the smart meter's day totals and the car charger's hours,
  - prices it fetches itself from Octopus,
works out what happened, and sets that beside what the app says (live/state.json, archive/<day>.json).
Anything that doesn't match is written to live/checker.json, which the app shows on Home and System, and raised as one GitHub issue.

Read only: it never changes the app's figures or anything in the house.
DON'T import, copy or generate code from src/ here, and don't "fix" a mismatch by copying the app's method: two different ways to the same answer is the point.

  python3 checker/checker.py            check the last 10 finished days, write live/checker.json
  python3 checker/checker.py --days 45  look further back (prints, and writes with --write)
  python3 checker/checker.py --test     the logic only, on made-up days
"""
import json, os, re, subprocess, sys, time, urllib.request
from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo

UK = ZoneInfo('Europe/London')
OWNER = '@billycampbell1302'
LABEL = 'checker'
KEEP_DAYS = 10
# How far apart two honest ways of counting may be: (least amount, share of the figure). From 35 days of records, 22 Nov to 26 Dec 2026.
TOL = {
    'solar': (0.45, 0.08), 'house': (0.9, 0.05), 'bought': (0.7, 0.05), 'sold': (0.45, 0.2),
    'meter_bought': (2.0, 0.06), 'meter_sold': (0.45, 0.2), 'grid_cost': (15.0, 0.05), 'price': (0.06, 0.0), 'car': (0.6, 0.05),
}
HELM_TOL_P = 20.0        # Helm's saving, worked out two ways
LATE_DAYS = 4            # the smart meter's day should have arrived by now


def num(v):
    try:
        f = float(v)
        return f if f == f else None
    except (TypeError, ValueError):
        return None


def uk_day(ms):
    return datetime.fromtimestamp(ms / 1000, tz=UK).strftime('%Y-%m-%d')


def day_start(ds):
    y, m, d = map(int, ds.split('-'))
    return int(datetime(y, m, d, tzinfo=UK).timestamp() * 1000)


def next_day(ds):
    return (date.fromisoformat(ds) + timedelta(days=1)).isoformat()


def differ(kind, a, b):
    least, share = TOL[kind]
    return abs(a - b) > max(least, share * max(abs(a), abs(b)))


# ---------- what really happened, from the raw records ----------

def flows(records, start, end):
    """Short steps [(ms, hours, grid kW + bought, solar kW, house kW, battery %)] from the inverter's own records."""
    seen = {}
    for r in records or []:
        t = num(r.get('dataTimestamp'))
        if t is not None and start <= t < end:
            seen[int(t)] = r
    ts = sorted(seen)
    out = []
    for i, t in enumerate(ts):
        nxt = ts[i + 1] if i + 1 < len(ts) else min(end, t + 300000)
        r, q = seen[t], seen[ts[i + 1]] if i + 1 < len(ts) else seen[t]
        hrs = min((nxt - t) / 3.6e6, 0.25)
        mean = lambda k: ((num(r.get(k)) or 0) + (num(q.get(k)) or 0)) / 2000
        pv = sum((num(r.get('uPv%d' % n)) or 0) * (num(r.get('iPv%d' % n)) or 0) for n in range(1, 5)) / 1000
        out.append((t, hrs, -mean('pSum'), pv, mean('familyLoadPower'), num(r.get('batteryCapacitySoc'))))
    return out


def counter_top(records, key, start, end):
    """The day's highest reading of a counter that restarts at midnight. The first 20 minutes can still show yesterday's total, so they are left out."""
    v = [num(r.get(key)) for r in records or [] if start + 1200000 <= (num(r.get('dataTimestamp')) or 0) < end]
    v = [x for x in v if x is not None]
    return max(v) if v else None


def rework(records, ds, car_hours, price):
    """A day worked out from scratch. car_hours: {hour start ms: kWh}. price(ms) -> (buy p, sell p) or None."""
    start, end = day_start(ds), day_start(next_day(ds))
    F = flows(records, start, end)
    if not F:
        return None
    o = {'hours': sum(f[1] for f in F), 'bought': 0.0, 'cheap': 0.0, 'sold': 0.0, 'to_car': 0.0, 'to_carP': 0.0, 'solar_dc': 0.0, 'house': 0.0, 'gridP': 0.0, 'soldP': 0.0, 'priced': True}
    gaps = [(b[0] - a[0]) / 60000 for a, b in zip(F, F[1:])]
    o['gap_min'] = max(gaps + [(F[0][0] - start) / 60000, (end - F[-1][0]) / 60000])
    prices = [price(start + k * 1800000) for k in range(int((end - start) / 1800000))]
    low = min([p[0] for p in prices if p], default=None)
    out_by_hour = {}
    for t, h, g, pv, load, soc in F:
        if g < 0:
            k = t - t % 3600000
            out_by_hour[k] = out_by_hour.get(k, 0) - g * h
    share = {}   # the car charger is wired outside the inverter's meter: what the inverter "sells" while the car charges goes into the car first
    for k, kwh in out_by_hour.items():
        share[k] = min(1.0, car_hours.get(k, 0) / kwh) if kwh > 0 else 0
    for t, h, g, pv, load, soc in F:
        p = prices[int((t - start) / 1800000)]
        o['solar_dc'] += pv * h
        o['house'] += load * h
        if p is None:
            o['priced'] = False
            p = (0, 0)
        if g >= 0:
            o['bought'] += g * h
            o['gridP'] += g * h * p[0]
            if low is not None and p[0] <= low + 0.01:
                o['cheap'] += g * h
        else:
            c = share.get(t - t % 3600000, 0)
            o['to_car'] += -g * h * c
            o['to_carP'] += -g * h * c * max(0.0, p[1] - p[0])   # agreed rule: what comes out of Dad's battery costs the car the selling price when that is higher, as Dad could have sold it
            o['sold'] += -g * h * (1 - c)
            o['soldP'] += -g * h * (1 - c) * p[1]
            o['gridP'] += g * h * ((1 - c) * p[1] + c * p[0])   # the car pays the buying price for what it takes
    o['solar_count'] = counter_top(records, 'eToday', start, end)
    o['bought_count'] = counter_top(records, 'gridPurchasedTodayEnergy', start, end)
    o['sold_count'] = counter_top(records, 'gridSellTodayEnergy', start, end)
    mine = {k: v for k, v in car_hours.items() if start <= k < end and v > 0}
    o['car'] = sum(mine.values())
    o['carP'] = car_cost(mine, price)
    if o['carP']:
        o['carP'] += o['to_carP']
    return o


def car_cost(hours, price):
    """Pence for what the car took. The charger only reports whole hours, and the cheap rate starts at half past: in an hour with two prices the charge is taken to be
    in the cheap half, as far as the charger could have given it (7.4 kW). A stretch of hours in a row with under 1 kWh in all is the charger miscounting with no car there."""
    runs, last = [], None
    for k in sorted(hours):
        if last is None or k - last > 3600000:
            runs.append([])
        runs[-1].append(k)
        last = k
    t = 0.0
    for k, v in [(k, hours[k]) for r in runs if sum(hours[q] for q in r) >= 1 for k in r]:
        a, b = price(k), price(k + 1800000)
        if a is None or b is None:
            return None
        lo, hi = min(a[0], b[0]), max(a[0], b[0])
        t += v * lo if hi - lo < 0.01 else min(v, 3.9) * lo + max(0.0, v - 3.9) * hi
    return t


# ---------- Helm's score, replayed another way ----------

def halves_of(F, start, price, car=None):
    """[(steps [(grid kW, the house's own need kW, hours, battery %)], (buy, sell))] for the 48 half hours, or None."""
    out = []
    for k in range(48):
        a = start + k * 1800000
        part = [(f[2], f[4] - f[3] * 0.96, f[1], f[5]) for f in F if a <= f[0] < a + 1800000]   # its own need: use less solar (4% lost turning it into mains power)
        p = price(a)
        if not part or p is None:
            return None
        if (car or {}).get(a - a % 3600000, 0) > 1:   # what the battery gives while the car charges goes into the car, which pays the buying price
            p = (p[0], p[0])
        out.append((part, p))
    return out


def battery_of(H):
    """What the battery really did: (% at the start, % at the end, kWh into it for each 1% up, kWh out of it for each 1% down, kW still bought while it runs the house).
    The last one is real: the inverter always lets a little through from the grid by day, whoever is in charge."""
    into = outof = up = down = 0.0
    last = None
    leak = leak_h = 0.0
    low = min(p[0] for part, p in H)
    for part, p in H:
        for g, n, h, soc in part:
            if p[0] > low + 0.01 and soc and soc > 14 and -0.4 < g < 0.5:
                leak, leak_h = leak + g * h, leak_h + h
            b = (g - n) * h
            into, outof = (into + b, outof) if b > 0 else (into, outof - b)
            if soc:
                if last is not None:
                    up, down = up + max(0, soc - last), down + max(0, last - soc)
                last = soc
    first = next((x[3] for part, p in H for x in part if x[3]), None)
    if first is None or up < 15 or down < 15:
        return None
    return first, last, into / up, outof / down, leak / leak_h if leak_h else 0.0


def play(H, acts, bat, floor):
    """Pence for the day if the battery had been told acts: 48 x ('self', None), ('hold', None), ('to', level) by the end of the half hour, or ('sell', % to sell).
    What is left at midnight is worth what it costs to put back at the cheapest price."""
    s, end, k_in, k_out, leak = bat
    low = min(p[0] for part, p in H)
    cost = 0.0
    for (part, p), (kind, x) in zip(H, acts):
        hrs = sum(q[2] for q in part)
        steady = 0.0
        if kind == 'to':
            steady = max(0.0, x - s) * k_in / hrs
        elif kind == 'sell':
            steady = -x * k_out / hrs
        for g, n, h, soc in part:
            b = -n + (leak if p[0] > low + 0.01 else 0.0) if kind == 'self' else max(0.0, -n) if kind == 'hold' else steady if kind == 'sell' else max(steady, -n)
            b = min(b, (100 - s) * k_in / h) if b > 0 else max(b, -max(0.0, s - floor) * k_out / h)
            s += b * h / (k_in if b > 0 else k_out)
            y = n + b
            cost += (y * p[0] if y > 0 else y * p[1]) * h
    return cost - (s - end) * k_in * low


def acts_from(H, moved):
    """What the battery was being told, read back from how many % it moved in each half hour."""
    low = min(p[0] for part, p in H)
    out = []
    for (part, p), (a, b, sold) in zip(H, moved):
        cheap = p[0] <= low + 0.01
        out.append(('to', b) if cheap and b - a > 0.4 else ('sell', a - b) if sold else ('hold', None) if cheap else ('self', None))
    return out


def best_cost(H, bat, floor, kw=7.7):
    """The cheapest the day could have been with everything known in advance: every battery level, every half hour, any mix of running the house, holding, charging and selling."""
    s0, end, k_in, k_out, leak = bat
    low = min(p[0] for part, p in H)
    s0 = max(int(floor), min(100, int(round(s0))))
    up, dn = int(kw * 0.5 / k_in) + 1, int(kw * 0.5 / k_out) + 1
    now = {s0: 0.0}
    for part, p in H:
        need = sum(max(0.0, q[1]) * q[2] for q in part)
        spare = sum(max(0.0, -q[1]) * q[2] for q in part)
        hrs = sum(q[2] for q in part)
        c = {}
        through = leak * hrs if p[0] > low + 0.01 else 0.0
        for d in range(-dn, up + 1):
            kwh = d * (k_in if d > 0 else k_out)
            pool, sign = (spare, -1) if d > 0 else (need, 1)
            f = min(1.0, abs(kwh) / pool) if pool > 0 else 0.0
            steady = (kwh - (pool * f if d > 0 else -pool * f)) / hrs
            t = 0.0
            for g, n, h, soc in part:
                y = n - sign * max(0.0, sign * n) * f + steady
                t += (y * p[0] if y > 0 else y * p[1]) * h
            c[d] = t + (max(0.0, through - max(0.0, need + kwh)) * p[0] if d < 0 and -kwh <= need else 0.0)   # running the house never gets the bought amount below the trickle
        nxt = {}
        for s, v in now.items():
            for d, x in c.items():
                q = s + d
                if floor <= q <= 100 and v + x < nxt.get(q, 1e18):
                    nxt[q] = v + x
        now = nxt
    return min(v - (s - end) * k_in * low for s, v in now.items())


def helm_check(F, ds, pack, price, car=None):
    """Helm's and the best possible result for the day in pence against what really happened (minus = cheaper), and how far the replay of the real day was out. None when it can't be done."""
    P = (pack or {}).get('paths') or {}
    path, did = P.get('ours'), (pack or {}).get('oursActions')
    if not path or not did or len(path) < 49 or len(did) < 48 or any(num(v) is None for v in path[:49]):
        return None
    start = day_start(ds)
    if day_start(next_day(ds)) - start != 86400000:
        return None
    H = halves_of(F, start, price, car)
    bat = battery_of(H) if H else None
    if not bat:
        return None
    floor = 12
    lev = [next((q[3] for q in part if q[3]), None) for part, p in H] + [bat[1]]
    if any(v is None for v in lev):
        return None
    real = play(H, acts_from(H, [(lev[k], lev[k + 1], sum(-q[0] * q[2] for q in H[k][0]) > 0.25 and lev[k + 1] < lev[k]) for k in range(48)]), bat, floor)
    helm = play(H, acts_from(H, [(path[k], path[k + 1], did[k] == 'EXPORT' and path[k + 1] < path[k]) for k in range(48)]), bat, floor)
    bought = sum((q[0] * p[0] if q[0] > 0 else q[0] * p[1]) * q[2] for part, p in H for q in part)
    return {'helm': helm - bought, 'best': best_cost(H, bat, floor) - bought, 'out': real - bought}


# ---------- setting the two side by side ----------

def check_day(ds, W, app, meter, today, helm=None, car_known=True):
    """Pure. W: rework(). app: what the app says {solar, house, bought, sold, gridP, helm, best, priceGap}. meter: {bought, cheap, halves, sold, soldP, soldHalves}.
    Returns [{k, ok (True, False or None = can't tell yet), say, app, mine}]."""
    out = []

    def add(k, ok, say, a=None, m=None):
        out.append({'k': k, 'ok': ok, 'say': say, 'app': None if a is None else round(a, 2), 'mine': None if m is None else round(m, 2)})

    age = (date.fromisoformat(today) - date.fromisoformat(ds)).days
    if not W or W['hours'] < 23 or W['gap_min'] > 30:
        add('records', False if age >= 2 else None, 'the inverter\'s records are missing' if not W else 'the inverter\'s records have a gap of %d minutes' % W['gap_min'])
        if not W or W['hours'] < 23:
            return out
    names = {'solar': 'Solar made', 'house': 'House use', 'bought': 'Bought through the inverter', 'sold': 'Sold'}
    mine = {'solar': W['solar_dc'], 'house': W['house'], 'bought': W['bought'], 'sold': W['sold']}
    for k in ('solar', 'house', 'bought', 'sold') if car_known else ('solar', 'house', 'bought'):   # what was sold can't be told apart from what the car took without the charger's hours
        if app.get('part'):
            break   # the app itself says it doesn't have the whole day
        a = app.get(k)
        if a is None:
            add(k, False if age >= 2 else None, names[k] + ': the app has no figure')
            continue
        second = {'solar': W['solar_count'], 'bought': W['bought_count']}.get(k)   # the inverter's own counter: right even where the power readings are 5 minutes apart
        bad = differ(k, a, mine[k]) and (second is None or differ(k, a, second))
        add(k, not bad, '%s: the app says %.1f kWh, the raw records say %.1f' % (names[k], a, mine[k]), a, mine[k])
    # the inverter's own counter against its power readings: a second opinion on the records themselves
    if W['solar_count'] is not None and differ('solar', W['solar_count'], W['solar_dc']):
        add('counter', False, 'The inverter\'s solar counter says %.1f kWh but its power readings add up to %.1f' % (W['solar_count'], W['solar_dc']), W['solar_count'], W['solar_dc'])
    # the smart meter
    M = meter or {}
    halves = int((day_start(next_day(ds)) - day_start(ds)) / 1800000)
    if not car_known:
        pass
    elif M.get('bought') is None:
        add('meter', False if age >= LATE_DAYS else None, 'The smart meter\'s day hasn\'t arrived')
    else:
        if M.get('halves') is not None and M['halves'] != halves:
            add('meter_halves', False, 'The smart meter\'s day has %d half hours of buying instead of %d' % (M['halves'], halves))
        want = W['bought'] + W['car'] - W['to_car']
        bad = differ('meter_bought', M['bought'], want)
        add('meter_bought', not bad, 'The smart meter says %.1f kWh was bought; the inverter and the charger make it %.1f' % (M['bought'], want), M['bought'], want)
    if car_known and M.get('sold') is not None:
        bad = differ('meter_sold', M['sold'], W['sold'])
        short = M.get('soldHalves') is not None and M['soldHalves'] != halves   # a missing half hour with nothing sold in it changes nothing, so only the total counts
        add('meter_sold', not bad, 'The export meter says %.1f kWh was sold; the raw records say %.1f%s' % (M['sold'], W['sold'], ' (the meter\'s day has %d half hours instead of %d)' % (M['soldHalves'], halves) if short else ''), M['sold'], W['sold'])
    # prices and money
    if app.get('priceGap') is not None:
        add('price', app['priceGap'] <= TOL['price'][0], 'The app\'s prices are up to %.2fp away from the supplier\'s own list' % app['priceGap'], app['priceGap'], 0)
    if car_known and W['priced'] and app.get('gridP') is not None:
        bad = differ('grid_cost', app['gridP'], W['gridP'])
        add('grid_cost', not bad, 'What the grid cost the house: the app says %s, the raw records say %s' % (gbp(app['gridP']), gbp(W['gridP'])), app['gridP'], W['gridP'])
    # Helm
    if helm:
        if app.get('helm') is not None:
            bad = abs(app['helm'] - helm['helm']) > HELM_TOL_P
            add('helm', not bad, 'Helm\'s result: the app says %s, replayed separately it is %s' % (saved(app['helm']), saved(helm['helm'])), app['helm'], helm['helm'])
            if app['helm'] < helm['best'] - HELM_TOL_P:
                add('helm_limit', False, 'Helm is said to have saved more than was possible that day (%s against %s)' % (saved(app['helm']), saved(helm['best'])), app['helm'], helm['best'])
        if app.get('best') is not None:
            bad = app['best'] < helm['best'] - HELM_TOL_P
            add('best', not bad, 'The best possible result: the app says %s, but %s is the most there was' % (saved(app['best']), saved(helm['best'])), app['best'], helm['best'])
    return out


def gbp(p):
    return ('-' if p < 0 else '') + '£%.2f' % (abs(p) / 100)


def saved(p):
    return 'the same' if abs(p) < 0.5 else '%dp %s' % (round(abs(p)), 'cheaper' if p < 0 else 'dearer')


def bill_of(W, meter, prices, stand):
    """The day's electricity bill and Dad's part of it, in pence, from the smart meter's totals and Octopus's own prices: bought + standing charge, less what was sold, less the car.
    The app compares these with what it shows, so no figure has to leave it."""
    if not W or stand is None or not all(prices) or meter.get('bought') is None or meter.get('cheap') is None:
        return None
    low, high = min(p[0] for p in prices), max(p[0] for p in prices)
    if any(low + 0.05 < p[0] < high - 0.05 for p in prices):
        return None   # more than two buying prices: the meter's two totals aren't enough
    b = meter['cheap'] * low + (meter['bought'] - meter['cheap']) * high + stand
    dad = b - meter['soldP'] - W['carP'] if meter.get('soldP') is not None and W['carP'] is not None else None
    return {'bill': round(b, 1), 'dad': None if dad is None else round(dad, 1)}


# ---------- fetching and reading ----------

def load(path):
    try:
        with open(path) as f:
            return json.load(f)
    except (OSError, ValueError):
        return None


API = {'octopus': 'https://api.octopus.energy', 'edf': 'https://api.edfgb-kraken.energy', 'eonnext': 'https://api.eonnext-kraken.energy'}   # each supplier's own public price list


def fetch_prices(product, region, frm, to, what='standard-unit-rates', who='octopus'):
    """Octopus's own published prices {half hour ms: p}, or None. Pages are followed one by one and every half hour must be there."""
    code = 'E-1R-%s-%s' % (product, region.strip('_'))
    iso = lambda ms: datetime.fromtimestamp(ms / 1000, tz=timezone.utc).strftime('%Y-%m-%dT%H:%MZ')
    rows = []
    a = frm
    while a < to:   # ten days at a time, so an answer is always one page
        b = min(to, a + 10 * 86400000)
        url = '%s/v1/products/%s/electricity-tariffs/%s/%s/?page_size=1500&period_from=%s&period_to=%s' % (API[who], product, code, what, iso(a), iso(b))
        got = None
        for k in range(3):
            try:
                req = urllib.request.Request(url, headers={'User-Agent': 'solar-shadow-checker', 'Accept': 'application/json'})
                got = json.load(urllib.request.urlopen(req, timeout=30))
                break
            except Exception as e:
                err = e
                time.sleep(2 * (k + 1))
        if got is None:
            print('prices: %s: %s' % (product, err))
            return None
        rows += got.get('results') or []
        a = b
    ms = lambda s: int(datetime.fromisoformat(s.replace('Z', '+00:00')).timestamp() * 1000)
    return spread([(ms(r['valid_from']), ms(r['valid_to']) if r.get('valid_to') else to, r['value_inc_vat']) for r in rows if r.get('payment_method') != 'NON_DIRECT_DEBIT'], frm, to)


def spread(rows, frm, to):
    out = {}
    for a, b, v in rows:
        t = max(frm, a - a % 1800000)
        while t < min(b, to):
            out[t] = float(v)
            t += 1800000
    return out


def saved_prices(product, region, frm, to):
    """Only when Octopus can't be reached: the copy the app uses. Then prices aren't an independent check, and that is said."""
    T = load('live/tariffs.json') or {}
    r = (((T.get('sources') or {}).get('octopus') or {}).get('rates') or {}).get('E-1R-%s-%s' % (product, region.strip('_')))
    return spread([(x[0], x[1] or to, x[2]) for x in r['rows']], frm, to) if r else None


def by_day(rows):
    out = {}
    for r in rows or []:
        d = uk_day(r[0]) if isinstance(r[0], (int, float)) else str(r[0]).lstrip("'")[:10]
        out[d] = r
    return out


def deal_on(rows, day):
    """The deal in force on a day, or None before the first."""
    hit = None
    for e in sorted(rows or [], key=lambda e: e['from']):
        if e['from'] <= day:
            hit = e
    return hit


def run(days, now_ms, offline=False):
    S = load('live/state.json')
    if not S:
        raise SystemExit('live/state.json could not be read')
    today = uk_day(now_ms)
    want = [(date.fromisoformat(today) - timedelta(days=k)).isoformat() for k in range(1, days + 1)][::-1]
    daily, octd, octx, hr = by_day(S.get('Daily')), by_day(S.get('OctopusDays')), by_day(S.get('OctopusExport')), by_day(S.get('HelmReal'))
    want = [d for d in want if d in daily or d >= min(daily or [today])]
    car = {}
    for r in S.get('ZappiHours') or []:
        d = datetime.fromisoformat(str(r[0]).lstrip("'")[:10]).replace(tzinfo=timezone.utc)
        t = int(d.timestamp() * 1000) + int(r[1]) * 3600000
        car[t] = car.get(t, 0) + (num(r[2]) or 0) + (num(r[3]) or 0 if len(r) > 3 else 0)
    first_car = min(car) if car else None
    # which deal: only checked against Octopus while Dad is on an Octopus deal the app names
    last_rate = (S.get('Rates') or [[None] * 7])[-1]
    m = re.search(r'\(([A-Z0-9-]+)\)', str(last_rate[6] if len(last_rate) > 6 else ''))
    region = (load('live/tariff-request.json') or {}).get('region', '_A')
    frm, to = day_start(want[0]), day_start(today)
    buy = sell = None
    own = True
    standing = None
    if m:
        if not offline:
            buy, sell = fetch_prices(m.group(1), region, frm, to), fetch_prices('AGILE-OUTGOING-19-05-13', region, frm, to)
            standing = fetch_prices(m.group(1), region, frm, to, 'standing-charges')
        if not buy or not sell:
            own = False
            buy, sell = saved_prices(m.group(1), region, frm, to), saved_prices('AGILE-OUTGOING-19-05-13', region, frm, to)
    # 30 Dec 2026: from the day Dad leaves Octopus. The app says which deal is on which day; the prices are read here from that supplier's own list.
    deals = S.get('Deals') or {}
    moved = {}
    for d in want:
        i, x = deal_on(deals.get('imp'), d), deal_on(deals.get('exp'), d)
        if (i or x) and buy is not None and sell is not None:
            a, b = day_start(d), day_start(next_day(d))
            for t in range(a, b, 1800000):   # nothing is carried over from the old supplier
                if i:
                    buy.pop(t, None)
                if x and x.get('kind') != 'agile':
                    sell.pop(t, None)
            if i and not offline:
                got = re.match(r'E-1R-(.+)-[A-P]$', str(i.get('code')))
                if got and i.get('sid') in API:
                    buy.update(fetch_prices(got.group(1), region, a, b, who=i['sid']) or {})
                    moved[d] = (fetch_prices(got.group(1), region, a, b, 'standing-charges', who=i['sid']) or {}).get(a)
            if x and x.get('kind') != 'agile':   # no public list for these: what Billy entered, nothing at all while there is no export deal
                for k, t in enumerate(range(a, b, 1800000)):
                    sell[t] = 0.0 if x.get('kind') == 'none' else float(x['p48'][k % 48])
    stand = {}
    if m and own:
        for d in want:
            v = moved[d] if d in moved else None if deal_on(deals.get('imp'), d) else (standing or {}).get(day_start(d))
            stand[d] = v
    price = lambda t: (buy[t - t % 1800000], sell[t - t % 1800000]) if buy and sell and t - t % 1800000 in buy and t - t % 1800000 in sell else None
    raw = {d: ((load('archive/solis5/%s.json' % d) or {}).get('records')) for d in want}
    F = {d: flows(raw[d], day_start(d), day_start(next_day(d))) for d in want if raw[d]}
    out = []
    for d in want:
        W = rework(raw[d], d, car, price) if raw[d] else None
        r, x, e = daily.get(d), octd.get(d), octx.get(d)
        app = {}
        if r and r[1] == 'ok':
            app = {'solar': num(r[6]), 'house': num(r[7]), 'bought': num(r[8]), 'sold': num(r[10]), 'gridP': num(r[11])}
        elif r:
            app = {'part': True}
        h = hr.get(d)
        if h:
            app['helm'], app['best'] = num(h[6]), num(h[8])
        pack = (load('archive/%s.json' % d) or {}).get('dayPack')
        st = day_start(d)
        if pack and W and own and price(st) and len(pack.get('impP') or []) == 48:
            gaps = [abs(num(pack['impP'][k]) - price(st + k * 1800000)[0]) for k in range(48) if num(pack['impP'][k]) is not None and price(st + k * 1800000)]
            gaps += [abs(num(pack['expP'][k]) - price(st + k * 1800000)[1]) for k in range(48) if num(pack['expP'][k]) is not None and price(st + k * 1800000)]
            app['priceGap'] = max(gaps) if gaps else None
        meter = {}
        if x:
            meter.update({'bought': num(x[1]), 'cheap': num(x[2]), 'halves': num(x[3])})
        if e:
            meter.update({'sold': num(e[1]), 'soldP': num(e[2]), 'soldHalves': num(e[3])})
        known = first_car is None or st >= first_car   # the charger's hours don't go back for ever
        hc = helm_check(F[d], d, pack, price, car) if h and known and d in F and len(F[d]) > 900 else None
        b = bill_of(W, meter, [price(st + k * 1800000) for k in range(int((day_start(next_day(d)) - st) / 1800000))], stand.get(d)) if known and W and W['hours'] >= 23 else None
        out.append({'date': d, 'bill': b, 'checks': check_day(d, W, app, meter, today, hc, known)})
    return {'made': int(now_ms), 'ownPrices': own if m else None, 'days': out, 'stateMade': S.get('made')}


def problems(R):
    return [{'date': d['date'], 'k': c['k'], 'say': c['say']} for d in R['days'] for c in d['checks'] if c['ok'] is False]


# ---------- telling people ----------

def gh(*args):
    return subprocess.run(['gh'] + list(args), capture_output=True, text=True, check=False)


def raise_issue(bad, repo):
    """One open issue while anything doesn't match; closed when all is well. A new mismatch is added to it, once."""
    r = gh('issue', 'list', '-R', repo, '--label', LABEL, '--state', 'open', '--json', 'number,body,comments')
    try:
        cur = (json.loads(r.stdout or '[]') or [None])[0]
    except ValueError:
        cur = None
    line = lambda b: '%s: %s' % (datetime.fromisoformat(b['date']).strftime('%a %-d %b'), b['say'])
    if not bad:
        if cur:
            gh('issue', 'close', str(cur['number']), '-R', repo, '--comment', 'Everything matches again.')
        return
    if cur:
        said = cur.get('body', '') + ' '.join(c.get('body', '') for c in cur.get('comments') or [])
        new = [b for b in bad if tag(b) not in said]
        if new:
            gh('issue', 'comment', str(cur['number']), '-R', repo, '--body', '\n'.join('- %s <!-- %s -->' % (line(b), tag(b)) for b in new))
        return
    gh('label', 'create', LABEL, '-R', repo, '--color', 'FBCA04', '--description', 'The separate checker found figures that do not match', '--force')
    body = OWNER + ' the separate checker worked these days out again and got a different answer from the app.\n\n' + '\n'.join('- %s <!-- %s -->' % (line(b), tag(b)) for b in bad) + '\n\nNothing in the house is affected. This closes by itself when everything matches.'
    print(gh('issue', 'create', '-R', repo, '--label', LABEL, '--title', 'The app\'s figures don\'t match', '--body', body).stdout)


def tag(b):
    return b['date'] + '/' + b['k']


def main():
    a = sys.argv
    days = int(a[a.index('--days') + 1]) if '--days' in a else KEEP_DAYS
    R = run(days, time.time() * 1000, '--offline' in a)
    bad = problems(R)
    n = sum(1 for d in R['days'] for c in d['checks'] if c['ok'])
    print('%d checks match, %d do not, %d waiting. Own prices: %s.' % (n, len(bad), sum(1 for d in R['days'] for c in d['checks'] if c['ok'] is None), R['ownPrices']))
    for b in bad:
        print(' ', b['date'], b['k'], '|', b['say'])
    if '--show' in a:
        for d in R['days']:
            print(d['date'], ' '.join('%s%s %s/%s' % ('' if c['ok'] else '?' if c['ok'] is None else '!', c['k'], c['app'], c['mine']) for c in d['checks']))
    if '--write' in a or '--days' not in a:
        with open('live/checker.json', 'w') as f:
            json.dump({'made': R['made'], 'ownPrices': R['ownPrices'], 'days': len(R['days']), 'matched': n, 'bad': bad, 'bills': {d['date']: d['bill'] for d in R['days'] if d['bill']}, 'detail': [{'date': d['date'], 'checks': d['checks']} for d in R['days']]}, f, separators=(',', ':'))
    if '--issue' in a and os.environ.get('REPO'):
        raise_issue(bad, os.environ['REPO'])


if __name__ == '__main__':
    if '--test' in sys.argv:
        sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
        import test_checker
        test_checker.main()
    else:
        main()
