// Shared by every scenario: a signed-in browser on the locally built app, one database user per scenario file.
import { createRequire } from 'node:module'
import { execFileSync } from 'node:child_process'
import { session, token, UID } from './gateway.mjs'
const { chromium } = createRequire(import.meta.url)('playwright')

const PG = (process.env.E2E_PG ?? '-h /var/tmp/pgd -p 5499 -U postgres').split(' ')
export const sql = (q) => execFileSync('psql', [...PG, '-d', 'app', '-At', '-c', q]).toString().trim()

export async function rpc(name, body = {}, frame = 1) {
  const r = await fetch(`http://127.0.0.1:3398/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', 'x-frame': String(frame) },
    body: JSON.stringify(body),
  })
  const text = await r.text()
  if (!r.ok) throw new Error(`${name}: ${r.status} ${text}`)
  return text ? JSON.parse(text) : null
}

/** A user with the default tiles and activities of both frames, from scratch. */
export async function seed() {
  sql(`delete from scheduled_activities where user_id='${UID}'; delete from auth.users where id='${UID}'; insert into auth.users(id,email) values('${UID}','${UID.slice(0, 4)}@example.test')`)
  for (const frame of [1, 2]) {
    await rpc('provision_default_tiles', {}, frame)
    await rpc('provision_default_activities', {}, frame)
  }
}
/** Categories Morning (Mood notes, Dream notes), Evening (Gratitude) and Health (empty). */
export async function seedHeader() {
  const groups = []
  for (const name of ['Morning', 'Evening', 'Health']) groups.push(await rpc('create_header_button_group', { p_name: name }))
  for (const [label, i] of [['Mood notes', 0], ['Dream notes', 0], ['Gratitude', 1]]) {
    const id = await rpc('create_header_button', { p_category: 'notes', p_label: label, p_key: `k_${label.replace(' ', '_').toLowerCase()}` })
    sql(`update header_buttons set group_id='${groups[i]}' where id='${id}'`)
  }
}

export const activitiesOf = (label, frame = 1) =>
  sql(`select string_agg(a.name, ', ' order by a.sort_order) from activities a join tiles t on t.id=a.tile_id
       where t.label='${label}' and t.frame=${frame} and t.created_by='${UID}' and a.parent_id is null`)
export const activityId = (name) => sql(`select string_agg(id::text, ',') from activities where created_by='${UID}' and name='${name}' and frame=1`)
export const subtypesOf = (name) =>
  sql(`select string_agg(c.name, ', ' order by c.sort_order) from activities c join activities a on a.id=c.parent_id where a.created_by='${UID}' and a.frame=1 and a.name='${name}'`)
export const mainRow = () =>
  sql(`select string_agg(label || case when direct then '*' else '' end, ', ' order by sort_order) from tiles where created_by='${UID}' and frame=1 and not hidden`)
export const buttonsOf = (group) =>
  sql(`select string_agg(b.label, ', ' order by coalesce(s.sort_order, b.sort_order)) from header_buttons b join header_button_groups g on g.id=b.group_id
       left join header_button_user_state s on s.header_button_id=b.id and s.user_id=g.user_id
       where g.name='${group}' and g.user_id='${UID}' and g.frame=1 and g.tile_card is null`)

export async function open({ touch = false, scale = 1 } = {}) {
  const browser = await chromium.launch()
  const context = await browser.newContext({
    deviceScaleFactor: scale,
    ...(touch ? { viewport: process.env.PHONE ? { width: 390, height: 844 } : { width: 1180, height: 820 }, hasTouch: true, isMobile: true } : { viewport: { width: 1366, height: 900 } }),
  })
  await context.addInitScript((s) => localStorage.setItem('sb-127-auth-token', s), JSON.stringify(session))
  const page = await context.newPage()
  page.setDefaultTimeout(4000)
  page.on('pageerror', (e) => check('no page error', false, e.message))
  const loaded = page.waitForResponse((r) => r.url().includes('list_activity_fields'), { timeout: 20000 })
  await page.goto('http://127.0.0.1:5199/')
  await loaded
  await page.waitForTimeout(1200)

  const cdp = await context.newCDPSession(page)
  const send = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] })
  const pointer = touch
    ? { down: (x, y) => send('touchStart', x, y), move: (x, y) => send('touchMove', x, y), up: () => send('touchEnd') }
    : { down: async (x, y) => (await page.mouse.move(x, y), page.mouse.down()), move: (x, y) => page.mouse.move(x, y), up: () => page.mouse.up() }
  const at = async (target, fx = 0.5, fy = 0.5, scroll = false) => {
    if (Array.isArray(target)) return target
    if (scroll) await target.evaluate((el) => {
      const { top, bottom } = el.getBoundingClientRect()
      if (top < 90 || bottom > innerHeight - 110) el.scrollIntoView({ block: 'center' })
    })
    const box = await target.boundingBox()
    if (!box) throw new Error('not on screen: ' + target)
    return [box.x + box.width * fx, box.y + box.height * fy]
  }
  const wait = (ms = 500) => page.waitForTimeout(ms)

  const ui = {
    page,
    touch,
    wait,
    close: () => browser.close(),
    tile: (label) => page.locator('[data-main-tile]', { hasText: label }).first(),
    chip: (name) => page.getByRole('dialog').getByRole('button', { name: new RegExp(`^${name}`) }).first(),
    card: (name) => page.locator('[data-activity-id]', { hasText: name }).first(),
    button: (label) => page.locator('[data-header-button-id]', { hasText: label }).first(),
    stateTile: (n) => page.locator(`[data-state-tile="${n}"]`),
    act: (name) => page.getByRole('button', { name, exact: typeof name === 'string' }).last(),
    press: (locator) => (touch ? locator.tap() : locator.click()),
    status: async () => (await page.locator('[data-action-notice]').allInnerTexts()).join(' | ').replace(/\s+/g, ' '),
    async undo() {
      await ui.press(page.locator('[data-action-notice]').getByRole('button', { name: 'Undo' }))
      await wait(1500)
    },
    category: (name) => page.locator('section', { has: page.getByRole('heading', { name }) }).last(),
    /** Edit mode: opens a tile's window with its pencil. */
    async openWindow(label) {
      await ui.press(ui.tile(label).getByRole('button', { name: /edit/i }).first())
      await wait(600)
    },
    async closeAll() {
      while (await ui.popup()) {
        await page.keyboard.press('Escape')
        await wait(400)
      }
    },
    /** Drags to a target (a locator, or `() => point` read once the drag is on, when the popup is out of the way). */
    async drag(from, to, { fx = 0.5, via, onWay, copy = false } = {}) {
      const [sx, sy] = await at(from, 0.4, 0.4, true)
      await pointer.down(sx, sy)
      if (touch) await wait(500)
      await pointer.move(sx + 6, sy + 8)
      await pointer.move(sx + 12, sy + 14)
      if (copy) await page.keyboard.down('Control')
      if (via) {
        await pointer.move(...via)
        await wait(200)
      }
      const goal = typeof to === 'function' ? await to() : await at(to, fx)
      for (let i = 1; i <= 10; i++) {
        await pointer.move(sx + ((goal[0] - sx) * i) / 10, sy + ((goal[1] - sy) * i) / 10)
        await wait(16)
      }
      await wait(250)
      const [gx, gy] = typeof to === 'function' ? await to() : await at(to, fx)
      await pointer.move(gx, gy)
      await wait(80)
      const seen = onWay ? await onWay() : undefined
      await pointer.up()
      if (copy) await page.keyboard.up('Control')
      await wait(1300)
      return seen
    },
    /** The item's own menu: hold with a finger, right-click with a mouse. */
    async menu(target) {
      const [x, y] = await at(target, 0.4, 0.4, true)
      if (touch) {
        await pointer.down(x, y)
        await wait(600)
        await pointer.up()
      } else await page.mouse.click(x, y, { button: 'right' })
      await wait(300)
    },
    menuRows: () => page.locator('[data-radix-popper-content-wrapper]').last().locator('button').evaluateAll((els) => els.map((e) => e.innerText.split('\n')[0].trim() + (e.disabled ? ' (off)' : ''))),
    async pick(name) {
      const items = page.locator('[data-radix-popper-content-wrapper]').last().locator('button')
      await ui.press(items.filter({ hasText: typeof name === 'string' ? new RegExp(`^${name}`) : name }).first())
      await wait(300)
    },
    async answer(name) {
      const w = page.getByRole('dialog').last()
      await ui.press(w.getByRole('button', { name, exact: typeof name === 'string' }).first())
      await wait(1100)
    },
    async openTile(label) {
      await ui.press(ui.tile(label).locator('button').first())
      await wait(500)
    },
    async closeTop() {
      await ui.press(page.getByRole('button', { name: 'Close', exact: true }).last())
      await wait(400)
    },
    async editMode() {
      await ui.press(page.getByRole('button', { name: 'Edit', exact: true }).first())
      await wait(700)
    },
    popup: () => page.getByRole('dialog').count(),
  }
  return ui
}

let failed = 0
export function check(name, ok, detail = '') {
  if (!ok) failed += 1
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok && !process.env.VERBOSE ? '' : `\n        ${detail}`}`)
}
/** One table row: its steps, then what must be true. An exception is a failure, not the end of the run. */
export async function row(name, steps) {
  try {
    const [ok, detail] = await steps()
    check(name, ok, detail)
  } catch (e) {
    check(name, false, String(e.message).slice(0, 700))
  }
}
export const done = () => process.exit(failed ? 1 : 0)
