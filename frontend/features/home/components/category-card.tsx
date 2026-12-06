import Link from "next/link";

import { ProductImage } from "@/components/ui/product-image";
import type { Category } from "@/features/product/types";

/** Category tile of the home grid. */
export function CategoryCard({ category }: { category: Category }) {
  return (
    <Link
      href={`/categorias/${category.slug}`}
      className="group flex flex-col gap-4 rounded-wf-md border border-wf-line bg-wf-surface p-4 transition-colors hover:border-wf-line-strong"
    >
      <ProductImage
        src={category.imageUrl}
        alt={category.name}
        className="aspect-[4/3] w-full rounded-wf-md object-cover"
        placeholderClassName="aspect-[4/3] w-full"
      />
      <span className="text-sm font-medium text-wf-ink">{category.name}</span>
    </Link>
  );
}
