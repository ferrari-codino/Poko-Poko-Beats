import { SongData, Difficulty, RhythmNote } from '../types';
import { drumSynth } from './drumSynth';

interface ScheduledNote {
  note: RhythmNote;
  scheduledTime: number;
}

interface ActiveSynthNode {
  stopTime: number;
  stop: () => void;
}

class MusicEngine {
  private isPlaying: boolean = false;
  private startTime: number = 0;
  private pauseTime: number = 0;
  private isPaused: boolean = false;
  private currentSong: SongData | null = null;
  private currentDifficulty: Difficulty = 'normal';
  private scheduledNotes: ScheduledNote[] = [];
  private synthNodes: ActiveSynthNode[] = [];
  private lastScheduledMeasure: number = 0;
  private animationFrameId: number | null = null;
  private onTimeUpdateCallback: ((time: number, progress: number) => void) | null = null;
  private onSongEndCallback: (() => void) | null = null;
  private bgmGain: GainNode | null = null;
  private pendingBgmVolume: number = 0.85;
  private audioClockActive: boolean = false;
  private fallbackStartPerfMs: number = 0;

  public init() {
    drumSynth.init();
    const ctx = drumSynth.getContext();
    if (ctx && !this.bgmGain) {
      this.bgmGain = ctx.createGain();
      this.bgmGain.gain.value = this.pendingBgmVolume;
      const master = drumSynth.getMasterGain();
      if (master) {
        this.bgmGain.connect(master);
      } else {
        this.bgmGain.connect(ctx.destination);
      }
    }
  }

  public setBgmVolume(val: number) {
    this.pendingBgmVolume = Math.max(0, Math.min(1, val));
    if (this.bgmGain) {
      this.bgmGain.gain.value = this.pendingBgmVolume;
    }
  }

  private getBeatsPerMeasure(song: SongData): number {
    return song.timeSignature.startsWith('3')
      ? 3
      : song.timeSignature.startsWith('6')
      ? 6
      : song.timeSignature.startsWith('7')
      ? 7
      : 4;
  }

  private getFallbackElapsedSeconds(): number {
    return Math.max(0, (performance.now() - this.fallbackStartPerfMs) / 1000);
  }

  private syncClockIfRunning(ctx: AudioContext | null): boolean {
    if (!ctx || ctx.state !== 'running') {
      if (this.audioClockActive) {
        // AudioContext was suspended/interrupted mid-song: hand off smoothly to wall-clock fallback
        const elapsed = Math.max(0, ctx ? ctx.currentTime - this.startTime : 0);
        this.fallbackStartPerfMs = performance.now() - elapsed * 1000;
        this.audioClockActive = false;
      }
      return false;
    }

    if (!this.audioClockActive) {
      // Transition from fallback clock to hardware audio clock seamlessly without losing position
      const fallbackElapsed = this.getFallbackElapsedSeconds();
      this.startTime = ctx.currentTime - fallbackElapsed;
      this.audioClockActive = true;
      if (this.currentSong) {
        const measureDuration = (60 / this.currentSong.bpm) * this.getBeatsPerMeasure(this.currentSong);
        this.lastScheduledMeasure = Math.max(0, Math.floor(fallbackElapsed / measureDuration));
      }
    }
    return true;
  }

  public startSong(
    song: SongData,
    difficulty: Difficulty,
    onTimeUpdate: (time: number, progress: number) => void,
    onSongEnd: () => void,
    _offsetSeconds: number = 0
  ) {
    this.init();
    const ctx = drumSynth.getContext();
    if (ctx && (ctx.state === 'suspended' || (ctx.state as string) === 'interrupted')) {
      ctx.resume().catch(() => {});
    }

    this.stop();

    this.currentSong = song;
    this.currentDifficulty = difficulty;
    this.onTimeUpdateCallback = onTimeUpdate;
    this.onSongEndCallback = onSongEnd;
    this.isPlaying = true;
    this.isPaused = false;

    // Start with a small lookahead buffer (0.12s) for audio pipeline stabilization.
    // If AudioContext is still suspended (e.g., iOS Safari autoplay policy), fall back to
    // performance.now() so gameplay progresses immediately and syncs audio once running.
    this.fallbackStartPerfMs = performance.now() + 120;
    if (ctx && ctx.state === 'running') {
      this.startTime = ctx.currentTime + 0.12;
      this.audioClockActive = true;
    } else {
      this.startTime = 0;
      this.audioClockActive = false;
    }
    this.lastScheduledMeasure = 0;

    // Schedule guide clicks & drum notes for the song
    const targetDiff = song.difficulties[difficulty] || song.difficulties.normal || song.difficulties.easy;
    const rawNotes = targetDiff?.notes || [];
    const notes = rawNotes.map((n, i) => ({
      ...n,
      id: `note-${i}-${n.part}-${n.time}`,
      hit: false,
      missed: false,
    }));

    this.scheduledNotes = notes.map((n) => ({
      note: n,
      scheduledTime: n.time,
    }));

    // Initial non-blocking lookahead schedule (skipped until AudioContext is running)
    this.scheduleAhead();

    this.startTickLoop(song.duration);
  }

