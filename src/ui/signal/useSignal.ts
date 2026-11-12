/**
 * 信号关卡的状态驱动：机器 + 撤销/重做 + 错误提示。
 *
 * 核仍然是纯函数；这里只负责把 step 的结果存进 React 状态。
 * 失败的一步也保留（错误次数要算进去），但不进撤销栈 ——
 * 撤销应该回到"上一次成功"，而不是回到一次失误之前。
 */

import { useState } from 'react'
import type { SignalState, SignalView } from '../../chapters/signal/common'
import { ASSIST_GUIDED, type Machine, type Op } from '../../core/machine'
import { randomSeed } from '../shared'

export interface SignalDriver<S, O> {
  readonly state: S
  readonly view: SignalView
  readonly error: string | null
  readonly seed: string
  readonly steps: number
  readonly canUndo: boolean
  readonly canRedo: boolean
  readonly run: (op: O) => boolean
  readonly undo: () => void
  readonly redo: () => void
  readonly restart: () => void
  readonly newSeed: () => void
}

export function useSignalLevel<S extends SignalState, O extends Op>(
  machine: Machine<S, O, void>,
  initialSeed: string,
  describe: (state: S) => SignalView,
): SignalDriver<S, O> {
  const [seed, setSeed] = useState(initialSeed)
  const [state, setState] = useState<S>(() => machine.init(initialSeed, ASSIST_GUIDED))
  const [past, setPast] = useState<readonly S[]>([])
  const [future, setFuture] = useState<readonly S[]>([])
  const [steps, setSteps] = useState(0)
  const [error, setError] = useState<string | null>(null)

  function run(op: O): boolean {
    const result = machine.step(state, op)
    if (!result.ok) {
      setState(result.state)
      setError(result.misstep.message)
      return false
    }
    setPast((history) => [...history, state])
    setFuture([])
    setState(result.state)
    setSteps((count) => count + 1)
    setError(null)
    return true
  }

  function undo() {
    const previous = past[past.length - 1]
    if (previous === undefined) return
    setPast(past.slice(0, -1))
    setFuture([state, ...future])
    setState(previous)
    setError(null)
  }

  function redo() {
    const next = future[0]
    if (next === undefined) return
    setFuture(future.slice(1))
    setPast([...past, state])
    setState(next)
    setError(null)
  }

  function restart(withSeed = seed) {
    setSeed(withSeed)
    setState(machine.init(withSeed, ASSIST_GUIDED))
    setPast([])
    setFuture([])
    setSteps(0)
    setError(null)
  }

  function newSeed() {
    restart(randomSeed())
  }

  return {
    state,
    view: describe(state),
    error,
    seed,
    steps,
    canUndo: past.length > 0,
    canRedo: future.length > 0,
    run,
    undo,
    redo,
    restart: () => restart(seed),
    newSeed,
  }
}
