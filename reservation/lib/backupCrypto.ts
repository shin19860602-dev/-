import crypto from "node:crypto";

// バックアップの暗号化（AES-256-GCM）。
// Googleドライブなど外部に置くバックアップは、顧客の個人情報を含むため必ず暗号化する。
// 合言葉（BACKUP_PASSPHRASE）が無いと復元できないので、バックアップとは別の安全な場所に保管すること。

const MAGIC = Buffer.from("CHURABK1"); // ファイルの種類を示す目印
const SALT_LEN = 16;
const IV_LEN = 12;
const TAG_LEN = 16;

function deriveKey(passphrase: string, salt: Buffer): Buffer {
  return crypto.scryptSync(passphrase, salt, 32, { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
}

export function assertPassphrase(passphrase: string | undefined): asserts passphrase is string {
  if (!passphrase || passphrase.length < 16) {
    throw new Error("BACKUP_PASSPHRASE（16文字以上）が設定されていません。npm run backup:setup を実行してください。");
  }
}

export function encryptBackup(data: Buffer, passphrase: string): Buffer {
  assertPassphrase(passphrase);
  const salt = crypto.randomBytes(SALT_LEN);
  const iv = crypto.randomBytes(IV_LEN);
  const cipher = crypto.createCipheriv("aes-256-gcm", deriveKey(passphrase, salt), iv);
  const body = Buffer.concat([cipher.update(data), cipher.final()]);
  return Buffer.concat([MAGIC, salt, iv, cipher.getAuthTag(), body]);
}

export function isEncryptedBackup(data: Buffer): boolean {
  return data.subarray(0, MAGIC.length).equals(MAGIC);
}

export function decryptBackup(data: Buffer, passphrase: string): Buffer {
  assertPassphrase(passphrase);
  if (!isEncryptedBackup(data)) throw new Error("暗号化バックアップの形式ではありません");
  let o = MAGIC.length;
  const salt = data.subarray(o, (o += SALT_LEN));
  const iv = data.subarray(o, (o += IV_LEN));
  const tag = data.subarray(o, (o += TAG_LEN));
  const decipher = crypto.createDecipheriv("aes-256-gcm", deriveKey(passphrase, salt), iv);
  decipher.setAuthTag(tag);
  try {
    return Buffer.concat([decipher.update(data.subarray(o)), decipher.final()]);
  } catch {
    throw new Error("復号できませんでした。合言葉（BACKUP_PASSPHRASE）が違うか、ファイルが壊れています");
  }
}
