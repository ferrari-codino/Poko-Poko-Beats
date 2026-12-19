import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  SongData,
  Difficulty,
  DrumPartId,
  RhythmNote,
  JudgmentType,
  ScoreState,
  JudgmentFeedback,
  PlayerSettings,
  RPGCoach,
  GrooveTimingType,
  CustomDrumKit,
  DeviceMode,
  AILevel,
} from '../types';
import { DrumSet } from './DrumSet';
import { MascotCharacter } from './MascotCharacter';
import { HitBurstEffect } from './HitBurstEffect';
import { DrumScoreLane } from './DrumScoreLane';
import { CoachInGameCheer } from './CoachInGameCheer';
import { AIBattleMiniDrumSet } from './AIBattleMiniDrumSet';
import { RPG_COACHES } from '../data/rpgCoaches';
import { getTierForLevel, getUnlockedPartsForLevel, getRPGLevelConfig, generateRPGLevelNotes } from '../data/rpgCurriculum';
import { musicEngine } from '../audio/musicEngine';
import { drumSynth } from '../audio/drumSynth';
import { rollAIJudgment, AI_LEVEL_PROFILES } from '../data/aiBattleConfig';
import { Pause, Play, RotateCcw, Volume2, Flame, Award, Music, Activity, Swords } from 'lucide-react';

interface GameScreenProps {
  song: SongData;
  difficulty: Difficulty;
  settings: PlayerSettings;
  rpgLevel?: number | null;
  userLevel?: number;
  deviceMode?: DeviceMode;
  customKit?: CustomDrumKit;
  aiBattleEnabled?: boolean;
  initialAILevel?: AILevel;
  onFinishGame: (finalScore: ScoreState, notes: RhythmNote[]) => void;
  onExit: () => void;
}

