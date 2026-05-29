const isMobile =
  window.FileTransPage === "mobile" || /\/m\.html$/i.test(location.pathname);
let knownFileIds = new Set();
let fileListInitialized = false;

function formatSize(bytes) {
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
  if (bytes < 1024 * 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(1) + " MB";
  return (bytes / (1024 * 1024 * 1024)).toFixed(2) + " GB";
}

function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = str;
  return div.innerHTML;
}

function getProgressArea() {
  return document.getElementById("upload-progress");
}

async function fetchFiles() {
  const res = await fetch("/api/files");
  return res.json();
}

function sourceLabel(source) {
  if (source === "mobile") return '<span class="badge mobile">手机</span>';
  return "";
}

const IMAGE_EXT = /\.(jpe?g|png|gif|webp|bmp|svg|heic|heif)$/i;

function isImageFile(name) {
  return IMAGE_EXT.test(name);
}

let previewReady = false;

function ensurePreviewModal() {
  if (previewReady) return;
  previewReady = true;

  const modal = document.createElement("div");
  modal.id = "preview-modal";
  modal.className = "preview-modal hidden";
  modal.innerHTML = `
    <div class="preview-backdrop" data-close></div>
    <div class="preview-dialog" role="dialog" aria-modal="true">
      <button class="preview-close" type="button" data-close aria-label="关闭">×</button>
      <p class="preview-title"></p>
      <div class="preview-body">
        <img class="preview-img" alt="" />
        <p class="preview-error hidden">无法预览此图片格式</p>
      </div>
      <div class="preview-actions">
        <a class="btn primary preview-download" download>下载</a>
      </div>
    </div>
  `;
  document.body.appendChild(modal);

  const close = () => {
    modal.classList.add("hidden");
    document.body.style.overflow = "";
    const img = modal.querySelector(".preview-img");
    img.removeAttribute("src");
    modal.querySelector(".preview-error")?.classList.add("hidden");
    img.classList.remove("hidden");
  };

  modal.querySelectorAll("[data-close]").forEach((el) => {
    el.addEventListener("click", close);
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !modal.classList.contains("hidden")) close();
  });
}

function openPreview(id, name) {
  ensurePreviewModal();
  const modal = document.getElementById("preview-modal");
  const img = modal.querySelector(".preview-img");
  const err = modal.querySelector(".preview-error");
  const title = modal.querySelector(".preview-title");
  const download = modal.querySelector(".preview-download");

  title.textContent = name;
  download.href = `/api/download/${id}`;
  download.download = name;
  err.classList.add("hidden");
  img.classList.remove("hidden");
  img.alt = name;
  img.onerror = () => {
    img.classList.add("hidden");
    err.classList.remove("hidden");
  };
  img.src = `/api/preview/${id}?t=${Date.now()}`;
  modal.classList.remove("hidden");
  document.body.style.overflow = "hidden";
}

function bindPreviewHandlers(list) {
  list.querySelectorAll("[data-preview]").forEach((el) => {
    el.addEventListener("click", (e) => {
      e.preventDefault();
      openPreview(el.dataset.preview, el.dataset.name);
    });
  });
}

