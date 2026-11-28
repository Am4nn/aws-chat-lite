import { GetObjectCommand } from "@aws-sdk/client-s3";
import { createPresignedPost } from "@aws-sdk/s3-presigned-post";
import { filesBucket, missingObject, objects, s3 } from "../lib/s3.js";
import { putBytes } from "../workspace/storage.js";
import { SKILL_LIMITS, type SkillFile } from "./model.js";

const UPLOAD_EXPIRY_SEC = 5 * 60;

/** A version's files are written once under their own prefix and never overwritten, so a version can't change. */
export const versionObjectKey = (skillId: string, version: number, path: string) => `skills/${skillId}/v${version}/${path}`;
export const draftObjectKey = (draftId: string, path: string) => `skill-drafts/${draftId}/${path}`;
/** The room and uploader in the key are what let a check refuse anyone else's upload. */
export const zipKey = (roomId: string, userId: string, uploadId: string) => `staging/skills/${roomId}/${userId}/${uploadId}.zip`;

/** A presigned POST for a zipped skill, which S3 itself holds to the size limit; it lands in staging. */
export async function presignZipUpload(roomId: string, userId: string, uploadId: string) {
  const { url, fields } = await createPresignedPost(s3(), {
    Bucket: filesBucket(), Key: zipKey(roomId, userId, uploadId), Expires: UPLOAD_EXPIRY_SEC,
    Conditions: [["content-length-range", 1, SKILL_LIMITS.totalBytes]],
  });
  return { url, fields, uploadId };
}

/** The object's bytes, or null when there is none. */
export async function findBytes(key: string): Promise<Uint8Array | null> {
  try {
    const { Body } = await objects().send(new GetObjectCommand({ Bucket: filesBucket(), Key: key }));
    return await Body!.transformToByteArray();
  } catch (e) {
    if (missingObject(e)) return null;
    throw e;
  }
}

export async function findText(key: string): Promise<string | null> {
  const bytes = await findBytes(key);
  return bytes && Buffer.from(bytes).toString("utf8");
}

/** Writes a folder's files side by side, each with the type its manifest names. */
export const putFiles = (keyOf: (path: string) => string, files: Record<string, string>, manifest: SkillFile[]) =>
  Promise.all(manifest.map((f) => putBytes(keyOf(f.path), Buffer.from(files[f.path]!), f.type)));
