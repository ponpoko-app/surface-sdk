export interface ScanLocalFolderOptions {
  extensions?: string[];
  recursive?: boolean;
  maxFiles?: number;
  maxFileBytes?: number;
  maxTotalBytes?: number;
}

export interface ScannedFile {
  name: string;
  relativePath: string;
  path: string;
  ext: string;
  bytes: number;
  modifiedAt: number;
  content: string;
}

export interface ScanLocalFolderResult {
  dir: string;
  files: ScannedFile[];
  skipped: number;
  truncated: boolean;
}

export interface SafeWriteExportOptions {
  overwrite?: boolean;
}

export interface SafeWriteExportResult {
  path: string;
  bytes: number;
  filename: string;
}

export interface ReadAttachmentFileOptions {
  maxBytes?: number;
}

export type ReadAttachmentFileResult =
  | {
      kind: "text";
      name: string;
      path: string;
      ext: string;
      mime: "text/plain";
      bytes: number;
      text: string;
    }
  | {
      kind: "image";
      name: string;
      path: string;
      ext: string;
      mime: string;
      bytes: number;
      dataBase64: string;
    };

export declare function getSurfaceDataDir(fallbackDir?: string): Promise<string>;
export declare function readAttachmentFile(
  filePath: string,
  options?: ReadAttachmentFileOptions,
): Promise<ReadAttachmentFileResult>;
export declare function scanLocalFolder(dirPath: string, options?: ScanLocalFolderOptions): Promise<ScanLocalFolderResult>;
export declare function safeWriteExport(
  dirPath: string,
  filename: string,
  content: string,
  options?: SafeWriteExportOptions,
): Promise<SafeWriteExportResult>;
