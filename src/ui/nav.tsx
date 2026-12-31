/**
 * 关卡外壳的导航上下文。
 *
 * App 在外层提供当前关卡的主页 / 下一关出口，Recap 直接读它，
 * 这样 29 个关卡组件不需要逐个透传回调。
 */

import { createContext, useContext } from 'react'

export interface LevelNav {
  readonly home: () => void
  readonly next: (() => void) | null
  readonly nextLabel: string | null
}

export const LevelNavContext = createContext<LevelNav | null>(null)

export function useLevelNav(): LevelNav | null {
  return useContext(LevelNavContext)
}
