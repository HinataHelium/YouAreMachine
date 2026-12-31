/**
 * 网络域 · 事件循环参考实现。
 *
 * 规则就是浏览器的那三条：
 *   1. 同步代码先跑完
 *   2. 然后把微任务队列清空 —— 清空过程中新排进来的微任务也要在这一轮跑掉（FIFO）
 *   3. 队列空了才取计时器：delay 小的先跑；同 delay 按注册顺序；回调里排进来的微任务
 *      要在下一个计时器之前清空
 */

export interface LoopTask {
  readonly id: string
  readonly kind: 'micro' | 'timer'
  /** 只对 timer 有意义，单位 ms */
  readonly delay?: number
  /** 这个回调执行时新排进来的任务 */
  readonly enqueues?: readonly LoopTask[]
}

export interface LoopScript {
  /** 同步代码按书写顺序打印的标签 */
  readonly sync: readonly string[]
  /** 顶层注册的微任务 / 计时器（按注册顺序） */
  readonly initial: readonly LoopTask[]
}

interface PendingTimer {
  readonly task: LoopTask
  readonly seq: number
}

function collectIds(script: LoopScript): string[] {
  const ids: string[] = [...script.sync]
  const walk = (task: LoopTask) => {
    ids.push(task.id)
    for (const child of task.enqueues ?? []) walk(child)
  }
  for (const task of script.initial) walk(task)
  return ids
}

export function loopLabelCount(script: LoopScript): number {
  return collectIds(script).length
}

export function loopLabels(script: LoopScript): readonly string[] {
  return collectIds(script)
}

export interface EventLoopTrace {
  /** 输出顺序 */
  readonly order: readonly string[]
  /** 每输出一个标签后，队列里剩下的微任务与计时器（供教学/调试） */
  readonly snapshots: readonly {
    readonly micro: readonly string[]
    readonly timers: readonly string[]
  }[]
}

/** 参考事件循环：输入脚本，输出日志顺序与每步后的队列快照 */
export function runEventLoop(script: LoopScript): EventLoopTrace {
  const order: string[] = [...script.sync]
  const micro: LoopTask[] = []
  const timers: PendingTimer[] = []
  let seq = 0
  const enqueue = (task: LoopTask) => {
    if (task.kind === 'micro') micro.push(task)
    else timers.push({ task, seq: seq++ })
  }
  for (const task of script.initial) enqueue(task)

  const snapshots: { micro: string[]; timers: string[] }[] = []
  const snap = () =>
    snapshots.push({
      micro: micro.map((task) => task.id),
      timers: [...timers]
        .sort((a, b) => (a.task.delay as number) - (b.task.delay as number) || a.seq - b.seq)
        .map((entry) => entry.task.id),
    })

  while (micro.length > 0 || timers.length > 0) {
    while (micro.length > 0) {
      const task = micro.shift() as LoopTask
      order.push(task.id)
      for (const child of task.enqueues ?? []) enqueue(child)
      snap()
    }
    if (timers.length === 0) break
    timers.sort((a, b) => (a.task.delay as number) - (b.task.delay as number) || a.seq - b.seq)
    const next = timers.shift() as PendingTimer
    order.push(next.task.id)
    for (const child of next.task.enqueues ?? []) enqueue(child)
    snap()
  }
  return { order, snapshots }
}

export function runEventLoopOrder(script: LoopScript): readonly string[] {
  return runEventLoop(script).order
}

/** 按标签在脚本里找到任务定义（用于展开 enqueues） */
export function findLoopTask(script: LoopScript, id: string): LoopTask | null {
  const walk = (task: LoopTask): LoopTask | null => {
    if (task.id === id) return task
    for (const child of task.enqueues ?? []) {
      const found = walk(child)
      if (found) return found
    }
    return null
  }
  for (const task of script.initial) {
    const found = walk(task)
    if (found) return found
  }
  return null
}
