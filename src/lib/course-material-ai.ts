import * as yauzl from "yauzl";
import {
  downloadPrivateDocument,
  MAX_DOCUMENT_BYTES,
} from "@/lib/private-file-storage";

const MAX_EXTRACTED_CHARS = 50_000;
const MAX_ARCHIVE_XML_BYTES = 2 * 1024 * 1024;
const MAX_PDF_PAGES = 80;
const MAX_EXCERPT_CHARS = 1_200;
const STOP_WORDS = new Set([
  "about", "after", "again", "also", "and", "are", "because", "been", "before",
  "being", "between", "could", "does", "from", "have", "into", "more", "most",
  "other", "should", "some", "than", "that", "their", "them", "then", "there",
  "these", "they", "this", "those", "through", "what", "when", "where", "which",
  "while", "with", "would", "your",
]);

export type CourseMaterialSource = {
  id: string;
  title: string;
  fileName: string;
  fileUrl: string;
};

export type MaterialSection = {
  materialId: string;
  title: string;
  location: string;
  text: string;
};

export type MaterialExcerpt = {
  citation: number;
  materialId: string;
  title: string;
  location: string;
  text: string;
};

export class CourseMaterialTextError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CourseMaterialTextError";
  }
}

export function isAiSupportedMaterial(fileName: string) {
  return /\.(pdf|txt|docx|pptx)$/i.test(fileName);
}

export async function extractCourseMaterialSections(
  material: CourseMaterialSource,
): Promise<MaterialSection[]> {
  if (!isAiSupportedMaterial(material.fileName)) {
    throw new CourseMaterialTextError(
      "AI reading supports PDF, TXT, DOCX, and PPTX course materials.",
    );
  }

  const response = await downloadPrivateDocument(material.fileUrl, material.fileName);
  const declaredSize = Number(response.headers.get("content-length") ?? 0);
  if (declaredSize > MAX_DOCUMENT_BYTES) {
    throw new CourseMaterialTextError("This course material exceeds the AI reading size limit.");
  }
  const buffer = Buffer.from(await response.arrayBuffer());
  if (!buffer.length || buffer.length > MAX_DOCUMENT_BYTES) {
    throw new CourseMaterialTextError("This course material is empty or exceeds the AI reading size limit.");
  }

  const extension = material.fileName.slice(material.fileName.lastIndexOf(".")).toLowerCase();
  let sections: MaterialSection[];
  if (extension === ".pdf") {
    sections = await extractPdfSections(buffer, material);
  } else if (extension === ".txt") {
    sections = extractPlainTextSections(buffer, material);
  } else {
    sections = await extractOfficeSections(buffer, material, extension);
  }

  const readableSections = sections.filter(({ text }) => text.trim());
  if (!readableSections.length) {
    throw new CourseMaterialTextError(
      "No readable text was found in this material. Scanned PDFs and spreadsheets are not supported yet.",
    );
  }
  return limitSections(readableSections);
}

export function rankMaterialExcerpts(
  sections: readonly MaterialSection[],
  query: string,
  limit = 6,
): MaterialExcerpt[] {
  const queryTerms = tokenize(query);
  if (!queryTerms.length || !Number.isInteger(limit) || limit < 1) return [];

  const chunks = sections.flatMap((section) =>
    splitIntoChunks(section.text).map((text) => ({
      ...section,
      text,
      score: scoreChunk(text, queryTerms),
    })),
  );
  const ranked = chunks
    .filter(({ score }) => score > 0)
    .sort((left, right) => right.score - left.score)
    .slice(0, limit);
  const citationBySection = new Map<string, number>();

  return ranked.map((chunk) => {
    const key = `${chunk.materialId}:${chunk.location}`;
    let citation = citationBySection.get(key);
    if (citation === undefined) {
      citation = citationBySection.size + 1;
      citationBySection.set(key, citation);
    }
    return {
      citation,
      materialId: chunk.materialId,
      title: chunk.title,
      location: chunk.location,
      text: chunk.text,
    };
  });
}

async function extractPdfSections(
  buffer: Buffer,
  material: CourseMaterialSource,
): Promise<MaterialSection[]> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(buffer),
    useSystemFonts: true,
  });
  try {
    const pdf = await loadingTask.promise;
    if (pdf.numPages > MAX_PDF_PAGES) {
      throw new CourseMaterialTextError(
        `This PDF has more than ${MAX_PDF_PAGES} pages and cannot be analyzed in one request.`,
      );
    }
    const sections: MaterialSection[] = [];
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber);
      const content = await page.getTextContent();
      const text = content.items
        .flatMap((item) => ("str" in item && item.str.trim() ? [item.str] : []))
        .join(" ");
      if (text.trim()) {
        sections.push({
          materialId: material.id,
          title: material.title,
          location: `page ${pageNumber}`,
          text,
        });
      }
    }
    return sections;
  } finally {
    await loadingTask.destroy();
  }
}

