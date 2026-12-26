import test from 'node:test'
import assert from 'node:assert/strict'
import {
  MIN_REFRESH_MS, REFRESH_MS, guardNotInstalled, guardSettings, normalizeGuardStatus, gameLabel, leftText, kindLabel, kindTone, stateBadges, stateSummary,
  judgeWindow, windowRows, overLimitCount, RESUME_MESSAGE, stateArgs, pausedRows, eventRows, STATE_CHANGES, stateChangeMessage, SETTING_FIELDS, formFromSettings, parseWhole, checkGuardForm, settingsWarning,
} from './gameGuard.js'

/* the shape admin_game_guard_status() returns (sabalive migration 20261226120000), with the starting settings */
const SETTINGS = { enabled: true, enforce: true, prefixes: ['leader:'], window_minutes: 15, min_bets: 500000, min_players: 3, max_rtp_percent: 125, max_wins: 10000000, pause_minutes: 30, updated_at: '2026-12-26T12:00:00Z' }
const RAW = {
  settings: SETTINGS,
  paused: [{ game_type: 'leader:105', name: 'Teen Patti', paused_until: '2026-12-26T13:00:00Z', minutes_left: 22, reason: 'paid out 180% of the bets in 15 min (limit 125%)' }],
  window: [
    { game_type: 'leader:101', name: 'Fruit Party', bets: 2000000, wins: 1900000, players: 40, rtp_percent: 95 },
    { game_type: 'leader:105', name: 'Teen Patti', bets: 1000000, wins: 1800000, players: 12, rtp_percent: 180 },
    { game_type: 'leader:109', name: null, bets: 0, wins: 0, players: 0, rtp_percent: null },
  ],
  events: [
    { game_type: 'leader:105', name: 'Teen Patti', kind: 'tripped', bets: 1000000, wins: 1800000, players: 12, pause_minutes: 30, reason: 'paid out 180%', at: '2026-12-26T12:30:00Z' },
    { game_type: 'leader:101', name: 'Fruit Party', kind: 'would_trip', bets: 600000, wins: 900000, players: 5, pause_minutes: null, reason: 'x', at: '2026-12-26T11:00:00Z' },
    { game_type: 'leader:105', name: 'Teen Patti', kind: 'resumed_by_staff', bets: null, wins: null, players: null, pause_minutes: null, reason: 'resumed by staff', at: '2026-12-26T10:00:00Z' },
  ],
}
const S = () => guardSettings(SETTINGS)

test('refresh is never faster than 20 seconds', () => {
  assert.ok(MIN_REFRESH_MS >= 20_000)
  assert.ok(REFRESH_MS >= MIN_REFRESH_MS)
})

test('"needs the database update" is told only for OUR missing function or table', () => {
  for (const e of [
    { code: 'PGRST202', message: 'Could not find the function public.admin_game_guard_status without parameters in the schema cache' },
    { code: '42883', message: 'function public.admin_set_game_guard(boolean, boolean) does not exist' },
    { code: '42P01', message: 'relation "public.game_guard_settings" does not exist' },
    'Could not find the function public.admin_game_guard_resume(p_game_type) in the schema cache',
  ]) assert.ok(guardNotInstalled(e), JSON.stringify(e))
  for (const e of [
    { code: 'P0001', message: 'Not allowed' },
    { message: 'The window must be between 1 and 240 minutes' },
    { code: '42501', message: 'permission denied for function admin_set_game_guard' },
    { code: 'PGRST202', message: 'Could not find the function public.some_other_thing in the schema cache' },
    null, undefined, '',
  ]) assert.ok(!guardNotInstalled(e), JSON.stringify(e))
})

test('the status is read into camelCase rows with numbers as numbers', () => {
  const s = normalizeGuardStatus(RAW)
  assert.equal(s.settings.enabled, true)
  assert.equal(s.settings.max_wins, 10000000)
  assert.deepEqual(s.paused[0], { gameType: 'leader:105', name: 'Teen Patti', pausedUntil: '2026-12-26T13:00:00Z', minutesLeft: 22, reason: 'paid out 180% of the bets in 15 min (limit 125%)' })
  assert.equal(s.window.length, 3)
  assert.deepEqual(s.window[0], { gameType: 'leader:101', name: 'Fruit Party', bets: 2000000, wins: 1900000, players: 40, rtp: 95 })
  assert.equal(s.window[2].rtp, null)           // no bets: no percentage
  assert.equal(s.events[0].pauseMinutes, 30)
  assert.equal(s.events[1].pauseMinutes, null)
  assert.equal(s.events[2].bets, null)
})

