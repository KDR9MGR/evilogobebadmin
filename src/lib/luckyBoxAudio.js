/* The Lucky Box for AUDIO rooms (sabalive migration 20261227100000_lucky_box_audio): the switch, the optional minutes and diamonds of their own, and the words
   the Lucky Box page uses. Plain functions, tested in luckyBoxAudio.test.js. The rules themselves (who is paid, the daily limit, one per phone) are in the database;
   nothing is decided here. */

export const NEEDS_AUDIO_DB_UPDATE = '20261227100000_lucky_box_audio'

export const MAX_AUDIO_MINUTES = 1440
export const MAX_AUDIO_DIAMONDS = 1000000

/* The config row has the audio columns only when the database was updated. */
export const hasAudioColumns = (config) => !!config && Object.prototype.hasOwnProperty.call(config, 'audio_enabled')

const blank = (x) => x === '' || x === null || x === undefined

/* Checks the three audio fields of the settings form. Empty minutes / diamonds are allowed and mean "the same as a video live" (saved as null).
   Returns { ok: true, values: { audio_enabled, audio_duration_minutes, audio_reward_diamonds } } or { ok: false, error }. */
export function checkAudioSettings(form) {
  const whole = (x) => /^\d+$/.test(String(x).trim())
  const out = { audio_enabled: !!form?.audio_enabled, audio_duration_minutes: null, audio_reward_diamonds: null }
  if (!blank(form?.audio_duration_minutes)) {
    const m = String(form.audio_duration_minutes).trim()
    if (!whole(m) || Number(m) < 1 || Number(m) > MAX_AUDIO_MINUTES) return { ok: false, error: `Audio minutes must be a whole number from 1 to ${MAX_AUDIO_MINUTES}, or empty to use the video minutes` }
    out.audio_duration_minutes = Number(m)
  }
  if (!blank(form?.audio_reward_diamonds)) {
    const d = String(form.audio_reward_diamonds).trim()
    if (!whole(d) || Number(d) < 1 || Number(d) > MAX_AUDIO_DIAMONDS) return { ok: false, error: `Audio diamonds must be a whole number from 1 to ${MAX_AUDIO_DIAMONDS.toLocaleString('en-US')}, or empty to use the video diamonds` }
    out.audio_reward_diamonds = Number(d)
  }
  return { ok: true, values: out }
}

/* The minutes and the diamonds that apply to one kind of live ('Audio' / 'audio' or anything else = video), the audio numbers falling back to the video ones. */
const isAudio = (mode) => String(mode || '').toLowerCase() === 'audio'
export const minutesFor = (config, mode) => {
  const video = Number(config?.duration_minutes)
  if (!isAudio(mode)) return video
  const own = Number(config?.audio_duration_minutes)
  return Number.isInteger(own) && own > 0 ? own : video
}
export const rewardFor = (config, mode) => {
  const video = Number(config?.reward_diamonds)
  if (!isAudio(mode)) return video
  const own = Number(config?.audio_reward_diamonds)
  return Number.isInteger(own) && own > 0 ? own : video
}

/* One line saying what audio rooms get right now, for the settings card. */
export function audioSummary(config) {
  if (!hasAudioColumns(config)) return ''
  if (!config.audio_enabled) return 'Audio rooms do not earn the Lucky Box (switched off).'
  const m = minutesFor(config, 'audio')
  const d = rewardFor(config, 'audio')
  const own = (Number(config.audio_duration_minutes) > 0 ? 1 : 0) + (Number(config.audio_reward_diamonds) > 0 ? 1 : 0)
  return `Audio rooms earn ${d.toLocaleString('en-US')} diamonds after ${m} unbroken minutes${own === 0 ? ' (the same as a video live)' : ''}.`
}
