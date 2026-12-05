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
 * Opsi 1 - Apple-Style One-Shot Blender EEVEE Scroll-Scrub Scrollytelling:
 * - One continuous 144-frame all-I-frame (-g 1) Blender EEVEE film spanning Tugu Jogja,
 *   Malioboro Pasar Arcade, Catering Pendopo Kotak Nasi Exploded View, 3 Physical Printed
 *   Documents, and Closing Panorama.
 * - Zero Three.js WebGL loop -> 0% lag on UMKM phones.
 * - Zero glassmorphism, zero backdrop-filter, zero broken section seams.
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
    const beatEls = Array.from(runway.querySelectorAll<HTMLElement>("[data-beat]"));
    let targetProgress = 0;
    let smoothProgress = 0;
    let lastSeekTime = -1;
    let rafId: number | null = null;
    let lastStopIdx = 0;

    const readScrollProgress = () => {
      const rect = runway.getBoundingClientRect();
      const scrollable = Math.max(1, runway.offsetHeight - window.innerHeight);
      return clamp01(-rect.top / scrollable);
    };

    const applyVisuals = (p: number) => {
      // 1. Seek all-I-frame Blender video cleanly (zero stutter, idle when settled)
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
          const lift = (1 - alpha) * 18;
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

    const handleLoadedData = () => {
      setVideoReady(true);
      scheduleTick();
    };

    // Prime mobile browsers (iOS Safari) to decode frames on first touch without playing audio
    const unlockVideo = () => {
      if (video.readyState < 1) {
        video.load();
      }
    };

    targetProgress = readScrollProgress();
    smoothProgress = targetProgress;
    applyVisuals(smoothProgress);

    if (video.readyState >= 2) {
      setVideoReady(true);
    }

    video.addEventListener("loadeddata", handleLoadedData);
    video.addEventListener("loadedmetadata", handleLoadedData);
    window.addEventListener("scroll", scheduleTick, { passive: true });
    window.addEventListener("resize", scheduleTick, { passive: true });
    window.addEventListener("touchstart", unlockVideo, { passive: true, once: true });

    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      video.removeEventListener("loadeddata", handleLoadedData);
      video.removeEventListener("loadedmetadata", handleLoadedData);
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

      {/* Continuous 580svh Scrollytelling Runway */}
      <div ref={runwayRef} className="relative h-[580svh] w-full">
        {/* Sticky 100svh Cinema Stage - The 3D World NEVER Breaks */}
        <div className="sticky top-0 h-[100svh] w-full overflow-hidden bg-[#16100E]">
          {/* Always-ready Frame 1 Poster underneath while MP4 initializes */}
          <Image
            src="/media/jogja-scrollytelling-poster.jpg"
            alt=""
            fill
            priority
            sizes="100vw"
            className="object-cover object-[66%_center] md:object-center"
          />

          {/* 144-frame All-I-Frame (-g 1) Blender EEVEE One-Shot Flight Video */}
          <video
            ref={videoRef}
            muted
            playsInline
            preload="auto"
            tabIndex={-1}
            disablePictureInPicture
            className={[
              "absolute inset-0 h-full w-full object-cover object-[66%_center] md:object-center transition-opacity duration-300 will-change-transform",
              videoReady ? "opacity-100" : "opacity-0",
            ].join(" ")}
          >
            <source src="/media/jogja-scrollytelling.mp4" type="video/mp4" />
          </video>

          {/* Subtle solid dark readability tint on portrait mobile (zero CSS gradient, zero blur) */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-[#120C0A]/36 md:bg-[#120C0A]/14"
          />

          {/* ==============================================================
              EDITORIAL OVERLAY LAYER (All 5 Acts cross-fade cleanly on LEFT)
             ============================================================== */}
          <main className="relative z-10 mx-auto h-full w-full max-w-6xl px-5 sm:px-8 lg:pr-56">
            {/* ACT 01: HERO - TUGU PAL PUTIH SENJA */}
            <section
              data-beat="0"
              aria-labelledby="hero-title"
              className="absolute inset-x-5 bottom-20 top-20 flex flex-col justify-end sm:inset-x-8 md:justify-center lg:right-56"
            >
              <div className="max-w-[33rem]">
                <p className="font-mono text-xs uppercase tracking-[0.18em] text-[#F5B84C] [text-shadow:0_1px_12px_rgba(14,9,7,0.98)]">
                  Yogyakarta / Asisten Katering Rumahan
                </p>

                <h1
                  id="hero-title"
                  className="mt-3 font-display text-[clamp(3rem,10vw,5.8rem)] font-black leading-[0.95] tracking-[-0.03em] text-[#FFFDF9] [text-shadow:0_2px_28px_rgba(14,9,7,0.98)]"
                >
                  Nota
                  <br />
                  Rasa.
                </h1>

                <p className="mt-4 max-w-[38ch] text-base leading-relaxed text-[#F5EFE6] [text-shadow:0_1px_16px_rgba(14,9,7,0.98)] sm:text-lg">
                  Chat WA revisi berkali-kali, modal tetap aman. Tempel pesan pelanggan,
                  hitung HPP pakai acuan pasar Jogja, lalu terbitkan tiga dokumen dalam
                  sekali klik.
                </p>

                <div className="mt-7 flex flex-wrap items-center gap-5">
                  <Link
                    href="/pesan"
                    className="inline-flex min-h-[48px] items-center gap-2 border border-[#F5B84C]/55 bg-accent px-5 text-sm font-semibold text-accent-ink whitespace-nowrap transition-colors hover:bg-[var(--color-accent-hover)] active:scale-[0.98]"
                  >
                    <span>Mulai catat pesanan</span>
                    <ArrowUpRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                  </Link>

                  <button
                    type="button"
                    onClick={() => handleJumpToProgress(SUMBU_STOPS[1].progress)}
                    className="inline-flex min-h-[44px] items-center gap-1.5 border-b border-[#F5EFE6]/70 pb-0.5 text-sm font-semibold text-[#FFFDF9] whitespace-nowrap [text-shadow:0_1px_12px_rgba(14,9,7,0.98)] hover:border-[#F5B84C] hover:text-[#F5B84C] cursor-pointer"
                  >
                    <span>Telusuri sumbu</span>
                    <ArrowDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  </button>
                </div>

                <dl className="mt-8 grid max-w-md grid-cols-3 gap-4 border-t border-[#F5EFE6]/32 pt-4 text-left [text-shadow:0_1px_12px_rgba(14,9,7,0.98)]">
                  <div>
                    <dt className="font-mono text-[11px] uppercase tracking-wider text-[#D9CBB9]">
                      Akses
                    </dt>
                    <dd className="mt-0.5 text-sm font-bold text-[#FFFDF9]">Tanpa Login</dd>
                  </div>
                  <div>
                    <dt className="font-mono text-[11px] uppercase tracking-wider text-[#D9CBB9]">
                      Acuan
                    </dt>
                    <dd className="mt-0.5 text-sm font-bold text-[#FFFDF9]">Pasar Jogja</dd>
                  </div>
                  <div>
                    <dt className="font-mono text-[11px] uppercase tracking-wider text-[#D9CBB9]">
                      Simpan
                    </dt>
                    <dd className="mt-0.5 text-sm font-bold text-[#FFFDF9]">Lokal di HP</dd>
                  </div>
                </dl>
              </div>
            </section>

            {/* ACT 02: KORIDOR PASAR JOGJA */}
            <section
              data-beat="1"
              aria-labelledby="pasar-title"
              style={{ opacity: 0, visibility: "hidden", pointerEvents: "none" }}
              className="absolute inset-x-5 bottom-20 top-20 flex flex-col justify-end sm:inset-x-8 md:justify-center lg:right-56"
            >
              <div className="max-w-[29rem] border-l-2 border-[#F5B84C] bg-[#16100E]/88 px-5 py-6 sm:px-7 sm:py-7">
                <p className="font-mono text-xs uppercase tracking-[0.16em] text-[#F5B84C]">
                  Pasar Beringharjo &amp; Prawirotaman
                </p>
                <h2
                  id="pasar-title"
                  className="mt-2 font-display text-3xl font-bold leading-[1.06] tracking-tight text-[#FFFDF9] sm:text-4xl"
                >
                  Harga bahan naik di pasar, margin dapur tetap terjaga.
                </h2>
                <p className="mt-3 text-sm leading-relaxed text-[#E2D6C8] sm:text-base">
                  Menyusuri koridor pasar Jogja, setiap bahan punya patokan harga harian
                  yang jelas ditambah opsi menimpa langsung dengan nota belanja Anda.
                </p>

                <dl className="mt-5 divide-y divide-[#F5EFE6]/14 border-y border-[#F5EFE6]/24 text-sm">
                  <div className="flex items-baseline justify-between py-2.5">
                    <div>
                      <dt className="font-semibold text-[#FFFDF9]">Ayam Karkas</dt>
                      <dd className="text-xs text-[#C8B7A6]">Pasar Beringharjo</dd>
                    </div>
                    <dd className="nr-tabular font-mono font-bold text-[#FFFDF9]">Rp34.000/kg</dd>
                  </div>
                  <div className="flex items-baseline justify-between py-2.5">
                    <div>
                      <dt className="font-semibold text-[#FFFDF9]">Cabai Rawit Merah</dt>
                      <dd className="text-xs text-[#C8B7A6]">Pasar Beringharjo</dd>
                    </div>
                    <dd className="nr-tabular font-mono font-bold text-[#F5B84C]">Rp65.000/kg</dd>
                  </div>
                  <div className="flex items-baseline justify-between py-2.5">
                    <div>
                      <dt className="font-semibold text-[#FFFDF9]">Beras Cap C4 Medium</dt>
                      <dd className="text-xs text-[#C8B7A6]">Pasar Prawirotaman</dd>
                    </div>
                    <dd className="nr-tabular font-mono font-bold text-[#86EFAC]">Rp14.000/kg</dd>
                  </div>
                </dl>

                <div className="mt-4">
                  <Link
                    href="/harga-pasar"
                    className="inline-flex min-h-[44px] items-center gap-1.5 border-b border-[#F5B84C]/65 pb-0.5 text-sm font-semibold text-[#F5B84C] whitespace-nowrap hover:text-[#FFFDF9]"
                  >
                    <span>Uji simulasi lonjakan harga</span>
                    <ArrowUpRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                  </Link>
                </div>
              </div>
            </section>

            {/* ACT 03: PENDOPO DAPUR & KOTAK NASI EXPLODED VIEW */}
            <section
              data-beat="2"
              aria-labelledby="dapur-title"
              style={{ opacity: 0, visibility: "hidden", pointerEvents: "none" }}
              className="absolute inset-x-5 bottom-20 top-20 flex flex-col justify-end sm:inset-x-8 md:justify-center lg:right-56"
            >
              <div className="max-w-[29rem] border-l-2 border-accent bg-[#16100E]/88 px-5 py-6 sm:px-7 sm:py-7">
                <p className="font-mono text-xs uppercase tracking-[0.16em] text-[#F5B84C]">
                  AI Membaca, Kode Menghitung
                </p>
                <h2
                  id="dapur-title"
                  className="mt-2 font-display text-3xl font-bold leading-[1.06] tracking-tight text-[#FFFDF9] sm:text-4xl"
                >
                  Bedah modal tiap lapis kotak nasi tanpa halusinasi angka.
                </h2>
                <p className="mt-3 text-sm leading-relaxed text-[#E2D6C8] sm:text-base">
                  Revisi 30 ke 60 lalu 50 box, ganti dus premium, dan tambah lalapan. AI
                  hanya mengekstrak fakta + kutipan WA, lalu kode deterministik mengunci
                  modalnya.
                </p>

                <div className="mt-5 grid grid-cols-2 border-y border-[#F5EFE6]/24">
                  <div className="border-r border-[#F5EFE6]/18 py-3.5 pr-3">
                    <p className="font-mono text-[11px] uppercase tracking-wider text-[#86EFAC]">
                      Sebelum Revisi
                    </p>
                    <p className="nr-tabular mt-1 font-mono text-xl font-bold text-[#FFFDF9]">
                      Rp410.050
                    </p>
                    <p className="nr-tabular mt-0.5 text-xs font-medium text-[#86EFAC]">
                      Margin 54,4% aman
                    </p>
                  </div>
                  <div className="py-3.5 pl-4">
                    <p className="font-mono text-[11px] uppercase tracking-wider text-[#FCA5A5]">
                      Sesudah Revisi
                    </p>
                    <p className="nr-tabular mt-1 font-mono text-xl font-bold text-[#FFFDF9]">
                      Rp485.050
                    </p>
                    <p className="nr-tabular mt-0.5 text-xs font-medium text-[#FCA5A5]">
                      Margin 46,1% turun
                    </p>
                  </div>
                </div>

                <p className="mt-4 text-xs leading-relaxed text-[#E2D6C8]">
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
              className="absolute inset-x-5 bottom-20 top-20 flex flex-col justify-end sm:inset-x-8 md:justify-center lg:right-56"
            >
              <div className="max-w-[28rem] border-l-2 border-[#86EFAC] bg-[#16100E]/88 px-5 py-6 sm:px-7 sm:py-7">
                <p className="font-mono text-xs uppercase tracking-[0.16em] text-[#86EFAC]">
                  Satu Sumber Angka / Tiga Dokumen
                </p>
                <h2
                  id="dokumen-title"
                  className="mt-2 font-display text-3xl font-bold leading-[1.06] tracking-tight text-[#FFFDF9] sm:text-4xl"
                >
                  Faktur DP, SPK Dapur, dan Daftar Belanja langsung sinkron.
                </h2>

                <ol className="mt-5 divide-y divide-[#F5EFE6]/16 border-t border-[#F5EFE6]/24">
                  <li className="py-3">
                    <p className="font-display text-sm font-bold text-[#FFFDF9]">
                      Faktur DP Pelanggan
                    </p>
                    <p className="mt-0.5 text-xs leading-relaxed text-[#D9CBB9]">
                      DP 50%, siap salin WA atau ekspor PNG tajam tanpa membocorkan HPP.
                    </p>
                  </li>
                  <li className="py-3">
                    <p className="font-display text-sm font-bold text-[#FFFDF9]">
                      SPK Dapur (0 Rupiah)
                    </p>
                    <p className="mt-0.5 text-xs leading-relaxed text-[#D9CBB9]">
                      Huruf besar + sorotan revisi dan jam antar, bebas angka harga.
                    </p>
                  </li>
                  <li className="py-3">
                    <p className="font-display text-sm font-bold text-[#FFFDF9]">
                      Daftar Belanja per Lapak
                    </p>
                    <p className="mt-0.5 text-xs leading-relaxed text-[#D9CBB9]">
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
              className="absolute inset-x-5 bottom-20 top-20 flex flex-col justify-end sm:inset-x-8 md:justify-center lg:right-56"
            >
              <div className="max-w-[31rem] border-t-2 border-[#F5B84C] bg-[#16100E]/90 px-5 py-6 sm:px-7 sm:py-7">
                <p className="font-mono text-xs uppercase tracking-[0.16em] text-[#F5B84C]">
                  Siap Dipakai Hari Ini
                </p>
                <h2
                  id="mulai-title"
                  className="mt-2 font-display text-3xl font-black leading-[1.02] tracking-tight text-[#FFFDF9] sm:text-5xl"
                >
                  Rapikan pesanan katering Anda sekarang.
                </h2>
                <p className="mt-3 text-sm leading-relaxed text-[#E2D6C8] sm:text-base">
                  Langsung coba preset chat WhatsApp katering Jogja atau tempel pesan
                  pelanggan Anda sendiri. Tanpa login, ringan di HP.
                </p>

                <div className="mt-6 flex flex-wrap items-center gap-4">
                  <Link
                    href="/pesan"
                    className="inline-flex min-h-[48px] items-center gap-2 border border-[#F5B84C]/55 bg-accent px-6 text-sm font-bold text-accent-ink whitespace-nowrap transition-colors hover:bg-[var(--color-accent-hover)] active:scale-[0.98]"
                  >
                    <span>Buka Ruang Kerja NotaRasa</span>
                    <ArrowUpRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                  </Link>
                </div>

                <nav
                  aria-label="Pintasan modul NotaRasa"
                  className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-1 border-t border-[#F5EFE6]/18 pt-4 text-sm"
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
                    className="inline-flex min-h-[44px] items-center font-mono text-xs uppercase tracking-wider text-[#C8B7A6] hover:text-[#FFFDF9] whitespace-nowrap cursor-pointer"
                  >
                    Ke Tugu
                  </button>
                </nav>

                <footer className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#F5EFE6]/14 pt-3 font-mono text-[11px] text-[#C8B7A6]">
                  <span>NotaRasa - Tim Astrabara</span>
                  <span>Jogja AI Innovation Sprint 2026</span>
                </footer>
              </div>
            </section>
          </main>
        </div>
      </div>
    </div>
  );
}
