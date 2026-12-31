/**
 * N3 · 事件循环 —— 你是一台 JS 引擎的调度器。
 *
 * 规则只有三条：
 *   1. 同步代码先跑完（按书写顺序）
 *   2. 微任务队列必须清空：FIFO，清空过程中新排进来的微任务也要在这一轮跑掉
 *   3. 微任务空了才取计时器：delay 小的先跑，同 delay 按注册顺序；
 *      回调里排进来的微任务要在下一个计时器之前清空
 *
 * 玩家按真实顺序逐个写出下一个要输出的 log 标签；种子决定脚本变体。
 */

import type { AssistConfig, Machine } from '../../core/machine'
import { Rng } from '../../core/prng'
import {
  findLoopTask,
  type LoopScript,
  type LoopTask,
  loopLabelCount,
  runEventLoopOrder,
} from '../../domains/net'
import type { LabMeta, LabState, LabView, LedgerRow, RuleRow } from '../lab/common'
import { fail, ok, referenceOf } from '../lab/common'

export interface N3Timer {
  readonly id: string
  readonly delay: number
  readonly seq: number
}

export interface N3State extends LabState {
  readonly script: LoopScript
  readonly syncDone: number
  readonly micro: readonly string[]
  readonly timers: readonly N3Timer[]
  readonly nextSeq: number
  readonly output: readonly string[]
}

export type N3Op = { readonly kind: 'log'; readonly label: string }

/** 四个手写的脚本变体；种子决定用哪一个 */
export const N3_SCRIPTS: readonly LoopScript[] = [
  {
    // A F | 微任务 C H（C 排进计时器 E）| 计时器 B(0)→D 微任务，E(0)，G(5)
    sync: ['A', 'F'],
    initial: [
      { id: 'B', kind: 'timer', delay: 0, enqueues: [{ id: 'D', kind: 'micro' }] },
      { id: 'C', kind: 'micro', enqueues: [{ id: 'E', kind: 'timer', delay: 0 }] },
      { id: 'G', kind: 'timer', delay: 5 },
      { id: 'H', kind: 'micro' },
    ],
  },
  {
    // A B | 微任务 E(→F 微任务 + G 计时器 0) H | 计时器 C(10) D(0) I(0)
    sync: ['A', 'B'],
    initial: [
      { id: 'C', kind: 'timer', delay: 10 },
      { id: 'D', kind: 'timer', delay: 0 },
      {
        id: 'E',
        kind: 'micro',
        enqueues: [
          { id: 'F', kind: 'micro' },
          { id: 'G', kind: 'timer', delay: 0 },
        ],
      },
      { id: 'H', kind: 'micro' },
      { id: 'I', kind: 'timer', delay: 0 },
    ],
  },
  {
    // A | 微任务 D(→E 计时器 0) G | 计时器 B(5) C(0)→F 微任务
    sync: ['A'],
    initial: [
      { id: 'B', kind: 'timer', delay: 5 },
      { id: 'C', kind: 'timer', delay: 0, enqueues: [{ id: 'F', kind: 'micro' }] },
      { id: 'D', kind: 'micro', enqueues: [{ id: 'E', kind: 'timer', delay: 0 }] },
      { id: 'G', kind: 'micro' },
    ],
  },
  {
    // A B | 微任务 D(→E) F(→G) H | 计时器 C(0) I(0)
    sync: ['A', 'B'],
    initial: [
      { id: 'C', kind: 'timer', delay: 0 },
      { id: 'D', kind: 'micro', enqueues: [{ id: 'E', kind: 'micro' }] },
      { id: 'F', kind: 'micro', enqueues: [{ id: 'G', kind: 'micro' }] },
      { id: 'H', kind: 'micro' },
      { id: 'I', kind: 'timer', delay: 0 },
    ],
  },
]

export type N3Source = 'sync' | 'micro' | 'timers' | 'idle'

/** 当前该从哪个队列取下一个 log */
export function n3Source(state: N3State): N3Source {
  if (state.syncDone < state.script.sync.length) return 'sync'
  if (state.micro.length > 0) return 'micro'
  if (state.timers.length > 0) return 'timers'
  return 'idle'
}

export function n3NextTimer(timers: readonly N3Timer[]): N3Timer | null {
  if (timers.length === 0) return null
  let best = timers[0] as N3Timer
  for (const timer of timers.slice(1)) {
    if (timer.delay < best.delay || (timer.delay === best.delay && timer.seq < best.seq))
      best = timer
  }
  return best
}

/** 当前应输出的标签；全部跑完时为 null */
export function n3ExpectedLabel(state: N3State): string | null {
  const source = n3Source(state)
  if (source === 'sync') return state.script.sync[state.syncDone] ?? null
  if (source === 'micro') return state.micro[0] ?? null
  if (source === 'timers') return n3NextTimer(state.timers)?.id ?? null
  return null
}

/** 参考实现给出的完整输出顺序 */
export function n3ReferenceOrder(state: N3State): readonly string[] {
  return runEventLoopOrder(state.script)
}

function enqueueChildren(
  task: LoopTask | null,
  micro: string[],
  timers: N3Timer[],
  nextSeq: number,
): { micro: string[]; timers: N3Timer[]; nextSeq: number } {
  let seq = nextSeq
  for (const child of task?.enqueues ?? []) {
    if (child.kind === 'micro') micro.push(child.id)
    else {
      timers.push({ id: child.id, delay: child.delay ?? 0, seq })
      seq += 1
    }
  }
  return { micro, timers, nextSeq: seq }
}

