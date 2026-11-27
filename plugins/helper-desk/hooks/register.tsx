import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import type { Todo, TodoStatus } from '../types'

// Helper Desk: Claude's to-do list in a band above the prompt (the step in
// progress flashes) and a pane with a live card for each subagent.

const PANE = 'helper-desk'
const PLAN_TOOL = 'mcp__ccd_turn__update_plan'
const WRAP_TOOL = 'mcp__ccd_turn__wrap_up'
const TICK_MS = 700
const MAX_BAND_ITEMS = 7
const MAX_CARDS = 12

const todos = atom({ plugin: 'helper-desk', key: 'todos' } as const, [], { shape: 'todos-1' })
const blink = atom({ plugin: 'helper-desk', key: 'blink' } as const, false)
const ends = atom({ plugin: 'helper-desk', key: 'ends' } as const, {}, { shape: 'ends-1' })

type Args = Record<string, unknown>

const isStatus = (s: unknown): s is TodoStatus =>
  s === 'pending' || s === 'in_progress' || s === 'completed'

// The desktop app's plan tool: { items } | { advance } | { done, start }.
function applyPlan(list: Todo[], a: Args): Todo[] {
  if (Array.isArray(a.items)) {
    return a.items.map((it, i) => {
      const item = (it ?? {}) as Args
      return {
        id: `p${i}`,
        text: String(item.content ?? ''),
        status: isStatus(item.status) ? item.status : 'pending',
      }
    })
  }
  let next = list.map(t => ({ ...t }))
  if (a.advance === true) {
    const cur = next.findIndex(t => t.status === 'in_progress')
    const c = next[cur]; if (c) c.status = 'completed'
    const nxt = next.findIndex(t => t.status === 'pending')
    const n = next[nxt]; if (n) n.status = 'in_progress'
  }
  if (Array.isArray(a.done)) {
    for (const n of a.done) {
      const t = next[Number(n) - 1]
      if (t) t.status = 'completed'
    }
  }
  if (typeof a.start === 'number') {
    const t = next[a.start - 1]
    if (t) t.status = 'in_progress'
  }
  return next
}