test('a strange or empty answer becomes empty lists, never a crash', () => {
  for (const raw of [null, undefined, {}, [], 'not json', 7, { settings: 'x', paused: 'x', window: null, events: {} }]) {
    const s = normalizeGuardStatus(raw)
    assert.equal(s.settings, null)
    assert.deepEqual([s.paused, s.window, s.events], [[], [], []])
  }
  assert.equal(normalizeGuardStatus(JSON.stringify(RAW)).window.length, 3)   // a client that hands the JSON over as text
  assert.equal(guardSettings({ enforce: true }), null)                       // no on / off flag: not trusted
})

test('a game with no name shows its technical id', () => {
  assert.equal(gameLabel({ name: 'Teen Patti', gameType: 'leader:105' }), 'Teen Patti')
  assert.equal(gameLabel({ name: '', gameType: 'leader:109' }), 'leader:109')
  assert.equal(gameLabel({}), '—')
})

test('minutes left read as minutes and hours', () => {
  assert.equal(leftText(22), '22 min')
  assert.equal(leftText(60), '1 h')
  assert.equal(leftText(65), '1 h 5 min')
  assert.equal(leftText(720), '12 h')
  assert.equal(leftText(0), 'ending now')
  assert.equal(leftText(-3), 'ending now')
  assert.equal(leftText(null), 'ending now')
  assert.equal(leftText(0.4), 'ending now')
})

test('event kinds have words and a colour, an unknown kind is shown as it is', () => {
  assert.equal(kindLabel('tripped'), 'Paused')
  assert.match(kindLabel('would_trip'), /Would pause/)
  assert.equal(kindLabel('resumed_by_staff'), 'Resumed by staff')
  assert.equal(kindLabel('something_new'), 'something_new')
  assert.equal(kindTone('tripped'), 'danger')
  assert.equal(kindTone('would_trip'), 'warning')
  assert.equal(kindTone('something_new'), 'muted')
})

test('the badges say On / Off and Enforce / Record only, and grey the second one while the guard is off', () => {
  assert.deepEqual(stateBadges(S()).map((b) => b.tone), ['success', 'success'])
  assert.equal(stateBadges(S())[0].text, 'Guard is ON')
  const rec = stateBadges({ ...S(), enforce: false })
  assert.match(rec[1].text, /Record only/)
  assert.equal(rec[1].tone, 'warning')
  const off = stateBadges({ ...S(), enabled: false })
  assert.equal(off[0].text, 'Guard is OFF')
  assert.equal(off[0].tone, 'danger')
  assert.equal(off[1].tone, 'muted')
  assert.equal(off[1].text, 'When on: enforces')          // not "Enforcing": nothing is enforced while it is off
  assert.equal(stateBadges({ ...S(), enabled: false, enforce: false })[1].text, 'When on: records only')
  assert.equal(stateBadges(null)[0].tone, 'muted')
})

test('the summary line tells what the guard does in each state', () => {
  assert.match(stateSummary(S()), /Checks every minute/)
  assert.match(stateSummary(S()), /leader:/)
  assert.match(stateSummary({ ...S(), enforce: false }), /RECORDING/)
  assert.match(stateSummary({ ...S(), enabled: false }), /Nothing is watched/)
  assert.match(stateSummary(null), /could not be read/)
})

test('a window row is judged with the database\'s own rule: payout %, only with enough bets AND players', () => {
  const w = (bets, wins, players) => ({ bets, wins, players })
  assert.equal(judgeWindow(w(2000000, 1900000, 40), S()).status, 'ok')
  // 126% of 1,000,000 bets, 3 players: over
  assert.equal(judgeWindow(w(1000000, 1260000, 3), S()).status, 'over')
  // exactly 125% is NOT over (the database says "more than")
  assert.notEqual(judgeWindow(w(1000000, 1250000, 3), S()).status, 'over')
  // the same 180% with too few bets or too few players is not judged
  assert.equal(judgeWindow(w(400000, 720000, 10), S()).status, 'low')
  assert.equal(judgeWindow(w(1000000, 1800000, 2), S()).status, 'low')
  // 0 bets: never a payout %, and nothing to flag
  assert.equal(judgeWindow(w(0, 0, 0), { ...S(), min_bets: 0 }).status, 'low')
})

test('the coin limit trips whatever was bet, and exactly the limit does not', () => {
  const w = (bets, wins, players) => ({ bets, wins, players })
  assert.equal(judgeWindow(w(100, 10000001, 1), S()).status, 'over')
  assert.match(judgeWindow(w(100, 10000001, 1), S()).label, /coin limit/)
  assert.notEqual(judgeWindow(w(100, 10000000, 1), S()).status, 'over')
  // a rule set to 0 is off
  assert.equal(judgeWindow(w(100, 99999999999, 1), { ...S(), max_wins: 0 }).status, 'low')
  assert.equal(judgeWindow(w(1000000, 5000000, 50), { ...S(), max_rtp_percent: 0 }).status, 'ok')       // 500% paid out, but that rule is off and 5M coins is below the coin limit
})

