// The main row and a tile's window in Edit mode. `node edit-mode.mjs [touch]`
import { activitiesOf, done, mainRow, open, row, rpc, seed, sql } from './lib.mjs'
import { UID } from './gateway.mjs'
await seed()
const idOf = (name) => sql(`select id from activities where created_by='${UID}' and frame=1 and name='${name}'`)
await rpc('convert_activity_to_tile', { p_activity_id: idOf('Oral Care'), p_copy: false, p_tile_id: crypto.randomUUID() })
const touch = process.argv[2] === 'touch'
const ui = await open({ touch })
const { page, tile, card, wait } = ui
const label = (t) => `${touch ? 'touch' : 'mouse'}, Edit mode: ${t}`
const has = (list, name) => list.split(', ').includes(name)
const openWindow = async (name) => {
  await ui.press(tile(name).getByRole('button', { name: /edit/i }).first())
  await wait(600)
}
await ui.editMode()

await row(label('a list tile changes place'), async () => {
  const [a, b] = mainRow().split(', ')
  await ui.drag(tile(a), tile(b), { fx: 0.9 })
  await wait(700)
  return [mainRow().startsWith(`${b}, ${a}`) && (await ui.popup()) === 0, mainRow()]
})
await row(label('a list tile never goes inside another one'), async () => {
  await ui.drag(tile('Personal Care'), tile('Work & Projects'))
  await wait(700)
  return [(await ui.popup()) === 0 && mainRow().includes('Personal Care') && mainRow().includes('Work & Projects'), mainRow()]
})
await row(label('a form tile dropped on a list tile joins it'), async () => {
  await ui.drag(tile('Oral Care'), tile('Work & Projects'))
  await ui.answer('Move')
  return [has(activitiesOf('Work & Projects'), 'Oral Care') && !mainRow().includes('Oral Care'), activitiesOf('Work & Projects')]
})
await row(label('an activity dragged out of the window onto a tile moves there'), async () => {
  await openWindow('Work & Projects')
  await card('Oral Care').scrollIntoViewIfNeeded()
  await ui.drag(card('Oral Care'), tile('Home & Chores'))
  await ui.answer('Move')
  return [has(activitiesOf('Home & Chores'), 'Oral Care') && (await ui.popup()) === 0, activitiesOf('Home & Chores')]
})
await row(label('… and onto a gap, a main tile'), async () => {
  await openWindow('Home & Chores')
  await card('Oral Care').scrollIntoViewIfNeeded()
  await ui.drag(card('Oral Care'), tile('Work & Projects'), { fx: 0.03 })
  await ui.answer('Move')
  return [/Oral Care\*, Work & Projects/.test(mainRow()), mainRow()]
})
await row(label('dragging a card inside the window reorders'), async () => {
  const names = activitiesOf('Personal Care').split(', ')
  await openWindow('Personal Care')
  await card(names[0]).scrollIntoViewIfNeeded()
  await ui.drag(card(names[0]), card(names[1]), { fx: 0.95 })
  await wait(800)
  return [activitiesOf('Personal Care').startsWith(`${names[1]}, ${names[0]}`), activitiesOf('Personal Care')]
})
await row(label('card menu: Copy to…'), async () => {
  await ui.menu(card('Bath ritual'))
  await ui.pick('Copy to')
  await ui.answer(/Work & Projects/)
  while (await ui.popup()) { await page.keyboard.press('Escape'); await wait(400) }
  return [activitiesOf('Work & Projects').includes('Bath ritual') && has(activitiesOf('Personal Care'), 'Bath ritual'), activitiesOf('Work & Projects')]
})
await row(label('card menu: Copy, then the Paste button in another window'), async () => {
  await openWindow('Personal Care')
  await card('Bath ritual').scrollIntoViewIfNeeded()
  await ui.menu(card('Bath ritual'))
  await ui.pick('Copy')
  await page.keyboard.press('Escape')
  await wait(400)
  await openWindow('Home & Chores')
  await ui.press(page.getByRole('dialog').getByRole('button', { name: /^Paste 1/ }))
  await wait(1100)
  await page.keyboard.press('Escape')
  await wait(400)
  return [activitiesOf('Home & Chores').includes('Bath ritual'), activitiesOf('Home & Chores')]
})
await row(label('Remove from main row… puts a form tile into a list'), async () => {
  await openWindow('Oral Care')
  await ui.press(ui.act('Remove from main row…'))
  await wait(400)
  await ui.answer(/Personal Care/)
  return [has(activitiesOf('Personal Care'), 'Oral Care') && !mainRow().includes('Oral Care'), `${activitiesOf('Personal Care')} / ${mainRow()}`]
})
await ui.close()
done()
