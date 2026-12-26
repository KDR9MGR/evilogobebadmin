/* The Games page's "Payout guard" card: pure rules (tested in gameGuard.test.js). The guard is built in the database (sabalive migration 20261226120000_leader_game_guard): every minute it adds
   up each Leader game's last few minutes of ordinary rounds and PAUSES the game's bets when it paid out too much. The panel only reads its state and lets Master / Super Admin end a pause,
   switch it on / off / to record-only and change the numbers; it decides nothing itself. Three database functions:
     admin_game_guard_status()   -> { settings, paused[], window[], events[] }
     admin_game_guard_resume(p_game_type)   -> boolean
     admin_set_game_guard(p_enabled, p_enforce, p_window_minutes, p_min_bets, p_min_players, p_max_rtp_percent, p_max_wins, p_pause_minutes)   (null keeps a value)
   Until the migration is applied the card says it needs the database update (a panel push deploys at once, the database does not). */
import { isMissingFunction } from './dbErrors.js'

export const GUARD_MIGRATION = '20261226120000_leader_game_guard'

/* The card re-reads the status every 30 s while the page is open and the tab is in front. Never faster than 20 s: the database has 60 connections for everything. */
export const MIN_REFRESH_MS = 20_000
export const REFRESH_MS = 30_000

/* "This database does not have the guard yet": one of OUR functions / tables is named in a "could not find / does not exist" answer. An ordinary refusal ("Not allowed", a bad number) is not this. */
const GUARD_NAMES = /admin_game_guard_status|admin_game_guard_resume|admin_set_game_guard|game_guard_(settings|state|events)/i
export const guardNotInstalled = (error) => {
  if (!error) return false
  const message = typeof error === 'string' ? error : String(error.message || '')
  if (!GUARD_NAMES.test(message)) return false
  return isMissingFunction({ code: typeof error === 'object' ? error.code : undefined, message }) || /could not find|does not exist|schema cache/i.test(message)
}

/* ---------------------------------------------------------------- reading the status */

const num = (v, fallback = 0) => { const x = Number(v); return Number.isFinite(x) ? x : fallback }
const numOrNull = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v))
const list = (v) => (Array.isArray(v) ? v : [])

/* settings: the guard's row, numbers as numbers. null when the answer carries no settings (the card then says it could not read them). */
export const guardSettings = (s) => {
  if (!s || typeof s !== 'object' || typeof s.enabled !== 'boolean') return null
  return {
    enabled: s.enabled === true,
    enforce: s.enforce === true,
    prefixes: list(s.prefixes).map(String),
    window_minutes: num(s.window_minutes),
    min_bets: num(s.min_bets),
    min_players: num(s.min_players),
    max_rtp_percent: num(s.max_rtp_percent),
    max_wins: num(s.max_wins),
    pause_minutes: num(s.pause_minutes),
    updated_at: s.updated_at || null,
  }
}

/* The name shown for a game: the panel's name, else the technical id ("leader:105") so a row is never blank. */
export const gameLabel = (r) => r?.name || r?.gameType || '—'

/* The answer of admin_game_guard_status(), shaped for the card. Anything missing becomes an empty list, never an error. */
export function normalizeGuardStatus(raw) {
  let v = raw
  if (typeof v === 'string') { try { v = JSON.parse(v) } catch { v = null } }
  if (!v || typeof v !== 'object') v = {}
  return {
    settings: guardSettings(v.settings),
    paused: list(v.paused).map((p) => ({
      gameType: String(p.game_type || ''),
      name: p.name || '',
      pausedUntil: p.paused_until || null,
      minutesLeft: num(p.minutes_left),
      reason: p.reason || '',
    })),
    window: list(v.window).map((w) => ({
      gameType: String(w.game_type || ''),
      name: w.name || '',
      bets: num(w.bets),
      wins: num(w.wins),
      players: num(w.players),
      rtp: numOrNull(w.rtp_percent),
    })),
    events: list(v.events).map((e) => ({
      gameType: String(e.game_type || ''),
      name: e.name || '',
      kind: String(e.kind || ''),
      bets: numOrNull(e.bets),
      wins: numOrNull(e.wins),
      players: numOrNull(e.players),
      pauseMinutes: numOrNull(e.pause_minutes),
      reason: e.reason || '',
      at: e.at || null,
    })),
  }
}

