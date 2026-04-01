const form = document.getElementById("resizeForm");
const fileInput = document.getElementById("fileInput");
const dropzone = document.getElementById("dropzone");
const selectedFile = document.getElementById("selectedFile");
const statusEl = document.getElementById("status");
const submitButton = document.getElementById("submitButton");
const developerLink = document.getElementById("developerLink");

const widthField = document.getElementById("widthField");
const heightField = document.getElementById("heightField");
const formatField = document.getElementById("formatField");
const qualityField = document.getElementById("qualityField");
const scaleField = document.getElementById("scaleField");
const imageModeField = document.getElementById("imageModeField");

const supportedTypes = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
]);

if (developerLink) {
  developerLink.addEventListener("click", (event) => {
    event.preventDefault();
    window.open(
      developerLink.href,
      "kush_linkedin_popup",
      "width=900,height=700,menubar=no,toolbar=no,location=yes,resizable=yes,scrollbars=yes"
    );
  });
}

fileInput.addEventListener("change", () => {
  const file = fileInput.files?.[0];
  updateModeByFile(file);
});

form.elements.imageMode.addEventListener("change", () => {
  const file = fileInput.files?.[0];
  updateModeByFile(file);
});

dropzone.addEventListener("dragover", (event) => {
  event.preventDefault();
  dropzone.classList.add("drag-over");
});

dropzone.addEventListener("dragleave", () => {
  dropzone.classList.remove("drag-over");
});

dropzone.addEventListener("drop", (event) => {
  event.preventDefault();
  dropzone.classList.remove("drag-over");

  const [file] = event.dataTransfer.files;
  if (!file) return;

  const dataTransfer = new DataTransfer();
  dataTransfer.items.add(file);
  fileInput.files = dataTransfer.files;
  updateModeByFile(file);
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  resetStatus();

  const file = fileInput.files?.[0];
  if (!file) {
    return setError("Please choose a file first.");
  }

  if (!supportedTypes.has(file.type)) {
    return setError("Unsupported file type.");
  }

  const formData = new FormData();
  formData.append("file", file);

  if (file.type === "application/pdf") {
    const scale = form.elements.scale.value;
    formData.append("scale", scale);
  } else {
    const imageMode = form.elements.imageMode.value;
    const width = form.elements.width.value;
    const height = form.elements.height.value;
    const format = form.elements.format.value;
    const quality = form.elements.quality.value;

    if (imageMode === "dimensions" && !width && !height) {
      return setError("For images, enter width or height.");
    }

    formData.append("imageMode", imageMode);
    if (width) formData.append("width", width);
    if (height) formData.append("height", height);
    formData.append("format", format);
    formData.append("quality", quality);
  }

  try {
    submitButton.disabled = true;
    submitButton.textContent = "Processing...";
    setInfo("Resizing file...");

    const response = await fetch("/api/resize", {
      method: "POST",
      body: formData,
    });

    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(error.error || "Resize failed.");
    }

    const blob = await response.blob();
    const fileName = filenameFromContentDisposition(response.headers.get("content-disposition"));
    triggerDownload(blob, fileName || "resized-file");
    setSuccess("Done. Download started.");
  } catch (error) {
    setError(error.message || "Something went wrong.");
  } finally {
    submitButton.disabled = false;
    submitButton.textContent = "Resize and Download";
  }
});

function updateModeByFile(file) {
  if (!file) {
    selectedFile.textContent = "Supports JPG, PNG, WEBP, PDF (max 25 MB)";
    return;
  }

  selectedFile.textContent = `${file.name} (${prettySize(file.size)})`;
  const isPdf = file.type === "application/pdf";
  const isCompressOnly = form.elements.imageMode.value === "compress";

  imageModeField.classList.toggle("hidden", isPdf);
  widthField.classList.toggle("hidden", isPdf || isCompressOnly);
  heightField.classList.toggle("hidden", isPdf || isCompressOnly);
  formatField.classList.toggle("hidden", isPdf);
  qualityField.classList.toggle("hidden", isPdf);
  scaleField.classList.toggle("hidden", !isPdf);
}

function prettySize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function filenameFromContentDisposition(value) {
  if (!value) return null;
  const match = /filename="([^"]+)"/i.exec(value);
  return match ? match[1] : null;
}

function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

function resetStatus() {
  statusEl.textContent = "";
  statusEl.className = "status";
}

function setInfo(message) {
  statusEl.textContent = message;
  statusEl.className = "status";
}

function setError(message) {
  statusEl.textContent = message;
  statusEl.className = "status error";
}

function setSuccess(message) {
  statusEl.textContent = message;
  statusEl.className = "status success";
}
