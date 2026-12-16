export type StickerCategoryId =
  | 'header'
  | 'couple'
  | 'frame'
  | 'ticket'
  | 'quote'
  | 'tape'
  | 'accent';

export interface BoothStickerDef {
  id: string;
  label: string;
  src: string;
  category: StickerCategoryId;
  width: number;
  height: number;
  aspectRatio: number;
  defaultScale: number;
}

export const STICKER_CATEGORIES: Array<{ id: 'all' | StickerCategoryId; label: string }> = [
  { id: 'all', label: 'ALL' },
  { id: 'header', label: 'HEADER' },
  { id: 'couple', label: 'COUPLE' },
  { id: 'frame', label: 'FRAME' },
  { id: 'ticket', label: 'TICKET' },
  { id: 'quote', label: 'QUOTE' },
  { id: 'tape', label: 'TAPE' },
  { id: 'accent', label: 'ACCENT' },
];

const RAW_STICKERS: Array<{
  id: string;
  label: string;
  file: string;
  category: StickerCategoryId;
  width: number;
  height: number;
  aspectRatio: number;
  recommendedScale: number;
}> = [
  { id: 'photo-booth-marquee', label: 'PHOTO BOOTH', file: 'photo-booth-marquee.png', category: 'header', width: 781, height: 354, aspectRatio: 2.2062, recommendedScale: 0.42 },
  { id: 'favorite-person-ribbon', label: 'FAVORITE PERSON RIBBON', file: 'favorite-person-ribbon.png', category: 'header', width: 532, height: 217, aspectRatio: 2.4516, recommendedScale: 0.28 },
  { id: 'you-are-my-sunshine', label: 'YOU ARE MY SUNSHINE', file: 'you-are-my-sunshine.png', category: 'header', width: 489, height: 203, aspectRatio: 2.4089, recommendedScale: 0.32 },
  { id: 'xoxo-red', label: 'XOXO', file: 'xoxo-red.png', category: 'header', width: 309, height: 151, aspectRatio: 2.0464, recommendedScale: 0.24 },
  { id: 'gingham-washi-tape', label: 'GINGHAM WASHI TAPE', file: 'gingham-washi-tape.png', category: 'tape', width: 317, height: 110, aspectRatio: 2.8818, recommendedScale: 0.24 },
  { id: 'stick-couple-heart', label: 'STICK COUPLE HEART', file: 'stick-couple-heart.png', category: 'couple', width: 284, height: 305, aspectRatio: 0.9311, recommendedScale: 0.26 },
  { id: 'cats-youre-mine', label: "CATS YOU'RE MINE", file: 'cats-youre-mine.png', category: 'couple', width: 417, height: 313, aspectRatio: 1.3323, recommendedScale: 0.3 },
  { id: 'teddy-bears-hug', label: 'TEDDY BEARS HUG', file: 'teddy-bears-hug.png', category: 'couple', width: 270, height: 265, aspectRatio: 1.0189, recommendedScale: 0.24 },
  { id: 'love-envelope', label: 'LOVE ENVELOPE', file: 'love-envelope.png', category: 'couple', width: 269, height: 288, aspectRatio: 0.934, recommendedScale: 0.24 },
  { id: 'polaroid-angel-devil', label: 'POLAROID ANGEL & DEVIL', file: 'polaroid-angel-devil.png', category: 'frame', width: 382, height: 452, aspectRatio: 0.8451, recommendedScale: 0.3 },
  { id: 'polaroid-heart-arrow', label: 'POLAROID HEART ARROW', file: 'polaroid-heart-arrow.png', category: 'frame', width: 382, height: 452, aspectRatio: 0.8451, recommendedScale: 0.3 },
  { id: 'polaroid-crown-arrows', label: 'POLAROID CROWN ARROWS', file: 'polaroid-crown-arrows.png', category: 'frame', width: 402, height: 467, aspectRatio: 0.8608, recommendedScale: 0.3 },
  { id: 'cat-face-chalk', label: 'CAT FACE CHALK', file: 'cat-face-chalk.png', category: 'frame', width: 372, height: 440, aspectRatio: 0.8455, recommendedScale: 0.3 },
  { id: 'polaroid-i-love-you', label: 'POLAROID I LOVE YOU', file: 'polaroid-i-love-you.png', category: 'frame', width: 431, height: 523, aspectRatio: 0.8241, recommendedScale: 0.32 },
  { id: 'ticket-to-happiness', label: 'TICKET TO HAPPINESS', file: 'ticket-to-happiness.png', category: 'ticket', width: 402, height: 239, aspectRatio: 1.682, recommendedScale: 0.26 },
  { id: 'memories-ticket', label: 'MEMORIES TICKET', file: 'memories-ticket.png', category: 'ticket', width: 490, height: 224, aspectRatio: 2.1875, recommendedScale: 0.3 },
  { id: 'ticket-yellow', label: 'YELLOW TICKET', file: 'ticket-yellow.png', category: 'ticket', width: 283, height: 178, aspectRatio: 1.5899, recommendedScale: 0.2 },
  { id: 'soulmate-definition', label: 'SOULMATE DEFINITION', file: 'soulmate-definition.png', category: 'quote', width: 409, height: 224, aspectRatio: 1.8259, recommendedScale: 0.28 },
  { id: 'you-plus-me-chalk', label: 'YOU + ME CHALK', file: 'you-plus-me-chalk.png', category: 'quote', width: 289, height: 309, aspectRatio: 0.9353, recommendedScale: 0.26 },
  { id: 'love-note-kraft', label: 'LOVE NOTE KRAFT', file: 'love-note-kraft.png', category: 'quote', width: 338, height: 256, aspectRatio: 1.3203, recommendedScale: 0.26 },
  { id: 'newspaper-clipping', label: 'NEWSPAPER CLIPPING', file: 'newspaper-clipping.png', category: 'quote', width: 327, height: 194, aspectRatio: 1.6856, recommendedScale: 0.22 },
  { id: 'gingham-bow', label: 'GINGHAM BOW', file: 'gingham-bow.png', category: 'accent', width: 352, height: 332, aspectRatio: 1.0602, recommendedScale: 0.2 },
  { id: 'postage-heart-stamp', label: 'POSTAGE HEART STAMP', file: 'postage-heart-stamp.png', category: 'accent', width: 227, height: 247, aspectRatio: 0.919, recommendedScale: 0.18 },
  { id: 'retro-camera', label: 'RETRO CAMERA', file: 'retro-camera.png', category: 'accent', width: 317, height: 229, aspectRatio: 1.3843, recommendedScale: 0.24 },
  { id: 'favorite-person-wax-seal', label: 'FAVORITE PERSON WAX SEAL', file: 'favorite-person-wax-seal.png', category: 'accent', width: 200, height: 198, aspectRatio: 1.0101, recommendedScale: 0.16 },
  { id: 'tulip-bouquet', label: 'TULIP BOUQUET', file: 'tulip-bouquet.png', category: 'accent', width: 281, height: 379, aspectRatio: 0.7414, recommendedScale: 0.24 },
  { id: 'kiss-lips', label: 'KISS LIPS', file: 'kiss-lips.png', category: 'accent', width: 236, height: 187, aspectRatio: 1.262, recommendedScale: 0.2 },
  { id: 'star-red', label: 'RED STAR', file: 'star-red.png', category: 'accent', width: 83, height: 83, aspectRatio: 1.0, recommendedScale: 0.08 },
  { id: 'star-gold', label: 'GOLD STAR', file: 'star-gold.png', category: 'accent', width: 81, height: 78, aspectRatio: 1.0385, recommendedScale: 0.08 },
  { id: 'ladybug', label: 'LADYBUG', file: 'ladybug.png', category: 'accent', width: 135, height: 138, aspectRatio: 0.9783, recommendedScale: 0.1 },
  { id: 'heart-outline-left', label: 'HEART OUTLINE LEFT', file: 'heart-outline-left.png', category: 'accent', width: 66, height: 79, aspectRatio: 0.8354, recommendedScale: 0.1 },
  { id: 'heart-outline-right', label: 'HEART OUTLINE RIGHT', file: 'heart-outline-right.png', category: 'accent', width: 48, height: 53, aspectRatio: 0.9057, recommendedScale: 0.1 },
];

export const BOOTH_STICKERS: BoothStickerDef[] = RAW_STICKERS.map((s) => ({
  id: s.id,
  label: s.label,
  src: `/booth_stickers/stickers/${s.file}`,
  category: s.category,
  width: s.width,
  height: s.height,
  aspectRatio: s.aspectRatio,
  defaultScale: s.recommendedScale,
}));

export const BOOTH_STICKERS_BY_ID: Record<string, BoothStickerDef> = Object.fromEntries(
  BOOTH_STICKERS.map((s) => [s.id, s])
);
