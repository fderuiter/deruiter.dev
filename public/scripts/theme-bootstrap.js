(function () {
  try {
    document.documentElement.setAttribute("data-theme", "dark");
    const storedFont = localStorage.getItem("portfolio-font-mode");
    let fontMode = null;
    if (storedFont === "opendyslexic") {
      fontMode = "opendyslexic";
    } else if (storedFont) {
      const parsed = JSON.parse(storedFont);
      if (typeof parsed === "string") {
        fontMode = parsed;
      } else if (parsed && typeof parsed === "object") {
        const expired =
          typeof parsed.expiresAt === "number" &&
          parsed.expiresAt <= Date.now();
        if (!expired && typeof parsed.value === "string") {
          fontMode = parsed.value;
        }
      }
    }
    if (fontMode === "opendyslexic") {
      document.documentElement.setAttribute("data-font-mode", "opendyslexic");
    }
  } catch {
    // Ignore storage access or JSON parse failures during pre-hydration.
  }
})();
