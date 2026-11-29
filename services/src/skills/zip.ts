import { inflateRawSync } from "node:zlib";
import { ValidationError } from "../lib/errors.js";
import { SKILL_LIMITS } from "./model.js";

const END_OF_DIRECTORY = 0x06054b50;
const DIRECTORY_ENTRY = 0x02014b50;
const LOCAL_HEADER = 0x04034b50;
const UNIX = 3;
const SYMLINK = 0o120000;
/** What macOS's and Windows' zip tools add on their own: not part of anyone's skill. */
const JUNK = /(^|\/)(__MACOSX\/|\.DS_Store$|Thumbs\.db$|desktop\.ini$)/;

const notZip = () => new ValidationError("That file isn't a .zip.");
const invalid = () => new ValidationError("That file isn't a valid .zip.");

/**
 * The files of a zipped skill folder, read from the zip's central directory. Every limit is checked against the sizes
 * the directory declares before anything is unpacked, and each file is inflated with that size as its ceiling, so a
 * zip bomb fails fast instead of filling the Lambda's memory. A zip of the folder itself (one top folder holding
 * SKILL.md) is unwrapped.
 */
export function unzipSkill(zip: Buffer): { path: string; bytes: Uint8Array }[] {
  // The end record is the last 22 bytes, unless a comment of up to 64 KB follows it.
  const earliest = Math.max(0, zip.length - 22 - 0xffff);
  let end = zip.length - 22;
  while (end >= earliest && zip.readUInt32LE(end) !== END_OF_DIRECTORY) end--;
  if (end < earliest) throw notZip();
  const count = zip.readUInt16LE(end + 10);
  let at = zip.readUInt32LE(end + 16);

  const entries: { path: string; method: number; compressed: number; size: number; offset: number }[] = [];
  for (let i = 0; i < count; i++) {
    if (at + 46 > zip.length || zip.readUInt32LE(at) !== DIRECTORY_ENTRY) throw invalid();
    const nameLength = zip.readUInt16LE(at + 28);
    const path = zip.toString("utf8", at + 46, at + 46 + nameLength);
    const madeOn = zip.readUInt16LE(at + 4) >> 8;
    const mode = zip.readUInt32LE(at + 38) >>> 16;
    const entry = {
      path, method: zip.readUInt16LE(at + 10), compressed: zip.readUInt32LE(at + 20), size: zip.readUInt32LE(at + 24),
      offset: zip.readUInt32LE(at + 42),
    };
    if (zip.readUInt16LE(at + 8) & 1) throw new ValidationError(`${path} is encrypted; zip the skill without a password.`);
    if (madeOn === UNIX && (mode & 0o170000) === SYMLINK) throw new ValidationError(`${path} is a symlink; a skill holds plain files only.`);
    at += 46 + nameLength + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
    if (!path.endsWith("/") && !JUNK.test(path)) entries.push(entry);
  }

  if (entries.length > SKILL_LIMITS.files) throw new ValidationError(`A skill holds ${SKILL_LIMITS.files} files at most.`);
  for (const e of entries) if (e.size > SKILL_LIMITS.fileBytes) throw new ValidationError(`${e.path} is over 1 MB.`);
  if (entries.reduce((n, e) => n + e.size, 0) > SKILL_LIMITS.totalBytes) throw new ValidationError("A skill holds 5 MB at most.");

  const wrapper = entries.find((e) => /^[^/]+\/SKILL\.md$/.test(e.path))?.path.slice(0, -"SKILL.md".length);
  const prefix = wrapper && entries.every((e) => e.path.startsWith(wrapper)) ? wrapper : "";
  return entries.map((e) => ({ path: e.path.slice(prefix.length), bytes: unpack(zip, e) }));
}

function unpack(zip: Buffer, e: { method: number; compressed: number; size: number; offset: number }): Uint8Array {
  if (e.offset + 30 > zip.length || zip.readUInt32LE(e.offset) !== LOCAL_HEADER) throw invalid();
  const start = e.offset + 30 + zip.readUInt16LE(e.offset + 26) + zip.readUInt16LE(e.offset + 28);
  const data = zip.subarray(start, start + e.compressed);
  if (data.length !== e.compressed) throw invalid();
  let bytes: Buffer;
  if (e.method === 0) bytes = data;
  else if (e.method === 8) {
    try {
      bytes = inflateRawSync(data, { maxOutputLength: Math.max(1, e.size) });
    } catch {
      throw invalid();
    }
  } else throw new ValidationError("Zip the skill with the standard Deflate method.");
  if (bytes.length !== e.size) throw invalid();
  return bytes;
}
