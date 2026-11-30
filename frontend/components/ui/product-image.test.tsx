// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { env } from "@/config/env";

import { ProductImage } from "./product-image";

describe("ProductImage", () => {
  afterEach(() => {
    cleanup();
  });

  it("renders the real image pointed by the API reference", () => {
    render(
      <ProductImage
        src="/api/products/images/productos/seed/seed-3.png"
        alt="Notebook"
        className="object-cover"
      />,
    );

    const image = screen.getByRole("img", { name: "Notebook" });
    expect(image).toHaveAttribute(
      "src",
      `${env.apiBaseUrl}/api/products/images/productos/seed/seed-3.png`,
    );
    expect(image).toHaveClass("object-cover");
  });

  it("renders the wireframe placeholder when there is no image", () => {
    render(<ProductImage src={null} alt="Notebook" className="aspect-[4/3]" />);

    expect(screen.queryByRole("img")).not.toBeInTheDocument();
    expect(screen.getByText("[ Imagen ]")).toBeInTheDocument();
  });

  it("falls back to the placeholder when the image fails to load", () => {
    render(
      <ProductImage
        src="/api/products/images/productos/rota.png"
        alt="Notebook"
        placeholderLabel="[ Imagen principal ]"
      />,
    );

    fireEvent.error(screen.getByRole("img", { name: "Notebook" }));

    expect(screen.queryByRole("img")).not.toBeInTheDocument();
    expect(screen.getByText("[ Imagen principal ]")).toBeInTheDocument();
  });

  it("keeps absolute URLs untouched (legacy external images)", () => {
    render(
      <ProductImage src="https://cdn.example/foto.png" alt="Foto" />,
    );

    expect(screen.getByRole("img", { name: "Foto" })).toHaveAttribute(
      "src",
      "https://cdn.example/foto.png",
    );
  });
});