  public getCurrentTime(): number {
    if (!this.isPlaying) return 0;
    if (this.isPaused) return this.pauseTime;
    const ctx = drumSynth.getContext();
    if (this.syncClockIfRunning(ctx) && ctx) {
      return Math.max(0, ctx.currentTime - this.startTime);
    }
    return this.getFallbackElapsedSeconds();
  }

  public pause() {
    if (!this.isPlaying || this.isPaused) return;
    this.pauseTime = this.getCurrentTime();
    this.isPaused = true;
    this.clearAllSynths();
    if (this.animationFrameId) {
      cancelAnimationFrame(this.animationFrameId);
      this.animationFrameId = null;
    }
  }

  public resume() {
    if (!this.isPlaying || !this.isPaused || !this.currentSong) return;
    const ctx = drumSynth.getContext();
    if (ctx && (ctx.state === 'suspended' || (ctx.state as string) === 'interrupted')) {
      ctx.resume().catch(() => {});
    }

    this.isPaused = false;
    this.fallbackStartPerfMs = performance.now() - this.pauseTime * 1000;
    if (ctx && ctx.state === 'running') {
      this.startTime = ctx.currentTime - this.pauseTime;
      this.audioClockActive = true;
    } else {
      this.audioClockActive = false;
    }

    const bpm = this.currentSong.bpm;
    const beatSec = 60 / bpm;
    const beatsPerMeasure = this.getBeatsPerMeasure(this.currentSong);
    const measureDuration = beatSec * beatsPerMeasure;
    this.lastScheduledMeasure = Math.max(0, Math.floor(this.pauseTime / measureDuration));

    this.scheduleAhead();
    this.startTickLoop(this.currentSong.duration);
  }

  public stop() {
    this.isPlaying = false;
    this.isPaused = false;
    this.audioClockActive = false;
    this.lastScheduledMeasure = 0;
    this.clearAllSynths();
    if (this.animationFrameId) {
      cancelAnimationFrame(this.animationFrameId);
      this.animationFrameId = null;
    }
    this.scheduledNotes = [];
    this.currentSong = null;
  }

  private clearAllSynths() {
    this.synthNodes.forEach((node) => {
      try {
        node.stop();
      } catch {
        // Ignore already stopped nodes
      }
    });
    this.synthNodes = [];
  }

  private startTickLoop(duration: number) {
    const tick = () => {
      if (!this.isPlaying || this.isPaused) return;

      const currentTime = this.getCurrentTime();
      const progress = Math.min(1, currentTime / duration);

      // Perform non-blocking lookahead check
      this.scheduleAhead();

      if (this.onTimeUpdateCallback) {
        this.onTimeUpdateCallback(currentTime, progress);
      }

      if (currentTime >= duration + 0.5) {
        this.isPlaying = false;
        if (this.onSongEndCallback) {
          this.onSongEndCallback();
        }
        return;
      }

      this.animationFrameId = requestAnimationFrame(tick);
    };

    this.animationFrameId = requestAnimationFrame(tick);
  }

