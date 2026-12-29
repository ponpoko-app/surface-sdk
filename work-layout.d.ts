export type LayoutKind = "header" | "sidebar" | "content" | "card" | "list" | "form" | "button" | "input" | "chart" | "canvas";

export type LayoutPageType = "page" | "overlay";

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
  scrollable?: boolean;
}

export interface LayoutPage {
  id: string;
  title: string;
  page_type: LayoutPageType;
  blueprint?: string;
  enabled?: boolean;
  summary?: string;
  owner_page_id?: string | null;
  width: number;
  height: number;
  viewport_height?: number;
  blocks: LayoutBlock[];
}

export interface LayoutFunction {
  id: string;
  name: string;
  requirement_ref?: string;
  summary?: string;
}

export interface LayoutUiElement {
  id: string;
  function_id: string;
  page_id: string;
  block_id: string;
  control_kind: string;
  label?: string;
  access_path?: string;
}

export interface LayoutVerification {
  passed: boolean;
  summary?: string;
  missing_requirements?: string[];
  findings?: string[];
}

export interface LayoutDocument {
  title: string;
  note: string;
  blueprint?: string;
  shared_context?: string;
  pages: LayoutPage[];
  inferred_features?: LayoutFeature[];
  happy_flows?: LayoutFlow[];
  function_list?: LayoutFunction[];
  ui_elements?: LayoutUiElement[];
  verification?: LayoutVerification;
}

export interface LayoutReview {
  proposals: LayoutDocument[];
  approved: boolean;
  skipped: boolean;
  references?: string[];
}
