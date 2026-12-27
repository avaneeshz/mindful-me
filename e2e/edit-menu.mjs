// Menus, pasting and empty space for activities and main tiles in Edit mode. `node edit-menu.mjs [touch]`
import { activitiesOf, activityId, done, mainRow, open, row, rpc, seed } from './lib.mjs'
await seed()
await rpc('convert_activity_to_tile', { p_activity_id: activityId('Oral Care'), p_copy: false, p_tile_id: crypto.randomUUID() })
const touch = process.argv[2] === 'touch'
const ui = await open({ touch })
const { page, tile, card, wait, openWindow, closeAll } = ui
const label = (t) => `${touch ? 'touch' : 'mouse'}, Edit mode: ${t}`
const has = (list, name) => list.split(', ').includes(name)
const said = ui.status
await ui.editMode()

await row(label('nothing copied: the menu has the four actions with Paste off, and empty space says so too'), async () => {
  await openWindow('Personal Care')
  await card('Bath ritual').scrollIntoViewIfNeeded()
  await ui.menu(card('Bath ritual'))
  const item = await ui.menuRows()
  await page.keyboard.press('Escape')
  await wait(300)
  const list = page.getByRole('region', { name: 'Activities', exact: true })
  const box = await list.boundingBox()
  await ui.menu([box.x + box.width - 5, box.y + 12])
  const space = await ui.menuRows()
  await closeAll()
  return [item.join() === 'Copy,Paste (off),Move to…,Copy to…' && space.join() === 'Paste here (off)', `${item} / ${space}`]
})
await row(label('card menu: Copy; then hold or right-click empty space in another tile: Paste here; Undo'), async () => {
  const start = activitiesOf('Home & Chores')
  await openWindow('Personal Care')
  await card('Bath ritual').scrollIntoViewIfNeeded()
  await ui.menu(card('Bath ritual'))
  await ui.pick('Copy')
  const text = await said()
  await closeAll()
  await openWindow('Home & Chores')
  const list = page.getByRole('region', { name: 'Activities', exact: true })
  await list.scrollIntoViewIfNeeded()
  const marked = await page.getByRole('dialog').last().locator('[data-paste-target]').count()
  const box = await list.boundingBox()
  await ui.menu([box.x + box.width - 5, box.y + 12])
  await ui.pick('Paste here')
  await wait(1100)
  const pasted = activitiesOf('Home & Chores')
  await ui.undo()
  await closeAll()
  return [/Copied Bath ritual/.test(text) && marked === 1 && pasted.includes('Bath ritual') && activitiesOf('Home & Chores') === start, `${text} / ${pasted} / ${activitiesOf('Home & Chores')}`]
})
await row(label('tile menu: Paste puts it inside'), async () => {
  await ui.menu(tile('Home & Chores'))
  await ui.pick('Paste')
  await wait(1100)
  return [activitiesOf('Home & Chores').includes('Bath ritual'), `${activitiesOf('Home & Chores')} / ${await said()}`]
})
await row(label('tile menu: Paste as a main tile, next to it; Undo'), async () => {
  const start = mainRow()
  await ui.menu(tile('Home & Chores'))
  await ui.pick('Paste as')
  await wait(1300)
  const main = mainRow()
  await ui.undo()
  return [/Home & Chores, Bath ritual[^,]*\*/.test(main) && mainRow() === start, `${main} / ${mainRow()}`]
})
await row(label('empty space after the last tile: Paste here makes a main tile'), async () => {
  await tile('Home & Chores').scrollIntoViewIfNeeded()
  await ui.menu(page.getByRole('button', { name: /add tile/i }).first())
  const rows = await ui.menuRows()
  await ui.pick('Paste here')
  await wait(1300)
  const main = mainRow()
  await ui.undo()
  return [/Bath ritual[^,]*\*$/.test(main), `${rows} / ${main}`]
})
await row(label('a list tile’s menu explains what is greyed out'), async () => {
  await ui.menu(tile('Work & Projects'))
  const rows = await ui.menuRows()
  const text = await page.locator('[data-radix-popper-content-wrapper]').last().innerText()
  await page.keyboard.press('Escape')
  await wait(300)
  return [rows.slice(0, 4).join() === 'Copy (off),Paste,Move to… (off),Copy to… (off)' && /open the tile/.test(text), `${rows} / ${text}`]
})
await row(label('form tile menu: Copy to… and Move to…'), async () => {
  await ui.menu(tile('Oral Care'))
  await ui.pick('Copy to')
  await ui.answer(/Work & Projects/)
  const copied = activitiesOf('Work & Projects').includes('Oral Care') && mainRow().includes('Oral Care*')
  await ui.undo()
  const back = !activitiesOf('Work & Projects').includes('Oral Care')
  await ui.menu(tile('Oral Care'))
  await ui.pick('Move to')
  await ui.answer(/Personal Care/)
  return [copied && back && has(activitiesOf('Personal Care'), 'Oral Care') && !mainRow().includes('Oral Care'), `${activitiesOf('Personal Care')} / ${mainRow()}`]
})
await row(label('card menu: Move to… Main row'), async () => {
  await openWindow('Personal Care')
  await card('Oral Care').scrollIntoViewIfNeeded()
  await ui.menu(card('Oral Care'))
  await ui.pick('Move to')
  await ui.answer(/Main row/)
  await closeAll()
  return [/Oral Care\*$/.test(mainRow()), mainRow()]
})
await row(label('Remove from main row… puts a form tile into a list'), async () => {
  await openWindow('Oral Care')
  await ui.press(ui.act('Remove from main row…'))
  await wait(400)
  await ui.answer(/Personal Care/)
  await closeAll()
  return [has(activitiesOf('Personal Care'), 'Oral Care') && !mainRow().includes('Oral Care'), `${activitiesOf('Personal Care')} / ${mainRow()}`]
})
await ui.close()
done()