  // Lookahead scheduler: schedules procedural backing track ~3 seconds ahead in non-blocking batches
  private scheduleAhead() {
    if (!this.isPlaying || this.isPaused || !this.currentSong) return;
    const ctx = drumSynth.getContext();
    if (!ctx || !this.bgmGain || !this.syncClockIfRunning(ctx)) return;

    // Periodically prune expired audio nodes
    const now = ctx.currentTime;
    if (this.synthNodes.length > 50) {
      this.synthNodes = this.synthNodes.filter((n) => n.stopTime > now);
    }

    const song = this.currentSong;
    const bpm = song.bpm;
    const beatSec = 60 / bpm;
    const currentTime = this.getCurrentTime();
    const lookaheadTime = currentTime + 3.2;

    // Musical chord progression bases by theme
    const progressions: Record<string, { chords: number[][]; bassline: number[]; melody: number[] }> = {
      pop: {
        // C - G - Am - F progression (frequencies in Hz)
        chords: [
          [261.63, 329.63, 392.00], // C
          [196.00, 246.94, 293.66], // G
          [220.00, 261.63, 329.63], // Am
          [174.61, 220.00, 261.63], // F
        ],
        bassline: [65.41, 49.00, 55.00, 43.65],
        melody: [523.25, 587.33, 659.25, 783.99, 659.25, 587.33, 523.25, 392.00],
      },
      funk: {
        // Em9 - A13 groove
        chords: [
          [164.81, 196.00, 246.94, 293.66, 329.63], // Em7/9
          [174.61, 220.00, 261.63, 329.63], // Fmaj7
          [164.81, 196.00, 246.94, 293.66], // Em7
          [220.00, 277.18, 329.63, 392.00], // A7
        ],
        bassline: [41.20, 43.65, 41.20, 55.00],
        melody: [329.63, 392.00, 440.00, 493.88, 587.33, 493.88, 440.00, 392.00],
      },
      waltz: {
        // 3/8 playful waltz (A minor / D minor / E7)
        chords: [
          [220.00, 261.63, 329.63], // Am
          [293.66, 349.23, 440.00], // Dm
          [164.81, 207.65, 246.94], // E
          [220.00, 261.63, 329.63], // Am
        ],
        bassline: [55.00, 73.42, 41.20, 55.00],
        melody: [440.00, 523.25, 659.25, 587.33, 523.25, 440.00],
      },
      cyber: {
        // Fast energetic synthwave / D&B (F#m - D - E - C#m)
        chords: [
          [185.00, 220.00, 277.18], // F#m
          [146.83, 185.00, 220.00], // D
          [164.81, 207.65, 246.94], // E
          [138.59, 174.61, 207.65], // C#m
        ],
        bassline: [46.25, 36.71, 41.20, 34.65],
        melody: [740.00, 880.00, 1108.73, 987.77, 880.00, 740.00, 659.25, 554.37],
      },
      latin: {
        // 6/8 Latin samba / Afro-Cuban groove (Gm - Cm - D7)
        chords: [
          [196.00, 233.08, 293.66], // Gm
          [261.63, 311.13, 392.00], // Cm
          [293.66, 369.99, 440.00], // D7
          [196.00, 233.08, 293.66], // Gm
        ],
        bassline: [49.00, 65.41, 73.42, 49.00],
        melody: [392.00, 466.16, 587.33, 523.25, 466.16, 392.00],
      },
      prog: {
        // 7/8 Odd meter prog rock (B minor modal)
        chords: [
          [246.94, 293.66, 369.99], // Bm
          [220.00, 277.18, 329.63], // A
          [196.00, 246.94, 293.66], // G
          [185.00, 233.08, 277.18], // F#
        ],
        bassline: [61.74, 55.00, 49.00, 46.25],
        melody: [493.88, 554.37, 587.33, 739.99, 659.25, 587.33, 493.88],
      },
      galaxy: {
        // Fast 5/8 space rush (D minor / Bb / C / A7)
        chords: [
          [293.66, 349.23, 440.00], // Dm
          [233.08, 293.66, 349.23], // Bb
          [261.63, 329.63, 392.00], // C
          [220.00, 277.18, 329.63], // A
        ],
        bassline: [73.42, 58.27, 65.41, 55.00],
        melody: [587.33, 698.46, 880.00, 783.99, 698.46, 880.00, 1046.50, 880.00],
      },
      march: {
        // Cheerful kids march (G major - C - D - G)
        chords: [
          [196.00, 246.94, 293.66], // G
          [261.63, 329.63, 392.00], // C
          [293.66, 369.99, 440.00], // D
          [196.00, 246.94, 293.66], // G
        ],
        bassline: [49.00, 65.41, 73.42, 49.00],
        melody: [392.00, 493.88, 587.33, 659.25, 587.33, 493.88, 392.00, 293.66],
      },
      rock: {
        // High-energy driving J-Rock / Punk (Em - C - G - D)
        chords: [
          [164.81, 246.94, 329.63], // Em power chord
          [130.81, 196.00, 261.63], // C power chord
          [196.00, 293.66, 392.00], // G power chord
          [146.83, 220.00, 293.66], // D power chord
        ],
        bassline: [41.20, 32.70, 49.00, 36.71],
        melody: [329.63, 392.00, 493.88, 587.33, 659.25, 587.33, 493.88, 392.00],
      },
      jazz: {
        // Sophisticated swing & bebop (Dm7 - G7 - Cmaj7 - A7)
        chords: [
          [293.66, 349.23, 440.00, 523.25], // Dm7
          [196.00, 246.94, 293.66, 349.23], // G7
          [261.63, 329.63, 392.00, 493.88], // Cmaj7
          [220.00, 277.18, 329.63, 392.00], // A7
        ],
        bassline: [73.42, 49.00, 65.41, 55.00],
        melody: [523.25, 493.88, 440.00, 392.00, 349.23, 329.63, 293.66, 261.63],
      },
      edm: {
        // Massive festival anthems / Electro House (Am - F - C - G)
        chords: [
          [220.00, 261.63, 329.63, 440.00], // Am
          [174.61, 220.00, 261.63, 349.23], // F
          [261.63, 329.63, 392.00, 523.25], // C
          [196.00, 246.94, 293.66, 392.00], // G
        ],
        bassline: [55.00, 43.65, 65.41, 49.00],
        melody: [880.00, 783.99, 659.25, 587.33, 659.25, 783.99, 880.00, 1046.50],
      },
      retro: {
        // Nostalgic 8-bit chiptune gaming arpeggios
        chords: [
          [261.63, 329.63, 392.00], // C
          [220.00, 261.63, 329.63], // Am
          [174.61, 220.00, 261.63], // F
          [196.00, 246.94, 293.66], // G
        ],
        bassline: [65.41, 55.00, 43.65, 49.00],
        melody: [523.25, 659.25, 783.99, 1046.50, 783.99, 659.25, 587.33, 493.88],
      },
      ballad: {
        // Emotional heartfelt piano ballad (Fmaj7 - Em7 - Dm7 - C)
        chords: [
          [174.61, 220.00, 261.63, 329.63], // Fmaj7
          [164.81, 196.00, 246.94, 293.66], // Em7
          [146.83, 174.61, 220.00, 261.63], // Dm7
          [130.81, 164.81, 196.00, 261.63], // C
        ],
        bassline: [43.65, 41.20, 36.71, 32.70],
        melody: [440.00, 392.00, 329.63, 293.66, 329.63, 392.00, 440.00, 523.25],
      },
      metal: {
        // Heavy drop-D power riffs & dark harmonies
        chords: [
          [146.83, 220.00, 293.66], // D5
          [155.56, 233.08, 311.13], // Eb5 (Phrygian)
          [174.61, 261.63, 349.23], // F5
          [138.59, 207.65, 277.18], // C#5
        ],
        bassline: [36.71, 38.89, 43.65, 34.65],
        melody: [587.33, 622.25, 587.33, 523.25, 554.37, 587.33, 698.46, 587.33],
      },
      traditional: {
        // 和風伝統・祭り囃子ペンタトニック (Yo/In scale: D, F, G, A, C)
        chords: [
          [146.83, 220.00, 293.66], // D
          [174.61, 220.00, 261.63], // F
          [196.00, 261.63, 293.66], // G
          [220.00, 293.66, 349.23], // A
        ],
        bassline: [36.71, 43.65, 49.00, 55.00],
        melody: [587.33, 698.46, 783.99, 880.00, 1046.50, 880.00, 783.99, 587.33],
      },
      fusion: {
        // Neo City Pop & Shibuya-kei jazz fusion
        chords: [
          [174.61, 220.00, 261.63, 329.63], // Fmaj9
          [164.81, 196.00, 246.94, 293.66], // Em7
          [146.83, 174.61, 220.00, 261.63], // Dm9
          [196.00, 246.94, 293.66, 349.23], // G13
        ],
        bassline: [43.65, 41.20, 36.71, 49.00],
        melody: [659.25, 587.33, 523.25, 440.00, 493.88, 587.33, 659.25, 783.99],
      },
      marigold: {
        // 「Spring Garden」王道カノン進行 (D - A/C# - Bm - F#m - G - D/F# - Em7 - A7)
        chords: [
          [293.66, 369.99, 440.00], // D (D4, F#4, A4)
          [277.18, 329.63, 440.00], // A/C# (C#4, E4, A4)
          [246.94, 293.66, 369.99], // Bm (B3, D4, F#4)
          [220.00, 277.18, 369.99], // F#m (A3, C#4, F#4)
          [196.00, 246.94, 293.66], // G (G3, B3, D4)
          [185.00, 220.00, 293.66], // D/F# (F#3, A3, D4)
          [164.81, 196.00, 246.94, 293.66], // Em7 (E3, G3, B3, D4)
          [220.00, 277.18, 329.63, 392.00], // A7 (A3, C#4, E4, G4)
        ],
        bassline: [73.42, 69.30, 61.74, 46.25, 49.00, 46.25, 41.20, 55.00],
        melody: [
          369.99, 440.00, 493.88, 440.00, 369.99, 329.63, 293.66, 329.63,
          369.99, 440.00, 493.88, 440.00, 440.00, 493.88, 554.37, 587.33,
          587.33, 554.37, 493.88, 440.00, 493.88, 440.00, 369.99, 329.63,
          293.66, 329.63, 369.99, 329.63, 293.66, 329.63, 369.99, 440.00,
          392.00, 369.99, 329.63, 293.66, 329.63, 369.99, 392.00, 440.00,
          493.88, 440.00, 369.99, 329.63, 293.66, 293.66, 329.63, 369.99,
          392.00, 369.99, 329.63, 293.66, 329.63, 369.99, 392.00, 493.88,
          440.00, 369.99, 329.63, 293.66, 293.66, 293.66, 329.63, 293.66,
        ],
      },
      pansy: {
        // 「Spring Garden」王道カノン進行 (D - A/C# - Bm - F#m - G - D/F# - Em7 - A7)
        chords: [
          [293.66, 369.99, 440.00], // D (D4, F#4, A4)
          [277.18, 329.63, 440.00], // A/C# (C#4, E4, A4)
          [246.94, 293.66, 369.99], // Bm (B3, D4, F#4)
          [220.00, 277.18, 369.99], // F#m (A3, C#4, F#4)
          [196.00, 246.94, 293.66], // G (G3, B3, D4)
          [185.00, 220.00, 293.66], // D/F# (F#3, A3, D4)
          [164.81, 196.00, 246.94, 293.66], // Em7 (E3, G3, B3, D4)
          [220.00, 277.18, 329.63, 392.00], // A7 (A3, C#4, E4, G4)
        ],
        bassline: [73.42, 69.30, 61.74, 46.25, 49.00, 46.25, 41.20, 55.00],
        melody: [
          369.99, 440.00, 493.88, 440.00, 369.99, 329.63, 293.66, 329.63,
          369.99, 440.00, 493.88, 440.00, 440.00, 493.88, 554.37, 587.33,
          587.33, 554.37, 493.88, 440.00, 493.88, 440.00, 369.99, 329.63,
          293.66, 329.63, 369.99, 329.63, 293.66, 329.63, 369.99, 440.00,
          392.00, 369.99, 329.63, 293.66, 329.63, 369.99, 392.00, 440.00,
          493.88, 440.00, 369.99, 329.63, 293.66, 293.66, 329.63, 369.99,
          392.00, 369.99, 329.63, 293.66, 329.63, 369.99, 392.00, 493.88,
          440.00, 369.99, 329.63, 293.66, 293.66, 293.66, 329.63, 293.66,
        ],
      },
      homura: {
        // 「ファイアー」壮大なるロックバラード進行
        chords: [
          [155.56, 196.00, 233.08, 293.66], // Ebmaj7
          [174.61, 220.00, 261.63, 349.23], // F
          [146.83, 174.61, 220.00, 261.63], // Dm7
          [196.00, 233.08, 293.66, 392.00], // Gm
          [130.81, 155.56, 196.00, 233.08], // Cm7
          [174.61, 220.00, 261.63, 349.23], // F
          [116.54, 146.83, 174.61, 233.08], // Bb
          [146.83, 185.00, 220.00, 261.63], // D7
        ],
        bassline: [38.89, 43.65, 36.71, 49.00, 32.70, 43.65, 58.27, 36.71],
        melody: [
          587.33, 587.33, 523.25, 466.16, 440.00, 466.16, 523.25, 587.33,
          698.46, 587.33, 523.25, 466.16, 523.25, 587.33, 523.25, 466.16,
          392.00, 466.16, 523.25, 587.33, 622.25, 587.33, 523.25, 466.16,
          523.25, 587.33, 523.25, 466.16, 440.00, 466.16, 523.25, 466.16,
          466.16, 523.25, 587.33, 698.46, 622.25, 587.33, 523.25, 466.16,
          523.25, 587.33, 523.25, 466.16, 523.25, 587.33, 698.46, 783.99,
          698.46, 587.33, 523.25, 466.16, 587.33, 523.25, 466.16, 392.00,
          440.00, 466.16, 523.25, 587.33, 739.99, 783.99, 880.00, 783.99,
        ],
      },
      fire: {
        // 「ファイアー」壮大なるロックバラード進行
        chords: [
          [155.56, 196.00, 233.08, 293.66], // Ebmaj7
          [174.61, 220.00, 261.63, 349.23], // F
          [146.83, 174.61, 220.00, 261.63], // Dm7
          [196.00, 233.08, 293.66, 392.00], // Gm
          [130.81, 155.56, 196.00, 233.08], // Cm7
          [174.61, 220.00, 261.63, 349.23], // F
          [116.54, 146.83, 174.61, 233.08], // Bb
          [146.83, 185.00, 220.00, 261.63], // D7
        ],
        bassline: [38.89, 43.65, 36.71, 49.00, 32.70, 43.65, 58.27, 36.71],
        melody: [
          587.33, 587.33, 523.25, 466.16, 440.00, 466.16, 523.25, 587.33,
          698.46, 587.33, 523.25, 466.16, 523.25, 587.33, 523.25, 466.16,
          392.00, 466.16, 523.25, 587.33, 622.25, 587.33, 523.25, 466.16,
          523.25, 587.33, 523.25, 466.16, 440.00, 466.16, 523.25, 466.16,
          466.16, 523.25, 587.33, 698.46, 622.25, 587.33, 523.25, 466.16,
          523.25, 587.33, 523.25, 466.16, 523.25, 587.33, 698.46, 783.99,
          698.46, 587.33, 523.25, 466.16, 587.33, 523.25, 466.16, 392.00,
          440.00, 466.16, 523.25, 587.33, 739.99, 783.99, 880.00, 783.99,
        ],
      },
    };

    const theme = progressions[song.synthTheme] || progressions.pop;
    const beatsPerMeasure = song.timeSignature.startsWith('3') ? 3 : song.timeSignature.startsWith('6') ? 6 : song.timeSignature.startsWith('7') ? 7 : 4;
    const measureDuration = beatSec * beatsPerMeasure;
    const totalMeasures = Math.ceil(song.duration / measureDuration) + 1;

    while (
      this.lastScheduledMeasure < totalMeasures &&
      this.lastScheduledMeasure * measureDuration < lookaheadTime
    ) {
      const m = this.lastScheduledMeasure;
      const measureStartTime = m * measureDuration;

      const chordIndex = m % theme.chords.length;
      const currentChord = theme.chords[chordIndex];
      const rootBass = theme.bassline[chordIndex];

      // Schedule Bassline
      const bassTimes = beatsPerMeasure === 3
        ? [0, 1 * beatSec, 2 * beatSec]
        : beatsPerMeasure === 6
        ? [0, 1.5 * beatSec, 3 * beatSec, 4.5 * beatSec]
        : beatsPerMeasure === 7
        ? [0, 2 * beatSec, 4 * beatSec, 5.5 * beatSec]
        : [0, 0.75 * beatSec, 1.5 * beatSec, 2.5 * beatSec, 3.25 * beatSec];

      bassTimes.forEach((bOffset) => {
        const noteSongTime = measureStartTime + bOffset;
        if (noteSongTime < currentTime - 0.05 || noteSongTime >= song.duration) return;
        const targetCtxTime = this.startTime + noteSongTime;
        this.synthesizeSynthBass(targetCtxTime, rootBass, beatSec * 0.7);
      });

      // Schedule Polyphonic Chord Stabs
      const chordTimes = beatsPerMeasure === 3
        ? [0, beatSec, 2 * beatSec]
        : beatsPerMeasure === 6
        ? [0, 3 * beatSec]
        : beatsPerMeasure === 7
        ? [0, 2 * beatSec, 4 * beatSec]
        : [0.5 * beatSec, 1.5 * beatSec, 2.5 * beatSec, 3.5 * beatSec];

      chordTimes.forEach((cOffset) => {
        const noteSongTime = measureStartTime + cOffset;
        if (noteSongTime < currentTime - 0.05 || noteSongTime >= song.duration) return;
        const targetCtxTime = this.startTime + noteSongTime;

        currentChord.forEach((freq) => {
          this.synthesizeChordTone(targetCtxTime, freq, beatSec * 0.45);
        });
      });

      // Schedule Synth Melody Arpeggio
      const melodySubdivisions = beatsPerMeasure === 3 ? 3 : beatsPerMeasure === 6 ? 6 : beatsPerMeasure === 7 ? 7 : 8;
      const subDuration = measureDuration / melodySubdivisions;

      for (let s = 0; s < melodySubdivisions; s++) {
        const noteSongTime = measureStartTime + s * subDuration;
        if (noteSongTime < currentTime - 0.05 || noteSongTime >= song.duration) continue;
        const targetCtxTime = this.startTime + noteSongTime;

        const melodyFreq = theme.melody[(m * melodySubdivisions + s) % theme.melody.length];
        if (melodyFreq > 0) {
          this.synthesizeLeadNote(targetCtxTime, melodyFreq, subDuration * 0.88);
        }
      }

      this.lastScheduledMeasure++;
    }
  }

