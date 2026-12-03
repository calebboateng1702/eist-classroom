import { randomBytes } from "node:crypto";
import assert from "node:assert/strict";
import test from "node:test";
import * as yazl from "yazl";
import {
  MAX_DOCUMENT_BYTES,
  createPrivateUploadUrl,
  downloadPrivateDocument,
  inspectPrivateDocument,
  validateDocumentFile,
} from "./private-file-storage";

const OFFICE_TYPES = {
  ".docx": {
    fileName: "notes.docx",
    mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    mainFile: "word/document.xml",
    rootElement: "document",
    contentType:
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml",
  },
  ".pptx": {
    fileName: "slides.pptx",
    mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    mainFile: "ppt/presentation.xml",
    rootElement: "presentation",
    contentType:
      "application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml",
  },
  ".xlsx": {
    fileName: "workbook.xlsx",
    mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    mainFile: "xl/workbook.xml",
    rootElement: "workbook",
    contentType:
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml",
  },
} as const;

async function createZip(
  files: Array<{ name: string; content: string | Buffer }>,
): Promise<Buffer> {
  const zip = new yazl.ZipFile();

  for (const file of files) {
    zip.addBuffer(
  typeof file.content === "string"
    ? Buffer.from(file.content)
    : file.content,
  file.name,
  { compress: true },
);
  }

  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];

    zip.outputStream.on("data", (chunk: Buffer) => chunks.push(chunk));
    zip.outputStream.on("error", reject);
    zip.outputStream.on("end", () => resolve(Buffer.concat(chunks)));

    zip.end();
  });
}
function forgeCentralDirectorySize(
  archive: Buffer,
  fileName: string,
  declaredSize: number,
): Buffer {
  const result = Buffer.from(archive);
  let offset = 0;

  while (offset < result.length) {
    const signature = result.readUInt32LE(offset);

    if (signature !== 0x02014b50) {
      offset++;
      continue;
    }

    const nameLength = result.readUInt16LE(offset + 28);
    const extraLength = result.readUInt16LE(offset + 30);
    const commentLength = result.readUInt16LE(offset + 32);

    const name = result
      .subarray(offset + 46, offset + 46 + nameLength)
      .toString("utf8");

    if (name === fileName) {
      result.writeUInt32LE(declaredSize, offset + 24);
      return result;
    }

    offset += 46 + nameLength + extraLength + commentLength;
  }

  throw new Error("ZIP entry not found.");
}
function forgeEncryptionFlag(
  archive: Buffer,
  fileName: string,
): Buffer {
  const result = Buffer.from(archive);
  const targetName = Buffer.from(fileName);

  // Local file header
  let offset = 0;

  while ((offset = result.indexOf(
    Buffer.from([0x50, 0x4b, 0x03, 0x04]),
    offset,
  )) !== -1) {
    const nameLength = result.readUInt16LE(offset + 26);
    const nameStart = offset + 30;

    if (
      result.subarray(nameStart, nameStart + nameLength).equals(targetName)
    ) {
      const flags = result.readUInt16LE(offset + 6);
      result.writeUInt16LE(flags | 0x0001, offset + 6);
      break;
    }

    offset = nameStart + nameLength;
  }

  // Central directory header
  offset = 0;

  while ((offset = result.indexOf(
    Buffer.from([0x50, 0x4b, 0x01, 0x02]),
    offset,
  )) !== -1) {
    const nameLength = result.readUInt16LE(offset + 28);
    const nameStart = offset + 46;

    if (
      result.subarray(nameStart, nameStart + nameLength).equals(targetName)
    ) {
      const flags = result.readUInt16LE(offset + 8);
      result.writeUInt16LE(flags | 0x0001, offset + 8);
      break;
    }

    offset = nameStart + nameLength;
  }

  return result;
}

test("rejects encrypted Office archive entries", async () => {
  const fileName = "word/locked.bin";

  const originalArchive = await createOfficeDocument(".docx", [
    {
      name: fileName,
      content: "This entry will be marked as encrypted.",
    },
  ]).then(async (file) => Buffer.from(await file.arrayBuffer()));

  const encryptedArchive = forgeEncryptionFlag(
    originalArchive,
    fileName,
  );

  const file = new File(
    [new Uint8Array(encryptedArchive)],
    "encrypted.docx",
    { type: OFFICE_TYPES[".docx"].mime },
  );

  await assert.rejects(
    validateDocumentFile(file),
    /Office document is invalid/,
  );
});
async function createOfficeDocument(
  extension: keyof typeof OFFICE_TYPES,
  extraFiles: Array<{ name: string; content: string | Buffer }> = [],
  relationshipTarget?: string,
  mainXml?: string,
) {
  const structure = OFFICE_TYPES[extension];

  const buffer = await createZip([
    {
      name: "[Content_Types].xml",
      content: `<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/${structure.mainFile}" ContentType="${structure.contentType}"/></Types>`,
    },
    {
      name: "_rels/.rels",
      content: `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="${relationshipTarget ?? structure.mainFile}"/></Relationships>`,
    },
    {
      name: structure.mainFile,
      content:
        mainXml ??
        `<?xml version="1.0"?><${structure.rootElement}><body>Test content</body></${structure.rootElement}>`,
    },
    ...extraFiles,
  ]);

  return new File([new Uint8Array(buffer)], structure.fileName, {
    type: structure.mime,
  });
}

