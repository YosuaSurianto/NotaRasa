"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { SUMBU_STOPS, SumbuGauge } from "./SumbuGauge";

// Exact scroll ranges synchronized 1:1 to our 144-frame One-Shot Blender EEVEE flight
const BEAT_WINDOWS = [
  { start: 0.0, end: 0.16, fadeIn: 0.0, fadeOut: 0.04 }, // 0: Hero Tugu Jogja Senja
  { start: 0.20, end: 0.39, fadeIn: 0.04, fadeOut: 0.04 }, // 1: Mengenal NotaRasa (Koridor Pasar)
  { start: 0.40, end: 0.55, fadeIn: 0.04, fadeOut: 0.04 }, // 2: Kenapa NotaRasa? (Masuk Pendopo)
  { start: 0.57, end: 0.73, fadeIn: 0.04, fadeOut: 0.04 }, // 3: Cara Kerja (Kotak Nasi Exploded)
  { start: 0.76, end: 0.91, fadeIn: 0.04, fadeOut: 0.04 }, // 4: Fitur Utama (3 Dokumen Fisik di Meja)
  { start: 0.92, end: 1.01, fadeIn: 0.04, fadeOut: 0.0 }, // 5: Penutup & Mulai Pakai
] as const;

const MOBILE_MEDIA_QUERY = "(max-width: 1023px)";
const DESKTOP_VIDEO_SRC = "/media/jogja-scrollytelling.mp4";
const MOBILE_VIDEO_SRC = "/media/jogja-scrollytelling-mobile.mp4";

const FEATURES = [
  {
    href: "/pesan",
    title: "Catat Pesanan & 3 Dokumen",
    summary: "Chat WA, foto, VN, dan nota menjadi Faktur DP, SPK Dapur 0 Rupiah, dan Daftar Belanja.",
  },
  {
    href: "/resep",
    title: "Resep & Pindai Catatan",
    summary: "Empat menu katering Jogja siap pakai, ditambah pindai foto buku resep otomatis.",
  },
  {
    href: "/belanja",
    title: "Rekap Belanja Gabungan",
    summary: "Gabungkan bahan dari beberapa pesanan di tanggal kirim yang sama plus centang stok rumah.",
  },
  {
    href: "/harga-pasar",
    title: "Simulasi Harga Pasar Jogja",
    summary: "Acuan Pasar Beringharjo dan Prawirotaman, dengan uji lonjakan harga +10% sampai +25%.",
  },
] as const;

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function beatOpacity(p: number, idx: number): number {
  const b = BEAT_WINDOWS[idx];
  if (p < b.start || p > b.end) return 0;
  const inAlpha = b.fadeIn > 0 ? clamp01((p - b.start) / b.fadeIn) : 1;
  const outAlpha = b.fadeOut > 0 ? clamp01((b.end - p) / b.fadeOut) : 1;
  return Math.min(inAlpha, outAlpha);
}

const SHADOW_DISPLAY =
  "[text-shadow:0_2px_26px_rgba(12,7,5,0.98),0_1px_4px_rgba(12,7,5,1)]";
const SHADOW_BODY =
  "[text-shadow:0_2px_18px_rgba(12,7,5,0.98),0_1px_3px_rgba(12,7,5,1)]";

/**
 * Editorial Dual-Orientation 3D Scrollytelling Landing Page:
 * - Zero side-stripe dark cards, zero ALL-CAPS eyebrows, zero CSS gradients, zero backdrop blur.
 * - Every beat carries a distinct spatial composition tailored to its 3D camera moment:
 *   1. Hero: Cinematic left title spread
 *   2. Mengenal NotaRasa: Open editorial statement + 3-column typographic strip
 *   3. Kenapa NotaRasa?: Asymmetric contrast manifesto (no boxes, no numbers)
 *   4. Cara Kerja: Single tactile warm-paper work slip (#F5EFE6 ink-on-paper) beside Exploded Box
 *   5. Fitur Utama: Open magazine table-of-contents interactive index
 *   6. Penutup: Quiet cinematic closing frame + single-line colophon
 */
