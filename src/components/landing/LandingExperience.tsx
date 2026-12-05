"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUpRight } from "lucide-react";
import { SUMBU_STOPS, SumbuGauge } from "./SumbuGauge";

// Exact scroll ranges synchronized 1:1 to our 144-frame One-Shot Blender EEVEE flight
const BEAT_WINDOWS = [
  { start: 0.0, end: 0.17, fadeIn: 0.0, fadeOut: 0.05 }, // 0: Hero Tugu Jogja Senja
  { start: 0.19, end: 0.42, fadeIn: 0.05, fadeOut: 0.05 }, // 1: Koridor Pasar Jogja
  { start: 0.46, end: 0.72, fadeIn: 0.05, fadeOut: 0.05 }, // 2: Kotak Nasi Exploded & HPP
  { start: 0.75, end: 0.91, fadeIn: 0.04, fadeOut: 0.04 }, // 3: 3 Dokumen Fisik di Meja
  { start: 0.92, end: 1.01, fadeIn: 0.04, fadeOut: 0.0 }, // 4: Penutup & CTA
] as const;

const MOBILE_MEDIA_QUERY = "(max-width: 1023px)";
const DESKTOP_VIDEO_SRC = "/media/jogja-scrollytelling.mp4";
const MOBILE_VIDEO_SRC = "/media/jogja-scrollytelling-mobile.mp4";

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

/**
 * Opsi 1 - Dual-Orientation Full-Bleed One-Shot Blender EEVEE Scroll-Scrub Scrollytelling:
 * - Mobile & Portrait Tablet (< 1024px): Native 9:16 portrait Blender EEVEE flight
 *   (jogja-scrollytelling-mobile.mp4) filling 100svh full-bleed edge-to-edge. All 3D
 *   subjects sit cleanly in the upper half while editorial copy anchors in the calm lower half.
 * - Desktop (>= 1024px): Native 16:9 landscape Blender EEVEE flight (jogja-scrollytelling.mp4)
 *   filling 100svh full-bleed with left editorial column and right Sumbu Filosofi distance rail.
 */
