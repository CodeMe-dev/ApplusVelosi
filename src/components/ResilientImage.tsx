import { useState } from 'react';
import { Building2 } from 'lucide-react';

interface ResilientImageProps {
  src: string;
  alt: string;
  fallbackLabel: string;
  className?: string;
}

export function ResilientImage({
  src,
  alt,
  fallbackLabel,
  className = 'w-full h-full object-cover',
}: ResilientImageProps) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <div
        role="img"
        aria-label={alt}
        className="w-full h-full bg-gradient-to-br from-[#1C2127] via-[#262D36] to-[#13161A] flex flex-col items-center justify-center p-6 text-center text-white"
      >
        <Building2 className="w-8 h-8 text-[#FF6900] mb-3" aria-hidden="true" />
        <p className="font-display text-sm font-semibold tracking-tight">{fallbackLabel}</p>
        <p className="text-xs text-white/60 mt-1">Applus+ Global Standards</p>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}