  private synthesizeSynthBass(targetTime: number, freq: number, duration: number) {
    const ctx = drumSynth.getContext();
    if (!ctx || !this.bgmGain) return;
    const safeStart = Math.max(targetTime, ctx.currentTime);

    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(freq, safeStart);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(320, safeStart);
    filter.frequency.exponentialRampToValueAtTime(90, safeStart + duration);

    gain.gain.setValueAtTime(0.24, safeStart);
    gain.gain.exponentialRampToValueAtTime(0.001, safeStart + duration);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.bgmGain);

    osc.start(safeStart);
    osc.stop(safeStart + duration + 0.05);

    this.synthNodes.push({
      stopTime: safeStart + duration + 0.05,
      stop: () => {
        try {
          osc.stop();
          osc.disconnect();
        } catch {}
      },
    });
  }

  private synthesizeChordTone(targetTime: number, freq: number, duration: number) {
    const ctx = drumSynth.getContext();
    if (!ctx || !this.bgmGain) return;
    const safeStart = Math.max(targetTime, ctx.currentTime);

    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, safeStart);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1100, safeStart);

    gain.gain.setValueAtTime(0.12, safeStart);
    gain.gain.exponentialRampToValueAtTime(0.001, safeStart + duration);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.bgmGain);

    osc.start(safeStart);
    osc.stop(safeStart + duration + 0.05);

    this.synthNodes.push({
      stopTime: safeStart + duration + 0.05,
      stop: () => {
        try {
          osc.stop();
          osc.disconnect();
        } catch {}
      },
    });
  }

  private synthesizeLeadNote(targetTime: number, freq: number, duration: number) {
    const ctx = drumSynth.getContext();
    if (!ctx || !this.bgmGain) return;
    const safeStart = Math.max(targetTime, ctx.currentTime);

    // Dual-oscillator lead synthesizer (warm pulse/saw + detuned sine) for clearly audible, vibrant melody
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc1.type = 'sawtooth';
    osc1.frequency.setValueAtTime(freq, safeStart);

    // Warm sub/fundamental layer with subtle chorusing detune (+3 cents)
    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(freq, safeStart);
    osc2.detune.setValueAtTime(4, safeStart);

    // Dynamic lowpass filter to let the melody cut through cleanly without harshness
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(Math.min(freq * 3.5, 4800), safeStart);
    filter.Q.value = 2.0;

    // Musical ADSR envelope for clear lead presence
    const attackTime = 0.015;
    const peakVolume = 0.38;
    gain.gain.setValueAtTime(0.0001, safeStart);
    gain.gain.linearRampToValueAtTime(peakVolume, safeStart + attackTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, safeStart + duration);

    osc1.connect(filter);
    osc2.connect(filter);
    filter.connect(gain);
    gain.connect(this.bgmGain);

    osc1.start(safeStart);
    osc2.start(safeStart);
    const stopTime = safeStart + duration + 0.06;
    osc1.stop(stopTime);
    osc2.stop(stopTime);

    this.synthNodes.push({
      stopTime,
      stop: () => {
        try {
          osc1.stop();
          osc2.stop();
          osc1.disconnect();
          osc2.disconnect();
        } catch {}
      },
    });
  }
}

export const musicEngine = new MusicEngine();
