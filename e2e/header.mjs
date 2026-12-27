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
const { page, button, wait } = ui
const label = (t) => `${touch ? 'touch' : 'mouse'}: ${t}`
await ui.editMode()

await row(label('nothing moves away when a header button is picked up'), async () => {
  const y = (await button('Gratitude').boundingBox()).y
  const during = await ui.drag(button('Dream notes'), () => [600, 5], { onWay: async () => (await button('Gratitude').boundingBox()).y })
  return [Math.abs(y - during) < 2, `${y} → ${during}`]
})
await row(label('a header button dropped in another category → Move'), async () => {
  await ui.drag(button('Dream notes'), button('Gratitude'), { fx: 0.9 })
  await ui.answer('Move')
  return [buttonsOf('Evening').includes('Dream notes') && buttonsOf('Morning') === 'Mood notes', `${buttonsOf('Morning')} / ${buttonsOf('Evening')}`]
})
await row(label('… → Cancel leaves it'), async () => {
  await ui.drag(button('Mood notes'), button('Gratitude'), { fx: 0.9 })
  await ui.answer('Cancel')
  const x = (await button('Mood notes').boundingBox()).y < (await button('Gratitude').boundingBox()).y
  return [buttonsOf('Morning') === 'Mood notes' && x, buttonsOf('Morning')]
})
await row(label('… → Copy leaves the original'), async () => {
  await ui.drag(button('Mood notes'), button('Gratitude'), { fx: 0.9 })
  await ui.answer('Copy')
  return [buttonsOf('Morning') === 'Mood notes' && buttonsOf('Evening').includes('Mood notes'), buttonsOf('Evening')]
})
await row(label('order inside a category changes without a question'), async () => {
  const [a, b] = buttonsOf('Evening').split(', ')
  // The others make room while dragging, so aim at where `b` was, not at where it goes.
  const box = await button(b).boundingBox()
  await ui.drag(button(a), [box.x + box.width * 0.6, box.y + box.height / 2])
  await wait(700)
  return [(await ui.popup()) === 0 && buttonsOf('Evening').startsWith(`${b}, ${a}`), buttonsOf('Evening')]
})
await row(label('menu: Copy, tap a category, the bar pastes there'), async () => {
  await ui.menu(button('Gratitude'))
  await ui.pick('Copy')
  await ui.press(page.getByRole('heading', { name: 'Health' }).first())
  await wait(200)
  await ui.press(page.getByRole('button', { name: /^Paste 1 button/ }).first())
  await wait(1100)
  return [/Gratitude/.test(buttonsOf('Health')), buttonsOf('Health')]
})

await row(label('state tile: menu Copy, bar pastes a new one'), async () => {
  const count = () => page.locator('[data-state-tile]').count()
  const before = await count()
  const one = ui.stateTile(2)
  await one.scrollIntoViewIfNeeded()
  await ui.menu(one)
  await ui.pick('Copy')
  await ui.press(page.getByRole('button', { name: /^Paste 1 state tile/ }).first())
  await wait(1500)
  return [(await count()) === before + 1, `${before} → ${await count()}`]
})
for (const answer of ['Move', 'Copy'])
  await row(label(`state tile: dropped in another category → ${answer}`), async () => {
    const later = page.locator('section', { has: page.getByRole('heading', { name: 'Later' }) }).last().locator('[data-state-tile]')
    const before = await later.count()
    const n = answer === 'Move' ? 9 : 10
    await ui.stateTile(17).evaluate((el) => el.scrollIntoView({ block: 'center' }))
    await wait(300)
    await ui.drag(ui.stateTile(n), ui.stateTile(17), { fx: 0.9 })
    await ui.answer(answer)
    await wait(600)
    const moved = (await later.evaluateAll((els, n) => els.some((e) => e.dataset.stateTile === n), String(n)))
    return [(await later.count()) === before + 1 && moved === (answer === 'Move'), `${before} → ${await later.count()}`]
  })
await ui.close()
done()
