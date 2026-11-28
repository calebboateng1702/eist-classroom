import { randomUUID } from "node:crypto";
import { z } from "zod";

export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;
const DEFAULT_BUCKET = "eist-documents";
const bucketNameSchema = z.string().regex(/^[a-z0-9][a-z0-9._-]{1,61}[a-z0-9]$/i);

const documentTypes = new Map([
  [".pdf", { contentType: "application/pdf", signature: "pdf" }],
  [
    ".docx",
    {
      contentType:
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      signature: "zip",
    },
  ],
  [
    ".pptx",
    {
      contentType:
        "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      signature: "zip",
    },
  ],
  [
    ".xlsx",
    {
      contentType:
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      signature: "zip",
    },
  ],
  [".txt", { contentType: "text/plain", signature: "text" }],
]);

export type UploadedDocument = {
  key: string;
  fileName: string;
  fileSize: number;
  contentType: string;
};

function getStorageConfig() {
  const projectUrl = process.env.SUPABASE_URL?.trim();
  const serviceRoleKey =
    process.env.SUPABASE_SECRET_KEY?.trim() ||
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  const bucket = process.env.SUPABASE_STORAGE_BUCKET?.trim() || DEFAULT_BUCKET;
  if (!projectUrl || !serviceRoleKey) {
    throw new Error(
      "Private file storage is not configured. Set SUPABASE_URL and SUPABASE_SECRET_KEY (or SUPABASE_SERVICE_ROLE_KEY).",
    );
  }
  const parsedUrl = z.string().url().safeParse(projectUrl);
  if (
    !parsedUrl.success ||
    new URL(projectUrl).protocol !== "https:" ||
    !bucketNameSchema.safeParse(bucket).success
  ) {
    throw new Error("Private file storage configuration is invalid.");
  }
  return {
    projectUrl: projectUrl.replace(/\/+$/, ""),
    serviceRoleKey,
    bucket,
  };
}

function getExtension(fileName: string) {
  const normalized = fileName.toLowerCase();
  const dot = normalized.lastIndexOf(".");
  return dot >= 0 ? normalized.slice(dot) : "";
}

function sanitizeFileName(fileName: string) {
  const normalized = fileName
    .normalize("NFKC")
    .replace(/[\\/\u0000-\u001f\u007f]/g, "_")
    .replace(/[^\p{L}\p{N}._() -]/gu, "_")
    .trim()
    .replace(/^\.+/, "")
    .slice(0, 120);
  return normalized || "document";
}

export async function validateDocumentFile(
  value: FormDataEntryValue | null,
): Promise<{ file: File; contentType: string } | null> {
  if (!(value instanceof File) || value.size === 0) return null;
  if (value.size > MAX_DOCUMENT_BYTES) {
    throw new Error("Documents must be 10 MB or smaller.");
  }
  const extension = getExtension(value.name);
  const documentType = documentTypes.get(extension);
  if (!documentType) {
    throw new Error("Upload a PDF, DOCX, PPTX, XLSX, or TXT document.");
  }
  if (
    value.type &&
    value.type !== "application/octet-stream" &&
    value.type !== documentType.contentType
  ) {
    throw new Error("The selected file type does not match its file extension.");
  }

  const header = new Uint8Array(await value.slice(0, 8).arrayBuffer());
  if (documentType.signature === "pdf") {
    const signature = new TextDecoder().decode(header.slice(0, 5));
    if (signature !== "%PDF-") throw new Error("This file is not a valid PDF document.");
  } else if (documentType.signature === "zip") {
    if (
      header[0] !== 0x50 ||
      header[1] !== 0x4b ||
      ![0x03, 0x05, 0x07].includes(header[2]) ||
      ![0x04, 0x06, 0x08].includes(header[3])
    ) {
      throw new Error("This office document has an invalid file signature.");
    }
  } else if (header.includes(0)) {
    throw new Error("Text documents must not contain binary data.");
  }

  return { file: value, contentType: documentType.contentType };
}

function objectUrl(projectUrl: string, bucket: string, key: string) {
  const encodedKey = key.split("/").map(encodeURIComponent).join("/");
  return `${projectUrl}/storage/v1/object/${encodeURIComponent(bucket)}/${encodedKey}`;
}

function storageHeaders(serviceRoleKey: string) {
  return {
    apikey: serviceRoleKey,
    Authorization: `Bearer ${serviceRoleKey}`,
  };
}

export async function uploadPrivateDocument(
  folder: string,
  file: File,
  contentType: string,
): Promise<UploadedDocument> {
  const config = getStorageConfig();
  const fileName = sanitizeFileName(file.name);
  const key = `${folder}/${randomUUID()}/${fileName}`;
  const response = await fetch(objectUrl(config.projectUrl, config.bucket, key), {
    method: "POST",
    headers: {
      ...storageHeaders(config.serviceRoleKey),
      "Content-Type": contentType,
      "x-upsert": "false",
    },
    body: await file.arrayBuffer(),
    cache: "no-store",
  });
  if (!response.ok) {
    console.error("Private document upload failed with status:", response.status);
    throw new Error("The document could not be uploaded. Check file storage configuration and try again.");
  }
  return { key, fileName, fileSize: file.size, contentType };
}

export async function deletePrivateDocument(key: string) {
  const config = getStorageConfig();
  const response = await fetch(objectUrl(config.projectUrl, config.bucket, key), {
    method: "DELETE",
    headers: storageHeaders(config.serviceRoleKey),
    cache: "no-store",
  });
  if (!response.ok && response.status !== 404) {
    console.error("Private document deletion failed with status:", response.status);
    throw new Error("The replaced document could not be removed from file storage.");
  }
}

export async function createPrivateDocumentDownloadUrl(
  key: string,
  fileName: string,
) {
  const config = getStorageConfig();
  const encodedKey = key.split("/").map(encodeURIComponent).join("/");
  const response = await fetch(
    `${config.projectUrl}/storage/v1/object/sign/${encodeURIComponent(config.bucket)}/${encodedKey}`,
    {
      method: "POST",
      headers: {
        ...storageHeaders(config.serviceRoleKey),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ expiresIn: 120, download: sanitizeFileName(fileName) }),
      cache: "no-store",
    },
  );
  if (!response.ok) {
    console.error("Private document signing failed with status:", response.status);
    throw new Error("A secure download link could not be created.");
  }
  const result = (await response.json()) as { signedURL?: unknown };
  if (typeof result.signedURL !== "string") {
    throw new Error("File storage returned an invalid download link.");
  }
  return new URL(result.signedURL, config.projectUrl);
}
