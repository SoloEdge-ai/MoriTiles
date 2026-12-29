import type { BrowserWindow } from 'electron'
import { setTimeout as delay } from 'node:timers/promises'
import { testing } from '../src/storage'

export async function checkDay(hub: BrowserWindow) {
  if (!testing) throw Error('Expected a disposable workspace')
  const page = hub.webContents
  async function check(expression: string, failure: string) {
    for (let i = 0; i < 30; i++) {
      if (await page.executeJavaScript(expression)) return
      await delay(60)
    }
    throw Error(failure)
  }
  async function activate(selector: string) {
    const query = 'document.querySelector(' + JSON.stringify(selector) + ')'
    await check(query + '?.disabled === false', 'Unavailable planning action ' + selector)
    await page.executeJavaScript(query + '.click()')
  }
  async function input(selector: string, value: string) {
    await page.executeJavaScript(`(() => {
      const field = document.querySelector(${JSON.stringify(selector)})
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field,${JSON.stringify(value)})
      field.dispatchEvent(new Event('input',{bubbles:true}))
    })()`)
  }
  function fits() {
    return check(
      `(() => {
      const page=document.querySelector('main')
      if(page.scrollWidth>page.clientWidth+1) return false
      const controls=[...page.querySelectorAll('.day-tools button, .day-hours input, .day-hours button, .ordered button:not(.edit)')]
      return controls.length>0 && controls.every(control => {
        const rect=control.getBoundingClientRect()
        return rect.width>0 && rect.left>=0 && rect.right<=innerWidth && control.scrollWidth<=control.clientWidth+1
      })
    })()`,
      'Clipped day planner controls',
    )
  }

  await activate('[data-page=today]')
  await activate('[data-plan]')
  await check("!!document.querySelector('[data-order] input')", 'No ordered task')
  await fits()
  await input('[data-order] input', '25')
  await activate('[data-preview]')
  await activate('[data-add-busy]')
  await check("!!document.querySelector('[data-confirm]:disabled')", 'Incomplete busy interval allowed')
  await input('[data-busy=start]', '09:00')
  await input('[data-busy=end]', '10:00')
  await check("!!document.querySelector('.day-slot.fixed')", 'Missing busy interval')
  await fits()
  // Exercise the preview even late at night. Commit the list so that the
  // fixture does not depend on the time of day or on a minute boundary.
  await activate('.day-tools button:first-child')
  await activate('[data-list]')
  await activate('[data-confirm]')
  await check(
    "!!document.querySelector('[data-plan]') && !!document.querySelector('.day-summary small')?.textContent.includes('25')",
    'Missing confirmed estimate',
  )
  await activate('main>header button:not(.primary)')
  await check(
    "!document.querySelector('.day-summary small')?.textContent.includes('25')",
    'Estimate survived plan undo',
  )
  await activate('[data-page=cards]')
}
