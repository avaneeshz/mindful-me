// Ctrl/Cmd + C and V everywhere, and what they do to the page. `node keyboard.mjs`
import { activitiesOf, buttonsOf, check, done, mainRow, open, row, seed, seedHeader } from './lib.mjs'
await seed()
await seedHeader()
const ui = await open()
const { page, tile, chip, card, wait } = ui
const key = async (k) => (await page.keyboard.press(k), wait(1000))
const has = (list, name) => list.split(', ').includes(name)

await row('copy the activity pointed at, paste into the open tile', async () => {
  await ui.openTile('Personal Care')
  await chip('Oral Care').hover()
  await key('Control+c')
  await ui.closeTop()
  await ui.openTile('Work & Projects')
  await key('Control+v')
  await ui.closeTop()
  return [activitiesOf('Work & Projects').includes('Oral Care'), activitiesOf('Work & Projects')]
})
await row('paste into the closed tile pointed at, with Caps Lock on', async () => {
  await tile('Home & Chores').hover()
  await page.evaluate(() => (document.activeElement)?.blur())
  await page.keyboard.down('Control')
  await page.evaluate(() => document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'V', code: 'KeyV', ctrlKey: true, bubbles: true, cancelable: true })))
  await page.keyboard.up('Control')
  await wait(1000)
  return [activitiesOf('Home & Chores').includes('Oral Care'), activitiesOf('Home & Chores')]
})
await row('⌘ works like Ctrl, on a focused activity', async () => {
  await ui.openTile('Personal Care')
  await page.mouse.move(5, 5)
  await chip('Bath ritual').locator('button').first().focus()
  await key('Meta+c')
  const said = await ui.status()
  await ui.closeTop()
  return [said.includes('Bath ritual'), said]
})
await row('a form tile is copied and pasted as an activity', async () => {
  await tile('Home & Chores').click({ button: 'right' })
  await ui.pick('Paste as')
  await wait(1000)
  const name = mainRow().match(/(Bath ritual[^,*]*)\*/)?.[1]
  await tile(name).hover()
  await page.evaluate(() => document.activeElement?.blur())
  await key('Control+c')
  await tile('Work & Projects').hover()
  await key('Control+v')
  return [activitiesOf('Work & Projects').includes('Bath ritual'), activitiesOf('Work & Projects')]
})
await ui.editMode()
for (const [how, act] of [
  ['its heading', () => page.getByRole('heading', { name: 'Health' }).first().click()],
  ['its empty space', async () => {
    const box = await page.locator('section', { has: page.getByRole('heading', { name: 'Health' }) }).last().boundingBox()
    await page.mouse.click(box.x + box.width - 12, box.y + box.height / 2)
  }],
])
  await row(`header button: pastes into the category clicked on ${how}, which is highlighted`, async () => {
    const before = buttonsOf('Morning')
    const old = (buttonsOf('Health') || '').split(', ').filter(Boolean).length
    await ui.button('Gratitude').hover()
    await key('Control+c')
    await act()
    await wait(200)
    const marked = await page.locator('[data-paste-target]').innerText().catch(() => 'none')
    await key('Control+v')
    return [(buttonsOf('Health') || '').split(', ').filter(Boolean).length === old + 1 && buttonsOf('Morning') === before && /health/i.test(marked), `Health: ${buttonsOf('Health')}; marked ${marked}`]
  })
await row('copying an activity afterwards replaces the copied button', async () => {
  const before = buttonsOf('Health')
  await tile('Personal Care').getByRole('button', { name: /edit/i }).first().click()
  await wait(600)
  await card('Oral Care').hover()
  await key('Control+c')
  const said = await ui.status()
  await page.keyboard.press('Escape')
  await wait(400)
  await page.getByRole('heading', { name: 'Health' }).first().click()
  await key('Control+v')
  return [said.includes('Oral Care') && buttonsOf('Health') === before, said]
})
await row('Edit mode: paste into the tile pointed at', async () => {
  const count = () => activitiesOf('Home & Chores').split(', ').filter((n) => n.startsWith('Oral Care')).length
  const before = count()
  await tile('Home & Chores').hover()
  await key('Control+v')
  return [count() === before + 1, activitiesOf('Home & Chores')]
})
await row('shortcuts stay out of text fields', async () => {
  const before = activitiesOf('Personal Care')
  await tile('Personal Care').getByRole('button', { name: /edit/i }).first().click()
  await wait(500)
  await page.getByRole('dialog').getByRole('textbox').first().focus()
  await key('Control+v')
  return [activitiesOf('Personal Care') === before, activitiesOf('Personal Care')]
})
await ui.close()
done()
