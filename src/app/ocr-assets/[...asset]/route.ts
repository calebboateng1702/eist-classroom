import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { NextResponse } from "next/server";

const nodeModules = join(process.cwd(), "node_modules");
const pdfJsBuildDirectory = join(nodeModules, "pdfjs-dist", "build");
const tesseractPackageDirectory = join(nodeModules, "tesseract.js");
const tesseractCoreDirectory = join(nodeModules, "tesseract.js-core");
const englishModelDirectory = join(nodeModules, "@tesseract.js-data", "eng");

const coreFiles = new Set([
  "tesseract-core.js",
  "tesseract-core.wasm",
  "tesseract-core.wasm.js",
  "tesseract-core-lstm.js",
  "tesseract-core-lstm.wasm",
  "tesseract-core-lstm.wasm.js",
  "tesseract-core-simd.js",
  "tesseract-core-simd.wasm",
  "tesseract-core-simd.wasm.js",
  "tesseract-core-simd-lstm.js",
  "tesseract-core-simd-lstm.wasm",
  "tesseract-core-simd-lstm.wasm.js",
  "tesseract-core-relaxedsimd.js",
  "tesseract-core-relaxedsimd.wasm",
  "tesseract-core-relaxedsimd.wasm.js",
  "tesseract-core-relaxedsimd-lstm.js",
  "tesseract-core-relaxedsimd-lstm.wasm",
  "tesseract-core-relaxedsimd-lstm.wasm.js",
]);

const assets = new Map<string, { path: string; contentType: string }>([
  [
    "pdfjs/6.5.438/pdf.worker.min.mjs",
    {
      path: join(pdfJsBuildDirectory, "pdf.worker.min.mjs"),
      contentType: "text/javascript; charset=utf-8",
    },
  ],
  [
    "tesseract/7.0.0/worker.min.js",
    {
      path: join(tesseractPackageDirectory, "dist", "worker.min.js"),
      contentType: "text/javascript; charset=utf-8",
    },
  ],
  [
    "tesseract/1.0.0/4.0.0_best_int/eng.traineddata.gz",
    {
      path: join(englishModelDirectory, "4.0.0_best_int", "eng.traineddata.gz"),
      contentType: "application/gzip",
    },
  ],
]);

for (const file of coreFiles) {
  assets.set(`tesseract/7.0.0/core/${file}`, {
    path: join(tesseractCoreDirectory, file),
    contentType: file.endsWith(".wasm")
      ? "application/wasm"
      : "text/javascript; charset=utf-8",
  });
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ asset: string[] }> },
) {
  const { asset } = await params;
  const entry = assets.get(asset.join("/"));
  if (!entry) {
    return new NextResponse("Not found", { status: 404 });
  }

  try {
    const body = await readFile(entry.path);
    return new NextResponse(new Uint8Array(body), {
      headers: {
        "Cache-Control": "public, max-age=31536000, immutable",
        "Content-Type": entry.contentType,
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    console.error("Could not load a local OCR asset:", error);
    return new NextResponse("OCR asset unavailable", { status: 503 });
  }
}
