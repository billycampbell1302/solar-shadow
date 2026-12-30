"""Tests for the separate checker: made-up days with known answers, then the same days with the faults we have really had."""
import copy
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import checker as c

D = '2026-12-15'
S = c.day_start(D)


def price(t):
    h = (t - S) / 3.6e6 % 24
    return (9.4 if 0.5 <= h < 5.5 else 34.71, 15.0)


def made_up():
    """A minute-by-minute day: charges at night, runs the house, sun at midday, sells for an hour from 17:00. The inverter's records in SolisCloud's own words."""
    R, soc, sun, buy, sell = [], 20.0, 0.0, 0.0, 0.0
    for i in range(1440):
        h = i / 60
        load = 0.6 + (0.8 if 17 <= h < 22 else 0)
        pv = 2.0 if 10 <= h < 13 else 0
        b = 3.0 if 0.5 <= h < 5.5 and soc < 100 else 0 if 0.5 <= h < 5.5 else -4.0 if 17 <= h < 18 else -(load - pv * 0.96)
        if soc <= 12 and b < 0 or soc >= 100 and b > 0:
            b = 0
        g = load - pv * 0.96 + b
        soc = min(100, max(12, soc + b / 60 / (0.17 if b > 0 else 0.14)))
        sun, buy, sell = sun + pv / 60, buy + max(0, g) / 60, sell + max(0, -g) / 60
        R.append({'dataTimestamp': str(S + i * 60000), 'pSum': -g * 1000, 'familyLoadPower': load * 1000, 'uPv1': 400, 'iPv1': pv * 1000 / 400, 'batteryCapacitySoc': round(soc),
                  'eToday': round(sun, 1), 'gridPurchasedTodayEnergy': round(buy, 1), 'gridSellTodayEnergy': round(sell, 1)})
    return R


def bad(checks):
    return sorted(x['k'] for x in checks if x['ok'] is False)