function extractPlainTextSections(
  buffer: Buffer,
  material: CourseMaterialSource,
): MaterialSection[] {
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(buffer);
  } catch {
    throw new CourseMaterialTextError("This text material is not valid UTF-8.");
  }
  return [
    {
      materialId: material.id,
      title: material.title,
      location: "document",
      text: text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, " "),
    },
  ];
}

async function extractOfficeSections(
  buffer: Buffer,
  material: CourseMaterialSource,
  extension: string,
): Promise<MaterialSection[]> {
  let archive: yauzl.ZipFile | undefined;
  try {
    archive = await yauzl.fromBufferPromise(buffer, {
      autoClose: false,
      decodeStrings: true,
      lazyEntries: true,
      strictFileNames: true,
      validateEntrySizes: true,
    });
    const entries: yauzl.Entry[] = [];
    const selectedNames = extension === ".docx"
      ? new Set(["word/document.xml"])
      : new Set<string>();

    for await (const entry of archive.eachEntry()) {
      const isSlide = extension === ".pptx" && /^ppt\/slides\/slide\d+\.xml$/.test(entry.fileName);
      if (selectedNames.has(entry.fileName) || isSlide) {
        if (entries.length >= 80 || entry.uncompressedSize > MAX_ARCHIVE_XML_BYTES) {
          throw new CourseMaterialTextError("This Office material exceeds the AI reading limits.");
        }
        entries.push(entry);
      }
    }

    const sections: MaterialSection[] = [];
    for (const entry of entries) {
      const stream = await archive.openReadStreamPromise(entry);
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of stream) {
        const data = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        size += data.length;
        if (size > MAX_ARCHIVE_XML_BYTES) {
          stream.destroy();
          throw new CourseMaterialTextError("This Office material exceeds the AI reading limits.");
        }
        chunks.push(data);
      }
      const xml = Buffer.concat(chunks).toString("utf8");
      sections.push({
        materialId: material.id,
        title: material.title,
        location: extension === ".docx"
          ? "document"
          : `slide ${entry.fileName.match(/slide(\d+)\.xml$/)?.[1] ?? ""}`,
        text: xmlToText(xml),
      });
    }
    return sections;
  } catch (error) {
    if (error instanceof CourseMaterialTextError) throw error;
    throw new CourseMaterialTextError(
      "This Office material could not be read. Try exporting it as PDF or TXT.",
    );
  } finally {
    archive?.close();
  }
}

function xmlToText(xml: string) {
  return xml
    .replace(/<(?:w:tab|a:br)\b[^>]*\/>/g, " ")
    .replace(/<\/(?:w:p|a:p)>/g, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&(?:amp|lt|gt|quot|apos|#\d+|#x[\da-f]+);/gi, (entity) => {
      const value = entity.slice(1, -1);
      if (value.startsWith("#x")) return decodeXmlCodePoint(parseInt(value.slice(2), 16));
      if (value.startsWith("#")) return decodeXmlCodePoint(parseInt(value.slice(1), 10));
      return {
        amp: "&",
        lt: "<",
        gt: ">",
        quot: '"',
        apos: "'",
      }[value] ?? entity;
    })
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s+/g, "\n")
    .trim();
}

function decodeXmlCodePoint(value: number) {
  return Number.isInteger(value) && value >= 0 && value <= 0x10ffff
    ? String.fromCodePoint(value)
    : " ";
}

function limitSections(sections: MaterialSection[]) {
  let remaining = MAX_EXTRACTED_CHARS;
  const limited: MaterialSection[] = [];
  for (const section of sections) {
    if (remaining <= 0) break;
    const text = section.text.slice(0, remaining);
    if (text.trim()) limited.push({ ...section, text });
    remaining -= text.length;
  }
  return limited;
}

function splitIntoChunks(text: string) {
  const paragraphs = text.split(/\n{1,}/).map((part) => part.trim()).filter(Boolean);
  const chunks: string[] = [];
  let current = "";
  for (const paragraph of paragraphs) {
    const pieces = paragraph.match(/[\s\S]{1,1200}(?:\s|$)/g) ?? [paragraph];
    for (const piece of pieces) {
      const normalized = piece.trim();
      if (!normalized) continue;
      if (current && current.length + normalized.length + 1 > MAX_EXCERPT_CHARS) {
        chunks.push(current);
        current = "";
      }
      current = current ? `${current} ${normalized}` : normalized;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

function tokenize(value: string) {
  return [
    ...new Set(
      value
        .toLowerCase()
        .match(/[\p{L}\p{N}]{3,}/gu)
        ?.filter((token) => !STOP_WORDS.has(token)) ?? [],
    ),
  ].slice(0, 60);
}

function scoreChunk(text: string, queryTerms: string[]) {
  const terms = new Set(tokenize(text));
  return queryTerms.reduce((score, term) => score + (terms.has(term) ? 1 : 0), 0);
}
