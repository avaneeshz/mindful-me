// Activities on the everyday screen. `node activities.mjs [touch]`
import { activitiesOf, activityId, done, mainRow, open, row, seed } from './lib.mjs'
await seed()
const touch = process.argv[2] === 'touch'
const ui = await open({ touch })
const { page, tile, chip, wait } = ui
const has = (list, name) => list.split(', ').includes(name)
const label = (t) => `${touch ? 'touch' : 'mouse'}: ${t}`

await row(label('an activity dragged onto a list tile moves there, same activity'), async () => {
  const id = activityId('Oral Care')
  await ui.openTile('Personal Care')
  await ui.drag(chip('Oral Care'), tile('Home & Chores'))
  await ui.answer('Move')
  const home = activitiesOf('Home & Chores')
  return [has(home, 'Oral Care') && !has(activitiesOf('Personal Care'), 'Oral Care') && activityId('Oral Care') === id, `${home} / ${await ui.status()}`]
})
await row(label('the same with Copy leaves the original'), async () => {
  await ui.openTile('Personal Care')
  await ui.drag(chip('Bath ritual'), tile('Home & Chores'))
  await ui.answer('Copy')
  return [activitiesOf('Home & Chores').includes('Bath ritual') && has(activitiesOf('Personal Care'), 'Bath ritual'), activitiesOf('Home & Chores')]
})
await row(label('dropping nowhere changes nothing and brings the list back'), async () => {
  const before = activitiesOf('Personal Care')
  await ui.openTile('Personal Care')
  await ui.drag(chip('Bath ritual'), () => [10, 10])
  const back = await chip('Bath ritual').isVisible()
  const popup = await ui.popup()
  return [activitiesOf('Personal Care') === before && back && popup === 1, `popup ${popup}`]
})
await row(label('dragging inside the list reorders it, on screen too'), async () => {
  const names = await page.locator('[data-activity-name]').evaluateAll((els) => els.map((e) => e.dataset.activityName))
  await ui.drag(chip(names[0]), chip(names[2]), { fx: 0.9 })
  await wait(800)
  const now = await page.locator('[data-activity-name]').evaluateAll((els) => els.map((e) => e.dataset.activityName))
  const want = [names[1], names[2], names[0], ...names.slice(3)].join(', ')
  await ui.closeTop()
  return [now.join(', ') === want && activitiesOf('Personal Care') === want, `${names} → ${now}`]
})
await row(label('dropped on a gap in the main row it becomes a main tile there'), async () => {
  await ui.openTile('Personal Care')
  await ui.drag(chip('Bath ritual'), tile('Work & Projects'), { fx: 0.03 })
  await ui.answer('Move')
  const main = mainRow()
  return [/Bath ritual\*, Work & Projects/.test(main) && !has(activitiesOf('Personal Care'), 'Bath ritual'), main]
})
await row(label('that main tile opens its form'), async () => {
  await ui.openTile('Bath ritual')
  const text = (await page.getByRole('dialog').allInnerTexts()).join()
  if (await ui.popup()) await page.keyboard.press('Escape')
  await wait(400)
  return [text.includes('Bath ritual') && !text.includes('Select'), text.slice(0, 200)]
})
await row(label('dragged on the row it only changes place'), async () => {
  await ui.drag(tile('Bath ritual'), tile('Home & Chores'), { fx: 0.03 })
  await wait(700)
  return [/Bath ritual\*, Home & Chores/.test(mainRow()) && (await ui.popup()) === 0, mainRow()]
})
await row(label('dragged onto a list tile it joins the list'), async () => {
  await ui.drag(tile('Bath ritual'), tile('Work & Projects'))
  await ui.answer('Move')
  return [has(activitiesOf('Work & Projects'), 'Bath ritual') && !mainRow().includes('Bath ritual'), activitiesOf('Work & Projects')]
})
await row(label('an activity dropped on a form tile turns it into a list of both'), async () => {
  await ui.openTile('Work & Projects')
  await ui.menu(chip('Bath ritual'))
  await ui.pick('Make a main tile')
  await ui.answer('Move')
  await ui.closeTop()
  await ui.openTile('Home & Chores')
  await ui.drag(chip('Oral Care'), tile('Bath ritual'))
  const note = await page.getByRole('dialog').last().innerText()
  await ui.answer('Move')
  return [activitiesOf('Bath ritual') === 'Bath ritual, Oral Care' && !mainRow().includes('Bath ritual*') && note.includes('list with both'), `${activitiesOf('Bath ritual')} / ${mainRow()}`]
})
await row(label('menu: Copy, then the Paste button in another tile'), async () => {
  await ui.openTile('Bath ritual')
  await ui.menu(chip('Oral Care'))
  await ui.pick('Copy')
  await ui.closeTop()
  await ui.openTile('Work & Projects')
  await ui.press(ui.act(/^Paste/))
  await wait(1100)
  const work = activitiesOf('Work & Projects')
  await ui.closeTop()
  return [work.includes('Oral Care'), work]
})
await row(label('menu: Move to… with the chooser'), async () => {
  await ui.openTile('Bath ritual')
  await ui.menu(chip('Oral Care'))
  await ui.pick('Move to')
  await ui.answer(/Personal Care/)
  if (await ui.popup()) await ui.closeTop()
  return [has(activitiesOf('Personal Care'), 'Oral Care'), activitiesOf('Personal Care')]
})
await row(label('menu of a main tile: Paste here'), async () => {
  const before = activitiesOf('Home & Chores')
  await ui.menu(tile('Home & Chores'))
  await ui.pick(/Paste 1 activity into/)
  await wait(1000)
  return [activitiesOf('Home & Chores').includes('Oral Care') && !before.includes('Oral Care'), activitiesOf('Home & Chores')]
})
await row(label('menu of a main tile: Paste as a main tile, next to it'), async () => {
  await ui.menu(tile('Home & Chores'))
  await ui.pick('Paste as')
  await wait(1100)
  return [/Home & Chores, Oral Care[^,]*\*/.test(mainRow()), mainRow()]
})
await row(label('menu of a form tile: Move into a tile…'), async () => {
  const count = () => activitiesOf('Work & Projects').split(', ').length
  const before = count()
  await ui.menu(tile('Oral Care'))
  await ui.pick('Move into')
  await ui.answer(/Work & Projects/)
  return [count() === before + 1 && !mainRow().includes('Oral Care'), `${activitiesOf('Work & Projects')} / ${mainRow()}`]
})
await row(label('ticked activities are dragged together'), async () => {
  await ui.openTile('Work & Projects')
  const names = (await page.locator('[data-activity-name]').evaluateAll((els) => els.map((e) => e.dataset.activityName))).slice(0, 2)
  await ui.press(ui.act('Select'))
  for (const n of names) await ui.press(chip(n).locator('button').first())
  // On a phone the list can lie right over the tile; leaving the list first is what brings the row up.
  await ui.drag(chip(names[1]), tile('Personal Care'), { via: [200, 30] })
  await ui.answer('Move')
  const list = activitiesOf('Personal Care')
  return [names.every((n) => has(list, n)), `${names} → ${list}`]
})
await ui.close()
done()