/* ---------------------------------------------------------------- words */

/* "12 min", "1 h 5 min", "ending now". */
export const leftText = (minutes) => {
  const m = Math.floor(num(minutes))
  if (m <= 0) return 'ending now'
  if (m < 60) return `${m} min`
  const h = Math.floor(m / 60)
  const r = m % 60
  return r ? `${h} h ${r} min` : `${h} h`
}

export const KIND_LABEL = { tripped: 'Paused', would_trip: 'Would pause', resumed_by_staff: 'Resumed by staff' }
export const KIND_TONE = { tripped: 'danger', would_trip: 'warning', resumed_by_staff: 'info' }
export const kindLabel = (kind) => KIND_LABEL[kind] || String(kind || '—')
export const kindTone = (kind) => KIND_TONE[kind] || 'muted'

/* The two state badges: On / Off, and Enforce / Record only. When the guard is off the second one is greyed and says what it will do once it is on (it does nothing now). */
export function stateBadges(settings) {
  if (!settings) return [{ text: 'Guard state unknown', tone: 'muted' }]
  return [
    settings.enabled ? { text: 'Guard is ON', tone: 'success' } : { text: 'Guard is OFF', tone: 'danger' },
    !settings.enabled
      ? { text: settings.enforce ? 'When on: enforces' : 'When on: records only', tone: 'muted' }
      : settings.enforce
        ? { text: 'Enforcing: over-limit games are paused', tone: 'success' }
        : { text: 'Record only: nothing is paused', tone: 'warning' },
  ]
}

/* One sentence under the badges: what the guard is doing right now. */
export function stateSummary(settings) {
  if (!settings) return 'The guard\'s settings could not be read.'
  const watched = settings.prefixes.length ? ` Game types watched: ${settings.prefixes.join(', ')}` : ''
  if (!settings.enabled) return 'Nothing is watched and no game stays paused.'
  if (!settings.enforce) return `Only RECORDING what it would have paused (see Last events): no game is paused. Use this to check the limits against real play.${watched}`
  return `Checks every minute. A game over a limit has its bets paused (a round already placed is still paid).${watched}`
}

/* ---------------------------------------------------------------- judging the live window */

/* What the database would decide for one game's window, with the same maths as game_guard_evaluate() (the first rule that trips wins: payout %, then coins paid).
   `paused` = the game is paused right now. status: paused | over | near | low | ok | unknown. "near" = 80% of the way to a limit. */
export function judgeWindow(row, settings, paused = false) {
  if (paused) return { status: 'paused', label: 'Paused now', tone: 'danger' }
  if (!settings) return { status: 'unknown', label: '—', tone: 'muted' }
  const { bets, wins, players } = row
  const rtpOn = settings.max_rtp_percent > 0
  const enough = bets > 0 && bets >= settings.min_bets && players >= settings.min_players
  if (rtpOn && enough && wins * 100 > bets * settings.max_rtp_percent) return { status: 'over', label: `Over ${settings.max_rtp_percent}% paid out`, tone: 'danger' }
  if (settings.max_wins > 0 && wins > settings.max_wins) return { status: 'over', label: 'Over the coin limit', tone: 'danger' }
  if (rtpOn && enough && wins * 100 >= bets * settings.max_rtp_percent * 0.8) return { status: 'near', label: 'Close to the payout limit', tone: 'warning' }
  if (settings.max_wins > 0 && wins >= settings.max_wins * 0.8) return { status: 'near', label: 'Close to the coin limit', tone: 'warning' }
  if (rtpOn && !enough) return { status: 'low', label: 'Too little play to judge', tone: 'muted' }
  return { status: 'ok', label: 'Within limits', tone: 'success' }
}

