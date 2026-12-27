// The everyday screen only logs: no copying, moving or dragging. `node activities.mjs [touch]`
import { activitiesOf, done, mainRow, open, row, seed } from './lib.mjs'
await seed()
const touch = process.argv[2] === 'touch'
const ui = await open({ touch })
const { page, tile, chip, wait } = ui
const label = (t) => `${touch ? 'touch' : 'mouse'}, everyday: ${t}`
const before = [mainRow(), activitiesOf('Personal Care')].join()
const same = () => [mainRow(), activitiesOf('Personal Care')].join() === before
const menus = () => page.locator('[data-radix-popper-content-wrapper]').count()

await row(label('a tile does not drag and has no menu'), async () => {
  await ui.drag(tile('Personal Care'), tile('Work & Projects'), { fx: 0.9 })
  await ui.closeAll()
  await ui.menu(tile('Personal Care'))
  const seen = await menus()
  await ui.closeAll()
  return [same() && seen === 0, `${mainRow()} / menus ${seen}`]
})
await row(label('an activity does not drag and has no menu'), async () => {
  await ui.openTile('Personal Care')
  await ui.menu(chip('Oral Care'))
  const seen = await menus()
  await ui.closeAll()
  await ui.openTile('Personal Care')
  await ui.drag(chip('Oral Care'), () => [40, 40])
  await ui.closeAll()
  return [same() && seen === 0, `menus ${seen}`]
})
await row(label('no Copy, Paste or Select in an open tile; a tap picks'), async () => {
  await ui.openTile('Personal Care')
  const text = await page.getByRole('dialog').innerText()
  await ui.press(chip('Oral Care'))
  await wait(600)
  const after = (await page.getByRole('dialog').allInnerTexts()).join()
  return [!/copy|paste|select/i.test(text) && after !== text && after.includes('Oral Care'), `${text} → ${after}`.slice(0, 300)]
})
await ui.close()
done()
