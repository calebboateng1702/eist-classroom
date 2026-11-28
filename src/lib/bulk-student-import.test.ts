import assert from "node:assert/strict";
import test from "node:test";
import {
  generateTemporaryPassword,
  MAX_BULK_ROWS,
  parseCsv,
  parseStudentCsv,
} from "@/lib/bulk-student-import";

const header = "email,firstName,lastName,studentNumber";

test("parseCsv handles quotes, escaped quotes, CRLF, BOM and blank lines", () => {
  const records = parseCsv(
    '\uFEFFa,b\r\n"x, y","say ""hi"""\r\n\r\n"multi\nline",z\r\n',
  );
  assert.deepEqual(records, [
    ["a", "b"],
    ["x, y", 'say "hi"'],
    ["multi\nline", "z"],
  ]);
});

test("parseCsv rejects an unterminated quote", () => {
  assert.throws(() => parseCsv('a,"b\n'), /never closed/);
});

test("parses students, trims values and lowercases emails", () => {
  const result = parseStudentCsv(
    `${header}\n  Ama.Mensah@Example.com , Ama , Mensah , 1234567 \nkofi@example.com,Kofi,Boateng,7654321`,
  );
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.rows.length, 2);
    assert.deepEqual(result.rows[0], {
      email: "ama.mensah@example.com",
      firstName: "Ama",
      lastName: "Mensah",
      studentNumber: "1234567",
    });
  }
});

test("accepts common header aliases in any order", () => {
  const result = parseStudentCsv(
    "Index Number,Surname,Given Name,Email Address\n1234567,Mensah,Ama,ama@example.com",
  );
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.rows[0].studentNumber, "1234567");
    assert.equal(result.rows[0].lastName, "Mensah");
  }
});

test("reports missing columns", () => {
  const result = parseStudentCsv("email,firstName\nama@example.com,Ama");
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.match(result.errors[0], /lastName, studentNumber/);
  }
});

test("reports invalid rows with spreadsheet row numbers", () => {
  const result = parseStudentCsv(
    `${header}\nama@example.com,Ama,Mensah,1\nnot-an-email,Kofi,,2`,
  );
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.errors.length, 1);
    assert.match(result.errors[0], /^Row 3: /);
    assert.match(result.errors[0], /email is not valid/);
    assert.match(result.errors[0], /last name is missing/);
  }
});

test("rejects duplicate emails and duplicate student numbers (case-insensitive)", () => {
  const result = parseStudentCsv(
    `${header}\na@example.com,A,One,AB1\nA@example.com,B,Two,AB2\nc@example.com,C,Three,ab1`,
  );
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.deepEqual(result.errors, [
      "Row 3: email repeats row 2.",
      "Row 4: student number repeats row 2.",
    ]);
  }
});

test("rejects empty files, header-only files and oversized files", () => {
  assert.equal(parseStudentCsv("").ok, false);
  assert.equal(parseStudentCsv(header).ok, false);
  const tooMany = Array.from(
    { length: MAX_BULK_ROWS + 1 },
    (_, index) => `s${index}@example.com,A,B,${index}`,
  );
  const result = parseStudentCsv([header, ...tooMany].join("\n"));
  assert.equal(result.ok, false);
});

test("caps the number of reported errors", () => {
  const rows = Array.from({ length: 40 }, () => "bad,,,");
  const result = parseStudentCsv([header, ...rows].join("\n"));
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.errors.length, 21);
    assert.match(result.errors[20], /20 more problems/);
  }
});

test("temporary passwords are long, spreadsheet-safe and unique", () => {
  const seen = new Set<string>();
  for (let index = 0; index < 200; index += 1) {
    const password = generateTemporaryPassword();
    assert.match(password, /^[A-HJ-NP-Z2-9]{4}(-[A-HJ-NP-Z2-9]{4}){4}$/);
    assert.ok(password.length >= 12);
    seen.add(password);
  }
  assert.equal(seen.size, 200);
});
