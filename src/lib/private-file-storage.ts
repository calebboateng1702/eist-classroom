import { randomUUID } from "node:crypto";
import { z } from "zod";
import * as yauzl from "yauzl";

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

const UUID_SEGMENT =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function validatePrivateDocumentFolder(folder: string) {
  const segments = folder.split("/");

  const isValid =
    segments.length === 3 &&
    ["submissions", "materials", "quiz-proctoring", "quiz-videos"].includes(segments[0]) &&
    segments.slice(1).every((segment) => UUID_SEGMENT.test(segment));

  if (!isValid) {
    throw new Error("Invalid private document storage folder.");
  }
}

function validatePrivateDocumentKey(key: string) {
  const segments = key.split("/");

  const isValid =
    segments.length === 5 &&
    ["submissions", "materials", "quiz-proctoring", "quiz-videos"].includes(segments[0]) &&
    segments.slice(1, 4).every((segment) => UUID_SEGMENT.test(segment)) &&
    segments[4].length > 0 &&
    segments[4].length <= 120 &&
    segments[4] === sanitizeFileName(segments[4]);

  if (!isValid) {
    throw new Error("Invalid private document storage key.");
  }
}

const MAX_ARCHIVE_ENTRIES = 500;
const MAX_ARCHIVE_UNCOMPRESSED_BYTES = 100 * 1024 * 1024;
const MAX_ARCHIVE_ENTRY_BYTES = 25 * 1024 * 1024;
const MAX_COMPRESSION_RATIO = 100;
const MAX_XML_BYTES = 1024 * 1024;

const officeDocumentStructures = {
  ".docx": {
    mainFile: "word/document.xml",
    contentType:
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml",
    rootElement: "document",
  },
  ".pptx": {
    mainFile: "ppt/presentation.xml",
    contentType:
      "application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml",
    rootElement: "presentation",
  },
  ".xlsx": {
    mainFile: "xl/workbook.xml",
    contentType:
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml",
    rootElement: "workbook",
  },
} as const;


