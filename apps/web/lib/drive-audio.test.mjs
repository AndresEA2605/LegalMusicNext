import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

const source = await readFile(new URL("./drive-audio.ts", import.meta.url), "utf8");
const javascript = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const { isGoogleDriveFolderLink, parseDriveAudioLink } = await import(`data:text/javascript;base64,${Buffer.from(javascript).toString("base64")}`);

test("extracts a file ID and prepares a Drive audio URL", () => {
  const link = parseDriveAudioLink("https://drive.google.com/file/d/abcdefghijk123456/view?usp=sharing");

  assert.equal(link?.fileId, "abcdefghijk123456");
  assert.equal(link?.playbackUrl, "https://drive.google.com/uc?export=download&id=abcdefghijk123456");
  assert.equal(link?.downloadUrl, link?.playbackUrl);
  assert.equal(link?.previewUrl, "https://drive.google.com/file/d/abcdefghijk123456/preview");
});

test("accepts Drive links using the file ID query parameter", () => {
  const link = parseDriveAudioLink("https://drive.google.com/open?id=abcdefghijk123456");
  assert.equal(link?.fileId, "abcdefghijk123456");
  assert.equal(
    parseDriveAudioLink("https://drive.google.com/file/u/0/d/abcdefghijk123456/view?usp=sharing")?.fileId,
    "abcdefghijk123456",
  );
  assert.equal(
    parseDriveAudioLink("https://drive.usercontent.google.com/download?id=abcdefghijk123456&export=download")?.fileId,
    "abcdefghijk123456",
  );
});

test("rejects malformed, insecure, or non-Drive links", () => {
  assert.equal(parseDriveAudioLink("not a URL"), null);
  assert.equal(parseDriveAudioLink("http://drive.google.com/file/d/abcdefghijk123456/view"), null);
  assert.equal(parseDriveAudioLink("https://example.com/file/d/abcdefghijk123456/view"), null);
  assert.equal(parseDriveAudioLink("https://drive.google.com/file/d/short/view"), null);
});

test("identifies a Drive folder link so the form can explain how to fix it", () => {
  assert.equal(isGoogleDriveFolderLink("https://drive.google.com/drive/u/0/folders/1L2piEPn5OaCY0xwVLJmRDMex04VrPdaO?hl=es"), true);
  assert.equal(isGoogleDriveFolderLink("https://drive.google.com/file/d/abcdefghijk123456/view"), false);
});
