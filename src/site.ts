// Copyright 2026 Federico Cesarini, Marco Sassarini. SPDX-License-Identifier: AGPL-3.0-or-later
// The page around the brain: the Welcome field of soft lights behind the hero, the download buttons for this
// computer (the Mac App Store or a file from GitHub), the latest release from GitHub, copy buttons, the videos that play while on screen, the nav.
import { glows, links } from "./hero/ambient";
import { paintAmbient, spritesFor, type SpriteOf } from "./hero/paintAmbient";
import { palette } from "./hero/palette";

const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

// -- the hero's field, as on Crow's Welcome screen ----------------------------------------------------------------
function ambient(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const field = glows();
  let web: { aspect: number; links: [number, number][]; spriteOf: SpriteOf } | null = null;
  let width = 0;
  let height = 0;
  let frame = 0;
  let visible = true;
  const began = performance.now();
  const draw = (now: number) => {
    if (!width || !height) return;
    const aspect = width / height;
    if (!web || Math.abs(web.aspect - aspect) > 0.08) web = { aspect, links: links(field, aspect), spriteOf: web?.spriteOf ?? spritesFor(palette()) };
    ctx.clearRect(0, 0, width, height);
    paintAmbient(ctx, width, height, reduced ? 0 : (now - began) / 1000, { field, links: web.links, spriteOf: web.spriteOf, p: palette() });
  };
  const tick = (now: number) => {
    draw(now);
    frame = visible && !reduced && !document.hidden ? requestAnimationFrame(tick) : 0;
  };
  const run = () => {
    if (!frame && visible && !reduced && !document.hidden) frame = requestAnimationFrame(tick);
  };
  const resize = () => {
    const density = Math.min(2, window.devicePixelRatio || 1);
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    canvas.width = Math.round(width * density);
    canvas.height = Math.round(height * density);
    ctx.setTransform(density, 0, 0, density, 0, 0);
    draw(performance.now());
  };
  new ResizeObserver(resize).observe(canvas);
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    run();
  }).observe(canvas);
  document.addEventListener("visibilitychange", run);
  resize();
  run();
}

// -- downloads ------------------------------------------------------------------------------------------------------
type Kind = "mac-arm" | "mac-intel" | "win-exe" | "win-msi" | "linux-appimage" | "linux-deb" | "linux-rpm";
const PATTERNS: [Kind, RegExp][] = [
  ["mac-arm", /_aarch64\.dmg$/],
  ["mac-intel", /_x64\.dmg$/],
  ["win-exe", /_x64-setup\.exe$/],
  ["win-msi", /_x64_en-US\.msi$/],
  ["linux-appimage", /_amd64\.AppImage$/],
  ["linux-deb", /_amd64\.deb$/],
  ["linux-rpm", /\.x86_64\.rpm$/],
];
const LABEL: Record<Kind, string> = {
  "mac-arm": "Download for macOS",
  "mac-intel": "Download for macOS (Intel)",
  "win-exe": "Download for Windows",
  "win-msi": "Download for Windows (.msi)",
  "linux-appimage": "Download for Linux",
  "linux-deb": "Download for Linux (.deb)",
  "linux-rpm": "Download for Linux (.rpm)",
};
const NOTE: Record<Kind, string> = {
  "mac-arm": "Apple silicon",
  "mac-intel": "Intel Mac",
  "win-exe": "Windows 10 and 11",
  "win-msi": "Windows installer for IT",
  "linux-appimage": "AppImage, any distribution",
  "linux-deb": "Debian, Ubuntu",
  "linux-rpm": "Fedora, openSUSE",
};

/** This computer's system and, on a Mac, a guess at its chip from the GPU's name (Safari tells nothing else). */
async function detect(): Promise<Kind | null> {
  const ua = navigator.userAgent;
  const data = (navigator as Navigator & { userAgentData?: { platform?: string; getHighEntropyValues?: (h: string[]) => Promise<{ architecture?: string }> } }).userAgentData;
  const platform = (data?.platform || navigator.platform || "").toLowerCase();
  if (/iphone|ipad|android/i.test(ua)) return null;
  if (/macintosh/i.test(ua) && navigator.maxTouchPoints > 1) return null; // an iPad asking for the desktop site
  if (platform.includes("mac") || /mac os x/i.test(ua)) {
    if (data?.getHighEntropyValues) {
      try {
        const { architecture } = await data.getHighEntropyValues(["architecture"]);
        if (architecture === "x86") return "mac-intel";
        if (architecture === "arm") return "mac-arm";
      } catch {
        /* fall through to the GPU */
      }
    }
    try {
      const gl = document.createElement("canvas").getContext("webgl");
      const info = gl?.getExtension("WEBGL_debug_renderer_info");
      const gpu = info && gl ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : "";
      if (/intel|amd|radeon|nvidia/i.test(gpu)) return "mac-intel";
    } catch {
      /* the default below */
    }
    return "mac-arm";
  }
  if (platform.includes("win") || /windows/i.test(ua)) return "win-exe";
  if (platform.includes("linux") || /linux|x11/i.test(ua)) return "linux-appimage";
  return null;
}

