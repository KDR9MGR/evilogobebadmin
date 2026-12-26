import test from 'node:test'
import assert from 'node:assert/strict'
import { webGameRow, webGameSwitches, webGamesStatusText, heldRow, heldWhy, checkWebGameLimits, WEB_GAMES_NOT_INSTALLED } from './webGames.js'

test('a game row: shown only when on and not hidden; hidden wins over off', () => {
  const row = (over = {}) => webGameRow({ id: 3000000, slug: 'greedy-box', name: 'Greedy Box', status: 1, hidden: false, sort_order: 1, ...over })
  assert.equal(row().inApp, 'Shown')
  assert.equal(row({ hidden: true }).inApp, 'Hidden by us')
  assert.equal(row({ status: 0 }).inApp, 'Off')
  assert.equal(row({ status: 0, hidden: true }).inApp, 'Hidden by us')
  assert.equal(row({ name: null }).name, '—')
})

test('the switches read only a real true', () => {
  assert.deepEqual(webGameSwitches({ games_enabled: true, gamevendor_games_enabled: true }), { games: true, web: true })
  assert.deepEqual(webGameSwitches({ gamevendor_games_enabled: 'true' }), { games: false, web: false })
  assert.deepEqual(webGameSwitches(null), { games: false, web: false })
  assert.equal(webGamesStatusText({ games: true, web: false }), 'Web games are OFF')
  assert.equal(webGamesStatusText({ games: false, web: true }), 'Web games are ON, but the main Games switch is off')
  assert.equal(webGamesStatusText({ games: true, web: true }), 'Web games are ON')
})

test('coins waiting: the numbers, the profit and why they wait', () => {
  const big = heldRow({ id: 'a', name: 'Asha', display_id: 123456, game_slug: 'rocket', brought: 75000, returned: 100000, credited: 85000, held: 15000, flagged: null, done_at: '2026-12-26T10:00:00Z' })
  assert.deepEqual([big.profit, big.held, big.paid, big.displayId, big.why], [25000, 15000, 85000, '123456', 'Profit above the limit'])
  assert.equal(heldWhy({ brought: 500, returned: 0, held: 300 }), 'Arrived after the game was closed')
  assert.equal(heldWhy({ brought: 500, returned: 1491, held: 991, flagged: 'a round paid 100x the bet' }), 'a round paid 100x the bet')
})

test('the limit is checked before saving', () => {
  assert.deepEqual(checkWebGameLimits({ max_visit_win: '0' }), { limits: { max_visit_win: 0 } })
  assert.deepEqual(checkWebGameLimits({ max_visit_win: '1000000' }), { limits: { max_visit_win: 1000000 } })
  for (const bad of [{ max_visit_win: '1.5' }, { max_visit_win: '' }, { max_visit_win: '-1' }, { max_visit_win: '1000000001' }, {}]) {
    assert.ok(checkWebGameLimits(bad).error, JSON.stringify(bad))
  }
})

test('a missing database is told apart from other errors', () => {
  assert.ok(WEB_GAMES_NOT_INSTALLED.test('relation "public.gamevendor_games" does not exist'))
  assert.ok(!WEB_GAMES_NOT_INSTALLED.test('Not allowed'))
})
