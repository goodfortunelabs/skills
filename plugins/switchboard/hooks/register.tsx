import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import type { ModInfo } from '../types'

// Switchboard: /mods lists every mod loaded in this chat. Off refuses the mod
// at the next load and reloads the mods now; Hide band drops its row above
// the prompt while the mod keeps running.

const SELF = 'switchboard'
const PANE = 'switchboard'

const mods = atom({ plugin: 'switchboard', key: 'mods' } as const, {}, { shape: 'mods-1' })
const off = atom({ plugin: 'switchboard', key: 'off' } as const, [], { shape: 'off-1' })
const hidden = atom({ plugin: 'switchboard', key: 'hidden' } as const, [], { shape: 'hidden-1' })
const note = atom({ plugin: 'switchboard', key: 'note' } as const, '')

const toggle = (list: string[], name: string) =>
  list.includes(name) ? list.filter(n => n !== name) : [...list, name]

export const register: Register = on => {
  // Every module about to join the chain passes here: record it, and keep
  // out the ones switched off. A failing judge lets the module in.
  on('plugin.register', async ($, e, next) => {
    const hasModule = e.provides.modules.length > 0
    if (hasModule) {
      const info: ModInfo = {
        name: e.name,
        provenance: e.provenance,
        version: e.version ?? '',
        tier: e.tier,
      }
      await update($, mods, m => ({ ...m, [e.name]: info }))
    }
    if (e.name !== SELF && !e.requiredByOrganization && (await read($, off)).includes(e.name)) {
      return { refuse: 'switched off in Switchboard (/mods)' }
    }
    return next(e)
  })

  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'mods',
      description: 'Open the Switchboard: see every mod and switch them on or off',
    })
    return next(e)
  })

  on('command.run', { command: 'mods' }, async $ => {
    await $.ui.open({ id: PANE, title: 'Switchboard' })
    return { text: 'Switchboard opened.' }
  })

  // Hidden bands: drop their rows from the stack above the prompt.
  on('ui.render', { component: 'AbovePromptList' }, async ($, e, next) => {
    const hide = await read($, hidden)
    if (hide.length === 0) return next(e)
    return next({ ...e, props: { ...e.props, rows: e.props.rows.filter(r => !hide.includes(r.plugin)) } })
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button } = $.ui.resolve(e)
    const [all, offList, hideList, msg] = await Promise.all([
      read($, mods),
      read($, off),
      read($, hidden),
      read($, note),
    ])
    const names = Object.keys(all)
      .filter(n => n !== SELF)
      .sort()
    for (const n of offList) if (!names.includes(n)) names.push(n)

    const setOff = async (name: string) => {
      await update($, off, l => toggle(l, name))
      const nowOff = (await read($, off)).includes(name)
      await update($, note, () => `${name} ${nowOff ? 'switched off' : 'switched on'}; reloading mods…`)
      try {
        await $.command.run({ command: 'reload-plugins' })
        await update($, note, () => `${name} ${nowOff ? 'is off' : 'is on'} for this chat.`)
      } catch {
        await update($, note, () => `${name} ${nowOff ? 'goes off' : 'comes back'} at the next reload (/reload-plugins).`)
      }
    }

    return (
      <Box flexDirection="column">
        <Text dimColor>
          {names.length} mods · {offList.length} off · {hideList.length} bands hidden
        </Text>
        {msg !== '' && <Text color="claude">{msg}</Text>}
        {names.length === 0 && <Text dimColor>No other mods seen yet. Run /reload-plugins once.</Text>}
        {names.map(name => {
          const info = all[name]
          const isOff = offList.includes(name)
          const isHidden = hideList.includes(name)
          const source = info ? info.provenance.replace(/^[^@]*@/, '@') : ''
          return (
            <Box key={`m-${name}`} flexDirection="column" paddingTop={1}>
              <Text>
                <Text color={isOff ? 'error' : 'success'}>{isOff ? '○' : '●'}</Text>
                <Text bold dimColor={isOff}> {name}</Text>
                <Text dimColor>
                  {info?.version ? ` ${info.version}` : ''} {source}
                </Text>
              </Text>
              <Box flexDirection="row" gap={1}>
                <Button
                  key={`onoff-${name}`}
                  label={isOff ? 'Turn on' : 'Turn off'}
                  onPress={() => setOff(name)}
                />
                <Button
                  key={`hide-${name}`}
                  label={isHidden ? 'Show band' : 'Hide band'}
                  onPress={() => update($, hidden, l => toggle(l, name))}
                />
              </Box>
            </Box>
          )
        })}
      </Box>
    )
  })
}