export function LandingExperience() {
  const runwayRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const progressBarRef = useRef<HTMLDivElement>(null);
  const mobileReadoutRef = useRef<HTMLSpanElement>(null);

  const [activeStop, setActiveStop] = useState(0);
  const [videoReady, setVideoReady] = useState(false);

  const handleJumpToProgress = useCallback((targetProgress: number) => {
    const runway = runwayRef.current;
    if (!runway) return;
    const scrollable = Math.max(1, runway.offsetHeight - window.innerHeight);
    window.scrollTo({
      top: Math.round(clamp01(targetProgress) * scrollable),
      behavior: "smooth",
    });
  }, []);

  useEffect(() => {
    const runway = runwayRef.current;
    const video = videoRef.current;
    if (!runway || !video) return;

    const prefersReduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const mobileMq = window.matchMedia(MOBILE_MEDIA_QUERY);
    const beatEls = Array.from(runway.querySelectorAll<HTMLElement>("[data-beat]"));
    let targetProgress = 0;
    let smoothProgress = 0;
    let lastSeekTime = -1;
    let rafId: number | null = null;
    let lastStopIdx = 0;
    let activeSrc = "";

    const readScrollProgress = () => {
      const rect = runway.getBoundingClientRect();
      const scrollable = Math.max(1, runway.offsetHeight - window.innerHeight);
      return clamp01(-rect.top / scrollable);
    };

    const applyVisuals = (p: number) => {
      // 1. Seek all-I-frame Blender video cleanly (idle = 0% CPU/GPU)
      if (video.readyState >= 1 && Number.isFinite(video.duration) && video.duration > 0) {
        const t = Math.min(video.duration - 0.02, Math.max(0, p * video.duration));
        if (Math.abs(t - lastSeekTime) > 0.006) {
          try {
            video.currentTime = t;
            lastSeekTime = t;
          } catch {
            // Ignore seek race before buffer ready
          }
        }
      }

      // 2. Drive desktop 2px progress hairline + mobile bottom dock km readout
      if (progressBarRef.current) {
        progressBarRef.current.style.transform = `scaleX(${p.toFixed(4)})`;
      }
      if (mobileReadoutRef.current) {
        mobileReadoutRef.current.textContent = `${(p * 3.0).toFixed(1)} km`;
      }

      // 3. Drive 6 editorial compositions smoothly via GPU opacity + transform
      let dominantIdx = lastStopIdx;
      let maxAlpha = -1;
      for (let i = 0; i < BEAT_WINDOWS.length; i++) {
        const el = beatEls[i];
        const alpha = beatOpacity(p, i);
        if (alpha > maxAlpha) {
          maxAlpha = alpha;
          dominantIdx = i;
        }
        if (el) {
          el.style.opacity = alpha.toFixed(3);
          const lift = (1 - alpha) * 14;
          el.style.transform = `translate3d(0, ${lift.toFixed(1)}px, 0)`;
          el.style.pointerEvents = alpha > 0.45 ? "auto" : "none";
          el.style.visibility = alpha > 0.01 ? "visible" : "hidden";
        }
      }

      if (dominantIdx !== lastStopIdx) {
        lastStopIdx = dominantIdx;
        setActiveStop(dominantIdx);
      }
    };

    const tick = () => {
      rafId = null;
      if (prefersReduced) {
        smoothProgress = targetProgress;
        applyVisuals(smoothProgress);
        return;
      }
      const diff = targetProgress - smoothProgress;
      if (Math.abs(diff) < 0.0005) {
        smoothProgress = targetProgress;
        applyVisuals(smoothProgress);
        return;
      }
      smoothProgress += diff * 0.16;
      applyVisuals(smoothProgress);
      rafId = requestAnimationFrame(tick);
    };

    const scheduleTick = () => {
      targetProgress = readScrollProgress();
      if (rafId === null) {
        rafId = requestAnimationFrame(tick);
      }
    };

    const syncVideoSource = () => {
      const desiredSrc = mobileMq.matches ? MOBILE_VIDEO_SRC : DESKTOP_VIDEO_SRC;
      if (activeSrc === desiredSrc) return;
      activeSrc = desiredSrc;
      lastSeekTime = -1;
      video.src = desiredSrc;
      video.load();
    };

    const handleLoadedData = () => {
      setVideoReady(true);
      lastSeekTime = -1;
      applyVisuals(smoothProgress);
      scheduleTick();
    };

    const unlockVideo = () => {
      if (video.readyState < 1) {
        video.load();
      }
    };

    syncVideoSource();
    targetProgress = readScrollProgress();
    smoothProgress = targetProgress;
    applyVisuals(smoothProgress);

    video.addEventListener("loadeddata", handleLoadedData);
    video.addEventListener("loadedmetadata", handleLoadedData);
    mobileMq.addEventListener("change", syncVideoSource);
    window.addEventListener("scroll", scheduleTick, { passive: true });
    window.addEventListener("resize", scheduleTick, { passive: true });
    window.addEventListener("touchstart", unlockVideo, { passive: true, once: true });

    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      video.removeEventListener("loadeddata", handleLoadedData);
      video.removeEventListener("loadedmetadata", handleLoadedData);
      mobileMq.removeEventListener("change", syncVideoSource);
      window.removeEventListener("scroll", scheduleTick);
      window.removeEventListener("resize", scheduleTick);
      window.removeEventListener("touchstart", unlockVideo);
    };
  }, []);

  return (
    <div className="relative w-full bg-[#140E0B] text-[#FFFDF9]">
      {/* Top Wordmark + Desktop Hairline & CTA + Mobile Bottom Dock */}
      <SumbuGauge
        activeStop={activeStop}
        progressBarRef={progressBarRef}
        mobileReadoutRef={mobileReadoutRef}
        onSelectStop={handleJumpToProgress}
      />

      {/* Continuous 6-Act Scrollytelling Runway */}
      <div ref={runwayRef} className="relative h-[640svh] lg:h-[680svh] w-full">
        {/* Sticky 100svh Full-Bleed 3D Stage (9:16 mobile / 16:9 desktop) */}
        <div className="sticky top-0 h-[100svh] w-full overflow-hidden bg-[#140E0B]">
          {/* Dual-Orientation Instant Poster Fallback */}
          <Image
            src="/media/jogja-scrollytelling-mobile-poster.jpg"
            alt=""
            fill
            priority
            sizes="100vw"
            className="object-cover object-center lg:hidden"
          />
          <Image
            src="/media/jogja-scrollytelling-poster.jpg"
            alt=""
            fill
            priority
            sizes="100vw"
            className="hidden object-cover object-center lg:block"
          />

          {/* Single All-I-Frame Blender EEVEE Video */}
          <video
            ref={videoRef}
            muted
            playsInline
            preload="auto"
            tabIndex={-1}
            disablePictureInPicture
            className={[
              "absolute inset-0 h-full w-full object-cover object-center transition-opacity duration-300 will-change-transform",
              videoReady ? "opacity-100" : "opacity-0",
            ].join(" ")}
          />

          {/* Uniform flat cinema veil for typography legibility (no CSS gradients, no blur) */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-[#120B08]/26 lg:bg-[#120B08]/20"
          />

          {/* ==============================================================
              SIX DISTINCT EDITORIAL COMPOSITIONS
              Mobile (<1024px): Anchored in calm lower half over wet asphalt / teak wood.
              Desktop (>=1024px): Open asymmetric framing with right side clear for 3D stage.
             ============================================================== */}
          <main className="relative z-10 mx-auto h-full w-full max-w-[82rem] px-4 sm:px-8 lg:px-10">
            {/* ============================================================
                ACT 01: HERO - CINEMATIC TITLE SPREAD (NO EYEBROW, NO BOX)
               ============================================================ */}
            <section
              data-beat="0"
              aria-labelledby="hero-title"
              className="absolute inset-x-4 bottom-[68px] top-14 flex flex-col justify-end sm:inset-x-8 sm:bottom-[76px] lg:inset-x-10 lg:bottom-16 lg:top-24 lg:justify-center"
            >
              <div className="max-w-[34rem]">
                <h1
                  id="hero-title"
                  className={`font-display text-[clamp(2.45rem,10vw,6rem)] font-black leading-[0.94] tracking-[-0.035em] text-[#FFFDF9] ${SHADOW_DISPLAY}`}
                >
                  NotaRasa.
                </h1>

                <p
                  className={`mt-2.5 max-w-[38ch] text-[13px] leading-snug text-[#F5EFE6] min-[375px]:text-[15px] sm:mt-4 sm:text-base sm:leading-relaxed lg:text-[19px] lg:leading-[1.55] ${SHADOW_BODY}`}
                >
                  Chat WA revisi berkali-kali, modal tetap aman. Tempel pesan pelanggan,
                  hitung HPP pakai acuan pasar Jogja, lalu terbitkan tiga dokumen sekali
                  klik.
                </p>

                <div className="mt-4 flex flex-wrap items-center gap-4 sm:mt-6 sm:gap-6 lg:mt-8">
                  <Link
                    href="/pesan"
                    className="group inline-flex min-h-[44px] items-center gap-2.5 bg-[#FFFDF9] px-5 text-xs font-bold text-[#1C120E] whitespace-nowrap transition-colors duration-200 hover:bg-[#F5B84C] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#F5B84C] active:scale-[0.98] sm:min-h-[48px] sm:px-6 sm:text-sm"
                  >
                    <span aria-hidden="true" className="h-2 w-2 shrink-0 bg-accent" />
                    <span>Mulai catat pesanan</span>
                  </Link>

                  <button
                    type="button"
                    onClick={() => handleJumpToProgress(SUMBU_STOPS[1].progress)}
                    className={`group inline-flex min-h-[44px] items-center text-xs font-semibold text-[#FFFDF9] whitespace-nowrap transition-colors hover:text-[#F5B84C] sm:text-sm cursor-pointer ${SHADOW_BODY}`}
                  >
                    <span className="border-b border-[#FFFDF9]/65 pb-0.5 transition-colors group-hover:border-[#F5B84C]">
                      Pelajari alurnya
                    </span>
                  </button>
                </div>

                <dl
                  className={`mt-4 grid max-w-md grid-cols-3 gap-3 border-t border-[#FFFDF9]/28 pt-3 text-left sm:mt-6 sm:gap-5 sm:pt-4 lg:mt-9 ${SHADOW_BODY}`}
                >
                  <div>
                    <dt className="text-[11px] text-[#E2D6C8] sm:text-xs">Akses</dt>
                    <dd className="mt-0.5 text-xs font-bold text-[#FFFDF9] sm:text-sm">
                      Tanpa login
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-[#E2D6C8] sm:text-xs">Acuan</dt>
                    <dd className="mt-0.5 text-xs font-bold text-[#FFFDF9] sm:text-sm">
                      Pasar Jogja
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-[#E2D6C8] sm:text-xs">Simpan</dt>
                    <dd className="mt-0.5 text-xs font-bold text-[#FFFDF9] sm:text-sm">
                      Lokal di HP
                    </dd>
                  </div>
                </dl>
              </div>
            </section>

            {/* ============================================================
                ACT 02: MENGENAL NOTARASA - OPEN EDITORIAL STATEMENT + 3-COL STRIP
               ============================================================ */}
            <section
              data-beat="1"
              aria-labelledby="tentang-title"
              style={{ opacity: 0, visibility: "hidden", pointerEvents: "none" }}
              className="absolute inset-x-4 bottom-[68px] top-14 flex flex-col justify-end sm:inset-x-8 sm:bottom-[76px] lg:inset-x-10 lg:bottom-14 lg:top-24 lg:justify-end"
            >
              <div className="max-w-[46rem]">
                <h2
                  id="tentang-title"
                  className={`max-w-[20ch] font-display text-[1.45rem] font-extrabold leading-[1.06] tracking-[-0.025em] text-[#FFFDF9] [@media(max-height:700px)]:text-[1.18rem] min-[375px]:text-[1.65rem] sm:text-3xl lg:text-[2.65rem] ${SHADOW_DISPLAY}`}
                >
                  Asisten administrasi katering rumahan, dari chat WhatsApp sampai ke pasar.
                </h2>

                <p
                  className={`mt-2 hidden max-w-[54ch] text-xs leading-relaxed text-[#F5EFE6] [@media(min-height:720px)]:block sm:mt-3 sm:text-sm lg:block lg:text-base ${SHADOW_BODY}`}
                >
                  NotaRasa membereskan pesanan kustom yang penuh revisi campur bahasa
                  Jawa, tanpa lagi menebak modal di kepala atau salah catat di kertas.
                </p>

                <ol
                  className={`mt-2.5 grid grid-cols-1 divide-y divide-[#FFFDF9]/22 border-t border-[#FFFDF9]/35 sm:mt-5 lg:grid-cols-3 lg:gap-7 lg:divide-y-0 lg:pt-4 ${SHADOW_BODY}`}
                >
                  <li className="py-1.5 [@media(min-height:740px)]:py-2 lg:py-0">
                    <p className="font-display text-xs font-bold text-[#FFFDF9] sm:text-sm">
                      <span className="nr-tabular mr-1.5 font-mono text-[#F5B84C]">1.</span>
                      Tempel chat, foto, atau VN
                    </p>
                    <p className="mt-0.5 text-[11px] leading-snug text-[#ECE2D6] sm:text-xs sm:leading-relaxed">
                      AI membaca revisi terakhir (&quot;seket&quot;, &quot;sidane&quot;,
                      &quot;dus sing apik&quot;) beserta kutipan aslinya.
                    </p>
                  </li>
                  <li className="py-1.5 [@media(min-height:740px)]:py-2 lg:py-0">
                    <p className="font-display text-xs font-bold text-[#FFFDF9] sm:text-sm">
                      <span className="nr-tabular mr-1.5 font-mono text-[#F5B84C]">2.</span>
                      Hitung modal pasar Jogja
                    </p>
                    <p className="mt-0.5 text-[11px] leading-snug text-[#ECE2D6] sm:text-xs sm:leading-relaxed">
                      Acuan resmi Pasar Beringharjo &amp; Prawirotaman (2 Des 2026) atau
                      timpa pakai foto nota belanja.
                    </p>
                  </li>
                  <li className="py-1.5 [@media(min-height:740px)]:py-2 lg:py-0">
                    <p className="font-display text-xs font-bold text-[#FFFDF9] sm:text-sm">
                      <span className="nr-tabular mr-1.5 font-mono text-[#F5B84C]">3.</span>
                      Terbitkan tiga dokumen
                    </p>
                    <p className="mt-0.5 text-[11px] leading-snug text-[#ECE2D6] sm:text-xs sm:leading-relaxed">
                      Faktur DP, SPK Dapur tanpa harga, dan Daftar Belanja per lapak
                      langsung sinkron.
                    </p>
                  </li>
                </ol>

                <div className="mt-1 sm:mt-3 lg:mt-4">
                  <Link
                    href="/harga-pasar"
                    className={`group inline-flex min-h-[44px] items-center text-xs font-semibold text-[#F5B84C] whitespace-nowrap transition-colors hover:text-[#FFFDF9] sm:text-sm ${SHADOW_BODY}`}
                  >
                    <span className="border-b border-[#F5B84C]/70 pb-0.5 transition-colors group-hover:border-[#FFFDF9]">
                      Lihat acuan harga pasar Jogja
                    </span>
                  </Link>
                </div>
              </div>
            </section>

            {/* ============================================================
                ACT 03: KENAPA NOTARASA? - OPEN ASYMMETRIC CONTRAST MANIFESTO
               ============================================================ */}
            <section
              data-beat="2"
              aria-labelledby="kenapa-title"
              style={{ opacity: 0, visibility: "hidden", pointerEvents: "none" }}
              className="absolute inset-x-4 bottom-[68px] top-14 flex flex-col justify-end sm:inset-x-8 sm:bottom-[76px] lg:inset-x-10 lg:bottom-16 lg:top-24 lg:justify-center"
            >
              <div className="max-w-[35rem]">
                <h2
                  id="kenapa-title"
                  className={`font-display text-[1.45rem] font-extrabold leading-[1.06] tracking-[-0.025em] text-[#FFFDF9] min-[375px]:text-[1.7rem] sm:text-3xl lg:text-[2.75rem] ${SHADOW_DISPLAY}`}
                >
                  Kenapa tidak cukup dicatat di chat atau ditanya ke chatbot biasa?
                </h2>

                <ul
                  className={`mt-3 space-y-2.5 border-t border-[#FFFDF9]/30 pt-3 sm:mt-5 sm:space-y-4 sm:pt-5 lg:mt-7 ${SHADOW_BODY}`}
                >
                  <li>
                    <p className="text-[12px] leading-snug text-[#F5EFE6] min-[375px]:text-[13px] sm:text-sm sm:leading-relaxed lg:text-base">
                      <strong className="font-bold text-[#F5B84C]">
                        Paham revisi bahasa Jawa.
                      </strong>{" "}
                      Menangkap perubahan beruntun (&quot;seket&quot;, &quot;sidane&quot;,
                      &quot;dus sing apik&quot;) langsung dari obrolan tanpa salin ulang
                      manual.
                    </p>
                  </li>
                  <li>
                    <p className="text-[12px] leading-snug text-[#F5EFE6] min-[375px]:text-[13px] sm:text-sm sm:leading-relaxed lg:text-base">
                      <strong className="font-bold text-[#F5B84C]">
                        Modal terjaga dari salah hitung.
                      </strong>{" "}
                      Chatbot AI biasa rawan keliru menjumlahkan uang; NotaRasa menghitung
                      HPP dan margin murni lewat kode berbasis Pasar Beringharjo dan
                      Prawirotaman.
                    </p>
                  </li>
                  <li>
                    <p className="text-[12px] leading-snug text-[#F5EFE6] min-[375px]:text-[13px] sm:text-sm sm:leading-relaxed lg:text-base">
                      <strong className="font-bold text-[#F5B84C]">
                        Siap dipakai di HP, tanpa akun.
                      </strong>{" "}
                      Tidak perlu login atau langganan. Data tersimpan lokal di perangkat
                      dan tiga dokumen kerja langsung sinkron.
                    </p>
                  </li>
                </ul>
              </div>
            </section>

            {/* ============================================================
                ACT 04: CARA KERJA - SIGNATURE TACTILE PAPER WORK SLIP
                The single light warm-paper surface in the entire experience!
               ============================================================ */}
            <section
              data-beat="3"
              aria-labelledby="cara-title"
              style={{ opacity: 0, visibility: "hidden", pointerEvents: "none" }}
              className="absolute inset-x-4 bottom-[68px] top-14 flex flex-col justify-end sm:inset-x-8 sm:bottom-[76px] lg:inset-x-10 lg:bottom-16 lg:top-24 lg:justify-center"
            >
              <div className="max-w-[27.5rem] border border-[#2B1E17]/15 bg-[#F5EFE6] px-4 py-3.5 text-[#1E1410] [@media(max-height:750px)]:px-3.5 [@media(max-height:750px)]:py-2.5 sm:px-6 sm:py-5 lg:px-7 lg:py-6">
                <div className="flex items-center justify-between gap-2 border-b border-dashed border-[#2B1E17]/28 pb-1.5 font-mono text-[10px] text-[#6B5447] sm:pb-2 sm:text-[11px]">
                  <span>Cara kerja mesin</span>
                  <span className="nr-tabular">3 lapis pengaman</span>
                </div>

                <h2
                  id="cara-title"
                  className="mt-2 font-display text-[1.15rem] font-extrabold leading-[1.08] tracking-[-0.02em] text-[#1E1410] [@media(max-height:750px)]:mt-1.5 [@media(max-height:750px)]:text-[1.05rem] min-[375px]:text-[1.3rem] sm:mt-3.5 sm:text-2xl lg:text-[1.75rem]"
                >
                  AI membaca revisi. Kode yang menghitung uangnya.
                </h2>

                <dl className="mt-2 divide-y divide-dashed divide-[#2B1E17]/22 border-t border-dashed border-[#2B1E17]/28 [@media(max-height:750px)]:mt-1.5 sm:mt-4">
                  <div className="py-1.5 [@media(min-height:760px)]:py-2 sm:py-2.5">
                    <dt className="font-display text-xs font-bold text-[#9A3412] sm:text-sm">
                      Ekstraksi berkutipan
                    </dt>
                    <dd className="mt-0.5 text-[11px] leading-snug text-[#3D2E25] sm:text-xs sm:leading-relaxed">
                      AI mengekstrak pesan terakhir dari chat WA, screenshot, atau VN dan
                      menyertakan potongan kutipan aslinya.
                    </dd>
                  </div>
                  <div className="py-1.5 [@media(min-height:760px)]:py-2 sm:py-2.5">
                    <dt className="font-display text-xs font-bold text-[#9A3412] sm:text-sm">
                      Hitungan deterministik di kode
                    </dt>
                    <dd className="mt-0.5 text-[11px] leading-snug text-[#3D2E25] sm:text-xs sm:leading-relaxed">
                      Konversi gram/kg, HPP 3 lapis (portal resmi, nota, estimasi), dan
                      margin dihitung pasti tanpa tebakan AI.
                    </dd>
                  </div>
                  <div className="py-1.5 [@media(min-height:760px)]:py-2 sm:py-2.5">
                    <dt className="font-display text-xs font-bold text-[#9A3412] sm:text-sm">
                      Persetujuan pemilik &amp; fallback aman
                    </dt>
                    <dd className="mt-0.5 text-[11px] leading-snug text-[#3D2E25] sm:text-xs sm:leading-relaxed">
                      Item estimasi ditandai kuning untuk dicentang dulu, dan jika AI
                      sibuk form manual terbuka tanpa error.
                    </dd>
                  </div>
                </dl>

                <p className="mt-1.5 border-t border-dashed border-[#2B1E17]/28 pt-2 font-mono text-[10px] text-[#6B5447] [@media(max-height:750px)]:hidden sm:text-[11px] lg:block">
                  Dokumen tidak terbit sebelum pemilik menyetujui setiap angka.
                </p>
              </div>
            </section>

            {/* ============================================================
                ACT 05: FITUR UTAMA - OPEN MAGAZINE TABLE-OF-CONTENTS INDEX
               ============================================================ */}
            <section
              data-beat="4"
              aria-labelledby="fitur-title"
              style={{ opacity: 0, visibility: "hidden", pointerEvents: "none" }}
              className="absolute inset-x-4 bottom-[68px] top-14 flex flex-col justify-end sm:inset-x-8 sm:bottom-[76px] lg:inset-x-10 lg:bottom-16 lg:top-24 lg:justify-center"
            >
              <div className="max-w-[30rem] lg:border lg:border-[#FFFDF9]/12 lg:bg-[#140E0B] lg:px-7 lg:py-6">
                <h2
                  id="fitur-title"
                  className={`font-display text-[1.45rem] font-extrabold leading-[1.06] tracking-[-0.025em] text-[#FFFDF9] [@media(max-height:700px)]:text-[1.15rem] min-[375px]:text-[1.6rem] sm:text-3xl lg:text-[2.1rem] lg:[text-shadow:none] ${SHADOW_DISPLAY}`}
                >
                  Empat alat kerja dalam satu ruang.
                </h2>

                <ul
                  className={`mt-2 divide-y divide-[#FFFDF9]/22 border-y border-[#FFFDF9]/28 sm:mt-4 lg:[text-shadow:none] ${SHADOW_BODY}`}
                >
                  {FEATURES.map((item) => (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        className="group flex min-h-[44px] flex-col justify-center py-1.5 transition-colors [@media(min-height:740px)]:py-2 sm:py-2.5"
                      >
                        <span className="font-display text-[13px] font-bold text-[#FFFDF9] transition-colors group-hover:text-[#F5B84C] sm:text-[15px] lg:text-base">
                          {item.title}
                        </span>
                        <span className="mt-0.5 text-[11px] leading-snug text-[#E6DBD0] [@media(max-height:700px)]:line-clamp-1 sm:text-xs sm:leading-relaxed">
                          {item.summary}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            </section>

            {/* ============================================================
                ACT 06: PENUTUP - QUIET CINEMATIC CLOSING FRAME (NO DUP LINKS)
               ============================================================ */}
            <section
              data-beat="5"
              aria-labelledby="mulai-title"
              style={{ opacity: 0, visibility: "hidden", pointerEvents: "none" }}
              className="absolute inset-x-4 bottom-[68px] top-14 flex flex-col justify-end sm:inset-x-8 sm:bottom-[76px] lg:inset-x-10 lg:bottom-16 lg:top-24 lg:justify-center"
            >
              <div className="max-w-[33rem]">
                <h2
                  id="mulai-title"
                  className={`font-display text-[1.75rem] font-black leading-[1.02] tracking-[-0.03em] text-[#FFFDF9] min-[375px]:text-[2.1rem] sm:text-4xl lg:text-[3.25rem] ${SHADOW_DISPLAY}`}
                >
                  Rapikan pesanan katering Anda hari ini.
                </h2>

                <p
                  className={`mt-2.5 max-w-[40ch] text-xs leading-snug text-[#F5EFE6] min-[375px]:text-sm sm:mt-4 sm:text-base sm:leading-relaxed ${SHADOW_BODY}`}
                >
                  Langsung coba dua contoh chat katering Jogja atau tempel pesan
                  pelanggan Anda sendiri. Tanpa login, ringan di HP.
                </p>

                <div className="mt-4 flex flex-wrap items-center gap-4 sm:mt-6 sm:gap-6 lg:mt-8">
                  <Link
                    href="/pesan"
                    className="group inline-flex min-h-[44px] items-center gap-2.5 bg-[#FFFDF9] px-5 text-xs font-bold text-[#1C120E] whitespace-nowrap transition-colors duration-200 hover:bg-[#F5B84C] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#F5B84C] active:scale-[0.98] sm:min-h-[48px] sm:px-6 sm:text-sm"
                  >
                    <span aria-hidden="true" className="h-2 w-2 shrink-0 bg-accent" />
                    <span>Buka Ruang Kerja NotaRasa</span>
                  </Link>

                  <button
                    type="button"
                    onClick={() => handleJumpToProgress(0)}
                    className={`group inline-flex min-h-[44px] items-center text-xs font-semibold text-[#E2D6C8] whitespace-nowrap transition-colors hover:text-[#FFFDF9] sm:text-sm cursor-pointer ${SHADOW_BODY}`}
                  >
                    <span className="border-b border-[#E2D6C8]/55 pb-0.5 transition-colors group-hover:border-[#FFFDF9]">
                      Kembali ke Tugu
                    </span>
                  </button>
                </div>

                <footer
                  className={`mt-5 border-t border-[#FFFDF9]/25 pt-3 text-[11px] text-[#D9CBB9] sm:mt-8 sm:pt-4 sm:text-xs ${SHADOW_BODY}`}
                >
                  NotaRasa, dibangun oleh Tim Astrabara untuk Jogja AI Innovation Sprint
                  2026.
                </footer>
              </div>
            </section>
          </main>
        </div>
      </div>
    </div>
  );
}
