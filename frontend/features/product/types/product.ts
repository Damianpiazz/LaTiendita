export type Product = {
  id: string;
  slug: string;
  name: string;
  /** Price in ARS, without decimals. */
  price: number;
  categoryId: string;
  /** Category label as returned by the catalog API, ready to render. */
  categoryName: string;
  /** Group inside the category, e.g. `Audio` under `Tecnología`. */
  subcategory: string;
  featured: boolean;
  /**
   * Main image as stored by the API: a gateway-relative URL like
   * `/api/products/images/productos/<key>` (or an absolute URL for legacy
   * rows). `null` when the product has no image.
   */
  imageUrl?: string | null;
};
