import { useState } from 'react'
import { A0Level } from './ui/A0Level'
import { A5Level } from './ui/A5Level'
import { Home } from './ui/Home'

type Screen = 'home' | 'a0' | 'a5'

export default function App() {
  const [screen, setScreen] = useState<Screen>('home')

  function open(id: string) {
    if (id === 'a0' || id === 'a5') setScreen(id)
  }

  return (
    <main className="shell">
      {screen === 'home' ? <Home onOpen={open} /> : null}
      {screen === 'a0' ? <A0Level onExit={() => setScreen('home')} /> : null}
      {screen === 'a5' ? <A5Level onExit={() => setScreen('home')} /> : null}
    </main>
  )
}
