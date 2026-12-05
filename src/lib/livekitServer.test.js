import test from 'node:test'
import assert from 'node:assert/strict'
import { insangerUnlocked, insangerChosen, serverForNewLives, newLivesWords, serverBadge, mscLabel, INSANGER_UNLOCK, INSANGER_CHOICE } from './livekitServer.js'

test('Insanger is hidden and off by default: no flags, empty flags and a missing object all mean locked', () => {
  for (const flags of [undefined, null, {}, { rtc_livekit_new_lives: true }, 'x', 7]) {
    assert.equal(insangerUnlocked(flags), false, JSON.stringify(flags))
    assert.equal(insangerChosen(flags), false)
    assert.equal(serverForNewLives(flags), 'livecore')
  }
})

test('the choice alone does nothing while locked; the unlock alone does nothing either; both together choose Insanger (as the database does)', () => {
  assert.equal(serverForNewLives({ [INSANGER_CHOICE]: true }), 'livecore')
  assert.equal(serverForNewLives({ [INSANGER_UNLOCK]: true }), 'livecore')
  assert.equal(insangerUnlocked({ [INSANGER_UNLOCK]: true }), true)
  assert.equal(serverForNewLives({ [INSANGER_UNLOCK]: true, [INSANGER_CHOICE]: true }), 'insanger')
  // only a real true counts, like the database's  = 'true'::jsonb
  assert.equal(serverForNewLives({ [INSANGER_UNLOCK]: true, [INSANGER_CHOICE]: 'true' }), 'livecore')
  assert.equal(serverForNewLives({ [INSANGER_UNLOCK]: 1, [INSANGER_CHOICE]: true }), 'livecore')
})

test('the sentence says where new lives go: Agora unless MS cloud is on, then LiveCore or Insanger', () => {
  assert.equal(newLivesWords({}), 'New lives start on Agora.')
  assert.equal(newLivesWords({ [INSANGER_UNLOCK]: true, [INSANGER_CHOICE]: true }), 'New lives start on Agora.', 'MS cloud off wins over the Insanger choice')
  assert.equal(newLivesWords({ rtc_livekit_new_lives: true }), 'New lives start on MS cloud (LiveCore).')
  assert.equal(newLivesWords({ rtc_livekit_new_lives: true, [INSANGER_UNLOCK]: true, [INSANGER_CHOICE]: true }), 'New lives start on MS cloud (Insanger).')
})

test('a live shows a badge only when it is really on Insanger', () => {
  assert.equal(serverBadge('insanger'), 'Insanger')
  for (const s of ['livecore', null, undefined, '', 'agora']) assert.equal(serverBadge(s), '')
})

test('the Stream Test names the MS cloud server it measured; anything but insanger is LiveCore', () => {
  assert.equal(mscLabel('insanger'), 'MS cloud (Insanger)')
  assert.equal(mscLabel('livecore'), 'MS cloud (LiveCore)')
  assert.equal(mscLabel(undefined), 'MS cloud (LiveCore)')
})
