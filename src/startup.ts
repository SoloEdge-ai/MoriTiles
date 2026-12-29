// Windows starts the installed app with this argument. Launches from a shortcut
// and explicit requests for the integrations page should always open the manager.
export const loginArgument = '--login'

export function showManager(args: string[], showAtLogin = false) {
  return !args.includes(loginArgument) || args.includes('--integrations') || showAtLogin
}

type LoginApi = {
  getLoginItemSettings(options: { path: string; args: string[] }): {
    launchItems: { name: string; scope: string; enabled: boolean }[]
  }
  setLoginItemSettings(options: {
    path: string
    args: string[]
    name: string
    openAtLogin: boolean
    enabled: boolean
  }): void
}

export interface Startup {
  read(): boolean
  set(enabled: boolean): void
}

// The installer sets the initial default. Only a deliberate Settings change
// writes it again, so a Windows startup-apps opt-out survives app restarts.
export function windowsStartup(api: LoginApi, executable: string): Startup {
  const name = 'MoriTiles'
  const options = { path: executable, args: [loginArgument] }
  const read = () => {
    // Electron filters by executable. Check the approval of our own per-user
    // entry, even when another entry for the same executable is enabled.
    const { launchItems } = api.getLoginItemSettings(options)
    return launchItems.some((item) => item.scope === 'user' && item.name === name && item.enabled)
  }
  return {
    read,
    set(enabled) {
      api.setLoginItemSettings({ ...options, name, openAtLogin: enabled, enabled })
      if (read() !== enabled) throw Error('Unable to change login startup')
    },
  }
}