const mb = (bytes: number) => `${Math.round(bytes / 1_000_000)} MB`;

type Asset = { name: string; size: number; browser_download_url: string };
type Release = { tag_name: string; html_url: string; published_at: string; assets: Asset[] };

const HOUR = 3_600_000;

/** What GitHub's API says about `path`, kept in this browser for an hour (`keep` picks the fields worth keeping).
 * Without a key GitHub answers 60 requests an hour per address, which an office or a mobile network shares: a page
 * seen again asks nothing, and a refused request gives the last answer this browser got, however old. */
async function github<T>(path: string, keep: (data: any) => T): Promise<T> {
  const key = `crow-github:${path}`;
  let kept: { at: number; data: T } | null = null;
  try {
    kept = JSON.parse(localStorage.getItem(key) ?? "null");
  } catch {
    /* nothing kept, or storage is off */
  }
  if (kept && Date.now() - kept.at < HOUR) return kept.data;
  try {
    const data = keep(await fetch(`https://api.github.com/${path}`).then((r) => (r.ok ? r.json() : Promise.reject(r.status))));
    try {
      localStorage.setItem(key, JSON.stringify({ at: Date.now(), data }));
    } catch {
      /* storage full or off: next time asks again */
    }
    return data;
  } catch (e) {
    if (kept) return kept.data;
    throw e;
  }
}

/** x.y.z as numbers, to tell which of two versions is newer. */
const semver = (v: string) => v.split(".").map((n) => parseInt(n, 10) || 0);
const newer = (a: string, b: string) => {
  const [x, y] = [semver(a), semver(b)];
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  return false;
};

/** The latest release, from GitHub: newer than the one written in the page, its links replace those. */
async function latestRelease() {
  const shown = document.documentElement.dataset.crowVersion ?? "";
  let release: Release;
  try {
    release = await github("repos/crow-hq/crow-desktop/releases/latest", (r): Release => ({
      tag_name: r.tag_name,
      html_url: r.html_url,
      published_at: r.published_at,
      assets: (r.assets ?? []).map((a: Asset) => ({ name: a.name, size: a.size, browser_download_url: a.browser_download_url })),
    }));
  } catch {
    return; // the page's own links stay
  }
  const version = release.tag_name.replace(/^v/, "");
  // A release kept from before the page was last updated is older than the page's own links, which then stay.
  if (!release.assets?.length || !newer(version, shown)) return;
  for (const [kind, pattern] of PATTERNS) {
    const asset = release.assets.find((a) => pattern.test(a.name));
    if (!asset) continue;
    document.querySelectorAll<HTMLAnchorElement>(`[data-dl="${kind}"]`).forEach((a) => {
      a.href = asset.browser_download_url;
      a.querySelectorAll("[data-dl-file]").forEach((n) => (n.textContent = asset.name));
      a.querySelectorAll("[data-dl-size]").forEach((n) => (n.textContent = mb(asset.size)));
    });
  }
  // Only the spans that print it: the <html> element carries the version the page was written for.
  document.querySelectorAll("span[data-crow-version]").forEach((n) => (n.textContent = version));
  document.querySelectorAll<HTMLAnchorElement>("[data-release-page]").forEach((a) => (a.href = release.html_url));
  const date = new Date(release.published_at).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  document.querySelectorAll("[data-crow-date]").forEach((n) => (n.textContent = date));
}

