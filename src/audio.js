/**
 * Audio I/O Manager for Gemini Live API
 * - Input: 16kHz, 16-bit Little-Endian, Mono PCM (base64 chunks)
 * - Output: 24kHz, 16-bit Little-Endian, Mono PCM playback with pitch-preserving WSOLA speed control
 */

const WORKLET_CODE = `
class PcmCaptureProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.targetRate = (options.processorOptions && options.processorOptions.targetRate) || 16000;
    this.inputRate = sampleRate;
    this.ratio = this.inputRate / this.targetRate;
    this.buffer = [];
    this.chunkSamples = 1600; // 100ms at 16kHz
    this.resamplePos = 0;
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || !input[0]) return true;
    const channel = input[0];

    let sumSq = 0;
    for (let i = 0; i < channel.length; i++) {
      sumSq += channel[i] * channel[i];
    }
    const rms = Math.sqrt(sumSq / channel.length);

    while (this.resamplePos < channel.length) {
      const idx = Math.floor(this.resamplePos);
      const frac = this.resamplePos - idx;
      const s0 = channel[idx] || 0;
      const s1 = channel[Math.min(idx + 1, channel.length - 1)] || s0;
      const sample = s0 + (s1 - s0) * frac;
      const clamped = Math.max(-1, Math.min(1, sample));
      const int16 = clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767);
      this.buffer.push(int16);
      this.resamplePos += this.ratio;
    }
    this.resamplePos -= channel.length;

    if (this.buffer.length >= this.chunkSamples) {
      const chunk = new Int16Array(this.buffer.splice(0, this.chunkSamples));
      this.port.postMessage({ pcm: chunk.buffer, rms }, [chunk.buffer]);
    }
    return true;
  }
}
registerProcessor('pcm-capture-processor', PcmCaptureProcessor);
`;

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + step));
  }
  return btoa(binary);
}

