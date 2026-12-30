"use client";

import { useTexts } from "./VoiceProvider";

/** Der Link zur Videokonferenz. Gibt es keinen, steht da, von wem er kommt. */
export function VideoLink({ url, from, className }: { url: string | null; from: string | null; className?: string }) {
  const tx = useTexts();
  if (!url && !from) return null;
  return (
    <p className={className}>
      <span className="block text-sm font-semibold">{tx.videoLink}</span>
      {url ? <a href={url} target="_blank" rel="noreferrer" className="link break-all text-sm">{url}</a> : <span className="text-sm">{tx.linkFrom(from!)}</span>}
    </p>
  );
}
