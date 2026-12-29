(function () {
  const API = "https://player.vimeo.com/api/player.js";
  let vimeoLoading = false;
  const vimeoQueue = [];

  function flushVimeoQueue() {
    vimeoLoading = false;
    while (vimeoQueue.length > 0) {
      const cb = vimeoQueue.shift();
      if (typeof cb === "function") cb();
    }
  }

  function loadVimeo(done) {
    if (window.Vimeo && window.Vimeo.Player) return done();

    vimeoQueue.push(done);
    if (vimeoLoading) return;
    vimeoLoading = true;

    const existing = document.querySelector(`script[src="${API}"]`);
    if (existing) {
      existing.addEventListener("load", flushVimeoQueue, { once: true });
      existing.addEventListener("error", () => {
        vimeoLoading = false;
        vimeoQueue.length = 0;
      }, { once: true });
      return;
    }

    const script = document.createElement("script");
    script.src = API;
    script.async = true;
    script.onload = flushVimeoQueue;
    script.onerror = () => {
      vimeoLoading = false;
      vimeoQueue.length = 0;
    };
    document.head.appendChild(script);
  }

  function formatTime(seconds) {
    const safe = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
    const m = Math.floor(safe / 60);
    const s = String(safe % 60).padStart(2, "0");
    return `${String(m).padStart(2, "0")}:${s}`;
  }

  function safeRun(promise) {
    if (promise && typeof promise.catch === "function") {
      promise.catch(() => {});
    }
  }

  function setupPlayers() {
    if (!window.Vimeo || !window.Vimeo.Player) return;

    document.querySelectorAll('iframe[src*="player.vimeo.com"]').forEach((iframe) => {
      if (iframe.dataset.epReady) return;
      iframe.dataset.epReady = "1";

      const wrapper = document.createElement("div");
      wrapper.className = "ep-video-player";

      iframe.parentNode.insertBefore(wrapper, iframe);
      wrapper.appendChild(iframe);

      const center = document.createElement("button");
      center.type = "button";
      center.className = "ep-center-play";
      center.textContent = "▶";
      center.setAttribute("aria-label", "Play video");
      wrapper.appendChild(center);

      const tapArea = document.createElement("div");
      tapArea.className = "ep-video-tap";
      wrapper.appendChild(tapArea);

      const controls = document.createElement("div");
      controls.className = "ep-controls";

      controls.innerHTML = `
        <button type="button" class="ep-btn ep-play" aria-label="Play or pause">▶</button>
        <button type="button" class="ep-btn ep-back" aria-label="Rewind 10 seconds">↶ 10</button>
        <button type="button" class="ep-btn ep-forward" aria-label="Forward 10 seconds">10 ↷</button>
        <div class="ep-progress">
          <div class="ep-progress-fill"></div>
        </div>
        <span class="ep-time">00:00 / 00:00</span>
        <button type="button" class="ep-btn ep-mute" aria-label="Mute or unmute">🔊</button>
        <input class="ep-volume" type="range" min="0" max="1" step="0.05" value="1" aria-label="Volume">
        <select class="ep-speed" aria-label="Playback speed">
          <option value="0.5">0.5×</option>
          <option value="0.75">0.75×</option>
          <option value="1" selected>1×</option>
          <option value="1.25">1.25×</option>
          <option value="1.5">1.5×</option>
          <option value="2">2×</option>
        </select>
        <button type="button" class="ep-btn ep-full" aria-label="Fullscreen">⛶</button>
      `;

      wrapper.appendChild(controls);

      const player = new Vimeo.Player(iframe);

      const playBtn = controls.querySelector(".ep-play");
      const backBtn = controls.querySelector(".ep-back");
      const forwardBtn = controls.querySelector(".ep-forward");
      const muteBtn = controls.querySelector(".ep-mute");
      const volume = controls.querySelector(".ep-volume");
      const speed = controls.querySelector(".ep-speed");
      const fullBtn = controls.querySelector(".ep-full");
      const progress = controls.querySelector(".ep-progress");
      const fill = controls.querySelector(".ep-progress-fill");
      const time = controls.querySelector(".ep-time");

      let hideTimer;

      function showCenterTemporarily() {
        clearTimeout(hideTimer);
        center.classList.remove("hidden");

        hideTimer = setTimeout(async () => {
          try {
            const paused = await player.getPaused();
            if (!paused) {
              center.classList.add("hidden");
            }
          } catch {
            // Player may have been removed or replaced during live sync
          }
        }, 1000);
      }

      function showCenterPermanent() {
        clearTimeout(hideTimer);
        center.classList.remove("hidden");
      }

      function hideCenter() {
        clearTimeout(hideTimer);
        center.classList.add("hidden");
      }

      async function togglePlayback() {
        try {
          const paused = await player.getPaused();
          if (paused) {
            await player.play();
          } else {
            await player.pause();
          }
        } catch {
          // Ignore browser autoplay or detached-player rejections
        }
      }

      center.addEventListener("click", (e) => {
        e.stopPropagation();
        void togglePlayback();
      });

      tapArea.addEventListener("click", () => {
        player
          .getPaused()
          .then((paused) => {
            if (!paused) showCenterTemporarily();
          })
          .catch(() => {});
      });

      playBtn.addEventListener("click", () => {
        void togglePlayback();
      });

      backBtn.addEventListener("click", async () => {
        try {
          const current = await player.getCurrentTime();
          await player.setCurrentTime(Math.max(0, current - 10));
        } catch {}
      });

      forwardBtn.addEventListener("click", async () => {
        try {
          const current = await player.getCurrentTime();
          const duration = await player.getDuration();
          if (Number.isFinite(duration) && duration > 0) {
            await player.setCurrentTime(Math.min(duration, current + 10));
          }
        } catch {}
      });

      muteBtn.addEventListener("click", async () => {
        try {
          const muted = await player.getMuted();
          await player.setMuted(!muted);
        } catch {}
      });

      volume.addEventListener("input", async () => {
        try {
          await player.setVolume(Number(volume.value));
          await player.setMuted(false);
        } catch {}
      });

      speed.addEventListener("change", async () => {
        try {
          await player.setPlaybackRate(Number(speed.value));
        } catch {}
      });

      progress.addEventListener("click", async (e) => {
        try {
          const rect = progress.getBoundingClientRect();
          if (!rect.width) return;
          const percent = Math.max(
            0,
            Math.min(1, (e.clientX - rect.left) / rect.width)
          );
          const duration = await player.getDuration();
          if (Number.isFinite(duration) && duration > 0) {
            await player.setCurrentTime(duration * percent);
          }
        } catch {}
      });

      fullBtn.addEventListener("click", () => {
        safeRun(player.requestFullscreen());
      });

      player.on("play", () => {
        playBtn.textContent = "⏸";
        center.textContent = "";
        center.setAttribute("aria-label", "Pause video");
        center.classList.add("is-playing");
        hideCenter();
      });

      player.on("pause", () => {
        playBtn.textContent = "▶";
        center.textContent = "▶";
        center.setAttribute("aria-label", "Play video");
        center.classList.remove("is-playing");
        showCenterPermanent();
      });

      player.on("ended", () => {
        playBtn.textContent = "▶";
        center.textContent = "▶";
        center.setAttribute("aria-label", "Replay video");
        center.classList.remove("is-playing");
        showCenterPermanent();
      });

      player.on("timeupdate", (data) => {
        if (!data || !Number.isFinite(data.duration) || data.duration <= 0) return;

        fill.style.width = `${(data.seconds / data.duration) * 100}%`;
        time.textContent =
          `${formatTime(data.seconds)} / ${formatTime(data.duration)}`;
      });

      player.on("volumechange", (data) => {
        if (!data) return;
        volume.value = data.volume;

        if (data.muted || data.volume === 0) {
          muteBtn.textContent = "🔇";
        } else {
          muteBtn.textContent = "🔊";
        }
      });
    });
  }

  window.epSetupVimeoPlayers = () => {
    loadVimeo(setupPlayers);
  };

  loadVimeo(() => {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", setupPlayers, { once: true });
    } else {
      setupPlayers();
    }
  });
})();