function renderFiles(files) {
  const list = document.getElementById("file-list");
  const empty = document.getElementById("empty");
  const section = document.querySelector(".files-section");
  list.innerHTML = "";

  if (!files.length) {
    empty.classList.remove("hidden");
    section?.classList.remove("has-new-mobile");
    return;
  }

  empty.classList.add("hidden");

  const newMobile =
    fileListInitialized &&
    files.some((f) => f.source === "mobile" && !knownFileIds.has(f.id));

  for (const file of files) {
    const li = document.createElement("li");
    const downloadLabel = isMobile ? "下载" : "保存到电脑";
    const image = isImageFile(file.name);
    const previewUrl = `/api/preview/${file.id}`;

    li.innerHTML = `
      ${
        image
          ? `<button type="button" class="file-thumb" data-preview="${file.id}" data-name="${escapeHtml(file.name)}" aria-label="预览 ${escapeHtml(file.name)}">
        <img src="${previewUrl}" alt="" loading="lazy" />
      </button>`
          : ""
      }
      <div class="file-meta">
        <div class="file-name" title="${escapeHtml(file.name)}">
          ${sourceLabel(file.source)}
          ${
            image
              ? `<button type="button" class="file-name-btn" data-preview="${file.id}" data-name="${escapeHtml(file.name)}">${escapeHtml(file.name)}</button>`
              : `<span>${escapeHtml(file.name)}</span>`
          }
        </div>
        <div class="file-size">${formatSize(file.size)}</div>
      </div>
      <div class="file-actions">
        ${image ? `<button type="button" class="btn ghost" data-preview="${file.id}" data-name="${escapeHtml(file.name)}">预览</button>` : ""}
        <a class="btn primary" href="/api/download/${file.id}" download>${downloadLabel}</a>
        ${isMobile ? "" : `<button class="btn danger" data-id="${file.id}" type="button">删除</button>`}
      </div>
    `;
    if (image) li.classList.add("has-preview");
    list.appendChild(li);
  }

  bindPreviewHandlers(list);

  knownFileIds = new Set(files.map((f) => f.id));
  fileListInitialized = true;

  if (!isMobile && newMobile) {
    section?.classList.add("has-new-mobile");
    document.title = "● 收到手机文件 - FileTrans";
    setTimeout(() => {
      document.title = "FileTrans - 电脑传手机";
      section?.classList.remove("has-new-mobile");
    }, 4000);
  }

  if (!isMobile) {
    list.querySelectorAll(".btn.danger").forEach((btn) => {
      btn.addEventListener("click", async () => {
        if (!confirm("确定删除这个文件？")) return;
        await fetch(`/api/files/${btn.dataset.id}`, { method: "DELETE" });
        await refresh();
      });
    });
  }
}

async function refresh() {
  const { files } = await fetchFiles();
  renderFiles(files);
}

async function uploadFiles(fileList, source) {
  const files = Array.from(fileList);
  if (!files.length) return;

  const progressArea = getProgressArea();
  progressArea?.classList.remove("hidden");
  if (progressArea) progressArea.innerHTML = "";

  const items = files.map((file) => {
    const el = document.createElement("div");
    el.className = "progress-item";
    el.innerHTML = `
      <div class="name">${escapeHtml(file.name)}</div>
      <div class="progress-bar"><span></span></div>
    `;
    progressArea?.appendChild(el);
    return { file, el, bar: el.querySelector("span") };
  });

  const formData = new FormData();
  files.forEach((f) => formData.append("files", f));

  try {
    await new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open("POST", "/api/upload");
      xhr.setRequestHeader("X-Source", source);

      xhr.upload.onprogress = (e) => {
        if (!e.lengthComputable) return;
        const pct = (e.loaded / e.total) * 100;
        items.forEach(({ bar }) => (bar.style.width = pct + "%"));
      };

      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          items.forEach(({ el }) => el.classList.add("done"));
          setTimeout(() => {
            progressArea?.classList.add("hidden");
            if (progressArea) progressArea.innerHTML = "";
          }, 800);
          resolve();
        } else {
          items.forEach(({ el }) => el.classList.add("error"));
          let msg = "上传失败";
          try {
            msg = JSON.parse(xhr.responseText).error || msg;
          } catch {}
          reject(new Error(msg));
        }
      };

      xhr.onerror = () => {
        items.forEach(({ el }) => el.classList.add("error"));
        reject(new Error("网络错误"));
      };

      xhr.send(formData);
    });
  } catch (err) {
    alert(err.message || "上传失败");
    throw err;
  }

  await refresh();
}

function setMobileUploadStatus(text) {
  const el = document.getElementById("mobile-upload-status");
  if (el) el.textContent = text;
}

function bindFileInput(input, source) {
  if (!input) return;

  input.addEventListener("change", async () => {
    if (!input.files?.length) return;

    setMobileUploadStatus(`正在上传 ${input.files.length} 个文件…`);
    try {
      await uploadFiles(input.files, source);
      setMobileUploadStatus("上传成功！电脑端可下载");
      setTimeout(() => setMobileUploadStatus(""), 3000);
    } catch {
      setMobileUploadStatus("上传失败，请重试");
    }
    input.value = "";
  });
}

function initMobile() {
  bindFileInput(document.getElementById("file-input"), "mobile");
  bindFileInput(document.getElementById("camera-input"), "mobile");
}