test('"close" starts at 80% of a limit', () => {
  const w = (bets, wins, players) => ({ bets, wins, players })
  assert.equal(judgeWindow(w(1000000, 1000000, 5), S()).status, 'near')      // 100% of bets = 80% of the 125% limit
  assert.equal(judgeWindow(w(1000000, 990000, 5), S()).status, 'ok')
  assert.equal(judgeWindow(w(100, 8000000, 1), S()).status, 'near')          // 80% of 10,000,000 coins
})

test('a paused game says Paused whatever its window shows; no settings = no verdict', () => {
  assert.equal(judgeWindow({ bets: 1, wins: 0, players: 1 }, S(), true).status, 'paused')
  assert.equal(judgeWindow({ bets: 1, wins: 0, players: 1 }, null).status, 'unknown')
})

test('the window table rows carry the verdict and the paused game is marked', () => {
  const st = normalizeGuardStatus(RAW)
  const rows = windowRows(st)
  assert.deepEqual(rows.map((r) => r.verdictStatus), ['ok', 'paused', 'low'])
  assert.equal(rows[2].label, 'leader:109')
  assert.equal(rows[1].rtp, 180)
  // the paused game is not counted as "over" again; a game over a limit that is not paused yet is
  assert.equal(overLimitCount(st), 0)
  const st2 = normalizeGuardStatus({ ...RAW, paused: [] })
  assert.equal(overLimitCount(st2), 1)
})

test('paused and event rows get a label and readable time left', () => {
  const st = normalizeGuardStatus(RAW)
  assert.equal(pausedRows(st)[0].left, '22 min')
  assert.equal(pausedRows(st)[0].label, 'Teen Patti')
  const ev = eventRows(st)
  assert.deepEqual(ev.map((e) => e.what), ['Paused', 'Would pause', 'Resumed by staff'])
  assert.equal(new Set(ev.map((e) => e.id)).size, 3)
})

test('the four state buttons send only the one switch they are about', () => {
  assert.deepEqual(STATE_CHANGES.off.args, { enabled: false })
  assert.deepEqual(STATE_CHANGES.on.args, { enabled: true })
  assert.deepEqual(STATE_CHANGES.record.args, { enforce: false })
  assert.deepEqual(STATE_CHANGES.enforce.args, { enforce: true })
  // Off and Record only end every pause at once: they are the careful ones
  assert.ok(STATE_CHANGES.off.danger && STATE_CHANGES.record.danger)
  assert.ok(!STATE_CHANGES.on.danger && !STATE_CHANGES.enforce.danger)
})

test('a state button becomes the database argument of that one switch', () => {
  assert.deepEqual(stateArgs('off'), { p_enabled: false })
  assert.deepEqual(stateArgs('on'), { p_enabled: true })
  assert.deepEqual(stateArgs('record'), { p_enforce: false })
  assert.deepEqual(stateArgs('enforce'), { p_enforce: true })
})

test('the confirmation sentences name what will happen to paused and over-limit games', () => {
  assert.equal(stateChangeMessage('off', { paused: 2 }), 'Nothing will be watched any more. The 2 games paused right now open for bets again at once.')
  assert.equal(stateChangeMessage('off', { paused: 1 }), 'Nothing will be watched any more. The game paused right now opens for bets again at once.')
  assert.equal(stateChangeMessage('off', { paused: 0 }), 'Nothing will be watched any more.')
  assert.equal(stateChangeMessage('record', { paused: 1 }), 'The guard will only record what it would have paused; no game is paused. The game paused right now opens for bets again at once.')
  assert.match(stateChangeMessage('enforce', { over: 1 }), /1 game is over a limit right now, so it will be paused within a minute/)
  assert.match(stateChangeMessage('enforce', { over: 3 }), /3 games are over a limit right now, so they will be paused/)
  assert.doesNotMatch(stateChangeMessage('enforce', { over: 0 }), /right now/)
  // turning ON while the guard only records pauses nothing, so no warning about pausing
  assert.doesNotMatch(stateChangeMessage('on', { over: 2, enforce: false }), /will be paused/)
  assert.match(stateChangeMessage('on', { over: 2, enforce: true }), /will be paused/)
})

test('whole numbers accept digit separators and nothing else', () => {
  assert.equal(parseWhole('10,000,000'), 10000000)
  assert.equal(parseWhole(' 15 '), 15)
  assert.equal(parseWhole('1_000'), 1000)
  assert.equal(parseWhole('0'), 0)
  for (const bad of ['', '  ', '-5', '1.5', '1e6', 'abc', '12 abc', null, undefined, '9007199254740993']) assert.ok(Number.isNaN(parseWhole(bad)), String(bad))
})

