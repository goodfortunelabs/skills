import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import type { ModelSeen } from '../types'

const seen = atom({ plugin: 'model-band', key: 'seen' } as const, null)

type Look = { dot: string; color: string; label: string; note: string }

function lookFor(s: ModelSeen): Look {
  const m = s.model.toLowerCase()
  const effort = s.effort ?? 'default'
  const level = effort.charAt(0).toUpperCase() + effort.slice(1)

  if (m.includes('fable')) {
    return { dot: '●', color: '#a855f7', label: `Fable 5.2 · ${level}`, note: 'script mode: switch back to Opus 5.5 Medium after the script' }
  }
  if (m.includes('opus-5-5') || m.includes('opus 5.5')) {
    if (effort === 'medium') {
      return { dot: '●', color: '#22c55e', label: 'Opus 5.5 · Medium', note: 'default' }
    }
    if (effort === 'high' || effort === 'xhigh' || effort === 'max') {
      return { dot: '●', color: '#f97316', label: `Opus 5.5 · ${level}`, note: 'script mode: switch back to Medium after the script' }
    }
  }
  return { dot: '●', color: '#ef4444', label: `${s.model} · ${level}`, note: 'not the default: check the model picker' }
}

export const register: Register = on => {
  on('turn.step', async function* ($, e, next) {
    if (e.agentId === undefined) {
      const effort = typeof e.effort === 'string' ? e.effort : e.effort === undefined ? null : 'custom'
      const prev = await read($, seen)
      if (prev === null || prev.model !== e.model || prev.effort !== effort) {
        await update($, seen, () => ({ model: e.model, effort }))
      }
    }
    return yield* next(e)
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) {
      return next(e)
    }
    const s = await read($, seen)
    const { Box, Text } = $.ui.resolve(e)

    if (s === null) {
      return (
        <Box>
          <Text dimColor>● Model shows after your first message</Text>
        </Box>
      )
    }

    const look = lookFor(s)
    return (
      <Box>
        <Text color={look.color} bold>
          {look.dot} {look.label}
        </Text>
        <Text dimColor> {look.note}</Text>
      </Box>
    )
  })
}
