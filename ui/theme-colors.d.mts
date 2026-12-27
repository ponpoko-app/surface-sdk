import type { SurfaceClient } from "../surface.mjs";

export declare const HOST_COLOR_ROLES: readonly string[];

export interface HostThemeColors {
  scheme: "light" | "dark";
  tokens: Record<string, string>;
  canvas: string;
  sunken: string;
  surface: string;
  panel: string;
  raised: string;
  floating: string;
  backdrop: string;
  text: string;
  muted: string;
  subtle: string;
  disabled: string;
  link: string;
  linkHover: string;
  accent: string;
  accentSecondary: string;
  accentHover: string;
  accentActive: string;
  accentSoft: string;
  accentBorder: string;
  onAccent: string;
  accentSecondarySoft: string;
  accentSecondaryBorder: string;
  onAccentSecondary: string;
  controlBg: string;
  controlHover: string;
  controlActive: string;
  controlBorder: string;
  hover: string;
  active: string;
  selection: string;
  success: string;
  warning: string;
  danger: string;
  info: string;
  successSoft: string;
  successBorder: string;
  onSuccess: string;
  warningSoft: string;
  warningBorder: string;
  onWarning: string;
  dangerSoft: string;
  dangerBorder: string;
  onDanger: string;
  infoSoft: string;
  infoBorder: string;
  onInfo: string;
  neutral: string;
  neutralSoft: string;
  neutralBorder: string;
  onNeutral: string;
  cat1: string;
  cat2: string;
  cat3: string;
  cat4: string;
  cat5: string;
  cat6: string;
  cat7: string;
  cat8: string;
  cat1Soft: string;
  cat2Soft: string;
  cat3Soft: string;
  cat4Soft: string;
  cat5Soft: string;
  cat6Soft: string;
  cat7Soft: string;
  cat8Soft: string;
  cat1Border: string;
  cat2Border: string;
  cat3Border: string;
  cat4Border: string;
  cat5Border: string;
  cat6Border: string;
  cat7Border: string;
  cat8Border: string;
  chartGrid: string;
  chartAxis: string;
  chartTooltipBg: string;
  diffAdd: string;
  diffAddSoft: string;
  diffDel: string;
  diffDelSoft: string;
  diffChange: string;
  diffChangeSoft: string;
  syntaxKeyword: string;
  syntaxString: string;
  syntaxNumber: string;
  syntaxFunction: string;
  syntaxType: string;
  syntaxComment: string;
  syntaxOperator: string;
  syntaxPunctuation: string;
  border: string;
  ring: string;
  overlay: string;
  borderSubtle: string;
  borderStrong: string;
  rowAlt: string;
  markBg: string;
  markFg: string;
  kbdBg: string;
  kbdBorder: string;
  scrollbarThumb: string;
  scrollbarThumbHover: string;
  font: string;
  fontMono: string;
  sizeBody: string;
  sizeUi: string;
  sizeCode: string;
}

export interface WatchHostThemeColorsOptions {
  root?: HTMLElement | null;
  immediate?: boolean;
}

export declare function readHostThemeColors(root?: HTMLElement | null): HostThemeColors;
export declare function watchHostThemeColors(
  client: Pick<SurfaceClient, "onPalette"> | null | undefined,
  callback: (colors: HostThemeColors) => void,
  options?: WatchHostThemeColorsOptions,
): () => void;
