// The subtypes inside an activity, in Edit mode: the same select, menu, paste, keys, drag and Undo. `node subtypes.mjs [touch]`
import { UID } from './gateway.mjs'
import { activitiesOf, done, mainRow, open, row, seed, sql, subtypesOf } from './lib.mjs'
await seed()
const start = 'Breakfast, Later Dinner, Early Dinner, Lunch'
// New users get the default subtypes in no fixed order.
sql(`update activities c set sort_order = array_position(string_to_array('${start}', ', '), c.name) from activities a
     where a.id=c.parent_id and a.created_by='${UID}' and a.frame=1 and a.name='Meal Prep'`)
const touch = process.argv[2] === 'touch'
const ui = await open({ touch })
const { page, tile, card, wait, closeAll } = ui
const label = (t) => `${touch ? 'touch' : 'mouse'}, subtypes: ${t}`
const list = () => page.getByRole('region', { name: 'Subtypes', exact: true })
const inside = async (activity, home = 'Food & Nourishment') => {
  await closeAll()
  await ui.openWindow(home)
  await card(activity).scrollIntoViewIfNeeded()
  await ui.press(card(activity).getByRole('button', { name: `Edit ${activity}` }))
  await wait(500)
  await list().scrollIntoViewIfNeeded()
}
const space = async () => {
  const box = await list().boundingBox()
  await ui.menu([box.x + box.width - 5, box.y + 12])
}
await ui.editMode()

