/* The panel's side of the Wintogame web games: pure rules (tested in webGames.test.js). sabalive migration 20261226100000, docs/WINTOGAME_GAMES.md in the app repo.
   These games HOLD the player's coins while they play. What comes back above a limit, or after a round that looks wrong, is HELD until a Master / Super Admin releases or
   dismisses it here. The ON / OFF switch is app_config.feature_flags.gamevendor_games_enabled (Release controls). */

/* The text when the database does not have the tables or functions yet. */
export const WEB_GAMES_NOT_INSTALLED = /gamevendor|schema cache|does not exist/i

export const webGameRow = (g) => ({
  id: g.id,
  slug: g.slug,
  name: g.name || '—',
  category: g.category || '',
  image: g.image_url || '',
  status: g.status === 1 ? 'On' : 'Off',
  hidden: g.hidden === true,
  inApp: g.hidden === true ? 'Hidden by us' : (g.status === 1 ? 'Shown' : 'Off'),
  order: g.sort_order,
})

export const webGameSwitches = (flags) => {
  const f = flags && typeof flags === 'object' ? flags : {}
  return { games: f.games_enabled === true, web: f.gamevendor_games_enabled === true }
}

export const webGamesStatusText = ({ games, web }) => {
  if (!web) return 'Web games are OFF'
  if (!games) return 'Web games are ON, but the main Games switch is off'
  return 'Web games are ON'
}

const n = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0)

/* One visit with coins waiting, from admin_gamevendor_held(). "Profit" is what came out of the game above what went in: what a person looks at before releasing. */
export const heldRow = (h) => ({
  id: h.id,
  player: h.name || '—',
  displayId: h.display_id == null ? '' : String(h.display_id),
  game: h.game_slug || '',
  brought: n(h.brought),
  cameOut: n(h.returned),
  paid: n(h.credited),
  held: n(h.held),
  profit: n(h.returned) - n(h.brought),
  why: heldWhy(h),
  when: h.done_at || '',
})

/* The database says why when a round looked wrong; otherwise it is the profit limit, or money that turned up after the game was closed. */
export const heldWhy = (h) => {
  if (h.flagged) return h.flagged
  if (n(h.returned) - n(h.brought) >= n(h.held) && n(h.held) > 0) return 'Profit above the limit'
  return 'Arrived after the game was closed'
}

/* The one limit, checked before saving (the database has the same bounds). There is no cap on the coins that go into a game any more (owner, 2026-12-26). */
export const checkWebGameLimits = (v) => {
  const win = Number(v?.max_visit_win)
  if (String(v?.max_visit_win ?? '').trim() === '' || !Number.isInteger(win) || win < 0 || win > 1_000_000_000) return { error: 'Profit paid by itself must be a whole number from 0 to 1,000,000,000' }
  return { limits: { max_visit_win: win } }
}
