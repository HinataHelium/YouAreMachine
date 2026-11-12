import { useState } from 'react'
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
import { Home } from './ui/Home'

type Screen = 'home' | 'a0' | 'a1' | 'a2' | 'a3' | 'a4' | 'a5' | 'a6' | 'a7' | 'a8' | 'a9'

const LEVEL_SCREENS = ['a0', 'a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'a8', 'a9'] as const

export default function App() {
  const [screen, setScreen] = useState<Screen>('home')

  function open(id: string) {
    const matched = LEVEL_SCREENS.find((entry) => entry === id)
    if (matched) setScreen(matched)
  }

  return (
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
    </main>
  )
}
