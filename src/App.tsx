import { useState } from 'react'
import { LEVELS } from './chapters/registry'
import { A0Level } from './ui/A0Level'
import { A1Level } from './ui/A1Level'
import { A2Level } from './ui/A2Level'
import { A3Level } from './ui/A3Level'
import { A4Level } from './ui/A4Level'
import { A5Level } from './ui/A5Level'
import { A6Level } from './ui/A6Level'
import { A7Level } from './ui/A7Level'
import { A8Level } from './ui/A8Level'
import { A9Level } from './ui/A9Level'
import {
  B0Level,
  B1Level,
  B2Level,
  R0Level,
  R1Level,
  R2Level,
  T0Level,
  T1Level,
  T2Level,
  T3Level,
} from './ui/AiLevels'
import { E0Level, E1Level, E2Level, E3Level, E4Level, E5Level, E6Level } from './ui/EccLevels'
import { Home } from './ui/Home'
import {
  C0Level,
  C1Level,
  C2Level,
  C3Level,
  C4Level,
  P0Level,
  P1Level,
  P2Level,
  P3Level,
  P4Level,
} from './ui/LabLevels'
import { L0Level, L1Level, L2Level, L3Level } from './ui/LangLevels'
import { N0Level, N1Level, N2Level, N3Level, N4Level } from './ui/NetLevels'
import { type LevelNav, LevelNavContext } from './ui/nav'
import {
  M0Level,
  M1Level,
  M2Level,
  M3Level,
  M4Level,
  M5Level,
  M6Level,
  M7Level,
} from './ui/RecLevels'
import {
  S0Level,
  S1Level,
  S2Level,
  S3Level,
  S4Level,
  S5Level,
  S6Level,
  S7Level,
  S8Level,
} from './ui/SignalLevels'
import { V0Level, V1Level, V2Level, V3Level, V4Level } from './ui/SpeechLevels'
import { K0Level, K1Level, K2Level, K3Level } from './ui/SysLevels'

type Screen =
  | 'home'
  | 'a0'
  | 'a1'
  | 'a2'
  | 'a3'
  | 'a4'
  | 'a5'
  | 'a6'
  | 'a7'
  | 'a8'
  | 'a9'
  | 'c0'
  | 'c1'
  | 'c2'
  | 'c3'
  | 'c4'
  | 'p0'
  | 'p1'
  | 'p2'
  | 'p3'
  | 'p4'
  | 's0'
  | 's1'
  | 's2'
  | 's3'
  | 's4'
  | 's5'
  | 's6'
  | 's7'
  | 's8'
  | 'v0'
  | 'v1'
  | 'v2'
  | 'v3'
  | 'v4'
  | 'n0'
  | 'n1'
  | 'n2'
  | 'n3'
  | 'n4'
  | 'k0'
  | 'k1'
  | 'k2'
  | 'k3'
  | 'l0'
  | 'l1'
  | 'l2'
  | 'l3'
  | 'm0'
  | 'm1'
  | 'm2'
  | 'm3'
  | 'm4'
  | 'm5'
  | 'm6'
  | 'm7'
  | 't0'
  | 't1'
  | 't2'
  | 't3'
  | 'b0'
  | 'b1'
  | 'b2'
  | 'r0'
  | 'r1'
  | 'r2'
  | 'e0'
  | 'e1'
  | 'e2'
  | 'e3'
  | 'e4'
  | 'e5'
  | 'e6'

const LEVEL_SCREENS = [
  'a0',
  'a1',
  'a2',
  'a3',
  'a4',
  'a5',
  'a6',
  'a7',
  'a8',
  'a9',
  'c0',
  'c1',
  'c2',
  'c3',
  'c4',
  'p0',
  'p1',
  'p2',
  'p3',
  'p4',
  's0',
  's1',
  's2',
  's3',
  's4',
  's5',
  's6',
  's7',
  's8',
  'v0',
  'v1',
  'v2',
  'v3',
  'v4',
  'n0',
  'n1',
  'n2',
  'n3',
  'n4',
  'k0',
  'k1',
  'k2',
  'k3',
  'l0',
  'l1',
  'l2',
  'l3',
  'm0',
  'm1',
  'm2',
  'm3',
  'm4',
  'm5',
  'm6',
  'm7',
  't0',
  't1',
  't2',
  't3',
  'b0',
  'b1',
  'b2',
  'r0',
  'r1',
  'r2',
  'e0',
  'e1',
  'e2',
  'e3',
  'e4',
  'e5',
  'e6',
] as const

