import { createFileRoute } from '@tanstack/react-router'
import { useCallback, useEffect, useReducer, useRef, useState } from 'react'

/**
 * Cigarette Tycoon: Puff & Profit
 * Interactive Smoke Break — playable prototype.
 *
 * Validates the signature mechanic from the GDD: every shift the manager takes a
 * mandatory smoke break. The player taps to puff, filling a Puff Meter and a tap
 * combo. Completing the break grants a temporary factory speed buff whose strength
 * and duration scale with performance.
 */

// ---- Tunable design levers (mirror the GDD balancing table) ----------------
const CONFIG = {
  shiftSeconds: 12, // real seconds between mandatory breaks (demo uses a short shift)
  breakWindowSeconds: 8, // tap window length
  puffPerTap: 9, // puff meter % added per tap
  comboWindowMs: 700, // max gap between taps to keep the combo alive
  baseBuffSeconds: 60,
  baseBuffPercent: 50,
}

type Phase = 'factory' | 'intro' | 'lightUp' | 'puff' | 'finish' | 'reward'

type Buff = { percent: number; secondsLeft: number } | null

interface Puff {
  id: number
  x: number
  y: number
  drift: number
}

// ---- Visual helpers --------------------------------------------------------

function clamp(n: number, min: number, max: number) {
  return Math.max(min, Math.min(max, n))
}

function gradeBreak(meter: number, bestCombo: number) {
  const meterFull = meter >= 100
  const strongCombo = bestCombo >= 10
  let percent = CONFIG.baseBuffPercent
  let seconds = CONFIG.baseBuffSeconds
  let label = 'Refreshed'
  let lighters = 0

  if (meterFull) seconds += 30
  if (strongCombo) percent = 75
  if (meterFull && strongCombo) {
    percent = 100
    seconds += 20
    label = 'Big Drag!'
    lighters = 1
  } else if (meterFull || strongCombo) {
    label = 'Smooth Puff'
  }

  return { percent, seconds, label, lighters }
}

// ---- Manager + cigarette art ----------------------------------------------

function Manager({ burnPct, relaxed }: { burnPct: number; relaxed: boolean }) {
  // cigarette length shrinks as it burns down (100% -> 0%)
  const stickLength = clamp(100 - burnPct, 6, 100)
  return (
    <div className="relative flex flex-col items-center select-none">
      {/* head */}
      <div className="relative">
        <div className="w-32 h-32 rounded-3xl bg-amber-200 shadow-inner border-4 border-amber-300 flex items-center justify-center text-6xl">
          <span className="transition-all duration-300">
            {relaxed ? '😌' : '😮‍💨'}
          </span>
        </div>
        {/* cigarette in mouth */}
        <div className="absolute -right-2 top-[68%] flex items-center -rotate-12">
          <div
            className="h-2 bg-stone-100 rounded-sm transition-all duration-200"
            style={{ width: `${stickLength * 0.6 + 12}px` }}
          />
          {/* ember */}
          <div className="ember-glow w-2.5 h-2.5 rounded-full bg-orange-500 -ml-0.5" />
        </div>
      </div>
    </div>
  )
}

// ---- Main component --------------------------------------------------------

