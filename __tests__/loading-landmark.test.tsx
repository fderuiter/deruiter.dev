// @vitest-environment jsdom
import { globSync } from "node:fs";
import { describe, it, expect, afterEach } from "vitest";
import { render, cleanup } from "@testing-library/react";
import AdminLoading from "../app/admin/loading";

describe("Route loading skeletons", () => {
  afterEach(() => {
    cleanup();
  });

  it("does not render its own <main> (it mounts inside the root layout's <main id=main-content>)", () => {
    const { container } = render(<AdminLoading />);
    expect(container.querySelector("main")).toBeNull();
  });

  // A loading.tsx wraps its segment in a Suspense boundary. On a prerendered
  // page React then writes the skeleton into <main> and the finished content
  // into a hidden element that a script swaps in, so every visitor paints
  // the skeleton first and a visitor without JavaScript never gets past it.
  // Only the admin area renders per request and has something to wait for.
  it("exists only for the dynamically rendered admin area", () => {
    const files = globSync("app/**/loading.{ts,tsx}", { cwd: process.cwd() });
    expect(files).toEqual(["app/admin/loading.tsx"]);
  });
});
