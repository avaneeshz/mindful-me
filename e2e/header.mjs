// Header buttons and state tiles in Edit mode. `node header.mjs [touch]`
import { buttonsOf, done, open, row, rpc, seed, seedHeader } from './lib.mjs'
await seed()
await seedHeader()
await rpc('set_reflection_card_layout', {
  p_groups: [
    { id: crypto.randomUUID(), name: 'Tiles', cards: Array.from({ length: 16 }, (_, i) => i + 1) },
    { id: crypto.randomUUID(), name: 'Later', cards: [17, 18] },
  ],
})
const touch = process.argv[2] === 'touch'
const ui = await open({ touch })
const { page, button, wait, category } = ui
const label = (t) => `${touch ? 'touch' : 'mouse'}: ${t}`
const all = () => ['Morning', 'Evening', 'Health'].map(buttonsOf).join(' / ')
/** Empty space in a category: right end of its heading line. */
const space = async (name) => {
  await category(name).evaluate((el) => el.scrollIntoView({ block: 'center' }))
  const box = await category(name).boundingBox()
  return [box.x + box.width * 0.75, box.y + box.height - (name === 'Later' ? 6 : 8)]
}
await ui.editMode()

await row(label('nothing moves away when a header button is picked up'), async () => {
  const y = (await button('Gratitude').boundingBox()).y
  const during = await ui.drag(button('Dream notes'), () => [600, 5], { onWay: async () => (await button('Gratitude').boundingBox()).y })
  return [Math.abs(y - during) < 2 && buttonsOf('Morning') === 'Mood notes, Dream notes', `${y} → ${during}`]
})
await row(label('dropped in another category it moves at once; Undo'), async () => {
  const start = all()
  await ui.drag(button('Dream notes'), button('Gratitude'), { fx: 0.9 })
  const moved = all()
  const text = await ui.status()
  await ui.undo()
  return [moved === 'Mood notes / Gratitude, Dream notes / ' && text.includes('Moved Dream notes to Evening') && all() === start, `${moved} / ${text} / ${all()}`]
})
await row(label('dropped in an empty category'), async () => {
  await ui.drag(button('Dream notes'), category('Health'))
  const moved = buttonsOf('Health')
  await ui.undo()
  return [moved === 'Dream notes' && buttonsOf('Health') === '', `${moved} / ${all()}`]
})
await row(label('order inside a category; Undo'), async () => {
  await ui.drag(button('Mood notes'), button('Dream notes'), { fx: 0.9 })
  const moved = buttonsOf('Morning')
  await ui.undo()
  return [moved === 'Dream notes, Mood notes' && buttonsOf('Morning') === 'Mood notes, Dream notes', `${moved} / ${buttonsOf('Morning')}`]
})
await row(label('the menu is the same four, Paste off with nothing copied'), async () => {
  await ui.menu(button('Gratitude'))
  const item = await ui.menuRows()
  await page.keyboard.press('Escape')
  await wait(300)
  await ui.menu(await space('Morning'))
  const here = await ui.menuRows()
  await page.keyboard.press('Escape')
  await wait(300)
  return [item.join() === 'Copy,Paste (off),Move to…,Copy to…' && here.join() === 'Paste here (off)', `${item} / ${here}`]
})
await row(label('Copy, then Paste here on another category’s empty space; Undo'), async () => {
  await ui.menu(button('Gratitude'))
  await ui.pick('Copy')
  await ui.menu(await space('Morning'))
  const rows = await ui.menuRows()
  await ui.pick('Paste here')
  await wait(1300)
  const pasted = buttonsOf('Morning')
  await ui.undo()
  return [pasted.includes('Gratitude') && rows.join() === 'Paste here,Paste with log data' && !buttonsOf('Morning').includes('Gratitude'), `${rows} / ${pasted} / ${buttonsOf('Morning')}`]
})
await row(label('Move to… and Copy to…'), async () => {
  await ui.menu(button('Gratitude'))
  await ui.pick('Copy to')
  await ui.answer(/Health/)
  const copied = buttonsOf('Health').includes('Gratitude') && buttonsOf('Evening') === 'Gratitude'
  await ui.menu(button('Dream notes'))
  await ui.pick('Move to')
  await ui.answer(/Evening/)
  return [copied && buttonsOf('Evening') === 'Gratitude, Dream notes', all()]
})
if (!touch)
  await row(label('Ctrl while dragging copies a button'), async () => {
    await ui.drag(button('Mood notes'), button('Dream notes'), { copy: true })
    return [buttonsOf('Morning') === 'Mood notes' && buttonsOf('Evening').includes('Mood notes'), all()]
  })

const later = category('Later').locator('[data-state-tile]')
const show = async () => {
  await ui.stateTile(17).evaluate((el) => el.scrollIntoView({ block: 'center' }))
  await wait(300)
}
await row(label('state tile: moves to another category at once; Undo'), async () => {
  const before = await later.count()
  await show()
  await ui.drag(ui.stateTile(16), ui.stateTile(17), { fx: 0.9 })
  const during = await later.count()
  const text = await ui.status()
  await ui.undo()
  return [during === before + 1 && /to Later/.test(text) && (await later.count()) === before, `${before} → ${during} → ${await later.count()} / ${text}`]
})
await row(label('state tile: Copy, Paste here, Undo'), async () => {
  const before = await later.count()
  await show()
  await ui.menu(ui.stateTile(10))
  await ui.pick('Copy')
  await ui.menu(await space('Later'))
  await ui.pick('Paste here')
  await wait(1500)
  const during = await later.count()
  await ui.undo()
  return [during === before + 1 && (await later.count()) === before, `${before} → ${during} → ${await later.count()} / ${await ui.status()}`]
})
await row(label('state tile: Move to…'), async () => {
  await show()
  const before = await later.count()
  await ui.menu(ui.stateTile(10))
  await ui.pick('Move to')
  await ui.answer('Later')
  return [(await later.count()) === before + 1, `${before} → ${await later.count()}`]
})
await row(label('state tile window: opened from its editor, one Edit switch'), async () => {
  await show()
  await ui.press(ui.stateTile(17).getByRole('button', { name: /^Edit/ }).first())
  await wait(500)
  await ui.press(page.getByRole('button', { name: 'Edit the buttons inside' }))
  await wait(900)
  const w = page.getByRole('dialog').last()
  const editing = await w.getByRole('button', { name: /Done/ }).count()
  await ui.press(w.getByRole('button', { name: /Done/ }).first())
  await wait(500)
  const open = await ui.popup()
  await page.keyboard.press('Escape')
  await wait(500)
  const outside = await page.getByRole('button', { name: /Done/ }).count()
  return [editing > 0 && open === 1 && outside === 0, `editing ${editing}, open ${open}, outside ${outside}`]
})
await ui.close()
done()
