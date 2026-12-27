// Dragging activities and main tiles in Edit mode, with Undo. `node edit-drag.mjs [touch]`
import { activitiesOf, activityId, done, mainRow, open, row, rpc, seed, sql } from './lib.mjs'
import { UID } from './gateway.mjs'
await seed()
await rpc('convert_activity_to_tile', { p_activity_id: activityId('Oral Care'), p_copy: false, p_tile_id: crypto.randomUUID() })
sql(`update tiles set color='#7a9e7e', icon_key='heart' where created_by='${UID}' and label='Oral Care'`)
const touch = process.argv[2] === 'touch'
const ui = await open({ touch })
const { page, tile, card, openWindow, closeAll } = ui
const label = (t) => `${touch ? 'touch' : 'mouse'}, Edit mode: ${t}`
const has = (list, name) => list.split(', ').includes(name)
const formTile = () => sql(`select id || color || icon_key || direct || sort_order from tiles where created_by='${UID}' and frame=1 and label='Oral Care'`)
const said = ui.status
await ui.editMode()

await row(label('a list tile changes place at once, and Undo puts it back'), async () => {
  const start = mainRow()
  const [a, b] = start.split(', ')
  await ui.drag(tile(a), tile(b), { fx: 0.95 })
  const moved = mainRow()
  const text = await said()
  await ui.undo()
  return [moved.startsWith(`${b}, ${a}`) && text.includes(`Moved ${a}`) && mainRow() === start && (await said()).includes('Undone'), `${moved} / ${text} / ${await said()}`]
})
await row(label('nothing shifts while dragging; a line marks the place'), async () => {
  const x = (await tile('Work & Projects').boundingBox()).x
  const during = await ui.drag(tile('Sleep & Rest'), tile('Food'), { fx: 0.5, onWay: async () => (await tile('Work & Projects').boundingBox()).x })
  if (await page.getByRole('button', { name: 'Undo' }).count()) await ui.undo()
  return [Math.abs(x - during) < 2, `${x} → ${during}`]
})
await row(label('a list tile never goes inside another one'), async () => {
  await ui.drag(tile('Personal Care'), tile('Work & Projects'))
  return [(await ui.popup()) === 0 && mainRow().includes('Personal Care') && mainRow().includes('Work & Projects'), mainRow()]
})
await row(label('a form tile dropped on a list tile joins it at once; Undo brings back the very same tile'), async () => {
  const start = mainRow()
  const before = formTile()
  const id = activityId('Oral Care')
  await ui.drag(tile('Oral Care'), tile('Work & Projects'))
  const joined = has(activitiesOf('Work & Projects'), 'Oral Care') && !mainRow().includes('Oral Care')
  const text = await said()
  await ui.undo()
  return [joined && text.includes('Moved Oral Care to Work & Projects') && mainRow() === start && formTile() === before && activityId('Oral Care') === id, `${text} / ${await said()} / ${formTile()} was ${before}`]
})
await row(label('an activity dragged out of the window onto a tile moves there; Undo returns it to its place'), async () => {
  const start = activitiesOf('Personal Care')
  const name = start.split(', ')[1]
  await openWindow('Personal Care')
  await card(name).scrollIntoViewIfNeeded()
  await ui.drag(card(name), tile('Home & Chores'), { via: [200, 20] })
  const moved = has(activitiesOf('Home & Chores'), name) && !has(activitiesOf('Personal Care'), name)
  const closed = (await ui.popup()) === 0
  await ui.undo()
  return [moved && closed && activitiesOf('Personal Care') === start, `${await said()} / ${activitiesOf('Personal Care')} was ${start}`]
})
await row(label('… onto a gap, a main tile; Undo'), async () => {
  const start = [mainRow(), activitiesOf('Personal Care')].join()
  await openWindow('Personal Care')
  await card('Bath ritual').scrollIntoViewIfNeeded()
  await ui.drag(card('Bath ritual'), tile('Work & Projects'), { fx: 0.03, via: [200, 20] })
  const main = mainRow()
  await ui.undo()
  return [/Bath ritual\*, Work & Projects/.test(main) && [mainRow(), activitiesOf('Personal Care')].join() === start, `${main} / ${mainRow()}`]
})
await row(label('dropped on a form tile it asks first; Cancel leaves everything'), async () => {
  const start = [mainRow(), activitiesOf('Personal Care')].join()
  await openWindow('Personal Care')
  await card('Bath ritual').scrollIntoViewIfNeeded()
  await ui.drag(card('Bath ritual'), tile('Oral Care'), { via: [200, 20] })
  const asked = await page.getByRole('dialog').last().innerText()
  await ui.answer('Cancel')
  await closeAll()
  return [/into a list/.test(asked) && [mainRow(), activitiesOf('Personal Care')].join() === start, asked]
})
await row(label('… Make it a list; Undo makes it a form again'), async () => {
  const before = formTile()
  await openWindow('Personal Care')
  await card('Bath ritual').scrollIntoViewIfNeeded()
  await ui.drag(card('Bath ritual'), tile('Oral Care'), { via: [200, 20] })
  await ui.answer('Make it a list')
  const both = activitiesOf('Oral Care')
  await ui.undo()
  return [both === 'Oral Care, Bath ritual' && formTile() === before && has(activitiesOf('Personal Care'), 'Bath ritual'), `${both} / ${await said()} / ${formTile()}`]
})
await row(label('dragging a card inside the window reorders; Undo'), async () => {
  const start = activitiesOf('Personal Care')
  const names = start.split(', ')
  await openWindow('Personal Care')
  await card(names[0]).scrollIntoViewIfNeeded()
  await ui.drag(card(names[0]), card(names[1]), { fx: 0.95 })
  const moved = activitiesOf('Personal Care')
  const open = await ui.popup()
  await ui.undo()
  const still = await ui.popup()
  await closeAll()
  return [moved.startsWith(`${names[1]}, ${names[0]}`) && activitiesOf('Personal Care') === start && open === 1 && still === 1, `${moved} / ${activitiesOf('Personal Care')} / windows ${open} ${still}`]
})
await row(label('several selected cards travel together'), async () => {
  const names = activitiesOf('Personal Care').split(', ').slice(0, 2)
  await openWindow('Personal Care')
  for (const n of names) {
    await card(n).scrollIntoViewIfNeeded()
    await ui.press(card(n))
  }
  await ui.drag(card(names[1]), tile('Work & Projects'), { via: [200, 20] })
  const list = activitiesOf('Work & Projects')
  const text = await said()
  await ui.undo()
  return [names.every((n) => has(list, n)) && names.every((n) => has(activitiesOf('Personal Care'), n)) && /2 activities/.test(text), `${text} / ${list}`]
})
if (!touch)
  await row(label('Ctrl while dragging copies'), async () => {
    await openWindow('Personal Care')
    await card('Hair Care').scrollIntoViewIfNeeded()
    const badge = await ui.drag(card('Hair Care'), tile('Work & Projects'), { copy: true, onWay: () => page.getByText('Copy', { exact: true }).count() })
    return [activitiesOf('Work & Projects').includes('Hair Care') && has(activitiesOf('Personal Care'), 'Hair Care') && badge > 0, `${await said()} / badge ${badge}`]
  })
await ui.close()
done()