export function nextScreenOf(screen: Screen): { screen: Screen; label: string } | null {
  const index = (LEVEL_SCREENS as readonly Screen[]).indexOf(screen)
  if (index < 0 || index + 1 >= LEVEL_SCREENS.length) return null
  const next = LEVEL_SCREENS[index + 1] as Screen
  const entry = LEVELS.find((level) => level.id === next)
  return { screen: next, label: entry ? `${entry.code} ${entry.title}` : next.toUpperCase() }
}

export default function App() {
  const [screen, setScreen] = useState<Screen>('home')

  function open(id: string) {
    const matched = LEVEL_SCREENS.find((entry) => entry === id)
    if (matched) setScreen(matched)
  }

  const next = screen === 'home' ? null : nextScreenOf(screen)
  const nav: LevelNav = {
    home: () => setScreen('home'),
    next: next ? () => setScreen(next.screen) : null,
    nextLabel: next?.label ?? null,
  }

  return (
    <LevelNavContext.Provider value={nav}>
      <main className="shell">
        {screen === 'home' ? <Home onOpen={open} /> : null}
        {screen === 'a0' ? <A0Level onExit={() => setScreen('home')} /> : null}
        {screen === 'a1' ? <A1Level onExit={() => setScreen('home')} /> : null}
        {screen === 'a2' ? <A2Level onExit={() => setScreen('home')} /> : null}
        {screen === 'a3' ? <A3Level onExit={() => setScreen('home')} /> : null}
        {screen === 'a4' ? <A4Level onExit={() => setScreen('home')} /> : null}
        {screen === 'a5' ? <A5Level onExit={() => setScreen('home')} /> : null}
        {screen === 'a6' ? <A6Level onExit={() => setScreen('home')} /> : null}
        {screen === 'a7' ? <A7Level onExit={() => setScreen('home')} /> : null}
        {screen === 'a8' ? <A8Level onExit={() => setScreen('home')} /> : null}
        {screen === 'a9' ? <A9Level onExit={() => setScreen('home')} /> : null}
        {screen === 'c0' ? <C0Level onExit={() => setScreen('home')} /> : null}
        {screen === 'c1' ? <C1Level onExit={() => setScreen('home')} /> : null}
        {screen === 'c2' ? <C2Level onExit={() => setScreen('home')} /> : null}
        {screen === 'c3' ? <C3Level onExit={() => setScreen('home')} /> : null}
        {screen === 'c4' ? <C4Level onExit={() => setScreen('home')} /> : null}
        {screen === 'p0' ? <P0Level onExit={() => setScreen('home')} /> : null}
        {screen === 'p1' ? <P1Level onExit={() => setScreen('home')} /> : null}
        {screen === 'p2' ? <P2Level onExit={() => setScreen('home')} /> : null}
        {screen === 'p3' ? <P3Level onExit={() => setScreen('home')} /> : null}
        {screen === 'p4' ? <P4Level onExit={() => setScreen('home')} /> : null}
        {screen === 's0' ? <S0Level onExit={() => setScreen('home')} /> : null}
        {screen === 's1' ? <S1Level onExit={() => setScreen('home')} /> : null}
        {screen === 's2' ? <S2Level onExit={() => setScreen('home')} /> : null}
        {screen === 's3' ? <S3Level onExit={() => setScreen('home')} /> : null}
        {screen === 's4' ? <S4Level onExit={() => setScreen('home')} /> : null}
        {screen === 's5' ? <S5Level onExit={() => setScreen('home')} /> : null}
        {screen === 's6' ? <S6Level onExit={() => setScreen('home')} /> : null}
        {screen === 's7' ? <S7Level onExit={() => setScreen('home')} /> : null}
        {screen === 's8' ? <S8Level onExit={() => setScreen('home')} /> : null}
        {screen === 'v0' ? <V0Level onExit={() => setScreen('home')} /> : null}
        {screen === 'v1' ? <V1Level onExit={() => setScreen('home')} /> : null}
        {screen === 'v2' ? <V2Level onExit={() => setScreen('home')} /> : null}
        {screen === 'v3' ? <V3Level onExit={() => setScreen('home')} /> : null}
        {screen === 'v4' ? <V4Level onExit={() => setScreen('home')} /> : null}
        {screen === 'n0' ? <N0Level onExit={() => setScreen('home')} /> : null}
        {screen === 'n1' ? <N1Level onExit={() => setScreen('home')} /> : null}
        {screen === 'n2' ? <N2Level onExit={() => setScreen('home')} /> : null}
        {screen === 'n3' ? <N3Level onExit={() => setScreen('home')} /> : null}
        {screen === 'n4' ? <N4Level onExit={() => setScreen('home')} /> : null}
        {screen === 'k0' ? <K0Level onExit={() => setScreen('home')} /> : null}
        {screen === 'k1' ? <K1Level onExit={() => setScreen('home')} /> : null}
        {screen === 'k2' ? <K2Level onExit={() => setScreen('home')} /> : null}
        {screen === 'k3' ? <K3Level onExit={() => setScreen('home')} /> : null}
        {screen === 'l0' ? <L0Level onExit={() => setScreen('home')} /> : null}
        {screen === 'l1' ? <L1Level onExit={() => setScreen('home')} /> : null}
        {screen === 'l2' ? <L2Level onExit={() => setScreen('home')} /> : null}
        {screen === 'l3' ? <L3Level onExit={() => setScreen('home')} /> : null}
        {screen === 'm0' ? <M0Level onExit={() => setScreen('home')} /> : null}
        {screen === 'm1' ? <M1Level onExit={() => setScreen('home')} /> : null}
        {screen === 'm2' ? <M2Level onExit={() => setScreen('home')} /> : null}
        {screen === 'm3' ? <M3Level onExit={() => setScreen('home')} /> : null}
        {screen === 'm4' ? <M4Level onExit={() => setScreen('home')} /> : null}
        {screen === 'm5' ? <M5Level onExit={() => setScreen('home')} /> : null}
        {screen === 'm6' ? <M6Level onExit={() => setScreen('home')} /> : null}
        {screen === 'm7' ? <M7Level onExit={() => setScreen('home')} /> : null}
        {screen === 't0' ? <T0Level onExit={() => setScreen('home')} /> : null}
        {screen === 't1' ? <T1Level onExit={() => setScreen('home')} /> : null}
        {screen === 't2' ? <T2Level onExit={() => setScreen('home')} /> : null}
        {screen === 't3' ? <T3Level onExit={() => setScreen('home')} /> : null}
        {screen === 'b0' ? <B0Level onExit={() => setScreen('home')} /> : null}
        {screen === 'b1' ? <B1Level onExit={() => setScreen('home')} /> : null}
        {screen === 'b2' ? <B2Level onExit={() => setScreen('home')} /> : null}
        {screen === 'r0' ? <R0Level onExit={() => setScreen('home')} /> : null}
        {screen === 'r1' ? <R1Level onExit={() => setScreen('home')} /> : null}
        {screen === 'r2' ? <R2Level onExit={() => setScreen('home')} /> : null}
        {screen === 'e0' ? <E0Level onExit={() => setScreen('home')} /> : null}
        {screen === 'e1' ? <E1Level onExit={() => setScreen('home')} /> : null}
        {screen === 'e2' ? <E2Level onExit={() => setScreen('home')} /> : null}
        {screen === 'e3' ? <E3Level onExit={() => setScreen('home')} /> : null}
        {screen === 'e4' ? <E4Level onExit={() => setScreen('home')} /> : null}
        {screen === 'e5' ? <E5Level onExit={() => setScreen('home')} /> : null}
        {screen === 'e6' ? <E6Level onExit={() => setScreen('home')} /> : null}
      </main>
    </LevelNavContext.Provider>
  )
}