function base64ToUint8Array(base64) {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Pitch-preserving Streaming WSOLA (Waveform Similarity Overlap-Add) for 24kHz mono speech.
 * Slows down or speeds up AI voice smoothly without lowering/raising voice pitch.
 */
class StreamingWSOLA {
  constructor() {
    this.W = 720;       // 30ms window at 24kHz
    this.Hs = 360;      // 15ms synthesis hop (50% overlap)
    this.delta = 140;   // +/- 5.8ms pitch period search window
    this.fadeIn = new Float32Array(this.Hs);
    this.fadeOut = new Float32Array(this.Hs);
    for (let i = 0; i < this.Hs; i++) {
      const fi = 0.5 * (1 - Math.cos((Math.PI * i) / this.Hs));
      this.fadeIn[i] = fi;
      this.fadeOut[i] = 1 - fi;
    }
    this.reset();
  }

  reset() {
    this.buf = [];
    this.tail = null;
    this.prevPos = 0;
    this.idealPos = 0;
  }

  process(float32Samples, speed = 1.0) {
    if (Math.abs(speed - 1.0) < 0.02) {
      if (!this.tail && this.buf.length === 0) {
        return float32Samples;
      }
      const flushed = [];
      if (this.tail) {
        for (let i = 0; i < this.tail.length; i++) flushed.push(this.tail[i]);
        const rem = this.prevPos + this.W;
        for (let i = rem; i < this.buf.length; i++) flushed.push(this.buf[i]);
      } else {
        for (let i = 0; i < this.buf.length; i++) flushed.push(this.buf[i]);
      }
      this.reset();
      for (let i = 0; i < float32Samples.length; i++) flushed.push(float32Samples[i]);
      return Float32Array.from(flushed);
    }

    for (let i = 0; i < float32Samples.length; i++) {
      this.buf.push(float32Samples[i]);
    }

    const Ha = this.Hs * speed;
    const out = [];

    if (!this.tail) {
      if (this.buf.length < this.W) {
        return new Float32Array(0);
      }
      for (let i = 0; i < this.Hs; i++) {
        out.push(this.buf[i]);
      }
      this.tail = this.buf.slice(this.Hs, this.W);
      this.prevPos = 0;
      this.idealPos = 0;
    }

    while (true) {
      const nextIdeal = this.idealPos + Ha;
      const target = Math.round(nextIdeal);
      const minP = Math.max(0, target - this.delta);
      const maxP = target + this.delta;
      if (maxP + this.W > this.buf.length) {
        break;
      }

      let bestP = target;
      let bestCorr = -1e30;
      const tail = this.tail;
      const buf = this.buf;

      for (let p = minP; p <= maxP; p += 2) {
        let corr = 0;
        for (let i = 0; i < this.Hs; i += 4) {
          corr += tail[i] * buf[p + i];
        }
        if (corr > bestCorr) {
          bestCorr = corr;
          bestP = p;
        }
      }

      for (const p of [bestP - 1, bestP + 1]) {
        if (p >= minP && p <= maxP) {
          let corr = 0;
          for (let i = 0; i < this.Hs; i += 2) {
            corr += tail[i] * buf[p + i];
          }
          if (corr > bestCorr) {
            bestCorr = corr;
            bestP = p;
          }
        }
      }

      for (let i = 0; i < this.Hs; i++) {
        out.push(tail[i] * this.fadeOut[i] + buf[bestP + i] * this.fadeIn[i]);
      }

      this.tail = buf.slice(bestP + this.Hs, bestP + this.W);
      this.prevPos = bestP;
      this.idealPos = nextIdeal;

      const drop = Math.max(0, Math.min(this.prevPos, Math.floor(this.idealPos)) - this.delta - 10);
      if (drop > 2400) {
        this.buf.splice(0, drop);
        this.prevPos -= drop;
        this.idealPos -= drop;
      }
    }

    return Float32Array.from(out);
  }

  flush() {
    const out = [];
    if (this.tail) {
      for (let i = 0; i < this.tail.length; i++) out.push(this.tail[i]);
      const rem = this.prevPos + this.W;
      for (let i = rem; i < this.buf.length; i++) out.push(this.buf[i]);
    } else {
      for (let i = 0; i < this.buf.length; i++) out.push(this.buf[i]);
    }
    this.reset();
    return Float32Array.from(out);
  }
}

export class AudioIOManager {
  constructor({ onPcmChunk, onMicLevel, onAiLevel }) {
    this.onPcmChunk = onPcmChunk;
    this.onMicLevel = onMicLevel;
    this.onAiLevel = onAiLevel;

    this.captureCtx = null;
    this.mediaStream = null;
    this.workletNode = null;
    this.sourceNode = null;
    this.muted = false;

    this.playCtx = null;
    this.nextPlayTime = 0;
    this.activeSources = new Set();
    this.isPlayingAi = false;

    this.playbackSpeed = 0.8;
    this.wsola = new StreamingWSOLA();
  }

  setPlaybackSpeed(speed) {
    const clamped = Math.max(0.6, Math.min(1.25, Number(speed) || 0.85));
    this.playbackSpeed = clamped;
  }

  async startMic() {
    if (this.captureCtx) return;

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error(
        'マイクを利用できません。スマホからアクセスしている場合は HTTPS URL で接続しているか確認してください。'
      );
    }

    this.mediaStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });

    this.captureCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (this.captureCtx.state === 'suspended') {
      await this.captureCtx.resume();
    }

    const blob = new Blob([WORKLET_CODE], { type: 'application/javascript' });
    const url = URL.createObjectURL(blob);
    await this.captureCtx.audioWorklet.addModule(url);
    URL.revokeObjectURL(url);

    this.sourceNode = this.captureCtx.createMediaStreamSource(this.mediaStream);
    this.workletNode = new AudioWorkletNode(this.captureCtx, 'pcm-capture-processor', {
      processorOptions: { targetRate: 16000 },
    });

    this.workletNode.port.onmessage = (event) => {
      const { pcm, rms } = event.data;
      if (this.muted) {
        this.onMicLevel?.(0);
        return;
      }
      this.onMicLevel?.(Math.min(1, rms * 4.5));
      const base64 = arrayBufferToBase64(pcm);
      this.onPcmChunk?.(base64);
    };

    this.sourceNode.connect(this.workletNode);
    const silentGain = this.captureCtx.createGain();
    silentGain.gain.value = 0;
    this.workletNode.connect(silentGain);
    silentGain.connect(this.captureCtx.destination);
  }

  setMuted(muted) {
    this.muted = muted;
    if (muted) {
      this.onMicLevel?.(0);
    }
  }

  ensurePlayContext() {
    if (!this.playCtx) {
      this.playCtx = new (window.AudioContext || window.webkitAudioContext)({
        sampleRate: 24000,
      });
      this.nextPlayTime = this.playCtx.currentTime;
    }
    if (this.playCtx.state === 'suspended') {
      this.playCtx.resume();
    }
  }

  _enqueueFloat32Samples(samples) {
    if (!samples || samples.length === 0) return;
    this.ensurePlayContext();

    const audioBuffer = this.playCtx.createBuffer(1, samples.length, 24000);
    audioBuffer.copyToChannel(samples, 0);

    const src = this.playCtx.createBufferSource();
    src.buffer = audioBuffer;
    src.connect(this.playCtx.destination);

    const now = this.playCtx.currentTime;
    if (this.nextPlayTime < now + 0.02) {
      this.nextPlayTime = now + 0.03;
    }
    src.start(this.nextPlayTime);
    this.nextPlayTime += audioBuffer.duration;

    this.activeSources.add(src);
    this.isPlayingAi = true;

    src.onended = () => {
      this.activeSources.delete(src);
      if (this.activeSources.size === 0) {
        this.isPlayingAi = false;
        this.onAiLevel?.(0);
      }
    };
  }

  playPcm24kBase64(base64Data) {
    const bytes = base64ToUint8Array(base64Data);
    const int16 = new Int16Array(bytes.buffer, bytes.byteOffset, Math.floor(bytes.byteLength / 2));
    if (int16.length === 0) return;

    const rawFloat32 = new Float32Array(int16.length);
    let sumSq = 0;
    for (let i = 0; i < int16.length; i++) {
      const v = int16[i] / 32768;
      rawFloat32[i] = v;
      sumSq += v * v;
    }
    const rms = Math.sqrt(sumSq / int16.length);
    this.onAiLevel?.(Math.min(1, rms * 3.8));

    const stretched = this.wsola.process(rawFloat32, this.playbackSpeed);
    this._enqueueFloat32Samples(stretched);
  }

  flushPlayback() {
    const tail = this.wsola.flush();
    if (tail.length > 0) {
      this._enqueueFloat32Samples(tail);
    }
  }

  clearPlaybackQueue() {
    this.wsola.reset();
    for (const src of this.activeSources) {
      try {
        src.stop();
      } catch {
        // already stopped
      }
    }
    this.activeSources.clear();
    this.isPlayingAi = false;
    this.onAiLevel?.(0);
    if (this.playCtx) {
      this.nextPlayTime = this.playCtx.currentTime;
    }
  }

  async stopAll() {
    this.clearPlaybackQueue();
    if (this.workletNode) {
      this.workletNode.disconnect();
      this.workletNode = null;
    }
    if (this.sourceNode) {
      this.sourceNode.disconnect();
      this.sourceNode = null;
    }
    if (this.mediaStream) {
      this.mediaStream.getTracks().forEach((t) => t.stop());
      this.mediaStream = null;
    }
    if (this.captureCtx) {
      await this.captureCtx.close().catch(() => {});
      this.captureCtx = null;
    }
    if (this.playCtx) {
      await this.playCtx.close().catch(() => {});
      this.playCtx = null;
    }
    this.onMicLevel?.(0);
    this.onAiLevel?.(0);
  }
}