/* The window table's rows, each with the verdict. */
export function windowRows(status) {
  const paused = new Set(status.paused.map((p) => p.gameType))
  return status.window.map((w) => {
    const v = judgeWindow(w, status.settings, paused.has(w.gameType))
    return { ...w, label: gameLabel(w), verdict: v.label, verdictTone: v.tone, verdictStatus: v.status }
  })
}

/* How many games are over a limit in the live window (and not paused yet): what an Enforce / Turn on would act on within a minute. */
export const overLimitCount = (status) => windowRows(status).filter((r) => r.verdictStatus === 'over').length

export const pausedRows = (status) => status.paused.map((p) => ({ ...p, label: gameLabel(p), left: leftText(p.minutesLeft) }))

export const eventRows = (status) => status.events.map((e, i) => ({
  ...e, id: `${e.at || ''}|${e.gameType}|${i}`, label: gameLabel(e), what: kindLabel(e.kind), tone: kindTone(e.kind),
}))

/* The sentence for the Resume confirmation. A Resume sticks: the database remembers when staff ended the pause (game_guard_state.resumed_at) and judges the game only on rounds after it,
   so there is nothing to warn about. */
export const RESUME_MESSAGE = 'Bets on this game will be accepted again now.'

/* ---------------------------------------------------------------- On / Off / Enforce / Record only */

/* The four buttons. Each is confirmed first: it changes what happens to real bets. `danger` = it also ENDS every pause at once (the database does that for Off and Record only). */
export const STATE_CHANGES = {
  off: { args: { enabled: false }, title: 'Turn the payout guard off?', confirm: 'Turn off', danger: true, done: 'The payout guard is off' },
  on: { args: { enabled: true }, title: 'Turn the payout guard on?', confirm: 'Turn on', danger: false, done: 'The payout guard is on' },
  record: { args: { enforce: false }, title: 'Switch to record only?', confirm: 'Record only', danger: true, done: 'The guard now only records' },
  enforce: { args: { enforce: true }, title: 'Make the guard enforce?', confirm: 'Enforce', danger: false, done: 'The guard now enforces' },
}

/* The admin_set_game_guard arguments for one of the four buttons: only that switch is set, everything else null (keep). */
export const stateArgs = (kind) => Object.fromEntries(Object.entries(STATE_CHANGES[kind].args).map(([k, v]) => [`p_${k}`, v]))

const gamesText = (n) => `${n} game${n === 1 ? ' is' : 's are'}`
const reopensText = (n) => (n === 1 ? ' The game paused right now opens for bets again at once.' : ` The ${n} games paused right now open for bets again at once.`)

/* The confirmation sentence. `paused` = games paused now, `over` = games over a limit in the live window right now. */
export function stateChangeMessage(kind, { paused = 0, over = 0, enforce = true } = {}) {
  if (kind === 'off') {
    return `Nothing will be watched any more.${paused ? reopensText(paused) : ''}`
  }
  if (kind === 'record') {
    return `The guard will only record what it would have paused; no game is paused.${paused ? reopensText(paused) : ''}`
  }
  const acts = kind === 'enforce' || enforce
  const warn = over && acts ? ` ${gamesText(over)} over a limit right now, so ${over === 1 ? 'it' : 'they'} will be paused within a minute.` : ''
  return kind === 'on'
    ? `The guard starts checking every minute${enforce ? '' : ' (record only: nothing is paused)'}.${warn}`
    : `Games over a limit will really be paused from the next check (every minute).${warn}`
}

/* ---------------------------------------------------------------- the settings form */