export function LandingExperience() {
  const runwayRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const markerRef = useRef<HTMLDivElement>(null);
  const readoutRef = useRef<HTMLSpanElement>(null);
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

      // 2. Drive Sumbu Filosofi Distance Rail directly via DOM refs
      const kmText = `${(p * 3.0).toFixed(1)} km`;
      if (markerRef.current) {
        markerRef.current.style.top = `${p * 100}%`;
      }
      if (readoutRef.current) {
        readoutRef.current.textContent = kmText;
      }
      if (mobileReadoutRef.current) {
        mobileReadoutRef.current.textContent = kmText;
      }

      // 3. Drive 5 editorial story overlays smoothly via GPU opacity + transform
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
    <div className="relative w-full bg-[#16100E] text-[#FFFDF9]">
      {/* Fixed Wordmark + Sumbu Filosofi Distance Rail + Mobile Dock */}
      <SumbuGauge
        activeStop={activeStop}
        markerRef={markerRef}
        readoutRef={readoutRef}
        mobileReadoutRef={mobileReadoutRef}
        onSelectStop={handleJumpToProgress}
      />

      {/* Continuous Scrollytelling Runway */}
      <div ref={runwayRef} className="relative h-[540svh] lg:h-[580svh] w-full">
        {/* Sticky 100svh Full-Bleed Cinema Stage on EVERY viewport (9:16 mobile / 16:9 desktop) */}
        <div className="sticky top-0 h-[100svh] w-full overflow-hidden bg-[#16100E]">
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

          {/* Single All-I-Frame Blender EEVEE Video (loads mobile 9:16 or desktop 16:9 cleanly) */}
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

          {/* Subtle uniform flat contrast tint (no gradients, no blur) */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-[#120C0A]/14"
          />

          {/* ==============================================================
              EDITORIAL CONTENT LAYER
              Mobile (<1024px): Anchored in calm lower half over wet asphalt / dark teak wood!
              Desktop (>=1024px): Vertically centered on left column beside Tugu / Pasar / Box / Docs!
             ============================================================== */}
          <main className="relative z-10 mx-auto h-full w-full max-w-6xl px-4 sm:px-7 lg:px-8 lg:pr-56">
            {/* ACT 01: HERO - TUGU PAL PUTIH SENJA */}
            <section
              data-beat="0"
              aria-labelledby="hero-title"
              className="absolute inset-x-4 bottom-[68px] top-14 flex flex-col justify-end sm:inset-x-7 sm:bottom-[74px] lg:inset-x-8 lg:bottom-16 lg:top-20 lg:right-56 lg:justify-center"
            >
              <div className="max-w-[33rem]">
                <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#F5B84C] [text-shadow:0_1px_12px_rgba(14,9,7,0.98)] min-[375px]:text-xs">
                  Yogyakarta / Asisten Katering Rumahan
                </p>

                <h1
                  id="hero-title"
                  className="mt-1 font-display text-[clamp(2.2rem,9vw,5.1rem)] font-black leading-[0.96] tracking-[-0.03em] text-[#FFFDF9] [text-shadow:0_2px_28px_rgba(14,9,7,0.98)] sm:mt-2"
                >
                  NotaRasa.
                </h1>

                <p className="mt-2 max-w-[40ch] text-[13px] leading-snug text-[#F5EFE6] [text-shadow:0_1px_16px_rgba(14,9,7,0.98)] min-[375px]:text-sm sm:mt-3 sm:text-base sm:leading-relaxed lg:text-lg">
                  Chat WA revisi berkali-kali, modal tetap aman. Tempel pesan pelanggan,
                  hitung HPP pakai acuan pasar Jogja, lalu terbitkan tiga dokumen sekali
                  klik.
                </p>

                <div className="mt-3 flex flex-wrap items-center gap-3.5 sm:mt-5 sm:gap-5 lg:mt-7">
                  <Link
                    href="/pesan"
                    className="inline-flex min-h-[44px] items-center gap-2 border border-[#F5B84C]/55 bg-accent px-4 text-xs font-semibold text-accent-ink whitespace-nowrap transition-colors hover:bg-[var(--color-accent-hover)] active:scale-[0.98] sm:min-h-[48px] sm:px-5 sm:text-sm"
                  >
                    <span>Mulai catat pesanan</span>
                    <ArrowUpRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                  </Link>

                  <button
                    type="button"
                    onClick={() => handleJumpToProgress(SUMBU_STOPS[1].progress)}
                    className="group inline-flex min-h-[44px] items-center text-xs font-semibold text-[#FFFDF9] whitespace-nowrap hover:text-[#F5B84C] sm:text-sm [text-shadow:0_1px_12px_rgba(14,9,7,0.98)] cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-1.5 border-b border-[#F5EFE6]/75 pb-0.5 group-hover:border-[#F5B84C]">
                      <span>Telusuri sumbu</span>
                      <ArrowDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    </span>
                  </button>
                </div>

                <dl className="mt-3 grid max-w-md grid-cols-3 gap-2.5 border-t border-[#F5EFE6]/30 pt-2.5 text-left [text-shadow:0_1px_12px_rgba(14,9,7,0.98)] sm:mt-5 sm:gap-4 sm:pt-4 lg:mt-8">
                  <div>
                    <dt className="font-mono text-[10px] uppercase tracking-wider text-[#E2D6C8] sm:text-[11px]">
                      Akses
                    </dt>
                    <dd className="mt-0.5 text-xs font-bold text-[#FFFDF9] sm:text-sm">
                      Tanpa Login
                    </dd>
                  </div>
                  <div>
                    <dt className="font-mono text-[10px] uppercase tracking-wider text-[#E2D6C8] sm:text-[11px]">
                      Acuan
                    </dt>
                    <dd className="mt-0.5 text-xs font-bold text-[#FFFDF9] sm:text-sm">
                      Pasar Jogja
                    </dd>
                  </div>
                  <div>
                    <dt className="font-mono text-[10px] uppercase tracking-wider text-[#E2D6C8] sm:text-[11px]">
                      Simpan
                    </dt>
                    <dd className="mt-0.5 text-xs font-bold text-[#FFFDF9] sm:text-sm">
                      Lokal di HP
                    </dd>
                  </div>
                </dl>
              </div>
            </section>

            {/* ACT 02: KORIDOR PASAR JOGJA */}
            <section
              data-beat="1"
              aria-labelledby="pasar-title"
              style={{ opacity: 0, visibility: "hidden", pointerEvents: "none" }}
              className="absolute inset-x-4 bottom-[68px] top-14 flex flex-col justify-end sm:inset-x-7 sm:bottom-[74px] lg:inset-x-8 lg:bottom-16 lg:top-20 lg:right-56 lg:justify-center"
            >
              <div className="max-w-[29rem] border-l-2 border-[#F5B84C] bg-[#16100E]/86 px-3.5 py-3 sm:px-5 sm:py-5 lg:bg-[#16100E]/88 lg:px-7 lg:py-7">
                <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#F5B84C] min-[375px]:text-xs">
                  Pasar Beringharjo &amp; Prawirotaman
                </p>
                <h2
                  id="pasar-title"
                  className="mt-1 font-display text-lg font-bold leading-[1.08] tracking-tight text-[#FFFDF9] min-[375px]:text-xl sm:mt-2 sm:text-3xl lg:text-4xl"
                >
                  Harga bahan naik di pasar, margin dapur tetap terjaga.
                </h2>
                <p className="mt-1.5 hidden text-xs leading-relaxed text-[#E2D6C8] min-[390px]:block sm:mt-2.5 sm:text-sm lg:text-base">
                  Menyusuri koridor pasar Jogja, setiap bahan punya patokan harga harian
                  ditambah opsi menimpa langsung dengan nota belanja Anda.
                </p>

                <dl className="mt-2 divide-y divide-[#F5EFE6]/14 border-y border-[#F5EFE6]/24 text-xs sm:mt-4 sm:text-sm">
                  <div className="flex items-baseline justify-between py-1.5 sm:py-2.5">
                    <div>
                      <dt className="font-semibold text-[#FFFDF9]">Ayam Karkas</dt>
                      <dd className="text-[11px] text-[#C8B7A6]">Pasar Beringharjo</dd>
                    </div>
                    <dd className="nr-tabular font-mono font-bold text-[#FFFDF9]">Rp34.000/kg</dd>
                  </div>
                  <div className="flex items-baseline justify-between py-1.5 sm:py-2.5">
                    <div>
                      <dt className="font-semibold text-[#FFFDF9]">Cabai Rawit Merah</dt>
                      <dd className="text-[11px] text-[#C8B7A6]">Pasar Beringharjo</dd>
                    </div>
                    <dd className="nr-tabular font-mono font-bold text-[#F5B84C]">Rp65.000/kg</dd>
                  </div>
                  <div className="flex items-baseline justify-between py-1.5 sm:py-2.5">
                    <div>
                      <dt className="font-semibold text-[#FFFDF9]">Beras Cap C4 Medium</dt>
                      <dd className="text-[11px] text-[#C8B7A6]">Pasar Prawirotaman</dd>
                    </div>
                    <dd className="nr-tabular font-mono font-bold text-[#86EFAC]">Rp14.000/kg</dd>
                  </div>
                </dl>

                <div className="mt-1 sm:mt-2.5">
                  <Link
                    href="/harga-pasar"
                    className="group inline-flex min-h-[44px] items-center text-xs font-semibold text-[#F5B84C] whitespace-nowrap hover:text-[#FFFDF9] sm:text-sm"
                  >
                    <span className="inline-flex items-center gap-1.5 border-b border-[#F5B84C]/65 pb-0.5 group-hover:border-[#FFFDF9]">
                      <span>Uji simulasi lonjakan harga</span>
                      <ArrowUpRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                    </span>
                  </Link>
                </div>
              </div>
            </section>

            {/* ACT 03: PENDOPO DAPUR & KOTAK NASI EXPLODED VIEW */}
            <section
              data-beat="2"
              aria-labelledby="dapur-title"
              style={{ opacity: 0, visibility: "hidden", pointerEvents: "none" }}
              className="absolute inset-x-4 bottom-[68px] top-14 flex flex-col justify-end sm:inset-x-7 sm:bottom-[74px] lg:inset-x-8 lg:bottom-16 lg:top-20 lg:right-56 lg:justify-center"
            >
              <div className="max-w-[29rem] border-l-2 border-accent bg-[#16100E]/86 px-3.5 py-3 sm:px-5 sm:py-5 lg:bg-[#16100E]/88 lg:px-7 lg:py-7">
                <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#F5B84C] min-[375px]:text-xs">
                  AI Membaca, Kode Menghitung
                </p>
                <h2
                  id="dapur-title"
                  className="mt-1 font-display text-lg font-bold leading-[1.08] tracking-tight text-[#FFFDF9] min-[375px]:text-xl sm:mt-2 sm:text-3xl lg:text-4xl"
                >
                  Bedah modal tiap lapis kotak nasi tanpa halusinasi angka.
                </h2>
                <p className="mt-1.5 text-xs leading-snug text-[#E2D6C8] sm:mt-3 sm:text-sm sm:leading-relaxed lg:text-base">
                  Revisi 30 ke 60 lalu 50 box, ganti dus premium, dan tambah lalapan. AI
                  hanya mengekstrak fakta + kutipan WA, lalu kode deterministik mengunci
                  modalnya.
                </p>

                <div className="mt-2.5 grid grid-cols-2 border-y border-[#F5EFE6]/24 sm:mt-5">
                  <div className="border-r border-[#F5EFE6]/18 py-2 pr-2.5 sm:py-3.5 sm:pr-3">
                    <p className="font-mono text-[10px] uppercase tracking-wider text-[#86EFAC] sm:text-[11px]">
                      Sebelum Revisi
                    </p>
                    <p className="nr-tabular mt-0.5 font-mono text-base font-bold text-[#FFFDF9] min-[375px]:text-lg sm:mt-1 sm:text-xl">
                      Rp410.050
                    </p>
                    <p className="nr-tabular mt-0.5 text-[11px] font-medium text-[#86EFAC] sm:text-xs">
                      Margin 54,4% aman
                    </p>
                  </div>
                  <div className="py-2 pl-3 sm:py-3.5 sm:pl-4">
                    <p className="font-mono text-[10px] uppercase tracking-wider text-[#FCA5A5] sm:text-[11px]">
                      Sesudah Revisi
                    </p>
                    <p className="nr-tabular mt-0.5 font-mono text-base font-bold text-[#FFFDF9] min-[375px]:text-lg sm:mt-1 sm:text-xl">
                      Rp485.050
                    </p>
                    <p className="nr-tabular mt-0.5 text-[11px] font-medium text-[#FCA5A5] sm:text-xs">
                      Margin 46,1% turun
                    </p>
                  </div>
                </div>

                <p className="mt-2 text-[11px] leading-snug text-[#E2D6C8] sm:mt-4 sm:text-xs sm:leading-relaxed">
                  <strong className="font-bold text-[#F5B84C]">Gerbang Persetujuan:</strong>{" "}
                  saran jual{" "}
                  <span className="nr-tabular font-mono font-bold text-[#FFFDF9]">Rp19.500/box</span>,
                  dan semua item estimasi wajib dicentang pemilik sebelum dokumen terbit.
                </p>
              </div>
            </section>

            {/* ACT 04: TIGA DOKUMEN FISIK DI MEJA */}
            <section
              data-beat="3"
              aria-labelledby="dokumen-title"
              style={{ opacity: 0, visibility: "hidden", pointerEvents: "none" }}
              className="absolute inset-x-4 bottom-[68px] top-14 flex flex-col justify-end sm:inset-x-7 sm:bottom-[74px] lg:inset-x-8 lg:bottom-16 lg:top-20 lg:right-56 lg:justify-center"
            >
              <div className="max-w-[28rem] border-l-2 border-[#86EFAC] bg-[#16100E]/86 px-3.5 py-3 sm:px-5 sm:py-5 lg:bg-[#16100E]/88 lg:px-7 lg:py-7">
                <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#86EFAC] min-[375px]:text-xs">
                  Satu Sumber Angka / Tiga Dokumen
                </p>
                <h2
                  id="dokumen-title"
                  className="mt-1 font-display text-lg font-bold leading-[1.08] tracking-tight text-[#FFFDF9] min-[375px]:text-xl sm:mt-2 sm:text-3xl lg:text-4xl"
                >
                  Faktur DP, SPK Dapur, dan Daftar Belanja langsung sinkron.
                </h2>

                <ol className="mt-2 divide-y divide-[#F5EFE6]/16 border-t border-[#F5EFE6]/24 sm:mt-5">
                  <li className="py-1.5 sm:py-3">
                    <p className="font-display text-xs font-bold text-[#FFFDF9] sm:text-sm">
                      Faktur DP Pelanggan
                    </p>
                    <p className="mt-0.5 text-[11px] leading-snug text-[#D9CBB9] sm:text-xs sm:leading-relaxed">
                      DP 50%, siap salin WA atau ekspor PNG tajam tanpa membocorkan HPP.
                    </p>
                  </li>
                  <li className="py-1.5 sm:py-3">
                    <p className="font-display text-xs font-bold text-[#FFFDF9] sm:text-sm">
                      SPK Dapur (0 Rupiah)
                    </p>
                    <p className="mt-0.5 text-[11px] leading-snug text-[#D9CBB9] sm:text-xs sm:leading-relaxed">
                      Huruf besar + sorotan revisi dan jam antar, bebas angka harga.
                    </p>
                  </li>
                  <li className="py-1.5 sm:py-3">
                    <p className="font-display text-xs font-bold text-[#FFFDF9] sm:text-sm">
                      Daftar Belanja per Lapak
                    </p>
                    <p className="mt-0.5 text-[11px] leading-snug text-[#D9CBB9] sm:text-xs sm:leading-relaxed">
                      Dipilah per lapak pasar + centang stok rumah agar kas belanja akurat.
                    </p>
                  </li>
                </ol>
              </div>
            </section>

            {/* ACT 05: PENUTUP & AKSES CEPAT */}
            <section
              data-beat="4"
              aria-labelledby="mulai-title"
              style={{ opacity: 0, visibility: "hidden", pointerEvents: "none" }}
              className="absolute inset-x-4 bottom-[68px] top-14 flex flex-col justify-end sm:inset-x-7 sm:bottom-[74px] lg:inset-x-8 lg:bottom-16 lg:top-20 lg:right-56 lg:justify-center"
            >
              <div className="max-w-[31rem] border-t-2 border-[#F5B84C] bg-[#16100E]/88 px-3.5 py-3 sm:px-5 sm:py-5 lg:bg-[#16100E]/90 lg:px-7 lg:py-7">
                <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#F5B84C] min-[375px]:text-xs">
                  Siap Dipakai Hari Ini
                </p>
                <h2
                  id="mulai-title"
                  className="mt-1 font-display text-xl font-black leading-[1.04] tracking-tight text-[#FFFDF9] min-[375px]:text-2xl sm:mt-2 sm:text-4xl lg:text-5xl"
                >
                  Rapikan pesanan katering Anda sekarang.
                </h2>
                <p className="mt-1.5 text-xs leading-snug text-[#E2D6C8] min-[375px]:text-sm sm:mt-3 sm:text-base sm:leading-relaxed">
                  Langsung coba preset chat WhatsApp katering Jogja atau tempel pesan
                  pelanggan Anda sendiri. Tanpa login, ringan di HP.
                </p>

                <div className="mt-2.5 flex flex-wrap items-center gap-3 sm:mt-6">
                  <Link
                    href="/pesan"
                    className="inline-flex min-h-[44px] items-center gap-2 border border-[#F5B84C]/55 bg-accent px-4 text-xs font-bold text-accent-ink whitespace-nowrap transition-colors hover:bg-[var(--color-accent-hover)] active:scale-[0.98] sm:min-h-[48px] sm:px-6 sm:text-sm"
                  >
                    <span>Buka Ruang Kerja NotaRasa</span>
                    <ArrowUpRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                  </Link>
                </div>

                <nav
                  aria-label="Pintasan modul NotaRasa"
                  className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-0 border-t border-[#F5EFE6]/18 pt-1 text-[11px] min-[360px]:gap-x-3.5 min-[375px]:text-xs sm:mt-5 sm:gap-x-6 sm:pt-3 sm:text-sm"
                >
                  <Link
                    href="/resep"
                    className="inline-flex min-h-[44px] items-center text-[#F5EFE6] underline-offset-4 hover:text-[#F5B84C] hover:underline whitespace-nowrap"
                  >
                    Kelola Resep
                  </Link>
                  <Link
                    href="/belanja"
                    className="inline-flex min-h-[44px] items-center text-[#F5EFE6] underline-offset-4 hover:text-[#F5B84C] hover:underline whitespace-nowrap"
                  >
                    Rekap Belanja
                  </Link>
                  <Link
                    href="/harga-pasar"
                    className="inline-flex min-h-[44px] items-center text-[#F5EFE6] underline-offset-4 hover:text-[#F5B84C] hover:underline whitespace-nowrap"
                  >
                    Harga Pasar
                  </Link>
                  <button
                    type="button"
                    onClick={() => handleJumpToProgress(0)}
                    className="inline-flex min-h-[44px] items-center font-mono text-[10px] uppercase tracking-wider text-[#C8B7A6] hover:text-[#FFFDF9] whitespace-nowrap min-[375px]:text-[11px] cursor-pointer"
                  >
                    Ke Tugu
                  </button>
                </nav>

                <footer className="mt-1 flex flex-wrap items-center justify-between gap-1.5 border-t border-[#F5EFE6]/14 pt-1.5 font-mono text-[10px] text-[#C8B7A6] sm:mt-3 sm:pt-3 sm:text-[11px]">
                  <span>NotaRasa - Tim Astrabara</span>
                  <span className="hidden min-[360px]:inline">Jogja AI Innovation Sprint 2026</span>
                </footer>
              </div>
            </section>
          </main>
        </div>
      </div>
    </div>
  );
}
