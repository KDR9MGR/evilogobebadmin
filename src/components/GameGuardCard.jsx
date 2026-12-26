import { useCallback, useEffect, useRef, useState } from 'react'
import { Card, Button, Badge, ConfirmDialog, useToast } from './ui.jsx'
import DataTable from './DataTable.jsx'
import { AsyncView } from '../pages/_templates.jsx'
import { getGameGuardStatus, resumeGuardedGame, saveGameGuard } from '../lib/games.js'
import { relativeTime } from '../lib/format.js'
import { num } from '../data/util.js'
import {
  REFRESH_MS, GUARD_MIGRATION, guardNotInstalled, stateBadges, stateSummary, windowRows, pausedRows, eventRows, overLimitCount, RESUME_MESSAGE,
  STATE_CHANGES, stateArgs, stateChangeMessage, SETTING_FIELDS, formFromSettings, checkGuardForm, settingsWarning, leftText,
} from '../lib/gameGuard.js'

/* Games page -> "Payout guard" (Master / Super Admin: the page decides who sees it, the database checks the role again). The guard itself lives in the database
   (sabalive migration 20261226120000_leader_game_guard); this card shows what it is doing and lets staff end a pause, switch it and change its numbers.
   Reads the status when it opens and again every 30 s while the tab is in front (never faster than 20 s: the database has 60 connections), and once more after each change.
   `api` is only here so the card can be shown against a made-up status; the page never passes it. */
const REAL_API = { load: getGameGuardStatus, resume: resumeGuardedGame, save: saveGameGuard }

const MISSING_TEXT = `The payout guard needs the database update ${GUARD_MIGRATION}, which has not been applied yet.`
const when = (iso) => (iso ? new Date(iso).toLocaleString() : '')

const fig = (key, header) => ({
  key, header, sortable: true, align: 'right',
  render: (r) => (r[key] == null ? <span className="muted">—</span> : <span className="mono">{num(r[key])}</span>),
})
const gameCol = { key: 'label', header: 'Game', sortable: true, render: (r) => <span>{r.label}{r.name && <> <span className="mono muted" style={{ fontSize: 12 }}>{r.gameType}</span></>}</span> }

