import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // ffmpeg-static trae el ejecutable de ffmpeg y calcula su ruta en tiempo de
  // ejecución: si Next lo empaqueta, la ruta deja de apuntar al archivo real.
  // Se carga con el require normal de Node (ver lib/audio-mp3.ts).
  serverExternalPackages: ["ffmpeg-static"],
};

export default nextConfig;
