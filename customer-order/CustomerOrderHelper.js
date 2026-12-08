/**
 * Shared UI/Scroll Helpers for Public Customer QR Ordering (`customer-order.html`)
 */

/**
 * Updates `.qr-cat-tab` active state and centers the active tab in the horizontal tab bar.
 * @param {string} activeCategory
 */
export function syncActiveCategoryTab(activeCategory) {
  document.querySelectorAll(".qr-cat-tab").forEach((tab) => {
    const match = tab.dataset.id === activeCategory;
    tab.classList.toggle("active", match);
    if (match) {
      tab.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" });
    }
  });
}

/**
 * Smoothly scrolls to a category section, or to the top of the page for `"All"`.
 * @param {string} category
 */
export function scrollToCategorySection(category) {
  if (!category || category === "All") {
    window.scrollTo({ top: 0, behavior: "smooth" });
    return;
  }
  const targetSection = [...document.querySelectorAll("[data-cat-section]")].find(
    (sec) => sec.dataset.catSection === category,
  );
  targetSection?.scrollIntoView({ behavior: "smooth", block: "start" });
}

/**
 * Determines which category section is currently active based on viewport scroll position.
 * @param {number} [threshold=220]
 * @returns {string|null}
 */
export function resolveCategoryAtScroll(threshold = 220) {
  const sections = [...document.querySelectorAll("[data-cat-section]")];
  if (!sections.length) return null;
  if (window.scrollY < 40) return "All";

  let currentCat = sections[0].dataset.catSection;
  for (const sec of sections) {
    if (sec.getBoundingClientRect().top <= threshold) {
      currentCat = sec.dataset.catSection;
    }
  }
  return currentCat || null;
}
