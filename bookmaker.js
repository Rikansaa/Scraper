const startScrapbookMaker = (options = {}) => {
  if (typeof window === "undefined" || typeof document === "undefined") {
    throw new Error("Scrapbook Canvas hanya bisa dijalankan di browser.");
  }

  const settings = {
    width: 720,
    height: 1280,
    fps: 30,
    secondsPerPhoto: 3.2,
    transitionSeconds: 0.65,
    ...options,
  };

  const picker = document.createElement("input");
  picker.type = "file";
  picker.accept = "image/*";
  picker.multiple = true;
  picker.style.display = "none";

  document.body.appendChild(picker);

  picker.addEventListener("change", async () => {
    const files = Array.from(picker.files || []).filter(file =>
      file.type.startsWith("image/")
    );

    picker.remove();

    if (!files.length) return;

    const title =
      window.prompt("Judul video scrapbook:", "Kenangan 2026") ||
      "Kenangan";

    const entries = [];

    for (const file of files) {
      const caption =
        window.prompt(`Caption untuk ${file.name}:`, "") || "";

      const date =
        window.prompt(`Tanggal untuk ${file.name}:`, "") || "";

      const image = await loadImage(file);

      entries.push({
        image,
        caption,
        date,
        name: file.name,
      });
    }

    await renderVideo(entries, title, settings);
  }, { once: true });

  picker.click();
};

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();

    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };

    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error(`Gagal membaca gambar: ${file.name}`));
    };

    image.src = url;
  });
}

