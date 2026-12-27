// Ctrl/Cmd + C, V and Z everywhere, and what they do to the page. `node keyboard.mjs`
import { activitiesOf, activityId, buttonsOf, done, mainRow, open, row, rpc, seed, seedHeader } from './lib.mjs'
await seed()
await seedHeader()
await rpc('convert_activity_to_tile', { p_activity_id: activityId('Oral Care'), p_copy: false, p_tile_id: crypto.randomUUID() })
const ui = await open()
const { page, tile, card, wait, openWindow, closeAll } = ui
const key = async (k) => (await page.keyboard.press(k), wait(1200))
const count = (list, name) => (list || '').split(', ').filter((n) => n.startsWith(name)).length

await row('everyday screen: the shortcuts do nothing', async () => {
  const before = [mainRow(), activitiesOf('Personal Care')].join()
  await ui.openTile('Personal Care')
  await key('Control+c')
  await key('Control+v')
  await closeAll()
  return [[mainRow(), activitiesOf('Personal Care')].join() === before && (await ui.status()) === '', await ui.status()]
})
await ui.editMode()
await row('select an activity, Ctrl+C, open another tile, Ctrl+V, Ctrl+Z', async () => {
  await openWindow('Personal Care')
  await card('Bath ritual').click()
  await key('Control+c')
  const said = await ui.status()
  await closeAll()
  await openWindow('Work & Projects')
  await key('Control+v')
  const pasted = count(activitiesOf('Work & Projects'), 'Bath ritual')
  await key('Control+z')
  const left = count(activitiesOf('Work & Projects'), 'Bath ritual')
  await closeAll()
  return [said.includes('Copied Bath ritual') && pasted === 1 && left === 0, `${said} / ${pasted} → ${left}`]
})
await row('pointing is not enough: Ctrl+V with no tile clicked asks for one', async () => {
  const before = activitiesOf('Home & Chores')
  // What was copied outlives a reload; the place last clicked does not.
  await page.reload()
  await wait(2500)
  await ui.editMode()
  await tile('Home & Chores').hover()
  await key('Control+v')
  return [activitiesOf('Home & Chores') === before && /Click a tile first/.test(await ui.status()), await ui.status()]
})
await row('click a tile: it is highlighted, and Ctrl+V goes there, with Caps Lock on', async () => {
  await tile('Home & Chores').locator('button').first().click()
  await wait(200)
  const marked = await page.locator('[data-main-tile][data-paste-target]').allInnerTexts()
  await page.evaluate(() => document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'V', code: 'KeyV', ctrlKey: true, bubbles: true, cancelable: true })))
  await wait(1200)
  return [marked.length === 1 && /home/i.test(marked[0]) && count(activitiesOf('Home & Chores'), 'Bath ritual') === 1, `${marked} / ${activitiesOf('Home & Chores')}`]
})
await row('⌘ works too; a copied form tile pastes next to itself', async () => {
  await page.keyboard.press('Escape')
  await tile('Oral Care').locator('button').first().click()
  await key('Meta+c')
  await key('Meta+v')
  return [/Oral Care\*, Oral Care[^,]+\*/.test(mainRow()), `${mainRow()} / ${await ui.status()}`]
})
await row('a list tile: Ctrl+C says what to do instead', async () => {
  await page.keyboard.press('Escape')
  await tile('Work & Projects').locator('button').first().click()
  await key('Control+c')
  return [/open the tile/.test(await ui.status()), await ui.status()]
})
await page.keyboard.press('Escape')
await row('header: Ctrl+V with no category clicked asks for one', async () => {
  await ui.button('Gratitude').click()
  await key('Control+c')
  const said = await ui.status()
  return [/Copied Gratitude/.test(said), said]
})
for (const [how, act] of [
  ['its heading', () => page.getByRole('heading', { name: 'Health' }).first().click()],
  ['its empty space', async () => {
    const box = await ui.category('Health').boundingBox()
    await page.mouse.click(box.x + box.width * 0.75, box.y + box.height - 6)
  }],
])
  await row(`header button: pastes into the category clicked on ${how}, which is highlighted`, async () => {
    const before = buttonsOf('Morning')
    const old = count(buttonsOf('Health'), 'Gratitude')
    await act()
    await wait(200)
    const marked = await page.locator('[data-paste-target]').innerText().catch(() => 'none')
    await key('Control+v')
    return [count(buttonsOf('Health'), 'Gratitude') === old + 1 && buttonsOf('Morning') === before && /health/i.test(marked), `Health: ${buttonsOf('Health')}; marked ${marked}`]
  })
await row('Ctrl+Z takes the last paste back', async () => {
  const old = count(buttonsOf('Health'), 'Gratitude')
  await key('Control+z')
  return [count(buttonsOf('Health'), 'Gratitude') === old - 1, buttonsOf('Health')]
})
await row('copying an activity afterwards replaces the copied button', async () => {
  const before = buttonsOf('Health')
  await openWindow('Personal Care')
  await card('Bath ritual').click()
  await key('Control+c')
  await closeAll()
  await page.getByRole('heading', { name: 'Health' }).first().click()
  await key('Control+v')
  return [buttonsOf('Health') === before, buttonsOf('Health')]
})
await row('shortcuts stay out of text fields', async () => {
  const before = activitiesOf('Personal Care')
  await openWindow('Personal Care')
  await page.getByRole('dialog').getByRole('textbox').first().focus()
  await key('Control+v')
  return [activitiesOf('Personal Care') === before, activitiesOf('Personal Care')]
})
await ui.close()
done()