async function downloads() {
  const kind = await detect();
  // Crow on the Mac App Store needs a Mac with Apple silicon: there, and where the system is unknown (a phone), its
  // badge leads, as the page is written; on an Intel Mac, Windows or Linux the file for this computer does.
  const store = kind === null || kind === "mac-arm";
  document.querySelectorAll<HTMLElement>("[data-store]").forEach((n) => (n.hidden = !store));
  document.querySelectorAll<HTMLElement>("[data-direct]").forEach((n) => (n.hidden = store));
  const primary = document.querySelectorAll<HTMLAnchorElement>("[data-dl-primary]");
  if (kind) {
    const source = document.querySelector<HTMLAnchorElement>(`.dl-table [data-dl="${kind}"]`);
    primary.forEach((a) => {
      a.dataset.dl = kind;
      if (source) a.href = source.href;
      a.querySelector("[data-dl-label]")!.textContent = LABEL[kind];
      const note = a.closest(".hero-inner, .final-box")?.querySelector("[data-dl-note]");
      if (note) note.textContent = NOTE[kind];
    });
    document.querySelectorAll(`.dl-card[data-os="${kind.split("-")[0]}"]`).forEach((c) => c.setAttribute("data-mine", ""));
  } else {
    primary.forEach((a) => {
      a.href = "#download";
      a.removeAttribute("download");
      a.querySelector("[data-dl-label]")!.textContent = "Download Crow";
      const note = a.closest(".hero-inner, .final-box")?.querySelector("[data-dl-note]");
      if (note) note.textContent = "Desktop app";
    });
  }
  await latestRelease();
  // The primary buttons follow the table, which a newer release may have just rewritten.
  if (kind) {
    const source = document.querySelector<HTMLAnchorElement>(`.dl-table [data-dl="${kind}"]`);
    if (source) primary.forEach((a) => (a.href = source.href));
  }
}

// -- live numbers -------------------------------------------------------------------------------------------------
async function stars() {
  try {
    const repo = await github("repos/crow-hq/llm-wiki-v2", (r) => ({ stargazers_count: r.stargazers_count, forks_count: r.forks_count }));
    if (typeof repo.stargazers_count === "number")
      document.querySelectorAll("[data-stars]").forEach((n) => (n.textContent = repo.stargazers_count.toLocaleString("en")));
    if (typeof repo.forks_count === "number") document.querySelectorAll("[data-forks]").forEach((n) => (n.textContent = repo.forks_count.toLocaleString("en")));
  } catch {
    /* the numbers written in the page stay */
  }
  try {
    const pypi = await fetch("https://pypi.org/pypi/llmwiki2/json").then((r) => (r.ok ? r.json() : Promise.reject()));
    if (pypi?.info?.version) document.querySelectorAll("[data-pypi-version]").forEach((n) => (n.textContent = pypi.info.version));
  } catch {
    /* idem */
  }
}

// -- small things ---------------------------------------------------------------------------------------------------
function copyButtons() {
  document.querySelectorAll<HTMLButtonElement>("[data-copy]").forEach((button) => {
    button.addEventListener("click", async () => {
      const target = document.getElementById(button.dataset.copy!);
      const text = target?.innerText.trim() ?? "";
      try {
        await navigator.clipboard.writeText(text);
        button.dataset.copied = "";
        button.setAttribute("aria-label", "Copied");
        setTimeout(() => {
          delete button.dataset.copied;
          button.setAttribute("aria-label", "Copy");
        }, 1600);
      } catch {
        /* nothing to copy with */
      }
    });
  });
}

function videos() {
  const io = new IntersectionObserver(
    (entries) => {
      for (const { target, isIntersecting } of entries) {
        const video = target as HTMLVideoElement;
        if (isIntersecting && !reduced) void video.play().catch(() => {});
        else video.pause();
      }
    },
    { threshold: 0.35 },
  );
  document.querySelectorAll<HTMLVideoElement>("video[data-autoplay]").forEach((v) => io.observe(v));
  // posters load as their video comes near (a browser fetches every poster at once, even with preload="none")
  const near = new IntersectionObserver(
    (entries) => {
      for (const { target, isIntersecting } of entries) {
        if (!isIntersecting) continue;
        const video = target as HTMLVideoElement;
        video.poster = video.dataset.poster!;
        near.unobserve(video);
      }
    },
    { rootMargin: "1200px 0px" },
  );
  document.querySelectorAll<HTMLVideoElement>("video[data-poster]").forEach((v) => near.observe(v));
}

