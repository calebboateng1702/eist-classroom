import { randomBytes } from "node:crypto";
import { z } from "zod";

export const MAX_BULK_ROWS = 100;
export const MAX_BULK_BYTES = 128 * 1024;
const MAX_REPORTED_ERRORS = 20;

export type StudentImportRow = {
  email: string;
  firstName: string;
  lastName: string;
  studentNumber: string;
};

export type StudentImportResult =
  | { ok: true; rows: StudentImportRow[] }
  | { ok: false; errors: string[] };

/** Minimal RFC 4180 parser: quotes, escaped quotes, CRLF, BOM, blank lines. */
export function parseCsv(input: string): string[][] {
  const text = input.replace(/^\uFEFF/, "");
  const records: string[][] = [];
  let record: string[] = [];
  let field = "";
  let inQuotes = false;
  let fieldWasQuoted = false;

  const endField = () => {
    record.push(field);
    field = "";
    fieldWasQuoted = false;
  };
  const endRecord = () => {
    endField();
    if (record.length > 1 || record[0].trim() !== "" || fieldWasQuoted) {
      records.push(record);
    }
    record = [];
  };

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];

    if (inQuotes) {
      if (char === '"') {
        if (text[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
      }
      continue;
    }

    if (char === '"' && field === "") {
      inQuotes = true;
      fieldWasQuoted = true;
    } else if (char === ",") {
      endField();
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[index + 1] === "\n") {
        index += 1;
      }
      endRecord();
    } else {
      field += char;
    }
  }

  if (inQuotes) {
    throw new Error("The CSV has a quoted value that is never closed.");
  }
  if (field !== "" || record.length > 0) {
    endRecord();
  }
  return records;
}

const columnAliases: Record<keyof StudentImportRow, string[]> = {
  email: ["email", "emailaddress"],
  firstName: ["firstname", "givenname", "forename"],
  lastName: ["lastname", "surname", "familyname"],
  studentNumber: ["studentnumber", "studentno", "studentid", "indexnumber", "indexno"],
};

function normaliseHeader(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

const rowSchema = z.object({
  email: z
    .string()
    .trim()
    .max(254, "email is too long")
    .email("email is not valid")
    .transform((value) => value.toLowerCase()),
  firstName: z.string().trim().min(1, "first name is missing").max(80, "first name is too long"),
  lastName: z.string().trim().min(1, "last name is missing").max(80, "last name is too long"),
  studentNumber: z
    .string()
    .trim()
    .min(1, "student number is missing")
    .max(40, "student number is too long"),
});

export function parseStudentCsv(input: string): StudentImportResult {
  let records: string[][];
  try {
    records = parseCsv(input);
  } catch (error) {
    return {
      ok: false,
      errors: [error instanceof Error ? error.message : "The CSV could not be read."],
    };
  }

  if (records.length === 0) {
    return { ok: false, errors: ["The file is empty."] };
  }

  const headers = records[0].map(normaliseHeader);
  const columnIndex = {} as Record<keyof StudentImportRow, number>;
  const missing: string[] = [];
  for (const key of Object.keys(columnAliases) as (keyof StudentImportRow)[]) {
    const index = headers.findIndex((header) => columnAliases[key].includes(header));
    if (index === -1) {
      missing.push(key);
    }
    columnIndex[key] = index;
  }
  if (missing.length > 0) {
    return {
      ok: false,
      errors: [
        `Missing column${missing.length > 1 ? "s" : ""}: ${missing.join(", ")}. ` +
          "The header row must contain email, firstName, lastName and studentNumber.",
      ],
    };
  }

  const dataRecords = records.slice(1);
  if (dataRecords.length === 0) {
    return { ok: false, errors: ["The file has a header row but no students."] };
  }
  if (dataRecords.length > MAX_BULK_ROWS) {
    return {
      ok: false,
      errors: [
        `The file has ${dataRecords.length} students. Import at most ${MAX_BULK_ROWS} at a time.`,
      ],
    };
  }

  const errors: string[] = [];
  const rows: StudentImportRow[] = [];
  const seenEmails = new Map<string, number>();
  const seenNumbers = new Map<string, number>();

  dataRecords.forEach((record, offset) => {
    const rowNumber = offset + 2; // header is row 1, as in a spreadsheet
    const parsed = rowSchema.safeParse({
      email: record[columnIndex.email] ?? "",
      firstName: record[columnIndex.firstName] ?? "",
      lastName: record[columnIndex.lastName] ?? "",
      studentNumber: record[columnIndex.studentNumber] ?? "",
    });

    if (!parsed.success) {
      const reasons = [...new Set(parsed.error.issues.map((issue) => issue.message))];
      errors.push(`Row ${rowNumber}: ${reasons.join("; ")}.`);
      return;
    }

    const emailRow = seenEmails.get(parsed.data.email);
    if (emailRow !== undefined) {
      errors.push(`Row ${rowNumber}: email repeats row ${emailRow}.`);
      return;
    }
    const numberKey = parsed.data.studentNumber.toLowerCase();
    const numberRow = seenNumbers.get(numberKey);
    if (numberRow !== undefined) {
      errors.push(`Row ${rowNumber}: student number repeats row ${numberRow}.`);
      return;
    }

    seenEmails.set(parsed.data.email, rowNumber);
    seenNumbers.set(numberKey, rowNumber);
    rows.push(parsed.data);
  });

  if (errors.length > 0) {
    const shown = errors.slice(0, MAX_REPORTED_ERRORS);
    if (errors.length > shown.length) {
      shown.push(`...and ${errors.length - shown.length} more problems.`);
    }
    return { ok: false, errors: shown };
  }

  return { ok: true, rows };
}

const PASSWORD_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // 32 symbols, no 0/O/1/I

/**
 * 100-bit random password in five dash-separated groups. It always starts with
 * a letter and never contains characters a spreadsheet treats as a formula,
 * so it survives being opened in Excel or Sheets and is easy to type.
 */
export function generateTemporaryPassword() {
  const bytes = randomBytes(20);
  const symbols = Array.from(bytes, (byte) => PASSWORD_ALPHABET[byte & 31]);
  const groups: string[] = [];
  for (let index = 0; index < symbols.length; index += 4) {
    groups.push(symbols.slice(index, index + 4).join(""));
  }
  return groups.join("-");
}
