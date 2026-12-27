import type { DocumentFileType } from '@on-muhasebe/shared';

const starts = (content: Buffer, bytes: number[], offset = 0) =>
  content.length >= offset + bytes.length &&
  bytes.every((byte, index) => content[offset + index] === byte);

/** Türü dosyanın ilk baytlarından bulur; uzantıya ve istemcinin bildirdiği türe güvenilmez. */
export function detectFileType(content: Buffer): DocumentFileType | null {
  if (starts(content, [0x25, 0x50, 0x44, 0x46, 0x2d])) return 'application/pdf';
  if (starts(content, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (starts(content, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (starts(content, [0x52, 0x49, 0x46, 0x46]) && starts(content, [0x57, 0x45, 0x42, 0x50], 8)) {
    return 'image/webp';
  }
  return null;
}
