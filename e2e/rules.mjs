// What the server allows, without a browser. `node rules.mjs`
import { randomUUID } from 'node:crypto'
import { UID } from './gateway.mjs'
import { activitiesOf, activityId, done, mainRow, row, rpc, seed, sql } from './lib.mjs'
await seed()
const tileId = (label, frame = 1) => sql(`select id from tiles where created_by='${UID}' and frame=${frame} and label='${label}'`)
const refused = (promise) => promise.then(() => 'accepted', (e) => e.message)

await row('a logged activity takes its history to the main row and into another tile', async () => {
  const id = activityId('Oral Care')
  sql(`insert into scheduled_activities(user_id,activity_id,start_at,end_at,duration_minutes,local_date,start_minute,timezone)
       values('${UID}','${id}','2026-01-05T09:00Z','2026-01-05T09:30Z',30,'2026-01-05',540,'UTC')`)
  await rpc('convert_activity_to_tile', { p_activity_id: id, p_copy: false, p_tile_id: randomUUID() })
  await rpc('convert_tile_to_activity', { p_tile_id: tileId('Oral Care'), p_target_tile_id: tileId('Home & Chores') })
  const logged = sql(`select a.name from scheduled_activities s join activities a on a.id=s.activity_id where s.user_id='${UID}'`)
  return [activityId('Oral Care') === id && logged === 'Oral Care' && activitiesOf('Home & Chores').includes('Oral Care'), activitiesOf('Home & Chores')]
})
await row('copying into a form tile opens it as a list', async () => {
  await rpc('convert_activity_to_tile', { p_activity_id: activityId('Oral Care'), p_copy: false, p_tile_id: randomUUID() })
  await rpc('copy_activity', { p_source_id: activityId('Bath ritual'), p_tile_id: tileId('Oral Care') })
  return [activitiesOf('Oral Care') === 'Oral Care, Bath ritual (1)' && !mainRow().includes('Oral Care*'), activitiesOf('Oral Care')]
})
await row('a tile that became a list goes back to a form only once it holds one activity again', async () => {
  const tooSoon = await refused(rpc('restore_form_tile', { p_id: tileId('Oral Care') }))
  await rpc('delete_activity', { p_id: activityId('Bath ritual (1)') })
  await rpc('restore_form_tile', { p_id: tileId('Oral Care') })
  return [tooSoon.includes('direct_tile_holds_one') && mainRow().includes('Oral Care*'), `${tooSoon} / ${mainRow()}`]
})
await row('a copy from frame 1 can become a main tile in frame 2; a move cannot', async () => {
  const source = activityId('Bath ritual')
  const moved = await refused(rpc('convert_activity_to_tile', { p_activity_id: source, p_copy: false, p_tile_id: randomUUID() }, 2))
  await rpc('convert_activity_to_tile', { p_activity_id: source, p_copy: true, p_tile_id: randomUUID() }, 2)
  const made = sql(`select label from tiles where created_by='${UID}' and frame=2 and direct`)
  return [made.startsWith('Bath ritual') && moved.includes('not_found') && activityId('Bath ritual') === source, `${made} / ${moved}`]
})
await row('nobody can paste into, or empty out, someone else’s tiles', async () => {
  const other = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'
  sql(`insert into auth.users(id,email) values('${other}','d@example.test') on conflict do nothing;
       delete from tiles where created_by='${other}';
       insert into tiles(id,created_by,label,icon_key,sort_order,direct,frame) values('${randomUUID()}','${other}','Theirs','circle',0,true,1)`)
  const theirs = sql(`select id from tiles where created_by='${other}'`)
  const results = [
    await refused(rpc('copy_activity', { p_source_id: activityId('Bath ritual'), p_tile_id: theirs })),
    await refused(rpc('move_activity', { p_id: activityId('Bath ritual'), p_tile_id: theirs })),
    await refused(rpc('restore_form_tile', { p_id: theirs })),
    await refused(rpc('convert_tile_to_activity', { p_tile_id: theirs, p_target_tile_id: tileId('Home & Chores') })),
  ]
  const still = sql(`select direct from tiles where id='${theirs}'`)
  sql(`delete from auth.users where id='${other}'`)
  return [results.every((r) => r !== 'accepted') && still === 't', results.join(' | ')]
})
done()