function normalizeClipboardFiles(fileList) {
  const files = Array.from(fileList);
  return files.map((file, i) => {
    const ext = (file.type.split("/")[1] || "png").replace(/jpeg/, "jpg");
    const needsName =
      !file.name || file.name === "image.png" || file.name === "blob";
    if (!needsName) return file;
    return new File([file], `paste-${Date.now()}-${i}.${ext}`, {
      type: file.type || "image/png",
    });
  });
}

function setupClipboardPaste(dropzone) {
  document.addEventListener("paste", async (e) => {
    const target = e.target;
    if (
      target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement ||
      (target instanceof HTMLElement && target.isContentEditable)
    ) {
      return;
    }

    const items = e.clipboardData?.items;
    if (!items) return;

    const files = [];
    for (const item of items) {
      if (item.kind !== "file") continue;
      const file = item.getAsFile();
      if (file && (file.type.startsWith("image/") || file.size > 0)) {
        files.push(file);
      }
    }

    if (!files.length) return;

    e.preventDefault();
    dropzone?.classList.add("dragover");

    try {
      await uploadFiles(normalizeClipboardFiles(files), "desktop");
    } finally {
      setTimeout(() => dropzone?.classList.remove("dragover"), 400);
    }
  });
}

async function initDesktop() {
  const infoRes = await fetch("/api/info");
  const info = await infoRes.json();
  const urlEl = document.getElementById("mobile-url");
  const qrImg = document.getElementById("qr");

  urlEl.href = info.mobileUrl;
  urlEl.textContent = info.mobileUrl;

  if (qrImg) {
    qrImg.src = `/api/qrcode?t=${Date.now()}`;
    qrImg.onerror = () => {
      qrImg.alt = "二维码加载失败，请用下方链接访问";
    };
  }

  const dropzone = document.getElementById("dropzone");
  const fileInput = document.getElementById("file-input");
  const progressArea = getProgressArea();

  if (!dropzone || !fileInput) return;

  setupClipboardPaste(dropzone);

  dropzone.addEventListener("click", () => fileInput.click());
  dropzone.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      fileInput.click();
    }
  });

  ["dragenter", "dragover"].forEach((ev) => {
    dropzone.addEventListener(ev, (e) => {
      e.preventDefault();
      dropzone.classList.add("dragover");
    });
  });

  ["dragleave", "drop"].forEach((ev) => {
    dropzone.addEventListener(ev, () => dropzone.classList.remove("dragover"));
  });

  dropzone.addEventListener("drop", (e) => {
    e.preventDefault();
    if (e.dataTransfer.files.length) uploadFiles(e.dataTransfer.files, "desktop");
  });

  fileInput.addEventListener("change", () => {
    if (fileInput.files.length) uploadFiles(fileInput.files, "desktop");
    fileInput.value = "";
  });

  const urlForm = document.getElementById("url-form");
  const urlInput = document.getElementById("url-input");
  const urlSubmit = document.getElementById("url-submit");
  const urlSection = document.querySelector(".url-fetch");

  urlForm?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const url = urlInput.value.trim();
    if (!url) return;

    urlSection.classList.add("loading");
    urlSubmit.textContent = "下载中…";
    progressArea?.classList.remove("hidden");
    progressArea.innerHTML = `
      <div class="progress-item">
        <div class="name">${escapeHtml(url)}</div>
        <div class="progress-bar"><span style="width:30%"></span></div>
      </div>
    `;

    try {
      const res = await fetch("/api/fetch-url", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "下载失败");

      const item = progressArea.querySelector(".progress-item");
      item?.classList.add("done");
      item?.querySelector("span")?.style.setProperty("width", "100%");
      if (data.files?.[0]) {
        item.querySelector(".name").textContent = data.files[0].name;
      }
      urlInput.value = "";
      setTimeout(() => {
        progressArea?.classList.add("hidden");
        progressArea.innerHTML = "";
      }, 800);
      await refresh();
    } catch (err) {
      progressArea.querySelector(".progress-item")?.classList.add("error");
      alert(err.message || "下载失败");
    } finally {
      urlSection.classList.remove("loading");
      urlSubmit.textContent = "下载到手机";
    }
  });
}

document.getElementById("refresh")?.addEventListener("click", refresh);
ensurePreviewModal();

if (isMobile) {
  initMobile();
  refresh();
  setInterval(refresh, 5000);
} else {
  initDesktop().then(() => {
    refresh();
    setInterval(refresh, 3000);
  });
}
