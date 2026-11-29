// 画面の飾り（ハイビスカスと波）。画像ファイルを使わずSVGで描いている。

export function Hibiscus({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 100 100" aria-hidden="true">
      {[0, 72, 144, 216, 288].map((r) => (
        <ellipse key={r} cx="50" cy="27" rx="17" ry="25" fill="#ff6f8e" transform={`rotate(${r} 50 50)`} />
      ))}
      {[0, 72, 144, 216, 288].map((r) => (
        <ellipse key={`i${r}`} cx="50" cy="36" rx="7" ry="12" fill="#e9476d" transform={`rotate(${r} 50 50)`} />
      ))}
      <circle cx="50" cy="50" r="7" fill="#ffc94a" />
      <path d="M50 50 L72 22" stroke="#ffc94a" strokeWidth="3" strokeLinecap="round" />
      <circle cx="73" cy="21" r="3.5" fill="#ffe08a" />
    </svg>
  );
}

export function Wave() {
  return (
    <svg className="wave" viewBox="0 0 400 34" preserveAspectRatio="none" aria-hidden="true">
      <path d="M0 18 C 60 0, 110 34, 200 16 S 330 2, 400 18 L400 34 L0 34 Z" fill="#fffaf0" />
      <path d="M0 24 C 70 10, 130 34, 210 22 S 340 12, 400 24" fill="none" stroke="#ffffff" strokeOpacity="0.6" strokeWidth="2" />
    </svg>
  );
}

export function Hero() {
  return (
    <header className="c-hero">
      <Hibiscus className="hibiscus" />
      <Hibiscus className="hibiscus left" />
      <p>LINEからのご予約リクエスト</p>
      <h1>hair salon ちゅら：re</h1>
      <p>（ちゅらり）</p>
      <Wave />
    </header>
  );
}
