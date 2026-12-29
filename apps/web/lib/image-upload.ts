export interface OptimizedImageResult {
  blob: Blob;
  contentType: string;
  originalBytes: number;
  optimizedBytes: number;
  width: number;
  height: number;
}

export interface UploadedImageResponse {
  key: string;
  url: string;
  bytes: number;
  contentType: string;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Resizes an image file to fit inside maxDimension x maxDimension and
 * compresses it to WebP (with JPEG fallback) using the browser Canvas API.
 */
export async function optimizeProductImage(
  file: File,
  maxDimension = 800,
  quality = 0.82,
): Promise<OptimizedImageResult> {
  if (!file.type.startsWith("image/")) {
    throw new Error("Please select an image file (JPG, PNG, or WebP).");
  }

  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Could not initialize image canvas.");
    ctx.drawImage(bitmap, 0, 0, width, height);

    const toBlob = (type: string) =>
      new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));

    let blob = await toBlob("image/webp");
    if (!blob || blob.type !== "image/webp") {
      blob = await toBlob("image/jpeg");
    }
    if (!blob) throw new Error("Could not compress image.");

    return {
      blob,
      contentType: blob.type || "image/webp",
      originalBytes: file.size,
      optimizedBytes: blob.size,
      width,
      height,
    };
  } finally {
    bitmap.close();
  }
}

/**
 * Uploads an optimized image blob to the Cloudflare Worker (`workers/api`),
 * which stores it in Cloudflare R2 (`POS_IMAGES`).
 */
export async function uploadImageToCloudflare(
  optimized: OptimizedImageResult,
): Promise<UploadedImageResponse> {
  const apiBase = (
    process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8787"
  ).replace(/\/$/, "");

  const response = await fetch(`${apiBase}/api/v1/images`, {
    method: "POST",
    headers: {
      "Content-Type": optimized.contentType,
    },
    body: optimized.blob,
  });

  const data = (await response.json().catch(() => null)) as
    | (UploadedImageResponse & { error?: string })
    | null;

  if (!response.ok || !data?.url) {
    throw new Error(data?.error ?? `Upload failed (HTTP ${response.status}).`);
  }

  return data;
}
