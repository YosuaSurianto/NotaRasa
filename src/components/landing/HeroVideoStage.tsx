"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";

/**
 * iOS-safe, zero-lag Blender EEVEE hero loop stage.
 * - Never uses raw HTML autoPlay/poster (avoids iOS Low Power Mode play button).
 * - Poster stays crisp underneath; video fades in only once timeupdate proves playback.
 * - Automatically pauses when scrolled out of viewport, tab is hidden, or reduced-motion is set.
 */
export function HeroVideoStage() {
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [isLive, setIsLive] = useState(false);

  useEffect(() => {
    const video = videoRef.current;
    const container = containerRef.current;
    if (!video || !container) return;

    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (prefersReduced) {
      video.pause();
      return;
    }

    let inView = true;

    const tryPlay = () => {
      if (document.hidden || !inView) return;
      try {
        const p = video.play();
        if (p && typeof p.catch === "function") {
          p.catch(() => {
            // Autoplay blocked (e.g., iOS Low Power Mode): poster remains visible cleanly.
          });
        }
      } catch {
        // Ignore synchronous play rejection
      }
    };

    const handleTimeUpdate = () => {
      if (video.currentTime > 0.04) {
        setIsLive(true);
      }
    };
    const handleFallback = () => setIsLive(false);

    const handleVisibility = () => {
      if (document.hidden) {
        video.pause();
      } else {
        tryPlay();
      }
    };

    const handleGesture = () => {
      if (video.paused && inView && !document.hidden) {
        tryPlay();
      }
    };

    const observer = new IntersectionObserver(
      (entries) => {
        inView = entries[0]?.isIntersecting ?? true;
        if (inView) {
          tryPlay();
        } else {
          video.pause();
        }
      },
      { threshold: 0.05 }
    );
    observer.observe(container);

    video.addEventListener("timeupdate", handleTimeUpdate);
    video.addEventListener("error", handleFallback);
    video.addEventListener("emptied", handleFallback);
    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("pageshow", tryPlay);
    window.addEventListener("pointerup", handleGesture, { passive: true });
    window.addEventListener("touchend", handleGesture, { passive: true });
    window.addEventListener("keydown", handleGesture, { passive: true });

    tryPlay();

    return () => {
      observer.disconnect();
      video.pause();
      video.removeEventListener("timeupdate", handleTimeUpdate);
      video.removeEventListener("error", handleFallback);
      video.removeEventListener("emptied", handleFallback);
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("pageshow", tryPlay);
      window.removeEventListener("pointerup", handleGesture);
      window.removeEventListener("touchend", handleGesture);
      window.removeEventListener("keydown", handleGesture);
    };
  }, []);

  return (
    <div
      ref={containerRef}
      data-hero-media
      aria-hidden="true"
      className="absolute inset-0 overflow-hidden bg-[#1A1310]"
    >
      {/* Always-ready crisp Blender EEVEE poster underneath */}
      <Image
        src="/media/hero-tugu-poster.jpg"
        alt=""
        fill
        priority
        sizes="100vw"
        className="object-cover object-[70%_center] sm:object-[62%_center] md:object-center"
      />

      {/* Seamless 4s Blender EEVEE twilight loop (fades in only when actually advancing) */}
      <video
        ref={videoRef}
        muted
        loop
        playsInline
        preload="metadata"
        tabIndex={-1}
        disablePictureInPicture
        className={[
          "absolute inset-0 h-full w-full object-cover object-[70%_center] sm:object-[62%_center] md:object-center transition-opacity duration-500",
          isLive ? "opacity-100" : "opacity-0",
        ].join(" ")}
      >
        <source src="/media/hero-tugu.webm" type="video/webm" />
        <source src="/media/hero-tugu.mp4" type="video/mp4" />
      </video>

      {/* Subtle flat dark tint only on small portrait phones so text remains razor-sharp */}
      <div className="absolute inset-0 bg-[#140E0C]/35 md:bg-[#140E0C]/18" />
    </div>
  );
}
