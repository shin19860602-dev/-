import { test } from "node:test";
import assert from "node:assert/strict";
import { decryptBackup, encryptBackup, isEncryptedBackup } from "@/lib/backupCrypto";

const pass = "test-passphrase-0123456789"; // テスト用の架空の合言葉

test("暗号化したバックアップは同じ合言葉で元に戻せる", () => {
  const data = Buffer.from("架空の顧客 テスト 花子 09000000001");
  const enc = encryptBackup(data, pass);
  assert.ok(isEncryptedBackup(enc));
  assert.ok(!enc.includes(Buffer.from("テスト")), "暗号化後に平文が残っている");
  assert.deepEqual(decryptBackup(enc, pass), data);
});

test("合言葉が違う・改ざんされたファイルは復号できない", () => {
  const enc = encryptBackup(Buffer.from("data"), pass);
  assert.throws(() => decryptBackup(enc, "wrong-passphrase-0000000"), /復号できませんでした/);
  enc[enc.length - 1] ^= 1;
  assert.throws(() => decryptBackup(enc, pass), /復号できませんでした/);
});

test("短い合言葉は使えない", () => {
  assert.throws(() => encryptBackup(Buffer.from("x"), "short"), /16文字以上/);
});
