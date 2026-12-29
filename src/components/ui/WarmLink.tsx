"use client";

import Link from "next/link";
import { useState, type ComponentProps } from "react";

/** Link, der seine Seite schon beim Zeigen, Antippen oder Fokussieren lädt. Beim Klick ist sie dann meist da. */
export function WarmLink(props: ComponentProps<typeof Link>) {
  const [warm, setWarm] = useState(false);
  const warmUp = () => setWarm(true);
  return <Link {...props} prefetch={warm} onPointerEnter={warmUp} onFocus={warmUp} />;
}