export const GameScreen: React.FC<GameScreenProps> = ({
  song,
  difficulty,
  settings,
  rpgLevel,
  userLevel,
  deviceMode = 'smartphone',
  customKit,
  aiBattleEnabled = false,
  initialAILevel,
  onFinishGame,
  onExit,
}) => {
  // AI Battle is strictly restricted to tablet mode only
  const isAIBattleActive = deviceMode === 'tablet' && Boolean(aiBattleEnabled);

  const [notes, setNotes] = useState<RhythmNote[]>([]);
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [songProgress, setSongProgress] = useState<number>(0);
  const [totalDuration, setTotalDuration] = useState<number>(song.duration);
  const [isPaused, setIsPaused] = useState<boolean>(false);
  const [feedbacks, setFeedbacks] = useState<JudgmentFeedback[]>([]);
  const [lastJudgment, setLastJudgment] = useState<JudgmentType | null>(null);

  // AI Battle Mode State
  const defaultAILevel: AILevel = (() => {
    if (initialAILevel) return initialAILevel;
    if (difficulty === 'easy') return 'beginner';
    if (difficulty === 'normal') return 'intermediate';
    if (difficulty === 'hard') return 'advanced';
    return 'master';
  })();

  const [selectedAILevel, setSelectedAILevel] = useState<AILevel>(defaultAILevel);
  const [aiLastHitPart, setAiLastHitPart] = useState<DrumPartId | null>(null);
  const [aiLastJudgment, setAiLastJudgment] = useState<JudgmentType | null>(null);
  const [aiScoreState, setAiScoreState] = useState<{
    score: number;
    combo: number;
    maxCombo: number;
    perfect: number;
    great: number;
    good: number;
    miss: number;
  }>({
    score: 0,
    combo: 0,
    maxCombo: 0,
    perfect: 0,
    great: 0,
    good: 0,
    miss: 0,
  });
  const aiProcessedNotesRef = useRef<Set<string>>(new Set());

  // RPG Progression & Dedicated Coach
  const rpgConfig = rpgLevel ? getRPGLevelConfig(rpgLevel) : null;
  const tier = rpgLevel ? getTierForLevel(rpgLevel) : 'beginner';
  const coach: RPGCoach = RPG_COACHES[tier];
  const unlockedParts = rpgLevel ? getUnlockedPartsForLevel(rpgLevel) : undefined;

  // Active BPM and Preview approach window
  // Level 1: BPM 60, previewSeconds 1.50s (超親切設計)
  const activeBpm = rpgConfig ? rpgConfig.bpm : song.bpm;
  const approachWindow = rpgConfig ? rpgConfig.previewSeconds : (settings.approachSpeed || 0.45);

  const [activeGlows, setActiveGlows] = useState<Record<DrumPartId, { glowIntensity: number; approachProgress: number; noteId?: string }>>({
    kick: { glowIntensity: 0, approachProgress: 0 },
    snare: { glowIntensity: 0, approachProgress: 0 },
    hihatClosed: { glowIntensity: 0, approachProgress: 0 },
    hihatOpen: { glowIntensity: 0, approachProgress: 0 },
    tomHigh: { glowIntensity: 0, approachProgress: 0 },
    tomLow: { glowIntensity: 0, approachProgress: 0 },
    tomFloor: { glowIntensity: 0, approachProgress: 0 },
    crash: { glowIntensity: 0, approachProgress: 0 },
    ride: { glowIntensity: 0, approachProgress: 0 },
  });

  const [scoreState, setScoreState] = useState<ScoreState>({
    score: 0,
    combo: 0,
    maxCombo: 0,
    perfect: 0,
    great: 0,
    good: 0,
    miss: 0,
    totalNotes: song.difficulties[difficulty].notes.length,
    accuracy: 100,
    grooveGauge: 0,
    isFever: false,
    grooveStats: {
      rushCount: 0,
      justCount: 0,
      laybackCount: 0,
      avgOffsetMs: 0,
      timingType: 'just',
    },
  });

  const [grooveBadge, setGrooveBadge] = useState<{ label: string; color: string; offsetMs: number } | null>(null);

  // Reference to current active notes for the game loop
  const notesRef = useRef<RhythmNote[]>([]);
  const scoreStateRef = useRef<ScoreState>(scoreState);
  scoreStateRef.current = scoreState;
  const updateNotesAndGlowsRef = useRef<(time: number) => void>(() => {});
  const handleSongCompleteRef = useRef<() => void>(() => {});

  const buildActiveNotes = useCallback(() => {
    if (rpgLevel && rpgConfig) {
      return generateRPGLevelNotes(rpgLevel, rpgConfig, song).map((n) => ({
        ...n,
        hit: false,
        missed: false,
      }));
    }
    return song.difficulties[difficulty].notes.map((n, idx) => ({
      ...n,
      id: `note-${idx}-${n.part}-${n.time.toFixed(3)}`,
      hit: false,
      missed: false,
    }));
  }, [song, difficulty, rpgLevel, rpgConfig]);

  // Initialize and start song
  useEffect(() => {
    const rawNotes = buildActiveNotes();

    notesRef.current = rawNotes;
    setNotes(rawNotes);
    setCurrentTime(0);
    setSongProgress(0);
    setScoreState((prev) => ({
      ...prev,
      totalNotes: rawNotes.length,
    }));

    // Apply audio settings (preserved even if AudioContext initializes lazily)
    drumSynth.setVolumes(settings.masterVolume, settings.drumVolume);
    musicEngine.setBgmVolume(settings.musicVolume);
    drumSynth.unlockAudio();

    // Prepare effective song with custom BPM and duration for RPG curriculum
    const effectiveDuration =
      rpgLevel && rawNotes.length > 0
        ? Math.ceil(Math.max(...rawNotes.map((n) => n.time)) + 2.5)
        : song.duration;
    setTotalDuration(effectiveDuration);

    const effectiveSong: SongData = {
      ...song,
      bpm: activeBpm,
      duration: effectiveDuration,
    };

    // Start playback
    musicEngine.startSong(
      effectiveSong,
      difficulty,
      (time, progress) => {
        setCurrentTime(time);
        setSongProgress(progress);
        updateNotesAndGlowsRef.current(time);
      },
      () => {
        // Song completed
        handleSongCompleteRef.current();
      },
      settings.audioOffsetMs / 1000
    );

    return () => {
      musicEngine.stop();
    };
  }, [song, difficulty, rpgLevel, activeBpm, buildActiveNotes]);

  // Dynamic hit detection window & miss threshold calculation
  const getTimingWindows = useCallback(() => {
    if (rpgLevel === 1) {
      return { hitTolerance: 0.35, missThreshold: 0.38, perfect: 0.18, great: 0.28, good: 0.35 };
    }
    if (rpgLevel && rpgLevel <= 5) {
      return { hitTolerance: 0.26, missThreshold: 0.29, perfect: 0.10, great: 0.18, good: 0.26 };
    }
    if (rpgLevel && rpgLevel <= 15) {
      return { hitTolerance: 0.22, missThreshold: 0.25, perfect: 0.08, great: 0.15, good: 0.22 };
    }
    // By difficulty
    if (difficulty === 'easy') {
      return { hitTolerance: 0.26, missThreshold: 0.29, perfect: 0.09, great: 0.17, good: 0.26 };
    }
    if (difficulty === 'normal') {
      return { hitTolerance: 0.20, missThreshold: 0.23, perfect: 0.065, great: 0.13, good: 0.20 };
    }
    if (difficulty === 'hard') {
      return { hitTolerance: 0.16, missThreshold: 0.18, perfect: 0.048, great: 0.095, good: 0.16 };
    }
    // expert / master
    return { hitTolerance: 0.13, missThreshold: 0.15, perfect: 0.038, great: 0.075, good: 0.13 };
  }, [rpgLevel, difficulty]);

  // Check for missed notes and update visual approach glow
  const updateNotesAndGlows = useCallback(
    (time: number) => {
      const { missThreshold } = getTimingWindows();
      const effectiveTime = time + settings.audioOffsetMs / 1000;

      const updatedGlows: Record<DrumPartId, { glowIntensity: number; approachProgress: number; noteId?: string }> = {
        kick: { glowIntensity: 0, approachProgress: 0 },
        snare: { glowIntensity: 0, approachProgress: 0 },
        hihatClosed: { glowIntensity: 0, approachProgress: 0 },
        hihatOpen: { glowIntensity: 0, approachProgress: 0 },
        tomHigh: { glowIntensity: 0, approachProgress: 0 },
        tomLow: { glowIntensity: 0, approachProgress: 0 },
        tomFloor: { glowIntensity: 0, approachProgress: 0 },
        crash: { glowIntensity: 0, approachProgress: 0 },
        ride: { glowIntensity: 0, approachProgress: 0 },
      };

      let hasMissed = false;
      const isCompact = settings.drumLayout === 'compact';
      const mapToCompact = (p: DrumPartId): DrumPartId => {
        if (isCompact) {
          if (p === 'tomHigh' || p === 'tomLow' || p === 'tomFloor') return 'snare';
          if (p === 'hihatOpen') return 'hihatClosed';
          if (p === 'ride') return 'crash';
        }
        return p;
      };

      notesRef.current.forEach((n) => {
        if (n.hit || n.missed) return;

        const effectivePart = mapToCompact(n.part);
        const timeDiff = n.time - effectiveTime;

        // Approaching note: show contracting ring according to approachWindow (e.g. 1.5s for Lv.1)
        if (timeDiff > 0 && timeDiff <= approachWindow) {
          const approach = 1 - timeDiff / approachWindow;
          if (approach > (updatedGlows[effectivePart]?.approachProgress || 0)) {
            updatedGlows[effectivePart] = {
              glowIntensity: approach * 0.4,
              approachProgress: approach,
              noteId: n.id,
            };
          }
        }

        // Active hit window (at beat): intense glowing light
        if (Math.abs(timeDiff) <= 0.09) {
          const intensity = 1 - Math.abs(timeDiff) / 0.09;
          updatedGlows[effectivePart] = {
            glowIntensity: Math.max(updatedGlows[effectivePart].glowIntensity, intensity),
            approachProgress: 1,
            noteId: n.id,
          };
        }

        // Note passed without being tapped: MISS
        if (timeDiff < -missThreshold) {
          n.missed = true;
          n.judgment = 'MISS';
          hasMissed = true;
          triggerFeedback('MISS', effectivePart, undefined);
        }
      });

      setActiveGlows(updatedGlows);

      if (hasMissed) {
        handleScoreUpdate('MISS', 0);
      }

      // ---------------------------------------------------------
      // AI DRUMMER PERFORMANCE EVALUATION (AI対戦の自動演奏)
      // ---------------------------------------------------------
      if (isAIBattleActive) {
        notesRef.current.forEach((n) => {
          if (!aiProcessedNotesRef.current.has(n.id) && effectiveTime >= n.time - 0.02) {
            aiProcessedNotesRef.current.add(n.id);
            const aiJdg = rollAIJudgment(selectedAILevel);
            setAiLastHitPart(n.part);
            setAiLastJudgment(aiJdg);

            setAiScoreState((prev) => {
              const isHit = aiJdg !== 'MISS';
              const newCombo = isHit ? prev.combo + 1 : 0;
              const newMaxCombo = Math.max(prev.maxCombo, newCombo);
              const pts = aiJdg === 'PERFECT' ? 1000 : aiJdg === 'GREAT' ? 700 : aiJdg === 'GOOD' ? 400 : 0;
              const comboBonus = Math.min(newCombo * 10, 200);
              return {
                ...prev,
                score: prev.score + pts + (isHit ? comboBonus : 0),
                combo: newCombo,
                maxCombo: newMaxCombo,
                perfect: prev.perfect + (aiJdg === 'PERFECT' ? 1 : 0),
                great: prev.great + (aiJdg === 'GREAT' ? 1 : 0),
                good: prev.good + (aiJdg === 'GOOD' ? 1 : 0),
                miss: prev.miss + (aiJdg === 'MISS' ? 1 : 0),
              };
            });
          }
        });
      }
    },
    [approachWindow, settings.audioOffsetMs, settings.drumLayout, rpgLevel, isAIBattleActive, selectedAILevel, getTimingWindows]
  );

  updateNotesAndGlowsRef.current = updateNotesAndGlows;

  const triggerFeedback = (type: JudgmentType, part: DrumPartId, offsetMs?: number) => {
    let exclamation: string | undefined = undefined;
    const currentCombo = scoreStateRef.current.combo;
    const isFever = scoreStateRef.current.isFever;

    if (type === 'PERFECT') {
      if (isFever) {
        const feverPraise = ['FEVER RUSH! 🔥', 'ULTRA COOL! ⚡', 'RAINBOW BEAT! 🌈', 'MAX GROOVE! 👑'];
        exclamation = feverPraise[Math.floor(Math.random() * feverPraise.length)];
      } else if (currentCombo >= 25) {
        const godPraise = ['UNBELIEVABLE! 👑', 'PERFECT BEAT! 🌟', 'GODLIKE! 🔥', 'LEGENDARY! ✨'];
        exclamation = godPraise[Math.floor(Math.random() * godPraise.length)];
      } else if (currentCombo >= 10) {
        const highPraise = ['FANTASTIC! 💫', 'SUPERB! 🌟', 'AWESOME! 🔥', 'AMAZING! 💥'];
        exclamation = highPraise[Math.floor(Math.random() * highPraise.length)];
      } else {
        const normPraise = ['COOL! ✨', 'PERFECT! 🌟', 'NICE GROOVE! 🎵', 'GREAT BEAT! 🥁'];
        exclamation = normPraise[Math.floor(Math.random() * normPraise.length)];
      }
      drumSynth.playSparkleChime();
    } else if (type === 'GREAT') {
      const greatPraise = ['COOL! ✨', 'AWESOME! 🔥', 'GROOVY! 🎷', 'NICE HIT! 💥'];
      exclamation = greatPraise[Math.floor(Math.random() * greatPraise.length)];
    } else if (type === 'GOOD') {
      if (Math.random() > 0.5) {
        exclamation = 'GOOD! 🎶';
      }
    }

    setLastJudgment(type);

    const newFeedback: JudgmentFeedback = {
      id: `fb-${Date.now()}-${Math.random()}`,
      type,
      offsetMs,
      part,
      combo: scoreStateRef.current.combo,
      exclamation,
      isFever,
    };

    setFeedbacks((prev) => [...prev.slice(-3), newFeedback]);

    setTimeout(() => {
      setFeedbacks((prev) => prev.filter((f) => f.id !== newFeedback.id));
    }, 850);
  };

  const handleScoreUpdate = (judgment: JudgmentType, offsetMs: number) => {
    setScoreState((prev) => {
      const isMiss = judgment === 'MISS';
      const newCombo = isMiss ? 0 : prev.combo + 1;
      const newMaxCombo = Math.max(prev.maxCombo, newCombo);

      // Multipliers based on combo and fever
      const comboMultiplier = 1 + Math.min(2, Math.floor(newCombo / 15) * 0.25);
      const feverMultiplier = prev.isFever ? 1.5 : 1.0;

      // Base scores scaled to 1/10 (PERFECT: 100, GREAT: 70, GOOD: 40)
      let pts = 0;
      if (judgment === 'PERFECT') pts = 100 * comboMultiplier * feverMultiplier;
      else if (judgment === 'GREAT') pts = 70 * comboMultiplier * feverMultiplier;
      else if (judgment === 'GOOD') pts = 40 * feverMultiplier;

      const newPerfect = prev.perfect + (judgment === 'PERFECT' ? 1 : 0);
      const newGreat = prev.great + (judgment === 'GREAT' ? 1 : 0);
      const newGood = prev.good + (judgment === 'GOOD' ? 1 : 0);
      const newMiss = prev.miss + (judgment === 'MISS' ? 1 : 0);
      const processedNotes = newPerfect + newGreat + newGood + newMiss;

      // Accuracy calculation
      const accScore = (newPerfect * 100 + newGreat * 70 + newGood * 40) / Math.max(1, processedNotes);
      const accuracy = Math.min(100, Math.max(0, accScore));

      // Groove Gauge calculation
      const gaugeGain = isMiss ? -15 : judgment === 'PERFECT' ? 8 : 4;
      const newGauge = Math.max(0, Math.min(100, prev.grooveGauge + gaugeGain));
      const isFever = newGauge >= 100 || (prev.isFever && newGauge > 25);

      // 2. GROOVE ANALYZER (Timing Feel: Rush / Pocket / Layback calculation)
      const prevGroove = prev.grooveStats || {
        rushCount: 0,
        justCount: 0,
        laybackCount: 0,
        avgOffsetMs: 0,
        timingType: 'just' as GrooveTimingType,
      };

      let newRush = prevGroove.rushCount;
      let newJust = prevGroove.justCount;
      let newLayback = prevGroove.laybackCount;
      let newAvgOffset = prevGroove.avgOffsetMs;

      if (!isMiss) {
        if (offsetMs < -14) {
          newRush++;
          setGrooveBadge({ label: '前ノリ (Rush)', color: 'text-pink-400 border-pink-500/40 bg-pink-950/70', offsetMs });
        } else if (offsetMs > 14) {
          newLayback++;
          setGrooveBadge({ label: '後ノリ (Layback)', color: 'text-cyan-400 border-cyan-500/40 bg-cyan-950/70', offsetMs });
        } else {
          newJust++;
          setGrooveBadge({ label: 'ジャスト (Pocket)', color: 'text-amber-300 border-amber-500/40 bg-amber-950/70', offsetMs });
        }
        setTimeout(() => setGrooveBadge(null), 550);

        const totalValid = newRush + newJust + newLayback;
        newAvgOffset = Math.round((prevGroove.avgOffsetMs * (totalValid - 1) + offsetMs) / totalValid);
      }

      const timingType: GrooveTimingType =
        newJust >= newRush && newJust >= newLayback
          ? 'just'
          : newRush > newLayback
          ? 'rush'
          : 'layback';

      return {
        score: prev.score + Math.round(pts),
        combo: newCombo,
        maxCombo: newMaxCombo,
        perfect: newPerfect,
        great: newGreat,
        good: newGood,
        miss: newMiss,
        totalNotes: prev.totalNotes,
        accuracy: Number(accuracy.toFixed(1)),
        grooveGauge: newGauge,
        isFever,
        grooveStats: {
          rushCount: newRush,
          justCount: newJust,
          laybackCount: newLayback,
          avgOffsetMs: newAvgOffset,
          timingType,
        },
      };
    });
  };

  // User drum hit event handler
  const handleDrumHit = useCallback(
    (part: DrumPartId, hitTime: number) => {
      const currentAudioTime = musicEngine.getCurrentTime() + settings.audioOffsetMs / 1000;

      const { hitTolerance, perfect, great, good } = getTimingWindows();
      const isCompact = settings.drumLayout === 'compact';
      const isPartMatch = (notePart: DrumPartId, hitPart: DrumPartId) => {
        if (notePart === hitPart) return true;
        if (isCompact) {
          if (hitPart === 'snare' && (notePart === 'tomHigh' || notePart === 'tomLow' || notePart === 'tomFloor')) return true;
          if (hitPart === 'hihatClosed' && notePart === 'hihatOpen') return true;
          if (hitPart === 'crash' && notePart === 'ride') return true;
        } else {
          // Hi-hats open & closed flexibility across modes
          if ((notePart === 'hihatClosed' && hitPart === 'hihatOpen') || (notePart === 'hihatOpen' && hitPart === 'hihatClosed')) return true;
          // Crash & ride interchangeability on Easy
          if (difficulty === 'easy' && ((notePart === 'crash' && hitPart === 'ride') || (notePart === 'ride' && hitPart === 'crash'))) return true;
        }
        return false;
      };

      const candidateNotes = notesRef.current.filter(
        (n) => isPartMatch(n.part, part) && !n.hit && !n.missed && Math.abs(n.time - currentAudioTime) <= hitTolerance
      );

      if (candidateNotes.length > 0) {
        // Sort by closest time
        candidateNotes.sort((a, b) => Math.abs(a.time - currentAudioTime) - Math.abs(b.time - currentAudioTime));
        const targetNote = candidateNotes[0];

        const diffSec = currentAudioTime - targetNote.time;
        const diffMs = Math.round(diffSec * 1000);
        const absDiff = Math.abs(diffSec);

        let judgment: JudgmentType = 'GOOD';
        if (absDiff <= perfect) {
          judgment = 'PERFECT';
        } else if (absDiff <= great) {
          judgment = 'GREAT';
        } else if (absDiff <= good) {
          judgment = 'GOOD';
        }

        targetNote.hit = true;
        targetNote.judgment = judgment;
        targetNote.hitTimeDiff = diffMs;

        triggerFeedback(judgment, part, diffMs);
        handleScoreUpdate(judgment, diffMs);
      }
    },
    [settings.audioOffsetMs, settings.drumLayout, rpgLevel, difficulty, getTimingWindows]
  );

  const handleSongComplete = () => {
    musicEngine.stop();
    onFinishGame(scoreStateRef.current, notesRef.current);
  };
  handleSongCompleteRef.current = handleSongComplete;

  const togglePause = () => {
    if (isPaused) {
      drumSynth.unlockAudio();
      musicEngine.resume();
      setIsPaused(false);
    } else {
      musicEngine.pause();
      setIsPaused(true);
    }
  };

  const handleRestart = () => {
    musicEngine.stop();
    drumSynth.unlockAudio();
    setIsPaused(false);
    setCurrentTime(0);
    setSongProgress(0);
    setFeedbacks([]);
    setLastJudgment(null);
    setGrooveBadge(null);
    setActiveGlows({
      kick: { glowIntensity: 0, approachProgress: 0 },
      snare: { glowIntensity: 0, approachProgress: 0 },
      hihatClosed: { glowIntensity: 0, approachProgress: 0 },
      hihatOpen: { glowIntensity: 0, approachProgress: 0 },
      tomHigh: { glowIntensity: 0, approachProgress: 0 },
      tomLow: { glowIntensity: 0, approachProgress: 0 },
      tomFloor: { glowIntensity: 0, approachProgress: 0 },
      crash: { glowIntensity: 0, approachProgress: 0 },
      ride: { glowIntensity: 0, approachProgress: 0 },
    });
    aiProcessedNotesRef.current.clear();
    setAiLastHitPart(null);
    setAiLastJudgment(null);
    setAiScoreState({
      score: 0,
      combo: 0,
      maxCombo: 0,
      perfect: 0,
      great: 0,
      good: 0,
      miss: 0,
    });
    const rawNotes = buildActiveNotes();
    notesRef.current = rawNotes;
    setNotes(rawNotes);
    setScoreState({
      score: 0,
      combo: 0,
      maxCombo: 0,
      perfect: 0,
      great: 0,
      good: 0,
      miss: 0,
      totalNotes: rawNotes.length,
      accuracy: 100,
      grooveGauge: 0,
      isFever: false,
      grooveStats: {
        rushCount: 0,
        justCount: 0,
        laybackCount: 0,
        avgOffsetMs: 0,
        timingType: 'just',
      },
    });
    const effectiveDuration =
      rpgLevel && rawNotes.length > 0
        ? Math.ceil(Math.max(...rawNotes.map((n) => n.time)) + 2.5)
        : song.duration;
    setTotalDuration(effectiveDuration);
    const effectiveSong: SongData = {
      ...song,
      bpm: activeBpm,
      duration: effectiveDuration,
    };
    musicEngine.startSong(
      effectiveSong,
      difficulty,
      (time, progress) => {
        setCurrentTime(time);
        setSongProgress(progress);
        updateNotesAndGlowsRef.current(time);
      },
      () => {
        handleSongCompleteRef.current();
      },
      settings.audioOffsetMs / 1000
    );
  };

  const getDifficultyBadgeColor = (diff: Difficulty) => {
    switch (diff) {
      case 'easy':
        return 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40';
      case 'normal':
        return 'bg-sky-500/20 text-sky-300 border-sky-500/40';
      case 'hard':
        return 'bg-amber-500/20 text-amber-300 border-amber-500/40';
      case 'master':
        return 'bg-purple-500/20 text-purple-300 border-purple-500/40';
    }
  };

  return (
    <div className="relative w-full h-full min-h-0 flex flex-col justify-between p-1.5 sm:p-4 bg-slate-950 select-none overflow-y-auto overflow-x-hidden">
      {/* TOP HUD BAR */}
      <div className="w-full max-w-lg mx-auto flex flex-col gap-1.5 z-20">
        {/* LEVEL STATUS ROW: USER LEVEL (ALWAYS DISPLAYED) & ACTIVE GAME LEVEL (DURING PLAY) */}
        <div className="flex items-center justify-between px-3 py-1.5 rounded-2xl bg-slate-900/95 border border-slate-800 shadow-md">
          {/* USER LEVEL (常時表示) */}
          <div className="flex items-center gap-1.5">
            <span className="flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-gradient-to-r from-amber-500/20 to-amber-600/20 text-amber-300 border border-amber-400/60 text-xs font-black tracking-tight shadow-sm">
              <span className="text-sm">👑</span>
              <span>USER Lv.{userLevel ?? 1}</span>
            </span>
          </div>

          {/* GAME LEVEL (プレイ中表示) */}
          <div className="flex items-center gap-2">
            {rpgLevel ? (
              <div className="flex items-center gap-1.5">
                <span className="flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-gradient-to-r from-pink-500/30 to-purple-500/30 text-pink-200 border border-pink-400/60 text-xs font-black tracking-tight shadow-sm animate-pulse">
                  <span className="text-xs">🎯</span>
                  <span>GAME Lv.{rpgLevel}</span>
                </span>
                <span className="hidden sm:inline text-[10px] text-slate-300 font-bold max-w-[130px] truncate">
                  {rpgConfig?.title.replace(/Lv\.\d+\s*/, '')}
                </span>
                <span className="px-2 py-0.5 rounded bg-amber-400 text-slate-950 text-[10px] font-black font-mono shadow">
                  光の予告: {approachWindow.toFixed(1)}秒前
                </span>
              </div>
            ) : (
              <div className="flex items-center gap-1.5 text-xs font-bold">
                <span className="px-2 py-0.5 rounded-full bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 font-black">
                  🎮 FREE PLAY
                </span>
                <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-300 text-[10px] font-mono">
                  光の予告: {approachWindow.toFixed(1)}秒前
                </span>
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between bg-slate-900/90 backdrop-blur-md px-3 py-2 rounded-2xl border border-slate-800 shadow-xl">
          {/* Song Info & Tempo / Time Signature Badge */}
          <div className="flex flex-col">
            <div className="flex items-center gap-2">
              <span className="font-black text-sm sm:text-base text-slate-100 truncate max-w-[140px] sm:max-w-[180px]">
                {song.title}
              </span>
              <span
                className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full border ${getDifficultyBadgeColor(
                  difficulty
                )}`}
              >
                {difficulty}
              </span>
            </div>
            {/* Required BPM & Time Signature Display */}
            <div className="flex items-center gap-2 mt-0.5 text-xs text-slate-400">
              <span className="flex items-center gap-1 font-mono text-amber-400 font-bold">
                <Activity className="w-3.5 h-3.5 animate-pulse text-amber-400" />
                {activeBpm} BPM
              </span>
              <span className="text-slate-600">•</span>
              <span className="font-mono text-cyan-400 font-bold bg-cyan-950/60 px-1.5 py-0.2 rounded border border-cyan-800/40">
                拍子: {song.timeSignature}
              </span>
            </div>
          </div>

          {/* Score & Combo */}
          <div className="flex items-center gap-3">
            <div className="text-right">
              <div className="text-xs font-medium text-slate-400">SCORE</div>
              <div className="text-xl sm:text-2xl font-black font-mono tracking-tight text-amber-400 leading-none">
                {scoreState.score.toLocaleString()}
              </div>
            </div>

            {/* Pause button */}
            <button
              id="pause-game-btn"
              onClick={togglePause}
              className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 active:scale-95 text-slate-300 border border-slate-700 transition"
              aria-label="Pause Game"
            >
              <Pause className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* SONG PROGRESS & GROOVE GAUGE */}
        <div className="grid grid-cols-2 gap-2">
          {/* Song Progress */}
          <div className="bg-slate-900/80 px-2.5 py-1.5 rounded-xl border border-slate-800/80 flex flex-col justify-center">
            <div className="flex justify-between text-[10px] text-slate-400 font-mono mb-1">
              <span>TIME</span>
              <span>
                {Math.floor(currentTime)}s / {totalDuration}s
              </span>
            </div>
            <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-cyan-500 to-blue-500 rounded-full transition-all duration-100"
                style={{ width: `${songProgress * 100}%` }}
              />
            </div>
          </div>

          {/* Groove Gauge / Fever Meter */}
          <div
            className={`px-2.5 py-1.5 rounded-xl border flex flex-col justify-center transition-all ${
              scoreState.isFever
                ? 'bg-amber-950/60 border-amber-500/80 shadow-[0_0_15px_rgba(245,158,11,0.3)] animate-pulse'
                : 'bg-slate-900/80 border-slate-800/80'
            }`}
          >
            <div className="flex justify-between items-center text-[10px] font-bold mb-1">
              <span className={`flex items-center gap-1 ${scoreState.isFever ? 'text-amber-300' : 'text-slate-400'}`}>
                {scoreState.isFever && <Flame className="w-3 h-3 text-amber-400 animate-bounce" />}
                {scoreState.isFever ? 'FEVER x1.5!' : 'GROOVE GAUGE'}
              </span>
              <span className="font-mono text-slate-300">{scoreState.accuracy}% ACC</span>
            </div>
            <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-150 ${
                  scoreState.isFever
                    ? 'bg-gradient-to-r from-amber-400 via-rose-500 to-amber-300'
                    : 'bg-gradient-to-r from-emerald-500 to-cyan-500'
                }`}
                style={{ width: `${scoreState.grooveGauge}%` }}
              />
            </div>
          </div>
        </div>

        {/* AUTHENTIC SCROLLING DRUM SCORE LANE (五線譜ドラムレーン) */}
        <DrumScoreLane
          notes={notes}
          currentTime={currentTime}
          bpm={activeBpm}
          timeSignature={song.timeSignature}
          speedMultiplier={settings.scrollSpeed || 1.0}
          upcomingNotePart={
            notes.find((n) => !n.hit && !n.missed && n.time >= currentTime && n.time <= currentTime + approachWindow)?.part || null
          }
        />
      </div>

      {/* DEDICATED COACH ENCOURAGEMENT (画面右上でプレイヤーをやさしく励ます) */}
      <div className="absolute top-16 sm:top-20 right-2 sm:right-4 z-30">
        <CoachInGameCheer
          coach={coach}
          combo={scoreState.combo}
          isFever={scoreState.isFever}
          lastJudgmentType={lastJudgment}
          rpgLevel={rpgLevel ?? undefined}
        />
      </div>

      {/* CENTER STAGE: 3D-ANGLED DRUM SET & AI BATTLE MINI DRUM SET (画面最適化＆高占有率) */}
      <div className={`relative flex-1 min-h-0 w-full max-w-7xl mx-auto flex ${isAIBattleActive ? 'flex-col lg:flex-row items-center justify-center gap-3' : 'items-center justify-center'} my-0.5 px-1 sm:px-3`}>
        {/* Flashy Judgment, Combo & English Exclamations Feedback */}
        <HitBurstEffect
          feedbacks={feedbacks}
          combo={scoreState.combo}
          isFever={scoreState.isFever}
        />

        {/* 2. REAL-TIME GROOVE ANALYZER POPUP */}
        {grooveBadge && (
          <div className="absolute top-1 left-1/2 -translate-x-1/2 z-30 pointer-events-none animate-in fade-in zoom-in-95 duration-100">
            <div className={`px-2.5 py-0.5 rounded-full border text-[10px] sm:text-xs font-mono font-black shadow-lg flex items-center gap-1.5 ${grooveBadge.color}`}>
              <span>{grooveBadge.label}</span>
              <span className="opacity-80">({grooveBadge.offsetMs > 0 ? `+${grooveBadge.offsetMs}` : grooveBadge.offsetMs}ms)</span>
            </div>
          </div>
        )}

        {/* MAIN 3D ANGLED REAL DRUM SET (プレイヤー用ドラムセット) */}
        <div className={`relative flex-1 w-full flex items-center justify-center ${isAIBattleActive ? 'max-w-4xl' : 'max-w-5xl'} ${deviceMode === 'smartphone' ? 'pb-8 sm:pb-0' : ''}`}>
          <DrumSet
            onDrumHit={handleDrumHit}
            activeGlowingParts={activeGlows}
            showKeyHints={settings.showKeyHints}
            hapticsEnabled={settings.hapticsEnabled}
            drumLayout={settings.drumLayout || 'standard'}
            padScale={settings.padScale || 'normal'}
            unlockedParts={unlockedParts}
            customKit={customKit}
            deviceMode={deviceMode}
            prepareTargetPart={
              (() => {
                const nextNote = notes.find((n) => !n.hit && !n.missed && n.time >= currentTime && n.time <= currentTime + approachWindow);
                if (!nextNote) return null;
                if (settings.drumLayout === 'compact') {
                  if (nextNote.part === 'tomHigh' || nextNote.part === 'tomLow' || nextNote.part === 'tomFloor') return 'snare';
                  if (nextNote.part === 'hihatOpen') return 'hihatClosed';
                  if (nextNote.part === 'ride') return 'crash';
                }
                return nextNote.part;
              })()
            }
          />
        </div>

        {/* AI BATTLE MINI DRUM SET (タブレット専用AI対戦モード時のみ表示) */}
        {isAIBattleActive && (
          <div className="w-full lg:w-72 flex flex-col items-center justify-center z-20 animate-in fade-in slide-in-from-right-4 duration-300">
            {/* Live Battle Score Lead Indicator */}
            <div className="w-full flex items-center justify-between px-3 py-1 mb-1 rounded-xl bg-slate-900/90 border border-slate-800 text-xs shadow-md">
              <div className="flex items-center gap-1 font-bold text-slate-300 text-[11px]">
                <Swords className="w-3.5 h-3.5 text-rose-400 animate-pulse" />
                <span>VS AIスコア差</span>
              </div>
              <div
                className={`font-mono font-black text-xs px-2 py-0.5 rounded-full ${
                  scoreState.score >= aiScoreState.score
                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                    : 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                }`}
              >
                {scoreState.score >= aiScoreState.score
                  ? `+${(scoreState.score - aiScoreState.score).toLocaleString()}pt リード`
                  : `-${(aiScoreState.score - scoreState.score).toLocaleString()}pt ビハインド`}
              </div>
            </div>

            {/* AI Level Selector Chips */}
            <div className="w-full flex items-center justify-between gap-1 mb-1.5 px-1">
              {(['beginner', 'intermediate', 'advanced', 'master'] as AILevel[]).map((lvl) => {
                const profile = AI_LEVEL_PROFILES[lvl];
                const isActive = selectedAILevel === lvl;
                return (
                  <button
                    key={lvl}
                    type="button"
                    onClick={() => setSelectedAILevel(lvl)}
                    className={`flex-1 py-1 px-1 rounded-lg text-[9px] font-bold border transition-all text-center truncate ${
                      isActive
                        ? 'bg-rose-500 text-white border-rose-400 shadow-md scale-102'
                        : 'bg-slate-900/80 text-slate-400 border-slate-800 hover:text-slate-200'
                    }`}
                  >
                    {profile.title}
                  </button>
                );
              })}
            </div>

            {/* Mini Drum Set Component */}
            <div className="w-full">
              <AIBattleMiniDrumSet
                aiLevel={selectedAILevel}
                aiState={{
                  score: aiScoreState.score,
                  combo: aiScoreState.combo,
                  maxCombo: aiScoreState.maxCombo,
                  perfect: aiScoreState.perfect,
                  great: aiScoreState.great,
                  good: aiScoreState.good,
                  miss: aiScoreState.miss,
                  accuracy:
                    aiScoreState.perfect + aiScoreState.great + aiScoreState.good + aiScoreState.miss > 0
                      ? Math.round(
                          ((aiScoreState.perfect + aiScoreState.great * 0.8 + aiScoreState.good * 0.5) /
                            (aiScoreState.perfect + aiScoreState.great + aiScoreState.good + aiScoreState.miss)) *
                            100
                        )
                      : 100,
                  activePart: aiLastHitPart,
                  lastJudgment: aiLastJudgment,
                }}
                playerScore={scoreState.score}
                playerCombo={scoreState.combo}
                isFever={scoreState.isFever}
                aiScore={aiScoreState.score}
                aiCombo={aiScoreState.combo}
                lastHitPart={aiLastHitPart}
                lastJudgment={aiLastJudgment}
                deviceMode={deviceMode}
              />
            </div>
          </div>
        )}
      </div>

      {/* BOTTOM FOOTER INFO (スマホでは画面下部のSafariバーとの干渉を避けるため非表示、タブレット・PCで表示) */}
      <div className="hidden sm:flex w-full max-w-lg mx-auto items-center justify-between text-xs text-slate-500 px-2 py-1">
        <div className="flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
          <span>光ったタイミングでタップ！</span>
        </div>
        <div className="font-mono text-slate-400">
          MAX COMBO: <span className="text-amber-400 font-bold">{scoreState.maxCombo}</span>
        </div>
      </div>

      {/* PAUSE MODAL OVERLAY */}
      {isPaused && (
        <div className="absolute inset-0 bg-slate-950/90 backdrop-blur-md z-50 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 w-full max-w-sm flex flex-col items-center text-center shadow-2xl">
            <h2 className="text-2xl font-black text-slate-100 mb-1">一時停止中</h2>
            <p className="text-xs text-slate-400 mb-6">{song.title} ({song.bpm} BPM / {song.timeSignature})</p>

            <div className="flex flex-col gap-3 w-full">
              <button
                id="resume-game-btn"
                onClick={togglePause}
                className="w-full py-3.5 px-4 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 active:scale-98 text-slate-950 font-black rounded-2xl shadow-lg flex items-center justify-center gap-2 text-base transition"
              >
                <Play className="w-5 h-5 fill-current" />
                ゲームを再開
              </button>

              <button
                id="restart-game-btn"
                onClick={handleRestart}
                className="w-full py-3 px-4 bg-slate-800 hover:bg-slate-700 active:scale-98 text-slate-200 font-bold rounded-2xl border border-slate-700 flex items-center justify-center gap-2 text-sm transition"
              >
                <RotateCcw className="w-4 h-4" />
                最初からやり直す
              </button>

              <button
                id="quit-game-btn"
                onClick={() => {
                  musicEngine.stop();
                  onExit();
                }}
                className="w-full py-2.5 px-4 text-slate-400 hover:text-rose-400 text-sm font-medium transition"
              >
                選曲メニューに戻る
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
