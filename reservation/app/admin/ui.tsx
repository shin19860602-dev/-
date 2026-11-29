"use client";

import { useState } from "react";
import { useFormStatus } from "react-dom";

/** 送信中は押せなくなるボタン（二重送信の防止） */
export function SubmitButton({
  children,
  className = "btn",
  confirmText,
}: {
  children: React.ReactNode;
  className?: string;
  confirmText?: string;
}) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      className={className}
      disabled={pending}
      onClick={(e) => {
        if (confirmText && !window.confirm(confirmText)) e.preventDefault();
      }}
    >
      {pending ? "処理中…" : children}
    </button>
  );
}

/** 返信文をコピーするための枠 */
export function CopyBox({ title, text }: { title: string; text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="copy-box" style={{ marginBottom: 14 }}>
      <div className="row" style={{ marginBottom: 6 }}>
        <b>{title}</b>
        <span className="spacer" />
        <button
          type="button"
          className="btn btn-small btn-ghost"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(text);
              setCopied(true);
              setTimeout(() => setCopied(false), 2000);
            } catch {
              window.alert("コピーできませんでした。文章を長押しして選択してください。");
            }
          }}
        >
          {copied ? "コピーしました ✓" : "コピー"}
        </button>
      </div>
      <textarea readOnly value={text} onFocus={(e) => e.currentTarget.select()} />
    </div>
  );
}
