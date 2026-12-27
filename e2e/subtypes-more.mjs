// Subtypes beyond the basics: logging after a move, deeper levels, a form tile's own subtypes, another frame, keyboard only. `node subtypes-more.mjs`
import { randomUUID } from 'node:crypto'
import { UID } from './gateway.mjs'
import { activitiesOf, activityId, done, mainRow, open, row, rpc, seed, sql, subtypesOf } from './lib.mjs'
await seed()
await rpc('convert_activity_to_tile', { p_activity_id: activityId('Liquids'), p_copy: false, p_tile_id: randomUUID() })
const ui = await open()
const { page, tile, card, chip, wait, closeAll } = ui
const list = () => page.getByRole('region', { name: 'Subtypes', exact: true })
const edit = async (name) => (await card(name).scrollIntoViewIfNeeded(), await card(name).getByRole('button', { name: `Edit ${name}` }).click(), await wait(500))
const inside = async (home, ...path) => {
  await closeAll()
  await ui.openWindow(home)
  for (const name of path) await edit(name)
  await list().scrollIntoViewIfNeeded()
}
const key = async (k) => (await page.keyboard.press(k), wait(1200))
const logs = () => sql(`select string_agg(a.name || '>' || array_to_string(s.path, '>'), ', ' order by s.created_at) from scheduled_activities s join activities a on a.id=s.activity_id where s.user_id='${UID}'`)
const editToggle = async (name) => (await page.getByRole('button', { name, exact: true }).first().click(), wait(700))
const log = async (home, activity, sub) => {
  await closeAll()
  await ui.openTile(home)
  await chip(activity).click()
  await wait(700)
  if (sub) await chip(sub).click()
  await wait(300)
  await page.getByRole('dialog').last().getByRole('button', { name: /^(save|log)/i }).last().click()
  await wait(1500)
}

await row('log a subtype, move it away: the old log stays, and it can be logged in its new place', async () => {
  await log('Food & Nourishment', 'Meal Prep', 'Lunch')
  const first = logs()
  // Yesterday's, so today's slot has room for the second log.
  sql(`update scheduled_activities set start_at=start_at-interval '1 day', end_at=end_at-interval '1 day', local_date=local_date-1 where user_id='${UID}'`)
  await page.reload()
  await wait(2500)
  await editToggle('Edit')
  await inside('Food & Nourishment', 'Meal Prep')
  await ui.drag(card('Lunch'), tile('Home & Chores'), { via: [30, 30] })
  await closeAll()
  await editToggle('Done editing')
  await log('Home & Chores', 'Lunch')
  const both = logs()
  return [first === 'Meal Prep>Lunch' && both.startsWith('Meal Prep>Lunch, Lunch'), `${first} → ${both}`]
})
await row('it has been logged there since: Undo is refused with a reason', async () => {
  await editToggle('Edit')
  await inside('Food & Nourishment', 'Meal Prep')
  await ui.drag(card('Breakfast'), tile('Home & Chores'), { via: [30, 30] })
  sql(`insert into scheduled_activities(user_id,activity_id,start_at,end_at,duration_minutes,local_date,start_minute,timezone)
       values('${UID}','${activityId('Breakfast')}','2026-01-07T09:00Z','2026-01-07T09:30Z',30,'2026-01-07',540,'UTC')`)
  await ui.undo()
  const said = await ui.status()
  return [/logged since/.test(said) && activitiesOf('Home & Chores').includes('Breakfast'), said]
})
await row('a subtype inside a subtype moves and copies too', async () => {
  await inside('Food & Nourishment', 'Meal Prep', 'Early Dinner')
  await page.getByRole('textbox', { name: 'New subtype name' }).fill('Soup')
  await page.keyboard.press('Enter')
  await wait(1000)
  await card('Soup').click()
  await key('Control+c')
  await key('Control+v')
  const copied = subtypesOf('Early Dinner')
  await ui.menu(card('Soup'))
  await ui.pick('Move to')
  await ui.answer(/Meal Prep/)
  await ui.answer(/Put it in Meal Prep/)
  await wait(600)
  return [copied === 'Soup, Soup (1)' && subtypesOf('Early Dinner') === 'Soup (1)' && subtypesOf('Meal Prep').endsWith('Soup'), `${copied} / ${subtypesOf('Early Dinner')} / ${subtypesOf('Meal Prep')}`]
})
await row('a name already taken there is refused with a reason', async () => {
  await inside('Food & Nourishment', 'Meal Prep')
  await page.getByRole('textbox', { name: 'New subtype name' }).fill('Yakult')
  await page.keyboard.press('Enter')
  await wait(1000)
  await ui.menu(card('Yakult'))
  await ui.pick('Move to')
  await ui.answer(/Chums Support/)
  await ui.answer(/Put it in Chums Support/)
  await wait(600)
  const said = await ui.status()
  return [/already has a subtype called Yakult/.test(said) && subtypesOf('Meal Prep').includes('Yakult'), said]
})
await row('a form tile’s subtype dropped on its own tile: asks, becomes a list; Undo gives the form back', async () => {
  const start = subtypesOf('Liquids')
  await inside('Liquids', 'Liquids')
  await ui.drag(card('Lassi'), tile('Liquids'), { via: [30, 30] })
  await ui.answer('Make it a list')
  await wait(800)
  const during = `${activitiesOf('Liquids')} ${mainRow().includes('Liquids*')}`
  await ui.undo()
  return [during === 'Liquids, Lassi false' && mainRow().includes('Liquids*') && subtypesOf('Liquids') === start, `${during} / ${mainRow()} / ${subtypesOf('Liquids')}`]
})
await row('keyboard only: Enter selects, arrows move', async () => {
  await inside('Food & Nourishment', 'Meal Prep')
  const before = subtypesOf('Meal Prep').split(', ')
  await page.getByRole('button', { name: `${before[0]} — select to move` }).focus()
  await key('Enter')
  await key('ArrowRight')
  const after = subtypesOf('Meal Prep').split(', ')
  return [after[1] === before[0] && after[0] === before[1], `${before} → ${after}`]
})
await row('copy in frame 1, paste inside an activity in frame 2', async () => {
  await inside('Food & Nourishment', 'Meal Prep')
  await card('Soup').click()
  await key('Control+c')
  await closeAll()
  await page.getByRole('button', { name: 'Next frame' }).click()
  await wait(2500)
  if (!(await page.getByRole('button', { name: 'Done editing', exact: true }).count())) await editToggle('Edit')
  await inside('Food & Nourishment', 'Meal Prep')
  await key('Control+v')
  const there = sql(`select string_agg(c.name, ',') from activities c join activities a on a.id=c.parent_id where a.created_by='${UID}' and a.frame=2 and a.name='Meal Prep'`)
  return [there.includes('Soup') && subtypesOf('Meal Prep').includes('Soup'), there]
})
await ui.close()
done()
