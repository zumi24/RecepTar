import { useState } from 'react';
import { Star } from 'lucide-react';

interface StarRatingProps {
  value: number;
  onChange?: (rating: number) => void;
  size?: 'sm' | 'md' | 'lg';
  showNumeric?: boolean;
}

export function StarRating({
  value,
  onChange,
  size = 'md',
  showNumeric = false,
}: StarRatingProps) {
  const [hovered, setHovered] = useState<number | null>(null);
  const interactive = Boolean(onChange);
  const displayValue = hovered !== null ? hovered : value;

  const iconSize = size === 'sm' ? 'w-3.5 h-3.5' : size === 'lg' ? 'w-5 h-5' : 'w-4 h-4';

  return (
    <div
      className="inline-flex items-center gap-0.5"
      onMouseLeave={() => interactive && setHovered(null)}
      aria-label={`Értékelés: ${value} az 5-ből`}
    >
      {[1, 2, 3, 4, 5].map((star) => {
        const filled = star <= displayValue;
        if (!interactive) {
          return (
            <Star
              key={star}
              className={`${iconSize} ${
                filled ? 'fill-[#D97706] text-[#D97706]' : 'text-[#D1D5DB]'
              }`}
              strokeWidth={1.75}
            />
          );
        }

        return (
          <button
            key={star}
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onChange?.(star === value ? 0 : star);
            }}
            onMouseEnter={() => setHovered(star)}
            className="p-0.5 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1F5E4B] transition-transform duration-150 hover:scale-110"
            title={`${star} csillag`}
            aria-label={`${star} csillag beállítása`}
          >
            <Star
              className={`${iconSize} ${
                filled ? 'fill-[#D97706] text-[#D97706]' : 'text-[#D1D5DB] hover:text-[#D97706]/60'
              }`}
              strokeWidth={1.75}
            />
          </button>
        );
      })}
      {showNumeric && value > 0 && (
        <span className="ml-1.5 text-xs font-mono tabular-nums text-[#525A55]">
          {value}/5
        </span>
      )}
    </div>
  );
}
