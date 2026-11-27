import { expect, test } from 'claude-code/testing'

const BAND = {
  plugin: 'helper-desk',
  component: 'AbovePrompt',
  props: { hasSurvey: false, isCollapsed: false, isWorking: true, maxRows: 20 },
} as any

test('the plan band follows update_plan and advance', async ($, on) => {
  on('tool.call', () => ({ result: {} }))

  await $.tool.call({
    tool: 'mcp__ccd_turn__update_plan',
    items: [
      { content: 'Read files', status: 'in_progress' },
      { content: 'Write mod', status: 'pending' },
    ],
  } as any)
  await $.tool.call({ tool: 'mcp__ccd_turn__update_plan', advance: true } as any)

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...BAND, surface })
    expect((await ui.find({ type: 'Text', text: /plan/ }))?.text).toContain('plan 1/2')
    expect((await ui.find({ type: 'Text', text: /Write mod/ }))?.text).toContain('Write mod')
    expect((await ui.find({ type: 'Text', text: /Read files/ }))?.text).toContain('✓')
    await ui.unmount()
  }
})

test('TodoWrite replaces the list', async ($, on) => {
  on('tool.call', () => ({ result: {} }))
  await $.tool.call({
    tool: 'TodoWrite',
    todos: [{ content: 'Build', status: 'in_progress', activeForm: 'Building' }],
  } as any)
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect((await ui.find({ type: 'Text', text: /Building/ }))?.text).toContain('Building')
  await ui.unmount()
})
