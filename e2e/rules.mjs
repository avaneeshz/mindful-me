// What the server allows, without a browser. `node rules.mjs`
import { randomUUID } from 'node:crypto'
import { UID } from './gateway.mjs'
import { activitiesOf, activityId, done, mainRow, row, rpc, seed, sql, subtypesOf } from './lib.mjs'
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

const fieldsOf = (id) => sql(`select string_agg(f.label || ':' || (select count(*) from activity_field_options o where o.field_id=f.id), ',' order by f.sort_order) from activity_fields f where f.activity_id='${id}'`)
const child = (parent, name) => sql(`select c.id from activities c join activities a on a.id=c.parent_id where a.created_by='${UID}' and a.frame=1 and a.name='${parent}' and c.name='${name}'`)

await row('a subtype moves to another activity; what was logged with it stays put', async () => {
  const meal = activityId('Meal Prep')
  sql(`insert into scheduled_activities(user_id,activity_id,path,start_at,end_at,duration_minutes,local_date,start_minute,timezone)
       values('${UID}','${meal}','{Lunch}','2026-01-06T09:00Z','2026-01-06T09:30Z',30,'2026-01-06',540,'UTC')`)
  await rpc('move_subtype', { p_id: child('Meal Prep', 'Lunch'), p_parent_id: activityId('Chums Support') })
  const logged = sql(`select a.name || '/' || array_to_string(s.path,'/') from scheduled_activities s join activities a on a.id=s.activity_id where s.user_id='${UID}' and s.path='{Lunch}'`)
  return [subtypesOf('Chums Support').endsWith('Lunch') && !subtypesOf('Meal Prep').includes('Lunch') && logged === 'Meal Prep/Lunch', `${subtypesOf('Chums Support')} / ${logged}`]
})
await row('a subtype moved out to a tile keeps the form it was logged with, and can go back until it is logged', async () => {
  const id = child('Meal Prep', 'Breakfast')
  const form = fieldsOf(activityId('Meal Prep'))
  await rpc('move_subtype', { p_id: id, p_tile_id: tileId('Home & Chores') })
  const got = fieldsOf(id)
  await rpc('move_subtype', { p_id: id, p_parent_id: activityId('Meal Prep') })
  const back = subtypesOf('Meal Prep').includes('Breakfast') && !fieldsOf(id)
  await rpc('move_subtype', { p_id: id, p_tile_id: tileId('Home & Chores') })
  sql(`insert into scheduled_activities(user_id,activity_id,start_at,end_at,duration_minutes,local_date,start_minute,timezone)
       values('${UID}','${id}','2026-01-07T09:00Z','2026-01-07T09:30Z',30,'2026-01-07',540,'UTC')`)
  const late = await refused(rpc('move_subtype', { p_id: id, p_parent_id: activityId('Meal Prep') }))
  return [form !== '' && got === form && back && late.includes('activity_has_history'), `${form} / ${got} / ${back} / ${late}`]
})
await row('an activity copies in as a subtype, whatever its form and disappear rule; a subtype copies out with a form', async () => {
  sql(`update activities set disappear_mode='auto', disappear_limit=1 where id='${activityId('Bath ritual')}'`)
  await rpc('copy_activity', { p_source_id: activityId('Bath ritual'), p_parent_id: activityId('Meal Prep') })
  await rpc('copy_activity', { p_source_id: child('Meal Prep', 'Early Dinner'), p_tile_id: tileId('Home & Chores') })
  const out = sql(`select id from activities where created_by='${UID}' and parent_id is null and name='Early Dinner'`)
  return [subtypesOf('Meal Prep').includes('Bath ritual') && fieldsOf(out) === fieldsOf(activityId('Meal Prep')), `${subtypesOf('Meal Prep')} / ${fieldsOf(out)}`]
})
await row('a subtype becomes a main tile', async () => {
  await rpc('convert_activity_to_tile', { p_activity_id: child('Meal Prep', 'Later Dinner'), p_copy: false, p_tile_id: randomUUID() })
  return [mainRow().includes('Later Dinner*') && !subtypesOf('Meal Prep').includes('Later Dinner'), mainRow()]
})
await row('nothing goes inside itself, keeps a name that is taken there, or lands in someone else’s activity', async () => {
  const meal = activityId('Meal Prep')
  const dinner = child('Meal Prep', 'Early Dinner')
  sql(`insert into activities(name,parent_id,created_by,frame,sort_order) values('Soup','${dinner}','${UID}',1,0)`)
  const soup = child('Early Dinner', 'Soup')
  const other = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'
  sql(`insert into auth.users(id,email) values('${other}','d@example.test') on conflict do nothing;
       insert into tiles(id,created_by,label,icon_key,sort_order,frame) values('${randomUUID()}','${other}','Theirs','circle',0,1);
       insert into activities(name,created_by,frame,sort_order,tile_id) select 'Theirs','${other}',1,0,id from tiles where created_by='${other}'`)
  const theirs = sql(`select id from activities where created_by='${other}'`)
  const results = [
    await refused(rpc('copy_activity', { p_source_id: meal, p_parent_id: soup })),
    await refused(rpc('move_subtype', { p_id: dinner, p_parent_id: soup })),
    await refused(rpc('move_subtype', { p_id: dinner, p_parent_id: theirs })),
    await refused(rpc('move_subtype', { p_id: dinner, p_tile_id: tileId('Home & Chores') })),
    await refused(rpc('move_subtype', { p_id: theirs, p_parent_id: meal })),
  ]
  sql(`delete from auth.users where id='${other}'`)
  const wanted = ['invalid_parent', 'invalid_parent', 'invalid_parent', 'duplicate_top_level_name', 'not_found']
  return [results.every((r, i) => r.includes(wanted[i])), results.join(' | ')]
})
done()