export const SETTING_FIELDS = [
  { key: 'window_minutes', arg: 'p_window_minutes', label: 'Window (minutes)', hint: 'How far back bets and payouts are added up. 1 to 240. Starts at 15.' },
  { key: 'min_bets', arg: 'p_min_bets', label: 'Minimum bets before judging (coins)', hint: 'The payout % is judged only after this many coins were bet in the window. 0 = always. Starts at 500,000.' },
  { key: 'min_players', arg: 'p_min_players', label: 'Minimum players before judging', hint: 'The payout % is judged only when at least this many people bet in the window. 1 or more. Starts at 3.' },
  { key: 'max_rtp_percent', arg: 'p_max_rtp_percent', label: 'Highest payout (% of the bets)', hint: 'Pause when payouts are more than this % of the bets in the window. 0 = this rule off, otherwise 101 to 10000. Starts at 125.' },
  { key: 'max_wins', arg: 'p_max_wins', label: 'Most coins paid out in a window', hint: 'Pause when more than this many coins were paid out in the window, whatever was bet. 0 = this rule off. Starts at 10,000,000.' },
  { key: 'pause_minutes', arg: 'p_pause_minutes', label: 'Pause (minutes)', hint: 'How long a tripped game stays paused: doubles for each earlier trip of the same game in 24 hours (12 hours at most) and is never shorter than the window. 1 to 720. Starts at 30.' },
]

const INT_MAX = 2147483647

/* The form starts from what the database holds, as plain digits (easy to edit). */
export const formFromSettings = (settings) => Object.fromEntries(SETTING_FIELDS.map((f) => [f.key, settings ? String(settings[f.key]) : '']))

/* A whole number typed by a person: spaces, commas and underscores are allowed as digit separators ("10,000,000"); a sign, a decimal point or letters are not. NaN when it is not one. */
export function parseWhole(text) {
  const t = String(text ?? '').trim().replace(/[\s,_]/g, '')
  if (!/^[0-9]+$/.test(t)) return NaN
  const n = Number(t)
  return Number.isSafeInteger(n) ? n : NaN
}

/* The same rules as admin_set_game_guard, in the same words, so a bad number is told before the call and reads the same if the database says it. */
const RULES = {
  window_minutes: (n) => (n >= 1 && n <= 240 ? '' : 'The window must be between 1 and 240 minutes'),
  min_bets: () => '',
  min_players: (n) => (n < 1 ? 'At least 1 player' : n > INT_MAX ? 'Minimum players is too large' : ''),
  max_rtp_percent: (n) => (n === 0 || (n >= 101 && n <= 10000) ? '' : 'The payout percentage must be 0 (off) or between 101 and 10000'),
  max_wins: () => '',
  pause_minutes: (n) => (n >= 1 && n <= 720 ? '' : 'The pause must be between 1 and 720 minutes'),
}

/* The form -> the arguments of admin_set_game_guard, or { error }. Only a field that CHANGED is sent (the others are null = "keep"), so saving never overwrites a number somebody else changed meanwhile.
   `current` = the settings as last read. Result: { args, changed: [field keys] }; `changed` is empty when nothing differs (the Save button stays off). */
export function checkGuardForm(form, current) {
  const args = { p_enabled: null, p_enforce: null, p_window_minutes: null, p_min_bets: null, p_min_players: null, p_max_rtp_percent: null, p_max_wins: null, p_pause_minutes: null }
  const changed = []
  for (const f of SETTING_FIELDS) {
    const n = parseWhole(form?.[f.key])
    if (Number.isNaN(n)) return { error: `${f.label}: type a whole number, 0 or more` }
    const problem = RULES[f.key](n)
    if (problem) return { error: problem }
    if (!current || n !== current[f.key]) { args[f.arg] = n; changed.push(f.key) }
  }
  return { args, changed }
}

/* A heads-up (never a block) about a combination of numbers. */
export function settingsWarning(form) {
  const rtp = parseWhole(form?.max_rtp_percent)
  const wins = parseWhole(form?.max_wins)
  if (rtp === 0 && wins === 0) return 'Both limits are 0 (off), so no game can ever be paused.'
  return ''
}