test("rejects Office archives with an incorrect root relationship target", async () => {
  const file = await createOfficeDocument(
    ".docx",
    [],
    "word/wrong-document.xml",
  );

  await assert.rejects(
    validateDocumentFile(file),
    /Office document is invalid/,
  );
});

test("rejects Office archives with malformed main document XML", async () => {
  const file = await createOfficeDocument(
    ".docx",
    [],
    undefined,
    '<?xml version="1.0"?><document><body>Missing closing tags',
  );

  await assert.rejects(
    validateDocumentFile(file),
    /Office document is invalid/,
  );
});

test("accepts a PDF with the matching MIME type and signature", async () => {
  const file = new File(["%PDF-1.7\n"], "lecture.pdf", {
    type: "application/pdf",
  });
  const result = await validateDocumentFile(file);

  assert.equal(result?.file, file);
  assert.equal(result?.contentType, "application/pdf");
});

test("accepts structurally valid DOCX, PPTX and XLSX archives", async () => {
  for (const extension of Object.keys(OFFICE_TYPES) as Array<
    keyof typeof OFFICE_TYPES
  >) {
    const file = await createOfficeDocument(extension);
    const result = await validateDocumentFile(file);

    assert.equal(result?.file, file);
    assert.equal(result?.contentType, OFFICE_TYPES[extension].mime);
  }
});

test("rejects a generic ZIP renamed as an Office document", async () => {
  const buffer = await createZip([
    { name: "hello.txt", content: "Not an Office document" },
  ]);

  const file = new File(
    [new Uint8Array(buffer)],
    "fake.docx",
    { type: OFFICE_TYPES[".docx"].mime },
  );

  await assert.rejects(
    validateDocumentFile(file),
    /Office document is invalid/,
  );
});

test("rejects Office archives missing required internal files", async () => {
  const buffer = await createZip([
    {
      name: "[Content_Types].xml",
      content: '<?xml version="1.0"?><Types/>',
    },
    {
      name: "_rels/.rels",
      content: '<Relationships/>',
    },
  ]);

  const file = new File(
    [new Uint8Array(buffer)],
    "incomplete.docx",
    { type: OFFICE_TYPES[".docx"].mime },
  );

  await assert.rejects(
    validateDocumentFile(file),
    /Office document is invalid/,
  );
});

test("rejects duplicate archive entry names", async () => {
  const file = await createOfficeDocument(".docx", [
    { name: "word/document.xml", content: "<document/>" },
  ]);

  await assert.rejects(
    validateDocumentFile(file),
    /Office document is invalid/,
  );
});

test("rejects archives with excessive entry counts", async () => {
  const extraFiles = Array.from({ length: 500 }, (_, index) => ({
    name: `extra/file-${index}.xml`,
    content: "<x/>",
  }));

  const file = await createOfficeDocument(".docx", extraFiles);

  await assert.rejects(
    validateDocumentFile(file),
    /Office document is invalid/,
  );
});

test("rejects entries with excessive decompressed sizes", async () => {
  const file = await createOfficeDocument(".docx", [
    {
      name: "word/large.xml",
      content: "x".repeat(25 * 1024 * 1024 + 1),
    },
  ]);

  await assert.rejects(
    validateDocumentFile(file),
    /Office document is invalid/,
  );
});


test("rejects archives whose actual decompressed size exceeds their declared size", async () => {
  const fileName = "word/oversized.bin";

  // Generate 8 MB of random data and repeat it four times.
  // The ZIP should remain below the 10 MB upload limit.
  const expandedContent = Buffer.alloc(
  26 * 1024 * 1024,
  0x41,
);

  const originalArchive = await createZip([
    {
      name: fileName,
      content: expandedContent,
    },
  ]);

  assert.ok(
    originalArchive.length <= MAX_DOCUMENT_BYTES,
    `Test archive is too large: ${originalArchive.length} bytes`,
  );

  const forgedArchive = forgeCentralDirectorySize(
    originalArchive,
    fileName,
    1024,
  );

  const file = new File(
    [new Uint8Array(forgedArchive)],
    "forged.docx",
    { type: OFFICE_TYPES[".docx"].mime },
  );

  await assert.rejects(
    validateDocumentFile(file),
    /Office document is invalid/,
  );
});