function SmokeBreak() {
  const [phase, setPhase] = useState<Phase>('factory')
  const [shiftLeft, setShiftLeft] = useState(CONFIG.shiftSeconds)
  const [breakLeft, setBreakLeft] = useState(CONFIG.breakWindowSeconds)
  const [meter, setMeter] = useState(0)
  const [combo, setCombo] = useState(0)
  const [bestCombo, setBestCombo] = useState(0)
  const [burn, setBurn] = useState(0)
  const [puffs, setPuffs] = useState<Puff[]>([])
  const [buff, setBuff] = useState<Buff>(null)
  const [lighters, setLighters] = useState(0)
  const [shifts, setShifts] = useState(0)
  const [reward, setReward] = useState<ReturnType<typeof gradeBreak> | null>(null)

  const lastTapRef = useRef<number>(0)
  const puffIdRef = useRef(0)
  const [, forceTick] = useReducer((x: number) => x + 1, 0)

  const startBreak = useCallback(() => {
    setPhase('intro')
    setMeter(0)
    setCombo(0)
    setBestCombo(0)
    setBurn(0)
    setPuffs([])
    setBreakLeft(CONFIG.breakWindowSeconds)
  }, [])

  // Shift countdown -> triggers the mandatory break
  useEffect(() => {
    if (phase !== 'factory') return
    if (shiftLeft <= 0) {
      startBreak()
      return
    }
    const t = setTimeout(() => setShiftLeft((s) => s - 1), 1000)
    return () => clearTimeout(t)
  }, [phase, shiftLeft, startBreak])

  // Intro -> light up -> puff cinematic transitions
  useEffect(() => {
    if (phase === 'intro') {
      const t = setTimeout(() => setPhase('lightUp'), 900)
      return () => clearTimeout(t)
    }
    if (phase === 'lightUp') {
      const t = setTimeout(() => setPhase('puff'), 1100)
      return () => clearTimeout(t)
    }
  }, [phase])

  // Puff window countdown
  useEffect(() => {
    if (phase !== 'puff') return
    if (breakLeft <= 0) {
      setPhase('finish')
      return
    }
    const t = setTimeout(() => setBreakLeft((s) => s - 1), 1000)
    return () => clearTimeout(t)
  }, [phase, breakLeft])

  // Finish -> grade -> reward
  useEffect(() => {
    if (phase !== 'finish') return
    const t = setTimeout(() => {
      const r = gradeBreak(meter, bestCombo)
      setReward(r)
      setBuff({ percent: r.percent, secondsLeft: r.seconds })
      setLighters((l) => l + r.lighters)
      setShifts((s) => s + 1)
      setPhase('reward')
    }, 900)
    return () => clearTimeout(t)
  }, [phase, meter, bestCombo])

  // Combo decay during puff window
  useEffect(() => {
    if (phase !== 'puff') return
    const id = setInterval(() => {
      if (Date.now() - lastTapRef.current > CONFIG.comboWindowMs) setCombo(0)
    }, 200)
    return () => clearInterval(id)
  }, [phase])

  // Buff timer (runs back in the factory)
  useEffect(() => {
    if (!buff) return
    if (buff.secondsLeft <= 0) {
      setBuff(null)
      return
    }
    const t = setTimeout(
      () => setBuff((b) => (b ? { ...b, secondsLeft: b.secondsLeft - 1 } : null)),
      1000,
    )
    return () => clearTimeout(t)
  }, [buff])

  // Animate puff particles
  useEffect(() => {
    if (puffs.length === 0) return
    const id = setInterval(forceTick, 60)
    const cleanup = setTimeout(
      () => setPuffs((p) => p.filter((puff) => Date.now() - puff.id < 1400)),
      200,
    )
    return () => {
      clearInterval(id)
      clearTimeout(cleanup)
    }
  }, [puffs])

  const handlePuffTap = useCallback(
    (e: React.MouseEvent) => {
      if (phase !== 'puff') return
      const now = Date.now()
      const keepCombo = now - lastTapRef.current <= CONFIG.comboWindowMs
      lastTapRef.current = now

      setCombo((c) => {
        const next = keepCombo ? c + 1 : 1
        setBestCombo((b) => Math.max(b, next))
        return next
      })
      setMeter((m) => clamp(m + CONFIG.puffPerTap, 0, 100))
      setBurn((b) => clamp(b + 7, 0, 100))

      const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
      const id = puffIdRef.current++
      setPuffs((p) => [
        ...p,
        {
          id: now + id * 0.001,
          x: e.clientX - rect.left,
          y: e.clientY - rect.top,
          drift: (Math.random() - 0.5) * 80,
        },
      ])
    },
    [phase],
  )

  const skipBreak = useCallback(() => {
    setShifts((s) => s + 1)
    setReward(null)
    setBuff(null)
    setPhase('factory')
    setShiftLeft(CONFIG.shiftSeconds)
  }, [])

  const backToFloor = useCallback(() => {
    setPhase('factory')
    setShiftLeft(CONFIG.shiftSeconds)
  }, [])

  const speedMultiplier = buff ? 1 + buff.percent / 100 : 1
  const beltDuration = (2.4 / speedMultiplier).toFixed(2)

  const isBreak = phase !== 'factory'

  return (
    <div className="relative flex flex-col items-center justify-center min-h-screen overflow-hidden bg-gradient-to-b from-stone-900 via-stone-800 to-stone-900 text-white">
      {/* HUD */}
      <header className="absolute top-0 left-0 right-0 z-30 flex items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <div className="flex items-center gap-2">
          <span className="text-lg font-black tracking-tight text-orange-400">
            Cigarette Tycoon
          </span>
          <span className="hidden text-xs text-stone-400 sm:inline">
            Puff &amp; Profit
          </span>
        </div>
        <div className="flex items-center gap-2 text-sm font-semibold">
          <span className="px-3 py-1 rounded-full bg-stone-700/80">
            🚬 Shift #{shifts + 1}
          </span>
          <span className="px-3 py-1 rounded-full bg-amber-600/30 text-amber-300">
            🔥 {lighters} Lighters
          </span>
        </div>
      </header>

      {/* ---------- FACTORY VIEW ---------- */}
      {phase === 'factory' && (
        <div className="flex flex-col items-center w-full max-w-xl gap-8 px-6">
          <div className="text-center">
            <h1 className="text-3xl font-black sm:text-4xl">Factory Floor</h1>
            <p className="mt-2 text-stone-400">
              Conveyors run automatically. A mandatory smoke break is coming up.
            </p>
          </div>

          {/* conveyor belt — speed visibly reacts to the active buff */}
          <div className="w-full p-4 overflow-hidden border bg-stone-950/60 rounded-2xl border-stone-700">
            <div className="flex items-center justify-between mb-3 text-xs uppercase tracking-wider text-stone-400">
              <span>Production line</span>
              <span className={buff ? 'text-orange-400 font-bold' : ''}>
                {buff ? `${speedMultiplier.toFixed(2)}× SPEED` : '1.00× speed'}
              </span>
            </div>
            <div className="relative h-12 overflow-hidden rounded-lg bg-stone-800">
              <div
                className="absolute inset-0 flex items-center belt-track"
                style={{ animationDuration: `${beltDuration}s` }}
              >
                {Array.from({ length: 14 }).map((_, i) => (
                  <span key={i} className="mx-3 text-2xl">
                    📦
                  </span>
                ))}
              </div>
            </div>
          </div>

          {/* active buff banner */}
          {buff ? (
            <div className="w-full px-4 py-3 text-center border rounded-xl border-orange-500/40 bg-orange-500/10">
              <span className="font-bold text-orange-300">
                Smoke Break Buff active: +{buff.percent}% speed
              </span>
              <span className="ml-2 text-stone-300">{buff.secondsLeft}s left</span>
            </div>
          ) : (
            <div className="w-full px-4 py-3 text-center rounded-xl bg-stone-800/60 text-stone-400">
              No active buff — land a great break to boost production.
            </div>
          )}

          <div className="flex flex-col items-center gap-2">
            <p className="text-sm text-stone-400">Next mandatory break in</p>
            <div className="text-5xl font-black tabular-nums text-orange-400">
              0:{shiftLeft.toString().padStart(2, '0')}
            </div>
            <button
              onClick={startBreak}
              className="px-5 py-2 mt-2 text-sm font-bold transition rounded-full bg-stone-700 hover:bg-stone-600"
            >
              Take break now
            </button>
          </div>
        </div>
      )}

      {/* ---------- BREAK OVERLAY ---------- */}
      {isBreak && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center break-vignette">
          {/* intro banner */}
          {phase === 'intro' && (
            <div className="text-center animate-pulse">
              <p className="text-5xl font-black tracking-tight text-orange-400 drop-shadow-lg">
                SMOKE BREAK!
              </p>
              <p className="mt-2 text-stone-300">Manager is heading out back…</p>
            </div>
          )}

          {/* light up */}
          {phase === 'lightUp' && (
            <div className="flex flex-col items-center gap-6">
              <Manager burnPct={0} relaxed={false} />
              <p className="text-2xl font-bold text-amber-300 animate-pulse">
                *click* … lighting up 🔥
              </p>
            </div>
          )}

          {/* puff loop — entire area is the tap target */}
          {phase === 'puff' && (
            <button
              onClick={handlePuffTap}
              className="relative flex flex-col items-center justify-center w-full h-full cursor-pointer"
              aria-label="Tap to puff"
            >
              {/* puff particles */}
              {puffs.map((p) => {
                const age = Date.now() - Math.floor(p.id)
                const t = clamp(age / 1400, 0, 1)
                return (
                  <span
                    key={p.id}
                    className="absolute text-3xl pointer-events-none"
                    style={{
                      left: p.x + p.drift * t,
                      top: p.y - t * 160,
                      opacity: 1 - t,
                      transform: `scale(${1 + t * 1.5})`,
                    }}
                  >
                    ☁️
                  </span>
                )
              })}

              <div className="mb-6">
                <Manager burnPct={burn} relaxed={meter > 40} />
              </div>

              {combo > 1 && (
                <div className="absolute top-[18%] text-center">
                  <span className="text-4xl font-black text-orange-400 drop-shadow">
                    x{combo}
                  </span>
                  <span className="ml-1 text-2xl">🔥</span>
                </div>
              )}

              <p className="text-xl font-bold tracking-widest text-stone-200 animate-pulse">
                TAP ANYWHERE
              </p>

              {/* puff meter */}
              <div className="w-64 mt-6">
                <div className="flex justify-between mb-1 text-xs font-semibold text-stone-300">
                  <span>PUFF METER</span>
                  <span>{Math.round(meter)}%</span>
                </div>
                <div className="h-4 overflow-hidden rounded-full bg-stone-700">
                  <div
                    className="h-full transition-all duration-150 rounded-full bg-gradient-to-r from-orange-500 to-red-500"
                    style={{ width: `${meter}%` }}
                  />
                </div>
              </div>

              {/* break countdown */}
              <div className="absolute bottom-[12%] flex flex-col items-center gap-3">
                <span className="text-2xl font-black tabular-nums text-stone-200">
                  ⏱ 0:0{breakLeft}
                </span>
                <span
                  role="button"
                  tabIndex={0}
                  onClick={(e) => {
                    e.stopPropagation()
                    skipBreak()
                  }}
                  className="px-4 py-1 text-xs font-semibold rounded-full text-stone-400 bg-stone-800/80 hover:text-white"
                >
                  Skip
                </span>
              </div>
            </button>
          )}

          {/* finish */}
          {phase === 'finish' && (
            <div className="flex flex-col items-center gap-4">
              <Manager burnPct={100} relaxed />
              <p className="text-2xl font-bold text-stone-200">*flicks the butt* 🚬💨</p>
            </div>
          )}

          {/* reward */}
          {phase === 'reward' && reward && (
            <div className="flex flex-col items-center gap-4 px-8 py-8 text-center border shadow-2xl rounded-3xl bg-stone-900/95 border-orange-500/40">
              <p className="text-4xl font-black text-orange-400">{reward.label}</p>
              <div className="text-stone-200">
                <p className="text-2xl font-bold">
                  +{reward.percent}% factory speed
                </p>
                <p className="text-stone-400">for {reward.seconds}s</p>
              </div>
              <div className="flex gap-4 text-sm text-stone-400">
                <span>Best combo: x{bestCombo}</span>
                <span>Meter: {Math.round(meter)}%</span>
                {reward.lighters > 0 && (
                  <span className="text-amber-300">+{reward.lighters} 🔥</span>
                )}
              </div>
              <button
                onClick={backToFloor}
                className="px-6 py-3 mt-2 font-bold text-white transition rounded-full bg-gradient-to-r from-orange-500 to-red-600 hover:opacity-90"
              >
                Back to the floor
              </button>
            </div>
          )}
        </div>
      )}

      {/* footer note */}
      <footer className="absolute bottom-2 left-0 right-0 text-center text-[11px] text-stone-600 px-4">
        Prototype of the “Interactive Smoke Break” mechanic · satire, 18+ · no real
        brands
      </footer>
    </div>
  )
}

export const Route = createFileRoute('/smoke-break')({
  component: SmokeBreak,
})
