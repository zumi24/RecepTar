import { useState, useEffect } from 'react';
import { UtensilsCrossed } from 'lucide-react';
import { getSafeImageUrl } from '../utils/scaling';

interface RecipeImageProps {
  src: string;
  alt: string;
  className?: string;
}

export function RecipeImage({ src, alt, className = '' }: RecipeImageProps) {
  const safeSrc = getSafeImageUrl(src);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [safeSrc]);

  if (!safeSrc || failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-gradient-to-br from-[#EEF2EF] to-[#E2E8E4] text-[#5B6E64] select-none px-4 text-center ${className}`}
        role="img"
        aria-label={alt}
      >
        <UtensilsCrossed className="w-7 h-7 opacity-60 mb-2" strokeWidth={1.5} />
        <span className="font-display text-sm font-medium text-[#3D4E45] line-clamp-2 max-w-[180px]">
          {alt || 'Recept fotó nélkül'}
        </span>
      </div>
    );
  }

  return (
    <img
      src={safeSrc}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`object-cover ${className}`}
      loading="lazy"
    />
  );
}
