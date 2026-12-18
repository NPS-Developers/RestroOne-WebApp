/**
 * Menu Item Image Preview, Online Food Image Search & Download Helper
 * Shared across Menu Management (`/pages/admin/menu.html`) and Dashboard Menu (`/pages/admin/dashboard.html#menu`).
 */
import { ErrorHandler } from "./ErrorHandler.js";
import { formatBytes } from "./Compressor.js";

const ALLOWED_IMAGE_MIME = new Set(["image/jpeg", "image/jpg", "image/png", "image/webp"]);

function cleanTitle(raw = "") {
  return String(raw)
    .replace(/^File:/i, "")
    .replace(/\.[^.]+$/, "")
    .replace(/[_-]+/g, " ")
    .trim();
}

function escapeHtml(v = "") {
  return String(v)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function searchMealDb(term) {
  const res = await fetch(`https://www.themealdb.com/api/json/v1/1/search.php?s=${encodeURIComponent(term)}`);
  if (!res.ok) return [];
  const data = await res.json();
  const meals = Array.isArray(data?.meals) ? data.meals : [];
  return meals
    .filter((m) => m?.strMealThumb)
    .map((m) => ({
      title: String(m.strMeal || term),
      thumbUrl: String(m.strMealThumb),
      fullUrl: String(m.strMealThumb),
      source: "MealDB",
    }));
}

async function searchWikimedia(term) {
  const params = new URLSearchParams({
    action: "query",
    generator: "search",
    gsrnamespace: "6",
    gsrsearch: `${term} filetype:bitmap`,
    gsrlimit: "10",
    prop: "imageinfo",
    iiprop: "url|mime",
    iiurlwidth: "500",
    format: "json",
    origin: "*",
  });
  const res = await fetch(`https://commons.wikimedia.org/w/api.php?${params.toString()}`);
  if (!res.ok) return [];
  const data = await res.json();
  const pages = Object.values(data?.query?.pages || {});
  return pages
    .map((p) => {
      const info = Array.isArray(p?.imageinfo) ? p.imageinfo[0] : null;
      const mime = String(info?.mime || "").toLowerCase();
      if (!info?.thumburl || !ALLOWED_IMAGE_MIME.has(mime)) return null;
      return {
        title: cleanTitle(p.title || term),
        thumbUrl: String(info.thumburl),
        fullUrl: String(info.thumburl),
        source: "Wikimedia",
      };
    })
    .filter(Boolean);
}

export async function searchDishImages(query) {
  const clean = String(query || "").trim();
  if (!clean) throw new Error("Enter a dish name to search photos");

  const words = clean.split(/\s+/).filter(Boolean);
  const mealTasks = [searchMealDb(clean)];
  if (words.length > 1) {
    mealTasks.push(searchMealDb(words[words.length - 1]));
  }

  const [wikiSettled, ...mealSettled] = await Promise.allSettled([
    searchWikimedia(`${clean} food`),
    ...mealTasks,
  ]);

  const seen = new Set();
  const merged = [];
  const pushUnique = (item) => {
    if (!item?.thumbUrl || seen.has(item.thumbUrl)) return;
    seen.add(item.thumbUrl);
    merged.push(item);
  };

  if (wikiSettled.status === "fulfilled") {
    wikiSettled.value.forEach(pushUnique);
  }
  for (const res of mealSettled) {
    if (res.status === "fulfilled") {
      res.value.forEach(pushUnique);
    }
  }
  return merged.slice(0, 12);
}

export async function downloadDishImage(url, dishName = "dish-photo") {
  if (!url) return;
  const slug =
    String(dishName || "dish-photo")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "dish-photo";

  try {
    const res = await fetch(url, { mode: "cors" });
    if (!res.ok) throw new Error("Download failed");
    const blob = await res.blob();
    const ext = blob.type.includes("webp") ? "webp" : blob.type.includes("png") ? "png" : "jpg";
    const blobUrl = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = blobUrl;
    link.download = `${slug}.${ext}`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(blobUrl), 1500);
    ErrorHandler.showToast(`Downloaded ${slug}.${ext}`);
  } catch {
    window.open(url, "_blank", "noopener");
    ErrorHandler.showToast("Opened image in new tab to save");
  }
}