await row(label('the four actions, Paste off; empty space too'), async () => {
  await inside('Meal Prep')
  await ui.menu(card('Lunch'))
  const item = await ui.menuRows()
  await page.keyboard.press('Escape')
  await wait(300)
  await space()
  const empty = await ui.menuRows()
  await page.keyboard.press('Escape')
  await wait(300)
  return [item.join() === 'Copy,Paste (off),Move to…,Copy to…' && empty.join() === 'Paste here (off)', `${item} / ${empty}`]
})
await row(label('drag to another place in the list, with a line; Undo'), async () => {
  await inside('Meal Prep')
  const line = await ui.drag(card('Lunch'), card('Breakfast'), { fx: 0.1, onWay: () => page.locator('[data-insert-marker]').count() })
  const after = subtypesOf('Meal Prep')
  const said = await ui.status()
  await ui.undo()
  return [line === 1 && after === 'Lunch, Breakfast, Later Dinner, Early Dinner' && subtypesOf('Meal Prep') === start && /Moved Lunch/.test(said), `${after} → ${subtypesOf('Meal Prep')} / ${said} / line ${line}`]
})
await row(label('Copy, then Paste here inside another activity; Undo'), async () => {
  await inside('Meal Prep')
  await ui.menu(card('Lunch'))
  await ui.pick('Copy')
  const said = await ui.status()
  await inside('Chums Support')
  await space()
  await ui.pick('Paste here')
  await wait(1100)
  const pasted = subtypesOf('Chums Support')
  await ui.undo()
  return [/Copied Lunch/.test(said) && pasted.endsWith('Lunch') && subtypesOf('Meal Prep') === start && !subtypesOf('Chums Support').includes('Lunch'), `${said} / ${pasted} / ${subtypesOf('Chums Support')}`]
})
await row(label('an activity pastes in as a subtype; not inside itself'), async () => {
  await closeAll()
  await ui.openWindow('Food & Nourishment')
  await card('Liquids').scrollIntoViewIfNeeded()
  await ui.menu(card('Liquids'))
  await ui.pick('Copy')
  await inside('Meal Prep')
  await space()
  await ui.pick('Paste here')
  await wait(1100)
  const pasted = subtypesOf('Meal Prep')
  await ui.undo()
  await inside('Liquids')
  const before = subtypesOf('Liquids')
  await space()
  await ui.pick('Paste here')
  await wait(600)
  const said = await ui.status()
  return [pasted === `${start}, Liquids` && subtypesOf('Meal Prep') === start && /can’t go inside itself/.test(said) && subtypesOf('Liquids') === before, `${pasted} / ${said}`]
})
await row(label('Move to… another activity; Undo puts it back in its place'), async () => {
  await inside('Meal Prep')
  await ui.menu(card('Later Dinner'))
  await ui.pick('Move to')
  await ui.answer(/Chums Support/)
  await ui.answer(/Put it in Chums Support/)
  await wait(400)
  const moved = subtypesOf('Chums Support')
  await ui.undo()
  return [moved.endsWith('Later Dinner') && subtypesOf('Meal Prep') === start, `${moved} / ${subtypesOf('Meal Prep')}`]
})
await row(label('Copy to… another tile, as an activity; Undo'), async () => {
  await inside('Meal Prep')
  await ui.menu(card('Lunch'))
  await ui.pick('Copy to')
  await ui.answer(/All tiles/)
  await ui.answer(/Home & Chores/)
  await ui.answer(/Put it in Home & Chores/)
  await wait(400)
  const copied = activitiesOf('Home & Chores')
  await ui.undo()
  return [copied.endsWith('Lunch') && subtypesOf('Meal Prep') === start && !activitiesOf('Home & Chores').includes('Lunch'), `${copied} / ${activitiesOf('Home & Chores')}`]
})
await row(label('drag out onto a tile: it becomes an activity there; Undo'), async () => {
  await inside('Meal Prep')
  await ui.drag(card('Lunch'), tile('Home & Chores'), { via: [30, 30] })
  const moved = activitiesOf('Home & Chores')
  const left = subtypesOf('Meal Prep')
  await ui.undo()
  return [moved.endsWith('Lunch') && !left.includes('Lunch') && subtypesOf('Meal Prep') === start, `${moved} / ${left} / ${subtypesOf('Meal Prep')}`]
})
await row(label('drag out between two tiles: it becomes a main tile there; Undo'), async () => {
  const before = mainRow()
  await inside('Meal Prep')
  await ui.drag(card('Early Dinner'), tile('Home & Chores'), { via: [30, 30], fx: 0.04 })
  const moved = mainRow()
  await ui.undo()
  return [/Early Dinner\*, Home & Chores/.test(moved) && mainRow() === before && subtypesOf('Meal Prep') === start, `${moved} / ${mainRow()} / ${subtypesOf('Meal Prep')}`]
})
if (!touch) {
  const key = async (k) => (await page.keyboard.press(k), wait(1200))
  await row(label('Ctrl+C, Ctrl+V and Ctrl+Z'), async () => {
    await inside('Meal Prep')
    await card('Lunch').click()
    await key('Control+c')
    await key('Control+v')
    const pasted = subtypesOf('Meal Prep')
    await key('Control+z')
    return [pasted === `${start}, Lunch (1)` && subtypesOf('Meal Prep') === start, `${pasted} / ${subtypesOf('Meal Prep')}`]
  })
  await row(label('Ctrl while dragging copies, inside the list and out to a tile'), async () => {
    await inside('Meal Prep')
    await ui.drag(card('Lunch'), card('Breakfast'), { copy: true })
    const here = subtypesOf('Meal Prep')
    await ui.undo()
    await inside('Meal Prep')
    await ui.drag(card('Lunch'), tile('Home & Chores'), { via: [30, 30], copy: true })
    const there = activitiesOf('Home & Chores')
    await ui.undo()
    return [here === `${start}, Lunch (1)` && there.endsWith('Lunch') && subtypesOf('Meal Prep') === start, `${here} / ${there} / ${subtypesOf('Meal Prep')}`]
  })
  await row(label('two at once'), async () => {
    await inside('Meal Prep')
    await card('Lunch').click()
    await card('Breakfast').click()
    await ui.menu(card('Lunch'))
    await ui.pick('Move to')
    await ui.answer(/Chums Support/)
    await ui.answer(/Put it in Chums Support/)
    await wait(600)
    const said = await ui.status()
    const left = subtypesOf('Meal Prep')
    await ui.undo()
    return [/Moved 2 subtypes to Chums Support/.test(said) && left === 'Later Dinner, Early Dinner' && subtypesOf('Meal Prep') === start, `${said} / ${left} / ${subtypesOf('Meal Prep')}`]
  })
  await row(label('the form fields’ text boxes keep their own copy and paste'), async () => {
    await inside('Meal Prep')
    await page.getByRole('textbox', { name: 'New subtype name' }).focus()
    await key('Control+v')
    return [subtypesOf('Meal Prep') === start, subtypesOf('Meal Prep')]
  })
}
await ui.close()
done()
