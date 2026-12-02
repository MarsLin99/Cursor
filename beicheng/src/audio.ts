export interface SoundEngine {
  unlock(): void
  crash(intensity: number, kind: "car-car" | "car-wall" | "car-prop" | "car-person" | "scrape"): void
  horn(car: boolean): void
  updateEngine(active: boolean, car: boolean, speed: number, braking: boolean): void
  mute(): void
}

export function createSoundEngine(): SoundEngine {
  let ctx: AudioContext | null = null
  let engineOsc: OscillatorNode | null = null
  let engineGain: GainNode | null = null
  let noiseBuf: AudioBuffer | null = null
  let lastCrashAt = 0

  function ensure() {
    if (ctx) {
      if (ctx.state === "suspended") void ctx.resume()
      return ctx
    }
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AC) return null
    try {
      ctx = new AC()
      const len = ctx.sampleRate * 0.6
      noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate)
      const data = noiseBuf.getChannelData(0)
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1

      engineOsc = ctx.createOscillator()
      engineOsc.type = "sawtooth"
      const filter = ctx.createBiquadFilter()
      filter.type = "lowpass"
      filter.frequency.value = 180
      engineGain = ctx.createGain()
      engineGain.gain.value = 0
      engineOsc.connect(filter)
      filter.connect(engineGain)
      engineGain.connect(ctx.destination)
      engineOsc.start()
      return ctx
    } catch {
      return null
    }
  }

  return {
    unlock() {
      ensure()
    },
    crash(intensity, kind) {
      const now = performance.now()
      if (now - lastCrashAt < 90) return
      lastCrashAt = now
      const ac = ensure()
      if (!ac || !noiseBuf) return
      const t = ac.currentTime
      const vol = Math.min(0.42, 0.08 + intensity * 0.34)

      // Low body thud
      const osc = ac.createOscillator()
      const g = ac.createGain()
      osc.type = "triangle"
      osc.frequency.setValueAtTime(kind === "car-prop" ? 190 : 120, t)
      osc.frequency.exponentialRampToValueAtTime(34, t + 0.22)
      g.gain.setValueAtTime(vol, t)
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.24)
      osc.connect(g)
      g.connect(ac.destination)
      osc.start(t)
      osc.stop(t + 0.25)

      // Metallic crunch burst
      const src = ac.createBufferSource()
      src.buffer = noiseBuf
      const bp = ac.createBiquadFilter()
      bp.type = "bandpass"
      bp.frequency.value = kind === "car-car" ? 1350 : kind === "car-prop" ? 1900 : 850
      bp.Q.value = 1.4
      const ng = ac.createGain()
      ng.gain.setValueAtTime(vol * 0.85, t)
      ng.gain.exponentialRampToValueAtTime(0.001, t + 0.18 + intensity * 0.14)
      src.connect(bp)
      bp.connect(ng)
      ng.connect(ac.destination)
      src.start(t)
      src.stop(t + 0.35)
    },
    horn(car) {
      const ac = ensure()
      if (!ac) return
      const t = ac.currentTime
      const freqs = car ? [420, 528] : [640]
      for (const f of freqs) {
        const osc = ac.createOscillator()
        const g = ac.createGain()
        osc.type = "sawtooth"
        osc.frequency.value = f
        const lp = ac.createBiquadFilter()
        lp.type = "lowpass"
        lp.frequency.value = 1500
        g.gain.setValueAtTime(0.001, t)
        g.gain.linearRampToValueAtTime(0.09, t + 0.02)
        g.gain.setValueAtTime(0.09, t + 0.22)
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.28)
        osc.connect(lp)
        lp.connect(g)
        g.connect(ac.destination)
        osc.start(t)
        osc.stop(t + 0.3)
      }
    },
    updateEngine(active, car, speed, braking) {
      if (!ctx || !engineOsc || !engineGain) return
      const t = ctx.currentTime
      if (!active) {
        engineGain.gain.setTargetAtTime(0, t, 0.08)
        return
      }
      const absS = Math.abs(speed)
      const baseFreq = car ? 52 : 76
      const pitch = baseFreq + absS * (car ? 4.2 : 5.8)
      engineOsc.frequency.setTargetAtTime(pitch, t, 0.06)
      const targetVol = braking ? 0.025 : 0.02 + Math.min(0.045, absS * 0.0025)
      engineGain.gain.setTargetAtTime(targetVol, t, 0.08)
    },
    mute() {
      if (ctx && engineGain) engineGain.gain.setTargetAtTime(0, ctx.currentTime, 0.05)
    },
  }
}