export function bindMenuImagePicker(container) {
  const form = container?.querySelector('form[data-form="menu-item"]');
  if (!form || form.dataset.photoPickerBound === "1") return;
  form.dataset.photoPickerBound = "1";

  const fileInput = form.querySelector('input[name="imageFile"]');
  const urlInput = form.querySelector('input[name="imageUrl"]');
  const nameInput = form.querySelector('input[name="name"]');
  const emojiInput = form.querySelector('input[name="emoji"]');
  const previewImg = form.querySelector("[data-photo-preview-img]");
  const previewEmpty = form.querySelector("[data-photo-preview-empty]");
  const previewStatus = form.querySelector("[data-photo-preview-status]");
  const downloadBtn = form.querySelector("[data-photo-download]");
  const clearBtn = form.querySelector("[data-photo-clear]");
  const searchInput = form.querySelector("[data-photo-search]");
  const searchBtn = form.querySelector("[data-photo-search-btn]");
  const resultsBox = form.querySelector("[data-photo-results]");

  let localObjectUrl = "";
  let activePreviewUrl = "";
  let userEditedSearch = Boolean(searchInput?.value?.trim());

  const revokeLocalUrl = () => {
    if (localObjectUrl) {
      URL.revokeObjectURL(localObjectUrl);
      localObjectUrl = "";
    }
  };

  const renderPreview = (src, statusText = "") => {
    activePreviewUrl = String(src || "").trim();
    const hasSrc = Boolean(activePreviewUrl);
    if (previewImg) {
      previewImg.hidden = !hasSrc;
      if (hasSrc) previewImg.src = activePreviewUrl;
      else previewImg.removeAttribute("src");
    }
    if (previewEmpty) {
      previewEmpty.hidden = hasSrc;
      const emojiSpan = previewEmpty.querySelector("[data-preview-emoji]");
      if (emojiSpan) emojiSpan.textContent = emojiInput?.value?.trim() || "🍽";
    }
    if (previewStatus) {
      previewStatus.textContent = statusText || (hasSrc ? "Ready" : "No image yet");
    }
    if (downloadBtn) downloadBtn.hidden = !hasSrc;
    if (clearBtn) clearBtn.hidden = !hasSrc;
  };

  if (previewImg) {
    previewImg.addEventListener("error", () => {
      if (previewStatus) previewStatus.textContent = "Preview unavailable — check URL or pick another photo";
    });
  }

  const initialUrl = String(urlInput?.value || "").trim();
  if (initialUrl) {
    renderPreview(initialUrl, "Current dish photo");
  } else {
    renderPreview("", "No image yet");
  }

  nameInput?.addEventListener("input", () => {
    if (!userEditedSearch && searchInput) {
      searchInput.value = nameInput.value.trim();
    }
  });

  emojiInput?.addEventListener("input", () => {
    const emojiSpan = previewEmpty?.querySelector("[data-preview-emoji]");
    if (emojiSpan) emojiSpan.textContent = emojiInput.value.trim() || "🍽";
  });

  fileInput?.addEventListener("change", () => {
    const file = fileInput.files?.[0];
    revokeLocalUrl();
    if (!file) {
      const urlVal = String(urlInput?.value || "").trim();
      renderPreview(urlVal, urlVal ? "Image URL" : "No image yet");
      return;
    }
    localObjectUrl = URL.createObjectURL(file);
    renderPreview(localObjectUrl, `File · ${formatBytes(file.size)} (compressed on save)`);
  });

  urlInput?.addEventListener("input", () => {
    const val = urlInput.value.trim();
    if (val) {
      if (fileInput) fileInput.value = "";
      revokeLocalUrl();
      renderPreview(val, "HTTPS image URL");
    } else if (!fileInput?.files?.length) {
      renderPreview("", "No image yet");
    }
  });

  clearBtn?.addEventListener("click", () => {
    revokeLocalUrl();
    if (fileInput) fileInput.value = "";
    if (urlInput) urlInput.value = "";
    resultsBox?.querySelectorAll(".menu-photo-option").forEach((el) => el.classList.remove("is-selected"));
    renderPreview("", "No image yet");
  });

  downloadBtn?.addEventListener("click", () => {
    if (!activePreviewUrl) return;
    downloadDishImage(activePreviewUrl, nameInput?.value || "dish-photo");
  });

  searchInput?.addEventListener("input", () => {
    userEditedSearch = true;
  });

  const runSearch = async () => {
    const query = String(searchInput?.value || nameInput?.value || "").trim();
    if (!query) {
      ErrorHandler.showToast("Type a dish name (e.g. Paneer Pizza) to search");
      searchInput?.focus();
      return;
    }
    if (searchInput && !searchInput.value.trim()) searchInput.value = query;
    if (searchBtn) {
      searchBtn.disabled = true;
      searchBtn.textContent = "Searching…";
    }
    if (resultsBox) {
      resultsBox.innerHTML = '<div class="menu-photo-hint">Searching online dish photos…</div>';
    }
    try {
      const items = await searchDishImages(query);
      if (!resultsBox) return;
      if (!items.length) {
        resultsBox.innerHTML = `<div class="menu-photo-hint">No photos found for "${escapeHtml(query)}". Try a simpler dish name like Pizza, Biryani, Burger, or Dosa.</div>`;
        return;
      }
      resultsBox.innerHTML = `<div class="menu-photo-grid">${items
        .map(
          (item) => `<div class="menu-photo-option ${urlInput?.value.trim() === item.fullUrl ? "is-selected" : ""}" data-photo-url="${escapeHtml(item.fullUrl)}" data-photo-title="${escapeHtml(item.title)}">
            <img src="${escapeHtml(item.thumbUrl)}" alt="${escapeHtml(item.title)}" loading="lazy" referrerpolicy="no-referrer">
            <div class="menu-photo-option-meta">
              <span title="${escapeHtml(item.title)}">${escapeHtml(item.title)}</span>
              <div class="menu-photo-option-actions">
                <button type="button" class="button small" data-photo-pick>Use</button>
                <button type="button" class="button small secondary" data-photo-save title="Download image to device">⬇</button>
              </div>
            </div>
          </div>`,
        )
        .join("")}</div>`;
    } catch (err) {
      if (resultsBox) {
        resultsBox.innerHTML = `<div class="menu-photo-hint">${escapeHtml(err?.message || "Could not search photos right now")}</div>`;
      }
    } finally {
      if (searchBtn) {
        searchBtn.disabled = false;
        searchBtn.textContent = "Search Web";
      }
    }
  };

  searchBtn?.addEventListener("click", runSearch);
  searchInput?.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      runSearch();
    }
  });

  resultsBox?.addEventListener("click", (event) => {
    const card = event.target.closest(".menu-photo-option");
    if (!card) return;
    const pickedUrl = card.dataset.photoUrl || "";
    const pickedTitle = card.dataset.photoTitle || nameInput?.value || "dish";
    if (!pickedUrl) return;

    if (event.target.closest("[data-photo-save]")) {
      downloadDishImage(pickedUrl, pickedTitle);
      return;
    }

    revokeLocalUrl();
    if (fileInput) fileInput.value = "";
    if (urlInput) urlInput.value = pickedUrl;
    resultsBox.querySelectorAll(".menu-photo-option").forEach((el) => el.classList.remove("is-selected"));
    card.classList.add("is-selected");
    renderPreview(pickedUrl, `Selected · ${pickedTitle}`);
  });
}