async function renderVideo(entries, title, settings) {
  const canvas = document.createElement("canvas");

  canvas.width = settings.width;
  canvas.height = settings.height;

  const ctx = canvas.getContext("2d");

  if (!ctx) {
    throw new Error("Canvas tidak didukung browser ini.");
  }

  const stream = canvas.captureStream(settings.fps);
  const mimeType = chooseMimeType();

  const recorder = new MediaRecorder(
    stream,
    mimeType ? { mimeType } : undefined
  );

  const chunks = [];

  recorder.ondataavailable = event => {
    if (event.data && event.data.size) {
      chunks.push(event.data);
    }
  };

  const overlay = createProgressOverlay();

  document.body.appendChild(overlay.root);

  recorder.start(250);

  const introDuration = 2.4;

  await animate(
    introDuration,
    progress => {
      drawPaper(ctx, settings.width, settings.height, "#f4f0e7");
      drawTitle(ctx, title, settings.width, settings.height, progress);
    },
    settings.fps
  );

  for (let index = 0; index < entries.length; index++) {
    const entry = entries[index];
    const duration = settings.secondsPerPhoto;

    await animate(
      duration,
      progress => {
        drawScene(
          ctx,
          entry,
          title,
          index,
          entries.length,
          progress,
          settings
        );
      },
      settings.fps,
      progress => {
        const percentage =
          ((index + progress) / entries.length) * 100;

        overlay.label.textContent =
          `Membuat video... ${Math.round(percentage)}%`;

        overlay.bar.style.width = `${percentage}%`;
      }
    );
  }

  await animate(
    1.1,
    progress => {
      drawPaper(ctx, settings.width, settings.height, "#f4f0e7");

      ctx.save();
      ctx.globalAlpha = progress;
      ctx.fillStyle = "#25231f";
      ctx.textAlign = "center";
      ctx.font = "italic 54px Georgia, serif";

      ctx.fillText(
        "Sampai jumpa di cerita berikutnya",
        settings.width / 2,
        settings.height / 2
      );

      ctx.restore();
    },
    settings.fps
  );

  await new Promise(resolve => {
    recorder.onstop = resolve;
    recorder.stop();
  });

  stream.getTracks().forEach(track => track.stop());
  overlay.root.remove();

  const blob = new Blob(chunks, {
    type: recorder.mimeType || "video/webm",
  });

  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");

  link.href = url;
  link.download = `${safeFilename(title)}.webm`;

  document.body.appendChild(link);
  link.click();
  link.remove();

  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

function chooseMimeType() {
  const types = [
    "video/webm;codecs=vp9",
    "video/webm;codecs=vp8",
    "video/webm",
  ];

  return types.find(type =>
    MediaRecorder.isTypeSupported(type)
  ) || "";
}

function animate(seconds, draw, fps, onProgress) {
  return new Promise(resolve => {
    const totalFrames = Math.max(1, Math.round(seconds * fps));

    let frame = 0;
    let lastTime = 0;

    const frameInterval = 1000 / fps;

    const tick = time => {
      if (time - lastTime >= frameInterval || frame === 0) {
        const progress = Math.min(1, frame / totalFrames);

        draw(progress);

        if (onProgress) {
          onProgress(progress);
        }

        frame++;
        lastTime = time;
      }

      if (frame <= totalFrames) {
        requestAnimationFrame(tick);
      } else {
        resolve();
      }
    };

    requestAnimationFrame(tick);
  });
}

function drawScene(ctx, entry, title, index, total, progress, settings) {
  const w = settings.width;
  const h = settings.height;

  const palette = [
    "#f4f0e7",
    "#f0e9dc",
    "#f3eee4",
    "#eee8f5",
    "#f7eddf",
  ];

  drawPaper(ctx, w, h, palette[index % palette.length]);

  const enter = easeOutCubic(Math.min(1, progress / 0.28));

  const exit =
    progress > 0.88 ? (progress - 0.88) / 0.12 : 0;

  const scale = 0.88 + enter * 0.12;
  const slide = (1 - enter) * 90 - exit * 35;

  const centerX = w / 2;
  const photoW = 430;
  const photoH = 540;
  const photoY = 310 + slide;

  ctx.save();

  ctx.translate(centerX, photoY + photoH / 2);
  ctx.rotate(Math.sin(index * 1.7) * 0.025);
  ctx.scale(scale, scale);

  ctx.fillStyle = "rgba(45, 38, 28, 0.16)";

  roundedRect(
    ctx,
    -photoW / 2 + 8,
    -photoH / 2 + 12,
    photoW,
    photoH + 92,
    5
  );

  ctx.fill();

  ctx.fillStyle = "#fffdf8";

  roundedRect(
    ctx,
    -photoW / 2,
    -photoH / 2,
    photoW,
    photoH + 92,
    5
  );

  ctx.fill();

  ctx.save();

  ctx.beginPath();

  ctx.rect(
    -photoW / 2 + 15,
    -photoH / 2 + 15,
    photoW - 30,
    photoH - 30
  );

  ctx.clip();

  drawImageCover(
    ctx,
    entry.image,
    -photoW / 2 + 15,
    -photoH / 2 + 15,
    photoW - 30,
    photoH - 30
  );

  ctx.restore();
  ctx.restore();

  ctx.save();

  ctx.globalAlpha = enter * (1 - exit * 0.25);
  ctx.fillStyle = "#29251f";
  ctx.textAlign = "center";
  ctx.font = "italic 48px Georgia, serif";

  const date =
    entry.date || `Memori ${String(index + 1).padStart(2, "0")}`;

  ctx.fillText(date.slice(0, 28), centerX, 205);

  ctx.strokeStyle = "#b65d51";
  ctx.lineWidth = 4;

  ctx.beginPath();
  ctx.arc(centerX + 105, 190, 115, 0.1, Math.PI * 1.85);
  ctx.stroke();

  ctx.font = "24px Georgia, serif";

  wrapText(
    ctx,
    entry.caption || entry.name,
    centerX,
    965,
    560,
    34,
    3
  );

  ctx.font = "italic 22px Georgia, serif";
  ctx.fillStyle = "#6c6256";

  ctx.fillText(title, centerX, 1130);

  ctx.restore();

  drawTape(
    ctx,
    centerX - 45,
    photoY - photoH / 2 - 13,
    "#d7c7a7"
  );

  drawDoodle(ctx, centerX, 1040, index);

  ctx.fillStyle = "#8a8175";
  ctx.font = "18px Arial, sans-serif";
  ctx.textAlign = "right";

  ctx.fillText(
    `${index + 1} / ${total}`,
    w - 38,
    h - 35
  );
}

function drawPaper(ctx, w, h, color) {
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, w, h);

  for (let i = 0; i < 950; i++) {
    const x = (i * 97) % w;
    const y = (i * 193) % h;

    ctx.fillStyle =
      i % 2
        ? "rgba(110, 90, 65, 0.035)"
        : "rgba(255,255,255,0.22)";

    ctx.fillRect(x, y, 2, 2);
  }

  ctx.strokeStyle = "rgba(100, 85, 65, 0.08)";
  ctx.lineWidth = 2;

  ctx.strokeRect(25, 25, w - 50, h - 50);
}

