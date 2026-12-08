"use client";

import Image from "next/image";
import { useState } from "react";
import { ResponsiveImage } from "@/components/ui/responsive-image";

export function ReviewAvatar({
  name,
  photoUrl,
  legacyPhoto,
}: {
  name: string;
  photoUrl?: string;
  legacyPhoto: string;
}) {
  const [failed, setFailed] = useState(false);
  if (photoUrl && !failed) {
    return (
      <Image
        className="tj-review-avatar"
        src={photoUrl}
        alt=""
        width={56}
        height={56}
        unoptimized
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
      />
    );
  }

  if (legacyPhoto) {
    return (
      <div className="tj-review-avatar">
        <ResponsiveImage src={legacyPhoto} alt="" sizes="56px" />
      </div>
    );
  }

  return (
    <span className="tj-review-avatar tj-review-initials" aria-hidden="true">
      {name
        .split(/\s+/)
        .slice(0, 2)
        .map((word) => Array.from(word)[0])
        .join("")
        .toLocaleUpperCase()}
    </span>
  );
}
