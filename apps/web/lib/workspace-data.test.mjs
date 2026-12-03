import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

const source = await readFile(new URL("./workspace-data.ts", import.meta.url), "utf8");
const javascript = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const { parseWorkspaceSnapshot } = await import(`data:text/javascript;base64,${Buffer.from(javascript).toString("base64")}`);

test("parses an uninvited collaborator account with no studios", () => {
  assert.deepEqual(parseWorkspaceSnapshot({
    user_id: "user-1",
    username: "artist",
    account_type: "collaborator",
    studios: [],
  }), {
    userId: "user-1",
    username: "artist",
    accountType: "collaborator",
    studios: [],
  });
});

test("parses a studio manager account without a username", () => {
  const workspace = parseWorkspaceSnapshot({
    user_id: "manager-1",
    username: null,
    account_type: "studio_manager",
    studios: [],
  });

  assert.equal(workspace.username, null);
});

test("parses memberships across multiple studios", () => {
  const workspace = parseWorkspaceSnapshot({
    user_id: "user-1",
    username: "artist",
    account_type: "collaborator",
    studios: [
      { id: "studio-1", name: "Norte", role: "collaborator" },
      { id: "studio-2", name: "Sur", role: "collaborator" },
    ],
  });

  assert.deepEqual(workspace.studios.map((studio) => studio.name), ["Norte", "Sur"]);
});

test("rejects malformed or unsupported workspace data", () => {
  assert.throws(() => parseWorkspaceSnapshot({}), /tipo de cuenta inválido/);
  assert.throws(() => parseWorkspaceSnapshot({
    user_id: "user-1", username: null, account_type: "collaborator", studios: [],
  }), /no tiene un nombre de usuario/);
  assert.throws(() => parseWorkspaceSnapshot({
    user_id: "user-1", username: "artist", account_type: "collaborator", studios: [{ id: "studio-1" }],
  }), /nombre de estudio inválido/);
});
