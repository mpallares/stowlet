import type { Conversation } from './conversation';
import type { LicenseState } from './license';
import type { RemoteConfig } from './remoteConfig';
import type { VendorId } from './vendor';

export type ExportFormat = 'markdown' | 'json';

export interface ExportFile {
  filename: string;
  mime: string;
  content: string;
}

/**
 * Outcome of one call into the data layer, which lives in the background worker. The methods
 * and their types are the extension's `DataApi`; this is only the envelope they travel in.
 */
export type DataCallResult =
  { ok: true; value: unknown } | { ok: false; name: string; message: string; limit?: number };

/** Request → response pairs for runtime messaging between content script / popup and the background. */
export interface MessageMap {
  'remoteConfig:get': { request: Record<string, never>; response: RemoteConfig };
  'license:get': { request: Record<string, never>; response: LicenseState };
  'license:setKey': { request: { key: string | null }; response: LicenseState };
  'export:conversation': {
    request: {
      vendorId: VendorId;
      format: ExportFormat;
      conversation: Conversation;
      /** User's own tags and note for this chat, written into the file. */
      tags?: string[];
      note?: string;
    };
    response: ExportFile;
  };
  'data:call': {
    /** `client` names the calling panel, so it can ignore the change notice it caused. */
    request: { op: string; args: unknown[]; client: string };
    response: DataCallResult;
  };
}

export type MessageType = keyof MessageMap;

export type MessageRequest<T extends MessageType> = { type: T } & MessageMap[T]['request'];
export type MessageResponse<T extends MessageType> =
  { ok: true; value: MessageMap[T]['response'] } | { ok: false; error: string };
