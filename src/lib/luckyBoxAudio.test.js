import test from 'node:test'
import assert from 'node:assert/strict'
import { checkAudioSettings, hasAudioColumns, minutesFor, rewardFor, audioSummary, MAX_AUDIO_MINUTES, MAX_AUDIO_DIAMONDS } from './luckyBoxAudio.js'

const cfg = { duration_minutes: 40, reward_diamonds: 3000, cooldown_hours: 24, cooldown_mode: 'ist_day' }

test('a config row from a database that was not updated has no audio columns', () => {
  assert.equal(hasAudioColumns(cfg), false)
  assert.equal(hasAudioColumns({ ...cfg, audio_enabled: false }), true)
  assert.equal(hasAudioColumns(null), false)
})

test('empty minutes and diamonds are allowed and saved as null (the video numbers apply)', () => {
  const r = checkAudioSettings({ audio_enabled: true, audio_duration_minutes: '', audio_reward_diamonds: null })
  assert.equal(r.ok, true)
  assert.deepEqual(r.values, { audio_enabled: true, audio_duration_minutes: null, audio_reward_diamonds: null })
})

test('numbers are taken as whole numbers', () => {
  const r = checkAudioSettings({ audio_enabled: false, audio_duration_minutes: ' 20 ', audio_reward_diamonds: '500' })
  assert.equal(r.ok, true)
  assert.deepEqual(r.values, { audio_enabled: false, audio_duration_minutes: 20, audio_reward_diamonds: 500 })
})

test('zero, negatives, decimals, words and huge numbers are refused with a sentence', () => {
  for (const bad of ['0', '-5', '1.5', 'abc', '1e3', String(MAX_AUDIO_MINUTES + 1)]) {
    const r = checkAudioSettings({ audio_enabled: true, audio_duration_minutes: bad, audio_reward_diamonds: '' })
    assert.equal(r.ok, false, `minutes ${bad}`)
    assert.match(r.error, /Audio minutes/)
  }
  for (const bad of ['0', '-1', '2.5', 'x', String(MAX_AUDIO_DIAMONDS + 1)]) {
    const r = checkAudioSettings({ audio_enabled: true, audio_duration_minutes: '', audio_reward_diamonds: bad })
    assert.equal(r.ok, false, `diamonds ${bad}`)
    assert.match(r.error, /Audio diamonds/)
  }
  assert.equal(checkAudioSettings({ audio_enabled: true, audio_duration_minutes: String(MAX_AUDIO_MINUTES), audio_reward_diamonds: String(MAX_AUDIO_DIAMONDS) }).ok, true)
})

test('the numbers of one kind of live: audio falls back to video, video never reads the audio ones', () => {
  const own = { ...cfg, audio_enabled: true, audio_duration_minutes: 20, audio_reward_diamonds: 500 }
  assert.equal(minutesFor(own, 'Audio'), 20)
  assert.equal(rewardFor(own, 'audio'), 500)
  assert.equal(minutesFor(own, 'Video'), 40)
  assert.equal(rewardFor(own, 'Video'), 3000)
  const same = { ...cfg, audio_enabled: true, audio_duration_minutes: null, audio_reward_diamonds: null }
  assert.equal(minutesFor(same, 'Audio'), 40)
  assert.equal(rewardFor(same, 'Audio'), 3000)
  assert.equal(minutesFor(cfg, 'Audio'), 40) // no audio columns at all
})

test('the summary line says what audio rooms get', () => {
  assert.equal(audioSummary(cfg), '')
  assert.match(audioSummary({ ...cfg, audio_enabled: false }), /switched off/)
  assert.equal(audioSummary({ ...cfg, audio_enabled: true }), 'Audio rooms earn 3,000 diamonds after 40 unbroken minutes (the same as a video live).')
  assert.equal(audioSummary({ ...cfg, audio_enabled: true, audio_duration_minutes: 20, audio_reward_diamonds: 500 }), 'Audio rooms earn 500 diamonds after 20 unbroken minutes.')
})
