import type { Metadata } from "next";
import { Suspense } from "react";

import { CategoryPage } from "@/features/category/pages/category-page";
import {
  findCategoryBySlug,
  getCategories,
} from "@/features/product/services/catalog.service";

type CategoryRouteProps = {
  params: Promise<{ slug: string }>;
};

/** Prerenders every seeded category, so mock mode builds static pages. */
export async function generateStaticParams() {
  const categories = await getCategories();

  return categories.map((category) => ({ slug: category.slug }));
}

export async function generateMetadata({
  params,
}: CategoryRouteProps): Promise<Metadata> {
  const { slug } = await params;
  const category = await findCategoryBySlug(slug);

  return category ? { title: category.name } : {};
}

export default function Page({ params }: CategoryRouteProps) {
  return (
    <Suspense fallback={<div className="min-h-[50vh] bg-wf-canvas" aria-busy="true" />}>
      <CategoryPageContent paramsPromise={params} />
    </Suspense>
  );
}

async function CategoryPageContent({ paramsPromise }: { paramsPromise: CategoryRouteProps["params"] }) {
  const { slug } = await paramsPromise;

  return <CategoryPage slug={slug} />;
}
