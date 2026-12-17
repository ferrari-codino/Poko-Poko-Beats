export interface NicknameValidationResult {
  valid: boolean;
  sanitized: string;
  error?: string;
}

export const NICKNAME_MIN_LENGTH = 2;
export const NICKNAME_MAX_LENGTH = 12;
export const UNUSABLE_NICKNAME_ERROR = 'この名前は使えません';

// Normalize full-width characters to half-width ASCII and katakana to hiragana for inspection
function normalizeForCheck(input: string): { asciiLower: string; jpNormalized: string; collapsedJp: string } {
  const halfWidth = input
    .replace(/[\uFF01-\uFF5E]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0))
    .replace(/\u3000/g, ' ')
    .replace(/[ー−―‐–—]/g, '-');

  const asciiLower = halfWidth.toLowerCase();

  // Katakana (ァ-ヶ) -> Hiragana (ぁ-ゖ)
  const jpNormalized = asciiLower.replace(/[\u30A1-\u30F6]/g, (ch) =>
    String.fromCharCode(ch.charCodeAt(0) - 0x60)
  );

  // Remove spaces/separators to catch obfuscated words like "し ね" or "w.w.w"
  const collapsedJp = jpNormalized.replace(/[\s・._\-~*+`'’"”()[\]{}]/g, '');

  return { asciiLower, jpNormalized, collapsedJp };
}

// URL pattern check
const URL_REGEX =
  /(https?:\/\/|ftp:\/\/|www\.|[a-z0-9-]+\.(?:com|net|org|jp|co\.jp|ne\.jp|or\.jp|ac\.jp|go\.jp|info|biz|io|me|tv|gg|xyz|app|dev|link|ly|be|gl|uk|us|de|fr|cn|kr)(?:\/|$|\b)|bit\.ly|t\.co\/|tinyurl\.com|youtu\.be|line\.me|instagram\.com|twitter\.com|x\.com\/|tiktok\.com)/i;

// Email / @handle pattern check
const EMAIL_OR_HANDLE_REGEX = /[@＠]/;

// Phone number pattern check
const PHONE_FORMATTED_REGEX = /(?:\+?\d{1,4}[-\s().]?)?\d{2,4}[-\s().]\d{2,4}[-\s().]\d{3,4}/;

// Prohibited Japanese words (violent, discriminatory, sexual, offensive) - checked against jpNormalized & collapsedJp
const BANNED_JP_WORDS = [
  // Violent / Threats / Self-harm
  'ころす', '殺す', '殺せ', 'ころせ', '殺し', 'ころし', '死ね', 'しね', 'タヒね', 'たひね',
  '氏ね', 'うせろ', '消えろ', 'きえろ', '自殺', 'じさつ', 'リスカ', 'りすか',
  '爆破', 'ばくは', '殺人', 'さつじん', '虐殺', 'ぎゃくさつ', 'テロ', 'てろ', 'レイプ', 'れいぷ',
  '強姦', 'ごうかん', '殴る', 'なぐる', '刺す', 'さすぞ', 'ぶっころ', 'ぶちころ',
  // Discriminatory / Hate slurs
  'きちがい', 'キチガイ', '気違い', 'きがい', 'がいじ', 'ガイジ', '池沼', 'ちしょう',
  'めくら', 'つんぼ', 'ちんば', 'かたわ', 'ちょん', 'じゃっぷ', 'にがー',
  '部落', 'ぶらく', '穢多', 'えた', '非人', 'ひにん',
  // Sexual / Obscene
  'せっくす', 'ちんこ', 'ちんぽ', 'ちんちん', 'まんこ', 'おまんこ', 'おっぱい',
  'ぱいずり', 'ふぇら', 'フェラ', 'あなる', 'アナル', 'おなにー', 'オナニー',
  'しこしこ', 'シコシコ', 'ちかん', '痴漢', 'へんたい', '変態', 'ろりこん', 'ロリコン',
  'しょたこん', 'ショタコン', 'ぺど', 'ペド', 'アダルト', 'あだると', '風俗', 'ふうぞく',
  '援交', 'えんこう', 'ぱぱかつ', 'パパ活', 'やりまん', 'ヤリマン', 'やりちん', 'ヤリチン',
  'きんたま', 'キンタマ', 'せいし', '精子', 'ぼっき', '勃起', 'いくいく', 'av女優', 'ポルノ', 'ぽるの',
  // Offensive / Harassment / Profanity
  'くそ', 'クソ', '糞', 'かす', 'カス', 'くず', 'クズ', 'ごみ', 'ゴミ', 'ぶす', 'ブス',
  'ばばあ', 'ババア', 'じじい', 'ジジイ', 'きもい', 'キモい', 'うざい', 'ウザい',
  'ざこ', '雑魚', 'むのう', '無能', 'ばか', 'バカ', '馬鹿', 'あほ', 'アホ', 'ぼけ', 'ボケ',
  'でぶ', 'デブ', 'はげ', 'ハゲ', 'ちび', 'チビ', 'メンヘラ', 'めんへら', 'ビッチ', 'びっち',
  'ファック', 'ふぁっく',
];

// Prohibited English words (checked with word boundaries or explicit unsafe terms)
const BANNED_EN_REGEX =
  /\b(fuck|fucker|fucking|shit|bitch|cunt|dick|cock|pussy|whore|slut|asshole|bastard|nigger|nigga|faggot|fag|retard|rape|rapist|kill|murder|suicide|terrorist|porn|porno|hentai|nsfw|sex|nude|boobs|penis|vagina|dildo|nazis?|hitler|crap|damn)\b/i;

export function validateNickname(rawNickname: unknown): NicknameValidationResult {
  if (typeof rawNickname !== 'string') {
    return {
      valid: false,
      sanitized: '',
      error: UNUSABLE_NICKNAME_ERROR,
    };
  }

  const trimmed = rawNickname.trim();
  const charLength = Array.from(trimmed).length;

  if (charLength < NICKNAME_MIN_LENGTH || charLength > NICKNAME_MAX_LENGTH) {
    return {
      valid: false,
      sanitized: trimmed,
      error: `ニックネームは${NICKNAME_MIN_LENGTH}〜${NICKNAME_MAX_LENGTH}文字で入力してください`,
    };
  }

  const { asciiLower, jpNormalized, collapsedJp } = normalizeForCheck(trimmed);

  // 1. Check URL patterns
  if (URL_REGEX.test(asciiLower) || URL_REGEX.test(collapsedJp)) {
    return {
      valid: false,
      sanitized: trimmed,
      error: UNUSABLE_NICKNAME_ERROR,
    };
  }

  // 2. Check Email / @handle patterns
  if (EMAIL_OR_HANDLE_REGEX.test(trimmed) || EMAIL_OR_HANDLE_REGEX.test(asciiLower)) {
    return {
      valid: false,
      sanitized: trimmed,
      error: UNUSABLE_NICKNAME_ERROR,
    };
  }

  // 3. Check Phone Number patterns (7+ digits total or formatted phone sequence)
  const digitsOnly = asciiLower.replace(/\D/g, '');
  if (digitsOnly.length >= 7 || PHONE_FORMATTED_REGEX.test(asciiLower)) {
    return {
      valid: false,
      sanitized: trimmed,
      error: UNUSABLE_NICKNAME_ERROR,
    };
  }

  // 4. Check English banned words
  if (BANNED_EN_REGEX.test(asciiLower)) {
    return {
      valid: false,
      sanitized: trimmed,
      error: UNUSABLE_NICKNAME_ERROR,
    };
  }

  // 5. Check Japanese banned words
  for (const word of BANNED_JP_WORDS) {
    const normalizedWord = word.replace(/[\u30A1-\u30F6]/g, (ch) =>
      String.fromCharCode(ch.charCodeAt(0) - 0x60)
    );
    if (jpNormalized.includes(normalizedWord) || collapsedJp.includes(normalizedWord)) {
      return {
        valid: false,
        sanitized: trimmed,
        error: UNUSABLE_NICKNAME_ERROR,
      };
    }
  }

  return {
    valid: true,
    sanitized: trimmed,
  };
}
