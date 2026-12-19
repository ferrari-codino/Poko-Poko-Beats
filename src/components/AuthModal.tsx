import React, { useState } from 'react';
import { MascotId, UserProfile } from '../types';
import { MASCOTS } from '../data/mascots';
import { saveLocalUser, getLocalUsers } from '../utils/storageFallback';
import { validateNickname, NICKNAME_MIN_LENGTH, NICKNAME_MAX_LENGTH } from '../utils/nicknameValidator';
import { X, ArrowLeft } from 'lucide-react';

interface AuthModalProps {
  isOpen: boolean;
  onClose?: () => void;
  onLoginSuccess: (user: UserProfile) => void;
  existingUsers?: { id: string; nickname: string; avatarId: string; totalScore: number }[];
  isMandatory?: boolean; // When first starting the game
}

export const AuthModal: React.FC<AuthModalProps> = ({
  isOpen,
  onClose,
  onLoginSuccess,
  existingUsers = [],
  isMandatory = false,
}) => {
  const [tab, setTab] = useState<'register' | 'switch'>('register');
  const [nickname, setNickname] = useState('');
  const [selectedAvatar, setSelectedAvatar] = useState<MascotId>('pokota');
  const [pin, setPin] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  if (!isOpen) return null;

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    const validation = validateNickname(nickname);
    if (!validation.valid) {
      setErrorMessage(validation.error || 'この名前は使えません');
      return;
    }

    const cleanNickname = validation.sanitized;
    setIsLoading(true);
    setErrorMessage('');

    try {
      try {
        const res = await fetch('/api/auth/register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            nickname: cleanNickname,
            avatarId: selectedAvatar,
            pin: pin.trim() || undefined,
          }),
        });

        if (res.ok) {
          const data = await res.json();
          if (data.user) {
            saveLocalUser(data.user);
            onLoginSuccess(data.user);
            return;
          }
        } else if (res.status === 400 || res.status === 403) {
          const errData = await res.json().catch(() => ({}));
          setErrorMessage(errData.error || 'この名前は使えません');
          return;
        }
      } catch {
        // Fallback for static hosting
      }

      // Local user registration fallback
      const localUser: UserProfile = {
        id: `user_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
        nickname: cleanNickname,
        avatarId: selectedAvatar,
        pin: pin.trim() || undefined,
        totalPlays: 0,
        totalScore: 0,
        starsCount: 0,
        personalBests: {},
        registeredAt: Date.now(),
        lastLoginAt: Date.now(),
      };
      saveLocalUser(localUser);
      onLoginSuccess(localUser);
    } catch (err: any) {
      setErrorMessage(err.message || '登録エラーが発生しました');
    } finally {
      setIsLoading(false);
    }
  };

  const handleQuickLogin = async (userId: string, userNickname: string) => {
    setIsLoading(true);
    setErrorMessage('');

    try {
      try {
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ userId, nickname: userNickname }),
        });

        if (res.ok) {
          const data = await res.json();
          if (data.user) {
            onLoginSuccess(data.user);
            return;
          }
        }
      } catch {
        // Fallback for static hosting
      }

      // Local search
      const localUsers = getLocalUsers();
      const found = localUsers.find(u => u.id === userId || u.nickname === userNickname);
      if (found) {
        onLoginSuccess(found);
      } else {
        const fallbackUser: UserProfile = {
          id: userId,
          nickname: userNickname,
          avatarId: 'pokota',
          totalPlays: 0,
          totalScore: 0,
          starsCount: 0,
          personalBests: {},
          registeredAt: Date.now(),
          lastLoginAt: Date.now(),
        };
        onLoginSuccess(fallbackUser);
      }
    } catch (err: any) {
      setErrorMessage(err.message || 'ログインエラーが発生しました');
    } finally {
      setIsLoading(false);
    }
  };

  const handleGuestPlay = () => {
    const guestUser: UserProfile = {
      id: `guest_${Date.now()}`,
      nickname: 'ゲストドラマー',
      avatarId: 'pokota',
      totalPlays: 0,
      totalScore: 0,
      starsCount: 0,
      personalBests: {},
      registeredAt: Date.now(),
      lastLoginAt: Date.now(),
    };
    saveLocalUser(guestUser);
    onLoginSuccess(guestUser);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/80 backdrop-blur-md animate-fade-in overflow-y-auto"
      onClick={(e) => {
        if (e.target === e.currentTarget && onClose) {
          onClose();
        }
      }}
    >
      <div className="relative w-full max-w-md bg-gradient-to-b from-slate-900 via-indigo-950 to-slate-900 border-2 border-pink-400/40 rounded-3xl p-5 sm:p-6 shadow-2xl overflow-hidden my-auto">
        {/* Top-Right Prominent Close (✕) Button */}
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="閉じる"
            className="absolute top-3.5 right-3.5 z-20 w-9 h-9 rounded-full bg-slate-800/90 hover:bg-slate-700 text-slate-300 hover:text-white border border-slate-600/60 shadow-lg flex items-center justify-center transition active:scale-90"
          >
            <X className="w-5 h-5" />
          </button>
        )}

        {/* Cute background bubbles */}
        <div className="absolute -top-10 -right-10 w-32 h-32 bg-pink-500/20 rounded-full blur-2xl pointer-events-none" />
        <div className="absolute -bottom-10 -left-10 w-32 h-32 bg-amber-500/20 rounded-full blur-2xl pointer-events-none" />

        {/* Modal Header */}
        <div className="text-center mb-5">
          <div className="inline-flex items-center justify-center w-14 h-14 rounded-full bg-gradient-to-tr from-amber-400 to-pink-500 text-3xl shadow-lg border-2 border-white mb-2">
            🥁
          </div>
          <h2 className="text-xl sm:text-2xl font-black text-white tracking-wide">
            {isMandatory ? 'ドラマー登録をしよう！' : 'プレイヤー切り替え'}
          </h2>
          <p className="text-xs text-pink-200/90 mt-1">
            ニックネームを登録して、ランキングやマイページで記録を残そう！
          </p>
        </div>

        {/* Tab Switcher (if there are existing accounts) */}
        {existingUsers.length > 0 && !isMandatory && (
          <div className="flex bg-slate-800/80 rounded-2xl p-1 mb-4 border border-slate-700/60">
            <button
              type="button"
              onClick={() => setTab('register')}
              className={`flex-1 py-2 rounded-xl text-xs font-bold transition-all ${
                tab === 'register'
                  ? 'bg-gradient-to-r from-pink-500 to-amber-500 text-white shadow'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              ✨ あたらしく登録
            </button>
            <button
              type="button"
              onClick={() => setTab('switch')}
              className={`flex-1 py-2 rounded-xl text-xs font-bold transition-all ${
                tab === 'switch'
                  ? 'bg-gradient-to-r from-pink-500 to-amber-500 text-white shadow'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              👥 プレイヤーを選ぶ
            </button>
          </div>
        )}

        {errorMessage && (
          <div className="mb-4 p-2.5 rounded-xl bg-rose-500/20 border border-rose-500/50 text-rose-200 text-xs font-bold text-center">
            ⚠️ {errorMessage}
          </div>
        )}

        {tab === 'register' ? (
          <form onSubmit={handleRegister} className="space-y-4">
            {/* Nickname Input (Required) */}
            <div>
              <label className="block text-xs font-bold text-pink-200 mb-1">
                ニックネーム <span className="text-rose-400">※必須 ({NICKNAME_MIN_LENGTH}〜{NICKNAME_MAX_LENGTH}文字)</span>
              </label>
              <input
                type="text"
                minLength={NICKNAME_MIN_LENGTH}
                maxLength={NICKNAME_MAX_LENGTH}
                value={nickname}
                onChange={(e) => {
                  setNickname(e.target.value);
                  if (errorMessage) setErrorMessage('');
                }}
                placeholder="例: ポコファン、リズムっこ"
                required
                className="w-full px-3.5 py-2.5 rounded-2xl bg-slate-800/90 border border-pink-400/40 text-white placeholder-slate-400 text-sm font-bold focus:outline-none focus:ring-2 focus:ring-pink-400"
              />
              <p className="mt-1.5 text-[11px] font-bold text-amber-300/95 leading-snug">
                ⚠️ 本名・メールアドレス・電話番号・SNSのIDは入れないでください
              </p>
            </div>

            {/* Mascot Character Avatar Selection */}
            <div>
              <label className="block text-xs font-bold text-pink-200 mb-1.5">
                すきなキャラクターをえらんでね！
              </label>
              <div className="grid grid-cols-6 gap-1.5 sm:gap-2">
                {(Object.keys(MASCOTS) as MascotId[]).map((mId) => {
                  const m = MASCOTS[mId];
                  const isSelected = selectedAvatar === mId;
                  return (
                    <button
                      key={mId}
                      type="button"
                      onClick={() => setSelectedAvatar(mId)}
                      className={`relative flex flex-col items-center justify-center p-1 rounded-2xl border-2 transition-all ${
                        isSelected
                          ? 'border-pink-400 bg-pink-500/20 scale-105 shadow-md'
                          : 'border-slate-700/60 bg-slate-800/60 hover:border-slate-500'
                      }`}
                    >
                      <span className="text-2xl">{m.emoji}</span>
                      <span className="text-[9px] font-bold text-white mt-0.5 truncate w-full text-center">
                        {m.name}
                      </span>
                      {isSelected && (
                        <span className="absolute -top-1 -right-1 w-3.5 h-3.5 bg-pink-500 rounded-full text-white text-[8px] flex items-center justify-center">
                          ✓
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
              <div className="mt-2 text-center text-xs text-amber-200/90 font-medium">
                {MASCOTS[selectedAvatar]?.description}
              </div>
            </div>

            {/* Optional PIN Code for kids */}
            <div>
              <label className="block text-[11px] font-medium text-slate-300 mb-1">
                ひみつの暗証番号 (PIN / 任意)
              </label>
              <input
                type="password"
                maxLength={6}
                value={pin}
                onChange={(e) => setPin(e.target.value)}
                placeholder="4ケタの数字 (なしでもOK)"
                className="w-full px-3 py-2 rounded-2xl bg-slate-800/70 border border-slate-700 text-white placeholder-slate-500 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-indigo-400"
              />
            </div>

            {/* Action Buttons */}
            <div className="flex flex-col gap-2 pt-1">
              <button
                type="submit"
                disabled={isLoading}
                className="w-full py-3 rounded-2xl bg-gradient-to-r from-pink-500 via-rose-500 to-amber-500 text-white font-black text-sm tracking-wide shadow-lg hover:opacity-95 active:scale-98 transition-all disabled:opacity-50"
              >
                {isLoading ? '登録中...' : '🥁 登録してドラムを始める！'}
              </button>

              {isMandatory && (
                <button
                  type="button"
                  onClick={handleGuestPlay}
                  className="w-full py-2.5 rounded-2xl bg-slate-800/90 hover:bg-slate-700 text-slate-200 hover:text-white font-bold text-xs border border-slate-600/80 transition flex items-center justify-center gap-1.5 active:scale-98"
                >
                  <span>登録せずにゲストとして遊ぶ（スキップ）</span>
                </button>
              )}

              {onClose && !isMandatory && (
                <button
                  type="button"
                  onClick={onClose}
                  className="w-full py-2.5 rounded-2xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white font-bold text-xs border border-slate-700 transition flex items-center justify-center gap-1.5 active:scale-98"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>登録せずにもどる</span>
                </button>
              )}
            </div>
          </form>
        ) : (
          <div className="space-y-2">
            <div className="max-h-60 overflow-y-auto pr-1 space-y-2">
              <p className="text-xs text-slate-300 font-bold mb-2">
                保存されているプレイヤーから選択：
              </p>
              {existingUsers.map((u) => {
                const mascot = MASCOTS[(u.avatarId as MascotId) || 'pokota'] || MASCOTS.pokota;
                return (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() => handleQuickLogin(u.id, u.nickname)}
                    disabled={isLoading}
                    className="w-full flex items-center justify-between p-2.5 rounded-2xl bg-slate-800/80 border border-slate-700 hover:border-pink-400/60 hover:bg-slate-800 transition-all text-left group"
                  >
                    <div className="flex items-center gap-3">
                      <div className={`w-9 h-9 rounded-full ${mascot.avatarBg} flex items-center justify-center text-lg border border-white/40`}>
                        {mascot.emoji}
                      </div>
                      <div>
                        <div className="text-xs font-black text-white group-hover:text-pink-300 transition-colors">
                          {u.nickname}
                        </div>
                        <div className="text-[10px] text-slate-400">
                          スコア: {u.totalScore.toLocaleString()}点
                        </div>
                      </div>
                    </div>
                    <span className="text-xs text-pink-400 font-bold px-2 py-1 rounded-xl bg-pink-500/10 group-hover:bg-pink-500 group-hover:text-white transition-all">
                      えらぶ →
                    </span>
                  </button>
                );
              })}
            </div>

            {onClose && (
              <button
                type="button"
                onClick={onClose}
                className="w-full mt-3 py-2.5 rounded-2xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white font-bold text-xs border border-slate-700 transition flex items-center justify-center gap-1.5 active:scale-98"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>もどる（キャンセル）</span>
              </button>
            )}
          </div>
        )}

        {/* Reset notice */}
        <p className="mt-3 text-[11px] text-slate-300/90 leading-relaxed bg-slate-950/50 border border-slate-800/80 rounded-xl px-3 py-2">
          ※ サーバーに登録されたプレイヤー情報・ランキングは、メンテナンス等により初期化されることがあります。あらかじめご了承ください。
        </p>

        {/* Cancel button if not mandatory */}
        {!isMandatory && onClose && (
          <div className="mt-4 text-center">
            <button
              type="button"
              onClick={onClose}
              className="text-xs text-slate-400 hover:text-white font-bold underline"
            >
              とじる
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
