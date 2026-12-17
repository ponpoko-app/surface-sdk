export type LayoutKind = "header" | "sidebar" | "content" | "card" | "list" | "form" | "button" | "input" | "chart" | "canvas";

export interface LayoutFeature {
  id: string;
  title: string;
  detail?: string;
  enabled: boolean;
}

export interface LayoutFlow {
  title: string;
  steps: string[];
}

export interface LayoutBlock {
  id: string;
  kind: LayoutKind;
  label: string;
  description?: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface LayoutDocument {
  title: string;
  note: string;
  blueprint?: string;
  width: number;
  height: number;
  blocks: LayoutBlock[];
  inferred_features?: LayoutFeature[];
  happy_flows?: LayoutFlow[];
}

export interface LayoutReview {
  proposals: LayoutDocument[];
  approved: boolean;
  skipped: boolean;
  references?: string[];
}
