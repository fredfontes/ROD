import './styles/main.css'
import * as THREE from 'three'
import { App } from './app'
import { Audio } from './engine/audio'
import { carStore } from './engine/carStore'
import { Library } from './game/library'

// Dev-only handle so tooling and screenshot scripts can raycast into the running scene.
if (import.meta.env.DEV) (window as unknown as { THREE: typeof THREE }).THREE = THREE

/** Boot: preload textures, models and audio with a real progress bar, then start the app. */
async function boot(): Promise<void> {
  const bar = document.querySelector<HTMLElement>('#boot .boot-bar i')
  const label = document.querySelector<HTMLElement>('#boot .boot-pct')
  const total = Library.count + Audio.fileCount
  let done = 0
  const tick = () => {
    done++
    const p = Math.min(1, done / total)
    if (bar) bar.style.width = `${(p * 100).toFixed(0)}%`
    if (label) label.textContent = `${Math.round(p * 100)}%`
  }
  const lib = new Library()
  const audio = new Audio()
  await Promise.all([lib.load(tick), audio.loadAll(tick)])
  // Restore car GLBs the player uploaded earlier (IndexedDB).
  const saved = await carStore.all()
  for (const [id, blob] of saved) await lib.loadCarFile(id, blob).catch(e => console.warn('custom car', id, e))
  const canvas = document.getElementById('game') as HTMLCanvasElement
  const app = new App(canvas, lib, audio)
  app.start()
  window.addEventListener('rod:installable', () => app.onInstallable())
  const el = document.getElementById('boot')
  if (el) {
    el.classList.add('done')
    setTimeout(() => el.remove(), 600)
  }
}

boot().catch(err => {
  console.error(err)
  const label = document.querySelector<HTMLElement>('#boot .boot-pct')
  if (label) label.textContent = 'Falha ao carregar. Recarregue a página.'
})

// PWA: keep the game playable offline after the first visit.
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => undefined)
  })
}
