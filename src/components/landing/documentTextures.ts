import * as THREE from "three";

export type DocCardKind = "faktur" | "spk" | "belanja";

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function createDocumentTexture(
  kind: DocCardKind,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const W = 768;
  const H = 1024;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");

  if (ctx) {
    // Base warm paper card
    ctx.fillStyle = "#FFFDF9";
    ctx.fillRect(0, 0, W, H);

    // Subtle outer border
    ctx.strokeStyle = "#D4C3AE";
    ctx.lineWidth = 8;
    ctx.strokeRect(12, 12, W - 24, H - 24);

    // Top accent bar (solid, no gradient)
    const accent =
      kind === "faktur"
        ? "#9A3412"
        : kind === "spk"
          ? "#991B1B"
          : "#2D5A27";
    ctx.fillStyle = accent;
    ctx.fillRect(12, 12, W - 24, 108);

    // Header title
    ctx.fillStyle = "#FFFDF9";
    ctx.font = "700 34px system-ui, -apple-system, sans-serif";
    const title =
      kind === "faktur"
        ? "FAKTUR DP PESANAN"
        : kind === "spk"
          ? "SPK DAPUR (TANPA HARGA)"
          : "DAFTAR BELANJA PASAR";
    ctx.fillText(title, 48, 76);

    ctx.fillStyle = "#F5EFE6";
    ctx.font = "500 22px ui-monospace, monospace";
    ctx.fillText("NR-261205-01  |  NotaRasa Jogja", 48, 104);

    // Meta block
    ctx.fillStyle = "#2B1E17";
    ctx.font = "700 30px system-ui, -apple-system, sans-serif";
    ctx.fillText("50 Box Nasi Ayam Bakar", 48, 184);

    ctx.fillStyle = "#6E5F55";
    ctx.font = "500 24px system-ui, -apple-system, sans-serif";
    ctx.fillText("Kirim: Besok, 09.00 WIB  |  Dus Premium", 48, 224);

    // Divider
    ctx.strokeStyle = "#E4D7C5";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(48, 256);
    ctx.lineTo(W - 48, 256);
    ctx.stroke();

    if (kind === "faktur") {
      const rows: Array<[string, string]> = [
        ["50 box x Rp18.000", "Rp900.000"],
        ["Upgrade Dus Premium", "Termasuk"],
        ["Add-on Lalapan Segar", "Termasuk"],
        ["Total Tagihan", "Rp900.000"],
      ];
      let y = 320;
      rows.forEach(([label, val], idx) => {
        ctx.fillStyle = idx === 3 ? "#2B1E17" : "#6E5F55";
        ctx.font =
          idx === 3
            ? "700 28px system-ui, sans-serif"
            : "500 25px system-ui, sans-serif";
        ctx.fillText(label, 48, y);
        ctx.textAlign = "right";
        ctx.font =
          idx === 3
            ? "700 28px ui-monospace, monospace"
            : "600 25px ui-monospace, monospace";
        ctx.fillText(val, W - 48, y);
        ctx.textAlign = "left";
        y += 66;
      });

      // DP Highlight box
      roundRectPath(ctx, 48, 610, W - 96, 150, 20);
      ctx.fillStyle = "#FBECE6";
      ctx.fill();
      ctx.strokeStyle = "#9A3412";
      ctx.lineWidth = 3;
      ctx.stroke();

      ctx.fillStyle = "#9A3412";
      ctx.font = "700 24px system-ui, sans-serif";
      ctx.fillText("DP 50% UNTUK KONFIRMASI", 76, 665);
      ctx.font = "800 50px ui-monospace, monospace";
      ctx.fillText("Rp450.000", 76, 730);

      ctx.fillStyle = "#6E5F55";
      ctx.font = "500 22px system-ui, sans-serif";
      ctx.fillText("Sisa pelunasan Rp450.000 saat pengiriman.", 48, 828);
      ctx.fillText("Dokumen ini tidak menampilkan HPP internal.", 48, 868);
    } else if (kind === "spk") {
      // Red revision warning box
      roundRectPath(ctx, 48, 286, W - 96, 176, 20);
      ctx.fillStyle = "#FEF2F2";
      ctx.fill();
      ctx.strokeStyle = "#991B1B";
      ctx.lineWidth = 4;
      ctx.stroke();

      ctx.fillStyle = "#991B1B";
      ctx.font = "800 26px system-ui, sans-serif";
      ctx.fillText("REVISI PENTING DAPUR", 76, 336);
      ctx.fillStyle = "#2B1E17";
      ctx.font = "700 28px system-ui, sans-serif";
      ctx.fillText("- Jumlah final: 50 BOX (30 & 60 BATAL)", 76, 386);
      ctx.fillText("- Sambal pisah / TIDAK PEDAS", 76, 430);

      const tasks = [
        "[ ] Bakar ayam karkas 6 kg (50 potong)",
        "[ ] Masak nasi putih 5 kg beras C4",
        "[ ] Siapkan lalapan & timun segar",
        "[ ] Kemas ke 50 pcs Dus Premium",
        "[ ] Siap antar pukul 09.00 WIB",
      ];
      let y = 532;
      ctx.fillStyle = "#2B1E17";
      ctx.font = "600 27px system-ui, sans-serif";
      tasks.forEach((item) => {
        ctx.fillText(item, 48, y);
        y += 66;
      });

      ctx.fillStyle = "#2D5A27";
      ctx.font = "700 22px system-ui, sans-serif";
      ctx.fillText("TERVERIFIKASI: 0 ANGKA HARGA DI SPK", 48, 920);
    } else {
      const stalls: Array<[string, string[]]> = [
        ["LAPAK UNGGAS (Beringharjo)", ["Ayam karkas  6 kg  -  Rp204.000"]],
        [
          "LAPAK SAYUR & BUMBU",
          [
            "Cabai merah besar  500 g  -  Rp25.000",
            "Cabai rawit merah  250 g  -  Rp16.250",
            "Bawang putih Kating  300 g  -  Rp10.800",
          ],
        ],
        [
          "SEMBAKO & KEMASAN",
          [
            "[v] Beras C4  5 kg (Stok Rumah)",
            "Dus Premium  50 pcs  -  Rp75.000",
          ],
        ],
      ];
      let y = 310;
      stalls.forEach(([stall, lines]) => {
        ctx.fillStyle = "#2D5A27";
        ctx.font = "800 22px system-ui, sans-serif";
        ctx.fillText(stall, 48, y);
        y += 42;
        lines.forEach((line) => {
          const checked = line.startsWith("[v]");
          ctx.fillStyle = checked ? "#76665C" : "#2B1E17";
          ctx.font = "600 23px ui-monospace, monospace";
          ctx.fillText(line, 48, y);
          y += 46;
        });
        y += 26;
      });

      roundRectPath(ctx, 48, 790, W - 96, 130, 20);
      ctx.fillStyle = "#ECF5EB";
      ctx.fill();
      ctx.strokeStyle = "#2D5A27";
      ctx.lineWidth = 3;
      ctx.stroke();

      ctx.fillStyle = "#2D5A27";
      ctx.font = "700 22px system-ui, sans-serif";
      ctx.fillText("UANG BELANJA PASAR (BERAS DI RUMAH)", 76, 840);
      ctx.font = "800 44px ui-monospace, monospace";
      ctx.fillText("Rp415.050", 76, 896);
    }

    // Bottom stamp line
    ctx.fillStyle = "#76665C";
    ctx.font = "500 20px ui-monospace, monospace";
    ctx.fillText("notarasa.vercel.app", 48, H - 40);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = Math.min(8, maxAnisotropy);
  texture.needsUpdate = true;
  return texture;
}