def main():
    R = made_up()
    W = c.rework(R, D, {}, price)
    assert abs(W['solar_dc'] - 6) < 0.1 and abs(W['house'] - 18.4) < 0.2 and W['gap_min'] <= 5, W
    assert abs(W['bought'] - W['bought_count']) < 0.2 and abs(W['sold'] - W['sold_count']) < 0.2
    app = {'solar': 6.0, 'house': 18.4, 'bought': round(W['bought'], 1), 'sold': round(W['sold'], 1), 'gridP': round(W['gridP'], 1), 'priceGap': 0.01}
    meter = {'bought': W['bought'] * 0.97, 'cheap': W['cheap'] * 0.97, 'halves': 48, 'sold': W['sold'], 'soldP': W['soldP'], 'soldHalves': 48}
    go = lambda a=None, m=None, w=None, today='2026-12-20', **k: bad(c.check_day(D, w or W, dict(app, **(a or {})), dict(meter, **(m or {})), today, **k))
    assert go() == [], c.check_day(D, W, app, meter, '2026-12-20')
    # the faults we have really had
    assert go({'solar': 10.0}) == ['solar'], '25 Dec: solar counted twice'
    assert go({'sold': app['sold'] + 1.1}) == ['sold'], '23 Dec: what was sold counted twice'
    assert go(m={'halves': 40}) == ['meter_halves'], 'half hours missing from the meter'
    assert go(m={'bought': meter['bought'] + 5}) == ['meter_bought']
    assert go({'priceGap': 2.3}) == ['price']
    assert go({'gridP': app['gridP'] + 40}) == ['grid_cost']
    assert go({'solar': None}) == ['solar'] and go({'solar': None}, today='2026-12-16') == [], 'yesterday may still be on its way'
    assert go(m={'bought': None}) == ['meter'] and go(m={'bought': None}, today='2026-12-17') == []
    assert go(helm={'helm': -30, 'best': -45}, a={'helm': -35, 'best': -50}) == []
    assert go(helm={'helm': 5, 'best': -10}, a={'helm': -45, 'best': -50}) == ['best', 'helm', 'helm_limit'], 'Helm and hindsight flattered'
    assert go({'part': True, 'solar': None, 'house': None, 'bought': None, 'sold': None, 'gridP': None}) == [], 'a day the app says it only has in part'
    # records with a hole in them, or none
    hole = [r for r in R if not 600 <= (int(r['dataTimestamp']) - S) / 60000 < 660]
    assert 'records' in go(w=c.rework(hole, D, {}, price))
    assert bad(c.check_day(D, None, app, meter, '2026-12-20')) == ['records'] and bad(c.check_day(D, None, app, meter, '2026-12-16')) == []
    # a counter that falls back a little at midnight, and yesterday's total still showing at 00:05, change nothing
    odd = copy.deepcopy(R)
    odd[-1]['eToday'] = 5.0
    for r in odd[:6]:
        r['eToday'] = 9.9
    assert c.rework(odd, D, {}, price)['solar_count'] == W['solar_count']
    # the car: what the inverter gives while it charges isn't a sale
    car = {S + 17 * 3600000: 7.0}
    V = c.rework(R, D, car, price)
    assert V['to_car'] > 2 and abs(V['to_car'] + V['sold'] - W['sold']) < 0.01 and abs(V['carP'] - 7 * 34.71) < 0.1
    dear = c.rework(R, D, car, lambda t: (price(t)[0], 50.0))   # selling pays more than buying costs: the car pays that for what the battery gave it
    assert abs(dear['carP'] - V['carP'] - V['to_car'] * (50 - 34.71)) < 0.1, dear
    # the car starts at half past midnight, in an hour with two prices; a stray half kWh with no car there costs nobody anything
    assert abs(c.car_cost({S: 3.2, S + 3600000: 7.1}, price) - 10.3 * 9.4) < 0.01 and abs(c.car_cost({S: 5.9}, price) - (3.9 * 9.4 + 2 * 34.71)) < 0.01
    assert c.car_cost({S + 14 * 3600000: 0.5}, price) == 0 and abs(c.car_cost({S + 3600000: 7, S + 15 * 3600000: 0.6}, price) - 7 * 9.4) < 0.01 and c.car_cost({S: 3.0}, lambda t: None) is None
    # the bill, by hand
    b = c.bill_of(V, {'bought': 20, 'cheap': 15, 'soldP': 10}, [price(S + k * 1800000) for k in range(48)], 50)
    assert abs(b['bill'] - (15 * 9.4 + 5 * 34.71 + 50)) < 0.06 and abs(b['dad'] - (b['bill'] - 10 - 7 * 34.71)) < 0.11
    assert c.bill_of(V, {'bought': 20, 'cheap': 15}, [None] * 48, 50) is None and c.bill_of(V, {'bought': 20, 'cheap': 15}, [(9, 1), (20, 1), (35, 1)], 50) is None
    # Helm's replay: told to do what really happened, it costs what it really cost; and nothing beats the best
    F = c.flows(R, S, S + 86400000)
    H = c.halves_of(F, S, price)
    lev = [H[k][0][0][3] for k in range(48)] + [c.battery_of(H)[1]]
    acts = ['EXPORT' if 34 <= k < 36 else 'SELF_USE' for k in range(48)]
    same = c.helm_check(F, D, {'paths': {'ours': lev}, 'oursActions': acts}, price)
    assert abs(same['helm']) < 8 and abs(same['out']) < 8 and same['best'] < same['helm'] + 3, same
    idle = c.helm_check(F, D, {'paths': {'ours': [12] * 49}, 'oursActions': ['SELF_USE'] * 48}, price)
    assert idle['helm'] > 100, 'never charging the battery is much dearer: %s' % idle
    # clocks changing: 46 and 50 half hours
    assert c.day_start(c.next_day('2026-03-29')) - c.day_start('2026-03-29') == 23 * 3600000 and c.day_start(c.next_day('2026-10-25')) - c.day_start('2026-10-25') == 25 * 3600000
    assert c.spread([(S, S + 5400000, 7)], S, S + 3600000) == {S: 7.0, S + 1800000: 7.0}
    # which deal on which day
    L = [{'from': '2027-01-06', 'n': 2}, {'from': '2027-01-01', 'n': 1}]
    assert c.deal_on(L, '2026-12-31') is None and c.deal_on(L, '2027-01-01')['n'] == 1 and c.deal_on(L, '2027-01-05')['n'] == 1 and c.deal_on(L, '2027-01-09')['n'] == 2 and c.deal_on(None, '2027-01-09') is None
    f = c.bill_of(V, {'bought': 20, 'cheap': 0, 'soldP': 0}, [(33.052, 0)] * 48, 60.621)
    assert f is None or abs(f['bill'] - (20 * 33.052 + 60.621)) < 0.06, f
    # it must stay separate
    src = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'checker.py')).read()
    assert 'src/' not in src.replace('from src/ here', ''), 'the checker must not read the app\'s code'
    print('checker tests ok')


if __name__ == '__main__':
    main()