async function inspectOfficeArchive(
  file: File,
  extension: ".docx" | ".pptx" | ".xlsx",
): Promise<void> {
  const buffer = Buffer.from(await file.arrayBuffer());

  let archive: yauzl.ZipFile | undefined;

  try {
    archive = await yauzl.fromBufferPromise(buffer, {
      autoClose: false,
      lazyEntries: true,
      decodeStrings: true,
      validateEntrySizes: true,
      strictFileNames: true,
    });

    const entries = new Map<string, yauzl.Entry>();
    let declaredTotalBytes = 0;

    for await (const entry of archive.eachEntry()) {
      const name = entry.fileName;

      if (
        !name ||
        name.startsWith("/") ||
        name.includes("\\") ||
        name.split("/").includes("..") ||
        name.includes("\0")
      ) {
        throw new Error("Invalid archive entry.");
      }

      if (entries.has(name)) {
        throw new Error("Duplicate archive entries are not allowed.");
      }

      if (entries.size >= MAX_ARCHIVE_ENTRIES) {
        throw new Error("Too many archive entries.");
      }

      if (entry.isEncrypted() || !entry.canDecodeFileData()) {
        throw new Error("Encrypted or unsupported archive entry.");
      }

      if (![0, 8].includes(entry.compressionMethod)) {
        throw new Error("Unsupported compression method.");
      }

      if (
        !Number.isSafeInteger(entry.uncompressedSize) ||
        !Number.isSafeInteger(entry.compressedSize) ||
        entry.uncompressedSize < 0 ||
        entry.compressedSize < 0
      ) {
        throw new Error("Invalid archive entry size.");
      }

      if (entry.uncompressedSize > MAX_ARCHIVE_ENTRY_BYTES) {
        throw new Error("Archive entry exceeds the size limit.");
      }

      if (
        entry.uncompressedSize > 0 &&
        entry.compressedSize === 0
      ) {
        throw new Error("Invalid archive compression data.");
      }

      const ratio =
        entry.uncompressedSize / Math.max(entry.compressedSize, 1);

      if (ratio > MAX_COMPRESSION_RATIO) {
        throw new Error("Unsafe compression ratio.");
      }

      declaredTotalBytes += entry.uncompressedSize;

      if (declaredTotalBytes > MAX_ARCHIVE_UNCOMPRESSED_BYTES) {
        throw new Error("Archive exceeds the total size limit.");
      }

      entries.set(name, entry);
    }

    const structure = officeDocumentStructures[extension];

    const requiredFiles = [
      "[Content_Types].xml",
      "_rels/.rels",
      structure.mainFile,
    ];

    for (const name of requiredFiles) {
      if (!entries.has(name)) {
        throw new Error("Missing required Office document component.");
      }
    }

    const xmlFiles = new Set(requiredFiles);
    const xmlContents = new Map<string, string>();

    let actualTotalBytes = 0;

    // Decompress every entry and enforce limits using actual streamed bytes.
    for (const [name, entry] of entries) {
      const stream = await archive.openReadStreamPromise(entry);

      const isRequiredXml = xmlFiles.has(name);
      const chunks: Buffer[] = [];

      let actualEntryBytes = 0;

      for await (const chunk of stream) {
        const data = Buffer.isBuffer(chunk)
          ? chunk
          : Buffer.from(chunk);

        actualEntryBytes += data.length;
        actualTotalBytes += data.length;

        if (actualEntryBytes > MAX_ARCHIVE_ENTRY_BYTES) {
          stream.destroy();
          throw new Error("Actual archive entry size exceeds the limit.");
        }

        if (actualTotalBytes > MAX_ARCHIVE_UNCOMPRESSED_BYTES) {
          stream.destroy();
          throw new Error("Actual archive size exceeds the limit.");
        }

        if (isRequiredXml) {
          if (actualEntryBytes > MAX_XML_BYTES) {
            stream.destroy();
            throw new Error("Office XML metadata exceeds the limit.");
          }

          chunks.push(data);
        }
      }

      if (actualEntryBytes !== entry.uncompressedSize) {
        throw new Error("Archive entry size does not match its metadata.");
      }

      if (isRequiredXml) {
        xmlContents.set(
          name,
          Buffer.concat(chunks).toString("utf8"),
        );
      }
    }

    const contentTypes = xmlContents.get("[Content_Types].xml");
    const relationships = xmlContents.get("_rels/.rels");
    const mainDocument = xmlContents.get(structure.mainFile);

    if (!contentTypes || !relationships || !mainDocument) {
      throw new Error("Required Office XML files could not be read.");
    }

    if (
      !contentTypes.includes(structure.contentType) ||
      !contentTypes.includes(`/${structure.mainFile}`)
    ) {
      throw new Error("Invalid Office content type declaration.");
    }

    const relationshipTags =
      relationships.match(/<Relationship\b[^>]*>/g) ?? [];

    const hasCorrectRelationship = relationshipTags.some((tag) => {
      const type = tag.match(/\bType\s*=\s*["']([^"']+)["']/)?.[1];
      const target = tag.match(/\bTarget\s*=\s*["']([^"']+)["']/)?.[1];

      return (
        type?.endsWith("/officeDocument") &&
        target?.replace(/^\/+/, "") === structure.mainFile
      );
    });

    if (!hasCorrectRelationship) {
      throw new Error("Invalid Office document root relationship.");
    }

    const rootElement = structure.rootElement;

    const openingRoot = new RegExp(
      `<(?:[\\w.-]+:)?${rootElement}(?:\\s[^>]*)?>`,
    );

    const closingRoot = new RegExp(
      `</(?:[\\w.-]+:)?${rootElement}\\s*>`,
    );

    if (
      !mainDocument.includes("<?xml") ||
      !openingRoot.test(mainDocument) ||
      !closingRoot.test(mainDocument)
    ) {
      throw new Error("Invalid Office main document XML.");
    }
  } catch {
    throw new Error(
      "This Office document is invalid, corrupted, or uses unsupported archive features.",
    );
  } finally {
    archive?.close();
  }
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

    await inspectOfficeArchive(
      value,
      extension as ".docx" | ".pptx" | ".xlsx",
    );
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
  validatePrivateDocumentFolder(folder);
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

export async function createPrivateUploadUrl(
  folder: string,
  fileName: string,
): Promise<{ key: string; fileName: string; signedUrl: string }> {
  validatePrivateDocumentFolder(folder);
  const config = getStorageConfig();
  const safeName = sanitizeFileName(fileName);
  const key = `${folder}/${randomUUID()}/${safeName}`;
  const encodedKey = key.split("/").map(encodeURIComponent).join("/");
  const endpoint =
    `${config.projectUrl}/storage/v1/object/upload/sign/` +
    `${encodeURIComponent(config.bucket)}/${encodedKey}`;
  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      ...storageHeaders(config.serviceRoleKey),
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ upsert: false }),
    cache: "no-store",
  });
  if (!response.ok) {
    console.error("Private upload URL creation failed with status:", response.status);
    throw new Error("A secure video upload could not be prepared.");
  }

  let payload: { url?: unknown };
  try {
    payload = (await response.json()) as { url?: unknown };
  } catch {
    throw new Error("The file-storage service returned an invalid upload URL.");
  }
  if (typeof payload.url !== "string" || !payload.url) {
    throw new Error("The file-storage service returned an invalid upload URL.");
  }
  const signedUrl = payload.url.startsWith("https://")
    ? new URL(payload.url)
    : new URL(
        `${config.projectUrl}/storage/v1/${payload.url.replace(/^\/+/, "")}`,
      );
  const expectedSignedPath =
    `/storage/v1/object/upload/sign/${encodeURIComponent(config.bucket)}/${encodedKey}`;
  if (
    signedUrl.origin !== new URL(config.projectUrl).origin ||
    signedUrl.pathname !== expectedSignedPath
  ) {
    throw new Error("The file-storage service returned an unsafe upload URL.");
  }
  return { key, fileName: safeName, signedUrl: signedUrl.toString() };
}