function makeState(seed: string): N3State {
  const rng = new Rng(`n3:${seed}`)
  const script = N3_SCRIPTS[rng.nextInt(N3_SCRIPTS.length)] as LoopScript
  const micro: string[] = []
  const timers: N3Timer[] = []
  let nextSeq = 0
  for (const task of script.initial) {
    if (task.kind === 'micro') micro.push(task.id)
    else {
      timers.push({ id: task.id, delay: task.delay ?? 0, seq: nextSeq })
      nextSeq += 1
    }
  }
  return {
    phase: 0,
    mistakes: 0,
    finished: false,
    delegated: 0,
    script,
    syncDone: 0,
    micro,
    timers,
    nextSeq,
    output: [],
  }
}

export const n3EventLoop: Machine<N3State, N3Op, void> = {
  id: 'net.eventloop',

  init(seed: string, _assist: AssistConfig): N3State {
    return makeState(seed)
  },

  legal(state) {
    if (state.finished) return []
    return [{ kind: 'log' }]
  },

  expected(state) {
    if (state.finished) return null
    const label = n3ExpectedLabel(state)
    return label === null ? null : { kind: 'log', label }
  },

  step(state, op) {
    if (state.finished) return fail(state, '脚本已经跑完了')
    if (op.kind !== 'log') return fail(state, '现在写出下一个要输出的标签')

    const source = n3Source(state)
    const expected = n3ExpectedLabel(state)
    if (expected === null) return fail(state, '没有可执行的任务了')
    if (op.label.toUpperCase() !== expected) {
      return fail(
        state,
        source === 'sync'
          ? '同步代码还没跑完：先按书写顺序把剩下的同步 log 输出。'
          : source === 'micro'
            ? '同步代码跑完了，现在要把微任务队列清空（FIFO，包括刚排进来的）—— 取队首那个。'
            : '微任务清空后才轮到计时器：delay 小的先跑；同 delay 按注册顺序。',
      )
    }

    const output = [...state.output, expected]
    if (source === 'sync') {
      return ok({
        ...state,
        syncDone: state.syncDone + 1,
        output,
        finished: output.length >= loopLabelCount(state.script),
      })
    }

    if (source === 'micro') {
      const micro = [...state.micro]
      micro.shift()
      const task = findLoopTask(state.script, expected)
      const queues = enqueueChildren(task, micro, [...state.timers], state.nextSeq)
      return ok({
        ...state,
        micro: queues.micro,
        timers: queues.timers,
        nextSeq: queues.nextSeq,
        output,
        finished: output.length >= loopLabelCount(state.script),
      })
    }

    const picked = n3NextTimer(state.timers)
    if (!picked) return fail(state, '计时器队列是空的')
    const timers = state.timers.filter((timer) => timer !== picked)
    const task = findLoopTask(state.script, picked.id)
    const queues = enqueueChildren(task, [...state.micro], timers, state.nextSeq)
    return ok({
      ...state,
      micro: queues.micro,
      timers: queues.timers,
      nextSeq: queues.nextSeq,
      output,
      finished: output.length >= loopLabelCount(state.script),
    })
  },

  status(state) {
    return state.finished ? 'solved' : 'running'
  },

  view(state) {
    return describeN3(state)
  },

  reference(state) {
    return referenceOf(n3EventLoop, state)
  },
}

export function describeN3(state: N3State): LabView {
  const source = n3Source(state)
  const total = loopLabelCount(state.script)
  const rule: RuleRow[] = [
    {
      label: '当前状态',
      value:
        source === 'sync'
          ? '同步代码正在执行'
          : source === 'micro'
            ? `微任务队列非空（${state.micro.length} 个）`
            : source === 'timers'
              ? `微任务队列已空，等待计时器（${state.timers.length} 个）`
              : '所有队列已空',
    },
    {
      label: '本步输入',
      value: '手写下一个要输出的 log 标签（一个字母）',
    },
    {
      label: '输出',
      value: '一个标签，追加到输出序列',
    },
    {
      label: '状态怎么变',
      value:
        '同步按书写顺序；微任务 FIFO 且要清空；计时器按 delay 升序、同 delay 按注册序；回调排进的微任务先于下一个计时器',
    },
  ]
  const sortedTimers = [...state.timers].sort((a, b) => a.delay - b.delay || a.seq - b.seq)
  const ledger: LedgerRow[] = [
    { label: '已输出', value: state.output.length === 0 ? '—' : state.output.join(' ') },
    {
      label: '微任务队列（队首在左）',
      value: state.micro.length === 0 ? '空' : state.micro.join(' → '),
    },
    {
      label: '计时器（按 delay / 注册序）',
      value:
        sortedTimers.length === 0
          ? '空'
          : sortedTimers.map((timer) => `${timer.id}(${timer.delay}ms)`).join(' → '),
    },
    { label: '进度', value: `${state.output.length} / ${total}` },
  ]
  return {
    phase: 0,
    phases: [{ title: '事件循环', detail: '同步 → 微任务清空 → 计时器' }],
    rule,
    ledger,
    progress: { done: state.output.length, total },
    completed: state.finished,
    delegated: state.delegated,
  }
}

export const N3_META: LabMeta = {
  id: 'n3',
  code: 'N3',
  title: '事件循环',
  role: '你是一台 JS 引擎的调度器',
  intro:
    '同步代码 → 清空微任务（FIFO，含新排入的）→ 取 delay 最小、同 delay 先注册的计时器。逐个写出下一个要输出的 log 标签。',
  minutes: 12,
  series: '网络世界',
}
