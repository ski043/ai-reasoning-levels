// The compositor: everything that is seen, in the preview and in the export. See docs/ARCHITECTURE.md.
export { renderFrame } from './compose';
export { itemBox, measureContext, pictureSize } from './placement';
export { keepEdge, layoutTitle, wordTimes, type TitleGlyph, type TitleLayout, type TitleLine, type TitleWord } from './text-layout';
export { chromaParams, parseHex, type Ctx2D, type Curve, type Lut, type Picture, type PixelFx, type RenderEnv, type Surface } from './env';
export { TRANSITIONS, type TransitionInfo } from './transitions';
export { EFFECTS, type EffectInfo } from './effects';
export { curveThrough } from './grading';
export { LOOKS, type LookInfo } from './looks';
export { PICTURE_ANIMS, TEXT_ANIMS, type AnimInfo } from './anims';
export { MASKS, SHAPES, type MaskInfo, type ShapeInfo } from './shapes';
export { TITLE_PRESETS, type TitlePreset } from './presets';
export { BLEND_MODES, type BlendInfo } from './blends';
export { DEFAULT_FONT, FONTS, fontFiles, fontStack, loadFonts, type FontFile, type FontInfo } from './fonts';
export { colorTable, encodeTable, parseCube, sampleTable, type Table } from './color';
export type { ParamDef } from './params';