test("rejects archives whose combined decompressed size exceeds 100 MB", async () => {
  // A 16 KB random pattern repeated to create a 21 MB entry.
  // This keeps the compression ratio below the configured 100:1 limit.
  const pattern = randomBytes(16 * 1024);
  const entryContent = Buffer.concat(
    Array.from({ length: 21 * 64 }, () => pattern),
  );

  const extraFiles = Array.from({ length: 5 }, (_, index) => ({
    name: `word/aggregate-${index}.bin`,
    content: entryContent,
  }));

  const file = await createOfficeDocument(".docx", extraFiles);

  // The compressed upload must fit within the 10 MB limit.
  assert.ok(
    file.size <= MAX_DOCUMENT_BYTES,
    `Compressed archive is too large: ${file.size} bytes`,
  );

  await assert.rejects(
    validateDocumentFile(file),
    /Office document is invalid/,
  );
});


test("rejects suspicious compression ratios", async () => {
  const file = await createOfficeDocument(".docx", [
    {
      name: "word/compressed.xml",
      content: "A".repeat(100_000),
    },
  ]);

  await assert.rejects(
    validateDocumentFile(file),
    /Office document is invalid/,
  );
});

test("rejects malformed ZIP data", async () => {
  const file = new File(
    [Uint8Array.from([0x50, 0x4b, 0x03, 0x04, 0x00])],
    "broken.docx",
    { type: OFFICE_TYPES[".docx"].mime },
  );

  await assert.rejects(
    validateDocumentFile(file),
    /Office document is invalid/,
  );
});

test("rejects mismatched MIME types, invalid signatures, and unsupported extensions", async () => {
  await assert.rejects(
    validateDocumentFile(
      new File(["%PDF-1.7"], "notes.pdf", { type: "text/plain" }),
    ),
    /does not match/,
  );

  await assert.rejects(
    validateDocumentFile(new File(["not a PDF"], "notes.pdf")),
    /valid PDF/,
  );

  await assert.rejects(
    validateDocumentFile(new File(["data"], "archive.zip")),
    /PDF, DOCX, PPTX, XLSX, or TXT/,
  );
});

test("accepts plain text files", async () => {
  const file = new File(["Lecture notes"], "notes.txt", {
    type: "text/plain",
  });

  const result = await validateDocumentFile(file);

  assert.equal(result?.file, file);
  assert.equal(result?.contentType, "text/plain");
});

test("rejects oversized documents and ignores an empty file input", async () => {
  await assert.rejects(
    validateDocumentFile(
      new File(["x".repeat(MAX_DOCUMENT_BYTES + 1)], "large.txt"),
    ),
    /10 MB or smaller/,
  );

  assert.equal(await validateDocumentFile(new File([], "")), null);
});

test("streams private downloads through the app without creating a shareable signed URL", async () => {
  const previous = {
    url: process.env.SUPABASE_URL,
    key: process.env.SUPABASE_SECRET_KEY,
    bucket: process.env.SUPABASE_STORAGE_BUCKET,
  };

  const originalFetch = globalThis.fetch;
  let requestUrl = "";
  let requestInit: RequestInit | undefined;

  process.env.SUPABASE_URL = "https://storage.example.test";
  process.env.SUPABASE_SECRET_KEY = "test-service-key";
  process.env.SUPABASE_STORAGE_BUCKET = "private-test-bucket";

  globalThis.fetch = async (input, init) => {
    requestUrl = String(input);
    requestInit = init;

    return new Response("private assignment content", {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Length": "26",
      },
    });
  };

  try {
    const response = await downloadPrivateDocument(
      "submissions/00000000-0000-4000-8000-000000000001/00000000-0000-4000-8000-000000000002/00000000-0000-4000-8000-000000000003/Report final.pdf",
      "Report final.pdf",
    );

    assert.equal(
      requestUrl,
      "https://storage.example.test/storage/v1/object/private-test-bucket/submissions/00000000-0000-4000-8000-000000000001/00000000-0000-4000-8000-000000000002/00000000-0000-4000-8000-000000000003/Report%20final.pdf",
    );
    assert.equal(requestInit?.method, "GET");
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("location"), null);
    assert.equal(
      response.headers.get("cache-control"),
      "private, no-store",
    );
    assert.match(
      response.headers.get("content-disposition") ?? "",
      /attachment/,
    );
    assert.equal(response.headers.get("content-type"), "application/pdf");
    assert.equal(response.headers.get("x-content-type-options"), "nosniff");
    assert.equal(await response.text(), "private assignment content");
  } finally {
    globalThis.fetch = originalFetch;
    restoreEnvironment("SUPABASE_URL", previous.url);
    restoreEnvironment("SUPABASE_SECRET_KEY", previous.key);
    restoreEnvironment("SUPABASE_STORAGE_BUCKET", previous.bucket);
  }
});

