export const MAX_UPLOAD_BYTES = 500 * 1024 * 1024;
export const MAX_UPLOAD_LABEL = "500 MB";

export function uploadTooLarge(file: File) {
  return file.size > MAX_UPLOAD_BYTES;
}
