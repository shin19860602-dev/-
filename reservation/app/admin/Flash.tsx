/** 操作結果のメッセージ（URLの ?ok= / ?error= を表示） */
export function Flash({ sp }: { sp: Record<string, string | string[] | undefined> }) {
  const ok = typeof sp.ok === "string" ? sp.ok : null;
  const error = typeof sp.error === "string" ? sp.error : null;
  return (
    <>
      {ok && <div className="notice notice-ok" role="status">✓ {ok}</div>}
      {error && <div className="notice notice-danger" role="alert">{error}</div>}
    </>
  );
}