test("creates a signed upload URL only for a valid private quiz-video path", async () => {
  const previous = {
    url: process.env.SUPABASE_URL,
    key: process.env.SUPABASE_SECRET_KEY,
    bucket: process.env.SUPABASE_STORAGE_BUCKET,
  };
  const originalFetch = globalThis.fetch;
  let requestUrl = "";
  let requestInit: RequestInit | undefined;
  process.env.SUPABASE_URL = "https://storage.example.test";
  process.env.SUPABASE_SECRET_KEY = "test-service-key";
  process.env.SUPABASE_STORAGE_BUCKET = "private-test-bucket";
  globalThis.fetch = async (input, init) => {
    requestUrl = String(input);
    requestInit = init;
    const requestPath = new URL(requestUrl).pathname.replace("/storage/v1", "");
    return Response.json({
      url: `${requestPath}?token=short-lived`,
    });
  };

  try {
    const result = await createPrivateUploadUrl(
      "quiz-videos/00000000-0000-4000-8000-000000000001/00000000-0000-4000-8000-000000000002",
      "answer.webm",
    );
    assert.match(requestUrl, /\/storage\/v1\/object\/upload\/sign\/private-test-bucket\/quiz-videos\//);
    assert.equal(requestInit?.method, "POST");
    const parsedUrl = new URL(result.signedUrl);
    assert.equal(parsedUrl.origin, "https://storage.example.test");
    assert.ok(parsedUrl.pathname.endsWith(`/private-test-bucket/${result.key}`));
    assert.equal(parsedUrl.searchParams.get("token"), "short-lived");
    assert.equal(result.key.split("/").length, 5);
    await assert.rejects(
      createPrivateUploadUrl("quiz-videos/not-a-session/not-an-attempt", "answer.webm"),
      /Invalid private document storage folder/,
    );
  } finally {
    globalThis.fetch = originalFetch;
    restoreEnvironment("SUPABASE_URL", previous.url);
    restoreEnvironment("SUPABASE_SECRET_KEY", previous.key);
    restoreEnvironment("SUPABASE_STORAGE_BUCKET", previous.bucket);
  }
});

test("inspects private video metadata and reads only the file header", async () => {
  const previous = {
    url: process.env.SUPABASE_URL,
    key: process.env.SUPABASE_SECRET_KEY,
    bucket: process.env.SUPABASE_STORAGE_BUCKET,
  };
  const originalFetch = globalThis.fetch;
  const requestMethods: string[] = [];
  process.env.SUPABASE_URL = "https://storage.example.test";
  process.env.SUPABASE_SECRET_KEY = "test-service-key";
  process.env.SUPABASE_STORAGE_BUCKET = "private-test-bucket";
  globalThis.fetch = async (_input, init) => {
    requestMethods.push(init?.method ?? "GET");
    if (init?.method === "HEAD") {
      return new Response(null, {
        status: 200,
        headers: { "Content-Length": "256", "Content-Type": "video/webm" },
      });
    }
    return new Response(Uint8Array.from([0x1a, 0x45, 0xdf, 0xa3]), {
      status: 206,
    });
  };

  try {
    const metadata = await inspectPrivateDocument(
      "quiz-videos/00000000-0000-4000-8000-000000000001/00000000-0000-4000-8000-000000000002/00000000-0000-4000-8000-000000000003/answer.webm",
    );
    assert.equal(metadata?.fileSize, 256);
    assert.equal(metadata?.contentType, "video/webm");
    assert.deepEqual(metadata?.header, Uint8Array.from([0x1a, 0x45, 0xdf, 0xa3]));
    assert.deepEqual(requestMethods, ["HEAD", "GET"]);
  } finally {
    globalThis.fetch = originalFetch;
    restoreEnvironment("SUPABASE_URL", previous.url);
    restoreEnvironment("SUPABASE_SECRET_KEY", previous.key);
    restoreEnvironment("SUPABASE_STORAGE_BUCKET", previous.bucket);
  }
});

function restoreEnvironment(name: string, value: string | undefined) {
  if (value === undefined) {
    delete process.env[name];
  } else {
    process.env[name] = value;
  }
}