function fmt(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  const m = Math.floor(s / 60)
  return m >= 60
    ? `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}m`
    : `${m}:${String(s % 60).padStart(2, '0')}`
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'helper-desk',
      description: 'Open the Helper Desk pane (live subagent cards)',
    })
    void $.ui.open({ id: PANE, title: 'Helper Desk' })

    // One tick drives the flash and the elapsed timers; it only redraws
    // while something is in progress.
    $.clock.every(TICK_MS, () => {
      void (async () => {
        const list = await read($, todos)
        const agents = await $.agent.list()
        const busy =
          list.some(t => t.status === 'in_progress') ||
          agents.some(a => a.taskStatus === 'running' || a.taskStatus === 'pending')
        if (busy) await update($, blink, b => !b)
      })().catch(() => {})
    })

    return next(e)
  })

  on('command.run', { command: 'helper-desk' }, async $ => {
    await $.ui.open({ id: PANE, title: 'Helper Desk' })
    return { text: 'Helper Desk pane opened.' }
  })

  // A new prompt after a finished list clears the band.
  on('prompt.submit', async ($, e, next) => {
    await update($, todos, list =>
      list.length > 0 && list.every(t => t.status === 'completed') ? [] : list,
    )
    return next(e)
  })

  on('tool.call', async ($, e, next) => {
    const a = e as unknown as Args
    const tool = String(a.tool)

    if (tool === 'TodoWrite' && Array.isArray(a.todos)) {
      const list: Todo[] = a.todos.map((it, i) => {
        const t = (it ?? {}) as Args
        return {
          id: `t${i}`,
          text: String(t.status === 'in_progress' && t.activeForm ? t.activeForm : t.content ?? ''),
          status: isStatus(t.status) ? t.status : 'pending',
        }
      })
      await update($, todos, () => list)
      return next(e)
    }

    if (tool === PLAN_TOOL) {
      await update($, todos, list => applyPlan(list, a))
      return next(e)
    }

    if (tool === WRAP_TOOL) {
      await update($, todos, list => list.map(t => ({ ...t, status: 'completed' as const })))
      return next(e)
    }

    if (tool === 'TaskCreate') {
      const ran = await next(e)
      const res = (ran as Args).result as { task?: { id?: string; subject?: string } } | undefined
      const id = res?.task?.id
      if (id) {
        await update($, todos, (list): Todo[] => [
          ...list,
          { id, text: String(res?.task?.subject ?? a.subject ?? ''), status: 'pending' },
        ])
      }
      return ran
    }

    if (tool === 'TaskUpdate') {
      const ran = await next(e)
      const id = String(a.taskId ?? '')
      await update($, todos, list =>
        a.status === 'deleted'
          ? list.filter(t => t.id !== id)
          : list.map(t =>
              t.id === id
                ? {
                    ...t,
                    text: typeof a.subject === 'string' ? a.subject : t.text,
                    status: isStatus(a.status) ? a.status : t.status,
                  }
                : t,
            ),
      )
      return ran
    }

    return next(e)
  })

  // Remember when each subagent finished, for its card's elapsed time.
  on('agent.report', async ($, e, next) => {
    const now = await $.clock.now()
    await update($, ends, m => ({ ...m, [e.agentId]: m[e.agentId] ?? now }))
    return next(e)
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const list = await read($, todos)
    if (e.props.hasSurvey || list.length === 0) return next(e)

    const lit = await read($, blink)
    const { Box, Text } = $.ui.resolve(e)
    const done = list.filter(t => t.status === 'completed').length
    const cur = Math.max(0, list.findIndex(t => t.status === 'in_progress'))
    const start = Math.max(0, Math.min(cur - 2, list.length - MAX_BAND_ITEMS))
    const shown = list.slice(start, start + MAX_BAND_ITEMS)
    // Other mods' bands (e.g. Cache Warmer) draw below the plan, not instead of it.
    const rest = await next(e)

    return (
      <Box flexDirection="column">
        <Text dimColor>
          Helper Desk · plan {done}/{list.length}
          {start > 0 ? `  (+${start} above)` : ''}
        </Text>
        {shown.map(t =>
          t.status === 'completed' ? (
            <Text key={t.id} dimColor strikethrough>
              ✓ {t.text}
            </Text>
          ) : t.status === 'in_progress' ? (
            <Text key={t.id} bold color="claude">
              {lit ? "▶" : "▷"} {t.text}
            </Text>
          ) : (
            <Text key={t.id}>○ {t.text}</Text>
          ),
        )}
        {start + MAX_BAND_ITEMS < list.length && (
          <Text dimColor>  +{list.length - start - MAX_BAND_ITEMS} more</Text>
        )}
        {rest}
      </Box>
    )
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text } = $.ui.resolve(e)
    const [agents, now, lit, ended] = await Promise.all([
      $.agent.list(),
      $.clock.now(),
      read($, blink),
      read($, ends),
    ])
    const cards = agents
      .filter(a => a.kind === 'local_agent')
      .sort((x, y) => y.startTime - x.startTime)
      .slice(0, MAX_CARDS)
    const running = cards.filter(a => a.taskStatus === 'running' || a.taskStatus === 'pending').length

    return (
      <Box flexDirection="column">
        <Text dimColor>
          {running} running · {cards.length - running} finished
        </Text>
        {cards.length === 0 && <Text dimColor>No subagents yet.</Text>}
        {cards.map(a => {
          const live = a.taskStatus === 'running' || a.taskStatus === 'pending'
          const failed = a.taskStatus === 'failed' || a.taskStatus === 'killed'
          const end = live ? now : ended[a.id] ?? now
          const badge = live
            ? lit ? "● running" : "○ running"
            : failed ? `✗ ${a.taskStatus}` : '✓ done'
          const color = live ? 'warning' : failed ? 'error' : 'success'
          const label = a.label && a.label !== a.description ? a.label.split('\n')[0] : ''
          return (
            <Box
              key={a.id}
              flexDirection="column"
              borderStyle="round"
              borderColor={live ? 'warning' : 'subtle'}
              paddingX={1}
            >
              <Text bold wrap="truncate-end">
                {a.description || a.type}
              </Text>
              <Text>
                <Text color={color}>{badge}</Text>
                <Text dimColor>
                  {'  '}
                  {fmt(end - a.startTime)} · {a.type}
                  {a.model ? ` · ${a.model}` : ''}
                </Text>
              </Text>
              {live && label !== '' && (
                <Text dimColor wrap="truncate-end">
                  {label}
                </Text>
              )}
            </Box>
          )
        })}
      </Box>
    )
  })
}
