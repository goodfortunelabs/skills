import { expect, test } from 'claude-code/testing'

const PANE = {
  plugin: 'switchboard',
  component: 'Pane',
  requestId: 'switchboard',
  props: { title: 'Switchboard', isFocused: false, bodyColumns: 50, placement: 'dock', scroll: { offset: 0, bodyRows: 30 }, view: {} },
} as any

test('the pane draws on every surface with no mods seen', async ($) => {
  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect((await ui.find({ type: 'Text', text: /0 mods/ }))?.text).toContain('0 off')
    await ui.unmount()
  }
})

test('/mods opens the pane', async ($, on) => {
  let opened = ''
  on('ui.open', (_, e: any) => ((opened = e.id), { value: { isPlaced: true } }) as any)
  const r = (await $.command.run({ command: 'mods' })) as any
  expect(opened).toBe('switchboard')
  expect(r.text).toContain('Switchboard')
})
