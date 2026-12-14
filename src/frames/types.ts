export type BoothFrameId = 'full' | 'story' | '4-cut' | 'polaroid' | '35mm';

export type FourCutColorId = 'white' | 'black' | 'cream' | 'silver';

export type StoryFitMode = 'fill' | 'blur' | 'matte' | 'hero-bw' | 'contact';

export type StoryMatteColorId = 'obsidian' | 'cream' | 'white';

export type DateStampMode = 'off' | 'today' | '98' | 'meta';

export type LeakMode = 'off' | 'amber' | 'dust';

export interface StoryPanPoint {
  x: number;
  y: number;
}

export interface FrameOptions {
  fourCutColor: FourCutColorId;
  polaroidCaption: string;
  showDateStamp: boolean;
  dateStampMode: DateStampMode;
  leakMode: LeakMode;
  storyFit: StoryFitMode;
  storyMatteColor: StoryMatteColorId;
  storyPanX: number; // -1..1
  storyPanY: number; // -1..1
  storySlotPans: [StoryPanPoint, StoryPanPoint, StoryPanPoint];
  showStoryGuide: boolean;
}

export interface BoothFrameDefinition {
  id: BoothFrameId;
  label: string;
  shortLabel: string;
  aspectHint: string;
  render: (
    ctx: CanvasRenderingContext2D,
    images: HTMLCanvasElement[],
    options: FrameOptions,
    maxOutputSize: number
  ) => { width: number; height: number };
}
