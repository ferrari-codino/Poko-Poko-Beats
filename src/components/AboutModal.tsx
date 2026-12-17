import React from 'react';
import { X, Info, ShieldAlert, Database, Cookie, Volume2 } from 'lucide-react';

interface AboutModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const AboutModal: React.FC<AboutModalProps> = ({ isOpen, onClose }) => {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/85 backdrop-blur-md animate-fade-in select-none"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="relative w-full max-w-lg max-h-[88dvh] flex flex-col bg-gradient-to-b from-slate-900 via-slate-900 to-slate-950 border-2 border-slate-700/80 rounded-3xl shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800 shrink-0">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-cyan-500/20 border border-cyan-400/40 flex items-center justify-center text-cyan-300">
              <Info className="w-4 h-4" />
            </div>
            <h2 className="text-base sm:text-lg font-black text-white">
              ご利用について
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="閉じる"
            className="w-8 h-8 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white flex items-center justify-center transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="p-5 space-y-4 overflow-y-auto custom-scrollbar text-xs sm:text-[13px] text-slate-200 leading-relaxed">
          {/* 1. Unofficial Notice */}
          <section className="p-3.5 rounded-2xl bg-slate-950/70 border border-slate-800 space-y-1.5">
            <h3 className="font-black text-amber-300 flex items-center gap-1.5 text-xs sm:text-sm">
              <Info className="w-4 h-4 shrink-0" />
              このゲームについて（非公式ゲーム）
            </h3>
            <p className="text-slate-300">
              このゲームは個人が制作した非公式のゲームです。実在の楽曲・アーティスト・企業・ゲーム等とは一切関係がありません。
            </p>
          </section>

          {/* 2. Stored Data & Location */}
          <section className="p-3.5 rounded-2xl bg-slate-950/70 border border-slate-800 space-y-2">
            <h3 className="font-black text-cyan-300 flex items-center gap-1.5 text-xs sm:text-sm">
              <Database className="w-4 h-4 shrink-0" />
              保存する情報と保存場所
            </h3>
            <ul className="space-y-1.5 text-slate-300 list-disc list-inside">
              <li>
                <strong className="text-white">保存する情報：</strong>
                登録したニックネーム、選択したキャラクター、（任意設定の）暗証番号、プレイのスコア・レッスン進捗、音量やドラム配置などの設定データ。
              </li>
              <li>
                <strong className="text-white">保存場所：</strong>
                お使いの端末のブラウザ内（localStorage / sessionStorage）に保存されます。また、プレイヤー登録・みんなのランキング機能でゲームサーバーと接続している場合は、同サーバー上の記録ファイルにも保存・同期されます。
              </li>
              <li>
                <strong className="text-white">外部通信について：</strong>
                画面表示用フォントの読み込み（Google Fonts）を除き、スコアや入力データを外部の広告・解析サービス等へ送信することはありません。
              </li>
            </ul>
            <p className="text-[11px] text-slate-300 leading-relaxed bg-slate-900/70 border border-slate-800 rounded-xl px-3 py-2">
              ※ サーバー側に保存された登録情報およびランキングの記録は、システム更新や保守作業に伴い、予告なくリセット（初期化）される場合があります。長期的なデータ保持は保証しておりません。
            </p>
          </section>

          {/* 3. Personal Information Warning */}
          <section className="p-3.5 rounded-2xl bg-rose-950/30 border border-rose-500/40 space-y-1.5">
            <h3 className="font-black text-rose-300 flex items-center gap-1.5 text-xs sm:text-sm">
              <ShieldAlert className="w-4 h-4 shrink-0" />
              個人情報のご入力について
            </h3>
            <p className="text-slate-200">
              ランキング等に表示されるお名前には、本名・メールアドレス・電話番号・住所・SNSのIDなどの個人情報は絶対に入力しないでください。
            </p>
          </section>

          {/* 4. Cookie Notice */}
          <section className="p-3.5 rounded-2xl bg-slate-950/70 border border-slate-800 space-y-1.5">
            <h3 className="font-black text-emerald-300 flex items-center gap-1.5 text-xs sm:text-sm">
              <Cookie className="w-4 h-4 shrink-0" />
              Cookieについて
            </h3>
            <p className="text-slate-300">
              このゲーム自身は広告や追跡のためにCookieを使いません。
            </p>
          </section>

          {/* 5. Audio & Health Notice */}
          <section className="p-3.5 rounded-2xl bg-slate-950/70 border border-slate-800 space-y-1.5">
            <h3 className="font-black text-pink-300 flex items-center gap-1.5 text-xs sm:text-sm">
              <Volume2 className="w-4 h-4 shrink-0" />
              音声・健康上のご注意
            </h3>
            <ul className="space-y-1 text-slate-300 list-disc list-inside">
              <li>
                プレイ中はドラム効果音やBGMが再生されます。周囲の環境や音量にご注意ください（設定画面から音量調整できます）。
              </li>
              <li>
                目や手首の疲労を防ぐため、長時間の連続プレイは避け、適度に休憩を取りながらお楽しみください。
              </li>
            </ul>
          </section>
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-slate-800 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="w-full py-2.5 rounded-2xl bg-slate-800 hover:bg-slate-700 text-white font-black text-xs transition"
          >
            閉じる
          </button>
        </div>
      </div>
    </div>
  );
};