export default function GameGuardCard({ api = REAL_API }) {
  const toast = useToast()
  const [status, setStatus] = useState(undefined) // undefined = not read yet
  const [missing, setMissing] = useState(false)
  const [error, setError] = useState('')
  const [refreshing, setRefreshing] = useState(false)
  const [readAt, setReadAt] = useState(null)
  const [form, setForm] = useState(null) // null = the boxes show the database's numbers; an object = being edited
  const [busy, setBusy] = useState(false)
  const [ask, setAsk] = useState(null) // { kind } for a switch, { resume: row } for an end-pause
  const alive = useRef(false)
  const seq = useRef(0)
  const inFlight = useRef(false)
  const lastRead = useRef(0)
  const stopPolling = useRef(false)

  // `force` = a person pressed Refresh or a change was just made: always read, and the newest answer wins. A timer tick never starts a second read while one is running.
  const load = useCallback(async (force = false) => {
    if (inFlight.current && !force) return
    const mine = ++seq.current
    inFlight.current = true
    setRefreshing(true)
    try {
      const s = await api.load()
      if (!alive.current || mine !== seq.current) return
      setStatus(s); setMissing(false); setError(''); setReadAt(new Date()); lastRead.current = Date.now()
    } catch (e) {
      if (!alive.current || mine !== seq.current) return
      if (guardNotInstalled(e)) { setMissing(true); setError('') } else setError(e?.message || 'Could not read the payout guard')
    } finally {
      if (mine === seq.current) { inFlight.current = false; if (alive.current) setRefreshing(false) }
    }
  }, [api])

  stopPolling.current = missing // nothing to poll for while the database has no guard; Refresh looks again

  useEffect(() => {
    alive.current = true
    load(true)
    const visible = () => document.visibilityState !== 'hidden'
    const timer = setInterval(() => { if (visible() && !stopPolling.current) load() }, REFRESH_MS)
    const onShow = () => { if (visible() && !stopPolling.current && Date.now() - lastRead.current >= REFRESH_MS) load() }
    document.addEventListener('visibilitychange', onShow)
    return () => { alive.current = false; clearInterval(timer); document.removeEventListener('visibilitychange', onShow) }
  }, [load])

  // run one change, then read the status again so the card shows what the database now says
  const run = async (work, done) => {
    setBusy(true)
    try {
      const r = await work()
      toast(typeof done === 'function' ? done(r) : done)
      await load(true)
      return true
    } catch (e) {
      if (guardNotInstalled(e)) { setMissing(true); toast(MISSING_TEXT) } else toast(e?.message || 'Something went wrong')
      return false
    } finally {
      if (alive.current) setBusy(false)
    }
  }

  const settings = status?.settings || null
  const paused = status ? pausedRows(status) : []
  const windowList = status ? windowRows(status) : []
  const events = status ? eventRows(status) : []
  const over = status ? overLimitCount(status) : 0
  const values = form || formFromSettings(settings)
  const check = settings ? checkGuardForm(values, settings) : null
  const canSave = !!form && !!check && !check.error && check.changed.length > 0 && !busy
  const warning = settingsWarning(values)

  const confirmSwitch = async () => {
    const c = STATE_CHANGES[ask.kind]
    if (await run(() => api.save(stateArgs(ask.kind)), c.done)) setAsk(null)
  }
  const confirmResume = async () => {
    const row = ask.resume
    const ok = await run(() => api.resume(row.gameType), (was) => (was ? `${row.label} takes bets again` : `${row.label} was not paused any more`))
    if (ok) setAsk(null)
  }
  const saveForm = async () => {
    if (await run(() => api.save(check.args), 'Payout guard limits saved')) setForm(null)
  }
  const set = (key, value) => setForm({ ...(form || formFromSettings(settings)), [key]: value })

  return (
    <Card
      title="Payout guard"
      sub="Watches each Leader game's payouts. The game's own server decides who wins, so this is our safety net: every minute the database adds up the last few minutes of bets and payouts per game and PAUSES the bets of a game that paid out too much (a round already placed is still paid). The pause ends by itself; you can end it sooner, and switch the guard or change its numbers here. Hiding a game in the list above also stops new bets on it."
      className="mb-16"
      action={<Button icon="refresh" onClick={() => load(true)} disabled={refreshing || busy}>{refreshing ? 'Reading…' : 'Refresh'}</Button>}
    >
      {missing ? (
        <div className="card__body muted" style={{ fontSize: 13 }}>{MISSING_TEXT}</div>
      ) : (
        <AsyncView loading={status === undefined && !error} error={status === undefined ? error : ''} reload={() => load(true)}>
          {status && (
            <>
              <div className="card__body" style={{ paddingBottom: 6 }}>
                <div className="hstack gap-8 wrap">
                  {stateBadges(settings).map((b) => <Badge key={b.text} tone={b.tone}>{b.text}</Badge>)}
                  {settings && (
                    <>
                      <Button size="sm" disabled={busy} onClick={() => setAsk({ kind: settings.enabled ? 'off' : 'on' })}>{settings.enabled ? 'Turn off' : 'Turn on'}</Button>
                      <Button size="sm" disabled={busy} onClick={() => setAsk({ kind: settings.enforce ? 'record' : 'enforce' })}>{settings.enforce ? 'Switch to record only' : 'Make it enforce'}</Button>
                    </>
                  )}
                </div>
                <div style={{ marginTop: 8, fontSize: 12.5, color: 'var(--text-muted)' }}>{stateSummary(settings)}</div>
                <div style={{ marginTop: 4, fontSize: 12, color: 'var(--text-muted)' }}>
                  {readAt ? `Read at ${readAt.toLocaleTimeString()} · refreshes every ${Math.round(REFRESH_MS / 1000)} s while this page is open` : ''}
                  {error && <span style={{ color: 'var(--danger)' }}> · Could not refresh: {error} (showing the last reading)</span>}
                </div>
              </div>

              <div className="card__body" style={{ paddingBottom: 6 }}>
                <div style={{ fontWeight: 600, marginBottom: 8 }}>Paused now</div>
                {paused.length === 0 ? (
                  <div className="muted" style={{ fontSize: 13 }}>No game is paused.</div>
                ) : (
                  <DataTable
                    rows={paused}
                    pageSize={10}
                    columns={[
                      gameCol,
                      { key: 'minutesLeft', header: 'Time left', sortable: true, render: (r) => <Badge tone="danger">{r.left}</Badge> },
                      { key: 'pausedUntil', header: 'Paused until', render: (r) => <span title={when(r.pausedUntil)}>{r.pausedUntil ? new Date(r.pausedUntil).toLocaleTimeString() : '—'}</span> },
                      { key: 'reason', header: 'Why', render: (r) => <span style={{ fontSize: 13 }}>{r.reason || '—'}</span> },
                      { key: 'act', header: '', align: 'right', render: (r) => <Button size="sm" variant="primary" disabled={busy} onClick={() => setAsk({ resume: r })}>Resume</Button> },
                    ]}
                  />
                )}
              </div>

              <div className="card__body" style={{ paddingBottom: 6 }}>
                <div style={{ fontWeight: 600 }}>Right now{settings ? `: the last ${settings.window_minutes} minutes` : ''}</div>
                <div style={{ margin: '2px 0 8px', fontSize: 12.5, color: 'var(--text-muted)' }}>
                  The figures the guard judges every minute: coins bet, coins paid out in ordinary wins (bonus rewards are left out) and the people who bet. Use them to see whether the limits below fit real play; the last column is what the limits would decide for each game now.
                </div>
                <DataTable
                  rows={windowList}
                  pageSize={10}
                  columns={[
                    gameCol,
                    fig('bets', 'Bet'), fig('wins', 'Paid out'), fig('players', 'Players'),
                    { key: 'rtp', header: 'Paid out %', sortable: true, align: 'right', render: (r) => (r.rtp == null ? <span className="muted">—</span> : <span className="mono">{num(r.rtp)}%</span>) },
                    { key: 'verdict', header: 'Against the limits', sortable: true, render: (r) => <Badge tone={r.verdictTone}>{r.verdict}</Badge> },
                  ]}
                  emptyText={`No bets on a Leader game in the last ${settings?.window_minutes ?? ''} minutes.`}
                />
              </div>

              <div className="card__body" style={{ paddingBottom: 6 }}>
                <div style={{ fontWeight: 600, marginBottom: 8 }}>Last events</div>
                <DataTable
                  rows={events}
                  pageSize={10}
                  columns={[
                    { key: 'at', header: 'When', sortable: true, render: (r) => <span title={when(r.at)} style={{ whiteSpace: 'nowrap' }}>{relativeTime(r.at)}</span> },
                    gameCol,
                    { key: 'what', header: 'What', sortable: true, render: (r) => <span title={r.kind === 'would_trip' ? 'Record-only mode: nothing was really paused' : undefined} style={{ whiteSpace: 'nowrap' }}><Badge tone={r.tone}>{r.what}</Badge></span> },
                    fig('bets', 'Bet'), fig('wins', 'Paid out'), fig('players', 'Players'),
                    { key: 'pauseMinutes', header: 'Pause', render: (r) => (r.pauseMinutes ? <span style={{ whiteSpace: 'nowrap' }}>{leftText(r.pauseMinutes)}</span> : <span className="muted">—</span>) },
                    { key: 'reason', header: 'Why', render: (r) => <span style={{ fontSize: 13 }}>{r.reason || '—'}</span> },
                  ]}
                  emptyText="Nothing yet: the guard has not paused, or wanted to pause, any game."
                />
              </div>

              {settings && (
                <div className="card__body">
                  <div style={{ fontWeight: 600, marginBottom: 2 }}>Limits</div>
                  <div style={{ marginBottom: 12, fontSize: 12.5, color: 'var(--text-muted)' }}>
                    A game is paused when its payout is over the highest % (with enough bets and players behind it), or over the most coins, within the window. These are starting numbers, not measured ones: compare them with the table above.
                    Only the numbers you change are saved.
                  </div>
                  <div className="form-grid">
                    {SETTING_FIELDS.map((f) => (
                      <div className="field" key={f.key}>
                        <label htmlFor={`guard-${f.key}`}>{f.label}</label>
                        <input id={`guard-${f.key}`} className="input" type="text" inputMode="numeric" autoComplete="off" value={values[f.key] ?? ''} onChange={(e) => set(f.key, e.target.value)} />
                        <span className="hint">{f.hint}</span>
                      </div>
                    ))}
                  </div>
                  {check?.error && form && <div role="alert" style={{ marginTop: 12, fontSize: 13, color: 'var(--danger)' }}>{check.error}</div>}
                  {warning && <div style={{ marginTop: 12, fontSize: 13, color: 'var(--warning)' }}>{warning}</div>}
                  <div className="hstack" style={{ marginTop: 14 }}>
                    <Button variant="primary" icon={busy ? 'refresh' : 'check'} disabled={!canSave} onClick={saveForm}>{busy ? 'Saving…' : 'Save limits'}</Button>
                    {form && <Button disabled={busy} onClick={() => setForm(null)}>Discard</Button>}
                  </div>
                </div>
              )}
            </>
          )}
        </AsyncView>
      )}

      {ask?.kind && (
        <ConfirmDialog
          title={STATE_CHANGES[ask.kind].title}
          message={stateChangeMessage(ask.kind, { paused: paused.length, over, enforce: settings?.enforce !== false })}
          confirmLabel={STATE_CHANGES[ask.kind].confirm}
          danger={STATE_CHANGES[ask.kind].danger}
          busy={busy}
          onClose={() => setAsk(null)}
          onConfirm={confirmSwitch}
        />
      )}
      {ask?.resume && (
        <ConfirmDialog
          title={`Open ${ask.resume.label} for bets again?`}
          message={RESUME_MESSAGE}
          confirmLabel="Resume"
          busy={busy}
          onClose={() => setAsk(null)}
          onConfirm={confirmResume}
        />
      )}
    </Card>
  )
}
