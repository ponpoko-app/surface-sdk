export interface BuildSurfacePage {
  id: string;
  html: string;
  entry: string;
  out?: string;
}

export interface BuildSurfaceOptions {
  entry?: string;
  assets?: string[];
  backends?: string[];
  executables?: { backend?: string; cli?: string };
  styles?: readonly ("tokens" | "components" | "blueprints")[];
  pages?: BuildSurfacePage[];
}

export declare function buildSurface(options?: BuildSurfaceOptions): Promise<void>;