function drawTitle(ctx, title, w, h, progress) {
  ctx.save();

  ctx.globalAlpha = easeOutCubic(progress);

  ctx.translate(w / 2, h / 2);
  ctx.rotate(-0.055);

  ctx.fillStyle = "#29251f";
  ctx.textAlign = "center";
  ctx.font = "italic 82px Georgia, serif";

  ctx.fillText(title.slice(0, 24), 0, 0);

  ctx.font = "26px Georgia, serif";
  ctx.fillStyle = "#827568";

  ctx.fillText("sebuah kumpulan cerita", 0, 65);

  ctx.restore();
}

function drawImageCover(ctx, image, x, y, width, height) {
  const ratio = Math.max(
    width / image.width,
    height / image.height
  );

  const sw = width / ratio;
  const sh = height / ratio;

  const sx = (image.width - sw) / 2;
  const sy = (image.height - sh) / 2;

  ctx.drawImage(
    image,
    sx,
    sy,
    sw,
    sh,
    x,
    y,
    width,
    height
  );
}

function drawTape(ctx, x, y, color) {
  ctx.save();

  ctx.translate(x, y);
  ctx.rotate(-0.08);

  ctx.fillStyle = color;
  ctx.globalAlpha = 0.78;

  ctx.fillRect(-58, -13, 116, 27);

  ctx.restore();
}

function drawDoodle(ctx, x, y, index) {
  ctx.save();

  ctx.strokeStyle =
    index % 2 ? "#8e9b86" : "#bd786d";

  ctx.lineWidth = 3;

  ctx.beginPath();
  ctx.moveTo(x - 90, y);

  ctx.quadraticCurveTo(
    x,
    y + 28,
    x + 90,
    y - 4
  );

  ctx.stroke();
  ctx.restore();
}

function wrapText(ctx, text, x, y, maxWidth, lineHeight, maxLines) {
  const words = String(text).split(/\s+/);

  const lines = [];
  let line = "";

  for (const word of words) {
    const test = line ? `${line} ${word}` : word;

    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = word;
    } else {
      line = test;
    }
  }

  if (line) {
    lines.push(line);
  }

  ctx.textAlign = "center";

  lines.slice(0, maxLines).forEach((item, i) => {
    ctx.fillText(item, x, y + i * lineHeight);
  });
}

function roundedRect(ctx, x, y, width, height, radius) {
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, radius);
}

function easeOutCubic(value) {
  return 1 - Math.pow(1 - value, 3);
}

function safeFilename(value) {
  return (
    String(value)
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-_]+/g, "-")
      .replace(/^-+|-+$/g, "") || "scrapbook-video"
  );
}

function createProgressOverlay() {
  const root = document.createElement("div");

  root.style.cssText = `
    position:fixed;
    inset:0;
    z-index:999999;
    background:rgba(20,18,16,.82);
    display:flex;
    align-items:center;
    justify-content:center;
    font-family:Arial,sans-serif;
    color:white;
  `;

  const panel = document.createElement("div");

  panel.style.cssText = `
    width:min(340px,85vw);
    padding:26px;
    border-radius:16px;
    background:#29251f;
    text-align:center;
  `;

  const label = document.createElement("div");

  label.textContent = "Menyiapkan video...";

  label.style.cssText = `
    font-size:15px;
    margin-bottom:18px;
  `;

  const track = document.createElement("div");

  track.style.cssText = `
    height:8px;
    border-radius:20px;
    background:#514a40;
    overflow:hidden;
  `;

  const bar = document.createElement("div");

  bar.style.cssText = `
    height:100%;
    width:0;
    background:#e8c66e;
    transition:width .1s linear;
  `;

  track.appendChild(bar);
  panel.append(label, track);
  root.appendChild(panel);

  return {
    root,
    label,
    bar,
  };
}

module.exports = {
  startScrapbookMaker,
};