/* The launch film, in its own section under the hero: a muted loop that plays while it is on screen (phones get the 720p file).
   Reduced motion and Save-Data: nothing autoplays, the poster stays and the buttons still play it.
   "Play with sound" restarts it with sound, once, then it goes back to the muted loop; while the sound is on the
   button reads "Mute" and only mutes. A film the visitor paused stays paused. Nothing loads until the film is near
   the screen, so a link deep into the page costs no video. */
function film() {
  const video = document.querySelector<HTMLVideoElement>(".film-video");
  const frame = video?.closest<HTMLElement>(".film-frame");
  if (!video || !frame) return;
  const saveData = Boolean((navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData);
  const auto = !reduced && !saveData;
  const sound = frame.querySelector<HTMLButtonElement>("[data-film-sound]");
  const pause = frame.querySelector<HTMLButtonElement>("[data-film-pause]");
  let soundOn = false;
  let userPlay = false;
  let userPaused = false;
  let inView = false;
  let loaded = false;

  const load = () => {
    if (video.getAttribute("src")) return;
    const small = matchMedia("(max-width: 900px)").matches && video.dataset.srcSmall;
    video.src = (small || video.dataset.src)!;
    video.preload = "auto";
  };
  const play = () => {
    load();
    void video.play().catch(() => {});
  };
  const wanted = () => !userPaused && (auto || userPlay);
  const setSound = (on: boolean) => {
    soundOn = on;
    video.muted = !on;
    video.loop = !on; // with sound it plays once
    sound?.classList.toggle("is-on", on);
  };

  if (sound) {
    sound.hidden = false;
    sound.addEventListener("click", () => {
      if (soundOn) {
        setSound(false); // mute only: playing or paused, it stays as it is
        return;
      }
      userPlay = true;
      userPaused = false;
      load();
      setSound(true);
      try {
        video.currentTime = 0;
      } catch {
        /* not seekable yet: it starts from the top anyway */
      }
      play();
    });
  }

  // the end of the run with sound: back to the muted loop (or to the last frame if nothing autoplays)
  video.addEventListener("ended", () => {
    setSound(false);
    if (auto && inView && !userPaused) {
      video.currentTime = 0;
      play();
    }
  });

  if (pause) {
    pause.hidden = false;
    const sync = () => {
      pause.classList.toggle("is-paused", video.paused);
      pause.setAttribute("aria-label", video.paused ? "Play the film" : "Pause the film");
    };
    sync();
    video.addEventListener("play", sync);
    video.addEventListener("pause", sync);
    pause.addEventListener("click", () => {
      if (video.paused) {
        userPaused = false;
        userPlay = true;
        play();
      } else {
        userPaused = true;
        video.pause();
      }
    });
  }

  // the poster paints first; the film starts once the page has loaded and the film is on screen
  // measured, not taken from the observer's last report: on a link deep into the page the browser jumps to the
  // anchor after the first report, and the load event can come before the next one
  const onScreen = () => {
    const r = video.getBoundingClientRect();
    const seen = Math.min(r.bottom, innerHeight) - Math.max(r.top, 0);
    return r.height > 0 && seen >= r.height * 0.25;
  };
  // the first start waits for the film to stay on screen a moment: a link that scrolls past it loads nothing
  let staying = 0;
  const update = () => {
    inView = onScreen();
    if (inView && wanted() && (loaded || userPlay)) {
      if (userPlay || video.getAttribute("src")) play();
      else if (!staying)
        staying = window.setTimeout(() => {
          staying = 0;
          inView = onScreen();
          if (inView && wanted()) play();
        }, 300);
    } else if (!inView && !video.paused) video.pause();
  };
  new IntersectionObserver(
    () => update(),
    { threshold: [0, 0.25, 0.5] },
  ).observe(video);
  // the browser jumps to a #section only after the load event, while the page still sits at the top: on a link deep
  // into the page nothing starts on its own until that jump is over (or 1.5 s after load if there is none)
  const settle = () => {
    loaded = true;
    setTimeout(update, 250);
  };
  const go = () =>
    document.readyState === "complete" ? settle() : window.addEventListener("load", settle, { once: true });
  if (location.hash.length > 1 && location.hash !== "#top") {
    let armed = false;
    const arm = () => {
      if (armed) return;
      armed = true;
      go();
    };
    // the jump can be a smooth scroll that passes over the film: wait until the page has stopped
    let stop = 0;
    const moving = () => {
      clearTimeout(stop);
      stop = window.setTimeout(() => {
        window.removeEventListener("scroll", moving);
        arm();
      }, 300);
    };
    window.addEventListener("scroll", moving, { passive: true });
    const later = () => setTimeout(() => stop || arm(), 1500);
    if (document.readyState === "complete") later();
    else window.addEventListener("load", later, { once: true });
  } else go();
}

/* The film's section on a wide screen (the media query is the one in site.css): the film grows with the scroll from
   a window to the whole screen. --e goes 0 to 1 from the moment its top edge starts up the screen until 30% of a
   screen after it reached the top; then the section holds it. The headline steps back meanwhile (--away), and the
   nav leaves while the film has the screen. */
function cinema() {
  const section = document.querySelector<HTMLElement>(".cinema");
  const hero = document.querySelector<HTMLElement>(".hero");
  if (!section) return;
  const wide = matchMedia("(min-width: 900px) and (min-aspect-ratio: 5/4) and (min-height: 540px) and (prefers-reduced-motion: no-preference)");
  const root = document.documentElement;
  let queued = 0;
  const apply = () => {
    queued = 0;
    if (!wide.matches) {
      section.style.removeProperty("--e");
      hero?.style.removeProperty("--away");
      root.removeAttribute("data-cinema");
      return;
    }
    const screen = window.innerHeight;
    const { top, bottom } = section.getBoundingClientRect();
    const from = screen - 150;
    const to = -0.3 * screen;
    const p = Math.min(1, Math.max(0, (from - top) / (from - to)));
    section.style.setProperty("--e", (p * p * (3 - 2 * p)).toFixed(4));
    hero?.style.setProperty("--away", Math.min(1, Math.max(0, window.scrollY / (screen * 0.75))).toFixed(3));
    root.toggleAttribute("data-cinema", top <= 64 && bottom >= screen * 0.45);
  };
  const queue = () => {
    if (!queued) queued = requestAnimationFrame(apply);
  };
  window.addEventListener("scroll", queue, { passive: true });
  window.addEventListener("resize", queue);
  wide.addEventListener?.("change", queue);
  apply();
}

function nav() {
  const bar = document.querySelector(".nav");
  const toggle = document.querySelector<HTMLButtonElement>(".nav-toggle");
  const onScroll = () => bar?.toggleAttribute("data-scrolled", window.scrollY > 8);
  window.addEventListener("scroll", onScroll, { passive: true });
  onScroll();
  toggle?.addEventListener("click", () => {
    const open = !bar?.hasAttribute("data-open");
    bar?.toggleAttribute("data-open", open);
    toggle.setAttribute("aria-expanded", String(open));
  });
  bar?.querySelectorAll(".nav-links a").forEach((a) =>
    a.addEventListener("click", () => {
      bar.removeAttribute("data-open");
      toggle?.setAttribute("aria-expanded", "false");
    }),
  );
  // The section on screen is marked in the nav.
  const links = new Map<string, HTMLElement>();
  document.querySelectorAll<HTMLAnchorElement>(".nav-links a[href^='#']").forEach((a) => links.set(a.hash.slice(1), a));
  const io = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        links.forEach((a) => a.removeAttribute("aria-current"));
        links.get(entry.target.id)?.setAttribute("aria-current", "true");
      }
    },
    { rootMargin: "-45% 0px -50% 0px" },
  );
  links.forEach((_, id) => {
    const section = document.getElementById(id);
    if (section) io.observe(section);
  });
}

function reveal() {
  if (reduced) return;
  const io = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        entry.target.classList.add("in");
        io.unobserve(entry.target);
      }
    },
    { rootMargin: "0px 0px -8% 0px" },
  );
  document.querySelectorAll(".reveal").forEach((n) => io.observe(n));
  document.documentElement.classList.add("reveals");
}

document.querySelectorAll<HTMLCanvasElement>(".hero-field").forEach(ambient);

// The brain's code and data load only as its section comes near.
const explore = document.querySelector("[data-explore]");
if (explore) {
  const near = new IntersectionObserver(
    ([entry]) => {
      if (!entry.isIntersecting) return;
      near.disconnect();
      const demo = new URL("./demo.js", import.meta.url).href;
      void import(/* the second bundle, built beside this one */ demo);
    },
    { rootMargin: "800px 0px" },
  );
  near.observe(explore);
}
reveal();
nav();
copyButtons();
cinema();
film();
videos();
void downloads();
void stars();
