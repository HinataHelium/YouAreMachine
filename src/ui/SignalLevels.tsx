import { SIGNAL_LEVELS } from '../chapters/signal-levels'
import { StepLevel } from './StepLevel'

function level(index: number) {
  const meta = SIGNAL_LEVELS[index]
  if (!meta) throw new Error('关卡不存在')
  return meta
}

export function S0Level({ onExit }: { onExit: () => void }) {
  const meta = level(0)
  return <StepLevel meta={{ ...meta, eyebrow: 'SIGNAL' }} onExit={onExit} />
}

export function S1Level({ onExit }: { onExit: () => void }) {
  const meta = level(1)
  return <StepLevel meta={{ ...meta, eyebrow: 'SIGNAL' }} onExit={onExit} />
}

export function S2Level({ onExit }: { onExit: () => void }) {
  const meta = level(2)
  return <StepLevel meta={{ ...meta, eyebrow: 'SIGNAL' }} onExit={onExit} />
}

export function S3Level({ onExit }: { onExit: () => void }) {
  const meta = level(3)
  return <StepLevel meta={{ ...meta, eyebrow: 'SIGNAL' }} onExit={onExit} />
}

export function S4Level({ onExit }: { onExit: () => void }) {
  const meta = level(4)
  return <StepLevel meta={{ ...meta, eyebrow: 'SIGNAL' }} onExit={onExit} />
}

export function S6Level({ onExit }: { onExit: () => void }) {
  const meta = level(5)
  return <StepLevel meta={{ ...meta, eyebrow: 'SIGNAL' }} onExit={onExit} />
}
