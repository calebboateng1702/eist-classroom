import assert from "node:assert/strict";
import test from "node:test";
import {
  MAX_DOCUMENT_BYTES,
  validateDocumentFile,
} from "./private-file-storage";

test("accepts a PDF with the matching MIME type and signature", async () => {
  const file = new File(["%PDF-1.7\n"], "lecture.pdf", {
    type: "application/pdf",
  });
  const result = await validateDocumentFile(file);

  assert.equal(result?.file, file);
  assert.equal(result?.contentType, "application/pdf");
});

test("accepts Office documents with a ZIP signature", async () => {
  const file = new File(
    [Uint8Array.from([0x50, 0x4b, 0x03, 0x04, 0x00])],
    "notes.docx",
    {
      type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    },
  );
  const result = await validateDocumentFile(file);
  assert.equal(
    result?.contentType,
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  );
});

test("rejects mismatched MIME types, invalid signatures, and unsupported extensions", async () => {
  await assert.rejects(
    validateDocumentFile(new File(["%PDF-1.7"], "notes.pdf", { type: "text/plain" })),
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

test("rejects oversized documents and ignores an empty file input", async () => {
  await assert.rejects(
    validateDocumentFile(new File(["x".repeat(MAX_DOCUMENT_BYTES + 1)], "large.txt")),
    /10 MB or smaller/,
  );
  assert.equal(await validateDocumentFile(new File([], "")), null);
});