test('the form starts as the database settings, one box per field', () => {
  const f = formFromSettings(S())
  assert.deepEqual(Object.keys(f), SETTING_FIELDS.map((x) => x.key))
  assert.equal(f.max_wins, '10000000')
  assert.equal(formFromSettings(null).window_minutes, '')
})

test('nothing changed sends nothing, and an unchanged form has no changed fields', () => {
  const r = checkGuardForm(formFromSettings(S()), S())
  assert.deepEqual(r.changed, [])
  assert.ok(Object.values(r.args).every((v) => v === null))
})

test('only the fields that changed are sent, the rest are null (keep); the switches are never sent from the form', () => {
  const form = { ...formFromSettings(S()), max_rtp_percent: '150', max_wins: '20,000,000' }
  const r = checkGuardForm(form, S())
  assert.deepEqual(r.changed, ['max_rtp_percent', 'max_wins'])
  assert.deepEqual(r.args, {
    p_enabled: null, p_enforce: null, p_window_minutes: null, p_min_bets: null, p_min_players: null,
    p_max_rtp_percent: 150, p_max_wins: 20000000, p_pause_minutes: null,
  })
})

test('every argument of admin_set_game_guard is named, in the database\'s spelling', () => {
  const r = checkGuardForm(formFromSettings(S()), S())
  assert.deepEqual(Object.keys(r.args).sort(), ['p_enabled', 'p_enforce', 'p_max_rtp_percent', 'p_max_wins', 'p_min_bets', 'p_min_players', 'p_pause_minutes', 'p_window_minutes'])
  for (const f of SETTING_FIELDS) assert.ok(f.arg in r.args, f.arg)
})

test('bad numbers are refused with the database\'s own sentences', () => {
  const base = formFromSettings(S())
  const bad = (key, value) => checkGuardForm({ ...base, [key]: value }, S()).error
  assert.equal(bad('window_minutes', '0'), 'The window must be between 1 and 240 minutes')
  assert.equal(bad('window_minutes', '241'), 'The window must be between 1 and 240 minutes')
  assert.equal(bad('min_players', '0'), 'At least 1 player')
  assert.equal(bad('min_players', '2147483648'), 'Minimum players is too large')
  assert.equal(bad('max_rtp_percent', '100'), 'The payout percentage must be 0 (off) or between 101 and 10000')
  assert.equal(bad('max_rtp_percent', '10001'), 'The payout percentage must be 0 (off) or between 101 and 10000')
  assert.equal(bad('pause_minutes', '0'), 'The pause must be between 1 and 720 minutes')
  assert.equal(bad('pause_minutes', '721'), 'The pause must be between 1 and 720 minutes')
  // the edges the database allows
  for (const [k, v] of [['window_minutes', '1'], ['window_minutes', '240'], ['max_rtp_percent', '0'], ['max_rtp_percent', '101'], ['max_rtp_percent', '10000'], ['min_bets', '0'], ['max_wins', '0'], ['pause_minutes', '720'], ['min_players', '1']]) {
    assert.equal(bad(k, v), undefined, `${k}=${v}`)
  }
})

test('a box that is not a whole number names the box', () => {
  const base = formFromSettings(S())
  assert.match(checkGuardForm({ ...base, min_bets: '' }, S()).error, /^Minimum bets before judging \(coins\): type a whole number/)
  assert.match(checkGuardForm({ ...base, window_minutes: '1.5' }, S()).error, /^Window \(minutes\): type a whole number/)
  assert.match(checkGuardForm({ ...base, max_wins: '-1' }, S()).error, /^Most coins paid out in a window: type a whole number/)
  assert.match(checkGuardForm({ ...base, pause_minutes: 'half an hour' }, S()).error, /Pause \(minutes\)/)
})

test('a heads-up when both limits are switched off', () => {
  const base = formFromSettings(S())
  assert.match(settingsWarning({ ...base, max_rtp_percent: '0', max_wins: '0' }), /no game can ever be paused/)
  assert.equal(settingsWarning({ ...base, max_rtp_percent: '0' }), '')
  assert.equal(settingsWarning(base), '')
})

test('the Resume confirmation is a plain sentence: a Resume sticks (the database judges only rounds after it), so there is no warning to give', () => {
  assert.equal(RESUME_MESSAGE, 'Bets on this game will be accepted again now.')
  assert.doesNotMatch(RESUME_MESSAGE, /again within a minute|raise the limit|record only|wait/i)
})