export async function deletePrivateDocument(key: string) {
  validatePrivateDocumentKey(key);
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

export async function inspectPrivateDocument(
  key: string,
): Promise<{ fileSize: number; contentType: string; header: Uint8Array } | null> {
  validatePrivateDocumentKey(key);
  const config = getStorageConfig();
  const headers = storageHeaders(config.serviceRoleKey);
  const url = objectUrl(config.projectUrl, config.bucket, key);
  const metadataResponse = await fetch(url, {
    method: "HEAD",
    headers,
    cache: "no-store",
  });
  if (metadataResponse.status === 404) return null;
  if (!metadataResponse.ok) {
    console.error("Private document metadata lookup failed with status:", metadataResponse.status);
    throw new Error("The uploaded file could not be verified.");
  }
  const fileSize = Number(metadataResponse.headers.get("content-length"));
  const contentType = metadataResponse.headers.get("content-type")?.split(";")[0].trim();
  if (!Number.isSafeInteger(fileSize) || fileSize < 0 || !contentType) {
    throw new Error("The uploaded file has invalid storage metadata.");
  }

  const headerResponse = await fetch(url, {
    method: "GET",
    headers: { ...headers, Range: "bytes=0-11" },
    cache: "no-store",
  });
  if (!headerResponse.ok || !headerResponse.body) {
    console.error("Private document header lookup failed with status:", headerResponse.status);
    throw new Error("The uploaded file could not be verified.");
  }
  const reader = headerResponse.body.getReader();
  const firstChunk = await reader.read();
  await reader.cancel();
  return {
    fileSize,
    contentType,
    header: firstChunk.value?.slice(0, 12) ?? new Uint8Array(),
  };
}

export async function downloadPrivateDocument(
  key: string,
  fileName: string,
  disposition: "attachment" | "inline" = "attachment",
): Promise<Response> {
  validatePrivateDocumentKey(key);
  const config = getStorageConfig();
  const response = await fetch(objectUrl(config.projectUrl, config.bucket, key), {
    method: "GET",
    headers: storageHeaders(config.serviceRoleKey),
    cache: "no-store",
  });
  if (!response.ok || !response.body) {
    console.error("Private document download failed with status:", response.status);
    throw new Error("The document could not be downloaded.");
  }

  const safeName = sanitizeFileName(fileName);
  const fallbackName = safeName.replace(/[^A-Za-z0-9._ -]/g, "_").replace(/["\\]/g, "_");
  const encodedName = encodeURIComponent(safeName).replace(
    /['()*]/g,
    (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  const headers = new Headers({
    "Cache-Control": "private, no-store",
    "Content-Disposition": `${disposition}; filename="${fallbackName}"; filename*=UTF-8''${encodedName}`,
    "Content-Type": response.headers.get("content-type") || "application/octet-stream",
    "X-Content-Type-Options": "nosniff",
  });
  const contentLength = response.headers.get("content-length");
  if (contentLength) headers.set("Content-Length", contentLength);

  return new Response(response.body, { headers });
}
